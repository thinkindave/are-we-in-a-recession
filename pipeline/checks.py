"""Decide whether a freshly downloaded series is safe to publish."""
import math
from datetime import date
from typing import Dict, List, Optional

from pipeline.periods import month_key, parse_month

MAX_PER_KIND = 5

# name -> (low, high, spacing, allowed gap as (last month before, first month after))
# Spacing is in months, except job_ads which is keyed by date and spaced in days.
LIMITS = {
    "gdp": (100000, 2000000, 3, None),
    "gdp_per_person": (5000, 60000, 3, None),
    "unemployment": (2, 15, 1, None),
    "vacancies": (20, 1000, 3, (parse_month("2008-05"), parse_month("2009-11"))),
    "labour_force": (5000, 30000, 1, None),
    "job_ads": (20, 400, 1, None),
}


def _label(key) -> str:
    return key.isoformat() if isinstance(key, date) else month_key(key)


def check(name: str, new: dict, old: Optional[dict]) -> List[str]:
    low, high, step, gap = LIMITS[name]  # KeyError for an unknown name
    if not new:
        return ["%s: empty series, no data" % name]

    found = {}  # type: Dict[str, List[str]]

    def add(kind: str, text: str) -> None:
        bucket = found.setdefault(kind, [])
        if len(bucket) < MAX_PER_KIND:
            bucket.append("%s: %s" % (name, text))

    keys = sorted(new)
    is_date = isinstance(keys[0], date)

    def diff(a, b) -> int:
        return (b - a).days if is_date else b - a

    def advance(a, n):
        return date.fromordinal(a.toordinal() + n) if is_date else a + n

    for a, b in zip(keys, keys[1:]):
        d = diff(a, b)
        if d == step or (gap is not None and (a, b) == gap):
            continue
        if d > step and d % step == 0:
            k = advance(a, step)
            while k != b and len(found.get("missing", [])) < MAX_PER_KIND:
                add("missing", "missing %s" % _label(k))
                k = advance(k, step)
        else:
            add("spacing", "irregular spacing between %s and %s" % (_label(a), _label(b)))

    for k in keys:
        v = new[k]
        if not (isinstance(v, (int, float)) and math.isfinite(v) and low <= v <= high):
            add("limits", "value %s outside limits %s to %s at %s" % (v, low, high, _label(k)))

    if old:
        old_keys = sorted(old)
        if keys[-1] < old_keys[-1]:
            add("latest", "latest period %s is earlier than previous latest %s"
                % (_label(keys[-1]), _label(old_keys[-1])))
        if keys[0] > old_keys[0]:
            add("first", "first period %s is later than previous first %s"
                % (_label(keys[0]), _label(old_keys[0])))

    return [p for bucket in found.values() for p in bucket]
