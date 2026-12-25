"""Exchange rate adapters: Mock (MVP default) and Frankfurter live API."""

from __future__ import annotations

import json
from typing import Any

from .base import ExchangeRateAdapter, PoliteHttpClient


class MockExchangeRateAdapter(ExchangeRateAdapter):
    """Keeps validated sample rates deterministically for zero-flake MVP builds."""

    source_name = "mock-adapter"
    is_mock = True

    def fetch_rates_to_krw(
        self, currencies: list[str], fallback: dict[str, float]
    ) -> dict[str, float]:
        result: dict[str, float] = {"KRW": 1.0}
        for code in currencies:
            if code == "KRW":
                continue
            if code not in fallback:
                raise ValueError(f"Missing fallback exchange rate for currency: {code}")
            result[code] = round(float(fallback[code]), 4)
        return result


class FrankfurterExchangeRateAdapter(ExchangeRateAdapter):
    """Live exchange rate adapter backed by the free Frankfurter (ECB) API.

    Endpoint example: https://api.frankfurter.app/latest?from=KRW&to=USD,JPY,GBP,EUR
    Note: API returns foreign units per 1 KRW, so we invert to obtain KRW per 1 foreign unit.
    """

    source_name = "frankfurter-ecb-api"
    is_mock = False
    ENDPOINT = "https://api.frankfurter.app/latest"

    def __init__(self, http_client: PoliteHttpClient | None = None) -> None:
        self.http_client = http_client or PoliteHttpClient()

    def fetch_rates_to_krw(
        self, currencies: list[str], fallback: dict[str, float]
    ) -> dict[str, float]:
        targets = [c for c in currencies if c != "KRW"]
        if not targets:
            return {"KRW": 1.0}

        url = f"{self.ENDPOINT}?from=KRW&to={','.join(targets)}"
        raw = self.http_client.get_text(url, check_robots=False)
        payload: dict[str, Any] = json.loads(raw)
        foreign_per_krw: dict[str, float] = payload.get("rates", {})

        rates_to_krw: dict[str, float] = {"KRW": 1.0}
        for code in targets:
            unit = foreign_per_krw.get(code)
            if not unit or unit <= 0:
                rates_to_krw[code] = round(float(fallback[code]), 4)
            else:
                rates_to_krw[code] = round(1.0 / float(unit), 2)
        return rates_to_krw
