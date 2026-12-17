"""Release calendar and staleness. Modules do not read files: pass in the parsed JSON."""
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Dict, List, Optional
from zoneinfo import ZoneInfo

from pipeline.periods import month_end, parse_month

LOCAL_TZ = ZoneInfo("Australia/Sydney")  # Canberra shares Sydney's rules
RELEASE_TIME = time(11, 30)
UTC = timezone.utc
STALE_GRACE_DAYS = 7
JOB_ADS_STALE_DAYS = 56  # updates run on labour release days, up to 5 weeks apart; ads are ~2 weeks old by then; plus a week
OVERDUE_AFTER = timedelta(hours=3)
WARN_HORIZON = timedelta(days=45)
# source -> (months to the next period, days after that month end the release is expected)
_ESTIMATE = {"labour": (1, 25), "gdp": (3, 65), "gdp_per_person": (3, 65), "vacancies": (3, 65)}


@dataclass(frozen=True)
class Release:
    source: str
    at: datetime  # aware, UTC
    period: int  # month int


Calendar = Dict[str, List[Release]]


def _local_to_utc(day: date) -> datetime:
    return datetime.combine(day, RELEASE_TIME, tzinfo=LOCAL_TZ).astimezone(UTC)


def _check_aware(now: datetime) -> None:
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")


def load_calendar(data: dict) -> Calendar:
    tz = ZoneInfo(data["timezone"])
    hour, minute = (int(p) for p in data["time"].split(":"))
    out = {}  # type: Calendar
    for source, items in data["releases"].items():
        releases = []
        for item in items:
            local = datetime.combine(date.fromisoformat(item["date"]), time(hour, minute), tzinfo=tz)
            releases.append(Release(source, local.astimezone(UTC), parse_month(item["period"])))
        out[source] = sorted(releases, key=lambda r: r.at)
    # GDP per person comes out with GDP, on the same dates
    out["gdp_per_person"] = [Release("gdp_per_person", r.at, r.period) for r in out.get("gdp", [])]
    return out


def next_release(source: str, latest_period: int, calendar: Calendar) -> Optional[Release]:
    candidates = [r for r in calendar.get(source, []) if r.period > latest_period]
    return min(candidates, key=lambda r: r.period) if candidates else None


def stale_after(source: str, latest, calendar: Calendar) -> datetime:
    if source == "job_ads":
        return datetime.combine(latest + timedelta(days=JOB_ADS_STALE_DAYS), time(0, 0), tzinfo=UTC)
    release = next_release(source, latest, calendar)
    if release is not None:
        release_day = release.at.astimezone(LOCAL_TZ).date()
    else:
        months, days = _ESTIMATE[source]
        release_day = month_end(latest + months) + timedelta(days=days)
    return _local_to_utc(release_day + timedelta(days=STALE_GRACE_DAYS))


def is_release_day(now: datetime, calendar: Calendar) -> bool:
    _check_aware(now)
    today = now.astimezone(LOCAL_TZ).date()
    return any(
        r.at.astimezone(LOCAL_TZ).date() == today
        for source in ("labour", "gdp")
        for r in calendar.get(source, [])
    )


def overdue(now: datetime, latest_periods: Dict[str, int], calendar: Calendar) -> List[str]:
    _check_aware(now)
    return [
        source
        for source, held in latest_periods.items()
        if any(r.period > held and now - r.at >= OVERDUE_AFTER for r in calendar.get(source, []))
    ]


def calendar_warnings(now: datetime, calendar: Calendar) -> List[str]:
    _check_aware(now)
    warnings = []
    for source in ("labour", "gdp", "vacancies"):
        if not any(r.at > now + WARN_HORIZON for r in calendar.get(source, [])):
            warnings.append(
                "Release calendar has no %s release more than 45 days ahead; add the next dates to config/releases.json."
                % source
            )
    return warnings
