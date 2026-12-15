import json
from pathlib import Path

import pytest
from pytest import approx

from pipeline.forecast import next_month, paths, rate_needed
from pipeline.periods import parse_month
from pipeline.sahm import reaches, sahm, to_tenths
from pipeline.sources import parse_abs

ROOT = Path(__file__).parent.parent
FIX = ROOT / "tests" / "fixtures" / "2026-12-15"
OCT_2026 = parse_month("2026-10")


@pytest.fixture(scope="module")
def t():
    return to_tenths(parse_abs((FIX / "abs_unemployment.csv").read_text(encoding="utf-8"), "M13"))


@pytest.fixture(scope="module")
def quarters():
    return json.loads((ROOT / "tests" / "fixtures" / "2026-12-15" / "config" / "rba_forecast.json").read_text())["quarters"]


def rates(path):
    return [r for _, r, _ in path]


def test_next_month_forecast(t):
    f = next_month(t)
    assert f.month == OCT_2026 + 1
    assert (round(f.mean, 1), round(f.low, 1), round(f.high, 1)) == (4.9, 4.7, 5.1)


def test_rate_needed(t):
    assert rate_needed(t, 0.75) == 5.2


def test_paths_rates(t, quarters):
    p = paths(t, quarters)
    assert set(p) == {"rba", "flat", "rising"}
    assert rates(p["rba"]) == approx([4.6, 4.6, 4.75, 4.75, 4.75, 4.8])
    assert rates(p["flat"]) == approx([4.9] * 6)
    assert rates(p["rising"]) == approx([5.0, 5.1, 5.2, 5.3, 5.4, 5.5])
    assert [m for m, _, _ in p["flat"]] == [OCT_2026 + i for i in range(1, 7)]


def test_float_reading_matches_integer_sahm(t, quarters):
    p = paths(t, quarters)
    t2 = dict(t)
    t2[OCT_2026 + 1] = round(p["flat"][0][1] * 10)
    assert p["flat"][0][2] == approx(sahm(t2)[OCT_2026 + 1] / 30, abs=1e-9)


def with_months(t, **rates):
    out = dict(t)
    for month, tenths in rates.items():
        out[parse_month(month.replace("_", "-"))] = tenths
    return out


def test_rba_path_latest_is_first_month_of_quarter_keeps_the_rule(t, quarters):
    p = paths(t, quarters)
    assert [m for m, _, _ in p["rba"]][0] == OCT_2026 + 1
    assert rates(p["rba"])[:2] == approx([4.6, 4.6])  # November and December, from the RBA's December quarter


def test_rba_path_latest_is_second_month_holds_the_last_month(t, quarters):
    t2 = with_months(t, **{"2026_11": 49})
    p = paths(t2, quarters)
    assert [m for m, _, _ in p["rba"]] == [OCT_2026 + 2 + i for i in range(6)]
    assert rates(p["rba"])[0] == approx(4.9)  # December holds November's rate
    assert rates(p["rba"])[1:] == approx([4.75, 4.75, 4.75, 4.8, 4.8])  # the RBA's path starts in the next quarter


def test_rba_path_latest_is_third_month_starts_next_quarter(t, quarters):
    t2 = with_months(t, **{"2026_11": 49, "2026_12": 48})
    p = paths(t2, quarters)
    assert [m for m, _, _ in p["rba"]][0] == OCT_2026 + 3
    assert rates(p["rba"]) == approx([4.75, 4.75, 4.75, 4.8, 4.8, 4.8])


def test_rba_path_stops_at_the_last_forecast_quarter(t):
    p = paths(t, {"2026-06": 4.4, "2026-12": 4.7})
    assert rates(p["rba"]) == approx([4.6, 4.6])
    assert len(p["flat"]) == 6 and len(p["rising"]) == 6
    # the hold month belongs to the December quarter, which the file covers
    p2 = paths(with_months(t, **{"2026_11": 49}), {"2026-12": 4.7})
    assert rates(p2["rba"]) == approx([4.9])


def test_rba_path_can_be_empty(t):
    assert paths(t, {"2026-06": 4.4})["rba"] == []
