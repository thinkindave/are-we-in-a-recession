import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pytest

from pipeline.periods import parse_month
from pipeline.releases import (
    LOCAL_TZ,
    calendar_warnings,
    is_release_day,
    load_calendar,
    next_release,
    overdue,
    stale_after,
)

CONFIG = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "2026-12-15" / "config" / "releases.json"
cal = load_calendar(json.loads(CONFIG.read_text()))

OCT_2026 = parse_month("2026-10")
MAR_2027 = parse_month("2027-03")
Q3_2026 = parse_month("2026-Q3")
APR_2027 = parse_month("2027-04")
Q1_2027 = parse_month("2027-Q1")


def utc(*args):
    return datetime(*args, tzinfo=timezone.utc)


def test_next_release_handles_daylight_saving():
    assert next_release("labour", OCT_2026, cal).at == utc(2026, 12, 17, 0, 30)  # AEDT
    assert next_release("labour", MAR_2027, cal).at == utc(2027, 5, 20, 1, 30)  # AEST


def test_next_release_none_when_unlisted():
    assert next_release("labour", APR_2027, cal) is None
    assert next_release("job_ads", OCT_2026, cal) is None


def test_next_release_even_if_past():
    r = next_release("labour", OCT_2026, cal)
    assert r.source == "labour" and r.period == parse_month("2026-11")


def test_stale_after_listed():
    assert stale_after("gdp", Q3_2026, cal) == utc(2027, 3, 10, 0, 30)


def test_stale_after_job_ads():
    assert stale_after("job_ads", date(2026, 12, 1), cal) == utc(2027, 1, 26, 0, 0)


def test_job_ads_last_from_one_labour_release_to_a_week_after_the_next():
    """Updates run on release days, so ads held on one release day (about 13 days old) must last until the next."""
    days = sorted(r.at.astimezone(LOCAL_TZ).date() for r in cal["labour"])
    for held_on, next_day in zip(days, days[1:]):
        expires = stale_after("job_ads", held_on - timedelta(days=13), cal)
        assert expires.date() >= next_day + timedelta(days=7)


def test_stale_after_estimated_labour():
    # next period 2027-05; month end 31 May + 25 days = 25 Jun 2027, 11:30 AEST; +7 days
    assert stale_after("labour", APR_2027, cal) == utc(2027, 7, 2, 1, 30)


def test_stale_after_estimated_gdp():
    # next quarter ends 2027-06; 30 Jun + 65 days = 3 Sep 2027, 11:30 AEST; +7 days
    assert stale_after("gdp", Q1_2027, cal) == utc(2027, 9, 10, 1, 30)


def test_stale_after_estimate_keeps_local_time_across_dst():
    # next period 2027-09; 30 Sep + 25 days = 25 Oct 2027 (AEDT, from 3 Oct); +7 days = 1 Nov
    assert stale_after("labour", parse_month("2027-08"), cal) == utc(2027, 11, 1, 0, 30)


def test_naive_now_rejected():
    naive = datetime(2026, 12, 17, 12)
    for fn in (lambda: is_release_day(naive, cal), lambda: overdue(naive, {}, cal),
               lambda: calendar_warnings(naive, cal)):
        with pytest.raises(ValueError):
            fn()


def test_is_release_day():
    assert is_release_day(utc(2026, 12, 16, 14, 0), cal)  # 01:00 on the 17th in Canberra
    assert not is_release_day(utc(2026, 12, 17, 13, 30), cal)  # 00:30 on the 18th
    assert not is_release_day(utc(2027, 1, 12, 23, 0), cal)  # 13 Jan vacancies day only
    assert not is_release_day(utc(2026, 12, 15), cal)


def test_overdue():
    assert overdue(utc(2026, 12, 17, 0, 45), {"labour": OCT_2026}, cal) == []  # late, not yet overdue
    assert overdue(utc(2026, 12, 17, 3, 29), {"labour": OCT_2026}, cal) == []
    assert overdue(utc(2026, 12, 17, 3, 30), {"labour": OCT_2026}, cal) == ["labour"]
    assert overdue(utc(2026, 12, 17, 3, 30), {"labour": parse_month("2026-11")}, cal) == []


def test_overdue_names_source_once_and_ignores_absent_sources():
    got = overdue(utc(2027, 2, 20), {"labour": OCT_2026}, cal)
    assert got == ["labour"]
    assert overdue(utc(2027, 2, 20), {}, cal) == []
    assert overdue(utc(2027, 2, 20), {"job_ads": 0}, cal) == []


def test_calendar_warnings():
    assert calendar_warnings(utc(2026, 12, 15), cal) == []
    assert len(calendar_warnings(utc(2027, 4, 10), cal)) == 3  # labour ends 20 May; gdp and vacancies passed
    w = calendar_warnings(utc(2027, 1, 20), cal)  # gdp 3 Mar is only 42 days ahead
    assert len(w) == 1 and "gdp" in w[0]


def test_stale_after_keeps_local_time_across_dst_end():
    # vacancies 2027-04-01 11:30 AEDT; +7 days is 8 Apr, after DST ends on 4 Apr: 11:30 AEST
    assert stale_after("vacancies", parse_month("2027-01"), cal) == utc(2027, 4, 8, 1, 30)


def test_vacancies_warn_when_none_is_listed_more_than_45_days_ahead():
    # the last vacancies date is 1 Apr 2027, 11:30 AEDT = 00:30 UTC; 45 days earlier is 15 Feb 00:30 UTC
    assert not any("vacancies" in x for x in calendar_warnings(utc(2027, 2, 14, 23), cal))
    w = [x for x in calendar_warnings(utc(2027, 2, 15, 3), cal) if "vacancies" in x]
    assert len(w) == 1 and "45 days" in w[0] and "config/releases.json" in w[0]
    assert any("vacancies" in x for x in calendar_warnings(utc(2027, 5, 1), cal))


def test_the_first_reminder_day_for_each_series():
    """The dates LAUNCH.md gives for when each reminder starts (the 03:00 UTC run of that day)."""
    def first_day(source):
        day = date(2026, 12, 16)
        while not any(source in w for w in calendar_warnings(utc(day.year, day.month, day.day, 3), cal)):
            day = date.fromordinal(day.toordinal() + 1)
        return day.isoformat()
    assert [first_day(s) for s in ("gdp", "vacancies", "labour")] == ["2027-01-17", "2027-02-15", "2027-04-05"]


def test_a_series_with_no_dates_at_all_warns():
    data = json.loads(CONFIG.read_text())
    del data["releases"]["vacancies"]
    assert any("vacancies" in w for w in calendar_warnings(utc(2026, 12, 15), load_calendar(data)))


def test_per_person_uses_the_gdp_calendar():
    assert [(r.at, r.period) for r in cal["gdp_per_person"]] == [(r.at, r.period) for r in cal["gdp"]]
    assert next_release("gdp_per_person", Q3_2026, cal).at == utc(2027, 3, 3, 0, 30)
    assert stale_after("gdp_per_person", Q3_2026, cal) == stale_after("gdp", Q3_2026, cal)
    assert stale_after("gdp_per_person", Q1_2027, cal) == stale_after("gdp", Q1_2027, cal)


def test_per_person_can_be_overdue():
    after = utc(2027, 3, 3, 4, 0)
    assert overdue(after, {"gdp": parse_month("2026-12"), "gdp_per_person": Q3_2026}, cal) == ["gdp_per_person"]
