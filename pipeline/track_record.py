"""Track records, worked out from the data so the site's admissions of false alarms are never typed."""
import calendar
from datetime import datetime
from typing import Dict, List, Optional, Tuple

from pipeline import gdp, jobs
from pipeline.periods import month_key
from pipeline.releases import LOCAL_TZ
from pipeline.sahm import crossings, reaches

Series = Dict[int, float]
SINCE = 1990
VACANCY_MONTHS = (2, 5, 8, 11)


def gdp_periods(levels: Series, since: int = SINCE) -> List[str]:
    return [month_key(q) for q, hit in sorted(gdp.fired(levels).items()) if hit and q // 12 >= since]


def _in(year: int, label: dict) -> bool:
    return label["from"] <= year <= label["to"]


def _month_name(m: int) -> str:
    return calendar.month_name[m % 12 + 1]


def _cell(label: dict, hits: List[int]) -> str:
    if not hits:
        return "Quiet"
    if label["downturn"]:
        return "Fired"
    return "False alarm" if len(hits) == 1 else "False alarm (×%d)" % len(hits)


def _now_cell(readings: Dict[int, int], threshold: float, spell: List[int], year: int) -> str:
    latest = max(readings)
    if reaches(readings[latest], threshold):
        last = spell[-1]
        if last // 12 == year:
            return "Crossed in %s" % _month_name(last)
        return "Above since %s %d" % (_month_name(last), last // 12)
    this_year = [m for m in spell if m // 12 == year]
    if this_year:
        return "Crossed in %s, now %.2f" % (_month_name(this_year[-1]), readings[latest] / 30)
    return "Not yet (%.2f)" % (readings[latest] / 30)


def sahm_rows(readings: Dict[int, int], labels: List[dict], thresholds: Tuple[float, float],
              now: datetime) -> List[dict]:
    year = now.astimezone(LOCAL_TZ).year
    latest = max(readings)
    spells = [crossings(readings, t) for t in thresholds]
    running = [s[-1] if s and reaches(readings[latest], t) else None
               for s, t in zip(spells, thresholds)]
    rows = []  # type: List[Tuple[int, dict]]
    for label in labels:
        hits = [[m for m in s if _in(m // 12, label)] for s in spells]
        rows.append((label["from"], {"years": label["years"], "event": label["event"],
                                     "ours": _cell(label, hits[0]), "us": _cell(label, hits[1])}))
    loose = {}  # type: Dict[int, List[bool]]
    for i, s in enumerate(spells):
        for m in s:
            y = m // 12
            if y == year or m == running[i] or any(_in(y, lb) for lb in labels):
                continue
            loose.setdefault(y, [False, False])[i] = True
    for y, (ours, us) in loose.items():
        rows.append((y, {"years": str(y), "event": "Not yet classified",
                         "ours": "Crossed" if ours else "Quiet", "us": "Crossed" if us else "Quiet"}))
    out = [row for _, row in sorted(rows, key=lambda r: r[0])]
    out.append({"years": str(year), "event": "Now",
                "ours": _now_cell(readings, thresholds[0], spells[0], year),
                "us": _now_cell(readings, thresholds[1], spells[1], year)})
    return out


def jobs_rows(record: Series, vacancies: Series, labels: List[dict], threshold: float) -> List[dict]:
    rows = []  # type: List[Tuple[int, dict]]
    for label in labels:
        span = range(label["from"] * 12, label["to"] * 12 + 12)
        quarters = [m for m in span if m % 12 + 1 in VACANCY_MONTHS]
        values = [record[m] for m in span if m in record]
        row = {"years": label["years"], "event": label["event"], "highest": None,
               "result": "Can't be tested"}  # type: dict
        if values and all(q in vacancies for q in quarters):
            top = max(values)
            hit = top >= threshold
            row["highest"] = round(top, 2)
            if label["downturn"]:
                row["result"] = "Caught" if hit else "Missed"
            else:
                row["result"] = "False alarm" if hit else "Quiet"
        rows.append((label["from"], row))
    loose = {}  # type: Dict[int, int]
    for m in sorted(record):
        if record[m] >= threshold and not (m - 3 in record and record[m - 3] >= threshold) \
                and not any(_in(m // 12, lb) for lb in labels):
            loose.setdefault(m // 12, m)
    for y in loose:
        top = max(record[m] for m in range(y * 12, y * 12 + 12) if m in record)
        rows.append((y, {"years": str(y), "event": "Not yet classified", "highest": round(top, 2),
                         "result": "Warning"}))
    return [row for _, row in sorted(rows, key=lambda r: r[0])]


def build(gdp_levels: Series, per_person: Series, readings: Dict[int, int], vacancy_rate: Series,
          labels: dict, thresholds: Tuple[float, float], vacancies: Series, jobs_threshold: float,
          now: datetime) -> dict:
    record = jobs.quarterly_record(vacancy_rate, readings)
    return {
        "technical": {"since": str(SINCE), "periods": gdp_periods(gdp_levels)},
        "perCapita": {"since": str(SINCE), "periods": gdp_periods(per_person)},
        "sahm": {"rows": sahm_rows(readings, labels["sahm"], thresholds, now)},
        "jobs": {"rows": jobs_rows(record, vacancies, labels["jobs"], jobs_threshold)},
    }
