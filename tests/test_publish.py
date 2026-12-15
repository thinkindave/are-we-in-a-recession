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
                               ("rbaForecast", "rba_forecast"), ("labels", "history_labels"))}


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
        assert text.endswith("\n") and text.startswith(("{\n", "[\n"))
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
                    "lowMonth": "2026-01", "rateNeeded": 5.2, "source": "labour"}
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
    assert json.loads(first["changelog.json"]) == [
        {"at": "2026-12-15T06:00:00Z", "kind": "forecast", "measure": "sahm", "month": "2026-11",
         "mean": 4.9, "low": 4.7, "high": 5.1}]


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
    files = build(inputs(5.0), LATER, config, previous)
    log = json.loads(files["changelog.json"])
    assert log[0] == previous["changelog"][0]
    kinds = [(e["kind"], e["month"]) for e in log]
    assert kinds == [("forecast", "2026-11"), ("forecast-result", "2026-11"), ("forecast", "2026-12")]
    result = log[1]
    assert result["actual"] == 5.0 and result["hit"] is True


def test_sahm_yes(config):
    files = build(inputs(5.2), LATER, config, None)
    v = json.loads(files["verdicts.json"])
    assert v["verdicts"][2]["verdict"] == "YES" and v["yesCount"] == 1
    assert v["warnings"][0]["state"] == "Quiet"


def sahm_verdict(config, rates):
    files = build(inputs(rates=rates), NOW, config, None)
    return json.loads(files["verdicts.json"])["verdicts"][2]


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
