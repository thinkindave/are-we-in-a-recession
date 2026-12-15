"""Jobs and hiring early warning: job ads against the vacancy rate, and the Sahm reading.

Works in percentage points. Readings only; the warning threshold lives elsewhere.
"""
from datetime import date, timedelta
from typing import Dict, List, NamedTuple, Optional, Tuple

from pipeline.periods import parse_month

Series = Dict[int, float]
FIT_START = parse_month("2020-08")


class Fit(NamedTuple):
    a: float
    b: float
    n: int
    resid_sd: float


class JobsPoint(NamedTuple):
    day: date
    ads: float
    unemployment: float
    combined: float


def vacancy_rate(vacancies: Series, labour_force: Series) -> Series:
    return {m: v / labour_force[m] * 100 for m, v in vacancies.items() if m in labour_force}


def fit(vacancy_rate: Series, ads: Dict[date, float]) -> Fit:
    sums = {}  # type: Dict[int, List[float]]
    for d, v in ads.items():
        s = sums.setdefault(d.year * 12 + d.month - 1, [0.0, 0])
        s[0] += v
        s[1] += 1
    pairs = [(sums[m][0] / sums[m][1], r) for m, r in sorted(vacancy_rate.items())
             if m >= FIT_START and m in sums]
    n = len(pairs)
    mx = sum(x for x, _ in pairs) / n
    my = sum(y for _, y in pairs) / n
    b = sum((x - mx) * (y - my) for x, y in pairs) / sum((x - mx) ** 2 for x, _ in pairs)
    a = my - b * mx
    ss = sum((y - (a + b * x)) ** 2 for x, y in pairs)
    return Fit(a, b, n, (ss / (n - 1)) ** 0.5)


def _trailing(values: Dict[date, float], days: int, minimum: int, agg) -> Dict[date, float]:
    out = {}  # type: Dict[date, float]
    for d in sorted(values):
        window = [values[d - timedelta(days=k)] for k in range(days)
                  if (d - timedelta(days=k)) in values]
        if len(window) >= minimum:
            out[d] = agg(window)
    return out


def ads_leg(ads: Dict[date, float], f: Fit) -> Dict[date, float]:
    # A day without enough history has no entry, so the trailing windows run over
    # every calendar day in the data; missing days are simply absent.
    modelled = {d: f.a + f.b * v for d, v in ads.items()}
    means = _trailing(modelled, 91, 60, lambda w: sum(w) / len(w))
    highs = _trailing(means, 365, 200, max)
    return {d: highs[d] - means[d] for d in highs}


def combined(leg: Dict[date, float], sahm_by_release: List[Tuple[date, float]]) -> List[JobsPoint]:
    releases = sorted(sahm_by_release)
    if not leg or not releases:
        return []
    start = max(min(leg), releases[0][0])
    end = max(max(leg), releases[-1][0])
    last_ads = None  # type: Optional[float]
    out = []  # type: List[JobsPoint]
    ri = -1
    day = min(leg)
    while day <= end:
        if day in leg:
            last_ads = leg[day]
        while ri + 1 < len(releases) and releases[ri + 1][0] <= day:
            ri += 1
        if day >= start and ri >= 0 and last_ads is not None:
            u = releases[ri][1]
            out.append(JobsPoint(day, last_ads, u, min(last_ads, u)))
        day += timedelta(days=1)
    return out


def quarterly_record(vacancy_rate: Series, sahm: Dict[int, int]) -> Series:
    out = {}  # type: Series
    for m, rate in vacancy_rate.items():
        window = [vacancy_rate[k] for k in range(m - 12, m + 1) if k in vacancy_rate]
        if len(window) >= 3 and m in sahm:
            out[m] = min(sahm[m] / 30, max(window) - rate)
    return out
