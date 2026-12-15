from datetime import date, timedelta
from pathlib import Path

import pytest

from pipeline.checks import check
from pipeline.periods import month_key, parse_month
from pipeline.sources import parse_abs, parse_indeed, parse_rba

FIX = Path(__file__).parent / "fixtures" / "2026-12-15"


def read(name):
    return (FIX / name).read_text(encoding="utf-8")


def fixture_series():
    return {
        "gdp": parse_abs(read("abs_gdp.csv"), "GPM"),
        "gdp_per_person": parse_abs(read("abs_gdp.csv"), "GPM_PCA"),
        "unemployment": parse_abs(read("abs_unemployment.csv"), "M13"),
        "vacancies": parse_rba(read("rba_h5.csv"), "GLFOSVT"),
        "labour_force": parse_rba(read("rba_h5.csv"), "GLFSLFSA"),
        "job_ads": parse_indeed(read("indeed_au.csv")),
    }


SERIES = fixture_series()


@pytest.mark.parametrize("name", sorted(SERIES))
def test_fixture_series_pass(name):
    assert check(name, SERIES[name], None) == []
    assert check(name, SERIES[name], dict(SERIES[name])) == []


def ur():
    return dict(SERIES["unemployment"])


def test_earlier_latest_than_old():
    old = ur()
    new = ur()
    del new[max(new)]
    problems = check("unemployment", new, old)
    assert len(problems) == 1
    assert problems[0].startswith("unemployment:") and "latest" in problems[0]


def test_later_start_than_old():
    old = ur()
    new = ur()
    del new[min(new)]
    problems = check("unemployment", new, old)
    assert len(problems) == 1 and "first" in problems[0]


def test_newer_data_and_longer_history_fine():
    old = ur()
    del old[max(old)]
    assert check("unemployment", ur(), old) == []


def test_missing_middle_month():
    new = ur()
    mid = sorted(new)[len(new) // 2]
    del new[mid]
    assert check("unemployment", new, None) == ["unemployment: missing " + month_key(mid)]


def test_value_outside_limits_and_nan():
    new = ur()
    k = max(new)
    new[k] = 99.0
    problems = check("unemployment", new, None)
    assert len(problems) == 1 and "outside" in problems[0] and "99" in problems[0]
    new[k] = float("nan")
    assert len(check("unemployment", new, None)) == 1
    new[k] = float("inf")
    assert len(check("unemployment", new, None)) == 1


def test_empty_series():
    problems = check("gdp", {}, None)
    assert len(problems) == 1 and "empty" in problems[0]
    assert check("gdp", {}, {1: 1.0})[0].startswith("gdp:")


def test_revised_past_value_ok():
    old = ur()
    new = ur()
    new[min(new)] = old[min(old)] + 0.1
    assert check("unemployment", new, old) == []


def test_vacancies_gap_allowed_only_once_and_only_there():
    v = dict(SERIES["vacancies"])
    a, b = parse_month("2008-05"), parse_month("2009-11")
    assert a in v and b in v
    for k in range(a + 3, b, 3):
        v.pop(k, None)
    assert check("vacancies", v, None) == []
    del v[parse_month("2012-05")]
    assert check("vacancies", v, None) == ["vacancies: missing 2012-05"]


def test_gdp_gap_not_allowed():
    g = dict(SERIES["gdp"])
    del g[parse_month("2008-Q2")]
    assert check("gdp", g, None) == ["gdp: missing 2008-06"]


def test_job_ads_missing_day_and_cap():
    j = dict(SERIES["job_ads"])
    d = date(2021, 3, 3)
    del j[d]
    assert check("job_ads", j, None) == ["job_ads: missing 2021-03-03"]
    for i in range(10):
        j.pop(date(2022, 1, 1) + timedelta(days=2 * i), None)
    assert len(check("job_ads", j, None)) == 5


def test_every_problem_found_across_kinds():
    new = ur()
    del new[sorted(new)[10]]
    new[max(new)] = -1.0
    problems = check("unemployment", new, None)
    assert len(problems) == 2


def test_unknown_name():
    with pytest.raises(KeyError):
        check("nope", {1: 1.0}, None)
