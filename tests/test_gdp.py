from pathlib import Path

import pytest

from pipeline.gdp import falls_in_a_row, fired, growth
from pipeline.periods import month_key, parse_month
from pipeline.sources import parse_abs

FIX = Path(__file__).parent / "fixtures" / "2026-12-15"
Q3_2026 = parse_month("2026-Q3")
Y1990 = parse_month("1990-01")
Y2018 = parse_month("2018-01")


@pytest.fixture(scope="module")
def gdp():
    return parse_abs((FIX / "abs_gdp.csv").read_text(encoding="utf-8"), "GPM")


@pytest.fixture(scope="module")
def per_person():
    return parse_abs((FIX / "abs_gdp.csv").read_text(encoding="utf-8"), "GPM_PCA")


def test_growth_and_streak(gdp, per_person):
    assert round(growth(gdp)[Q3_2026], 1) == 0.3 and falls_in_a_row(gdp) == 0
    assert round(growth(per_person)[Q3_2026], 3) == -0.008 and falls_in_a_row(per_person) == 1


def test_fired(gdp, per_person):
    assert [month_key(q) for q, yes in fired(gdp).items() if yes and q >= Y1990] == ["1991-06", "2020-06"]
    assert [month_key(q) for q, yes in fired(per_person).items() if yes and q >= Y2018] == [
        "2018-12", "2020-06", "2023-09", "2023-12", "2024-03", "2024-06", "2024-09"]


def test_streak_edges():
    assert falls_in_a_row({0: 100, 3: 100, 6: 99}) == 1  # flat is not a fall
    assert falls_in_a_row({0: 100, 3: 99, 6: 98, 9: 97}) == 2  # capped
