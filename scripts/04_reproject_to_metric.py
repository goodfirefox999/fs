# -*- coding: utf-8 -*-
"""
DEM 米制投影 + 坡度/坡向生成
=============================================================================
为什么要投影：
  原始 guangxi_dem.tif 是 EPSG:4326 经纬网，水平单位是"度"。坡度、坡向、
  汇流累积必须在米制网格上计算，否则 QGIS / 水文算法会把度当米，坡度虚高、
  累积面积失真。只看相对高差、山脊走势不需要投影。

广西跨 UTM 6° 分带（108°E 为界）：
  - EPSG:32649 UTM 49N（108°–114°E，中央经线 111°E）：
    桂林、柳州、梧州、玉林、博白、贵港、南宁东部 —— 本项目主分析区，默认。
  - EPSG:32648 UTM 48N（102°–108°E，中央经线 105°E）：
    百色、河池、崇左西部、南宁西部。
  - 全省一张坡度/坡向图：选 albers（等积投影，避免跨带横向变形）。
  国内正式测绘用 CGCS2000 高斯-克吕格 3° 带；博白玉林属 111°E 中央经线一带。

输入：
  data/guangxi_land_dem.tif     03 脚本阶段 A 产出的陆地 DEM（4326，优先）
  data/guangxi_dem.tif          若陆地 DEM 不存在则回退原始拼接 DEM
输出：
  data/guangxi_land_metric.tif  米制投影 DEM（供 03 阶段 B 水文计算）
  data/slope_metric.tif         坡度（度，0–90）
  data/aspect_metric.tif        坡向（度，0–360，nodata 平坦区置 -1）

未裁切路径（--unclipped，解决边界壅水）：
  输入 data/guangxi_unclipped_land_dem.tif（缺则 guangxi_unclipped_dem.tif）
  输出 data/guangxi_unclipped_metric.tif，坡度/坡向写 *_unclipped_metric.tif。
  未裁切域只用于流程路由，通常配 --metric-only 跳过坡度/坡向：
    python scripts/02b_merge_unclipped.py
    python scripts/03_hydro_preprocess.py A --unclipped
    python scripts/04_reproject_to_metric.py --unclipped --metric-only
    python scripts/03_hydro_preprocess.py B downsample --unclipped

  keep-sea（推荐）：直接投影未掩膜原始 DEM，海面保留 0m 有效汇水面，
  只在 03 B 的累积/河网输出里掩掉，沿海流域不再被 nodata 海墙壅高：
    python scripts/04_reproject_to_metric.py --unclipped --metric-only --keep-sea
    python scripts/03_hydro_preprocess.py B downsample --unclipped --keep-sea

  只重算坡度/坡向、不动已投影 DEM（公式修订后使用）：
    python scripts/04_reproject_to_metric.py --terrain-only

依赖：rasterio numpy
"""

import argparse
import os
import numpy as np
import rasterio
from rasterio.warp import calculate_default_transform, reproject, Resampling
from rasterio.enums import Resampling as Res

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")

LAND_DEM = os.path.join(DATA_DIR, "guangxi_land_dem.tif")
RAW_DEM = os.path.join(DATA_DIR, "guangxi_dem.tif")
OUT_METRIC = os.path.join(DATA_DIR, "guangxi_land_metric.tif")
OUT_SLOPE = os.path.join(DATA_DIR, "slope_metric.tif")
OUT_ASPECT = os.path.join(DATA_DIR, "aspect_metric.tif")

# 未裁切拼接域（02b 产出）：--unclipped 时走这三个输入/输出
UNCLIPPED_LAND_DEM = os.path.join(DATA_DIR, "guangxi_unclipped_land_dem.tif")
UNCLIPPED_DEM = os.path.join(DATA_DIR, "guangxi_unclipped_dem.tif")
OUT_METRIC_UNCLIPPED = os.path.join(DATA_DIR, "guangxi_unclipped_metric.tif")
OUT_SLOPE_UNCLIPPED = os.path.join(DATA_DIR, "slope_unclipped_metric.tif")
OUT_ASPECT_UNCLIPPED = os.path.join(DATA_DIR, "aspect_unclipped_metric.tif")
# keep-sea：直接投影未掩膜的原始 DEM（海面=0 保留为有效汇水面）
OUT_METRIC_FLOW = os.path.join(DATA_DIR, "guangxi_flow_metric.tif")
OUT_METRIC_UNCLIPPED_FLOW = os.path.join(DATA_DIR, "guangxi_unclipped_flow_metric.tif")

NODATA = -9999

# ===== 目标投影选择：32649 / 32648 / albers =====
TARGET_CRS = "32649"
ALBERS_PROJ = (
    "+proj=aea +lat_1=24 +lat_2=26 +lat_0=23 +lon_0=108 "
    "+x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs"
)
# 输出米制像元间距（米）。GLO-30 约 30m，保持 30m 不做重采样加密。
TARGET_RESOLUTION_M = 30.0
# 地形连续表面使用双线性插值；不要用 nearest（会造成阶梯状假坡）。
RESAMPLE_METHOD = Resampling.bilinear
# ==================================================


def _pick_input(unclipped: bool = False, keep_sea: bool = False) -> str:
    if keep_sea:
        return UNCLIPPED_DEM if unclipped else RAW_DEM
    if unclipped:
        return UNCLIPPED_LAND_DEM if os.path.exists(UNCLIPPED_LAND_DEM) else UNCLIPPED_DEM
    return LAND_DEM if os.path.exists(LAND_DEM) else RAW_DEM


def reproject_metric(src_path: str, out_metric: str) -> None:
    print(f"[投影] 输入：{os.path.basename(src_path)}")

    with rasterio.open(src_path) as src:
        dst_crs = ALBERS_PROJ if TARGET_CRS == "albers" else f"EPSG:{TARGET_CRS}"
        transform, width, height = calculate_default_transform(
            src.crs, dst_crs, src.width, src.height, *src.bounds,
            resolution=TARGET_RESOLUTION_M,
        )
        meta = src.meta.copy()
        meta.update({
            "crs": dst_crs,
            "transform": transform,
            "width": width,
            "height": height,
            "dtype": "float32",
            "nodata": NODATA,
            "tiled": True,
            "blockxsize": 512,
            "blockysize": 512,
            "BIGTIFF": "IF_SAFER",
        })

        metric = np.full((height, width), NODATA, dtype="float32")
        reproject(
            source=rasterio.band(src, 1),
            destination=metric,
            src_transform=src.transform,
            src_crs=src.crs,
            dst_transform=transform,
            dst_crs=dst_crs,
            src_nodata=NODATA,
            dst_nodata=NODATA,
            resampling=RESAMPLE_METHOD,
        )

        with rasterio.open(out_metric, "w", **meta) as dst:
            dst.write(metric, 1)

        dx = abs(transform.a)
        dy = abs(transform.e)
        print(f"[投影完成] {out_metric}")
        print(f"[网格] {width}×{height}，像元间距 {dx:.2f} m × {dy:.2f} m")


def _invalid_3x3(valid: np.ndarray) -> np.ndarray:
    """中心或任一 8 邻居无效即判无效，对齐 GDAL slope 的 nodata 处理。

    旧版用全域均值填 nodata 邻域，会在边界生成 60–85° 假陡壁；这里改为把
    无效区外扩 1 像元（含栅格最外圈），不再产生任何插值补值。
    """
    bad = ~valid
    h, w = bad.shape
    padded = np.ones((h + 2, w + 2), dtype=bool)  # 最外圈按无效处理
    padded[1:-1, 1:-1] = bad
    out = np.zeros_like(bad)
    for dr in (0, 1, 2):
        for dc in (0, 1, 2):
            out |= padded[dr:dr + h, dc:dc + w]
    return out


def slope_aspect(metric_path: str, out_slope: str, out_aspect: str) -> None:
    with rasterio.open(metric_path) as src:
        dem = src.read(1)
        dx = np.float32(abs(src.transform.a))
        dy = np.float32(abs(src.transform.e))
        meta = src.meta.copy()

    valid = dem != NODATA
    invalid = _invalid_3x3(valid)

    # float32 全程运算：61M 像元级别下 float64 梯度会多吃 3 倍内存
    arr = dem.astype("float32")
    dzdx = np.zeros_like(arr)
    dzdy = np.zeros_like(arr)
    dzdx[:, 1:-1] = (arr[:, 2:] - arr[:, :-2]) / (2 * dx)
    dzdy[1:-1, :] = (arr[2:, :] - arr[:-2, :]) / (2 * dy)

    # 坡向（度，0=北，顺时针；平坦区 -1）
    # 必须先算坡向：下面的坡度计算会复用 dzdx 的内存，覆盖原始 x 梯度
    flat = np.hypot(dzdx, dzdy) < 1e-9
    aspect = np.arctan2(dzdy, -dzdx)
    np.degrees(aspect, out=aspect)
    np.subtract(90.0, aspect, out=aspect)
    np.mod(aspect, 360.0, out=aspect)
    aspect[flat] = -1
    aspect[invalid] = NODATA
    meta.update({"dtype": "float32", "nodata": NODATA})
    with rasterio.open(out_aspect, "w", **meta) as dst:
        dst.write(aspect.astype("float32"), 1)
    del aspect, flat

    # 坡度（度）
    slope = np.hypot(dzdx, dzdy, out=dzdx)
    np.arctan(slope, out=slope)
    np.degrees(slope, out=slope)
    slope[invalid] = NODATA
    meta.update({"dtype": "float32", "nodata": NODATA})
    with rasterio.open(out_slope, "w", **meta) as dst:
        dst.write(slope.astype("float32"), 1)
    del slope

    print(f"[坡度] {out_slope}；[坡向] {out_aspect}")
    print(f"[坡度] 无效环带像元 {int(invalid.sum())}（含最外圈），"
          f"有效 {int(valid.sum())}")


def main():
    parser = argparse.ArgumentParser(description="DEM 米制投影 + 坡度/坡向")
    parser.add_argument("--unclipped", action="store_true",
                        help="用 02b 未裁切拼接域（跨边界流程，解决边界壅水）")
    parser.add_argument("--metric-only", action="store_true",
                        help="只做米制投影，跳过坡度/坡向（未裁切大域通常只需要流程）")
    parser.add_argument("--keep-sea", action="store_true",
                        help="投影未掩膜原始 DEM，海面保留为 0m 有效汇水面（配合 03 B）")
    parser.add_argument("--terrain-only", action="store_true",
                        help="不重投影，直接用现有米制 DEM 重算坡度/坡向")
    args = parser.parse_args()
    if args.terrain_only and (args.metric_only or args.keep_sea):
        parser.error("--terrain-only 不能与 --metric-only / --keep-sea 同用")

    src_path = _pick_input(args.unclipped, args.keep_sea)
    if not os.path.exists(src_path):
        if args.keep_sea:
            hint = "02b_merge_unclipped.py（未裁切）或 clip_dem_guangxi.py（裁切）"
        elif args.unclipped:
            hint = "02b_merge_unclipped.py 与 03 阶段 A --unclipped"
        else:
            hint = "clip_dem_guangxi.py 与 03 阶段 A"
        raise FileNotFoundError(f"缺少输入 DEM：{src_path}；请先运行 {hint}")

    if args.keep_sea:
        metric_path = OUT_METRIC_UNCLIPPED_FLOW if args.unclipped else OUT_METRIC_FLOW
    elif args.unclipped:
        metric_path = OUT_METRIC_UNCLIPPED
    else:
        metric_path = OUT_METRIC
    slope_path = OUT_SLOPE_UNCLIPPED if args.unclipped else OUT_SLOPE
    aspect_path = OUT_ASPECT_UNCLIPPED if args.unclipped else OUT_ASPECT

    if args.terrain_only:
        if not os.path.exists(metric_path):
            raise FileNotFoundError(f"缺少已投影米制 DEM：{metric_path}")
        slope_aspect(metric_path, slope_path, aspect_path)
        return

    reproject_metric(src_path, metric_path)
    if args.metric_only or args.keep_sea:
        print("[跳过] 坡度/坡向（--metric-only / --keep-sea）")
    else:
        slope_aspect(metric_path, slope_path, aspect_path)
    print("提示：桂西片区请把 TARGET_CRS 改为 32648 重跑；全省对比图改用 albers。")


if __name__ == "__main__":
    main()
