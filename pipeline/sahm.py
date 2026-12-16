"""Sahm-rule verdict from unemployment rates, in whole numbers.

Rates are rounded half-up to tenths of a point. A three-month sum of tenths
is thirty times the three-month average in points, so the Sahm gap is held in
thirtieths of a point and compared with a threshold without float error.
"""
from decimal import ROUND_HALF_UP, Decimal
from typing import Dict, List

Series = Dict[int, float]


def to_tenths(rates: Series) -> Dict[int, int]:
    one = Decimal("0.1")
    return {m: int((Decimal(str(v)) / one).quantize(Decimal(1), rounding=ROUND_HALF_UP))
            for m, v in rates.items()}


def three_month_sums(tenths: Dict[int, int]) -> Dict[int, int]:
    """Thirty times the three-month average, for each month that has two months before it."""
    return {m: tenths[m] + tenths[m - 1] + tenths[m - 2] for m in tenths if m - 1 in tenths and m - 2 in tenths}


def sahm(tenths: Dict[int, int]) -> Dict[int, int]:
    """Three-month sum minus the lowest three-month sum of the previous 12 months.

    A month has an entry only when its own sum and all 12 earlier sums exist.
    """
    sums = three_month_sums(tenths)
    out = {}  # type: Dict[int, int]
    for m, current in sums.items():
        earlier = [sums.get(m - k) for k in range(1, 13)]
        if all(e is not None for e in earlier):
            out[m] = current - min(earlier)
    return out


def reaches(thirtieths: int, threshold: float) -> bool:
    return Decimal(thirtieths) >= Decimal(str(threshold)) * 30


def crossings(readings: Dict[int, int], threshold: float) -> List[int]:
    """Months that reach the threshold when the previous month has a reading that does not."""
    return [m for m in sorted(readings)
            if reaches(readings[m], threshold)
            and m - 1 in readings and not reaches(readings[m - 1], threshold)]
