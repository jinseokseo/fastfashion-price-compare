#!/usr/bin/env python3
"""Update and validate exchange_rates.json, products.json, and prices.json.

Usage:
  python3 scripts/update_data.py                  # MVP mock mode (default)
  python3 scripts/update_data.py --validate-only  # Schema & referential integrity check only
  python3 scripts/update_data.py --live-fx        # Fetch live ECB FX rates via Frankfurter API
  python3 scripts/update_data.py --mode live      # Dispatch to live brand collector skeletons
  python3 scripts/update_data.py --dry-run        # Run without writing JSON files
  python3 scripts/update_data.py --simulate-change # Deterministic +/-1% mock delta test
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any

# Allow running directly as `python3 scripts/update_data.py`
SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from adapters.exchange_rate import (
    FrankfurterExchangeRateAdapter,
    MockExchangeRateAdapter,
)
from adapters.price_collectors import (
    LiveCompositePriceAdapter,
    MockPriceAdapter,
)

REPO_ROOT = SCRIPT_DIR.parent
DATA_DIR = REPO_ROOT / "data"
PRODUCTS_FILE = DATA_DIR / "products.json"
PRICES_FILE = DATA_DIR / "prices.json"
FX_FILE = DATA_DIR / "exchange_rates.json"

KST = dt.timezone(dt.timedelta(hours=9))
REQUIRED_BRANDS = {"massimo-dutti", "cos", "arket", "uniqlo", "hm"}
REQUIRED_COUNTRIES = {"KR", "US", "JP", "GB", "DE", "ES"}


def read_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(serialized)
        os.replace(tmp_name, path)
    except Exception:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
        raise


def validate_datasets(
    products_data: dict[str, Any],
    prices_data: dict[str, Any],
    fx_data: dict[str, Any],
) -> None:
    brands = products_data.get("brands", [])
    products = products_data.get("products", [])
    countries = prices_data.get("countries", [])
    items = prices_data.get("items", {})
    rates = fx_data.get("ratesToKrw", {})

    brand_ids = {b["id"] for b in brands}
    missing_brands = REQUIRED_BRANDS - brand_ids
    if missing_brands:
        raise ValueError(f"Missing required brands in products.json: {sorted(missing_brands)}")

    country_codes = {c["code"] for c in countries}
    missing_countries = REQUIRED_COUNTRIES - country_codes
    if missing_countries:
        raise ValueError(f"Missing required countries in prices.json: {sorted(missing_countries)}")

    if "KRW" not in rates or float(rates["KRW"]) != 1.0:
        raise ValueError("exchange_rates.json must contain ratesToKrw.KRW == 1.0")

    required_currencies = {c["currency"] for c in countries}
    for cur in required_currencies:
        val = rates.get(cur)
        if not isinstance(val, (int, float)) or val <= 0:
            raise ValueError(f"Invalid exchange rate for currency {cur}: {val}")

    seen_skus: set[str] = set()
    seen_slugs: set[str] = set()
    for product in products:
        sku = product["sku"]
        slug = product["slug"]
        if sku in seen_skus:
            raise ValueError(f"Duplicate SKU found: {sku}")
        if slug in seen_slugs:
            raise ValueError(f"Duplicate slug found: {slug}")
        if product["brandId"] not in brand_ids:
            raise ValueError(f"Unknown brandId '{product['brandId']}' on SKU {sku}")
        seen_skus.add(sku)
        seen_slugs.add(slug)

        if sku not in items:
            raise ValueError(f"Missing price map in prices.json for SKU {sku}")
        image_url = product.get("imageUrl")
        image_source = product.get("imageSourceType", "none")
        if image_url is not None:
            if image_source not in {"official_affiliate", "user_permitted"}:
                raise ValueError(
                    f"SKU {sku} sets imageUrl without permitted imageSourceType ({image_source})"
                )
            if not str(image_url).startswith("https://"):
                raise ValueError(f"imageUrl must use HTTPS for SKU {sku}")
        for code in REQUIRED_COUNTRIES:
            entry = items[sku].get(code)
            if not entry:
                raise ValueError(f"Missing price entry for SKU {sku} / country {code}")
            price = entry.get("price")
            if price is not None:
                if not isinstance(price, (int, float)) or price <= 0:
                    raise ValueError(f"Invalid price for {sku} / {code}: {price}")
                orig_price = entry.get("originalPrice", price)
                if orig_price is not None and (
                    not isinstance(orig_price, (int, float)) or orig_price < price
                ):
                    raise ValueError(f"Invalid originalPrice for {sku} / {code}: {orig_price}")
            if entry.get("currency") not in rates:
                raise ValueError(f"Unknown currency {entry.get('currency')} for {sku} / {code}")
            if not str(entry.get("url", "")).startswith("https://"):
                raise ValueError(f"Official URL must use HTTPS for {sku} / {code}")
            if entry.get("urlType", "search") not in {"product", "search"}:
                raise ValueError(f"Invalid urlType for {sku} / {code}: {entry.get('urlType')}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Update and validate fast-fashion price datasets.")
    parser.add_argument(
        "--mode",
        choices=["mock", "live"],
        default=os.getenv("DATA_MODE", "mock"),
        help="Price collector mode (default: mock).",
    )
    parser.add_argument(
        "--live-fx",
        action="store_true",
        default=os.getenv("USE_LIVE_FX", "false").lower() == "true",
        help="Fetch live KRW exchange rates from Frankfurter (ECB) API.",
    )
    parser.add_argument(
        "--simulate-change",
        action="store_true",
        help="Apply deterministic minor mock price deltas to test automated commits.",
    )
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="Validate JSON schemas and cross-references without modifying files.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Run adapters and validation without writing output JSON files.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    products_data = read_json(PRODUCTS_FILE)
    prices_data = read_json(PRICES_FILE)
    fx_data = read_json(FX_FILE)

    validate_datasets(products_data, prices_data, fx_data)
    if args.validate_only:
        print(
            f"[OK] Validated {len(products_data['brands'])} brands, "
            f"{len(products_data['products'])} SKUs, "
            f"{len(prices_data['countries'])} countries, "
            f"{len(fx_data['ratesToKrw'])} currencies."
        )
        return 0

    now_utc = dt.datetime.now(dt.timezone.utc)
    iso_utc = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    iso_kst = now_utc.astimezone(KST).strftime("%Y-%m-%dT%H:%M:%S+09:00")

    currencies = list(fx_data["ratesToKrw"].keys())
    fx_adapter = (
        FrankfurterExchangeRateAdapter() if args.live_fx else MockExchangeRateAdapter()
    )
    try:
        new_rates = fx_adapter.fetch_rates_to_krw(currencies, fx_data["ratesToKrw"])
        fx_source = fx_adapter.source_name
        fx_is_mock = fx_adapter.is_mock
    except Exception as exc:
        print(f"[WARN] Live FX fetch failed ({exc}); keeping previous exchange rates.")
        new_rates = fx_data["ratesToKrw"]
        fx_source = f"{fx_data.get('source', 'fallback')} (preserved)"
        fx_is_mock = bool(fx_data.get("isMockData", True))

    price_adapter = (
        LiveCompositePriceAdapter() if args.mode == "live" else MockPriceAdapter()
    )
    new_items = price_adapter.fetch_prices(
        products_data["products"],
        prices_data["countries"],
        prices_data["items"],
        simulate_change=args.simulate_change,
    )

    updated_fx = {
        **fx_data,
        "updatedAt": iso_kst,
        "updatedAtUtc": iso_utc,
        "source": fx_source,
        "isMockData": fx_is_mock,
        "ratesToKrw": new_rates,
    }
    updated_prices = {
        **prices_data,
        "updatedAt": iso_kst,
        "updatedAtUtc": iso_utc,
        "source": price_adapter.source_name,
        "isMockData": price_adapter.is_mock,
        "items": new_items,
    }

    validate_datasets(products_data, updated_prices, updated_fx)

    if args.dry_run:
        print("[DRY-RUN] Validation passed. No files written.")
        print(f"  FX source: {fx_source} | rates: {new_rates}")
        print(f"  Price source: {price_adapter.source_name} | SKUs: {len(new_items)}")
        return 0

    write_json_atomic(FX_FILE, updated_fx)
    write_json_atomic(PRICES_FILE, updated_prices)
    print(
        f"[UPDATED] FX={fx_source}, Prices={price_adapter.source_name}, "
        f"updatedAt={iso_kst}, SKUs={len(new_items)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
