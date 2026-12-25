"""Price collector adapters: Mock MVP adapter plus brand-specific live stubs."""

from __future__ import annotations

import copy
import datetime as dt
import hashlib
from typing import Any

from .base import PoliteHttpClient, PriceCollectorAdapter


class MockPriceAdapter(PriceCollectorAdapter):
    """MVP price adapter preserving realistic sample prices without external scraping.

    Pass simulate_change=True to apply deterministic minor daily fluctuations (+/- 1%)
    for testing automated GitHub Actions commit-and-redeploy pipelines.
    """

    source_name = "mock-adapter"
    is_mock = True

    def fetch_prices(
        self,
        products: list[dict[str, Any]],
        countries: list[dict[str, Any]],
        current_items: dict[str, dict[str, Any]],
        *,
        simulate_change: bool = False,
    ) -> dict[str, dict[str, Any]]:
        now_utc = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        day_seed = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        updated = copy.deepcopy(current_items)

        for product in products:
            sku = product["sku"]
            sku_prices = updated.setdefault(sku, {})
            for country in countries:
                code = country["code"]
                if code not in sku_prices:
                    raise ValueError(f"Missing baseline price entry for {sku} ({code})")
                entry = sku_prices[code]
                if simulate_change and code != "KR":
                    digest = hashlib.sha256(f"{day_seed}:{sku}:{code}".encode()).digest()
                    # Deterministic delta in {-0.01, 0.0, +0.01}
                    step = (digest[0] % 3) - 1
                    factor = 1.0 + (step * 0.01)
                    base_price = float(entry["price"])
                    if entry["currency"] in {"KRW", "JPY"}:
                        new_val = round(base_price * factor, -1)
                    else:
                        new_val = round(base_price * factor, 2)
                    entry["price"] = new_val
                    orig = float(entry.get("originalPrice", new_val))
                    if orig < new_val:
                        entry["originalPrice"] = new_val
                        entry["isOnSale"] = False
                        entry["saleLabel"] = None
                    else:
                        entry["isOnSale"] = new_val < orig
                entry["checkedAt"] = now_utc

        return updated


class BaseBrandLiveAdapter:
    """Base skeleton for official API / permitted feed brand adapters."""

    brand_id: str = ""

    def __init__(self, http_client: PoliteHttpClient | None = None) -> None:
        self.http_client = http_client or PoliteHttpClient()

    def fetch_sku_price(self, sku: str, country_code: str, product_url: str) -> float | None:
        """Override per brand after confirming Terms of Service and robots.txt rules.

        Implementation checklist before enabling live mode:
        1. Verify regional site robots.txt allows automated access.
        2. Prefer official affiliate/product feeds or public JSON-LD endpoints.
        3. Respect >= 2.5s delay between requests and cache responses daily.
        4. Never download, re-host, or mirror copyrighted brand product images.
        """
        raise NotImplementedError(
            f"Live collector for brand '{self.brand_id}' is not enabled in MVP mode. "
            f"({sku} / {country_code} / {product_url})"
        )


class MassimoDuttiAdapter(BaseBrandLiveAdapter):
    brand_id = "massimo-dutti"


class CosAdapter(BaseBrandLiveAdapter):
    brand_id = "cos"


class ArketAdapter(BaseBrandLiveAdapter):
    brand_id = "arket"


class UniqloAdapter(BaseBrandLiveAdapter):
    brand_id = "uniqlo"


class HmAdapter(BaseBrandLiveAdapter):
    brand_id = "hm"


BRAND_ADAPTER_REGISTRY: dict[str, type[BaseBrandLiveAdapter]] = {
    "massimo-dutti": MassimoDuttiAdapter,
    "cos": CosAdapter,
    "arket": ArketAdapter,
    "uniqlo": UniqloAdapter,
    "hm": HmAdapter,
}


class LiveCompositePriceAdapter(PriceCollectorAdapter):
    """Composite live adapter dispatching to registered per-brand collectors.

    Falls back gracefully to existing values on NotImplementedError or upstream errors
    so partial brand blocks never corrupt the static site dataset.
    """

    source_name = "live-composite-adapter"
    is_mock = False

    def __init__(self, http_client: PoliteHttpClient | None = None) -> None:
        self.http_client = http_client or PoliteHttpClient()
        self.adapters = {
            brand_id: cls(self.http_client)
            for brand_id, cls in BRAND_ADAPTER_REGISTRY.items()
        }

    def fetch_prices(
        self,
        products: list[dict[str, Any]],
        countries: list[dict[str, Any]],
        current_items: dict[str, dict[str, Any]],
        *,
        simulate_change: bool = False,
    ) -> dict[str, dict[str, Any]]:
        updated = copy.deepcopy(current_items)
        now_utc = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

        for product in products:
            sku = product["sku"]
            brand_id = product["brandId"]
            adapter = self.adapters.get(brand_id)
            if adapter is None:
                continue

            for country in countries:
                code = country["code"]
                entry = updated.get(sku, {}).get(code)
                if not entry:
                    continue
                try:
                    new_price = adapter.fetch_sku_price(sku, code, entry["url"])
                    if new_price is not None and new_price > 0:
                        entry["price"] = new_price
                        entry["checkedAt"] = now_utc
                except (NotImplementedError, PermissionError, RuntimeError) as exc:
                    print(f"[SKIP] {sku} ({code}): {exc}")

        return updated
