# -*- coding: utf-8 -*-
"""
广西片区 DEM 批量裁剪 + 拼接 + （可选）高程基准修正脚本
=====================================================
用途：
  1. 批量裁剪 raw_dem/ 目录下所有 DEM 瓦片到广西行政边界；
  2. 拼接成一张广西全域 DEM；
  3. 可选：把 WGS84 大地高（椭球高）减去 EGM2008 高程异常 ζ，得到近似正常高（1985 国家高程基准）。

重要前提（先读文档《广西DEM实操指南》第 4 节）：
  - SRTM / AW3D30 / Copernicus DEM 下载下来的数值本身已经是"正高（相对大地水准面，近似平均海平面）"，
    不需要再减 ζ；只有当你手里的 DEM 明确标注为 WGS84 椭球高（大地高）时，才需要开启基准修正。
  - 风水峦头分析（山脊、山谷、坡度、汇水、相对高差）只关心相对地形，基准差厘米~米级不影响结论。

依赖安装：
  pip install rasterio geopandas numpy shapely

目录约定（相对脚本所在项目根目录）：
  data/raw_dem/        下载的原始 DEM 瓦片（.tif）
  data/guangxi.geojson 广西行政边界（阿里云 DataV 或天地图下载，adcode=450000）
  data/clipped/        裁剪后的瓦片（中间产物）
  data/guangxi_dem.tif 最终拼接结果
  data/egm2008.tif     （可选）EGM2008 高程异常栅格，做椭球高->正常高修正时才需要
"""

import os
import glob
import numpy as np
import rasterio
from rasterio.mask import mask
from rasterio.merge import merge
from rasterio.warp import reproject, Resampling
import geopandas as gpd

# ============ 配置区（按你的实际路径修改） ============
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

RAW_DEM_DIR = os.path.join(BASE_DIR, "data", "raw_dem")
CLIPPED_DIR = os.path.join(BASE_DIR, "data", "clipped")
BOUNDARY_GEOJSON = os.path.join(BASE_DIR, "data", "guangxi.geojson")
OUTPUT_MOSAIC = os.path.join(BASE_DIR, "data", "guangxi_dem.tif")

# 基准修正开关：
#   False = DEM 已是正高（SRTM/AW3D30/Copernicus 默认情况），直接使用，不做修正
#   True  = 输入为 WGS84 椭球高，需要减去 EGM2008 高程异常 ζ 得到正常高
DO_DATUM_CORRECTION = False
EGM2008_GRID = os.path.join(BASE_DIR, "data", "egm2008.tif")

NODATA = -9999
# ========================================================


def load_boundary(target_crs: str) -> gpd.GeoDataFrame:
    """读取广西边界，并投影到与 DEM 相同的坐标系。"""
    gdf = gpd.read_file(BOUNDARY_GEOJSON)
    if gdf.crs is None:
        gdf = gdf.set_crs(epsg=4326)
    gdf = gdf.to_crs(target_crs)
    return gdf


def clip_one(src_path: str, dst_path: str, boundary: gpd.GeoDataFrame) -> bool:
    """用行政边界裁剪单张 DEM 瓦片；瓦片不与边界相交则跳过。"""
    with rasterio.open(src_path) as src:
        geom = boundary.geometry.values
        try:
            out_image, out_transform = mask(
                src, geom, crop=True, nodata=NODATA, filled=True
            )
        except ValueError:
            # 瓦片与边界无交集
            return False

        out_meta = src.meta.copy()
        out_meta.update({
            "driver": "GTiff",
            "height": out_image.shape[1],
            "width": out_image.shape[2],
            "transform": out_transform,
            "nodata": NODATA,
        })

        os.makedirs(os.path.dirname(dst_path), exist_ok=True)
        with rasterio.open(dst_path, "w", **out_meta) as dst:
            dst.write(out_image)
        return True


def merge_tiles(tile_paths: list[str], out_path: str) -> None:
    """把裁剪后的瓦片拼接为一张全域 DEM。"""
    srcs = [rasterio.open(p) for p in tile_paths]
    mosaic, out_transform = merge(srcs, nodata=NODATA)

    meta = srcs[0].meta.copy()
    meta.update({
        "driver": "GTiff",
        "height": mosaic.shape[1],
        "width": mosaic.shape[2],
        "transform": out_transform,
        "nodata": NODATA,
    })

    with rasterio.open(out_path, "w", **meta) as dst:
        dst.write(mosaic)

    for s in srcs:
        s.close()


def datum_correct_ellipsoid_to_normalhigh(in_path: str, out_path: str, egm_path: str) -> None:
    """
    仅当输入为 WGS84 大地高（椭球高 H）时使用：
        正常高 H85 ≈ H - ζ(高程异常, EGM2008)
    注：1985 国家高程基准相对 EGM 模型还有厘米级系统差（广西约 -0.02 ~ -0.09 m），
    民间峦头用途可忽略；严格测绘需用广西似大地水准面精化模型 + GNSS 水准点拟合。
    """
    with rasterio.open(in_path) as dem, rasterio.open(egm_path) as egm:
        dem_arr = dem.read(1).astype("float64")
        geoid_zeta = np.empty_like(dem_arr)

        # 把 EGM 高程异常栅格重投影/重采样到 DEM 网格
        reproject(
            source=egm.read(1),
            destination=geoid_zeta,
            src_transform=egm.transform,
            src_crs=egm.crs,
            dst_transform=dem.transform,
            dst_crs=dem.crs,
            resampling=Resampling.bilinear,
        )

        valid = dem_arr != dem.nodata
        dem_arr[valid] = dem_arr[valid] - geoid_zeta[valid]
        dem_arr[~valid] = NODATA

        meta = dem.meta.copy()
        meta.update({"dtype": "float64", "nodata": NODATA})
        with rasterio.open(out_path, "w", **meta) as dst:
            dst.write(dem_arr, 1)


def main():
    tiles = sorted(glob.glob(os.path.join(RAW_DEM_DIR, "*.tif")))
    if not tiles:
        raise FileNotFoundError(f"未在 {RAW_DEM_DIR} 找到任何 .tif 瓦片")

    # 以第一张瓦片坐标系为基准，对齐边界
    with rasterio.open(tiles[0]) as first:
        boundary = load_boundary(first.crs.to_string())

    clipped = []
    for t in tiles:
        name = os.path.splitext(os.path.basename(t))[0] + ".tif"
        dst = os.path.join(CLIPPED_DIR, name)
        ok = clip_one(t, dst, boundary)
        if ok:
            clipped.append(dst)
            print(f"[裁剪完成] {os.path.basename(t)}")
        else:
            print(f"[跳过-无交集] {os.path.basename(t)}")

    if not clipped:
        raise RuntimeError("所有瓦片均未与广西边界相交，请检查边界 CRS 或瓦片范围")

    merge_tiles(clipped, OUTPUT_MOSAIC)
    print(f"[拼接完成] {OUTPUT_MOSAIC}")

    if DO_DATUM_CORRECTION:
        corrected = OUTPUT_MOSAIC.replace(".tif", "_h85.tif")
        datum_correct_ellipsoid_to_normalhigh(OUTPUT_MOSAIC, corrected, EGM2008_GRID)
        print(f"[基准修正完成] {corrected}")


if __name__ == "__main__":
    main()
