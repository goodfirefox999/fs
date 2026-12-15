# -*- coding: utf-8 -*-
"""
Copernicus GLO-30 瓦片清单自动生成（广西 / 东扩广东）
=============================================================================
按边界 bbox 与可选行政边界 GeoJSON 自动求交，生成完整瓦片编号与 S3 公网 URL，
避免手抄经度尾段 _00 导致 404。

瓦片命名（官方规则，AWS 公开桶实测）：
  短编号（下载器用）：N{lat:02d}_00_E{lon:03d}_00
  文件/目录：Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM[.tif]
  说明：COG_10 = 1 弧秒 ≈ 30m（GLO-30）；COG_30 = 3 弧秒（GLO-90），
        旧版把"30 米"错编成编号 30，导致整批 404。
  URL：https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/
       Copernicus_DSM_COG_10_N20_00_E104_00_DEM/Copernicus_DSM_COG_10_N20_00_E104_00_DEM.tif

模式：
  guangxi  ：广西范围（与现有 38 张清单口径一致，按边界求交）
  expand_gd：广西 + 东扩至 E115（覆盖粤西云雾山、粤北南岭），跳过边界求交

输出：
  scripts/dem_tiles_guangxi.txt        纯编号一列（匹配 fetch_dem_tiles.py）
  scripts/dem_tiles_guangxi_urls.txt   编号 + URL 对照
  HEAD 探测 404 的纯海面瓦片自动剔除；追加模式与现有清单合并去重、不覆盖。
"""

import os
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import geopandas as gpd
from shapely.geometry import box

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")
SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))

BOUNDARY_GEOJSON = os.path.join(DATA_DIR, "guangxi.geojson")
OUT_LIST = os.path.join(SCRIPTS_DIR, "dem_tiles_guangxi.txt")
OUT_URLS = os.path.join(SCRIPTS_DIR, "dem_tiles_guangxi_urls.txt")

S3_BASE = "https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com"

# 范围配置：(lon_min, lon_max, lat_min, lat_max)，图幅按西南角整数经度生成
MODES = {
    "guangxi": (104, 112, 20, 26),
    "expand_gd": (104, 115, 20, 26),
}

MODE = "guangxi"  # guangxi | expand_gd
# 东扩模式按规格跳过广西边界求交（否则广东段瓦片会被整体剔除）
USE_BOUNDARY_INTERSECT = MODE != "expand_gd"
# 是否 HEAD 探测新瓦片、剔除纯海面 404
CHECK_EXISTENCE_HTTP = True
PROBE_WORKERS = 8
# 是否把新编号追加合并进现有清单（False 时只保留本次候选）
APPEND_EXISTING = True
# ============================================


def tile_id(lat: int, lon: int) -> str:
    return f"N{lat:02d}_00_E{lon:03d}_00"


def tile_file(lat: int, lon: int) -> str:
    return f"Copernicus_DSM_COG_10_{tile_id(lat, lon)}_DEM"


def tile_url(lat: int, lon: int) -> str:
    name = tile_file(lat, lon)
    return f"{S3_BASE}/{name}/{name}.tif"


def _head_ok(lat: int, lon: int) -> bool:
    req = urllib.request.Request(tile_url(lat, lon), method="HEAD")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status == 200
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return False
        print(f"[HEAD 警告] {tile_id(lat, lon)} HTTP {e.code}，保留")
        return True
    except Exception as e:
        print(f"[HEAD 警告] {tile_id(lat, lon)} {type(e).__name__}，保留")
        return True


def _existing_ids() -> set:
    if not os.path.exists(OUT_LIST):
        return set()
    with open(OUT_LIST, encoding="utf-8") as f:
        return {line.strip() for line in f
                if line.strip() and not line.startswith("#")}


def main() -> None:
    lon_min, lon_max, lat_min, lat_max = MODES[MODE]

    boundary_geom = None
    if USE_BOUNDARY_INTERSECT and os.path.exists(BOUNDARY_GEOJSON):
        boundary = gpd.read_file(BOUNDARY_GEOJSON).to_crs("EPSG:4326")
        boundary_geom = boundary.union_all()

    candidates = []
    for lat in range(lat_min, lat_max + 1):
        for lon in range(lon_min, lon_max + 1):
            if boundary_geom is not None and not box(lon, lat, lon + 1, lat + 1).intersects(boundary_geom):
                continue
            candidates.append((lat, lon))

    existing = _existing_ids()
    new = [(la, lo) for la, lo in candidates if tile_id(la, lo) not in existing]

    kept = set()
    if CHECK_EXISTENCE_HTTP and new:
        print(f"[HEAD] 探测 {len(new)} 张新瓦片（已有 {len(existing)} 张不重复探测）")
        with ThreadPoolExecutor(max_workers=PROBE_WORKERS) as pool:
            oks = list(pool.map(lambda p: _head_ok(*p), new))
        kept = {tile_id(la, lo) for (la, lo), ok in zip(new, oks) if ok}
        dropped = [tile_id(la, lo) for (la, lo), ok in zip(new, oks) if not ok]
        if dropped:
            print(f"[HEAD] 剔除海面/缺图 {len(dropped)} 张：{' '.join(dropped[:10])}"
                  + (" ..." if len(dropped) > 10 else ""))
    else:
        kept = {tile_id(la, lo) for la, lo in new}

    final = (existing | kept) if APPEND_EXISTING else kept
    rows = sorted(
        final,
        key=lambda t: (int(t[1:3]), int(t.split("E")[1][:3])),
    )

    with open(OUT_LIST, "w", encoding="utf-8") as f:
        f.write("# Copernicus DEM GLO-30 1x1 图幅（编号=西南角 lat/lon），"
                "一行一张，供 fetch_dem_tiles.py 读取\n")
        for tid in rows:
            f.write(tid + "\n")

    with open(OUT_URLS, "w", encoding="utf-8") as f:
        f.write("# tile_id\turl\n")
        for tid in rows:
            lat, lon = int(tid[1:3]), int(tid.split("E")[1][:3])
            f.write(f"{tid}\t{tile_url(lat, lon)}\n")

    print(f"[清单模式] {MODE}，候选 {len(candidates)}，已有 {len(existing)}，"
          f"新增 {len(kept)}，合并后共 {len(rows)} 张")
    print(f"[输出] {OUT_LIST}")
    print(f"[URL]  {OUT_URLS}")


if __name__ == "__main__":
    main()