import io
import json
import urllib.error
from datetime import datetime, timedelta, timezone

import pytest

from scripts import check_fresh
from scripts.check_fresh import is_fresh

NOW = datetime(2026, 12, 17, 6, 0, 0, tzinfo=timezone.utc)


def status_at(hours_ago):
    return {"generatedAt": (NOW - timedelta(hours=hours_ago)).strftime("%Y-%m-%dT%H:%M:%SZ")}


def test_35_hours_is_fresh():
    assert is_fresh(status_at(35), NOW)


def test_37_hours_is_not_fresh():
    assert not is_fresh(status_at(37), NOW)


def test_exactly_36_hours_is_fresh_and_a_second_over_is_not():
    assert is_fresh(status_at(36), NOW)
    assert not is_fresh({"generatedAt": "2026-12-15T17:59:59Z"}, NOW)


def test_custom_limit():
    assert not is_fresh(status_at(5), NOW, max_hours=4)
    assert is_fresh(status_at(3), NOW, max_hours=4)


@pytest.mark.parametrize("status", [
    {}, {"generatedAt": None}, {"generatedAt": ""}, {"generatedAt": "yesterday"}, {"generatedAt": 1765950000},
    {"generatedAt": True}, {"generatedAt": ["2026-12-17T05:00:00Z"]}, {"generatedAt": "2026-12-17"},
    {"generatedAt": "2026-12-17T05:00:00"},  # no time zone: cannot be compared with the clock
    None, [], "text", 5,
])
def test_missing_or_malformed_generated_at_is_not_fresh(status):
    assert not is_fresh(status, NOW)


def test_offset_times_are_compared_correctly():
    assert is_fresh({"generatedAt": "2026-12-17T14:00:00+10:00"}, NOW)  # 04:00 UTC
    assert not is_fresh({"generatedAt": "2026-12-15T14:00:00+10:00"}, NOW)  # 04:00 UTC two days ago


def test_future_by_more_than_an_hour_is_not_fresh():
    assert is_fresh({"generatedAt": "2026-12-17T06:30:00Z"}, NOW)  # clock skew is fine
    assert is_fresh({"generatedAt": "2026-12-17T07:00:00Z"}, NOW)  # exactly one hour
    assert not is_fresh({"generatedAt": "2026-12-17T07:00:01Z"}, NOW)


def test_naive_now_is_refused():
    with pytest.raises(ValueError):
        is_fresh(status_at(1), datetime(2026, 12, 17, 6, 0, 0))


class FakeResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def opener_from(outcomes, calls):
    def opener(request, timeout):
        calls.append((request.full_url, request.get_header("User-agent"), timeout))
        outcome = outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return FakeResponse(outcome)
    return opener


def body(hours_ago):
    return json.dumps(status_at(hours_ago)).encode()


def test_main_fresh_prints_a_sentence_and_exits_0(capsys):
    calls = []
    code = check_fresh.main(["https://example.test/status.json"], now=NOW, opener=opener_from([body(41 - 10)], calls),
                            pause=0)
    assert code == 0
    assert capsys.readouterr().out.strip() == "The live site was last updated 31 hours ago."
    assert calls == [("https://example.test/status.json", "recession-freshness-check/1.0", 30)]


def test_main_old_exits_1_with_the_age(capsys):
    code = check_fresh.main(["https://example.test/status.json"], now=NOW, opener=opener_from([body(41)], []), pause=0)
    assert code == 1
    assert capsys.readouterr().out.strip() == "The live site was last updated 41 hours ago."


def test_main_retries_three_times_then_exits_1(capsys):
    calls = []
    errors = [urllib.error.URLError("down"), TimeoutError("slow"), urllib.error.URLError("still down")]
    code = check_fresh.main(["https://example.test/status.json"], now=NOW, opener=opener_from(errors, calls), pause=0)
    assert code == 1
    assert len(calls) == 3
    assert "could not be reached" in capsys.readouterr().out


def test_main_recovers_on_the_third_try():
    calls = []
    outcomes = [urllib.error.URLError("down"), TimeoutError("slow"), body(2)]
    assert check_fresh.main(["https://example.test/status.json"], now=NOW, opener=opener_from(outcomes, calls),
                            pause=0) == 0
    assert len(calls) == 3


def test_main_bad_json_is_not_fresh(capsys):
    code = check_fresh.main(["https://example.test/status.json"], now=NOW, opener=opener_from([b"<html>"] * 3, []),
                            pause=0)
    assert code == 1
    assert "could not be read" in capsys.readouterr().out


def test_main_future_date_says_so(capsys):
    code = check_fresh.main(["https://example.test/status.json"], now=NOW,
                            opener=opener_from([json.dumps({"generatedAt": "2026-12-18T06:00:00Z"}).encode()], []),
                            pause=0)
    assert code == 1
    assert "in the future" in capsys.readouterr().out


def test_main_missing_generated_at_says_so(capsys):
    code = check_fresh.main(["https://example.test/status.json"], now=NOW, opener=opener_from([b"{}"], []), pause=0)
    assert code == 1
    assert "generatedAt" in capsys.readouterr().out
