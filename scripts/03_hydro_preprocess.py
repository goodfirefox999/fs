# -*- coding: utf-8 -*-
"""
广西 DEM 水文预处理（v3.2，掩膜 + 米制水文 + 分窗/大势 + 未裁切 keep-sea）
=============================================================================
阶段 A（在 EPSG:4326 上）：水体掩膜 -> 陆地 DEM
阶段 B（在米制投影 DEM 上，由 04_reproject_to_metric.py 产出）：
         填洼 -> 平场 -> D8 流向 -> 汇流累积 -> 按汇水面积提取河网

为什么必须先掩膜、再填洼、再投影：
  1) GLO-30 把海洋填成 0m 平坦面。开阔水面【不是】被高地包围的封闭洼地，
     fill_pits / fill_depressions 无法"吸收"它：填完仍是平地，D8 在平场上
     流向死锁，汇流累积会在海面铺开、生成假河网。
     阶段 A 只把【8 连通且毗邻 nodata】的海域低地置 nodata：
     内陆孤立低地/河床（实测 53–89m 的江河库塘）不再被误掩。
     注意：DEM 已按行政边界裁切，图幅最外圈全是 nodata，
     因此"判海种子"用 nodata 邻接，而不是栅格最外圈。
     外部 water_mask（可选）只应喂面状湖库，不要把 OSM/JRC 河槽切进来，
     否则会把主河道切断成 nodata 沟。
  2) 坡度、坡向、汇流累积必须在米制网格上计算；4326 经纬网水平单位是度。

运行（阶段 A 未就绪时自动先跑 A；A 已就绪且 04 完成后自动跑 B）：
  python scripts/03_hydro_preprocess.py                 # 自动判断阶段
  python scripts/03_hydro_preprocess.py A               # 强制重跑阶段 A
  python scripts/03_hydro_preprocess.py B downsample    # 全省 90m 大势河网
  python scripts/03_hydro_preprocess.py B regional      # 30m 分窗
  python scripts/03_hydro_preprocess.py B full          # 30m 全域（≈77GB 内存警告）

未裁切拼接域（消除省界封死，见 02b）：
  python scripts/03_hydro_preprocess.py A --unclipped
  python scripts/04_reproject_to_metric.py --unclipped
  python scripts/03_hydro_preprocess.py B downsample --unclipped

未裁切 + 海面汇出（推荐，沿海流域不再被 nodata 海墙壅高）：
  python scripts/02b_merge_unclipped.py
  python scripts/04_reproject_to_metric.py --unclipped --metric-only --keep-sea
  python scripts/03_hydro_preprocess.py B downsample --unclipped --keep-sea
  输出在 data/hydro_downsample_unclipped/，海面在累积/河网成果中置 0。

依赖（在 .venv-dem 内）：
  uv add pysheds scikit-image geopandas scipy "numpy<2.3"
  # numpy 必须 <2.3（accumulation 用 np.in1d，2.4 已移除）
  # scikit-image 必须装（resolve_flats 无条件调 skimage.measure.label）

输入：
  data/guangxi_dem.tif             拼接好的广西全域 DEM（4326, nodata=-9999）
  data/water_mask_guangxi.tif      可选：面状湖库掩膜 1=水体 0=陆地
  data/guangxi_land_metric.tif     04 脚本产出的米制陆地 DEM
  UNCLIPPED_METRIC_DEM（可选）     未裁切拼接域的米制 DEM，三模式优先读取
输出（阶段 A）：
  data/guangxi_land_dem.tif        陆地 DEM（4326）
输出（阶段 B，按模式分目录）：
  data/hydro_window/ | data/hydro_downsample/ | data/hydro_full/
    window_dem.tif / dem_90m.tif   进入水文计算的窗口/降采样 DEM
    dem_filled.tif                填洼平场后的水文 DEM（nodata 已压回）
    flow_dir.tif                  D8 流向编码
    flow_accumulation.tif         汇流累积（米制像元数）
    streams_{面积}km2.tif          各阈值河网栅格（1=河道）
    river_network_{面积}km2.geojson 各阈值河网矢量（QGIS 叠加核对）
"""

import argparse
import os

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import calculate_default_transform, reproject, transform_bounds
from rasterio.windows import Window, from_bounds
from scipy import ndimage
import geopandas as gpd
from pysheds.grid import Grid

# ============ 配置区 ============
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")

INPUT_DEM = os.path.join(DATA_DIR, "guangxi_dem.tif")
WATER_MASK = os.path.join(DATA_DIR, "water_mask_guangxi.tif")
METRIC_DEM = os.path.join(DATA_DIR, "guangxi_land_metric.tif")  # 04 脚本产出
OUT_LAND = os.path.join(DATA_DIR, "guangxi_land_dem.tif")

# 未裁切拼接域（可选）：省界会封死出境河口，导致 priority flood 把无出口流域
# 填到溢出口。02b 产出未裁切 4326 拼接域，阶段 A/04 用 --unclipped 走这条链。
UNCLIPPED_DEM = os.path.join(DATA_DIR, "guangxi_unclipped_dem.tif")
UNCLIPPED_LAND_DEM = os.path.join(DATA_DIR, "guangxi_unclipped_land_dem.tif")
UNCLIPPED_METRIC_DEFAULT = os.path.join(DATA_DIR, "guangxi_unclipped_metric.tif")
# keep-sea：海面保留为 0m 有效面参与流向，只在输出时掩掉，避免海被当成墙。
FLOW_METRIC = os.path.join(DATA_DIR, "guangxi_flow_metric.tif")
UNCLIPPED_FLOW_METRIC = os.path.join(DATA_DIR, "guangxi_unclipped_flow_metric.tif")
# 配置成非 None 时，即使不加 --unclipped，三种阶段 B 模式也优先读它。
UNCLIPPED_METRIC_DEM = None

NODATA = -9999

# ---- 阶段 A：水域掩膜 ----
# 低地判海阈值（米）。默认 0.0；北部湾滩涂残留假河时调到 5.0。
# 只掩"低地中 8 连通且毗邻 nodata"的连通域，内陆孤立低地不误掩。
SEA_THRESHOLD = 0.0

# ---- 阶段 B：三档模式 ----
# regional：30m 分窗（默认，重点片区）；downsample：全省 90m 大势；full：30m 全域
RUN_MODE = "regional"
# downsample 的聚合倍数：30m × 3 = 90m（实际按输入米制像元自动计算）
DOWNSAMPLE_FACTOR = 3
# 分窗范围 (lon_min, lat_min, lon_max, lat_max)，默认博白+玉林
WINDOW_LONLAT = (109.55, 21.45, 110.55, 23.10)
# 米制分窗 (x_min, y_min, x_max, y_max)；非空时优先于 WINDOW_LONLAT
WINDOW_METRIC = None

# 河网阈值统一按【汇水面积】定义，按像元面积自动换算，避免 30m/90m 口径错位。
# 全省大势：5 km² 支流 + 50 km² 主河；30m 分窗默认 5 km²，需要细沟再加 2.25。
AREA_KM2_90M = [5.0, 50.0]
AREA_KM2_30M = [5.0]

# D8 方向映射（pysheds 编码 E=1, SE=2, S=4, SW=8, W=16, NW=32, N=64, NE=128）
DIRMAP = (64, 128, 1, 2, 4, 8, 16, 32)
# ================================


def _mode_dir(mode: str, unclipped: bool = False) -> str:
    base = "window" if mode == "regional" else mode
    suffix = "_unclipped" if unclipped else ""
    return os.path.join(DATA_DIR, f"hydro_{base}{suffix}")


def stage_a_mask_water(input_dem: str = INPUT_DEM, out_land: str = OUT_LAND) -> None:
    """阶段 A：海域 8 连通判低地 + 可选面状湖库掩膜。"""
    with rasterio.open(input_dem) as src:
        dem = src.read(1).astype("float64")
        profile = src.meta.copy()
        profile.update({"dtype": "float64", "nodata": NODATA})

        valid = dem != NODATA

        if os.path.exists(WATER_MASK):
            with rasterio.open(WATER_MASK) as wsrc:
                water = np.empty(dem.shape, dtype="uint8")
                reproject(
                    source=wsrc.read(1),
                    destination=water,
                    src_transform=wsrc.transform,
                    src_crs=wsrc.crs,
                    dst_transform=src.transform,
                    dst_crs=src.crs,
                    resampling=Resampling.nearest,
                )
            dem[water == 1] = NODATA
            print(f"[阶段A] 外部湖库掩膜排除 {int((water == 1).sum())} 像元")
        else:
            print("[阶段A] 未提供 water_mask_guangxi.tif（面状湖库掩膜），"
                  "仅做海域 8 连通判低地。")

        # 海域判定：低地连通域中，毗邻数据边界(nodata)的才判为海。
        # 边界裁切后的栅格最外圈全是 nodata，不能用"栅格边缘"做种子。
        lowland = valid & (dem <= SEA_THRESHOLD)
        labels, n_lab = ndimage.label(lowland, structure=np.ones((3, 3), dtype=bool))
        outside = ndimage.binary_dilation(
            ~valid, structure=np.ones((3, 3), dtype=bool),
        )
        border = np.unique(labels[outside & lowland])
        border = border[border > 0]
        if border.size:
            lut = np.zeros(n_lab + 1, dtype=bool)
            lut[border] = True
            is_sea = lut[labels]
        else:
            is_sea = np.zeros_like(lowland)
            print("[阶段A][警告] 低地连通域没有毗邻数据边界，海域判定为空，"
                  "请检查边界裁切或 SEA_THRESHOLD。")

        dem[is_sea] = NODATA
        print(f"[阶段A] 海域 8 连通判低地：掩膜 {int(is_sea.sum())} 像元"
              f"（连通域 {int(border.size)} 个，阈值 ≤{SEA_THRESHOLD:g} m）")
        print(f"[阶段A] 未判海而保留的低地 "
              f"{int(lowland.sum()) - int(is_sea.sum())} 像元")

        with rasterio.open(out_land, "w", **profile) as dst:
            dst.write(dem, 1)
    print(f"[阶段A 完成] 陆地 DEM：{out_land}")


def _pick_metric(force_unclipped: bool = False, keep_sea: bool = False) -> str:
    """未裁切拼接域优先；未配置或文件缺失时回退裁切域。"""
    if keep_sea:
        return UNCLIPPED_FLOW_METRIC if force_unclipped else FLOW_METRIC
    if force_unclipped:
        return UNCLIPPED_METRIC_DEM or UNCLIPPED_METRIC_DEFAULT
    if UNCLIPPED_METRIC_DEM:
        if os.path.exists(UNCLIPPED_METRIC_DEM):
            print(f"[阶段B] 使用未裁切米制域：{UNCLIPPED_METRIC_DEM}")
            return UNCLIPPED_METRIC_DEM
        print(f"[阶段B][警告] UNCLIPPED_METRIC_DEM 不存在："
              f"{UNCLIPPED_METRIC_DEM}，回退 {METRIC_DEM}")
    return METRIC_DEM


def _resample_metric(src_path: str, dst_path: str) -> str:
    """把米制 DEM 聚合到 输入像元 × DOWNSAMPLE_FACTOR（average，nodata 正确排除）。"""
    with rasterio.open(src_path) as src:
        res_m = abs(src.transform.a) * DOWNSAMPLE_FACTOR
        transform, width, height = calculate_default_transform(
            src.crs, src.crs, src.width, src.height, *src.bounds,
            resolution=res_m,
        )
        meta = src.meta.copy()
        meta.update({
            "transform": transform, "width": width, "height": height,
            "dtype": "float32", "nodata": NODATA,
        })
        arr = np.full((height, width), NODATA, dtype="float32")
        reproject(
            source=rasterio.band(src, 1),
            destination=arr,
            src_transform=src.transform,
            src_crs=src.crs,
            dst_transform=transform,
            dst_crs=src.crs,
            src_nodata=NODATA,
            dst_nodata=NODATA,
            resampling=Resampling.average,
        )
        with rasterio.open(dst_path, "w", **meta) as dst:
            dst.write(arr, 1)
    print(f"[阶段B] 降采样 {res_m:.0f}m：{width}×{height} -> {dst_path}")
    return dst_path


def _crop_metric(src_path: str, dst_path: str) -> str:
    """按米制框或经纬度框裁米制 DEM。"""
    if WINDOW_METRIC is not None:
        left, bottom, right, top = WINDOW_METRIC
        box_desc = f"米制 {WINDOW_METRIC}"
    else:
        lon_min, lat_min, lon_max, lat_max = WINDOW_LONLAT
        box_desc = f"经纬度 {WINDOW_LONLAT}"
    with rasterio.open(src_path) as src:
        if WINDOW_METRIC is None:
            left, bottom, right, top = transform_bounds(
                "EPSG:4326", src.crs, lon_min, lat_min, lon_max, lat_max,
            )
        win = from_bounds(left, bottom, right, top, src.transform)
        col0 = max(0, int(np.floor(win.col_off)))
        row0 = max(0, int(np.floor(win.row_off)))
        col1 = min(src.width, int(np.ceil(win.col_off + win.width)))
        row1 = min(src.height, int(np.ceil(win.row_off + win.height)))
        if col1 <= col0 or row1 <= row0:
            raise ValueError(f"分窗与米制 DEM 不相交：{box_desc}")
        window = Window(col0, row0, col1 - col0, row1 - row0)
        arr = src.read(1, window=window)
        meta = src.meta.copy()
        meta.update({
            "transform": src.window_transform(window),
            "width": window.width,
            "height": window.height,
        })
        with rasterio.open(dst_path, "w", **meta) as dst:
            dst.write(arr, 1)
    print(f"[阶段B] 分窗 {box_desc}：{window.width}×{window.height} -> {dst_path}")
    return dst_path


def _prepare_dem(mode: str, out_dir: str, src_metric: str) -> str:
    os.makedirs(out_dir, exist_ok=True)
    if mode == "downsample":
        return _resample_metric(src_metric, os.path.join(out_dir, "dem_90m.tif"))
    if mode == "regional":
        return _crop_metric(src_metric, os.path.join(out_dir, "window_dem.tif"))
    if mode == "full":
        print("[阶段B][警告] full 30m 全域约需 77 GB 内存，"
              "16GB 机器请勿运行；建议改 downsample / regional。")
        return src_metric
    raise ValueError(f"未知 RUN_MODE：{mode}")


def stage_b_hydro(mode: str, force_unclipped: bool = False,
                  keep_sea: bool = False) -> None:
    """阶段 B：在米制投影 DEM 上填洼、流向、累积、河网。"""
    src_metric = _pick_metric(force_unclipped, keep_sea)
    if not os.path.exists(src_metric):
        if keep_sea:
            print(f"[阶段B 跳过] 未找到 {src_metric}，请先运行 "
                  "04_reproject_to_metric.py --unclipped --metric-only --keep-sea")
        elif force_unclipped:
            print(f"[阶段B 跳过] 未找到 {src_metric}，请先运行 "
                  "02b_merge_unclipped.py 与 04_reproject_to_metric.py --unclipped")
        else:
            print(f"[阶段B 跳过] 未找到 {src_metric}，请先运行 04_reproject_to_metric.py")
        return

    out_dir = _mode_dir(mode, force_unclipped)
    work_dem = _prepare_dem(mode, out_dir, src_metric)

    grid = Grid.from_raster(work_dem)
    dem = grid.read_raster(work_dem, nodata=NODATA)
    # 任何 pysheds 调用前冻结 nodata 掩码：fill_pits 会把 nodata 临时改成
    # max+1，fill_depressions 的 _priority_flood 原地改写输入并返回同一块内存。
    nodata_cells = np.asarray(dem) == NODATA

    # 1) 填局部数据小坑；2) 填封闭洼地；3) 解平场
    pits_filled = grid.fill_pits(dem)
    dep_filled = grid.fill_depressions(pits_filled)
    flats_resolved = grid.resolve_flats(dep_filled)

    # resolve_flats 源码取了 nodata_cells 却没用（上游 TODO），eps 梯度对全数组
    # 无保护；本数据集实测 nodata 增量为 0，但不能依赖这个巧合，仍按掩码压回。
    flats_resolved[nodata_cells] = NODATA
    print(f"[阶段B] 填洼平场后恢复 nodata {int(nodata_cells.sum())} 像元")

    # keep-sea：海面以 0m 有效面参与流向（否则 nodata 海=墙，沿海流域会被填到溢出口），
    # 只在累积输出与河网提取时掩掉。
    sea_cells = np.zeros_like(nodata_cells)
    if keep_sea:
        sea_cells = (~nodata_cells) & (np.asarray(dem, dtype="float32") <= 0.5)
        print(f"[阶段B] keep-sea：{int(sea_cells.sum())} 个海面像元保留为 0m 汇水出口")

    # 4) D8 流向；5) 汇流累积（nodata 输出 0，再配合掩码双保险）
    fdir = grid.flowdir(flats_resolved, dirmap=DIRMAP)
    acc = grid.accumulation(fdir, nodata_out=0.0)
    acc_arr = np.asarray(acc, dtype="float64")

    with rasterio.open(work_dem) as ref:
        cell_area_m2 = abs(ref.transform.a * ref.transform.e)
        prof = ref.meta.copy()

    out_filled = os.path.join(out_dir, "dem_filled.tif")
    out_fdir = os.path.join(out_dir, "flow_dir.tif")
    out_acc = os.path.join(out_dir, "flow_accumulation.tif")
    grid.to_raster(flats_resolved, out_filled, dtype="float64", nodata=NODATA)
    grid.to_raster(fdir, out_fdir, dtype="int16", nodata=-9999)
    prof.update({"dtype": "float64", "nodata": NODATA})
    acc_out = acc_arr
    if keep_sea:
        acc_out = acc_arr.copy()
        acc_out[sea_cells] = 0.0
    with rasterio.open(out_acc, "w", **prof) as dst:
        dst.write(acc_out, 1)
    print(f"[阶段B] 网格 {cell_area_m2 ** 0.5:.0f}m，流向/累积：{out_fdir} / {out_acc}")

    # 6) 河网阈值：按汇水面积换算像元数
    def cells_for(area_km2: float) -> int:
        return max(1, int(round(area_km2 * 1e6 / cell_area_m2)))

    areas = AREA_KM2_90M if mode == "downsample" else AREA_KM2_30M
    land_cells = (~nodata_cells) & (~sea_cells)
    land_area_km2 = float(land_cells.sum()) * cell_area_m2 / 1e6
    for area in areas:
        cells = cells_for(area)
        stream_arr = (land_cells & (acc_arr > cells)).astype("uint8")
        prof.update({"dtype": "uint8", "nodata": 0})
        path = os.path.join(out_dir, f"streams_{area:g}km2.tif")
        with rasterio.open(path, "w", **prof) as dst:
            dst.write(stream_arr, 1)
        stream_len_km = stream_arr.sum() * cell_area_m2 ** 0.5 / 1000
        density = stream_len_km / land_area_km2
        print(f"[阶段B] {os.path.basename(path)}：阈值 {area:g} km² ≈ {cells} 像元，"
              f"河网 {int(stream_arr.sum())} 像元，域内密度 {density:.3f} km/km²")

        # Raster 继承 ndarray，比较运算返回的仍是 Raster；不要 np.asarray 后再传。
        mask = (acc > cells) & (dem > 0.5) if keep_sea else (acc > cells)
        network = grid.extract_river_network(fdir, mask, dirmap=DIRMAP)
        gdf = gpd.GeoDataFrame.from_features(network["features"])
        if len(gdf) and grid.crs is not None:
            gdf.crs = grid.crs
        out_net = os.path.join(out_dir, f"river_network_{area:g}km2.geojson")
        gdf.to_file(out_net, driver="GeoJSON", encoding="utf-8")
        print(f"[阶段B] 河网矢量：{out_net}（{len(gdf)} 条 link）")

    print("[阶段B] 分窗结果只累计窗内来水；跨流域汇水面积以 90m 全省为准。")


def _auto_stage(input_dem: str, out_land: str, metric: str) -> str:
    """阶段 A 未就绪则跑 A；A 已就绪但缺米制 DEM 时提示先跑 04。"""
    if (not os.path.exists(out_land)
            or os.path.getmtime(out_land) < os.path.getmtime(input_dem)):
        return "A"
    if not os.path.exists(metric):
        return "need_04"
    return "B"


def main() -> None:
    parser = argparse.ArgumentParser(description="广西 DEM 水文预处理（v3.2）")
    parser.add_argument("stage", nargs="?", default="auto",
                        choices=("auto", "A", "B"),
                        help="auto=自动判断；A=水域掩膜；B=水文计算")
    parser.add_argument("mode", nargs="?", default=None,
                        choices=("downsample", "regional", "full"),
                        help=f"阶段 B 模式（默认读配置 RUN_MODE={RUN_MODE}）")
    parser.add_argument("--unclipped", action="store_true",
                        help="使用 02b 产出的未裁切拼接域（阶段 A / 阶段 B 同一条链）")
    parser.add_argument("--keep-sea", action="store_true",
                        help="海面保留 0m 有效面参与流向，只在输出掩掉"
                             "（需 04 --keep-sea 产出的 flow metric）")
    args = parser.parse_args()

    if args.keep_sea and args.stage == "A":
        raise SystemExit("--keep-sea 不需要阶段 A；直接跑 04 --keep-sea 与 03 B")

    if args.unclipped:
        input_dem = UNCLIPPED_DEM
        out_land = UNCLIPPED_LAND_DEM
    else:
        input_dem = INPUT_DEM
        out_land = OUT_LAND
    metric = _pick_metric(args.unclipped, args.keep_sea)

    if not os.path.exists(input_dem):
        hint = "02b_merge_unclipped.py" if args.unclipped else "clip_dem_guangxi.py"
        raise FileNotFoundError(f"缺少前置成果：{input_dem}，请先运行 {hint}")

    if args.keep_sea:
        stage = "B"
    else:
        stage = args.stage if args.stage != "auto" else _auto_stage(
            input_dem, out_land, metric)
    if stage == "A":
        stage_a_mask_water(input_dem, out_land)
        flag = " --unclipped" if args.unclipped else ""
        print(f"阶段A完成。下一步：04_reproject_to_metric.py{flag}，然后重跑本脚本。")
    elif stage == "need_04":
        flag = " --unclipped" if args.unclipped else ""
        print("[跳过] 阶段A已是最新，但缺少米制 DEM；请先运行 "
              f"04_reproject_to_metric.py{flag}，再重跑本脚本。")
    else:
        stage_b_hydro(args.mode or RUN_MODE, args.unclipped, args.keep_sea)
        print("完成。请在 QGIS 叠加真实水系核对河网；湖库内部不应出现河道线。")


if __name__ == "__main__":
    main()
