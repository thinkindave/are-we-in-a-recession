"""Shape checks for the files the owner edits by hand (config/releases.json, rba_forecast.json, measures.json).

These tests never pin a value from the live config, so adding a release date or a new RBA forecast cannot break
the daily update job, which runs the whole test suite. Tests that need particular values read the frozen copy in
tests/fixtures/2026-12-15/config instead. The messages say which file to open and what to correct.
"""
import json
import re
import shutil
from datetime import date, datetime, timezone
from pathlib import Path
from typing import List

import pytest

from pipeline import run
from pipeline.periods import month_end, parse_month

ROOT = Path(__file__).resolve().parent.parent
LIVE = ROOT / "config"
FIX = ROOT / "tests" / "fixtures" / "2026-12-15"
MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
MONTH_NAMES = {2: "February", 3: "March", 5: "May", 6: "June", 8: "August", 9: "September", 11: "November",
               12: "December"}
# source -> months a period may end in
PERIOD_MONTHS = {"gdp": (3, 6, 9, 12), "vacancies": (2, 5, 8, 11)}


def _names(months) -> str:
    names = [MONTH_NAMES[m] for m in months]
    return ", ".join(names[:-1]) + " or " + names[-1]


def _load(config: Path, file: str, problems: List[str]):
    path = config / file
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except OSError as error:
        problems.append("config/%s: could not be opened (%s). Put the file back." % (file, error))
    except ValueError as error:
        problems.append("config/%s: is not valid JSON (%s). Look for a missing or extra comma, quote or bracket "
                        "near that spot." % (file, error))
    return None


def release_problems(data) -> List[str]:
    file = "config/releases.json"
    problems = []  # type: List[str]
    if not isinstance(data, dict) or not isinstance(data.get("releases"), dict):
        return ["%s: needs a \"releases\" section holding the lists labour, gdp and vacancies." % file]
    for key in ("timezone", "time"):
        if not data.get(key):
            problems.append("%s: the \"%s\" line is missing. Put it back as it was." % (file, key))
    for source in ("labour", "gdp", "vacancies"):
        items = data["releases"].get(source)
        if not isinstance(items, list) or not items:
            problems.append("%s: the %s list is missing or empty; it needs at least one release." % (file, source))
            continue
        dates, periods, previous = set(), set(), None
        for item in items:
            where = "%s: %s" % (file, source)
            try:
                day = date.fromisoformat(item["date"])
            except (KeyError, TypeError, ValueError):
                problems.append("%s has a date that is not a real day written like 2027-06-02: %r" % (where, item))
                continue
            if day in dates:
                problems.append("%s has the same date twice: %s" % (where, day))
            if previous is not None and day < previous:
                problems.append("%s has %s after %s; list the dates in order, earliest first." % (where, day, previous))
            dates.add(day)
            previous = day
            period = item.get("period")
            if not isinstance(period, str) or not MONTH.match(period):
                problems.append("%s has release %s with a period that is not a month written like 2027-03: %r"
                                % (where, day, period))
                continue
            if period in periods:
                problems.append("%s has the same period twice: %s" % (where, period))
            periods.add(period)
            if month_end(parse_month(period)) >= day:
                problems.append("%s: release %s covers period %s, which has not finished by that date. "
                                "Check the date and the period." % (file, day, period))
            if source in PERIOD_MONTHS and int(period[5:]) not in PERIOD_MONTHS[source]:
                problems.append("%s: release %s has period %s, but %s periods end in %s. For a quarter use its "
                                "last month." % (file, day, period, source, _names(PERIOD_MONTHS[source])))
    return problems


def forecast_problems(data) -> List[str]:
    file = "config/rba_forecast.json"
    if not isinstance(data, dict):
        return ["%s: should hold \"published\" and \"quarters\"." % file]
    problems = []  # type: List[str]
    if not (isinstance(data.get("published"), str) and MONTH.match(data["published"])):
        problems.append("%s: \"published\" should be the month of the RBA statement, like \"2027-02\": %r"
                        % (file, data.get("published")))
    quarters = data.get("quarters")
    if not isinstance(quarters, dict) or not quarters:
        return problems + ["%s: \"quarters\" is missing or empty; it needs the June and December figures." % file]
    for label, rate in quarters.items():
        if not MONTH.match(label) or int(label[5:]) not in (6, 12):
            problems.append("%s: quarter %r should end in June or December, like \"2027-06\"." % (file, label))
        if isinstance(rate, bool) or not isinstance(rate, (int, float)) or not 0 <= rate <= 20:
            problems.append("%s: the rate for %s should be a number from 0 to 20 with no quotes: %r"
                            % (file, label, rate))
    return problems


def measure_problems(data) -> List[str]:
    file = "config/measures.json"
    problems = []  # type: List[str]
    for measure in ("sahm", "jobs-hiring"):
        for key in ("threshold", "usReference"):
            value = data.get(measure, {}).get(key) if isinstance(data, dict) and isinstance(data.get(measure), dict) else None
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not value > 0:
                problems.append("%s: %s \"%s\" should be a number above 0: %r. Put it back as it was."
                                % (file, measure, key, value))
    return problems


def shape_problems(config: Path) -> List[str]:
    problems = []  # type: List[str]
    for file, check in (("releases.json", release_problems), ("rba_forecast.json", forecast_problems),
                        ("measures.json", measure_problems)):
        data = _load(Path(config), file, problems)
        if data is not None:
            problems += check(data)
    return problems


def test_live_config_has_the_right_shape():
    problems = shape_problems(LIVE)
    assert not problems, "\n" + "\n".join(problems)


# ---- the checker itself ------------------------------------------------------------------------------------------
def releases(**lists):
    base = {"labour": [{"date": "2027-01-21", "period": "2026-12"}],
            "gdp": [{"date": "2027-03-03", "period": "2026-12"}],
            "vacancies": [{"date": "2027-01-13", "period": "2026-11"}]}
    base.update(lists)
    return {"timezone": "Australia/Sydney", "time": "11:30", "releases": base}


def test_the_frozen_copy_passes():
    assert shape_problems(FIX / "config") == []


def test_same_date_twice_says_which_file_and_list():
    gdp = [{"date": "2027-03-03", "period": "2026-12"}, {"date": "2027-06-02", "period": "2027-03"},
           {"date": "2027-06-02", "period": "2027-06"}]
    assert "config/releases.json: gdp has the same date twice: 2027-06-02" in release_problems(releases(gdp=gdp))


@pytest.mark.parametrize("change, fragment", [
    ({"gdp": [{"date": "2027-06-02", "period": "2027-03"}, {"date": "2027-03-03", "period": "2026-12"}]},
     "gdp has 2027-03-03 after 2027-06-02"),
    ({"gdp": [{"date": "2027-03-03", "period": "2026-12"}, {"date": "2027-06-02", "period": "2026-12"}]},
     "gdp has the same period twice: 2026-12"),
    ({"gdp": [{"date": "2027-03-03", "period": "2027-04"}]}, "gdp periods end in March, June, September or December"),
    ({"vacancies": [{"date": "2027-04-01", "period": "2027-03"}]}, "vacancies periods end in February, May"),
    ({"labour": [{"date": "2027-01-21", "period": "2027-01"}]}, "has not finished by that date"),
    ({"labour": [{"date": "2027-02-30", "period": "2027-01"}]}, "not a real day"),
    ({"labour": [{"date": "2027-02-18", "period": "Jan 2027"}]}, "not a month written like 2027-03"),
    ({"labour": []}, "labour list is missing or empty"),
])
def test_release_mistakes_are_explained(change, fragment):
    assert any(fragment in p for p in release_problems(releases(**change))), release_problems(releases(**change))


@pytest.mark.parametrize("data, fragment", [
    ({"published": "2027-02", "quarters": {"2027-03": 4.8}}, "should end in June or December"),
    ({"published": "2027-02", "quarters": {"2027-06": 21}}, "number from 0 to 20"),
    ({"published": "2027-02", "quarters": {"2027-06": "4.8"}}, "number from 0 to 20"),
    ({"published": "Feb", "quarters": {"2027-06": 4.8}}, "\"published\" should be the month"),
    ({"published": "2027-02", "quarters": {}}, "missing or empty"),
])
def test_forecast_mistakes_are_explained(data, fragment):
    assert any(fragment in p for p in forecast_problems(data))


@pytest.mark.parametrize("value", [0, -1, "0.75", None])
def test_thresholds_must_be_above_zero(value):
    data = {"sahm": {"threshold": value, "usReference": 0.5}, "jobs-hiring": {"threshold": 0.35, "usReference": 0.29}}
    assert any("sahm \"threshold\" should be a number above 0" in p for p in measure_problems(data))


def test_broken_json_is_explained(tmp_path):
    shutil.copytree(str(FIX / "config"), str(tmp_path / "config"))
    path = tmp_path / "config" / "releases.json"
    path.write_text(path.read_text().replace('"period": "2026-11"},', '"period": "2026-11"}', 1))
    assert any("config/releases.json: is not valid JSON" in p for p in shape_problems(tmp_path / "config"))


# ---- the owner's two worked examples from docs/LAUNCH.md ---------------------------------------------------------
GDP_BEFORE = '''"gdp": [
      {"date": "2027-03-03", "period": "2026-12"}
    ],'''
GDP_AFTER = '''"gdp": [
      {"date": "2027-03-03", "period": "2026-12"},
      {"date": "2027-06-02", "period": "2027-03"}
    ],'''
FORECAST_AFTER = ('{"published": "2027-02", "quarters": {"2026-12": 4.6, "2027-06": 4.7, "2027-12": 4.8, '
                  '"2028-06": 4.9, "2028-12": 5.0, "2029-06": 5.0}}\n')


def apply_launch_examples(config: Path) -> None:
    releases_file = config / "releases.json"
    text = releases_file.read_text(encoding="utf-8")
    assert GDP_BEFORE in text, "the worked example no longer matches the frozen copy"
    releases_file.write_text(text.replace(GDP_BEFORE, GDP_AFTER), encoding="utf-8")
    (config / "rba_forecast.json").write_text(FORECAST_AFTER, encoding="utf-8")


def test_the_launch_guide_examples_keep_the_config_valid_and_the_update_running(tmp_path, capsys):
    # The frozen copy stands in for the live config, so the example still applies after the owner has edited the live one.
    shutil.copytree(str(FIX / "config"), str(tmp_path / "config"))
    apply_launch_examples(tmp_path / "config")
    assert shape_problems(tmp_path / "config") == []
    code = run.main(["--now", "2026-12-15T06:00:00Z", "--raw", str(FIX)], root=tmp_path)
    assert (code, capsys.readouterr().err) == (0, "")
    verdicts = json.loads((tmp_path / "data" / "published" / "verdicts.json").read_text())
    assert verdicts["verdicts"]
