import copy
from datetime import datetime, timezone

import pytest

from pipeline.changelog import update

NOW = datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc)
AT = "2026-12-15T06:00:00Z"


def state(technical="NO", t_period="2026-09", sahm="NO", s_period="2026-10",
          warning="Quiet", release="2026-12-17T00:30:00Z", rates=None, forecast=True):
    return {
        "verdicts": {
            "verdicts": [
                {"id": "technical", "verdict": technical, "period": t_period, "reading": 0.337},
                {"id": "per-capita", "verdict": "NO", "period": t_period, "reading": 0.1},
                {"id": "sahm", "verdict": sahm, "period": s_period, "reading": 0.6},
            ],
            "warnings": [{"id": "jobs-hiring", "state": warning, "asOf": "2026-12-04", "reading": 0.0068}],
        },
        "history": {
            "technical": {"2026-06": False, t_period: technical == "YES"},
            "per-capita": {"2026-06": False, t_period: False},
            "sahm": {"2026-09": False, s_period: sahm == "YES"},
        },
        "forecast": ({"month": "2026-11", "mean": 4.92, "low": 4.72, "high": 5.12,
                      "releaseAt": release} if forecast else None),
        "rates": rates if rates is not None else {"2026-10": 4.9},
    }


FC = {"at": "2026-12-01T00:00:00Z", "kind": "forecast", "measure": "sahm",
      "month": "2026-11", "mean": 4.9, "low": 4.7, "high": 5.1}


def test_naive_now_raises():
    with pytest.raises(ValueError):
        update([], None, state(), datetime(2026, 12, 15, 6, 0, 0))


def test_first_run_adds_only_forecast():
    out = update([], None, state(), NOW)
    assert out == [{"at": AT, "kind": "forecast", "measure": "sahm", "month": "2026-11",
                    "mean": 4.9, "low": 4.7, "high": 5.1}]


def test_no_change_adds_nothing():
    entries = [dict(FC)]
    assert update(entries, state(), state(), NOW) == entries


def test_verdict_change_with_new_period():
    old = state()
    new = state(sahm="YES", s_period="2026-11")
    out = update([dict(FC)], old, new, NOW)
    assert out[1:] == [{"at": AT, "kind": "verdict", "measure": "sahm", "from": "NO", "to": "YES",
                        "reading": 0.6, "period": "2026-11"}]


def test_verdict_change_same_period_is_only_revision():
    out = update([dict(FC)], state(), state(sahm="YES"), NOW)
    assert out[1:] == [{"at": AT, "kind": "revision", "measure": "sahm", "period": "2026-10",
                        "from": "NO", "to": "YES"}]


def test_revision_of_flipped_past_quarter_leaves_earlier_entries():
    old = state()
    new = state()
    new["history"]["technical"]["2026-06"] = True
    entries = [dict(FC), {"at": "2026-01-01T00:00:00Z", "kind": "verdict", "measure": "technical",
                          "from": "YES", "to": "NO", "reading": 0.1, "period": "2025-12"}]
    before = copy.deepcopy(entries)
    out = update(entries, old, new, NOW)
    assert out[:2] == before
    assert out[2:] == [{"at": AT, "kind": "revision", "measure": "technical", "period": "2026-06",
                        "from": "NO", "to": "YES"}]
    assert entries == before


def test_revisions_oldest_first_and_alongside_verdict():
    old = state()
    new = state(sahm="YES", s_period="2026-11")
    new["history"]["technical"]["2026-09"] = True
    new["history"]["technical"]["2026-06"] = True
    out = update([dict(FC)], old, new, NOW)
    kinds = [(e["kind"], e.get("period")) for e in out[1:]]
    assert kinds == [("verdict", "2026-11"), ("revision", "2026-06"), ("revision", "2026-09")]


def test_warning_change():
    out = update([dict(FC)], state(), state(warning="Warning"), NOW)
    assert out[1:] == [{"at": AT, "kind": "warning", "measure": "jobs-hiring", "from": "Quiet",
                        "to": "Warning", "reading": 0.0068, "period": "2026-12-04"}]


def test_forecast_added_when_none_for_month():
    out = update([], state(), state(), NOW)
    assert [e["kind"] for e in out] == ["forecast"]


def test_no_forecast_after_release_or_null_release_or_duplicate():
    assert update([], state(), state(release="2026-12-15T06:00:00Z"), NOW) == []
    assert update([], state(), state(release="2026-12-10T00:30:00Z"), NOW) == []
    assert update([], state(), state(release=None), NOW) == []
    assert update([], state(), state(forecast=False), NOW) == []
    assert update([dict(FC)], state(), state(), NOW) == [FC]


def test_forecast_result_hit_and_miss():
    out = update([dict(FC)], state(), state(rates={"2026-11": 5.14}), NOW)
    assert out[1:] == [{"at": AT, "kind": "forecast-result", "measure": "sahm", "month": "2026-11",
                        "actual": 5.1, "hit": True}]
    out = update([dict(FC)], state(), state(rates={"2026-11": 5.2}), NOW)
    assert out[1]["hit"] is False and out[1]["actual"] == 5.2


def test_forecast_result_not_repeated():
    result = {"at": AT, "kind": "forecast-result", "measure": "sahm", "month": "2026-11",
              "actual": 5.0, "hit": True}
    entries = [dict(FC), result]
    assert update(entries, state(), state(rates={"2026-11": 5.0}), NOW) == entries


def test_order_and_no_mutation():
    entries = [dict(FC)]
    old = state()
    new = state(sahm="YES", s_period="2026-11", warning="Warning", rates={"2026-11": 5.0})
    new["forecast"]["month"] = "2026-12"
    new["history"]["technical"]["2026-06"] = True
    eb, ob, nb = copy.deepcopy(entries), copy.deepcopy(old), copy.deepcopy(new)
    out = update(entries, old, new, NOW)
    assert [e["kind"] for e in out] == ["forecast", "forecast-result", "verdict", "revision",
                                        "warning", "forecast"]
    assert out is not entries
    assert entries == eb and old == ob and new == nb
