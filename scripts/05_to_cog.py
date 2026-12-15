# -*- coding: utf-8 -*-
"""
DEM 转 Cloud Optimized GeoTIFF（COG，v3）
=============================================================================
用途：把 2GB 级普通 GTiff 压缩为可流式访问、内置金字塔的 COG，便于拷给同事、
      放服务器或对象存储按需读取，QGIS / 前端瓦片服务直接打开不卡顿。

DEM 压缩要点（与影像不同）：
  - 高程是连续浮点值，【禁止 JPEG 有损压缩】，会造成高程跳变；
  - DEFLATE + PREDICTOR=3（浮点预测器，GDAL 官方推荐给浮点高程），
    比 PREDICTOR=2 的水平差分更适合 float32；
  - 瓦片 1024×1024（对齐 GLO-30 官方 COG 规范，且必须被 16 整除）；
  - OVERVIEWS=AUTO 内置多级概视图，概视图用平均重采样；
  - 超过 4GB 自动启用 BIGTIFF。

v3 修正（rasterio 1.5.2 源码核对）：
  rio_copy 签名是 copy(src, dst, driver=None, strict=True, **creation_options)，
  没有 creation_options / copy_src_overviews 关键字；旧写法会把压缩参数整体吞掉。
  这里全部作为 kwargs 直传。

依赖：rasterio（GDAL 需带 COG 驱动，QGIS 自带 GDAL 一般已包含）。

输入（默认原始拼接 DEM，可改成米制 DEM）：
  data/guangxi_dem.tif
输出：
  data/guangxi_dem_cog.tif
"""

import os
import rasterio
from rasterio.shutil import copy as rio_copy

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")

INPUT_DEM = os.path.join(DATA_DIR, "guangxi_dem.tif")
OUTPUT_COG = os.path.join(DATA_DIR, "guangxi_dem_cog.tif")

# COG 创建选项：全部作为 kwargs 直传 rio_copy
COG_CREATION = {
    "COMPRESS": "DEFLATE",
    "PREDICTOR": "3",
    "BLOCKSIZE": "1024",
    "BIGTIFF": "IF_SAFER",
    "OVERVIEWS": "AUTO",
    "RESAMPLING": "AVERAGE",
    "TILED": "YES",
}


def human_size(n: float) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024:
            return f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} TB"


def main() -> None:
    if not os.path.exists(INPUT_DEM):
        raise FileNotFoundError(f"缺少输入：{INPUT_DEM}")

    src_size = os.path.getsize(INPUT_DEM)

    with rasterio.open(INPUT_DEM) as src:
        rio_copy(src, OUTPUT_COG, driver="COG", **COG_CREATION)

    out_size = os.path.getsize(OUTPUT_COG)
    ratio = out_size / src_size * 100
    print(f"[COG 完成] {OUTPUT_COG}")
    print(f"[体积] 原始 {human_size(src_size)} -> COG {human_size(out_size)}（{ratio:.1f}%）")
    print("[说明] COG 内置金字塔；如需对象存储流式读取，直接上传 .tif 即可，无需单独 .ovr。")
    with rasterio.open(OUTPUT_COG) as dst:
        tags = dst.tags(ns="IMAGE_STRUCTURE")
        print(f"[校验] 压缩={dst.compression}，预测器={tags.get('PREDICTOR')}，"
              f"块={dst.block_shapes[0]}，概视图={len(dst.overviews(1))} 级")


if __name__ == "__main__":
    main()