# -*- coding: utf-8 -*-
"""
风水地形指标核心（独立 Python 模块）
=============================================================================
以 limi124/shanshui-mingtang-fengshui-gis 的后端统计口径为骨架，保留：
  - 高程统计：mean / max / min / relief / std / roughness(std/mean)
  - 坡度、坡向、优势坡向（改为圆统计，避免 0°/360° 断裂）
  - 起伏度：分析窗 max-min，另加多尺度局部起伏
  - 水系：到最近河网的距离、方位、八向名称
并补上原仓库没有的两项确定性能力：
  - 河网来水/去水方向：沿 D8 flow_dir 上溯/下溯主支，给出方位与河道长度
  - 栅格产品：多尺度起伏度、水系距离/方位，可直接在 QGIS 中打开

重要边界：
  全部输出是地形几何量，不含吉凶评分，也不把“靠山/明堂/得水”写成判断。
  评分必须另接有出处的规则包。

依赖：numpy scipy rasterio pyproj；GPKG 输出另需 geopandas。

运行：
  .venv-dem/bin/python scripts/fengshui_terrain.py self-test
  .venv-dem/bin/python scripts/fengshui_terrain.py site \
    --dem data/guangxi_land_metric.tif \
    --lonlat 109.98,22.27 --id bobai-demo \
    --streams data/hydro_downsample/streams_5km2.tif \
    --flow-dir data/hydro_downsample/flow_dir.tif \
    --flow-accum data/hydro_downsample/flow_accumulation.tif \
    --window 500 --water-radius 5000 --channel-distance 5000 \
    --out data/fengshui/fengshui_site_metrics.csv
  .venv-dem/bin/python scripts/fengshui_terrain.py raster \
    --dem data/gedtm30/gedtm30_32649.tif \
    --windows 150,500,1000 \
    --relief-out data/fengshui/relief_multiscale.tif \
    --streams data/hydro_window/streams_5km2.tif \
    --water-out data/fengshui/water_distance_bearing.tif \
    --mask data/gedtm30/gedtm30_32649.tif
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Sequence

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.transform import Affine, rowcol
from rasterio.windows import Window, transform as window_transform
from scipy.ndimage import distance_transform_edt, maximum_filter, minimum_filter, uniform_filter

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

DEFAULT_DEM = DATA / "guangxi_land_metric.tif"
DEFAULT_STREAMS = DATA / "hydro_downsample" / "streams_5km2.tif"
DEFAULT_FLOW_DIR = DATA / "hydro_downsample" / "flow_dir.tif"
DEFAULT_FLOW_ACC = DATA / "hydro_downsample" / "flow_accumulation.tif"

NODATA = -9999.0
ASPECT_NAMES = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")

# 圆统计集中度低于此值时，坡向接近均匀分布，不构成“优势方向”。
# 0.25 是本项目的使用门槛，不是统计学的通用显著性阈值：低于它时
# dominant_aspect 输出“无”，方位角不出数，避免把噪音当结论。
ASPECT_CONCENTRATION_MIN = 0.25

# pysheds D8 编码：E=1, SE=2, S=4, SW=8, W=16, NW=32, N=64, NE=128
D8_OFFSETS = {
    1: (0, 1),
    2: (1, 1),
    4: (1, 0),
    8: (1, -1),
    16: (0, -1),
    32: (-1, -1),
    64: (-1, 0),
    128: (-1, 1),
}

BASE_FIELDS = [
    "id", "lon", "lat", "x_metric", "y_metric",
    "mean_elevation", "max_elevation", "min_elevation", "relief",
    "std_elevation", "terrain_roughness",
    "mean_slope", "max_slope", "slope_std",
    "dominant_aspect", "aspect_mean_deg", "aspect_concentration", "aspect_has_dominant",
    "terrain_position",
    "water_status", "water_nearest_dist_m", "water_bearing_deg", "water_direction",
    "water_on_stream", "water_censored",
    "stream_upstream_bearing_deg", "stream_upstream_direction", "stream_upstream_trace_m",
    "stream_upstream_capped", "stream_upstream_converged",
    "stream_downstream_bearing_deg", "stream_downstream_direction",
    "stream_downstream_trace_m", "stream_downstream_capped", "stream_downstream_converged",
    "crs", "dem_path", "streams_path", "flow_dir_path", "flow_accum_path",
    "generated_utc",
]


# ---------------------------------------------------------------------------
# 基础几何
# ---------------------------------------------------------------------------

def aspect_name(deg: float) -> str:
    return ASPECT_NAMES[int(((deg + 22.5) % 360.0) // 45.0) % 8]


def bearing_deg(x0: float, y0: float, x1: float, y1: float) -> float:
    dx = x1 - x0
    dy = y1 - y0
    return (math.degrees(math.atan2(dx, dy)) + 360.0) % 360.0


def _odd_window_px(radius_m: float, res_m: float) -> int:
    """半径米数换算为奇数边长；与 --window / --water-radius 的半径口径一致。"""
    half = max(1, int(round(float(radius_m) / max(float(res_m), 1e-9))))
    return 2 * half + 1


def _r(value: Any, digits: int = 2) -> float | None:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return round(v, digits) if np.isfinite(v) else None


def _read_window(src: rasterio.DatasetReader, x: float, y: float, radius: float
                 ) -> tuple[np.ndarray, Affine, int, int] | None:
    row, col = rowcol(src.transform, x, y)
    half = int(math.ceil(radius / max(abs(src.res[0]), abs(src.res[1])))) + 2
    row0 = max(0, row - half)
    row1 = min(src.height, row + half + 1)
    col0 = max(0, col - half)
    col1 = min(src.width, col + half + 1)
    if row0 >= row1 or col0 >= col1:
        return None
    win = Window(col0, row0, col1 - col0, row1 - row0)
    data = src.read(1, window=win, masked=True).astype("float64").filled(np.nan)
    return data, window_transform(win, src.transform), row0, col0


# ---------------------------------------------------------------------------
# 高程 / 坡度 / 坡向 / 起伏度
# ---------------------------------------------------------------------------

def elevation_stats(dem: np.ndarray, valid: np.ndarray | None = None) -> dict[str, float]:
    mask = np.isfinite(dem) if valid is None else (valid & np.isfinite(dem))
    values = dem[mask]
    if values.size == 0:
        return {k: float("nan") for k in
                ("mean_elevation", "max_elevation", "min_elevation", "relief",
                 "std_elevation", "terrain_roughness")}
    mean = float(np.mean(values))
    std = float(np.std(values))
    return {
        "mean_elevation": mean,
        "max_elevation": float(np.max(values)),
        "min_elevation": float(np.min(values)),
        "relief": float(np.max(values) - np.min(values)),
        "std_elevation": std,
        "terrain_roughness": std / mean if abs(mean) > 1e-12 else float("nan"),
    }


def slope_aspect(dem: np.ndarray, res_x: float, res_y: float
                 ) -> tuple[np.ndarray, np.ndarray]:
    """返回坡度(度)与坡向(度，0=N 顺时针)；平地坡向为 NaN。

    row 向南增大，np.gradient 的 gy 是 d/dsouth；坡向公式因此为
    atan2(-gx, gy)，与 limi124 后端一致，也与 04 脚本修复后的口径一致。
    """
    gy, gx = np.gradient(dem, abs(res_y), abs(res_x))
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    aspect = (np.degrees(np.arctan2(-gx, gy)) + 360.0) % 360.0
    aspect[np.hypot(gx, gy) < 1e-9] = np.nan
    slope[~np.isfinite(dem)] = np.nan
    aspect[~np.isfinite(dem)] = np.nan
    return slope, aspect


def dominant_aspect(aspect: np.ndarray, valid: np.ndarray | None = None) -> dict[str, Any]:
    """圆统计优势坡向。中位数在 0°/360° 处会错，这里用矢量平均 + 八向直方图。"""
    mask = np.isfinite(aspect) if valid is None else (valid & np.isfinite(aspect))
    values = aspect[mask]
    if values.size == 0:
        return {
            "dominant_aspect": "无",
            "aspect_mean_deg": float("nan"),
            "aspect_concentration": float("nan"),
            "aspect_has_dominant": False,
            "aspect_hist": [0] * 8,
        }
    rad = np.radians(values)
    sin_mean = float(np.mean(np.sin(rad)))
    cos_mean = float(np.mean(np.cos(rad)))
    mean_deg = (math.degrees(math.atan2(sin_mean, cos_mean)) + 360.0) % 360.0
    concentration = math.hypot(sin_mean, cos_mean)
    shifted = np.where(values >= 337.5, values - 360.0, values)
    edges = np.arange(-22.5, 360.0, 45.0)
    hist, _ = np.histogram(shifted, bins=edges)
    has_dominant = bool(np.isfinite(concentration)
                        and concentration >= ASPECT_CONCENTRATION_MIN)
    return {
        "dominant_aspect": ASPECT_NAMES[int(np.argmax(hist))] if has_dominant else "无",
        "aspect_mean_deg": mean_deg if has_dominant else float("nan"),
        "aspect_concentration": concentration,
        "aspect_has_dominant": has_dominant,
        "aspect_hist": hist.astype(int).tolist(),
    }


def local_relief_at_point(dem: np.ndarray, transform: Affine, x: float, y: float,
                          window_m: float, min_valid_fraction: float = 0.5) -> float:
    """站点周围方形窗的 max-min；窗口按像元数取奇数。"""
    res = (abs(transform.a) + abs(transform.e)) / 2.0
    n = _odd_window_px(window_m, res)
    r, c = rowcol(transform, x, y)
    half = n // 2
    r0, r1 = max(0, r - half), min(dem.shape[0], r + half + 1)
    c0, c1 = max(0, c - half), min(dem.shape[1], c + half + 1)
    sub = dem[r0:r1, c0:c1]
    valid = np.isfinite(sub)
    if valid.sum() < max(1, int(math.ceil(min_valid_fraction * n * n))):
        return float("nan")
    values = sub[valid]
    return float(np.max(values) - np.min(values))


def relief_multiscale_window(dem: np.ndarray, transform: Affine,
                             windows_m: Sequence[float]) -> dict[str, np.ndarray]:
    """窗口内多尺度起伏度，返回 label -> 与 dem 同形的数组。"""
    res = (abs(transform.a) + abs(transform.e)) / 2.0
    valid = np.isfinite(dem)
    out: dict[str, np.ndarray] = {}
    for window_m in windows_m:
        n = _odd_window_px(window_m, res)
        filled_max = np.where(valid, dem, -np.inf)
        filled_min = np.where(valid, dem, np.inf)
        mx = maximum_filter(filled_max, size=n, mode="nearest")
        mn = minimum_filter(filled_min, size=n, mode="nearest")
        count = uniform_filter(valid.astype("float32"), size=n, mode="constant", cval=0.0) * (n * n)
        relief = mx - mn
        relief[count < 0.5 * n * n] = np.nan
        relief[~valid] = np.nan
        out[f"relief_{window_m:g}m"] = relief
    return out


def relief_raster(dem_path: Path, windows_m: Sequence[float], out_path: Path,
                  block_size: int = 1024, min_valid_fraction: float = 0.3) -> list[str]:
    """分块计算多尺度起伏度，输出单文件多波段 GeoTIFF。"""
    windows_m = list(windows_m)
    if not windows_m:
        raise ValueError("at least one relief window is required")
    with rasterio.open(dem_path) as src:
        if src.crs is None or src.crs.is_geographic:
            raise ValueError("relief requires a projected DEM (metric CRS)")
        res = (abs(src.res[0]) + abs(src.res[1])) / 2.0
        sizes = [_odd_window_px(w, res) for w in windows_m]
        halo = max(sizes) // 2
        profile = src.profile.copy()
        profile.update({
            "driver": "GTiff", "count": len(windows_m), "dtype": "float32",
            "nodata": NODATA, "compress": "deflate", "predictor": 3,
            "tiled": True, "blockxsize": 256, "blockysize": 256,
            "BIGTIFF": "IF_SAFER",
        })
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with rasterio.open(out_path, "w", **profile) as dst:
            for band, window_m in enumerate(windows_m, 1):
                dst.set_band_description(band, f"relief_{window_m:g}m")
            for row0 in range(0, src.height, block_size):
                for col0 in range(0, src.width, block_size):
                    row1 = min(src.height, row0 + block_size)
                    col1 = min(src.width, col0 + block_size)
                    r0 = max(0, row0 - halo)
                    r1 = min(src.height, row1 + halo)
                    c0 = max(0, col0 - halo)
                    c1 = min(src.width, col1 + halo)
                    win = Window(c0, r0, c1 - c0, r1 - r0)
                    dem = src.read(1, window=win, masked=True).astype("float64").filled(np.nan)
                    valid = np.isfinite(dem)
                    h, w = row1 - row0, col1 - col0
                    if not valid.any():
                        dst.write(np.full((len(windows_m), h, w), NODATA, dtype="float32"),
                                  window=Window(col0, row0, w, h))
                        continue
                    rr0, cc0 = row0 - r0, col0 - c0
                    cropped = np.full((len(windows_m), h, w), NODATA, dtype="float32")
                    for band, (window_m, n) in enumerate(zip(windows_m, sizes), 1):
                        mx = maximum_filter(np.where(valid, dem, -np.inf), size=n, mode="nearest")
                        mn = minimum_filter(np.where(valid, dem, np.inf), size=n, mode="nearest")
                        count = uniform_filter(valid.astype("float32"), size=n,
                                               mode="constant", cval=0.0) * (n * n)
                        relief = mx - mn
                        relief[count < min_valid_fraction * n * n] = np.nan
                        relief[~valid] = np.nan
                        cropped[band - 1] = relief[rr0:rr0 + h, cc0:cc0 + w].astype("float32")
                    cropped[~np.isfinite(cropped)] = NODATA
                    dst.write(cropped, window=Window(col0, row0, w, h))
    return [f"relief_{w:g}m" for w in windows_m]


# ---------------------------------------------------------------------------
# 水系距离 / 方位
# ---------------------------------------------------------------------------

def _water_arrays(stream: np.ndarray, res_x: float, res_y: float
                  ) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    stream_mask = np.isfinite(stream) & (stream > 0)
    if not stream_mask.any():
        h, w = stream.shape
        return (np.full((h, w), np.inf),
                np.zeros((2, h, w), dtype=np.int32))
    return distance_transform_edt(~stream_mask, sampling=(abs(res_y), abs(res_x)),
                                  return_indices=True)


def water_metrics_window(stream: np.ndarray, transform: Affine, x: float, y: float,
                         max_dist_m: float) -> dict[str, Any]:
    """站点点位到最近河网的距离/方位；无河网时返回右删失值。"""
    res_x = abs(transform.a)
    res_y = abs(transform.e)
    r, c = rowcol(transform, x, y)
    result: dict[str, Any] = {
        "dist_m": float(max_dist_m), "bearing_deg": float("nan"),
        "direction": None, "on_stream": False, "censored": True,
        "stream_x": float("nan"), "stream_y": float("nan"),
    }
    if not (0 <= r < stream.shape[0] and 0 <= c < stream.shape[1]):
        return result
    dist, inds = _water_arrays(stream, res_x, res_y)
    d = float(dist[r, c])
    on_stream = bool(d <= 1e-9)
    if d > max_dist_m:
        return result
    ir, ic = int(inds[0][r, c]), int(inds[1][r, c])
    sx, sy = transform * (ic + 0.5, ir + 0.5)
    bearing = float("nan") if on_stream else bearing_deg(x, y, sx, sy)
    return {
        "dist_m": d, "bearing_deg": bearing,
        "direction": None if on_stream else aspect_name(bearing),
        "on_stream": on_stream, "censored": False,
        "stream_x": float(sx), "stream_y": float(sy),
    }


def water_distance_bearing_raster(stream_path: Path, out_path: Path, max_dist_m: float,
                                  block_size: int = 1024,
                                  mask_path: Path | None = None) -> list[str]:
    """输出三波段：water_dist_m / water_bearing_deg / water_censored。

    mask_path 与河网同网格时，掩膜外像元写 nodata，避免海面/邻省
    被计入删失率。
    """
    mask_src = rasterio.open(mask_path) if mask_path is not None else None
    try:
        with rasterio.open(stream_path) as src:
            if src.crs is None or src.crs.is_geographic:
                raise ValueError("water distance requires a projected stream raster (metric CRS)")
            if mask_src is not None and (
                    mask_src.width != src.width or mask_src.height != src.height
                    or not mask_src.transform.almost_equals(src.transform)):
                raise ValueError("mask raster grid must match stream raster")
            res_x, res_y = abs(src.res[0]), abs(src.res[1])
            halo = int(math.ceil(max_dist_m / min(res_x, res_y))) + 2
            profile = src.profile.copy()
            profile.update({
                "driver": "GTiff", "count": 3, "dtype": "float32", "nodata": NODATA,
                "compress": "deflate", "predictor": 3, "tiled": True,
                "blockxsize": 256, "blockysize": 256, "BIGTIFF": "IF_SAFER",
            })
            out_path.parent.mkdir(parents=True, exist_ok=True)
            with rasterio.open(out_path, "w", **profile) as dst:
                dst.set_band_description(1, "water_dist_m")
                dst.set_band_description(2, "water_bearing_deg")
                dst.set_band_description(3, "water_censored")
                for row0 in range(0, src.height, block_size):
                    for col0 in range(0, src.width, block_size):
                        row1 = min(src.height, row0 + block_size)
                        col1 = min(src.width, col0 + block_size)
                        r0 = max(0, row0 - halo)
                        r1 = min(src.height, row1 + halo)
                        c0 = max(0, col0 - halo)
                        c1 = min(src.width, col1 + halo)
                        win = Window(c0, r0, c1 - c0, r1 - r0)
                        stream = src.read(1, window=win, masked=True).astype("float64").filled(np.nan)
                        mask_valid = None
                        if mask_src is not None:
                            mask_arr = mask_src.read(1, window=win, masked=True)
                            mask_window = ~np.ma.getmaskarray(mask_arr)
                        rr0, cc0 = row0 - r0, col0 - c0
                        h, w = row1 - row0, col1 - col0
                        if mask_src is not None:
                            mask_valid = mask_window[rr0:rr0 + h, cc0:cc0 + w]
                        if not (np.isfinite(stream) & (stream > 0)).any():
                            dist_block = np.full((h, w), max_dist_m, dtype="float32")
                            cens_block = np.ones((h, w), dtype="float32")
                            if mask_valid is not None:
                                dist_block[~mask_valid] = NODATA
                                cens_block[~mask_valid] = NODATA
                            dst.write(dist_block, 1, window=Window(col0, row0, w, h))
                            dst.write(np.full((h, w), NODATA, dtype="float32"), 2,
                                      window=Window(col0, row0, w, h))
                            dst.write(cens_block, 3, window=Window(col0, row0, w, h))
                            continue
                        dist, inds = _water_arrays(stream, res_x, res_y)
                        d = dist[rr0:rr0 + h, cc0:cc0 + w].copy()
                        ir = inds[0][rr0:rr0 + h, cc0:cc0 + w]
                        ic = inds[1][rr0:rr0 + h, cc0:cc0 + w]
                        rows = np.arange(rr0, rr0 + h)[:, None]
                        cols = np.arange(cc0, cc0 + w)[None, :]
                        dx = (ic - cols) * res_x
                        dy = -(ir - rows) * res_y
                        bearing = (np.degrees(np.arctan2(dx, dy)) + 360.0) % 360.0
                        on_stream = d <= 1e-9
                        censored = d > max_dist_m
                        bearing[on_stream | censored] = np.nan
                        d_out = np.minimum(d, max_dist_m)
                        bearing[~np.isfinite(bearing)] = NODATA
                        d_out[~np.isfinite(d_out)] = NODATA
                        cens_out = censored.astype("float32")
                        if mask_valid is not None:
                            d_out[~mask_valid] = NODATA
                            bearing[~mask_valid] = NODATA
                            cens_out[~mask_valid] = NODATA
                        dst.write(d_out.astype("float32"), 1,
                                  window=Window(col0, row0, w, h))
                        dst.write(bearing.astype("float32"), 2,
                                  window=Window(col0, row0, w, h))
                        dst.write(cens_out, 3, window=Window(col0, row0, w, h))
    finally:
        if mask_src is not None:
            mask_src.close()
    return ["water_dist_m", "water_bearing_deg", "water_censored"]


# ---------------------------------------------------------------------------
# D8 来水 / 去水
# ---------------------------------------------------------------------------

def _path_bearing(path: list[tuple[int, int]], res_x: float, res_y: float) -> float:
    if len(path) < 2:
        return float("nan")
    r0, c0 = path[0]
    r1, c1 = path[-1]
    return bearing_deg(c0 * res_x, -r0 * res_y, c1 * res_x, -r1 * res_y)


def trace_paths(fdir: np.ndarray, acc: np.ndarray, r: int, c: int,
                res_x: float, res_y: float, max_dist_m: float,
                max_steps: int | None = None,
                nodata: float = NODATA) -> dict[str, Any]:
    """从 (r,c) 沿 D8 下溯一条、上溯主支（按汇流累积最大），给出方位与长度。"""
    if not (0 <= r < fdir.shape[0] and 0 <= c < fdir.shape[1]):
        return {}
    if max_steps is None:
        max_steps = int(max_dist_m / max(min(res_x, res_y), 1e-9)) + 2

    def _step_len(dr: int, dc: int) -> float:
        return math.hypot(dc * res_x, dr * res_y)

    down = [(r, c)]
    down_seen = {(r, c)}
    down_total = 0.0
    down_capped = False
    cr, cc = r, c
    for _ in range(max_steps):
        code = int(fdir[cr, cc])
        off = D8_OFFSETS.get(code)
        if off is None:
            break
        nr, nc = cr + off[0], cc + off[1]
        if not (0 <= nr < fdir.shape[0] and 0 <= nc < fdir.shape[1]):
            break
        if float(fdir[nr, nc]) == float(nodata):
            break
        step = _step_len(off[0], off[1])
        if down_total + step > max_dist_m:
            down_capped = True
            break
        if (nr, nc) in down_seen:
            break
        cr, cc = nr, nc
        down_seen.add((cr, cc))
        down.append((cr, cc))
        down_total += step

    up = [(r, c)]
    up_seen = {(r, c)}
    up_total = 0.0
    up_capped = False
    ur, uc = r, c
    for _ in range(max_steps):
        candidates: list[tuple[float, int, int, int, int]] = []
        for code, (dr, dc) in D8_OFFSETS.items():
            nr, nc = ur + dr, uc + dc
            if not (0 <= nr < fdir.shape[0] and 0 <= nc < fdir.shape[1]):
                continue
            ncode = int(fdir[nr, nc])
            off = D8_OFFSETS.get(ncode)
            if off is None:
                continue
            if nr + off[0] != ur or nc + off[1] != uc:
                continue
            a = float(acc[nr, nc])
            if not np.isfinite(a) or a < 0:
                a = 0.0
            candidates.append((a, nr, nc, dr, dc))
        if not candidates:
            break
        candidates.sort(key=lambda t: (-t[0], t[1], t[2]))
        _, nr, nc, dr, dc = candidates[0]
        if (nr, nc) in up_seen:
            break
        step = _step_len(dr, dc)
        if up_total + step > max_dist_m:
            up_capped = True
            break
        ur, uc = nr, nc
        up_seen.add((ur, uc))
        up.append((ur, uc))
        up_total += step

    return {
        "downstream_bearing_deg": _path_bearing(down, res_x, res_y),
        "downstream_trace_m": down_total,
        "downstream_capped": down_capped,
        "downstream_cells": len(down) - 1,
        "upstream_bearing_deg": _path_bearing(up, res_x, res_y),
        "upstream_trace_m": up_total,
        "upstream_capped": up_capped,
        "upstream_cells": len(up) - 1,
    }


def trace_channel(flow_dir_path: Path, flow_acc_path: Path, x: float, y: float,
                  max_dist_m: float) -> dict[str, Any]:
    with rasterio.open(flow_dir_path) as fsrc, rasterio.open(flow_acc_path) as asrc:
        if fsrc.crs != asrc.crs or fsrc.shape != asrc.shape:
            raise ValueError("flow_dir and flow_accumulation must share CRS and grid")
        r, c = rowcol(fsrc.transform, x, y)
        if not (0 <= r < fsrc.height and 0 <= c < fsrc.width):
            return {}
        res_x, res_y = abs(fsrc.res[0]), abs(fsrc.res[1])
        half = int(math.ceil(max_dist_m / min(res_x, res_y))) + 2
        row0 = max(0, r - half)
        row1 = min(fsrc.height, r + half + 1)
        col0 = max(0, c - half)
        col1 = min(fsrc.width, c + half + 1)
        win = Window(col0, row0, col1 - col0, row1 - row0)
        fdir = fsrc.read(1, window=win)
        acc = asrc.read(1, window=win)
        nodata = fsrc.nodata if fsrc.nodata is not None else NODATA
        return trace_paths(fdir, acc, r - row0, c - col0, res_x, res_y,
                           max_dist_m, nodata=nodata)


def _channel_converged(trace: dict[str, Any], key: str) -> bool:
    """只有未触达追踪上限且真正走到下一像元的路径才算方向收敛。"""
    bearing = trace.get(f"{key}_bearing_deg")
    return bool(trace.get(f"{key}_cells", 0) > 0
                and not trace.get(f"{key}_capped", False)
                and bearing is not None and np.isfinite(bearing))


# ---------------------------------------------------------------------------
# 站点分析
# ---------------------------------------------------------------------------

def _load_sites(path: Path) -> list[dict[str, Any]]:
    sites: list[dict[str, Any]] = []
    if path.suffix.lower() in (".json", ".geojson"):
        data = json.loads(path.read_text(encoding="utf-8"))
        for i, feature in enumerate(data.get("features", []), 1):
            geom = feature.get("geometry") or {}
            if geom.get("type") != "Point":
                continue
            lon, lat = geom["coordinates"][:2]
            props = feature.get("properties") or {}
            site = {
                "id": str(props.get("id") or props.get("name") or f"site{i}"),
                "lon": float(lon), "lat": float(lat),
            }
            for key in ("group", "role", "expected"):
                if props.get(key) is not None:
                    site[key] = str(props[key])
            sites.append(site)
    elif path.suffix.lower() in (".csv", ".txt"):
        with path.open(encoding="utf-8-sig", newline="") as fh:
            for i, row in enumerate(csv.DictReader(fh), 1):
                site = {
                    "id": str(row.get("id") or row.get("name") or f"site{i}"),
                    "lon": float(row["lon"]), "lat": float(row["lat"]),
                }
                for key in ("group", "role", "expected"):
                    if row.get(key):
                        site[key] = str(row[key])
                sites.append(site)
    else:
        raise SystemExit(f"unsupported sites format: {path}")
    if not sites:
        raise SystemExit(f"no point sites found in {path}")
    return sites


def analyze_points(sites: Iterable[dict[str, Any]], dem_path: Path,
                   streams_path: Path | None = None,
                   flow_dir_path: Path | None = None,
                   flow_acc_path: Path | None = None,
                   sites_crs: str = "EPSG:4326",
                   window_m: float = 500.0,
                   water_radius_m: float = 5000.0,
                   channel_distance_m: float = 5000.0,
                   relief_windows: Sequence[float] = ()) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    with rasterio.open(dem_path) as dem_src:
        if dem_src.crs is None or dem_src.crs.is_geographic:
            raise ValueError("DEM must be in a projected metric CRS")
        transformer = Transformer.from_crs(sites_crs, dem_src.crs, always_xy=True)
        dem_crs = dem_src.crs.to_string()
        res_x, res_y = abs(dem_src.res[0]), abs(dem_src.res[1])
        for site in sites:
            x, y = transformer.transform(site["lon"], site["lat"])
            window = _read_window(dem_src, x, y, window_m)
            if window is None:
                print(f"warning: site {site['id']} outside DEM, skipped", file=sys.stderr)
                continue
            dem, transform, _, _ = window
            valid = np.isfinite(dem)
            z0 = float(dem[rowcol(transform, x, y)])
            if not np.isfinite(z0):
                print(f"warning: site {site['id']} on DEM nodata, skipped", file=sys.stderr)
                continue

            stats = elevation_stats(dem, valid)
            slope, aspect = slope_aspect(dem, res_x, res_y)
            slope_valid = valid & np.isfinite(slope)
            mean_slope_value = (float(np.nanmean(slope[slope_valid]))
                                if slope_valid.any() else float("nan"))
            aspect_stats = dominant_aspect(aspect, valid)

            relief_dem, relief_transform = dem, transform
            relief_radius = max(relief_windows) if relief_windows else 0.0
            if relief_radius > window_m:
                wider = _read_window(dem_src, x, y, relief_radius)
                if wider is not None:
                    relief_dem, relief_transform, _, _ = wider
            reliefs: dict[str, float] = {}
            for w in relief_windows:
                reliefs[f"relief_{w:g}m"] = local_relief_at_point(
                    relief_dem, relief_transform, x, y, w)

            water: dict[str, Any] = {
                "status": "missing", "dist_m": float("nan"), "bearing_deg": float("nan"),
                "direction": None, "on_stream": False, "censored": True,
                "stream_x": float("nan"), "stream_y": float("nan"),
            }
            if streams_path is not None and Path(streams_path).exists():
                with rasterio.open(streams_path) as ssrc:
                    if ssrc.crs is None or ssrc.crs.is_geographic:
                        raise ValueError("streams raster must be in a projected metric CRS")
                    swin = _read_window(ssrc, x, y, water_radius_m)
                    if swin is None:
                        print(f"warning: site {site['id']} outside streams raster",
                              file=sys.stderr)
                    else:
                        sarr, stransform, _, _ = swin
                        water = water_metrics_window(sarr, stransform, x, y, water_radius_m)
                        water["status"] = "censored" if water["censored"] else (
                            "on_stream" if water["on_stream"] else "ok")

            trace: dict[str, Any] = {}
            if (not water["censored"] and flow_dir_path and flow_acc_path
                    and Path(flow_dir_path).exists() and Path(flow_acc_path).exists()):
                tx = x if water["on_stream"] else water["stream_x"]
                ty = y if water["on_stream"] else water["stream_y"]
                trace = trace_channel(Path(flow_dir_path), Path(flow_acc_path),
                                      tx, ty, channel_distance_m)

            up_converged = _channel_converged(trace, "upstream")
            down_converged = _channel_converged(trace, "downstream")

            record: dict[str, Any] = {
                "id": site["id"],
                "lon": round(float(site["lon"]), 7),
                "lat": round(float(site["lat"]), 7),
                "x_metric": round(x, 2),
                "y_metric": round(y, 2),
                "mean_elevation": _r(stats["mean_elevation"]),
                "max_elevation": _r(stats["max_elevation"]),
                "min_elevation": _r(stats["min_elevation"]),
                "relief": _r(stats["relief"]),
                "std_elevation": _r(stats["std_elevation"]),
                "terrain_roughness": _r(stats["terrain_roughness"], 4),
                "mean_slope": _r(mean_slope_value),
                "max_slope": _r(float(np.nanmax(slope[slope_valid]))) if slope_valid.any() else None,
                "slope_std": _r(float(np.nanstd(slope[slope_valid]))) if slope_valid.any() else None,
                "dominant_aspect": aspect_stats["dominant_aspect"],
                "aspect_mean_deg": _r(aspect_stats["aspect_mean_deg"], 1),
                "aspect_concentration": _r(aspect_stats["aspect_concentration"], 3),
                "aspect_has_dominant": bool(aspect_stats["aspect_has_dominant"]),
                "terrain_position": ("坡地区域" if np.isfinite(mean_slope_value)
                                     and mean_slope_value >= 10 else
                                     "缓坡台地" if np.isfinite(mean_slope_value) else None),
                "water_status": water["status"],
                "water_nearest_dist_m": _r(water["dist_m"], 1),
                "water_bearing_deg": _r(water["bearing_deg"], 1),
                "water_direction": water["direction"],
                "water_on_stream": bool(water["on_stream"]),
                "water_censored": bool(water["censored"]),
                "stream_upstream_bearing_deg": (_r(trace.get("upstream_bearing_deg"), 1)
                                                if up_converged else None),
                "stream_upstream_direction": (aspect_name(trace["upstream_bearing_deg"])
                                              if up_converged else None),
                "stream_upstream_trace_m": _r(trace.get("upstream_trace_m"), 1),
                "stream_upstream_capped": bool(trace.get("upstream_capped", False)),
                "stream_upstream_converged": up_converged,
                "stream_downstream_bearing_deg": (_r(trace.get("downstream_bearing_deg"), 1)
                                                  if down_converged else None),
                "stream_downstream_direction": (aspect_name(trace["downstream_bearing_deg"])
                                                if down_converged else None),
                "stream_downstream_trace_m": _r(trace.get("downstream_trace_m"), 1),
                "stream_downstream_capped": bool(trace.get("downstream_capped", False)),
                "stream_downstream_converged": down_converged,
                "crs": dem_crs,
                "dem_path": str(dem_path),
                "streams_path": str(streams_path) if streams_path else "",
                "flow_dir_path": str(flow_dir_path) if flow_dir_path else "",
                "flow_accum_path": str(flow_acc_path) if flow_acc_path else "",
                "generated_utc": datetime.now(timezone.utc).isoformat(),
            }
            for key, value in reliefs.items():
                record[key] = _r(value)
            for key in ("group", "role", "expected"):
                if key in site:
                    record[key] = site[key]
            records.append(record)
            def _channel_label(key: str) -> str:
                if record[f"stream_{key}_converged"]:
                    return str(record[f"stream_{key}_direction"])
                return "未收敛" if record[f"stream_{key}_capped"] else "无"

            print(
                f"{record['id']}: elev={record['mean_elevation']}m "
                f"relief={record['relief']}m slope={record['mean_slope']}° "
                f"aspect={record['dominant_aspect']}"
                f"(R={record['aspect_concentration']}) "
                f"water={record['water_nearest_dist_m']}m/{record['water_direction']} "
                f"up={_channel_label('upstream')} "
                f"down={_channel_label('downstream')}"
            )
    return records


def write_csv(path: Path, records: list[dict[str, Any]]) -> list[str]:
    fields = list(BASE_FIELDS)
    extra: list[str] = []
    for record in records:
        for key in record:
            if key not in fields and key not in extra:
                extra.append(key)
    fields.extend(extra)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(records)
    return fields


def write_gpkg(path: Path, records: list[dict[str, Any]]) -> None:
    try:
        import geopandas as gpd
        from shapely.geometry import Point
    except Exception as exc:
        print(f"warning: GeoPackage skipped ({exc})", file=sys.stderr)
        return
    gdf = gpd.GeoDataFrame(
        [dict(r) for r in records],
        geometry=[Point(r["lon"], r["lat"]) for r in records],
        crs="EPSG:4326",
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    gdf.to_file(path, layer="fengshui_terrain", driver="GPKG")


def _circular_mean_deg(values: Iterable[Any]) -> float | None:
    vals = [float(v) for v in values
            if v is not None and np.isfinite(float(v))]
    if not vals:
        return None
    rad = np.radians(vals)
    mean = (math.degrees(math.atan2(float(np.mean(np.sin(rad))),
                                    float(np.mean(np.cos(rad))))) + 360.0) % 360.0
    return round(mean, 1)


def _channel_summary(records: list[dict[str, Any]], key: str) -> dict[str, Any]:
    converged = [r for r in records if r.get(f"stream_{key}_converged")]
    capped = [r for r in records if r.get(f"stream_{key}_capped")]
    return {
        "samples": len(records),
        "converged": len(converged),
        "capped": len(capped),
        "unavailable": len(records) - len(converged),
        "mean_bearing_deg": _circular_mean_deg(
            r.get(f"stream_{key}_bearing_deg") for r in converged),
        "mean_basis": "converged_only",
        "available": bool(converged),
        "note": "capped traces are excluded from the mean; do not extrapolate it to capped sites",
    }


def _water_summary(records: list[dict[str, Any]]) -> dict[str, Any]:
    valid = [r for r in records if r.get("water_status") != "missing"]
    hits = [r for r in valid if not r.get("water_censored")
            and r.get("water_nearest_dist_m") is not None]
    dists = [float(r["water_nearest_dist_m"]) for r in hits]
    censored = len(valid) - len(hits)
    return {
        "samples": len(valid),
        "hit": len(hits),
        "censored": censored,
        "censored_rate": round(censored / len(valid), 4) if valid else None,
        "hit_only_mean_m": round(float(np.mean(dists)), 1) if dists else None,
        "hit_only_median_m": round(float(np.median(dists)), 1) if dists else None,
        "mean_basis": "hit_only",
        "note": "censored samples are not included in the mean or median",
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def parse_windows(text: str) -> list[float]:
    values = [float(part) for part in text.replace(";", ",").split(",") if part.strip()]
    if any(v <= 0 for v in values):
        raise argparse.ArgumentTypeError("window sizes must be > 0")
    return values


def _common_site_args(p: argparse.ArgumentParser) -> None:
    p.add_argument("--dem", type=Path, default=DEFAULT_DEM)
    p.add_argument("--streams", type=Path, default=DEFAULT_STREAMS)
    p.add_argument("--flow-dir", type=Path, default=DEFAULT_FLOW_DIR)
    p.add_argument("--flow-accum", type=Path, default=DEFAULT_FLOW_ACC)
    p.add_argument("--window", type=float, default=500.0, help="statistics window radius m")
    p.add_argument("--water-radius", type=float, default=5000.0,
                   help="max distance to nearest stream m")
    p.add_argument("--channel-distance", type=float, default=5000.0,
                   help="max D8 trace length along channel m")
    p.add_argument("--relief-windows", type=parse_windows, default=[],
                   help="extra local relief scales in m, e.g. 150,300,1000")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Deterministic Feng Shui terrain metrics.")
    sub = p.add_subparsers(dest="command", required=True)

    site = sub.add_parser("site", help="analyze point sites")
    g = site.add_mutually_exclusive_group(required=True)
    g.add_argument("--sites", type=Path, help="CSV/GeoJSON points")
    g.add_argument("--lonlat", help="single point lon,lat")
    site.add_argument("--sites-crs", default="EPSG:4326")
    site.add_argument("--id", default="site")
    _common_site_args(site)
    site.add_argument("--out", type=Path,
                      default=DATA / "fengshui" / "fengshui_site_metrics.csv")
    site.add_argument("--gpkg", type=Path)
    site.add_argument("--no-gpkg", action="store_true")
    site.add_argument("--meta", type=Path)

    raster = sub.add_parser("raster", help="write multi-scale relief and water rasters")
    raster.add_argument("--dem", type=Path, default=DEFAULT_DEM)
    raster.add_argument("--streams", type=Path, help="optional stream raster")
    raster.add_argument("--windows", type=parse_windows, default=[150.0, 500.0, 1000.0])
    raster.add_argument("--relief-out", type=Path,
                        default=DATA / "fengshui" / "relief_multiscale.tif")
    raster.add_argument("--water-out", type=Path,
                        default=DATA / "fengshui" / "water_distance_bearing.tif")
    raster.add_argument("--water-radius", type=float, default=5000.0)
    raster.add_argument("--mask", type=Path,
                        help="optional valid-area mask on the same grid; water output is nodata outside it")
    raster.add_argument("--block-size", type=int, default=1024)
    raster.add_argument("--no-relief", action="store_true")
    raster.add_argument("--no-water", action="store_true")

    sub.add_parser("self-test", help="run synthetic checks and exit")
    return p


def run_site(args: argparse.Namespace) -> int:
    if args.lonlat:
        lon_s, lat_s = args.lonlat.split(",")
        sites = [{"id": args.id, "lon": float(lon_s), "lat": float(lat_s)}]
    else:
        sites = _load_sites(args.sites)
    if not args.dem.exists():
        raise SystemExit(f"DEM not found: {args.dem}")
    for label, path in (("streams", args.streams), ("flow-dir", args.flow_dir),
                        ("flow-accum", args.flow_accum)):
        if not path.exists():
            print(f"warning: {label} raster not found, related metrics empty: {path}",
                  file=sys.stderr)

    records = analyze_points(
        sites, args.dem,
        streams_path=args.streams, flow_dir_path=args.flow_dir,
        flow_acc_path=args.flow_accum, sites_crs=args.sites_crs,
        window_m=args.window, water_radius_m=args.water_radius,
        channel_distance_m=args.channel_distance, relief_windows=args.relief_windows,
    )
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
    water_summary = _water_summary(records)
    up_summary = _channel_summary(records, "upstream")
    down_summary = _channel_summary(records, "downstream")
    meta = {
        "created_utc": datetime.now(timezone.utc).isoformat(),
        "description": "Deterministic terrain metrics; no Feng Shui verdicts or scores.",
        "definition_source": ("metric definitions referenced from "
                              "limi124/shanshui-mingtang-fengshui-gis; "
                              "this module is an independent implementation"),
        "parameters": {
            "window_m": args.window,
            "water_radius_m": args.water_radius,
            "channel_distance_m": args.channel_distance,
            "relief_windows_m": args.relief_windows,
        },
        "sources": {
            "dem": str(args.dem),
            "streams": str(args.streams) if args.streams.exists() else None,
            "flow_dir": str(args.flow_dir) if args.flow_dir.exists() else None,
            "flow_accum": str(args.flow_accum) if args.flow_accum.exists() else None,
        },
        "summaries": {
            "water_distance": water_summary,
            "channel_upstream": up_summary,
            "channel_downstream": down_summary,
        },
        "notes": [
            "relief = max-min in the square analysis window (limi124 backend definition).",
            "relief window values are radii: relief_1000m uses a 2001 m square window.",
            "terrain_roughness = std(elevation) / mean(elevation) (limi124 backend definition).",
            "dominant_aspect uses circular mean + 8-bin histogram; aspect_concentration is 0..1.",
            (f"aspect_concentration below {ASPECT_CONCENTRATION_MIN:g} means no dominant "
             "direction: dominant_aspect is '无' and aspect_mean_deg is empty."),
            "water distance is Euclidean distance on the stream raster grid, right-censored at water_radius.",
            "water summary mean/median use hit-only samples; censored sites are reported separately.",
            "upstream/downstream bearings follow D8 flow_dir; capped traces emit no bearing/direction.",
            "channel summary mean uses converged samples only; capped sites are excluded.",
            "converged means the trace stopped before the distance cap, not that it reached a basin outlet.",
            "No scores, no 吉/凶 verdicts.",
        ],
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
                         encoding="utf-8")
    print(f"meta: {meta_path}")

    if water_summary["censored"]:
        print(f"water: hit-only mean={water_summary['hit_only_mean_m']}m "
              f"median={water_summary['hit_only_median_m']}m; "
              f"{water_summary['censored']}/{water_summary['samples']} censored "
              f"({water_summary['censored_rate']:.1%}), excluded from mean")
    for label, summary in (("upstream", up_summary), ("downstream", down_summary)):
        if not summary["available"]:
            print(f"warning: {label} direction unavailable: "
                  f"0/{summary['samples']} converged at {args.channel_distance:g} m",
                  file=sys.stderr)
        elif summary["capped"]:
            print(f"warning: {label} mean uses {summary['converged']}/"
                  f"{summary['samples']} converged; {summary['capped']} capped excluded",
                  file=sys.stderr)
    return 0


def water_raster_summary(path: Path) -> dict[str, Any]:
    with rasterio.open(path) as src:
        dist = src.read(1)
        cens = src.read(3)
        nodata = src.nodata if src.nodata is not None else NODATA
        valid = dist != nodata
        hit = valid & (cens < 0.5)
        distances = dist[hit]
        samples = int(valid.sum())
        hit_count = int(hit.sum())
        return {
            "samples": samples,
            "hit": hit_count,
            "censored": samples - hit_count,
            "censored_rate": (round((samples - hit_count) / samples, 4)
                              if samples else None),
            "hit_only_mean_m": (round(float(np.mean(distances)), 1)
                                if hit_count else None),
            "hit_only_median_m": (round(float(np.median(distances)), 1)
                                  if hit_count else None),
            "mean_basis": "hit_only",
        }


def run_raster(args: argparse.Namespace) -> int:
    if not args.dem.exists():
        raise SystemExit(f"DEM not found: {args.dem}")
    if not args.no_relief:
        bands = relief_raster(args.dem, args.windows, args.relief_out,
                              block_size=args.block_size)
        print(f"relief: {args.relief_out} ({len(bands)} bands: {', '.join(bands)})")
    if not args.no_water:
        if not args.streams or not args.streams.exists():
            print("warning: --streams not set/found; water raster skipped", file=sys.stderr)
        else:
            bands = water_distance_bearing_raster(
                args.streams, args.water_out, args.water_radius,
                block_size=args.block_size, mask_path=args.mask)
            print(f"water: {args.water_out} ({len(bands)} bands: {', '.join(bands)})")
            summary = water_raster_summary(args.water_out)
            print(f"water stats: hit-only mean={summary['hit_only_mean_m']}m "
                  f"median={summary['hit_only_median_m']}m; "
                  f"{summary['censored']}/{summary['samples']} censored "
                  f"({summary['censored_rate']:.1%}), excluded from mean")
    return 0


# ---------------------------------------------------------------------------
# 合成自检
# ---------------------------------------------------------------------------

def _synthetic_grid(shape: tuple[int, int], transform: Affine
                    ) -> tuple[np.ndarray, np.ndarray]:
    rows, cols = np.indices(shape)
    return (transform.c + (cols + 0.5) * transform.a,
            transform.f + (rows + 0.5) * transform.e)


def run_self_test() -> int:
    checks: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, detail: str) -> None:
        checks.append((name, bool(ok), detail))
        print(f"{'PASS' if ok else 'FAIL'}  {name}: {detail}")

    res = 30.0
    shape = (120, 120)
    transform = Affine(res, 0, 0.0, 0, -res, shape[0] * res)
    xs, ys = _synthetic_grid(shape, transform)
    xc, yc = transform * (60.5, 60.5)

    step = np.full(shape, 100.0)
    step[:, 60:] = 150.0
    stats = elevation_stats(step)
    check("elevation stats", abs(stats["mean_elevation"] - 125.0) < 1e-9
          and abs(stats["relief"] - 50.0) < 1e-9
          and abs(stats["terrain_roughness"] - 0.2) < 1e-12,
          f"mean={stats['mean_elevation']:.1f} relief={stats['relief']:.1f} "
          f"roughness={stats['terrain_roughness']:.2f}")

    slope_deg = 10.0
    east = 100.0 + math.tan(math.radians(slope_deg)) * (xs - xc)
    north = 100.0 + math.tan(math.radians(slope_deg)) * (ys - yc)
    flat = np.full(shape, 100.0)
    s_e, a_e = slope_aspect(east, res, res)
    s_n, a_n = slope_aspect(north, res, res)
    _, a_f = slope_aspect(flat, res, res)
    check("slope 10°", abs(s_e[60, 60] - 10.0) < 1e-6, f"{s_e[60, 60]:.4f}°")
    check("aspect east-rising", abs(a_e[60, 60] - 270.0) < 1e-6,
          f"{a_e[60, 60]:.4f}° (downhill west)")
    check("aspect north-rising", abs(a_n[60, 60] - 180.0) < 1e-6,
          f"{a_n[60, 60]:.4f}° (downhill south)")
    check("flat aspect is NaN", np.isnan(a_f[60, 60]), f"{a_f[60, 60]}")

    wrap = np.array([[350.0, 355.0, 5.0, 10.0]])
    dom = dominant_aspect(wrap)
    check("aspect wraparound", dom["dominant_aspect"] == "N"
          and abs(dom["aspect_mean_deg"]) < 1e-6 and dom["aspect_concentration"] > 0.99,
          f"dominant={dom['dominant_aspect']} mean={dom['aspect_mean_deg']:.3f}° "
          f"R={dom['aspect_concentration']:.3f}")

    uniform = dominant_aspect(np.array([[0.0, 45.0, 90.0, 135.0,
                                         180.0, 225.0, 270.0, 315.0]]))
    check("aspect concentration gate", uniform["dominant_aspect"] == "无"
          and not uniform["aspect_has_dominant"]
          and np.isnan(uniform["aspect_mean_deg"])
          and uniform["aspect_concentration"] < ASPECT_CONCENTRATION_MIN,
          f"dominant={uniform['dominant_aspect']} "
          f"R={uniform['aspect_concentration']:.3f}")

    relief = local_relief_at_point(step, transform, xc, yc, 150.0)
    check("local relief 150m", abs(relief - 50.0) < 1e-9, f"{relief:.1f} m")

    stream_east = np.zeros(shape)
    stream_east[:, 80] = 1.0
    w_e = water_metrics_window(stream_east, transform, xc, yc, 5000.0)
    check("water distance east", abs(w_e["dist_m"] - 600.0) < 1e-6
          and abs(w_e["bearing_deg"] - 90.0) < 1e-6,
          f"{w_e['dist_m']:.1f} m / {w_e['bearing_deg']:.1f}°")
    stream_north = np.zeros(shape)
    stream_north[40, :] = 1.0
    w_n = water_metrics_window(stream_north, transform, xc, yc, 5000.0)
    check("water direction north", abs(w_n["dist_m"] - 600.0) < 1e-6
          and abs(w_n["bearing_deg"]) < 1e-6,
          f"{w_n['dist_m']:.1f} m / {w_n['bearing_deg']:.1f}°")
    w_none = water_metrics_window(np.zeros(shape), transform, xc, yc, 5000.0)
    check("water censored", w_none["censored"] and w_none["dist_m"] == 5000.0,
          f"censored={w_none['censored']}")

    fdir = np.full(shape, 1, dtype="int16")
    acc = np.tile(np.arange(shape[1], dtype="float64"), (shape[0], 1))
    tr = trace_paths(fdir, acc, 60, 60, res, res, 5000.0)
    check("D8 downstream east", abs(tr["downstream_bearing_deg"] - 90.0) < 1e-6
          and tr["downstream_cells"] > 0,
          f"{tr['downstream_bearing_deg']:.1f}° / {tr['downstream_cells']} cells")
    check("D8 upstream west", abs(tr["upstream_bearing_deg"] - 270.0) < 1e-6
          and tr["upstream_cells"] > 0,
          f"{tr['upstream_bearing_deg']:.1f}° / {tr['upstream_cells']} cells")

    check("channel convergence flag",
          _channel_converged({"upstream_cells": 10, "upstream_capped": False,
                              "upstream_bearing_deg": 90.0}, "upstream")
          and not _channel_converged({"upstream_cells": 10, "upstream_capped": True,
                                      "upstream_bearing_deg": 90.0}, "upstream"),
          "uncapped=True, capped=False")

    water_summary = _water_summary([
        {"water_status": "ok", "water_censored": False, "water_nearest_dist_m": 100.0},
        {"water_status": "ok", "water_censored": False, "water_nearest_dist_m": 300.0},
        {"water_status": "censored", "water_censored": True,
         "water_nearest_dist_m": 5000.0},
    ])
    check("water summary excludes censored",
          water_summary["hit_only_mean_m"] == 200.0
          and water_summary["censored"] == 1
          and abs(water_summary["censored_rate"] - 1 / 3) < 1e-4,
          f"mean={water_summary['hit_only_mean_m']} censored={water_summary['censored_rate']:.3f}")

    channel_summary = _channel_summary([
        {"stream_upstream_converged": True, "stream_upstream_capped": False,
         "stream_upstream_bearing_deg": 90.0},
        {"stream_upstream_converged": False, "stream_upstream_capped": True,
         "stream_upstream_bearing_deg": None},
    ], "upstream")
    check("channel summary excludes capped",
          channel_summary["mean_bearing_deg"] == 90.0
          and channel_summary["converged"] == 1
          and channel_summary["capped"] == 1,
          f"mean={channel_summary['mean_bearing_deg']} "
          f"converged={channel_summary['converged']}/{channel_summary['samples']}")

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        dem_path = tmp / "dem.tif"
        stream_path = tmp / "stream.tif"
        prof = {
            "driver": "GTiff", "width": shape[1], "height": shape[0], "count": 1,
            "dtype": "float32", "crs": "EPSG:32649", "transform": transform,
            "nodata": NODATA,
        }
        with rasterio.open(dem_path, "w", **prof) as dst:
            dst.write(east.astype("float32"), 1)
        with rasterio.open(stream_path, "w", **prof) as dst:
            dst.write(stream_east.astype("float32"), 1)
        relief_out = tmp / "relief.tif"
        water_out = tmp / "water.tif"
        rb = relief_raster(dem_path, [150.0, 300.0], relief_out, block_size=64)
        wb = water_distance_bearing_raster(stream_path, water_out, 5000.0, block_size=64)
        with rasterio.open(relief_out) as rsrc:
            vals = rsrc.read(1, window=Window(55, 55, 10, 10))
            relief_bands = rsrc.count
        check("raster relief output", relief_bands == 2 and len(rb) == 2
              and np.isfinite(vals).any(), f"bands={rb}")
        with rasterio.open(water_out) as wsrc:
            dist = wsrc.read(1, window=Window(55, 55, 10, 10))
            bearing = wsrc.read(2, window=Window(55, 55, 10, 10))
            water_bands = wsrc.count
        check("raster water output", water_bands == 3 and len(wb) == 3
              and np.nanmax(dist) <= 5000.0 and np.isfinite(bearing).any(),
              f"bands={wb} max_dist={float(np.nanmax(dist)):.1f}")

        mask_path = tmp / "mask.tif"
        mask_arr = np.ones(shape, dtype="float32")
        mask_arr[:, 60:] = NODATA
        with rasterio.open(mask_path, "w", **prof) as dst:
            dst.write(mask_arr, 1)
        masked_out = tmp / "water_masked.tif"
        water_distance_bearing_raster(stream_path, masked_out, 5000.0,
                                      block_size=64, mask_path=mask_path)
        with rasterio.open(masked_out) as wsrc:
            md = wsrc.read(1, window=Window(55, 55, 10, 10))
            mc = wsrc.read(3, window=Window(55, 55, 10, 10))
        summary = water_raster_summary(masked_out)
        check("raster water mask", np.isfinite(md[:, :5]).all()
              and np.all(md[:, 5:] == NODATA) and np.all(mc[:, 5:] == NODATA)
              and summary["samples"] == 7200,
              f"samples={summary['samples']}")

    failed = [name for name, ok, _ in checks if not ok]
    print(f"\n{len(checks) - len(failed)}/{len(checks)} checks passed")
    return 0 if not failed else 1


def main() -> int:
    args = build_parser().parse_args()
    if args.command == "self-test":
        return run_self_test()
    if args.command == "site":
        return run_site(args)
    if args.command == "raster":
        return run_raster(args)
    raise SystemExit(f"unknown command: {args.command}")


if __name__ == "__main__":
    sys.exit(main())
