from pathlib import Path

import pytest

from pipeline.periods import month_key, parse_month
from pipeline.sahm import crossings, reaches, sahm, to_tenths
from pipeline.sources import parse_abs, parse_rba

FIX = Path(__file__).parent / "fixtures" / "2026-12-15"
OCT_2026 = parse_month("2026-10")


def keys(months):
    return [month_key(m) for m in months]


@pytest.fixture(scope="module")
def abs_ur():
    return parse_abs((FIX / "abs_unemployment.csv").read_text(encoding="utf-8"), "M13")


@pytest.fixture(scope="module")
def rba_ur():
    return parse_rba((FIX / "rba_h5.csv").read_text(encoding="utf-8"), "GLFSURSA")


def test_sahm_latest_reading(abs_ur):
    s = sahm(to_tenths(abs_ur))
    assert s[OCT_2026] == 18  # 18/30 = 0.60
    assert not reaches(s[OCT_2026], 0.75)


def test_reaches_is_inclusive_at_threshold():
    assert reaches(15, 0.50) and not reaches(14, 0.50)
    assert reaches(23, 0.75) and not reaches(22, 0.75)


def test_crossings(abs_ur):
    s = sahm(to_tenths(abs_ur))
    assert keys(crossings(s, 0.75)) == ["1982-04", "1990-07", "2001-06", "2009-02", "2020-05"]
    assert keys(crossings(s, 0.50)) == [
        "1982-02", "1986-11", "1987-04", "1990-05", "2001-04", "2009-01",
        "2013-06", "2013-08", "2014-01", "2014-11", "2020-05", "2024-07", "2026-10"]


def test_sources_agree_in_tenths(abs_ur, rba_ur):
    assert to_tenths(abs_ur) == to_tenths(rba_ur)


def test_to_tenths_rounds_half_up():
    assert to_tenths({0: 4.25, 1: 4.35, 2: 4.24}) == {0: 43, 1: 44, 2: 42}


def test_missing_month_leaves_no_entry():
    t = {m: 40 for m in range(0, 20) if m != 10}
    s = sahm(t)
    assert s == {}


def test_crossings_first_month_never_counts():
    assert crossings({5: 30, 6: 30, 7: 10, 8: 30}, 0.75) == [8]
