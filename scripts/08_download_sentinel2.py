#!/usr/bin/env python3
"""Search and download Sentinel-2 L2A products from Copernicus Data Space.

Search is anonymous. Downloads need CDSE credentials or a token:

    export CDSE_USERNAME='you@example.com'
    export CDSE_PASSWORD='...'
    python scripts/08_download_sentinel2.py --region bobai \
        --start 2025-11-01 --end 2026-02-28 --cloud 10 --sort cloud --download

Only the Python standard library is used. The script is a skeleton: it keeps
the search/download contract explicit, writes a manifest, and leaves seasonal
compositing / cloud masking to the QGIS or raster stage. Cloud cover is the
whole-scene metadata value, not the cloud cover inside your AOI.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import shutil
import ssl
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any

CATALOGUE = "https://catalogue.dataspace.copernicus.eu/odata/v1/Products"
DOWNLOAD = "https://download.dataspace.copernicus.eu/odata/v1/Products"
TOKEN_URL = "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"
PAGE_SIZE = 100
CHUNK = 1024 * 1024
USER_AGENT = "guangxi-dem-sentinel2/0.2"

# Guangxi spans UTM zones 48/49 and MGRS latitude bands Q/R. These are tile
# prefixes, not the full ~50 tile IDs; --tile does a substring match on the
# product name (e.g. "..._T49QDF_...").
REGIONS: dict[str, dict[str, Any]] = {
    "guangxi": {
        "bbox": (104.45, 20.90, 112.06, 26.39),
        "tiles": ("48Q", "48R", "49Q", "49R"),
    },
    "bobai": {
        "bbox": (109.55, 21.45, 110.55, 23.10),
        "tiles": ("49Q",),
    },
}

BAND_RE = re.compile(r"_(B0[1-9]|B1[0-2]|B8A|TCI|SCL)_(10m|20m|60m)\.jp2$", re.IGNORECASE)
VALID_BANDS = {f"B{i:02d}" for i in range(1, 13)} | {"B8A", "TCI", "SCL"}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Search/download Sentinel-2 L2A from Copernicus Data Space Ecosystem."
    )
    aoi = p.add_mutually_exclusive_group(required=True)
    aoi.add_argument(
        "--bbox",
        nargs=4,
        type=float,
        metavar=("LON_MIN", "LAT_MIN", "LON_MAX", "LAT_MAX"),
        help="AOI bounding box in EPSG:4326",
    )
    aoi.add_argument(
        "--aoi",
        type=Path,
        help="GeoJSON polygon; the skeleton uses its bounding box",
    )
    aoi.add_argument(
        "--region",
        choices=tuple(REGIONS),
        help="built-in AOI + MGRS prefixes (guangxi, bobai)",
    )
    p.add_argument("--start", required=True, help="UTC start date, YYYY-MM-DD")
    p.add_argument("--end", required=True, help="UTC end date, YYYY-MM-DD")
    p.add_argument("--cloud", type=float, default=10.0, help="max cloud cover %% (default 10)")
    p.add_argument(
        "--product-type",
        default="S2MSI2A",
        choices=("S2MSI2A", "S2MSI1C"),
        help="S2MSI2A = L2A surface reflectance (default); S2MSI1C = L1C TOA",
    )
    p.add_argument("--limit", type=int, default=50, help="max products to keep (1-1000)")
    p.add_argument(
        "--tile",
        help="comma-separated MGRS prefixes, e.g. 49Q or 48Q,49Q (overrides --region preset)",
    )
    p.add_argument("--name-contains", help="client-side product-name substring filter")
    p.add_argument(
        "--min-size",
        type=float,
        default=0.0,
        help="client-side minimum product size in MB (e.g. 100 skips edge slivers)",
    )
    p.add_argument(
        "--sort",
        choices=("date", "cloud"),
        default="date",
        help="date = catalogue order (default); cloud = scan then sort by scene cloud",
    )
    p.add_argument(
        "--scan",
        type=int,
        default=500,
        help="max products to scan before sorting/filtering (1-5000, default 500)",
    )
    p.add_argument(
        "--bands",
        help="after download, extract these bands from the SAFE zip, e.g. B02,B03,B04,B08,TCI,SCL",
    )
    p.add_argument("--out", type=Path, default=Path("data/sentinel2"))
    p.add_argument("--manifest", type=Path, help="default: <out>/manifest.jsonl")
    p.add_argument("--save-search", type=Path, help="write search hits to this JSON file")
    p.add_argument("--download", action="store_true", help="download after search")
    p.add_argument("--dry-run", action="store_true", help="print the plan, do not download")
    p.add_argument("--overwrite", action="store_true", help="replace an existing final zip")
    p.add_argument("--workers", type=int, default=2, help="parallel downloads (1-8)")
    p.add_argument("--retry", type=int, default=3, help="retries per product")
    p.add_argument("--timeout", type=int, default=60, help="socket timeout seconds")
    p.add_argument("--token", default=os.environ.get("CDSE_TOKEN"), help="pre-obtained access token")
    p.add_argument("--username", default=os.environ.get("CDSE_USERNAME"))
    p.add_argument("--password", default=os.environ.get("CDSE_PASSWORD"))
    p.add_argument("--cacert", type=Path, help="CA bundle for TLS, e.g. /etc/ssl/cert.pem on macOS")
    args = p.parse_args()

    if not 1 <= args.limit <= 1000:
        p.error("--limit must be 1..1000")
    if not 1 <= args.workers <= 8:
        p.error("--workers must be 1..8")
    if not 0 <= args.cloud <= 100:
        p.error("--cloud must be 0..100")
    if not 1 <= args.scan <= 5000:
        p.error("--scan must be 1..5000")
    if args.min_size < 0:
        p.error("--min-size must be >= 0")
    if args.start > args.end:
        p.error("--start must be <= --end")
    for label, value in (("--start", args.start), ("--end", args.end)):
        try:
            datetime.strptime(value, "%Y-%m-%d")
        except ValueError:
            p.error(f"{label} must be YYYY-MM-DD")

    args.band_list = []
    if args.bands:
        if not args.download:
            p.error("--bands requires --download")
        requested = {
            item.strip().upper()
            for item in args.bands.split(",")
            if item.strip()
        }
        unknown = sorted(requested - VALID_BANDS)
        if unknown:
            p.error(f"unknown bands: {', '.join(unknown)} (allowed: {', '.join(sorted(VALID_BANDS))})")
        args.band_list = sorted(requested)
    return args


def bbox_from_args(args: argparse.Namespace) -> tuple[float, float, float, float]:
    if args.region:
        xmin, ymin, xmax, ymax = REGIONS[args.region]["bbox"]
    elif args.bbox is not None:
        xmin, ymin, xmax, ymax = args.bbox
    else:
        data = json.loads(args.aoi.read_text(encoding="utf-8"))
        points: list[tuple[float, float]] = []

        def walk(obj: Any) -> None:
            if isinstance(obj, dict):
                if "coordinates" in obj:
                    walk(obj["coordinates"])
                elif "geometry" in obj:
                    walk(obj["geometry"])
                elif "features" in obj:
                    walk(obj["features"])
                elif "geometries" in obj:
                    walk(obj["geometries"])
            elif isinstance(obj, list):
                if obj and isinstance(obj[0], (int, float)):
                    points.append((float(obj[0]), float(obj[1])))
                else:
                    for item in obj:
                        walk(item)

        walk(data)
        if not points:
            raise SystemExit(f"no coordinates found in {args.aoi}")
        xs = [p[0] for p in points]
        ys = [p[1] for p in points]
        xmin, ymin, xmax, ymax = min(xs), min(ys), max(xs), max(ys)

    if not (-180 <= xmin < xmax <= 180 and -90 <= ymin < ymax <= 90):
        raise SystemExit("bbox must satisfy -180<=lon_min<lon_max<=180 and -90<=lat_min<lat_max<=90")
    return xmin, ymin, xmax, ymax


def effective_tiles(args: argparse.Namespace) -> tuple[str, ...]:
    if args.tile:
        return tuple(part.strip() for part in args.tile.split(",") if part.strip())
    if args.region:
        return tuple(REGIONS[args.region]["tiles"])
    return ()


def matches_tile(product: dict[str, Any], prefixes: tuple[str, ...]) -> bool:
    if not prefixes:
        return True
    name = product.get("Name", "").upper()
    tile = product_tile(product).upper()
    return any(prefix.upper() in name or prefix.upper() in f"T{tile}" for prefix in prefixes)


def build_filter(args: argparse.Namespace, bbox: tuple[float, float, float, float]) -> str:
    xmin, ymin, xmax, ymax = bbox
    polygon = (
        f"POLYGON (({xmin} {ymin}, {xmax} {ymin}, {xmax} {ymax}, "
        f"{xmin} {ymax}, {xmin} {ymin}))"
    )
    return " and ".join(
        [
            "Collection/Name eq 'SENTINEL-2'",
            f"ContentDate/Start ge {args.start}T00:00:00.000Z",
            f"ContentDate/Start le {args.end}T23:59:59.999Z",
            "Attributes/OData.CSC.StringAttribute/any("
            f"att:att/Name eq 'productType' and att/OData.CSC.StringAttribute/Value eq '{args.product_type}')",
            "Attributes/OData.CSC.DoubleAttribute/any("
            f"att:att/Name eq 'cloudCover' and att/OData.CSC.DoubleAttribute/Value le {args.cloud:g})",
            f"OData.CSC.Intersects(area=geography'SRID=4326;{polygon}')",
            "Online eq true",
        ]
    )


def product_attr(product: dict[str, Any], name: str) -> Any:
    for attr in product.get("Attributes") or []:
        if attr.get("Name") == name:
            return attr.get("Value")
    return None


def product_start(product: dict[str, Any]) -> str:
    content = product.get("ContentDate") or {}
    return str(content.get("Start") or "")[:10]


def product_tile(product: dict[str, Any]) -> str:
    tile = product_attr(product, "tileId")
    if tile:
        return str(tile)
    match = re.search(r"_T([0-9]{2}[A-Z]{3})_", product.get("Name", ""))
    return match.group(1) if match else ""


def product_size(product: dict[str, Any]) -> int:
    try:
        return int(product.get("ContentLength") or 0)
    except (TypeError, ValueError):
        return 0


def human_size(num: int) -> str:
    value = float(num)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if value < 1024 or unit == "TB":
            return f"{value:.1f}{unit}"
        value /= 1024
    return f"{num}B"


def make_ssl_context(args: argparse.Namespace) -> ssl.SSLContext | None:
    if args.cacert:
        return ssl.create_default_context(cafile=str(args.cacert))
    return None


def request_json(url: str, timeout: int, context: ssl.SSLContext | None) -> dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout, context=context) as resp:
        return json.loads(resp.read().decode("utf-8"))


def request_json_with_retry(
    url: str, args: argparse.Namespace, attempts: int = 3
) -> dict[str, Any]:
    delay = 5.0
    for attempt in range(1, attempts + 1):
        try:
            return request_json(url, args.timeout, args.ssl_context)
        except urllib.error.HTTPError as exc:
            if exc.code not in (403, 429, 500, 502, 503, 504) or attempt == attempts:
                raise
            print(
                f"catalogue HTTP {exc.code}; retry {attempt}/{attempts - 1} in {delay:.0f}s",
                file=sys.stderr,
            )
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as exc:
            if attempt == attempts:
                raise
            print(
                f"catalogue {type(exc).__name__}; retry {attempt}/{attempts - 1} in {delay:.0f}s",
                file=sys.stderr,
            )
        time.sleep(delay)
        delay *= 3
    raise AssertionError("unreachable")


def search_products(args: argparse.Namespace) -> list[dict[str, Any]]:
    bbox = bbox_from_args(args)
    flt = build_filter(args, bbox)
    prefixes = effective_tiles(args)
    candidates: list[dict[str, Any]] = []
    skip = 0
    scanned = 0
    total: int | None = None

    while scanned < args.scan and (args.sort == "cloud" or len(candidates) < args.limit):
        top = min(PAGE_SIZE, args.scan - scanned)
        params = {
            "$filter": flt,
            "$orderby": "ContentDate/Start asc",
            "$top": str(top),
            "$skip": str(skip),
            "$expand": "Attributes",
            "$count": "true",
        }
        url = f"{CATALOGUE}?{urllib.parse.urlencode(params)}"
        try:
            data = request_json_with_retry(url, args)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:500]
            raise SystemExit(f"catalogue request failed: HTTP {exc.code}: {detail}") from exc
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as exc:
            raise SystemExit(f"catalogue request failed: {type(exc).__name__}: {exc}") from exc
        batch = data.get("value") or []
        if total is None:
            total = data.get("@odata.count")
        if not batch:
            break

        for product in batch:
            scanned += 1
            if not matches_tile(product, prefixes):
                continue
            if args.min_size and product_size(product) < args.min_size * 1024 * 1024:
                continue
            if args.name_contains and args.name_contains.lower() not in product.get("Name", "").lower():
                continue
            candidates.append(product)
            if args.sort == "date" and len(candidates) >= args.limit:
                break

        skip += len(batch)
        if len(batch) < top:
            break

    if args.sort == "cloud":
        def cloud_key(product: dict[str, Any]) -> tuple[bool, float, str]:
            cloud = product_attr(product, "cloudCover")
            value = float(cloud) if isinstance(cloud, (int, float)) else 1e9
            return (cloud is None, value, product_start(product))

        candidates.sort(key=cloud_key)

    kept = candidates[: args.limit]
    print(f"total matching in catalogue: {total if total is not None else 'unknown'}")
    print(f"scanned: {scanned}; matched filters: {len(candidates)}; kept: {len(kept)}")
    if args.sort == "cloud":
        print(f"sorted by whole-scene cloud cover over the first {scanned} scanned products")
    return kept


def print_products(products: list[dict[str, Any]]) -> None:
    print(f"{'#':>3}  {'date':10}  {'cloud':>5}  {'tile':6}  {'size':>9}  name")
    for i, product in enumerate(products, 1):
        cloud = product_attr(product, "cloudCover")
        cloud_text = f"{float(cloud):5.1f}" if isinstance(cloud, (int, float)) else "    ?"
        print(
            f"{i:>3}  {product_start(product):10}  {cloud_text}  "
            f"{product_tile(product):6}  {human_size(product_size(product)):>9}  {product.get('Name', '')}"
        )


class TokenManager:
    def __init__(
        self,
        token: str | None,
        username: str | None,
        password: str | None,
        context: ssl.SSLContext | None,
    ):
        self._token = token
        self._username = username
        self._password = password
        self._context = context
        self._expires_at = 0.0
        self._lock = threading.Lock()

    def get(self) -> str:
        with self._lock:
            if self._token and time.time() < self._expires_at - 60:
                return self._token
            if self._token and not self._username:
                return self._token
            self._refresh_locked()
            return self._token or ""

    def invalidate(self) -> None:
        with self._lock:
            self._token = None
            self._expires_at = 0.0

    def _refresh_locked(self) -> None:
        if not self._username or not self._password:
            if self._token:
                return
            raise SystemExit(
                "download needs credentials: set CDSE_USERNAME and CDSE_PASSWORD, "
                "or pass --token"
            )
        body = urllib.parse.urlencode(
            {
                "client_id": "cdse-public",
                "grant_type": "password",
                "username": self._username,
                "password": self._password,
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            TOKEN_URL,
            data=body,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": USER_AGENT,
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=30, context=self._context) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")[:500]
            raise SystemExit(f"token request failed: HTTP {exc.code}: {detail}") from exc
        token = payload.get("access_token")
        if not token:
            raise SystemExit(f"token response has no access_token: {payload}")
        self._token = token
        self._expires_at = time.time() + float(payload.get("expires_in") or 600)


def safe_name(product: dict[str, Any]) -> str:
    name = product.get("Name") or str(product.get("Id"))
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._")
    if not name.lower().endswith((".zip", ".nc")):
        name += ".zip"
    return name


def extract_bands(
    zip_path: Path, dest: Path, bands: list[str], overwrite: bool
) -> tuple[list[Path], list[str]]:
    wanted = {band.upper() for band in bands}
    written: list[Path] = []
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as zf:
        for member in zf.infolist():
            if "/IMG_DATA/" not in member.filename:
                continue
            base = PurePosixPath(member.filename).name
            match = BAND_RE.search(base)
            if not match or match.group(1).upper() not in wanted:
                continue
            target = dest / base
            if target.exists() and not overwrite:
                written.append(target)
                continue
            with zf.open(member) as src, target.open("wb") as dst:
                shutil.copyfileobj(src, dst)
            written.append(target)
    found = {
        match.group(1).upper()
        for path in written
        if (match := BAND_RE.search(path.name))
    }
    return written, sorted(wanted - found)


def download_one(
    product: dict[str, Any],
    args: argparse.Namespace,
    tokens: TokenManager,
    manifest_path: Path,
    manifest_lock: threading.Lock,
) -> dict[str, Any]:
    pid = product["Id"]
    name = product.get("Name", pid)
    target = args.out / safe_name(product)
    expected = product_size(product)
    url = f"{DOWNLOAD}({pid})/$value"
    record: dict[str, Any] = {
        "id": pid,
        "name": name,
        "datetime": (product.get("ContentDate") or {}).get("Start"),
        "cloud_cover": product_attr(product, "cloudCover"),
        "tile": product_tile(product),
        "content_length": expected,
        "s3_path": product.get("S3Path"),
        "download_url": url,
        "path": str(target),
    }

    if target.exists() and not args.overwrite:
        actual = target.stat().st_size
        if expected and actual == expected:
            record.update(status="exists", bytes=actual)
            write_manifest(manifest_path, record, manifest_lock)
            print(f"skip (exists): {target.name}")
            return record
        record.update(status="exists-wrong-size", bytes=actual, expected=expected)
        write_manifest(manifest_path, record, manifest_lock)
        print(f"skip (size mismatch, use --overwrite): {target.name}")
        return record

    part = target.with_name(target.name + ".part")
    last_error = ""
    for attempt in range(args.retry + 1):
        try:
            existing = part.stat().st_size if part.exists() else 0
            headers = {"User-Agent": USER_AGENT, "Authorization": f"Bearer {tokens.get()}"}
            if existing:
                headers["Range"] = f"bytes={existing}-"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=args.timeout, context=args.ssl_context) as resp:
                mode = "ab" if existing and resp.status == 206 else "wb"
                if mode == "wb":
                    existing = 0
                with part.open(mode) as fh:
                    while True:
                        chunk = resp.read(CHUNK)
                        if not chunk:
                            break
                        fh.write(chunk)
                        existing += len(chunk)
            if expected and existing != expected:
                raise IOError(f"size mismatch after download: {existing} != {expected}")
            os.replace(part, target)
            record.update(status="downloaded", bytes=existing)
            write_manifest(manifest_path, record, manifest_lock)
            print(f"done: {target.name} ({human_size(existing)})")
            return record
        except urllib.error.HTTPError as exc:
            last_error = f"HTTP {exc.code}: {exc.read().decode('utf-8', errors='replace')[:300]}"
            if exc.code in (401, 403):
                tokens.invalidate()
            if exc.code in (401, 403, 429, 500, 502, 503, 504) and attempt < args.retry:
                delay = exc.headers.get("Retry-After") if exc.headers else None
                time.sleep(int(delay) if delay and delay.isdigit() else min(2**attempt, 60))
                continue
            break
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as exc:
            last_error = f"{type(exc).__name__}: {exc}"
            if attempt < args.retry:
                time.sleep(min(2**attempt, 60))
                continue
            break

    record.update(status="failed", error=last_error)
    write_manifest(manifest_path, record, manifest_lock)
    print(f"FAILED: {target.name}: {last_error}", file=sys.stderr)
    return record


def write_manifest(path: Path, record: dict[str, Any], lock: threading.Lock) -> None:
    with lock:
        with path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")


def main() -> int:
    args = parse_args()
    args.ssl_context = make_ssl_context(args)
    bbox = bbox_from_args(args)
    if args.download and not args.dry_run and not args.token and not (args.username and args.password):
        raise SystemExit(
            "download needs credentials: set CDSE_USERNAME and CDSE_PASSWORD, or pass --token"
        )
    products = search_products(args)
    print_products(products)
    if args.save_search:
        hits = [
            {
                "id": product.get("Id"),
                "name": product.get("Name"),
                "datetime": (product.get("ContentDate") or {}).get("Start"),
                "cloud_cover": product_attr(product, "cloudCover"),
                "tile": product_tile(product),
                "content_length": product_size(product),
                "s3_path": product.get("S3Path"),
            }
            for product in products
        ]
        args.save_search.parent.mkdir(parents=True, exist_ok=True)
        args.save_search.write_text(
            json.dumps(hits, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print(f"search hits: {args.save_search}")

    if not products:
        return 0
    if not args.download or args.dry_run:
        print("search-only; add --download to fetch the listed products")
        return 0

    args.out.mkdir(parents=True, exist_ok=True)
    manifest = args.manifest or (args.out / "manifest.jsonl")
    manifest.parent.mkdir(parents=True, exist_ok=True)
    query_path = args.out / "query.json"
    query_path.write_text(
        json.dumps(
            {
                "created_utc": datetime.now(timezone.utc).isoformat(),
                "bbox": bbox,
                "region": args.region,
                "tiles": list(effective_tiles(args)),
                "start": args.start,
                "end": args.end,
                "cloud": args.cloud,
                "product_type": args.product_type,
                "sort": args.sort,
                "scan": args.scan,
                "min_size_mb": args.min_size,
                "bands": args.band_list,
                "count": len(products),
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    tokens = TokenManager(args.token, args.username, args.password, args.ssl_context)
    manifest_lock = threading.Lock()
    results: list[dict[str, Any]] = []

    if args.workers == 1:
        for product in products:
            results.append(download_one(product, args, tokens, manifest, manifest_lock))
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
            futures = [
                pool.submit(download_one, product, args, tokens, manifest, manifest_lock)
                for product in products
            ]
            for future in concurrent.futures.as_completed(futures):
                results.append(future.result())

    if args.band_list:
        for record in results:
            if record["status"] not in ("downloaded", "exists"):
                continue
            zip_path = Path(record["path"])
            if not zip_path.exists():
                continue
            dest = args.out / zip_path.stem
            try:
                files, missing = extract_bands(
                    zip_path, dest, args.band_list, args.overwrite
                )
            except (zipfile.BadZipFile, OSError) as exc:
                print(f"band extraction failed: {zip_path.name}: {exc}", file=sys.stderr)
                continue
            note = f"; missing: {','.join(missing)}" if missing else ""
            print(f"bands: {len(files)} files -> {dest}{note}")

    ok = sum(1 for r in results if r["status"] in ("downloaded", "exists"))
    failed = [r for r in results if r["status"] not in ("downloaded", "exists")]
    print(f"summary: ok={ok} failed={len(failed)} manifest={manifest}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
