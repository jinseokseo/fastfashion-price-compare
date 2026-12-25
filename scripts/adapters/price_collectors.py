"""Price collector adapters: Mock MVP adapter plus brand-specific live stubs."""

from __future__ import annotations

import copy
import datetime as dt
import hashlib
import json
import re
import urllib.parse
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
    """Base brand-level resolver for official APIs, feeds, and deterministic URL builders."""

    brand_id: str = ""
    supports_server_live: bool = False

    def __init__(self, http_client: PoliteHttpClient | None = None) -> None:
        self.http_client = http_client or PoliteHttpClient()

    def normalize_sku(self, raw_input: str) -> str | None:
        """Extract canonical SKU key from a raw code or pasted official URL."""
        return None

    def build_country_url(self, raw_input: str, country_code: str) -> str | None:
        """Return a deterministic deep product URL when supported by the brand."""
        return None

    def fetch_sku_snapshot(
        self, sku: str, country_code: str, product_url: str
    ) -> dict[str, Any]:
        """Fetch live price/promo/stock snapshot respecting robots.txt and access controls."""
        raise PermissionError(
            f"Live collector for brand '{self.brand_id}' is blocked upstream (HTTP 403 / requires official feed). "
            f"({sku} / {country_code} / {product_url})"
        )

    def fetch_sku_price(self, sku: str, country_code: str, product_url: str) -> float | None:
        snapshot = self.fetch_sku_snapshot(sku, country_code, product_url)
        price = snapshot.get("price")
        return float(price) if isinstance(price, (int, float)) and price > 0 else None


class MassimoDuttiAdapter(BaseBrandLiveAdapter):
    brand_id = "massimo-dutti"
    _REGIONS = {
        "KR": "kr",
        "US": "us",
        "JP": None,  # Verified 404 on JP storefront
        "GB": "gb",
        "DE": "de",
        "ES": "es/en",
    }

    def normalize_sku(self, raw_input: str) -> str | None:
        trimmed = raw_input.strip()
        if trimmed.startswith(("http://", "https://")):
            m = re.search(r"/(?:[a-z0-9-]+-)?l(\d{8})(?:/|$)", trimmed, re.IGNORECASE)
            return m.group(1) if m else None
        l_match = re.match(r"^l(\d{8})$", trimmed, re.IGNORECASE)
        if l_match:
            return l_match.group(1)
        digits = re.sub(r"[^0-9]", "", trimmed)
        if len(digits) == 7:
            return f"0{digits}"
        if len(digits) == 8:
            return digits
        return None

    def build_country_url(self, raw_input: str, country_code: str) -> str | None:
        id8 = self.normalize_sku(raw_input)
        prefix = self._REGIONS.get(country_code)
        if not id8 or not prefix:
            return None
        return f"https://www.massimodutti.com/{prefix}/p-l{id8}"


class _BaseHmGroupAdapter(BaseBrandLiveAdapter):
    def normalize_sku(self, raw_input: str) -> str | None:
        trimmed = raw_input.strip()
        if trimmed.startswith(("http://", "https://")):
            m = re.search(r"(?:productpage\.|[-.])(\d{10})(?:\.html)?(?:/|$)", trimmed, re.IGNORECASE)
            return m.group(1) if m else None
        digits = re.sub(r"[^0-9]", "", trimmed)
        return digits if len(digits) == 10 else None


class CosAdapter(_BaseHmGroupAdapter):
    brand_id = "cos"


class ArketAdapter(_BaseHmGroupAdapter):
    brand_id = "arket"


class HmAdapter(_BaseHmGroupAdapter):
    brand_id = "hm"
    _LOCALES = {
        "KR": "ko_kr",
        "US": "en_us",
        "JP": "ja_jp",
        "GB": "en_gb",
        "DE": "de_de",
        "ES": "es_es",
    }

    def build_country_url(self, raw_input: str, country_code: str) -> str | None:
        id10 = self.normalize_sku(raw_input)
        loc = self._LOCALES.get(country_code)
        if not id10 or not loc:
            return None
        return f"https://www2.hm.com/{loc}/productpage.{id10}.html"


class UniqloAdapter(BaseBrandLiveAdapter):
    brand_id = "uniqlo"
    supports_server_live = True
    _LOCALES: dict[str, tuple[str, str, bool, bool]] = {
        # country_code: (region, lang, api_enabled, default_vat_included)
        "KR": ("kr", "ko", True, True),
        "US": ("us", "en", True, False),
        "JP": ("jp", "ja", True, True),
        "GB": ("uk", "en", False, True),
        "DE": ("de", "de", False, True),
        "ES": ("es", "en", False, True),
    }

    def _parse_parts(self, raw_input: str) -> tuple[str, str, str] | None:
        trimmed = raw_input.strip()
        if trimmed.startswith(("http://", "https://")):
            parsed = urllib.parse.urlsplit(trimmed)
            if not re.search(r"(^|\.)uniqlo\.com$", parsed.hostname or "", re.IGNORECASE):
                return None
            m = re.search(r"/products/(E(\d{6})(?:-\d{3})?)(?:/(\d{2}))?", parsed.path, re.IGNORECASE)
            if not m:
                return None
            code6 = m.group(2)
            pid = m.group(1).upper() if "-" in m.group(1) else f"E{code6}-000"
            return code6, pid, m.group(3) or "00"
        upper = trimmed.upper()
        m_full = re.match(r"^E?(\d{6})(?:-(\d{3}))?(?:/(\d{2}))?$", upper)
        if m_full:
            code6 = m_full.group(1)
            ver = m_full.group(2) or "000"
            return code6, f"E{code6}-{ver}", m_full.group(3) or "00"
        m_comm = re.match(r"^(\d{6})-\d{2}-\d{3}-\d{3}$", upper)
        if m_comm:
            code6 = m_comm.group(1)
            return code6, f"E{code6}-000", "00"
        return None

    def normalize_sku(self, raw_input: str) -> str | None:
        parts = self._parse_parts(raw_input)
        return parts[0] if parts else None

    def build_country_url(self, raw_input: str, country_code: str) -> str | None:
        parts = self._parse_parts(raw_input)
        cfg = self._LOCALES.get(country_code)
        if not parts or not cfg:
            return None
        region, lang, _, _ = cfg
        _, pid, pg = parts
        return f"https://www.uniqlo.com/{region}/{lang}/products/{pid}/{pg}"

    def _get_json(self, url: str) -> dict[str, Any]:
        raw = self.http_client.get_text(url, check_robots=True)
        return json.loads(raw)

    def fetch_sku_snapshot(
        self, sku: str, country_code: str, product_url: str
    ) -> dict[str, Any]:
        cfg = self._LOCALES.get(country_code)
        if not cfg:
            raise ValueError(f"Unsupported UNIQLO country: {country_code}")
        region, lang, api_enabled, default_vat = cfg
        if not api_enabled:
            raise PermissionError(
                f"UNIQLO {country_code} commerce API requires a store client id (skipped without spoofing)."
            )

        parts = self._parse_parts(product_url) or self._parse_parts(sku)
        if not parts:
            raise RuntimeError(f"Invalid UNIQLO SKU format: {sku}")
        code6, pid, pg = parts
        base_api = f"https://www.uniqlo.com/{region}/api/commerce/v5/{lang}"

        det_data: dict[str, Any] | None = None
        try:
            det_data = self._get_json(
                f"{base_api}/products/{urllib.parse.quote(pid)}/price-groups/{urllib.parse.quote(pg)}/details"
            )
        except RuntimeError:
            det_data = None

        if not det_data or det_data.get("status") != "ok" or not det_data.get("result"):
            sr_data = self._get_json(
                f"{base_api}/products?q={urllib.parse.quote(code6)}&limit=3"
            )
            items = (sr_data.get("result") or {}).get("items") or []
            if items and items[0].get("productId"):
                pid = str(items[0]["productId"])
                pg = str(items[0].get("priceGroup") or "00")
                det_data = self._get_json(
                    f"{base_api}/products/{urllib.parse.quote(pid)}/price-groups/{urllib.parse.quote(pg)}/details"
                )

        if not det_data or det_data.get("status") != "ok" or not det_data.get("result"):
            raise RuntimeError(f"UNIQLO {country_code} product not found for SKU {code6}")

        det = det_data["result"]
        prices = det.get("prices") or {}
        base_val = (prices.get("base") or {}).get("value")
        promo_val = (prices.get("promo") or {}).get("value")
        base_num = float(base_val) if isinstance(base_val, (int, float)) and base_val > 0 else None
        promo_num = float(promo_val) if isinstance(promo_val, (int, float)) and promo_val > 0 else None

        current_price = promo_num if promo_num is not None and (base_num is None or promo_num <= base_num) else base_num
        orig_price = base_num if base_num is not None and current_price is not None and base_num >= current_price else current_price
        if current_price is None:
            raise RuntimeError(f"UNIQLO {country_code} missing price value for SKU {code6}")

        flag_names: list[str] = []
        for f in ((det.get("representative") or {}).get("flags") or {}).get("priceFlags") or []:
            name = f.get("name")
            if name and name not in flag_names:
                flag_names.append(str(name))

        in_stock: bool | None = None
        try:
            l2_data = self._get_json(
                f"{base_api}/products/{urllib.parse.quote(pid)}/price-groups/{urllib.parse.quote(pg)}"
            )
            for l2 in ((l2_data.get("result") or {}).get("l2s") or [])[:5]:
                for f in (l2.get("flags") or {}).get("priceFlags") or []:
                    name = f.get("name")
                    if name and name not in flag_names:
                        flag_names.append(str(name))
        except (PermissionError, RuntimeError, ValueError):
            pass

        try:
            stock_data = self._get_json(
                f"{base_api}/products/{urllib.parse.quote(pid)}/price-groups/{urllib.parse.quote(pg)}/stock"
            )
            if stock_data.get("status") == "ok" and isinstance(stock_data.get("result"), dict):
                statuses = [
                    v.get("statusCode")
                    for v in stock_data["result"].values()
                    if isinstance(v, dict)
                ]
                if statuses:
                    in_stock = any(s in {"IN_STOCK", "STOCK_AVAILABLE", "LOW_STOCK"} for s in statuses)
        except (PermissionError, RuntimeError, ValueError):
            pass

        sale_label = flag_names[0] if flag_names else (
            "SALE" if orig_price is not None and current_price < orig_price else None
        )
        is_on_sale = bool((orig_price is not None and current_price < orig_price) or flag_names)
        tax_policy = prices.get("taxPolicy")
        vat_included = tax_policy != "EXCLUSIVE" if isinstance(tax_policy, str) and tax_policy else default_vat

        return {
            "price": current_price,
            "originalPrice": orig_price,
            "isOnSale": is_on_sale,
            "saleLabel": sale_label,
            "inStock": in_stock,
            "vatIncluded": vat_included,
            "url": f"https://www.uniqlo.com/{region}/{lang}/products/{pid}/{pg}",
            "urlType": "product",
        }


BRAND_ADAPTER_REGISTRY: dict[str, type[BaseBrandLiveAdapter]] = {
    "massimo-dutti": MassimoDuttiAdapter,
    "cos": CosAdapter,
    "arket": ArketAdapter,
    "uniqlo": UniqloAdapter,
    "hm": HmAdapter,
}


class LiveCompositePriceAdapter(PriceCollectorAdapter):
    """Composite live adapter dispatching to registered per-brand collectors.

    Falls back gracefully to existing values on PermissionError / RuntimeError
    so partial brand blocks never corrupt the catalog dataset.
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
            lookup_code = str(product.get("lookupCode") or sku)
            brand_id = product["brandId"]
            adapter = self.adapters.get(brand_id)
            if adapter is None:
                continue

            for country in countries:
                code = country["code"]
                entry = updated.get(sku, {}).get(code)
                if not entry:
                    continue
                if not adapter.supports_server_live:
                    built_url = adapter.build_country_url(lookup_code, code)
                    if built_url and entry.get("urlType") != "product":
                        entry["url"] = built_url
                        entry["urlType"] = "product"
                    continue
                try:
                    snap = adapter.fetch_sku_snapshot(lookup_code, code, entry["url"])
                    new_price = snap.get("price")
                    if isinstance(new_price, (int, float)) and new_price > 0:
                        entry["price"] = new_price
                        entry["originalPrice"] = snap.get("originalPrice", new_price)
                        entry["isOnSale"] = bool(snap.get("isOnSale", False))
                        entry["saleLabel"] = snap.get("saleLabel")
                        if snap.get("inStock") is not None:
                            entry["inStock"] = bool(snap["inStock"])
                        if snap.get("vatIncluded") is not None:
                            entry["vatIncluded"] = bool(snap["vatIncluded"])
                        if snap.get("url"):
                            entry["url"] = str(snap["url"])
                            entry["urlType"] = str(snap.get("urlType") or "product")
                        entry["checkedAt"] = now_utc
                except (NotImplementedError, PermissionError, RuntimeError) as exc:
                    print(f"[SKIP] {sku} ({code}): {exc}")

        return updated
