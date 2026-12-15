"""The public changelog: an append-only record of what the site said and when."""
from datetime import datetime, timezone
from typing import Dict, List, Optional

_YES_NO = {True: "YES", False: "NO"}


def _stamp(now: datetime) -> str:
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    return now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_utc(text: str) -> datetime:
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def _forecast_results(entries: List[dict], new: dict, at: str) -> List[dict]:
    done = {e["month"] for e in entries if e.get("kind") == "forecast-result"}
    rates = new.get("rates") or {}
    out = []
    for e in entries:
        if e.get("kind") != "forecast" or e["month"] in done or e["month"] not in rates:
            continue
        actual = round(rates[e["month"]], 1)
        out.append({"at": at, "kind": "forecast-result", "measure": "sahm", "month": e["month"],
                    "actual": actual, "hit": e["low"] <= actual <= e["high"]})
        done.add(e["month"])
    return out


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


def _forecast(entries: List[dict], new: dict, now: datetime, at: str) -> List[dict]:
    f = new.get("forecast")
    if not f or not f.get("releaseAt") or now >= _parse_utc(f["releaseAt"]):
        return []
    if any(e.get("kind") == "forecast" and e.get("month") == f["month"] for e in entries):
        return []
    return [{"at": at, "kind": "forecast", "measure": "sahm", "month": f["month"],
             "mean": round(f["mean"], 1), "low": round(f["low"], 1), "high": round(f["high"], 1)}]


def update(entries: List[dict], old: Optional[dict], new: dict, now: datetime) -> List[dict]:
    """Return the old entries plus any new ones. Never modifies its arguments."""
    at = _stamp(now)
    added = _forecast_results(entries, new, at)
    if old is not None:
        added += _verdicts(old, new, at) + _revisions(old, new, at) + _warnings(old, new, at)
    added += _forecast(entries, new, now, at)
    return list(entries) + added
