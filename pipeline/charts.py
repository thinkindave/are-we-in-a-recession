"""Chart data and the CSV downloads, built from the same series as the verdicts."""
import csv
import io
from datetime import date
from typing import Dict, List, Optional

from pipeline import forecast, gdp
from pipeline.periods import month_key, parse_month
from pipeline.sahm import reaches

Series = Dict[int, float]
GDP_QUARTERS = 16
SAHM_FROM = parse_month("2023-01")
JOBS_MONTHS = 24  # the jobs chart shows this many calendar months, the latest one included


def _r(x: float) -> float:
    return round(x, 4)


def _gdp_points(levels: Series) -> List[dict]:
    growth = gdp.growth(levels)
    return [{"period": month_key(q), "value": _r(growth[q])} for q in sorted(growth)][-GDP_QUARTERS:]


def _jobs_from(points: list) -> date:
    """The first day of the month that opens the last JOBS_MONTHS months, counting the latest point's month."""
    if not points:
        return date.min
    last = points[-1].day
    index = last.year * 12 + last.month - 1 - (JOBS_MONTHS - 1)
    return date(index // 12, index % 12 + 1, 1)


def chart_data(levels: Series, per_person: Series, tenths: Dict[int, int], readings: Dict[int, int],
               points: list, rba: dict, sahm_cfg: dict, jobs_cfg: dict, logged: Optional[dict] = None) -> dict:
    """rba is config/rba_forecast.json. logged is the changelog's forecast entry for next month, if there is one;
    then its mean, low and high are what we publish."""
    fc = forecast.next_month(tenths)
    if logged:
        mean, low, high = logged["mean"], logged["low"], logged["high"]
    else:
        mean, low, high = fc.mean, fc.low, fc.high
    rates = {name: round(x, 1) for name, x in (("rate", mean), ("rateLow", low), ("rateHigh", high))}
    paths = forecast.paths(tenths, rba["quarters"])
    jobs_from = _jobs_from(points)
    return {
        "technical": {"points": _gdp_points(levels)},
        "perCapita": {"points": _gdp_points(per_person)},
        "sahm": {
            "points": [{"period": month_key(m), "value": _r(readings[m] / 30)}
                       for m in sorted(readings) if m >= SAHM_FROM],
            "threshold": sahm_cfg["threshold"], "usReference": sahm_cfg["usReference"],
            "rbaPublished": rba["published"],
            "forecast": dict(month=month_key(fc.month), **rates,
                             loggedAt=logged["at"] if logged else None,
                             value=_r(forecast.reading_if(tenths, rates["rate"])),
                             valueLow=_r(forecast.reading_if(tenths, rates["rateLow"])),
                             valueHigh=_r(forecast.reading_if(tenths, rates["rateHigh"]))),
            "paths": {name: [{"period": month_key(m), "rate": round(r, 1), "value": _r(v)}
                             for m, r, v in rows] for name, rows in paths.items()},
        },
        "jobs": {
            "points": [{"date": p.day.isoformat(), "combined": _r(p.combined),
                        "unemployment": _r(p.unemployment), "ads": _r(p.ads)}
                       for p in points if p.day >= jobs_from],
            "threshold": jobs_cfg["threshold"], "usReference": jobs_cfg["usReference"],
        },
    }


def _num(x) -> str:
    return ("%.4f" % x).rstrip("0").rstrip(".")


def _csv(header: List[str], rows: List[list]) -> str:
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(header)
    writer.writerows(rows)
    return out.getvalue()


def _gdp_csv(header: List[str], levels: Series) -> str:
    growth = gdp.growth(levels)
    fired = gdp.fired(levels)
    return _csv(header, [[month_key(q), _num(levels[q]),
                          _num(growth[q]) if q in growth else "",
                          ("YES" if fired[q] else "NO") if q in fired else ""] for q in sorted(levels)])


def csv_files(levels: Series, per_person: Series, tenths: Dict[int, int], readings: Dict[int, int],
              points: list, sahm_threshold: float, jobs_threshold: float) -> Dict[str, str]:
    return {
        "technical.csv": _gdp_csv(["quarter", "real_gdp_millions", "growth_percent", "recession"], levels),
        "per-capita.csv": _gdp_csv(["quarter", "gdp_per_person_dollars", "growth_percent", "recession"],
                                   per_person),
        "sahm.csv": _csv(["month", "unemployment_rate", "sahm_reading", "recession"],
                         [[month_key(m), _num(tenths[m] / 10),
                           _num(readings[m] / 30) if m in readings else "",
                           ("YES" if reaches(readings[m], sahm_threshold) else "NO")
                           if m in readings else ""] for m in sorted(tenths)]),
        "jobs-hiring.csv": _csv(["date", "unemployment_leg", "job_ads_leg", "combined", "state"],
                                [[p.day.isoformat(), _num(p.unemployment), _num(p.ads), _num(p.combined),
                                  "Warning" if p.combined >= jobs_threshold else "Quiet"] for p in points]),
    }
