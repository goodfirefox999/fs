# -*- coding: utf-8 -*-
"""
未裁切 DEM 拼接（02b）
=============================================================================
把 data/raw_dem/ 下的 Copernicus GLO-30 瓦片原样拼接成一张完整拼接域，
不套广西行政边界、不裁剪中间瓦片。

为什么需要这一步：
  03 阶段 A 与 04 的默认输入都是按 DataV 行政边界裁切后的 guangxi_dem.tif。
  裁切把出境河口封死在省界上，priority flood 对无出口流域只能填到溢出口，
  实测最大填高 +2110.9 m。正确做法是在完整拼接域上做掩膜、填洼、流向、
  汇积，最后再按行政边界裁切成果。

输出：
  data/guangxi_unclipped_dem.tif
    EPSG:4326，float32，nodata=-9999，范围=全部瓦片并集（天然外扩约半度到一度）

后续：
  python scripts/03_hydro_preprocess.py A --unclipped
  python scripts/04_reproject_to_metric.py --unclipped
  python scripts/03_hydro_preprocess.py B downsample --unclipped

依赖：rasterio numpy
"""

import glob
import os

import numpy as np
import rasterio
from rasterio.merge import merge

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
RAW_DEM_DIR = os.path.join(DATA_DIR, "raw_dem")
OUTPUT_MOSAIC = os.path.join(DATA_DIR, "guangxi_unclipped_dem.tif")

NODATA = -9999


def main() -> None:
    tiles = sorted(glob.glob(os.path.join(RAW_DEM_DIR, "*.tif")))
    if not tiles:
        raise FileNotFoundError(f"未在 {RAW_DEM_DIR} 找到任何 .tif 瓦片")

    srcs = [rasterio.open(p) for p in tiles]
    try:
        crs = srcs[0].crs
        res = srcs[0].res
        bad = [s.name for s in srcs if s.crs != crs or s.res != res]
        if bad:
            raise RuntimeError(f"瓦片 CRS/分辨率不一致，无法直接拼接：{bad[:3]}")

        mosaic, transform = merge(
            srcs, nodata=NODATA, dtype="float32", res=res,
            method="first", target_aligned_pixels=True,
        )
    finally:
        for s in srcs:
            s.close()

    meta = {
        "driver": "GTiff",
        "dtype": "float32",
        "nodata": NODATA,
        "crs": crs,
        "transform": transform,
        "width": mosaic.shape[2],
        "height": mosaic.shape[1],
        "count": 1,
        "tiled": True,
        "blockxsize": 512,
        "blockysize": 512,
        "BIGTIFF": "IF_SAFER",
    }
    os.makedirs(os.path.dirname(OUTPUT_MOSAIC), exist_ok=True)
    with rasterio.open(OUTPUT_MOSAIC, "w", **meta) as dst:
        dst.write(mosaic[0].astype("float32"), 1)

    valid = mosaic[0] != NODATA
    print(f"[拼接完成] {OUTPUT_MOSAIC}")
    print(f"[瓦片] {len(tiles)} 张；网格 {mosaic.shape[2]}×{mosaic.shape[1]}；"
          f"范围 {[round(v, 3) for v in (transform.c, transform.f + transform.e * mosaic.shape[1], transform.c + transform.a * mosaic.shape[2], transform.f)]}")
    print(f"[有效像元] {int(valid.sum())}；nodata {int((~valid).sum())}")
    print("[下一步] 03 A --unclipped -> 04 --unclipped -> 03 B downsample --unclipped")


if __name__ == "__main__":
    main()
