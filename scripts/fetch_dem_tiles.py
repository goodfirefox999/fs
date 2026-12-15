# -*- coding: utf-8 -*-
"""
并发下载 Copernicus DEM GLO-30 瓦片（AWS 公开桶，匿名可读）。

  用法：
    python scripts/fetch_dem_tiles.py            # 下载 scripts/dem_tiles_guangxi.txt 列出的全部瓦片
    python scripts/fetch_dem_tiles.py N22_00_E108 N23_00_E109   # 只下载指定瓦片

  已下完且字节数与远端一致的瓦片自动跳过，可安全重跑（断点续传）。
  本机链路会频繁在半途关闭连接，因此下载按 Range 分段、边收边写盘，
  只有拿到新字节的轮次才算有效，连续无进展才放弃这张瓦片。
  瓦片编号 = 该 1°x1° 图幅西南角坐标，命名 N<lat>_00_E<lon>_00。
"""

import os
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DEM_DIR = os.path.join(BASE_DIR, "data", "raw_dem")
TILE_LIST = os.path.join(BASE_DIR, "scripts", "dem_tiles_guangxi.txt")
BASE_URL = "https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com"
WORKERS = 6
SEGMENT = 8 << 20
STALL_LIMIT = 30  # 连续多少轮一字节都没进来才算这张图失败

_print_lock = threading.Lock()


def log(msg: str) -> None:
    with _print_lock:
        print(msg, flush=True)


def remote_length(url: str) -> int:
    req = urllib.request.Request(url, method="HEAD")
    with urllib.request.urlopen(req, timeout=30) as resp:
        return int(resp.headers["Content-Length"])


def fetch(tile: str) -> bool:
    name = f"Copernicus_DSM_COG_10_{tile}_DEM.tif"
    url = f"{BASE_URL}/Copernicus_DSM_COG_10_{tile}_DEM/{name}"
    dst = os.path.join(RAW_DEM_DIR, name)
    part = dst + ".part"

    try:
        total = remote_length(url)
    except Exception as e:
        log(f"[FAIL-HEAD] {tile}: {e}")
        return False

    if os.path.exists(dst) and os.path.getsize(dst) == total:
        log(f"[skip] {tile} 已存在")
        return True

    have = os.path.getsize(part) if os.path.exists(part) else 0
    if have > total:  # 上次中断留下的坏文件
        have = 0
    stall = 0
    with open(part, "r+b" if have else "wb") as fh:
        while have < total:
            end = min(have + SEGMENT, total) - 1
            req = urllib.request.Request(url, headers={"Range": f"bytes={have}-{end}"})
            before = have
            try:
                with urllib.request.urlopen(req, timeout=90) as resp:
                    status = resp.status
                    if status == 200:
                        # Range 被中间层吞掉，返回整文件：丢弃进度从头写
                        log(f"[warn] {tile} 服务端忽略 Range，重写")
                        have = 0
                        fh.truncate(0)
                    elif status != 206:
                        log(f"[bad-status] {tile}: HTTP {status}")
                        status = None
                    if status in (200, 206):
                        while have < total:
                            chunk = resp.read(1 << 20)
                            if not chunk:
                                break
                            fh.seek(have)
                            fh.write(chunk)
                            fh.truncate(have + len(chunk))
                            fh.flush()
                            have += len(chunk)
            except Exception as e:
                log(f"[drop] {tile} @ {have}/{total}: {type(e).__name__}")
            if have > before:
                stall = 0
            else:
                stall += 1
                if stall > STALL_LIMIT:
                    log(f"[FAIL] {tile} 停在 {have}/{total}")
                    return False
                time.sleep(min(stall, 5))

    if os.path.getsize(part) != total:
        log(f"[FAIL] {tile} 大小不符 {os.path.getsize(part)}/{total}")
        return False
    os.replace(part, dst)
    log(f"[ok] {tile} {total/1e6:.1f} MB")
    return True


def main() -> int:
    os.makedirs(RAW_DEM_DIR, exist_ok=True)
    tiles = (
        sys.argv[1:]
        if len(sys.argv) > 1
        else [l.strip() for l in open(TILE_LIST) if l.strip() and not l.startswith("#")]
    )
    log(f"待处理瓦片 {len(tiles)} 张，并发 {WORKERS}")
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        results = list(pool.map(fetch, tiles))
    bad = [t for t, ok in zip(tiles, results) if not ok]
    log(f"完成 {len(results) - len(bad)}/{len(results)}")
    if bad:
        log("失败瓦片：" + " ".join(bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
