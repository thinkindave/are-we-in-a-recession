import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from pipeline import track_record
from pipeline.periods import parse_month
from tests.test_charts import config, files  # noqa: F401

ROOT = Path(__file__).parent.parent
LABELS = json.loads((ROOT / "tests" / "fixtures" / "2026-12-15" / "config" / "history_labels.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def record(files):  # noqa: F811
    return json.loads(files["track_record.json"])


def test_gdp_periods(record):
    assert record["technical"] == {"since": "1990", "periods": ["1991-06", "2020-06"]}
    assert record["perCapita"]["since"] == "1990"
    # "per-capita periods from 2018 on": the earlier ones (since 1990) are not pinned here
    assert [p for p in record["perCapita"]["periods"] if p >= "2018"] == [
        "2018-12", "2020-06", "2023-09", "2023-12", "2024-03", "2024-06", "2024-09"]


def test_sahm_rows(record):
    got = [(r["years"], r["ours"], r["us"]) for r in record["sahm"]["rows"]]
    assert got == [
        ("1982", "Fired", "Fired"),
        ("1986–87", "Quiet", "False alarm (×2)"),
        ("1990", "Fired", "Fired"),
        ("2001", "False alarm", "False alarm"),
        ("2009", "Fired", "Fired"),
        ("2013–14", "Quiet", "False alarm (×4)"),
        ("2020", "Fired", "Fired"),
        ("2024", "Quiet", "False alarm"),
        ("2026", "Not yet (0.60)", "Crossed in October"),
    ]
    assert record["sahm"]["rows"][-1]["event"] == "Now"
    assert record["sahm"]["rows"][0]["event"] == "Recession"
    assert not any(r["event"] == "Not yet classified" for r in record["sahm"]["rows"])


def test_jobs_rows(record):
    got = [(r["years"], r["highest"], r["result"]) for r in record["jobs"]["rows"]]
    assert got == [("1982", 0.26, "Missed"), ("1990–91", 0.46, "Caught"),
                   ("2008–09", None, "Can't be tested"), ("2020", 0.71, "Caught"),
                   ("2024", 0.50, "False alarm")]
    assert not any(r["event"] == "Not yet classified" for r in record["jobs"]["rows"])


def series(first_month, values):
    start = parse_month(first_month)
    return {start + i: v for i, v in enumerate(values)}


def test_unlisted_crossing_year_gets_row():
    # 1995: one crossing of both lines in June (23 thirtieths = 0.77)
    readings = series("1995-01", [0] * 5 + [23] * 3 + [0] * 4)
    now = datetime(2026, 12, 15, 6, 0, tzinfo=timezone.utc)
    rows = track_record.sahm_rows(readings, LABELS["sahm"], (0.75, 0.5), now)
    loose = [(r["years"], r["event"], r["ours"], r["us"]) for r in rows if r["years"] == "1995"]
    assert loose == [("1995", "Not yet classified", "Crossed", "Crossed")]
    assert rows[-1]["event"] == "Now" and rows[-1]["years"] == "2026"


def test_running_spell_in_previous_year_not_unclassified():
    # US line reached in October 2026 and still above in December; ours never reached
    readings = series("2026-01", [0] * 9 + [16, 16, 16])
    now = datetime(2027, 1, 15, 6, 0, tzinfo=timezone.utc)
    rows = track_record.sahm_rows(readings, LABELS["sahm"], (0.75, 0.5), now)
    assert not any(r["event"] == "Not yet classified" or r["years"] == "2026" for r in rows)
    assert rows[-1]["years"] == "2027" and rows[-1]["event"] == "Now"
    assert rows[-1]["us"] == "Above since October 2026"
    assert rows[-1]["ours"] == "Not yet (0.53)"


def test_fallen_back_this_year_says_so():
    # US line reached in March 2026, back below it by June (12 thirtieths = 0.40)
    readings = series("2026-01", [0, 0, 16, 10, 8, 12])
    now = datetime(2026, 12, 15, 6, 0, tzinfo=timezone.utc)
    last = track_record.sahm_rows(readings, LABELS["sahm"], (0.75, 0.5), now)[-1]
    assert last["us"] == "Crossed in March, now 0.40"
    assert last["ours"] == "Not yet (0.40)"


def test_still_above_cells_unchanged():
    readings = series("2026-01", [0, 0, 16, 16, 16, 16])
    now = datetime(2026, 12, 15, 6, 0, tzinfo=timezone.utc)
    assert track_record.sahm_rows(readings, LABELS["sahm"], (0.75, 0.5), now)[-1]["us"] == \
        "Crossed in March"


def test_jobs_unlisted_year_gets_warning_row():
    # 1996 quarters Feb..Nov: record reaches 0.40 in May only
    record = {parse_month("1996-02"): 0.1, parse_month("1996-05"): 0.4,
              parse_month("1996-08"): 0.1, parse_month("1996-11"): 0.1}
    rows = track_record.jobs_rows(record, {}, LABELS["jobs"], 0.35)
    loose = [r for r in rows if r["event"] == "Not yet classified"]
    assert loose == [{"years": "1996", "event": "Not yet classified", "highest": None,
                      "result": "Warning"}]
