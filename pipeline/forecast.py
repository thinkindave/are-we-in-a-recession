"""Next-month unemployment forecast and what-if rate paths.

These figures feed the unemployment chart only; they are never a verdict.
"""
from typing import Dict, List, NamedTuple, Tuple

from pipeline.periods import parse_month
from pipeline.sahm import reaches, sahm

START = parse_month("1990-01")
SKIP_FROM = parse_month("2020-03")
SKIP_TO = parse_month("2021-12")


class Forecast(NamedTuple):
    month: int
    mean: float
    low: float
    high: float


def _skipped(m: int) -> bool:
    return SKIP_FROM <= m <= SKIP_TO


def _percentile(sorted_vals: List[float], p: float) -> float:
    pos = p * (len(sorted_vals) - 1)
    lo = int(pos)
    hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (pos - lo)


def next_month(tenths: Dict[int, int]) -> Forecast:
    latest = max(tenths)
    change = {m: (tenths[m] - tenths[m - 1]) / 10 for m in tenths if m - 1 in tenths}
    xs, ys = [], []
    for t in change:
        window = [t, t - 1, t - 2, t - 3]
        if all(m >= START and not _skipped(m) and m in change for m in window):
            xs.append((change[t - 1] + change[t - 2] + change[t - 3]) / 3)
            ys.append(change[t])
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sum((x - mx) ** 2 for x in xs)
    intercept = my - slope * mx
    resid = sorted(y - (intercept + slope * x) for x, y in zip(xs, ys))
    x_now = (change[latest] + change[latest - 1] + change[latest - 2]) / 3
    mean = tenths[latest] / 10 + intercept + slope * x_now  # rate level: latest + predicted change
    return Forecast(latest + 1, mean, mean + _percentile(resid, 0.1), mean + _percentile(resid, 0.9))


def rate_needed(tenths: Dict[int, int], threshold: float) -> float:
    m = max(tenths) + 1
    for x in range(0, 1001):
        trial = dict(tenths)
        trial[m] = x
        reading = sahm(trial).get(m)
        if reading is not None and reaches(reading, threshold):
            return x / 10
    raise ValueError("No rate up to 100 reaches the threshold")


def _reading(rates: Dict[int, float], m: int) -> float:
    means = {k: (rates[k] + rates[k - 1] + rates[k - 2]) / 3 for k in range(m - 12, m + 1)}
    return means[m] - min(means[k] for k in range(m - 12, m))


def _quarter_value(qe: int, quarters: Dict[int, float]) -> float:
    """The RBA's average rate for the quarter ending in month qe; the caller keeps qe within the file's last quarter."""
    if qe in quarters:
        return quarters[qe]
    below = [q for q in quarters if q < qe]
    above = [q for q in quarters if q > qe]
    if not below:
        return quarters[min(above)]
    return (quarters[max(below)] + quarters[min(above)]) / 2


def _rba_rates(actual: Dict[int, float], latest: int, quarters: Dict[int, float], months: int) -> List[float]:
    """The RBA's path for the months after latest. It stops at the last quarter in the RBA's file.

    If fewer than two months of the quarter in progress are left, they hold the latest rate and the RBA's path
    starts the following quarter."""
    assumed = {}  # type: Dict[int, float]
    end = latest + (2 - latest % 3)  # last month of the quarter the latest month is in
    if end - latest == 1:
        assumed[end] = actual[latest]
    out = []  # type: List[float]
    for m in range(latest + 1, latest + months + 1):
        qe = m + (2 - m % 3)
        if qe > max(quarters):
            break
        if m not in assumed:
            avg = _quarter_value(qe, quarters)
            span = list(range(qe - 2, qe + 1))
            known = sum(actual[k] for k in span if k in actual)
            free = [k for k in span if k not in actual]
            for k in free:
                assumed[k] = (3 * avg - known) / len(free)
        out.append(assumed[m])
    return out


def paths(tenths: Dict[int, int], rba_quarters: Dict[str, float],
          months: int = 6) -> Dict[str, List[Tuple[int, float, float]]]:
    latest = max(tenths)
    actual = {m: v / 10 for m, v in tenths.items()}
    quarters = {parse_month(k): v for k, v in rba_quarters.items()}
    last = actual[latest]
    assumed = {
        "rba": _rba_rates(actual, latest, quarters, months),
        "flat": [last] * months,
        "rising": [last + 0.1 * (i + 1) for i in range(months)],
    }
    out = {}
    for name, rs in assumed.items():
        series = dict(actual)
        rows = []
        for i, r in enumerate(rs):  # the RBA's list may be shorter than the others
            m = latest + 1 + i
            series[m] = r
            rows.append((m, r, _reading(series, m)))
        out[name] = rows
    return out


def reading_if(tenths: Dict[int, int], rate: float) -> float:
    """The Sahm reading, in points, if the month after the latest had this unemployment rate."""
    rates = {m: v / 10 for m, v in tenths.items()}
    month = max(tenths) + 1
    rates[month] = rate
    return _reading(rates, month)
