"""Month arithmetic. A month is the integer year * 12 + month - 1.

Quarters are identified by their last month.
"""
import calendar
import re
from datetime import date

_MONTH_NAMES = {name.lower(): i for i, name in enumerate(calendar.month_abbr) if name}


def _make(year: int, month: int, original: str) -> int:
    if not 1 <= month <= 12 or not 1 <= year <= 9999:
        raise ValueError("Unrecognised period: %r" % original)
    return year * 12 + month - 1


def parse_month(text: str) -> int:
    s = text.strip()
    m = re.fullmatch(r"(\d{4})-(\d{2})", s)
    if m:
        return _make(int(m.group(1)), int(m.group(2)), text)
    m = re.fullmatch(r"(\d{4})-Q([1-4])", s, re.IGNORECASE)
    if m:
        return _make(int(m.group(1)), int(m.group(2)) * 3, text)
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", s)
    if m:
        return _make(int(m.group(3)), int(m.group(2)), text)
    m = re.fullmatch(r"(\d{1,2})-([A-Za-z]{3})-(\d{4})", s)
    if m and m.group(2).lower() in _MONTH_NAMES:
        return _make(int(m.group(3)), _MONTH_NAMES[m.group(2).lower()], text)
    raise ValueError("Unrecognised period: %r" % text)


def month_key(m: int) -> str:
    return "%04d-%02d" % (m // 12, m % 12 + 1)


def month_end(m: int) -> date:
    year, month = m // 12, m % 12 + 1
    return date(year, month, calendar.monthrange(year, month)[1])
