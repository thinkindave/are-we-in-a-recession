"""Parsers for raw ABS, RBA and Indeed CSV text. Standard library only."""
import csv
import io
from datetime import date
from typing import Dict

from pipeline.periods import parse_month

Series = Dict[int, float]


class SourceError(Exception):
    """A source file is missing a column or series we need."""


def _code(cell: str) -> str:
    return cell.split(":", 1)[0].strip()


def parse_abs(text: str, item: str) -> Series:
    rows = csv.reader(io.StringIO(text.lstrip("﻿"), newline=""))
    header = next(rows, None)
    if header is None:
        raise SourceError("ABS file is empty")
    cols = {_code(h): i for i, h in enumerate(header)}
    for needed in ("TIME_PERIOD", "OBS_VALUE"):
        if needed not in cols:
            raise SourceError("ABS file is missing column %s" % needed)
    if "DATA_ITEM" in cols:
        item_col = cols["DATA_ITEM"]
    elif "MEASURE" in cols:
        item_col = cols["MEASURE"]
    else:
        raise SourceError("ABS file is missing column DATA_ITEM or MEASURE")
    t_col, v_col = cols["TIME_PERIOD"], cols["OBS_VALUE"]
    width = max(item_col, t_col, v_col) + 1
    out = {}  # type: Series
    found = False
    seen = set()  # type: set
    for row in rows:
        if len(row) < width or _code(row[item_col]) != item:
            continue
        found = True
        period = parse_month(row[t_col])
        if period in seen:
            raise ValueError("ABS item %s appears twice for period %s" % (item, row[t_col].strip()))
        seen.add(period)
        value = row[v_col].strip()
        if value:
            out[period] = float(value)
    if not found:
        raise SourceError("ABS item %s not found" % item)
    if not out:
        raise SourceError("ABS item %s has no values" % item)
    return out


def parse_rba(text: str, series_id: str) -> Series:
    rows = csv.reader(io.StringIO(text.lstrip("﻿"), newline=""))
    col = None
    out = {}  # type: Series
    for row in rows:
        if col is None:
            if row and row[0].strip() == "Series ID":
                ids = [c.strip() for c in row]
                if series_id not in ids:
                    raise SourceError("RBA series %s not found" % series_id)
                col = ids.index(series_id)
            continue
        if not row or not row[0].strip() or len(row) <= col or not row[col].strip():
            continue
        out[parse_month(row[0])] = float(row[col])
    if col is None:
        raise SourceError("RBA file has no 'Series ID' row (looking for %s)" % series_id)
    if not out:
        raise SourceError("RBA series %s has no values" % series_id)
    return out


def parse_indeed(text: str) -> Dict[date, float]:
    reader = csv.DictReader(io.StringIO(text.lstrip("﻿"), newline=""))
    for needed in ("date", "variable", "indeed_job_postings_index_SA"):
        if needed not in (reader.fieldnames or []):
            raise SourceError("Indeed file is missing column %s" % needed)
    out = {}  # type: Dict[date, float]
    for row in reader:
        value = (row["indeed_job_postings_index_SA"] or "").strip()
        if row["variable"] == "total postings" and value:
            out[date.fromisoformat(row["date"].strip())] = float(value)
    if not out:
        raise SourceError("Indeed file has no 'total postings' values")
    return out
