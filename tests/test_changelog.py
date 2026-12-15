import copy
from datetime import datetime, timezone

import pytest

from pipeline.changelog import update

NOW = datetime(2026, 12, 15, 6, 0, 0, tzinfo=timezone.utc)
AT = "2026-12-15T06:00:00Z"


def state(technical="NO", t_period="2026-09", sahm="NO", s_period="2026-10",
          warning="Quiet"):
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
    }


OLD = {"at": "2026-06-01T00:00:00Z", "kind": "warning", "measure": "jobs-hiring", "from": "Warning", "to": "Quiet",
       "reading": 0.2, "period": "2026-05-29"}


def test_naive_now_raises():
    with pytest.raises(ValueError):
        update([], None, state(), datetime(2026, 12, 15, 6, 0, 0))


def test_first_run_is_empty():
    assert update([], None, state(), NOW) == []


def test_no_change_adds_nothing():
    entries = [dict(OLD)]
    assert update(entries, state(), state(), NOW) == entries


def test_verdict_change_with_new_period():
    old = state()
    new = state(sahm="YES", s_period="2026-11")
    out = update([dict(OLD)], old, new, NOW)
    assert out[1:] == [{"at": AT, "kind": "verdict", "measure": "sahm", "from": "NO", "to": "YES",
                        "reading": 0.6, "period": "2026-11"}]


def test_verdict_change_same_period_is_only_revision():
    out = update([dict(OLD)], state(), state(sahm="YES"), NOW)
    assert out[1:] == [{"at": AT, "kind": "revision", "measure": "sahm", "period": "2026-10",
                        "from": "NO", "to": "YES"}]


def test_revision_of_flipped_past_quarter_leaves_earlier_entries():
    old = state()
    new = state()
    new["history"]["technical"]["2026-06"] = True
    entries = [dict(OLD), {"at": "2026-01-01T00:00:00Z", "kind": "verdict", "measure": "technical",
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
    out = update([dict(OLD)], old, new, NOW)
    kinds = [(e["kind"], e.get("period")) for e in out[1:]]
    assert kinds == [("verdict", "2026-11"), ("revision", "2026-06"), ("revision", "2026-09")]


def test_warning_change():
    out = update([dict(OLD)], state(), state(warning="Warning"), NOW)
    assert out[1:] == [{"at": AT, "kind": "warning", "measure": "jobs-hiring", "from": "Quiet",
                        "to": "Warning", "reading": 0.0068, "period": "2026-12-04"}]


def test_order_and_no_mutation():
    entries = [dict(OLD)]
    old = state()
    new = state(sahm="YES", s_period="2026-11", warning="Warning")
    new["history"]["technical"]["2026-06"] = True
    eb, ob, nb = copy.deepcopy(entries), copy.deepcopy(old), copy.deepcopy(new)
    out = update(entries, old, new, NOW)
    assert [e["kind"] for e in out] == ["warning", "verdict", "revision", "warning"]
    assert out is not entries
    assert entries == eb and old == ob and new == nb
