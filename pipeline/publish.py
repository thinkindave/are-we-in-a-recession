"""Join the calculation modules into the JSON files the site reads. Reads no files."""
import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional

from pipeline import changelog, charts, forecast, gdp, jobs, releases, track_record
from pipeline.periods import month_end, month_key
from pipeline.sahm import reaches, sahm, to_tenths

Series = Dict[int, float]


@dataclass
class Inputs:
    gdp: Series
    gdp_per_person: Series
    unemployment: Series
    vacancies: Series
    labour_force: Series
    job_ads: Dict[date, float]


def _utc(moment: datetime) -> str:
    if moment.tzinfo is None or moment.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _dump(data) -> str:
    return json.dumps(data, indent=1, allow_nan=False) + "\n"


def _clamp(x: float) -> float:
    return round(min(1.0, max(0.0, x)), 4)


def _gdp_verdict(measure: str, levels: Series, source: str) -> dict:
    latest = max(levels)
    falls = gdp.falls_in_a_row(levels)
    return {"id": measure, "verdict": "YES" if falls == 2 else "NO", "period": month_key(latest),
            "reading": round(gdp.growth(levels)[latest], 4), "falls": falls,
            "progress": _clamp(falls / 2), "source": source}


def _sahm_verdict(tenths: Dict[int, int], readings: Dict[int, int], threshold: float) -> dict:
    latest = max(readings)
    points = readings[latest] / 30
    lowest = min(range(latest - 12, latest), key=lambda k: (tenths[k], -k))
    return {"id": "sahm", "verdict": "YES" if reaches(readings[latest], threshold) else "NO",
            "period": month_key(latest), "reading": round(points, 4), "threshold": threshold,
            "progress": _clamp(points / threshold), "rate": tenths[latest] / 10,
            "lowRate": tenths[lowest] / 10, "lowMonth": month_key(lowest),
            "rateNeeded": forecast.rate_needed(tenths, threshold), "source": "labour"}


def _labour_releases(readings: Dict[int, int], calendar: releases.Calendar):
    listed = {r.period: r for r in calendar.get("labour", [])}
    out = []
    for m in sorted(readings):
        if m in listed:
            day = listed[m].at.astimezone(releases.LOCAL_TZ).date()
        else:
            day = month_end(m) + timedelta(days=20)
        out.append((day, readings[m] / 30))
    return out


def _jobs_points(inputs: Inputs, readings: Dict[int, int], calendar: releases.Calendar) -> list:
    rate = jobs.vacancy_rate(inputs.vacancies, inputs.labour_force)
    leg = jobs.ads_leg(inputs.job_ads, jobs.fit(rate, inputs.job_ads))
    return jobs.combined(leg, _labour_releases(readings, calendar))


def _jobs_warning(inputs: Inputs, points: list, threshold: float) -> dict:
    point = points[-1]
    ads_day = max(inputs.job_ads)
    last = inputs.job_ads[ads_day]
    try:
        year_ago = inputs.job_ads.get(ads_day.replace(year=ads_day.year - 1))
    except ValueError:
        year_ago = None
    return {"id": "jobs-hiring", "state": "Warning" if point.combined >= threshold else "Quiet",
            "asOf": ads_day.isoformat(), "reading": round(point.combined, 4), "threshold": threshold,
            "unemploymentLeg": round(point.unemployment, 4), "adsLeg": round(point.ads, 4),
            "adsYearChange": None if not year_ago else round((last / year_ago - 1) * 100, 1),
            "source": "job_ads"}


def _source(source: str, latest: int, calendar: releases.Calendar) -> dict:
    nxt = releases.next_release(source, latest, calendar)
    return {"latest": month_key(latest),
            "nextRelease": _utc(nxt.at) if nxt else None,
            "nextPeriod": month_key(nxt.period) if nxt else None,
            "staleAfter": _utc(releases.stale_after(source, latest, calendar))}


def _published_form(inputs: Inputs):
    """The three series as they are published: levels to the four places the CSVs show, rates in tenths."""
    return ({q: round(v, 4) for q, v in inputs.gdp.items()},
            {q: round(v, 4) for q, v in inputs.gdp_per_person.items()},
            to_tenths(inputs.unemployment))


def _data_updated_at(inputs: Inputs, stamp: str, previous: Optional[dict],
                     previous_inputs: Optional[Inputs]) -> str:
    """When the data behind a verdict last changed: GDP, GDP per person or unemployment, including any revision.
    Job ads and vacancies do not count. Without the last run's verdicts and series to compare, it is now.
    The comparison is in published terms (unemployment in tenths, the only precision a verdict uses), so a
    source that gives 4.9 where another gave 4.86483265 is not a change."""
    last = (previous or {}).get("verdicts", {}).get("dataUpdatedAt")
    if not isinstance(last, str) or previous_inputs is None:
        return stamp
    return last if _published_form(inputs) == _published_form(previous_inputs) else stamp


def build(inputs: Inputs, now: datetime, config: dict, previous: Optional[dict] = None,
          previous_inputs: Optional[Inputs] = None) -> Dict[str, str]:
    """previous_inputs: the series the last run published (read back from its files, not from a raw source file),
    for dataUpdatedAt."""
    stamp = _utc(now)
    calendar = releases.load_calendar(config["releases"])
    sahm_cfg = config["measures"]["sahm"]
    jobs_cfg = config["measures"]["jobs-hiring"]

    tenths = to_tenths(inputs.unemployment)
    readings = sahm(tenths)
    verdicts = [_gdp_verdict("technical", inputs.gdp, "gdp"),
                _gdp_verdict("per-capita", inputs.gdp_per_person, "gdp_per_person"),
                _sahm_verdict(tenths, readings, sahm_cfg["threshold"])]
    points = _jobs_points(inputs, readings, calendar)
    latest_ads = max(inputs.job_ads)
    verdict_file = {
        "generatedAt": stamp,
        "dataUpdatedAt": _data_updated_at(inputs, stamp, previous, previous_inputs),
        "yesCount": sum(1 for v in verdicts if v["verdict"] == "YES"),
        "totalCount": len(verdicts),
        "verdicts": verdicts,
        "warnings": [_jobs_warning(inputs, points, jobs_cfg["threshold"])],
        "sources": {
            "gdp": _source("gdp", max(inputs.gdp), calendar),
            "gdp_per_person": _source("gdp_per_person", max(inputs.gdp_per_person), calendar),
            "labour": _source("labour", max(inputs.unemployment), calendar),
            "job_ads": {"latest": latest_ads.isoformat(), "nextRelease": None, "nextPeriod": None,
                        "staleAfter": _utc(releases.stale_after("job_ads", latest_ads, calendar))},
        },
    }

    history = {
        "technical": {month_key(q): v for q, v in sorted(gdp.fired(inputs.gdp).items())},
        "per-capita": {month_key(q): v for q, v in sorted(gdp.fired(inputs.gdp_per_person).items())},
        "sahm": {month_key(m): reaches(r, sahm_cfg["threshold"]) for m, r in sorted(readings.items())},
    }

    fc = forecast.next_month(tenths)
    due = releases.next_release("labour", max(tenths), calendar)
    bundle = {
        "verdicts": verdict_file,
        "history": history,
        "forecast": {"month": month_key(fc.month), "mean": fc.mean, "low": fc.low, "high": fc.high,
                     "releaseAt": _utc(due.at) if due and due.period == fc.month else None},
        "rates": {month_key(m): t / 10 for m, t in tenths.items()},
    }
    # previous may hold only the changelog, when the other published files could not be read
    compare = previous if previous and "verdicts" in previous and "history" in previous else None
    log = changelog.update(previous["changelog"] if previous else [], compare, bundle, now)

    logged = next((e for e in log if e.get("kind") == "forecast" and e.get("month") == month_key(fc.month)), None)
    chart_file = charts.chart_data(inputs.gdp, inputs.gdp_per_person, tenths, readings, points,
                                   config["rbaForecast"], sahm_cfg, jobs_cfg, logged)
    record = track_record.build(
        inputs.gdp, inputs.gdp_per_person, readings,
        jobs.vacancy_rate(inputs.vacancies, inputs.labour_force), config["labels"],
        (sahm_cfg["threshold"], sahm_cfg["usReference"]), inputs.vacancies, jobs_cfg["threshold"], now)
    files = {
        "verdicts.json": _dump(verdict_file),
        "history.json": _dump(history),
        "changelog.json": _dump(log),
        "charts.json": _dump(chart_file),
        "track_record.json": _dump(record),
    }
    files.update(charts.csv_files(inputs.gdp, inputs.gdp_per_person, tenths, readings, points,
                                  sahm_cfg["threshold"], jobs_cfg["threshold"]))
    return files
