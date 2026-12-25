"""Base adapter interfaces and polite HTTP helpers."""

from __future__ import annotations

import abc
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from dataclasses import dataclass
from typing import Any

DEFAULT_USER_AGENT = (
    "FastFashionPriceCompareBot/1.0 "
    "(+https://github.com/jinseokseo/fastfashion-price-compare; educational MVP)"
)


@dataclass(frozen=True)
class PoliteHttpConfig:
    """Rate-limiting and timeout settings to minimize load on upstream servers."""

    request_delay_sec: float = 2.5
    timeout_sec: float = 15.0
    max_retries: int = 2
    user_agent: str = DEFAULT_USER_AGENT


class PoliteHttpClient:
    """Minimal standard-library HTTP client with rate limiting and robots.txt checks."""

    def __init__(self, config: PoliteHttpConfig | None = None) -> None:
        self.config = config or PoliteHttpConfig()
        self._last_request_at = 0.0
        self._robots_cache: dict[str, urllib.robotparser.RobotFileParser] = {}

    def _throttle(self) -> None:
        elapsed = time.monotonic() - self._last_request_at
        if elapsed < self.config.request_delay_sec:
            time.sleep(self.config.request_delay_sec - elapsed)
        self._last_request_at = time.monotonic()

    def is_allowed_by_robots(self, url: str) -> bool:
        """Check robots.txt before fetching any external brand URL."""
        parts = urllib.parse.urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        parser = self._robots_cache.get(origin)
        if parser is None:
            parser = urllib.robotparser.RobotFileParser()
            parser.set_url(f"{origin}/robots.txt")
            try:
                self._throttle()
                parser.read()
            except Exception:
                # Fail closed: if robots.txt cannot be verified, do not crawl.
                return False
            self._robots_cache[origin] = parser
        return parser.can_fetch(self.config.user_agent, url)

    def get_text(self, url: str, *, check_robots: bool = True) -> str:
        """Fetch UTF-8 text politely with retries and backoff."""
        if check_robots and not self.is_allowed_by_robots(url):
            raise PermissionError(f"Blocked by robots.txt policy: {url}")

        last_err: Exception | None = None
        for attempt in range(self.config.max_retries + 1):
            try:
                self._throttle()
                req = urllib.request.Request(
                    url,
                    headers={"User-Agent": self.config.user_agent, "Accept": "application/json,text/html"},
                )
                with urllib.request.urlopen(req, timeout=self.config.timeout_sec) as resp:
                    return resp.read().decode("utf-8")
            except (urllib.error.URLError, TimeoutError) as exc:
                last_err = exc
                if attempt < self.config.max_retries:
                    time.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"Failed to fetch {url}: {last_err}") from last_err


class ExchangeRateAdapter(abc.ABC):
    """Interface for fetching KRW-based currency exchange rates."""

    source_name: str = "unknown"
    is_mock: bool = False

    @abc.abstractmethod
    def fetch_rates_to_krw(
        self, currencies: list[str], fallback: dict[str, float]
    ) -> dict[str, float]:
        """Return mapping like {'KRW': 1.0, 'USD': 1385.5, ...}."""


class PriceCollectorAdapter(abc.ABC):
    """Interface for collecting regional retail prices for tracked SKUs."""

    source_name: str = "unknown"
    is_mock: bool = False

    @abc.abstractmethod
    def fetch_prices(
        self,
        products: list[dict[str, Any]],
        countries: list[dict[str, Any]],
        current_items: dict[str, dict[str, Any]],
        *,
        simulate_change: bool = False,
    ) -> dict[str, dict[str, Any]]:
        """Return updated SKU -> country_code -> price record mapping."""
