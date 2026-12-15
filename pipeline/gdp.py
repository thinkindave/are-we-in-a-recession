"""GDP verdicts: quarter-on-quarter growth and consecutive falls.

Quarters are identified by their last month, so consecutive quarters differ by 3.
Only quarters exactly 3 months apart are compared.
"""
from typing import Dict

Series = Dict[int, float]


def growth(levels: Series) -> Series:
    """Percent change on the previous quarter (unrounded)."""
    return {
        q: (v / levels[q - 3] - 1) * 100
        for q, v in levels.items()
        if q - 3 in levels
    }


def _fell(levels: Series, q: int) -> bool:
    return q in levels and q - 3 in levels and levels[q] < levels[q - 3]


def falls_in_a_row(levels: Series) -> int:
    """Consecutive falls ending at the latest quarter, capped at 2."""
    if not levels:
        return 0
    q = max(levels)
    count = 0
    while count < 2 and _fell(levels, q):
        count += 1
        q -= 3
    return count


def fired(levels: Series) -> Dict[int, bool]:
    """Per quarter with two preceding quarters: it and the previous quarter both fell."""
    return {
        q: _fell(levels, q) and _fell(levels, q - 3)
        for q in sorted(levels)
        if q - 3 in levels and q - 6 in levels
    }
