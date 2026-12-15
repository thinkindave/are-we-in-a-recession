from datetime import date

import pytest

from pipeline.periods import month_end, month_key, parse_month


def test_parse_formats():
    assert parse_month("2026-10") == parse_month("31/10/2026") == parse_month("31-Oct-2026")
    assert month_key(parse_month("2026-Q3")) == "2026-09"
    assert month_end(parse_month("2028-02")) == date(2028, 2, 29)


def test_rejects_nonsense():
    with pytest.raises(ValueError):
        parse_month("2026-13")
