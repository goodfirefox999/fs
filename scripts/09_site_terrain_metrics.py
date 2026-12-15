# -*- coding: utf-8 -*-
"""
站点尺度地形指标（客观量，不输出吉凶评分）
=============================================================================
输入一个或多个站点（经纬度/GeoJSON/CSV）和已有的米制 DEM、坡度、坡向、
河网/汇流栅格，输出每个站点的：

  - 点位高程、坡度、坡向、汇流累积、到最近河道的距离
  - 方形窗口内的起伏、粗糙度、TPI、相对位置
  - 以站点朝向为准的前/后/左/右扇区统计（高差、更高像元比例、平均坡度）
  - 径向地平线角：前方开阔度、后方靠山高度角、左右围合、全向围合指数
  - 前方径向可见比例与最远可见距离（简化视线，不是完整视域分析）

重要边界：
  这些是地形几何量，不是“吉/凶”结论；阈值和流派解释必须另接有出处的
  规则包。脚本不会生成评分，也不会把指标改写成“靠山好/明堂差”的判断。

依赖：numpy rasterio scipy pyproj；GPKG 输出另需 geopandas/pyogrio。
运行示例：
  .venv-dem/bin/python scripts/09_site_terrain_metrics.py \
    --lonlat 109.98,22.27 --id bobai-demo --facing 180 \
    --dem data/guangxi_land_metric.tif \
    --slope data/slope_metric.tif --aspect data/aspect_metric.tif \
    --streams data/hydro_downsample/streams_5km2.tif \
    --flow-accum data/hydro_downsample/flow_accumulation.tif \
    --window 500 --radius 1000 --water-radius 3000 \
    --out data/fengshui/site_metrics.csv

自检（合成平地/均匀坡/山顶，不需要任何栅格）：
  .venv-dem/bin/python scripts/09_site_terrain_metrics.py --self-test
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.transform import Affine, rowcol
from rasterio.windows import Window, transform as window_transform
from scipy.ndimage import distance_transform_edt, map_coordinates

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

DEFAULT_DEM = DATA / "guangxi_land_metric.tif"
DEFAULT_SLOPE = DATA / "slope_metric.tif"
DEFAULT_ASPECT = DATA / "aspect_metric.tif"
DEFAULT_STREAMS = DATA / "hydro_downsample" / "streams_5km2.tif"
DEFAULT_FLOW = DATA / "hydro_downsample" / "flow_accumulation.tif"

ASPECT_NAMES = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")

FIELDS = [
    "id", "lon", "lat", "x_metric", "y_metric", "facing_deg",
    "elev_m", "slope_deg", "aspect_deg", "aspect_name",
    "flow_accum", "stream_dist_m", "on_stream", "stream_dist_censored",
    "win_radius_m", "win_mean_elev", "win_min_elev", "win_max_elev",
    "win_relief", "win_std_elev", "win_mean_slope", "win_max_slope",
    "win_mean_tri", "tpi_m", "relative_position",
    "sector_front_mean_diff", "sector_front_max_diff",
    "sector_front_higher_ratio", "sector_front_mean_slope",
    "sector_back_mean_diff", "sector_back_max_diff",
    "sector_back_higher_ratio", "sector_back_mean_slope",
    "sector_left_mean_diff", "sector_left_max_diff", "sector_left_mean_slope",
    "sector_right_mean_diff", "sector_right_max_diff", "sector_right_mean_slope",
    "horizon_front_mean_deg", "horizon_front_max_deg",
    "horizon_back_mean_deg", "horizon_back_max_deg",
    "horizon_left_max_deg", "horizon_right_max_deg",
    "horizon_all_mean_deg", "horizon_all_max_deg",
    "openness_front", "enclosure_index",
    "front_visible_fraction", "front_max_visible_m",
    "back_higher_ratio_ray", "front_lower_ratio_ray",
    "crs", "dem_path", "slope_path", "aspect_path",
    "streams_path", "flow_accum_path", "generated_utc",
]


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Compute objective site-scale terrain metrics from a metric DEM."
    )
    src = p.add_mutually_exclusive_group(required=False)
    src.add_argument("--sites", type=Path, help="GeoJSON or CSV of sites")
    src.add_argument("--lonlat", help="single site as lon,lat (EPSG:4326)")
    src.add_argument("--self-test", action="store_true",
                     help="run synthetic sanity checks and exit")
    p.add_argument("--sites-crs", default="EPSG:4326", help="CRS of --sites (default EPSG:4326)")
    p.add_argument("--id", default="site", help="id for --lonlat (default site)")
    p.add_argument("--facing", type=float, default=180.0,
                   help="facing azimuth in degrees, 0=N 90=E (default 180, south)")
    p.add_argument("--dem", type=Path, default=DEFAULT_DEM)
    p.add_argument("--slope", type=Path, default=DEFAULT_SLOPE)
    p.add_argument("--aspect", type=Path, default=DEFAULT_ASPECT)
    p.add_argument("--streams", type=Path, default=DEFAULT_STREAMS)
    p.add_argument("--flow-accum", type=Path, default=DEFAULT_FLOW)
    p.add_argument("--window", type=float, default=500.0, help="square window radius m (default 500)")
    p.add_argument("--radius", type=float, default=1000.0, help="horizon ray radius m (default 1000)")
    p.add_argument("--water-radius", type=float, default=3000.0,
                   help="stream search radius m (default 3000)")
    p.add_argument("--azimuth-step", type=float, default=22.5,
                   help="horizon ray step in degrees (default 22.5)")
    p.add_argument("--out", type=Path, default=DATA / "fengshui" / "site_metrics.csv")
    p.add_argument("--gpkg", type=Path, help="GeoPackage output; default <out>.gpkg")
    p.add_argument("--no-gpkg", action="store_true", help="skip GeoPackage output")
    p.add_argument("--meta", type=Path, help="metadata JSON; default <out>.meta.json")
    args = p.parse_args()

    if not 0 <= args.facing < 360:
        p.error("--facing must be in [0, 360)")
    for label in ("window", "radius", "water_radius"):
        if getattr(args, label) <= 0:
            p.error(f"--{label.replace('_', '-')} must be > 0")
    if not 0 < args.azimuth_step <= 90:
        p.error("--azimuth-step must be in (0, 90]")
    if args.self_test:
        return args
    if not args.sites and not args.lonlat:
        p.error("one of --sites, --lonlat, or --self-test is required")
    if not args.dem.exists():
        raise SystemExit(f"DEM not found: {args.dem}")
    for label, path in (("slope", args.slope), ("aspect", args.aspect)):
        if not path.exists():
            print(f"warning: {label} raster not found, will derive from DEM: {path}", file=sys.stderr)
    for label, path in (("streams", args.streams), ("flow-accum", args.flow_accum)):
        if not path.exists():
            print(f"warning: {label} raster not found, water metrics will be empty: {path}",
                  file=sys.stderr)
    return args


def angular_diff(a: float | np.ndarray, b: float) -> float | np.ndarray:
    d = np.abs((a - b + 180.0) % 360.0 - 180.0)
    return d


def aspect_name(deg: float) -> str:
    return ASPECT_NAMES[int(((deg + 22.5) % 360.0) // 45.0) % 8]


def load_sites(args: argparse.Namespace) -> list[dict[str, Any]]:
    sites: list[dict[str, Any]] = []
    if args.lonlat:
        lon_s, lat_s = args.lonlat.split(",")
        sites.append({
            "id": args.id,
            "lon": float(lon_s),
            "lat": float(lat_s),
            "facing": float(args.facing),
        })
        return sites

    path = args.sites
    if path.suffix.lower() in (".json", ".geojson"):
        data = json.loads(path.read_text(encoding="utf-8"))
        features = data.get("features", [])
        for i, feature in enumerate(features, 1):
            geom = feature.get("geometry") or {}
            if geom.get("type") != "Point":
                continue
            lon, lat = geom["coordinates"][:2]
            props = feature.get("properties") or {}
            sites.append({
                "id": str(props.get("id") or props.get("name") or f"site{i}"),
                "lon": float(lon),
                "lat": float(lat),
                "facing": float(props.get("facing", args.facing)),
            })
    elif path.suffix.lower() in (".csv", ".txt"):
        with path.open(encoding="utf-8-sig", newline="") as fh:
            for i, row in enumerate(csv.DictReader(fh), 1):
                sites.append({
                    "id": str(row.get("id") or row.get("name") or f"site{i}"),
                    "lon": float(row["lon"]),
                    "lat": float(row["lat"]),
                    "facing": float(row.get("facing") or args.facing),
                })
    else:
        raise SystemExit(f"unsupported sites format: {path}")
    if not sites:
        raise SystemExit(f"no point sites found in {path}")
    return sites


def read_window(src: rasterio.DatasetReader, x: float, y: float, radius: float
                ) -> tuple[np.ndarray, Any, int, int] | None:
    row, col = rowcol(src.transform, x, y)
    half = int(math.ceil(radius / max(abs(src.res[0]), abs(src.res[1])))) + 2
    row0 = max(0, row - half)
    row1 = min(src.height, row + half + 1)
    col0 = max(0, col - half)
    col1 = min(src.width, col + half + 1)
    if row0 >= row1 or col0 >= col1:
        return None
    win = Window(col0, row0, col1 - col0, row1 - row0)
    data = src.read(1, window=win, masked=True).astype("float64")
    return data.filled(np.nan), window_transform(win, src.transform), row0, col0


def world_to_pixel(transform: Any, xs: np.ndarray | float,
                   ys: np.ndarray | float) -> tuple[np.ndarray | float, np.ndarray | float]:
    if transform.b == 0 and transform.d == 0:
        # 整数行列索引指向像元中心，世界坐标→索引需再减半像元
        return ((xs - transform.c) / transform.a - 0.5,
                (ys - transform.f) / transform.e - 0.5)
    cols, rows = ~transform * (xs, ys)
    return cols - 0.5, rows - 0.5


def sample_bilinear(arr: np.ndarray, transform: Any, x: float, y: float) -> float:
    col_f, row_f = world_to_pixel(transform, x, y)
    if not (0 <= row_f <= arr.shape[0] - 1 and 0 <= col_f <= arr.shape[1] - 1):
        return float("nan")
    val = map_coordinates(arr, [[row_f], [col_f]], order=1, mode="nearest")[0]
    return float(val) if np.isfinite(val) else float("nan")


def sample_nearest(arr: np.ndarray, transform: Any, x: float, y: float) -> float:
    col, row = rowcol(transform, x, y)
    if not (0 <= row < arr.shape[0] and 0 <= col < arr.shape[1]):
        return float("nan")
    val = arr[row, col]
    return float(val) if np.isfinite(val) else float("nan")


def bearing_grid(shape: tuple[int, int], transform: Any, x0: float, y0: float
                 ) -> tuple[np.ndarray, np.ndarray]:
    rows, cols = np.indices(shape)
    xs = transform.c + (cols + 0.5) * transform.a
    ys = transform.f + (rows + 0.5) * transform.e
    dx = xs - x0
    dy = ys - y0
    bearing = (np.degrees(np.arctan2(dx, -dy)) + 360.0) % 360.0
    return bearing, np.hypot(dx, dy)


def tri_map(dem: np.ndarray) -> np.ndarray:
    total = np.zeros_like(dem)
    count = np.zeros_like(dem)
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy == 0 and dx == 0:
                continue
            shifted = np.roll(np.roll(dem, dy, axis=0), dx, axis=1)
            valid = np.isfinite(dem) & np.isfinite(shifted)
            total[valid] += (dem[valid] - shifted[valid]) ** 2
            count[valid] += 1
    out = np.full_like(dem, np.nan)
    ok = count > 0
    out[ok] = np.sqrt(total[ok] / count[ok])
    return out


def sector_stats(dem: np.ndarray, slope: np.ndarray, bearing: np.ndarray,
                 dist: np.ndarray, center: float, center_az: float,
                 half_width: float, max_dist: float) -> dict[str, float]:
    mask = (np.abs(angular_diff(bearing, center_az)) <= half_width) & (dist <= max_dist)
    mask &= np.isfinite(dem) & (dist > 0)
    if not mask.any():
        return {k: float("nan") for k in
                ("mean_diff", "max_diff", "higher_ratio", "mean_slope")}
    diff = dem[mask] - center
    return {
        "mean_diff": float(np.nanmean(diff)),
        "max_diff": float(np.nanmax(diff)),
        "higher_ratio": float(np.nanmean(diff > 0)),
        "mean_slope": float(np.nanmean(slope[mask])),
    }


def horizon_metrics(dem: np.ndarray, transform: Any, x0: float, y0: float,
                    z0: float, facing: float, radius: float,
                    azimuth_step: float) -> dict[str, float]:
    res = max(abs(transform.a), abs(transform.e))
    distances = np.arange(res, radius + res * 0.5, res)
    if distances.size == 0:
        distances = np.array([res])
    azimuths = np.arange(0.0, 360.0, azimuth_step)
    sin_a = np.sin(np.radians(azimuths))
    cos_a = np.cos(np.radians(azimuths))
    horizon = np.full(azimuths.shape, np.nan)
    visible_frac = np.full(azimuths.shape, np.nan)
    max_visible = np.full(azimuths.shape, np.nan)
    higher_frac = np.full(azimuths.shape, np.nan)
    lower_frac = np.full(azimuths.shape, np.nan)

    for i, (sa, ca) in enumerate(zip(sin_a, cos_a)):
        xs = x0 + distances * sa
        ys = y0 + distances * ca
        cols_f, rows_f = world_to_pixel(transform, xs, ys)
        inside = ((rows_f >= 0) & (rows_f <= dem.shape[0] - 1)
                  & (cols_f >= 0) & (cols_f <= dem.shape[1] - 1))
        if not inside.any():
            continue
        rows_f = rows_f[inside]
        cols_f = cols_f[inside]
        d = distances[inside]
        z = map_coordinates(dem, [rows_f, cols_f], order=1, mode="nearest")
        ok = np.isfinite(z)
        if not ok.any():
            continue
        z = z[ok]
        d = d[ok]
        angles = np.degrees(np.arctan2(z - z0, d))
        running = np.maximum.accumulate(np.maximum(angles, -90.0))
        before = np.concatenate(([-90.0], running[:-1]))
        visible = angles >= before - 0.05
        horizon[i] = float(np.max(angles))
        visible_frac[i] = float(visible.mean())
        if visible.any():
            max_visible[i] = float(d[visible].max())
        higher_frac[i] = float(np.mean(z > z0))
        lower_frac[i] = float(np.mean(z < z0))

    def sel(center_az: float, half: float) -> np.ndarray:
        return np.abs(angular_diff(azimuths, center_az)) <= half

    front = sel(facing, 45.0)
    back = sel((facing + 180.0) % 360.0, 45.0)
    left = sel((facing - 90.0) % 360.0, 30.0)
    right = sel((facing + 90.0) % 360.0, 30.0)
    all_ok = np.isfinite(horizon)

    def mean_of(mask: np.ndarray, arr: np.ndarray) -> float:
        use = mask & np.isfinite(arr)
        return float(np.nanmean(arr[use])) if use.any() else float("nan")

    def max_of(mask: np.ndarray, arr: np.ndarray) -> float:
        use = mask & np.isfinite(arr)
        return float(np.nanmax(arr[use])) if use.any() else float("nan")

    front_mean = mean_of(front, horizon)
    all_positive = np.where(all_ok, np.maximum(horizon, 0.0), np.nan)
    enclosure = mean_of(all_ok, all_positive) / 90.0
    return {
        "horizon_front_mean_deg": front_mean,
        "horizon_front_max_deg": max_of(front, horizon),
        "horizon_back_mean_deg": mean_of(back, horizon),
        "horizon_back_max_deg": max_of(back, horizon),
        "horizon_left_max_deg": max_of(left, horizon),
        "horizon_right_max_deg": max_of(right, horizon),
        "horizon_all_mean_deg": mean_of(all_ok, horizon),
        "horizon_all_max_deg": max_of(all_ok, horizon),
        "openness_front": 1.0 - min(max(front_mean / 90.0, 0.0), 1.0)
        if np.isfinite(front_mean) else float("nan"),
        "enclosure_index": min(max(enclosure, 0.0), 1.0)
        if np.isfinite(enclosure) else float("nan"),
        "front_visible_fraction": mean_of(front, visible_frac),
        "front_max_visible_m": max_of(front, max_visible),
        "back_higher_ratio_ray": mean_of(back, higher_frac),
        "front_lower_ratio_ray": mean_of(front, lower_frac),
    }


def water_metrics(args: argparse.Namespace, x: float, y: float) -> dict[str, float | bool]:
    out: dict[str, float | bool] = {
        "stream_dist_m": float("nan"),
        "on_stream": False,
        "stream_dist_censored": True,
    }
    if not args.streams.exists():
        return out
    with rasterio.open(args.streams) as src:
        win = read_window(src, x, y, args.water_radius)
        if win is None:
            return out
        arr, transform, _, _ = win
        stream = np.isfinite(arr) & (arr > 0)
        if not stream.any():
            out["stream_dist_m"] = float(args.water_radius)
            return out
        dist = distance_transform_edt(~stream) * max(abs(src.res[0]), abs(src.res[1]))
        d = sample_nearest(dist, transform, x, y)
        out["stream_dist_m"] = d
        out["on_stream"] = bool(np.isfinite(d) and d <= max(abs(src.res[0]), abs(src.res[1])))
        out["stream_dist_censored"] = False
        return out


def flow_value(args: argparse.Namespace, x: float, y: float) -> float:
    if not args.flow_accum.exists():
        return float("nan")
    with rasterio.open(args.flow_accum) as src:
        win = read_window(src, x, y, 120.0)
        if win is None:
            return float("nan")
        arr, transform, _, _ = win
        return sample_nearest(arr, transform, x, y)


def site_metrics(site: dict[str, Any], args: argparse.Namespace,
                 transformer: Transformer) -> dict[str, Any] | None:
    x, y = transformer.transform(site["lon"], site["lat"])
    facing = float(site.get("facing", args.facing)) % 360.0
    with rasterio.open(args.dem) as dem_src:
        win = read_window(dem_src, x, y, max(args.window, args.radius))
        if win is None:
            return None
        dem, transform, _, _ = win
        crs = dem_src.crs.to_string()
        res = max(abs(dem_src.res[0]), abs(dem_src.res[1]))
    z0 = sample_bilinear(dem, transform, x, y)
    if not np.isfinite(z0):
        print(f"warning: site {site['id']} falls on DEM nodata, skipped", file=sys.stderr)
        return None

    gy, gx = np.gradient(dem, res, res)
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    slope_transform = transform
    if args.slope.exists():
        with rasterio.open(args.slope) as slope_src:
            slope_win = read_window(slope_src, x, y, max(args.window, args.radius))
        if slope_win is not None:
            candidate, candidate_transform, _, _ = slope_win
            if candidate.shape == dem.shape:
                slope = candidate
                slope_transform = candidate_transform
    slope0 = sample_bilinear(slope, slope_transform, x, y)
    if not np.isfinite(slope0):
        slope0 = sample_bilinear(slope, transform, x, y)

    aspect = (90.0 - np.degrees(np.arctan2(gy, -gx))) % 360.0
    aspect[np.hypot(gx, gy) < 1e-9] = np.nan
    aspect_transform = transform
    if args.aspect.exists():
        with rasterio.open(args.aspect) as aspect_src:
            aspect_win = read_window(aspect_src, x, y, max(args.window, args.radius))
        if aspect_win is not None:
            candidate, candidate_transform, _, _ = aspect_win
            if candidate.shape == dem.shape:
                aspect = candidate
                aspect_transform = candidate_transform
    aspect0 = sample_nearest(aspect, aspect_transform, x, y)
    if not np.isfinite(aspect0) or aspect0 < 0:
        aspect0 = float("nan")

    bearing, dist = bearing_grid(dem.shape, transform, x, y)
    win_mask = np.isfinite(dem) & (dist <= args.window)
    win_mask &= np.isfinite(slope)
    win_values = dem[win_mask]
    if win_values.size == 0:
        return None
    win_mean = float(np.nanmean(win_values))
    win_min = float(np.nanmin(win_values))
    win_max = float(np.nanmax(win_values))
    win_relief = win_max - win_min
    win_std = float(np.nanstd(win_values))
    tpi = z0 - win_mean
    relative_position = (z0 - win_min) / win_relief if win_relief > 1e-6 else 0.5

    tri = tri_map(dem)
    tri_mean = float(np.nanmean(tri[win_mask])) if np.isfinite(tri[win_mask]).any() else float("nan")

    sectors: dict[str, float] = {}
    for name, center, half in (
        ("front", facing, 45.0),
        ("back", (facing + 180.0) % 360.0, 45.0),
        ("left", (facing - 90.0) % 360.0, 30.0),
        ("right", (facing + 90.0) % 360.0, 30.0),
    ):
        st = sector_stats(dem, slope, bearing, dist, z0, center, half, args.window)
        for key, value in st.items():
            sectors[f"sector_{name}_{key}"] = value

    horizon = horizon_metrics(dem, transform, x, y, z0, facing, args.radius,
                              args.azimuth_step)
    water = water_metrics(args, x, y)
    flow = flow_value(args, x, y)

    record: dict[str, Any] = {
        "id": site["id"],
        "lon": round(float(site["lon"]), 7),
        "lat": round(float(site["lat"]), 7),
        "x_metric": round(x, 2),
        "y_metric": round(y, 2),
        "facing_deg": round(facing, 1),
        "elev_m": round(z0, 2),
        "slope_deg": round(slope0, 2),
        "aspect_deg": round(aspect0, 1) if np.isfinite(aspect0) else None,
        "aspect_name": aspect_name(aspect0) if np.isfinite(aspect0) else None,
        "flow_accum": round(flow, 3) if np.isfinite(flow) else None,
        "stream_dist_m": round(float(water["stream_dist_m"]), 1)
        if np.isfinite(water["stream_dist_m"]) else None,
        "on_stream": bool(water["on_stream"]),
        "stream_dist_censored": bool(water["stream_dist_censored"]),
        "win_radius_m": args.window,
        "win_mean_elev": round(win_mean, 2),
        "win_min_elev": round(win_min, 2),
        "win_max_elev": round(win_max, 2),
        "win_relief": round(win_relief, 2),
        "win_std_elev": round(win_std, 2),
        "win_mean_slope": round(float(np.nanmean(slope[win_mask])), 2),
        "win_max_slope": round(float(np.nanmax(slope[win_mask])), 2),
        "win_mean_tri": round(tri_mean, 2) if np.isfinite(tri_mean) else None,
        "tpi_m": round(tpi, 2),
        "relative_position": round(relative_position, 4),
        "crs": crs,
        "dem_path": str(args.dem),
        "slope_path": str(args.slope) if args.slope.exists() else "",
        "aspect_path": str(args.aspect) if args.aspect.exists() else "",
        "streams_path": str(args.streams) if args.streams.exists() else "",
        "flow_accum_path": str(args.flow_accum) if args.flow_accum.exists() else "",
        "generated_utc": datetime.now(timezone.utc).isoformat(),
    }
    for key, value in sectors.items():
        record[key] = round(value, 4) if np.isfinite(value) else None
    for key, value in horizon.items():
        record[key] = round(value, 3) if np.isfinite(value) else None
    return record


def write_csv(path: Path, records: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=FIELDS, extrasaction="ignore")
        writer.writeheader()
        for record in records:
            writer.writerow(record)


def write_gpkg(path: Path, records: list[dict[str, Any]]) -> None:
    try:
        import geopandas as gpd
        from shapely.geometry import Point
    except Exception as exc:
        print(f"warning: GeoPackage skipped ({exc})", file=sys.stderr)
        return
    rows = []
    for record in records:
        row = dict(record)
        rows.append(row)
    gdf = gpd.GeoDataFrame(
        rows,
        geometry=[Point(r["lon"], r["lat"]) for r in rows],
        crs="EPSG:4326",
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    gdf.to_file(path, layer="site_metrics", driver="GPKG")


def _synthetic_grid(shape: tuple[int, int], transform: Affine
                    ) -> tuple[np.ndarray, np.ndarray]:
    rows, cols = np.indices(shape)
    xs = transform.c + (cols + 0.5) * transform.a
    ys = transform.f + (rows + 0.5) * transform.e
    return xs, ys


def run_self_test() -> int:
    checks: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, detail: str) -> None:
        checks.append((name, bool(ok), detail))
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {detail}")

    res = 30.0
    shape = (200, 200)
    transform = Affine(res, 0, 0.0, 0, -res, shape[0] * res)
    xs, ys = _synthetic_grid(shape, transform)
    xc, yc = transform * (100.5, 100.5)
    z0 = 100.0

    flat = np.full(shape, z0)
    got = sample_bilinear(flat, transform, xc, yc)
    check("flat center sample", abs(got - z0) < 1e-9, f"z={got:.6f}")

    slope_deg = 10.0
    plane = z0 + np.tan(np.radians(slope_deg)) * (xs - xc)
    exact = float(plane[100, 100])
    got = sample_bilinear(plane, transform, xc, yc)
    check("pixel-center sampling", abs(got - exact) < 1e-6,
          f"expected {exact:.4f}, got {got:.4f}")
    got = sample_bilinear(plane, transform, xc + res * 0.5, yc)
    expected_mid = exact + np.tan(np.radians(slope_deg)) * res * 0.5
    check("bilinear half-pixel", abs(got - expected_mid) < 1e-6, f"got {got:.4f}")

    h_flat = horizon_metrics(flat, transform, xc, yc, z0, 270.0, 1000.0, 22.5)
    check("flat horizon", abs(h_flat["horizon_front_mean_deg"]) < 1e-6,
          f"front_mean={h_flat['horizon_front_mean_deg']:.4f}°")
    check("flat visibility", h_flat["front_visible_fraction"] > 0.999,
          f"visible={h_flat['front_visible_fraction']:.3f}")

    h_plane = horizon_metrics(plane, transform, xc, yc, exact, 270.0, 1000.0, 22.5)
    front = h_plane["horizon_front_mean_deg"]
    back = h_plane["horizon_back_mean_deg"]
    check("downhill slope horizon negative", -12.0 < front < -6.0, f"front_mean={front:.3f}°")
    check("uphill slope horizon positive", 6.0 < back < 12.0, f"back_mean={back:.3f}°")
    check("slope front/back symmetric", abs(front + back) < 1.5, f"sum={front + back:.3f}°")
    check("no occlusion on plane", h_plane["front_visible_fraction"] > 0.999,
          f"visible={h_plane['front_visible_fraction']:.3f}")

    dist = np.hypot(xs - xc, ys - yc)
    cone = 500.0 - 0.2 * dist
    peak = float(cone[100, 100])
    h_cone = horizon_metrics(cone, transform, xc, yc, peak, 270.0, 1000.0, 22.5)
    expected = -math.degrees(math.atan(0.2))
    front = h_cone["horizon_front_mean_deg"]
    check("hilltop cone horizon", abs(front - expected) < 0.5,
          f"expected ~{expected:.2f}°, got {front:.3f}°")
    check("hilltop visibility", h_cone["front_visible_fraction"] > 0.95,
          f"visible={h_cone['front_visible_fraction']:.3f}")
    check("hilltop enclosure near zero", h_cone["enclosure_index"] < 0.01,
          f"enclosure={h_cone['enclosure_index']:.4f}")

    failed = [name for name, ok, _ in checks if not ok]
    print(f"\n{len(checks) - len(failed)}/{len(checks)} checks passed")
    return 0 if not failed else 1


def main() -> int:
    args = parse_args()
    if args.self_test:
        return run_self_test()
    sites = load_sites(args)
    with rasterio.open(args.dem) as src:
        dem_crs = src.crs
        dem_res = abs(src.res[0])
    transformer = Transformer.from_crs(args.sites_crs, dem_crs, always_xy=True)

    records: list[dict[str, Any]] = []
    for site in sites:
        record = site_metrics(site, args, transformer)
        if record is None:
            continue
        records.append(record)
        print(f"{record['id']}: elev={record['elev_m']}m "
              f"slope={record['slope_deg']}° "
              f"stream={record['stream_dist_m']}m "
              f"front_horizon={record['horizon_front_mean_deg']}° "
              f"back_horizon={record['horizon_back_max_deg']}°")

    if not records:
        raise SystemExit("no valid sites; nothing written")
    write_csv(args.out, records)
    print(f"csv: {args.out} ({len(records)} sites)")

    if not args.no_gpkg:
        gpkg = args.gpkg or args.out.with_suffix(".gpkg")
        write_gpkg(gpkg, records)
        if gpkg.exists():
            print(f"gpkg: {gpkg}")

    meta_path = args.meta or args.out.with_suffix(".meta.json")
    meta = {
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "description": "Objective site-scale terrain metrics; no Feng Shui verdicts.",
        "parameters": {
            "facing_deg": args.facing,
            "window_m": args.window,
            "radius_m": args.radius,
            "water_radius_m": args.water_radius,
            "azimuth_step_deg": args.azimuth_step,
        },
        "sources": {
            "dem": str(args.dem),
            "slope": str(args.slope) if args.slope.exists() else None,
            "aspect": str(args.aspect) if args.aspect.exists() else None,
            "streams": str(args.streams) if args.streams.exists() else None,
            "flow_accum": str(args.flow_accum) if args.flow_accum.exists() else None,
        },
        "crs": str(dem_crs),
        "dem_resolution_m": dem_res,
        "notes": [
            "Horizon metrics are radial geometric approximations, not full viewshed analysis.",
            "stream_dist_m is right-censored at water_radius if no stream is found in the window.",
            "flow_accum units follow the input raster (cells at its own resolution).",
        ],
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
                         encoding="utf-8")
    print(f"meta: {meta_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
