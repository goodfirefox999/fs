"""Summarize GEDTM30 vs GLO-30 comparison metrics from saved artifacts.

Reads the rasters produced by the comparison run (data/gedtm30/) and prints
the headline numbers used in docs/GEDTM30对比-博白玉林窗口实测-2026-11-03.md.
It does not re-run pysheds routing; hydro_glo/ and hydro_ged/ must already exist.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import rasterio
from scipy.ndimage import binary_erosion, distance_transform_edt, label, uniform_filter

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "data" / "gedtm30"
REF = ROOT / "data" / "hydro_window" / "window_dem.tif"
CELL_KM2 = 900 / 1e6
BLOCK = 33
SLOPE_BINS = [0, 2, 5, 15, 25, 35, np.inf]
SLOPE_LABELS = ["0-2", "2-5", "5-15", "15-25", "25-35", ">35"]


def read(path: Path) -> tuple[np.ndarray, float]:
    with rasterio.open(path) as src:
        return src.read(1).astype("float64"), src.nodata


def load() -> dict:
    with rasterio.open(REF) as src:
        ref = src.read(1)
        land = ref != src.nodata

    glo, glo_nd = read(BASE / "glo30_raw_32649.tif")
    ged, ged_nd = read(BASE / "gedtm30_32649.tif")
    glo_bad = (glo == glo_nd) if np.isfinite(glo_nd) else ~np.isfinite(glo)
    ged_bad = (ged == ged_nd) if np.isfinite(ged_nd) else ~np.isfinite(ged)
    common = land & ~glo_bad & ~ged_bad

    return {
        "land": land,
        "glo": glo,
        "ged": ged,
        "glo_bad": glo_bad,
        "ged_bad": ged_bad,
        "common": common,
    }


def diff_metrics(d: dict) -> dict:
    common = d["common"]
    full = d["ged"] - d["glo"]
    delta = full[common]
    out = {
        "common_cells": int(common.sum()),
        "mean_m": round(float(delta.mean()), 2),
        "median_m": round(float(np.median(delta)), 2),
        "sd_m": round(float(delta.std()), 2),
        "min_m": round(float(delta.min()), 2),
        "max_m": round(float(delta.max()), 2),
        "within_5_pct": round(float((np.abs(delta) <= 5).mean() * 100), 2),
        "within_10_pct": round(float((np.abs(delta) <= 10).mean() * 100), 2),
        "within_15_pct": round(float((np.abs(delta) <= 15).mean() * 100), 4),
        "within_20_pct": round(float((np.abs(delta) <= 20).mean() * 100), 4),
        "beyond_30_cells": int((np.abs(delta) > 30).sum()),
        "beyond_15_pct": round(float((np.abs(delta) > 15).mean() * 100), 4),
        "beyond_20_pct": round(float((np.abs(delta) > 20).mean() * 100), 4),
    }

    blocks = []
    grid = np.full(
        (int(np.ceil(full.shape[0] / BLOCK)), int(np.ceil(full.shape[1] / BLOCK))),
        np.nan,
    )
    for i, r0 in enumerate(range(0, full.shape[0], BLOCK)):
        for j, c0 in enumerate(range(0, full.shape[1], BLOCK)):
            m = common[r0 : r0 + BLOCK, c0 : c0 + BLOCK]
            if m.sum() >= 200:
                grid[i, j] = np.median(full[r0 : r0 + BLOCK, c0 : c0 + BLOCK][m])
                blocks.append(grid[i, j])
    blocks = np.asarray(blocks)
    z = blocks.mean()
    num = 0.0
    pairs = 0
    for di, dj in ((1, 0), (0, 1)):
        if di:
            a, b = grid[:-di, :], grid[di:, :]
        else:
            a, b = grid[:, :-dj], grid[:, dj:]
        ok = np.isfinite(a) & np.isfinite(b)
        num += float(((a[ok] - z) * (b[ok] - z)).sum())
        pairs += int(ok.sum())
    out["blocks"] = {
        "n": int(blocks.size),
        "mean_m": round(float(z), 2),
        "median_m": round(float(np.median(blocks)), 2),
        "sd_m": round(float(blocks.std()), 2),
        "min_m": round(float(blocks.min()), 2),
        "max_m": round(float(blocks.max()), 2),
        "pct_gt_10m_from_median": round(
            float((np.abs(blocks - np.median(blocks)) > 10).mean() * 100), 2
        ),
        "moran_i": round(float(blocks.size / pairs * num / ((blocks - z) ** 2).sum()), 3),
    }

    bands = []
    for lo, hi in [(0, 50), (50, 150), (150, 300), (300, 600), (600, 2000)]:
        m = common & (d["glo"] >= lo) & (d["glo"] < hi)
        if m.any():
            v = (d["ged"] - d["glo"])[m]
            bands.append(
                {
                    "band_m": f"{lo}-{hi}",
                    "cells": int(m.sum()),
                    "median_m": round(float(np.median(v)), 2),
                    "pct_gt_15m": round(float((np.abs(v) > 15).mean() * 100), 2),
                }
            )
    out["bands"] = bands
    return out


def ridge_metrics(d: dict) -> list[dict]:
    common = d["common"]
    rows = []
    for k in (9, 15):
        tpi = {}
        for name, arr, bad in (
            ("glo", d["glo"], d["glo_bad"]),
            ("ged", d["ged"], d["ged_bad"]),
        ):
            w = np.where(bad, 0.0, arr)
            ww = (~bad).astype("float64")
            mean = np.divide(
                uniform_filter(w, k, mode="nearest"),
                uniform_filter(ww, k, mode="nearest"),
                out=np.zeros_like(w),
                where=uniform_filter(ww, k, mode="nearest") > 0,
            )
            tpi[name] = np.where(bad, np.nan, arr - mean)
        for threshold in (5, 10, 15):
            mg = common & np.isfinite(tpi["glo"]) & (tpi["glo"] > threshold)
            me = common & np.isfinite(tpi["ged"]) & (tpi["ged"] > threshold)
            if mg.sum() < 1000 or me.sum() < 1000:
                continue
            dg = distance_transform_edt(~me) * 30
            de = distance_transform_edt(~mg) * 30
            a, b = dg[mg], de[me]
            rows.append(
                {
                    "window": f"{k}x{k}",
                    "threshold_m": threshold,
                    "glo_ridge_cells": int(mg.sum()),
                    "ged_ridge_cells": int(me.sum()),
                    "glo_to_ged_median_m": int(np.median(a)),
                    "glo_to_ged_p90_m": int(np.percentile(a, 90)),
                    "glo_to_ged_within_30_pct": round(float((a <= 30).mean() * 100), 1),
                    "ged_to_glo_median_m": int(np.median(b)),
                    "ged_to_glo_p90_m": int(np.percentile(b, 90)),
                    "ged_to_glo_within_30_pct": round(float((b <= 30).mean() * 100), 1),
                }
            )
    return rows


def slope_metrics(d: dict) -> dict:
    with rasterio.open(BASE / "slope_glo30.tif") as src:
        a = src.read(1).astype("float64")
    with rasterio.open(BASE / "slope_gedtm30.tif") as src:
        b = src.read(1).astype("float64")
    valid = np.isfinite(a) & np.isfinite(b) & d["land"]
    h1 = np.histogram(a[valid], bins=SLOPE_BINS)[0]
    h2 = np.histogram(b[valid], bins=SLOPE_BINS)[0]

    with rasterio.open(BASE / "slope_class_delta_ged_minus_glo.tif") as src:
        delta = src.read(1).astype("float64")
    cvalid = np.isfinite(delta)
    changed = cvalid & (delta != 0)
    labelled, _ = label(changed, structure=np.ones((3, 3)))
    sizes = np.bincount(labelled.ravel())[1:]

    frac = []
    for r0 in range(0, delta.shape[0], BLOCK):
        for c0 in range(0, delta.shape[1], BLOCK):
            v = cvalid[r0 : r0 + BLOCK, c0 : c0 + BLOCK]
            c = changed[r0 : r0 + BLOCK, c0 : c0 + BLOCK]
            if v.sum() >= 800:
                frac.append(c.sum() / v.sum())
    frac = np.asarray(frac)
    return {
        "valid_cells": int(valid.sum()),
        "changed_cells": int(changed.sum()),
        "changed_pct": round(float(changed.sum() / cvalid.sum() * 100), 2),
        "components": int(sizes.size),
        "component_median_px": float(np.median(sizes)),
        "component_p90_px": float(np.percentile(sizes, 90)),
        "component_max_px": int(sizes.max()),
        "components_ge_1000": int((sizes >= 1000).sum()),
        "blocks": int(frac.size),
        "block_pct_gt_10": round(float((frac > 0.1).mean() * 100), 1),
        "block_pct_gt_20": round(float((frac > 0.2).mean() * 100), 1),
        "block_pct_gt_50": round(float((frac > 0.5).mean() * 100), 1),
        "block_max_pct": round(float(frac.max() * 100), 1),
        "classes": {
            label: {
                "glo_km2": round(float(x * CELL_KM2), 1),
                "ged_km2": round(float(y * CELL_KM2), 1),
                "rel_pct": round(float((y - x) / x * 100), 1) if x else None,
            }
            for label, x, y in zip(SLOPE_LABELS, h1, h2)
        },
    }


def fill_metrics() -> dict:
    out = {}
    for name in ("glo", "ged"):
        with rasterio.open(BASE / f"hydro_{name}" / "fill_depth.tif") as src:
            v = src.read(1).astype("float64").ravel()
        with rasterio.open(BASE / f"hydro_{name}" / "streams_5km2.tif") as src:
            stream_cells = int((src.read(1) > 0).sum())
        out[name] = {
            "fill_vol_km3": round(float(v.sum() * 900 / 1e9), 4),
            "fill_cells_gt_5m": int((v > 5).sum()),
            "fill_cells_gt_1m": int((v > 1).sum()),
            "fill_cells_gt_0_1m": int((v > 0.1).sum()),
            "fill_max_m": round(float(v.max()), 2),
            "stream_cells": stream_cells,
        }
    return out


def catchment_metrics(path_a: Path, path_b: Path) -> dict:
    with rasterio.open(path_a) as src:
        a = src.read(1) > 0
    with rasterio.open(path_b) as src:
        b = src.read(1) > 0
    inter = int((a & b).sum())
    union = int((a | b).sum())
    pa = a ^ binary_erosion(a)
    pb = b ^ binary_erosion(b)
    da = distance_transform_edt(~pa) * 30
    db = distance_transform_edt(~pb) * 30
    va, vb = db[pa], da[pb]
    return {
        "glo_km2": round(float(a.sum() * CELL_KM2), 1),
        "ged_km2": round(float(b.sum() * CELL_KM2), 1),
        "ratio": round(float(b.sum() / a.sum()), 4),
        "iou": round(float(inter / union), 4),
        "glo_only_km2": round(float((a & ~b).sum() * CELL_KM2), 1),
        "ged_only_km2": round(float((b & ~a).sum() * CELL_KM2), 1),
        "bnd_glo_to_ged_median_m": int(np.median(va)),
        "bnd_glo_to_ged_p90_m": int(np.percentile(va, 90)),
        "bnd_ged_to_glo_median_m": int(np.median(vb)),
        "bnd_ged_to_glo_p90_m": int(np.percentile(vb, 90)),
    }


def main() -> None:
    d = load()
    summary = {
        "diff": diff_metrics(d),
        "ridge": ridge_metrics(d),
        "slope": slope_metrics(d),
        "fill": fill_metrics(),
        "catchments": {
            "nanliu_mouth": catchment_metrics(
                BASE / "catchmouth_Nanliu_glo.tif", BASE / "catchmouth_Nanliu_ged.tif"
            ),
            "beiliu_1629_2871": catchment_metrics(
                BASE / "catch_glo_1629_2871.tif", BASE / "catch_ged_1629_2871.tif"
            ),
            "bobai_3018_1469": catchment_metrics(
                BASE / "catch_glo_3018_1469.tif", BASE / "catch_ged_3018_1469.tif"
            ),
            "bobai_terminal": catchment_metrics(
                BASE / "catch_glo_terminal.tif", BASE / "catch_ged_terminal.tif"
            ),
        },
    }

    with rasterio.open(BASE / "glo30_raw_32649.tif") as src:
        glo = src.read(1).astype("float64")
        glo_nd = src.nodata
    with rasterio.open(BASE / "gedtm30_32649.tif") as src:
        ged = src.read(1).astype("float64")
        ged_nd = src.nodata
    common = d["common"]
    glo_sea = common & (glo <= 0.5)
    ged_sea = common & (ged <= 0.5)
    lg = (~d["glo_bad"]) & (glo > 0.5)
    le = (~d["ged_bad"]) & (ged > 0.5)

    def bnd(m: np.ndarray) -> np.ndarray:
        return m ^ binary_erosion(m)

    bg, be = bnd(lg), bnd(le)
    dg = distance_transform_edt(~bg) * 30
    de = distance_transform_edt(~be) * 30
    sea = {
        "glo_sea_cells_in_land": int(glo_sea.sum()),
        "ged_sea_cells_in_land": int(ged_sea.sum()),
        "delta_cells": int(ged_sea.sum() - glo_sea.sum()),
        "delta_km2": round(float((ged_sea.sum() - glo_sea.sum()) * CELL_KM2), 2),
        "coast_glo_to_ged_median_m": int(np.median(de[bg])),
        "coast_glo_to_ged_p90_m": int(np.percentile(de[bg], 90)),
        "coast_glo_to_ged_p99_m": int(np.percentile(de[bg], 99)),
        "coast_ged_to_glo_median_m": int(np.median(dg[be])),
        "coast_ged_to_glo_p90_m": int(np.percentile(dg[be], 90)),
        "coast_ged_to_glo_p99_m": int(np.percentile(dg[be], 99)),
    }
    summary["sea"] = sea

    out_path = BASE / "compare_summary.json"
    with out_path.open("w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=2)

    print(json.dumps(summary, ensure_ascii=False, indent=2))
    print(f"\nwritten: {out_path}")


if __name__ == "__main__":
    main()
