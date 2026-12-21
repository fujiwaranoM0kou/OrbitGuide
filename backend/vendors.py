"""UTC boundaries for display and stale-response checks. No inventory data lives here."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

SHOP_NAMES = {"xur": "玖的使者 · 仄", "eververse": "永恒之诗", "weekly": "高塔周选"}
DAY = timedelta(days=1)
WEEK = timedelta(days=7)


def _iso(t: datetime) -> str:
    return t.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _timestamp(value: str) -> datetime:
    result = datetime.fromisoformat(value)
    if result.tzinfo is None:
        raise ValueError("Missing time zone")
    return result.astimezone(UTC)


def _window(shop_id: str, now: datetime) -> tuple[datetime, datetime]:
    """Upper bound on validity. Xûr's actual stock still requires an active vendor."""
    day = now.astimezone(UTC).replace(hour=17, minute=0, second=0, microsecond=0)
    if day > now:
        day -= DAY
    if shop_id == "eververse":
        return day, day + DAY
    tuesday = day - ((day.weekday() - 1) % 7) * DAY
    start = tuesday + 3 * DAY if shop_id == "xur" else tuesday
    return start, tuesday + WEEK
