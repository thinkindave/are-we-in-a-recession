"""The public changelog: an append-only record of what the site said and when."""
from datetime import datetime, timezone
from typing import Dict, List, Optional

_YES_NO = {True: "YES", False: "NO"}


def _stamp(now: datetime) -> str:
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    return now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _verdicts(old: dict, new: dict, at: str) -> List[dict]:
    before = {v["id"]: v for v in old["verdicts"]["verdicts"]}
    out = []
    for v in new["verdicts"]["verdicts"]:
        o = before.get(v["id"])
        if o and o["period"] != v["period"] and o["verdict"] != v["verdict"]:
            out.append({"at": at, "kind": "verdict", "measure": v["id"], "from": o["verdict"],
                        "to": v["verdict"], "reading": v["reading"], "period": v["period"]})
    return out


def _revisions(old: dict, new: dict, at: str) -> List[dict]:
    found = []
    for measure, hist in new["history"].items():
        for period, result in hist.items():
            prev = (old["history"].get(measure) or {}).get(period)
            if prev is not None and prev != result:
                found.append((period, measure, prev, result))
    found.sort(key=lambda r: (r[0], r[1]))
    return [{"at": at, "kind": "revision", "measure": m, "period": p,
             "from": _YES_NO[a], "to": _YES_NO[b]} for p, m, a, b in found]


def _warnings(old: dict, new: dict, at: str) -> List[dict]:
    before = {w["id"]: w for w in old["verdicts"].get("warnings") or []}
    out = []
    for w in new["verdicts"].get("warnings") or []:
        o = before.get(w["id"])
        if o and o["state"] != w["state"]:
            out.append({"at": at, "kind": "warning", "measure": w["id"], "from": o["state"],
                        "to": w["state"], "reading": w["reading"], "period": w["asOf"]})
    return out


def update(entries: List[dict], old: Optional[dict], new: dict, now: datetime) -> List[dict]:
    """Return the old entries plus any new ones. Never modifies its arguments."""
    at = _stamp(now)
    added = []  # type: List[dict]
    if old is not None:
        added += _verdicts(old, new, at) + _revisions(old, new, at) + _warnings(old, new, at)
    return list(entries) + added
