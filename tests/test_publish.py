import json
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from pipeline.periods import parse_month
from pipeline.publish import Inputs, build
from pipeline.sources import parse_abs, parse_indeed, parse_rba

ROOT = Path(__file__).parent.parent
FIX = ROOT / "tests" / "fixtures" / "2026-12-15"
NOW = datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc)
LATER = datetime(2026, 12, 17, 1, 0, 0, tzinfo=timezone.utc)


def read(name):
    return (FIX / name).read_text(encoding="utf-8")


def inputs(november=None, rates=None):
    unemployment = parse_abs(read("abs_unemployment.csv"), "M13")
    if november is not None:
        unemployment[parse_month("2026-11")] = november
    for month, rate in (rates or {}).items():
        unemployment[parse_month(month)] = rate
    return Inputs(
        gdp=parse_abs(read("abs_gdp.csv"), "GPM"),
        gdp_per_person=parse_abs(read("abs_gdp.csv"), "GPM_PCA"),
        unemployment=unemployment,
        vacancies=parse_rba(read("rba_h5.csv"), "GLFOSVT"),
        labour_force=parse_rba(read("rba_h5.csv"), "GLFSLFSA"),
        job_ads=parse_indeed(read("indeed_au.csv")),
    )


@pytest.fixture(scope="module")
def config():
    return {name: json.loads((ROOT / "tests" / "fixtures" / "2026-12-15" / "config" / (file + ".json")).read_text(encoding="utf-8"))
            for name, file in (("measures", "measures"), ("releases", "releases"),
                               ("labels", "history_labels"))}


@pytest.fixture(scope="module")
def first(config):
    return build(inputs(), NOW, config, None)


def load(files):
    return {name[:-5]: json.loads(text) for name, text in files.items()}


def no_nan(token):
    raise AssertionError("NaN in output: " + token)


def test_files_and_format(first):
    assert {"verdicts.json", "history.json", "changelog.json"} <= set(first)
    for text in (t for n, t in first.items() if n.endswith(".json")):
        assert text.endswith("\n") and text.startswith(("{\n", "[\n", "[]\n"))
        json.loads(text, parse_constant=no_nan)


def test_verdicts(first):
    v = json.loads(first["verdicts.json"])
    assert v["generatedAt"] == "2026-12-15T06:00:00Z"
    assert (v["yesCount"], v["totalCount"]) == (0, 3)
    technical, per_capita, sahm = v["verdicts"]
    assert [x["id"] for x in v["verdicts"]] == ["technical", "per-capita", "sahm"]
    assert technical == {"id": "technical", "verdict": "NO", "period": "2026-09",
                         "reading": pytest.approx(0.337, abs=0.0005), "falls": 0, "progress": 0.0,
                         "source": "gdp"}
    assert per_capita["verdict"] == "NO" and per_capita["period"] == "2026-09"
    assert per_capita["falls"] == 1 and per_capita["progress"] == 0.5
    assert per_capita["reading"] == pytest.approx(-0.0078, abs=0.00005)
    assert sahm == {"id": "sahm", "verdict": "NO", "period": "2026-10", "reading": 0.6,
                    "threshold": 0.75, "progress": 0.8, "rate": 4.9, "lowRate": 4.1,
                    "lowMonth": "2026-01", "average": 4.7667, "lowAverage": 4.1667, "source": "labour"}
    (warning,) = v["warnings"]
    assert warning == {"id": "jobs-hiring", "state": "Quiet", "asOf": "2026-12-04", "reading": 0.0068,
                       "threshold": 0.35, "unemploymentLeg": 0.6, "adsLeg": 0.0068,
                       "adsYearChange": 6.1, "source": "job_ads"}


def test_sources(first):
    s = json.loads(first["verdicts.json"])["sources"]
    assert s["gdp"]["latest"] == "2026-09" and s["gdp"]["nextPeriod"] == "2026-12"
    assert s["gdp"]["nextRelease"] == "2027-03-03T00:30:00Z"
    assert s["labour"]["latest"] == "2026-10" and s["labour"]["nextPeriod"] == "2026-11"
    assert s["labour"]["nextRelease"] == "2026-12-17T00:30:00Z"
    assert s["job_ads"] == {"latest": "2026-12-04", "nextRelease": None, "nextPeriod": None,
                            "staleAfter": "2026-12-25T00:00:00Z"}
    assert s["gdp"]["staleAfter"] == "2027-03-10T00:30:00Z"
    assert s["labour"]["staleAfter"] == "2026-12-24T00:30:00Z"


def test_history(first):
    h = json.loads(first["history.json"])
    assert set(h) == {"technical", "per-capita", "sahm"}
    assert h["sahm"]["2026-10"] is False and h["technical"]["2026-09"] is False
    assert h["per-capita"]["2026-09"] is False
    assert list(h["sahm"]) == sorted(h["sahm"])


def test_first_changelog(first):
    assert json.loads(first["changelog.json"]) == []


def test_carry_forward(config):
    files = build(inputs(5.0), LATER, config, None)
    v = json.loads(files["verdicts.json"])
    (warning,) = v["warnings"]
    assert warning["unemploymentLeg"] == 0.7
    assert warning["adsLeg"] == 0.0068
    assert warning["asOf"] == "2026-12-04"
    assert v["sources"]["labour"]["latest"] == "2026-11"


def test_changelog_continues(config, first):
    previous = {k: json.loads(first[k + ".json"]) for k in ("verdicts", "history", "changelog")}
    earlier = {"at": "2026-06-04T02:00:00Z", "kind": "warning", "measure": "jobs-hiring", "from": "Warning",
               "to": "Quiet", "reading": 0.2, "period": "2026-06-01"}
    previous["changelog"] = [earlier]
    log = json.loads(build(inputs(5.2), LATER, config, previous)["changelog.json"])
    assert log == [earlier, {"at": "2026-12-17T01:00:00Z", "kind": "verdict", "measure": "sahm", "from": "NO",
                             "to": "YES", "reading": 0.7667, "period": "2026-11"}]


def test_sahm_yes(config):
    files = build(inputs(5.2), LATER, config, None)
    v = json.loads(files["verdicts.json"])
    assert v["verdicts"][2]["verdict"] == "YES" and v["yesCount"] == 1
    assert v["warnings"][0]["state"] == "Quiet"


def sahm_verdict(config, rates):
    files = build(inputs(rates=rates), NOW, config, None)
    return json.loads(files["verdicts.json"])["verdicts"][2]


def test_chart_has_the_thirteen_averages_the_rule_looks_at(first):
    averages = json.loads(first["charts.json"])["sahm"]["averages"]
    verdict = json.loads(first["verdicts.json"])["verdicts"][2]
    assert [a["period"] for a in averages] == ["2025-10", "2025-11", "2025-12"] + ["2026-%02d" % m for m in range(1, 11)]
    assert averages[0]["value"] == 4.3 and averages[-1]["value"] == verdict["average"]
    assert min(a["value"] for a in averages[:-1]) == verdict["lowAverage"]


def test_sahm_averages_are_the_two_sides_of_the_reading(config):
    v = sahm_verdict(config, {"2026-10": 5.5})
    assert (v["average"], v["lowAverage"]) == (4.9667, 4.1667)  # (4.7 + 4.7 + 5.5) / 3 and (4.3 + 4.1 + 4.1) / 3
    assert v["reading"] == 0.8


def test_a_new_low_is_measured_against_the_twelve_months_before(config):
    v = sahm_verdict(config, {"2026-08": 3.9, "2026-09": 3.9, "2026-10": 3.9})
    assert v["average"] == 3.9 and v["lowAverage"] > v["average"]
    assert v["reading"] == pytest.approx(v["average"] - v["lowAverage"], abs=0.0002) and v["reading"] < 0


def test_low_rate_tie_takes_later_month(config):
    v = sahm_verdict(config, {"2026-03": 4.1})
    assert (v["lowRate"], v["lowMonth"]) == (4.1, "2026-03")


def test_low_rate_ignores_month_13_back(config):
    v = sahm_verdict(config, {"2025-09": 3.5})
    assert (v["lowRate"], v["lowMonth"]) == (4.1, "2026-01")


def test_low_rate_excludes_latest_month(config):
    v = sahm_verdict(config, {"2026-10": 4.0})
    assert v["rate"] == 4.0
    assert (v["lowRate"], v["lowMonth"]) == (4.1, "2026-01")


def test_ads_year_change_null_without_year_ago_value(config):
    data = inputs()
    del data.job_ads[date(2025, 12, 4)]
    files = build(data, NOW, config, None)
    assert json.loads(files["verdicts.json"])["warnings"][0]["adsYearChange"] is None


def lagging_per_person():
    data = inputs()
    del data.gdp_per_person[max(data.gdp_per_person)]
    return data


def test_per_capita_has_its_own_source(config):
    v = json.loads(build(lagging_per_person(), NOW, config, None)["verdicts.json"])
    assert [x["source"] for x in v["verdicts"]] == ["gdp", "gdp_per_person", "labour"]
    s = v["sources"]
    assert s["gdp"]["latest"] == "2026-09"
    assert s["gdp_per_person"]["latest"] == "2026-06"
    assert v["verdicts"][1]["period"] == "2026-06"
    assert set(s["gdp_per_person"]) == {"latest", "nextRelease", "nextPeriod", "staleAfter"}
    assert s["gdp_per_person"]["nextPeriod"] == "2026-12"
    assert s["gdp_per_person"]["nextRelease"] == s["gdp"]["nextRelease"]
    assert s["gdp_per_person"]["staleAfter"] == s["gdp"]["staleAfter"]


def test_sources_agree_when_both_series_end_together(first):
    s = json.loads(first["verdicts.json"])["sources"]
    assert s["gdp_per_person"] == s["gdp"]


def stamped(first, **kw):
    return {k: json.loads(first[k + ".json"]) for k in ("verdicts", "history", "changelog")}


def updated(config, first, data, now=LATER, previous=None, previous_inputs=None):
    previous = previous if previous is not None else stamped(first)
    files = build(data, now, config, previous, previous_inputs if previous_inputs is not None else inputs())
    return json.loads(files["verdicts.json"])["dataUpdatedAt"]


def test_data_updated_at_is_generated_at_with_no_previous(first):
    v = json.loads(first["verdicts.json"])
    assert v["dataUpdatedAt"] == v["generatedAt"] == "2026-12-15T06:00:00Z"


def test_data_updated_at_is_generated_at_when_previous_has_no_field(config, first):
    previous = stamped(first)
    del previous["verdicts"]["dataUpdatedAt"]
    assert updated(config, first, inputs(), previous=previous) == "2026-12-17T01:00:00Z"


def test_data_updated_at_is_kept_when_the_data_is_unchanged(config, first):
    assert updated(config, first, inputs()) == "2026-12-15T06:00:00Z"


def test_job_ads_alone_do_not_move_data_updated_at(config, first):
    data = inputs()
    data.job_ads[date(2026, 12, 11)] = 100.0
    assert updated(config, first, data) == "2026-12-15T06:00:00Z"
    data = inputs()
    data.vacancies[max(data.vacancies)] += 1
    assert updated(config, first, data) == "2026-12-15T06:00:00Z"


def test_each_verdict_series_moves_data_updated_at(config, first):
    new_rate = inputs(5.0)
    assert updated(config, first, new_rate) == "2026-12-17T01:00:00Z"
    new_gdp = inputs()
    new_gdp.gdp[max(new_gdp.gdp) + 3] = 722000.0
    assert updated(config, first, new_gdp) == "2026-12-17T01:00:00Z"
    new_pp = inputs()
    new_pp.gdp_per_person[max(new_pp.gdp_per_person) + 3] = 25700.0
    assert updated(config, first, new_pp) == "2026-12-17T01:00:00Z"


def test_a_revision_to_an_old_figure_counts(config, first):
    data = inputs()
    data.unemployment[parse_month("2025-03")] += 0.1
    assert updated(config, first, data) == "2026-12-17T01:00:00Z"
    data = inputs()
    data.gdp[parse_month("2020-Q2")] += 1.0
    assert updated(config, first, data) == "2026-12-17T01:00:00Z"


def test_without_the_previous_series_the_data_is_called_new(config, first):
    files = build(inputs(), LATER, config, stamped(first))
    assert json.loads(files["verdicts.json"])["dataUpdatedAt"] == "2026-12-17T01:00:00Z"


def test_a_rate_equal_to_a_tenth_is_not_a_change(config, first):
    """The ABS says 4.86483265 and the RBA copy 4.9: the same to a tenth, which is all a verdict uses."""
    rba_like = inputs(rates={"2026-10": 4.9})
    assert updated(config, first, rba_like) == "2026-12-15T06:00:00Z"
    assert updated(config, first, inputs(), previous_inputs=rba_like) == "2026-12-15T06:00:00Z"
    assert updated(config, first, inputs(rates={"2026-10": 5.0})) == "2026-12-17T01:00:00Z"
