import csv
import io
import json
from datetime import date, datetime, timezone
from pathlib import Path

import pytest

from pipeline import forecast
from pipeline.periods import parse_month
from pipeline.publish import build
from pipeline.sahm import to_tenths
from tests.test_publish import NOW, inputs

ROOT = Path(__file__).parent.parent


@pytest.fixture(scope="module")
def config():
    return {name: json.loads((ROOT / "tests" / "fixtures" / "2026-12-15" / "config" / (file + ".json")).read_text(encoding="utf-8"))
            for name, file in (("measures", "measures"), ("releases", "releases"),
                               ("rbaForecast", "rba_forecast"), ("labels", "history_labels"))}


@pytest.fixture(scope="module")
def files(config):
    return build(inputs(), NOW, config, None)


@pytest.fixture(scope="module")
def charts(files):
    return json.loads(files["charts.json"])


def test_file_set(files):
    assert set(files) == {"verdicts.json", "history.json", "changelog.json", "charts.json",
                          "track_record.json", "technical.csv", "per-capita.csv", "sahm.csv",
                          "jobs-hiring.csv"}


def test_gdp_charts(charts):
    for key, last in (("technical", 0.3374), ("perCapita", -0.0078)):
        pts = charts[key]["points"]
        assert len(pts) == 16
        assert pts[0]["period"] == "2022-12" and pts[-1]["period"] == "2026-09"
        assert pts[-1]["value"] == last
    assert round(charts["technical"]["points"][-1]["value"], 3) == 0.337


def test_sahm_chart(charts):
    s = charts["sahm"]
    assert s["points"][0]["period"] == "2023-01"
    assert s["points"][-1] == {"period": "2026-10", "value": 0.6}
    assert (s["threshold"], s["usReference"]) == (0.75, 0.5)
    fc = s["forecast"]
    assert fc["month"] == "2026-11" and fc["rate"] == 4.9
    assert (fc["rateLow"], fc["rateHigh"]) == (4.7, 5.1)
    assert 0.6 <= fc["value"] <= 0.75
    assert fc["valueLow"] <= fc["value"] <= fc["valueHigh"]
    assert set(s["paths"]) == {"rba", "flat", "rising"}
    for rows in s["paths"].values():
        assert len(rows) == 6 and rows[0]["period"] == "2026-11"
        assert set(rows[0]) == {"period", "rate", "value"}


def test_sahm_chart_dates_and_log(charts):
    s = charts["sahm"]
    assert s["rbaPublished"] == "2026-11"
    assert s["forecast"]["loggedAt"] == "2026-12-15T06:00:00Z"  # this run logged it


def test_forecast_not_logged_when_the_release_has_passed(config):
    later = datetime(2026, 12, 17, 1, 0, tzinfo=timezone.utc)  # after the November figures came out
    c = json.loads(build(inputs(), later, config, None)["charts.json"])
    assert c["sahm"]["forecast"]["loggedAt"] is None


def test_logged_forecast_is_what_gets_published(config):
    first = build(inputs(), NOW, config, None)
    earlier = {k: json.loads(first[k + ".json"]) for k in ("verdicts", "history", "changelog")}
    earlier["changelog"] = [
        {"at": "2026-11-20T01:00:00Z", "kind": "forecast", "measure": "sahm", "month": "2026-11",
         "mean": 4.8, "low": 4.6, "high": 5.0}]
    c = json.loads(build(inputs(), NOW, config, earlier)["charts.json"])["sahm"]["forecast"]
    assert c["loggedAt"] == "2026-11-20T01:00:00Z"
    assert (c["rate"], c["rateLow"], c["rateHigh"]) == (4.8, 4.6, 5.0)
    t = to_tenths(inputs().unemployment)
    assert c["value"] == round(forecast.reading_if(t, 4.8), 4)
    assert c["valueLow"] == round(forecast.reading_if(t, 4.6), 4)
    assert c["valueHigh"] == round(forecast.reading_if(t, 5.0), 4)


def test_jobs_chart_covers_24_months_from_the_first_of_a_month(config):
    j = json.loads(build(inputs(), NOW, config, None)["charts.json"])["jobs"]["points"]
    assert j[0]["date"] >= "2025-01-01" and j[0]["date"] < "2025-01-08"  # latest is Dec 2026: Jan 2025 to Dec 2026


def test_jobs_chart_start_moves_with_the_latest_month():
    from types import SimpleNamespace
    from pipeline.charts import _jobs_from
    day = lambda *a: SimpleNamespace(day=date(*a))  # noqa: E731
    assert _jobs_from([day(2026, 12, 4)]) == date(2025, 1, 1)
    assert _jobs_from([day(2027, 2, 1)]) == date(2025, 3, 1)
    assert _jobs_from([day(2027, 1, 31)]) == date(2025, 2, 1)


def test_jobs_chart(charts, files):
    j = charts["jobs"]
    assert j["points"][0]["date"] >= "2025-01-01" and j["points"][0]["date"] < "2025-02-01"
    assert set(j["points"][0]) == {"date", "combined", "unemployment", "ads"}
    assert (j["threshold"], j["usReference"]) == (0.35, 0.29)
    last = j["points"][-1]
    w = json.loads(files["verdicts.json"])["warnings"][0]
    assert last["date"] == w["asOf"] and last["combined"] == w["reading"]


def test_reading_if_matches_published_reading():
    tenths = to_tenths(inputs().unemployment)
    assert 0.6 <= forecast.reading_if(tenths, 4.9) <= 0.75
    assert forecast.reading_if(tenths, 5.2) >= 0.75 - 1e-9


EXPECTED = {
    "technical.csv": "quarter,real_gdp_millions,growth_percent,recession",
    "per-capita.csv": "quarter,gdp_per_person_dollars,growth_percent,recession",
    "sahm.csv": "month,unemployment_rate,sahm_reading,recession",
    "jobs-hiring.csv": "date,unemployment_leg,job_ads_leg,combined,state",
}


def rows(files, name):
    text = files[name]
    assert text.endswith("\n") and "\n\n" not in text
    return list(csv.reader(io.StringIO(text)))


def test_csv_headers_and_row_counts(files):
    data = inputs()
    counts = {"technical.csv": len(data.gdp), "per-capita.csv": len(data.gdp_per_person),
              "sahm.csv": len(data.unemployment)}
    for name, header in EXPECTED.items():
        r = rows(files, name)
        assert ",".join(r[0]) == header
        assert all(len(x) == len(r[0]) for x in r)
        keys = [x[0] for x in r[1:]]
        assert keys == sorted(keys) and len(keys) == len(set(keys))
        if name in counts:
            assert len(keys) == counts[name]


def test_csv_last_rows_match_verdicts(files):
    v = json.loads(files["verdicts.json"])
    by = {x["id"]: x for x in v["verdicts"]}
    t = rows(files, "technical.csv")[-1]
    assert t[0] == "2026-09" and float(t[2]) == by["technical"]["reading"] and t[3] == "NO"
    p = rows(files, "per-capita.csv")[-1]
    assert float(p[2]) == by["per-capita"]["reading"] and p[3] == "NO"
    assert rows(files, "technical.csv")[1][2:] == ["", ""]
    s = rows(files, "sahm.csv")[-1]
    assert s[0] == "2026-10" and float(s[1]) == by["sahm"]["rate"]
    assert float(s[2]) == by["sahm"]["reading"] and s[3] == "NO"
    j = rows(files, "jobs-hiring.csv")[-1]
    w = v["warnings"][0]
    assert j[0] == w["asOf"] and float(j[3]) == w["reading"] and j[4] == w["state"]
    assert float(j[1]) == w["unemploymentLeg"] and float(j[2]) == w["adsLeg"]
