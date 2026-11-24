"""Colab Data Prep cells 4/6, with explicit quality accounting and Live guards.

No model fitting, silent deduplication, database operations or missing-week zeros.
Raw values stay in memory; public reports contain counts and source row numbers.
"""
from __future__ import annotations

from dataclasses import dataclass
from numbers import Real
import re
import unicodedata

import numpy as np
import pandas as pd

from .artifacts import InferenceError

ALIASES = {
    "order_datetime": ["order_datetime", "order_date_time", "transaction_datetime", "datetime", "sale_datetime", "date_time"],
    "sku_id": ["sku_id", "menu_sku_id", "menu_id", "product_sku_id", "item_sku_id"],
    "quantity": ["quantity", "qty_sold", "qty", "sold_quantity", "quantity_sold"],
}


def clean_header(value):
    normalized = unicodedata.normalize("NFKC", str(value)).strip().lower()
    characters = [char if unicodedata.category(char)[0] in "LMN" else "_" for char in normalized]
    return re.sub(r"_+", "_", "".join(characters)).strip("_") or "column"


def unique_headers(headers):
    used, result = set(), []
    for original in headers:
        name = clean_header(original)
        candidate, index = name, 2
        while candidate in used:
            candidate = f"{name}_{index}"; index += 1
        used.add(candidate); result.append(candidate)
    return result


def clean_sheet(raw):
    frame = raw.copy()
    frame.columns = unique_headers(frame.columns)
    for column in frame.columns:
        frame[column] = frame[column].map(lambda value: value.strip() if isinstance(value, str) else value)
        frame[column] = frame[column].mask(frame[column].eq(""))
    return frame.dropna(how="all")


def safe_number(value, *, grouped=False):
    """Missing/invalid stays NaN. Commas require an explicit conversion policy."""
    if value is None or value is pd.NA or isinstance(value, (bool, np.bool_)):
        return np.nan
    if isinstance(value, Real):
        return float(value) if np.isfinite(value) else np.nan
    if not isinstance(value, str) or not value.strip():
        return np.nan
    value = value.strip()
    plain = r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?"
    comma = r"[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?"
    if re.fullmatch(plain, value) or grouped and re.fullmatch(comma, value):
        result = float(value.replace(",", ""))
        return result if np.isfinite(result) else np.nan
    return np.nan


def parse_dates(values):
    """Notebook dayfirst/mixed/Excel origin; offset dates use Bangkok business time.
    Naive dates are Bangkok wall time. They are never interpreted as UTC.
    """
    values = pd.Series(values, copy=True)
    serial = values.map(lambda value: isinstance(value, Real) and not isinstance(value, (bool, np.bool_))) & values.notna()
    aware = values.map(lambda value: getattr(value, "tzinfo", None) is not None or isinstance(value, str) and bool(re.search(r"(?:Z|[+-]\d\d:\d\d)$", value.strip())))
    result = pd.Series(pd.NaT, index=values.index, dtype="datetime64[ns]")
    naive = ~serial & ~aware
    result.loc[naive] = pd.to_datetime(values.loc[naive], dayfirst=True, format="mixed", errors="coerce")
    if serial.any():
        result.loc[serial] = pd.to_datetime(values.loc[serial].astype(float), unit="D", origin="1899-12-30", errors="coerce")
    if aware.any():
        result.loc[aware] = pd.to_datetime(values.loc[aware], format="mixed", errors="coerce", utc=True).dt.tz_convert("Asia/Bangkok").dt.tz_localize(None)
    return result


@dataclass(frozen=True)
class LiveRules:
    reference: str
    status_column: str
    completed: tuple[str, ...]
    cancelled: tuple[str, ...]
    refunds: tuple[str, ...]
    line_identity: tuple[str, ...]
    quantity_meaning: str = "net-nonnegative"
    grouped_numeric: bool = False


def prepare_pos(raw: pd.DataFrame, *, mode="offline_colab", mapping=None, rules: LiveRules | None = None,
                coverage_start=None, coverage_end=None, coverage_reference=None, as_of=None, today=None, menu_ids=None):
    if mode not in {"offline_colab", "live"}:
        raise InferenceError("EXPLICIT_CLEANING_MODE_REQUIRED")
    if not raw.index.equals(pd.RangeIndex(len(raw))):
        raise InferenceError("SOURCE_POSITION_INDEX_REQUIRED")
    frame = clean_sheet(raw)
    headers = unique_headers(raw.columns)
    header_map = dict(zip(map(str, raw.columns), headers))
    resolved, ambiguous = {}, []
    for canonical, aliases in ALIASES.items():
        if mapping is not None:
            actual = mapping.get(canonical)
            if actual not in frame.columns:
                raise InferenceError("REVIEWED_POS_COLUMN_MAPPING_REQUIRED")
            resolved[canonical] = actual
        else:
            matches = [name for name in aliases if name in frame.columns]
            if not matches:
                raise InferenceError("POS_COLUMN_MISSING:" + canonical)
            resolved[canonical] = matches[0]
            if len(matches) > 1:
                ambiguous.append(canonical)
    duplicated_rows = frame.duplicated(keep="first")
    frame = frame.rename(columns={actual: canonical for canonical, actual in resolved.items()})
    if not frame.columns.is_unique:
        raise InferenceError("AMBIGUOUS_CANONICAL_POS_MAPPING")
    dates = parse_dates(frame.order_datetime)
    sku = frame.sku_id.astype("string").str.strip().replace("", pd.NA)
    # Offline intentionally matches pd.to_numeric in Colab, including its lack
    # of thousands-comma conversion. Live conversion is a separate reviewed rule.
    if mode == "offline_colab":
        quantity = pd.to_numeric(frame.quantity, errors="coerce").astype(float)
        quantity = quantity.where(np.isfinite(quantity)).where(quantity.ge(0))
    else:
        quantity = frame.quantity.map(lambda value: safe_number(value, grouped=bool(rules and rules.grouped_numeric)))
        quantity = quantity.where(quantity.ge(0))
    raw_quantity = frame.quantity.copy()
    status_column = rules.status_column if rules else "status"
    status_present = status_column in frame.columns
    statuses = frame[status_column].astype("string").str.strip().str.casefold() if status_present else pd.Series(pd.NA, index=frame.index, dtype="string")
    observed = {str(key): int(value) for key, value in statuses.fillna("<missing>").value_counts().items()} if status_present else {}
    blockers = []
    included_status = pd.Series(True, index=frame.index)
    if mode == "live":
        if not coverage_start or not coverage_end or not coverage_reference:
            blockers.append("LIVE_COVERAGE_NOT_VERIFIED")
        if not rules or not rules.reference.strip() or rules.quantity_meaning != "net-nonnegative" or not rules.completed or not rules.line_identity or mapping is None:
            blockers.append("LIVE_CANCEL_REFUND_NET_RULES_NOT_VERIFIED")
        elif not status_present:
            blockers.append("LIVE_STATUS_COLUMN_MISSING")
        else:
            groups = [tuple(str(value).strip().casefold() for value in values) for values in [rules.completed, rules.cancelled, rules.refunds]]
            combined = sum(groups, ())
            if not all(combined) or len(set(combined)) != len(combined):
                raise InferenceError("AMBIGUOUS_LIVE_STATUS_RULES")
            included_status = statuses.isin(groups[0])
            if statuses.isin(groups[2]).any(): blockers.append("REFUND_RECONCILIATION_REQUIRED")
            if (~statuses.isin(combined)).any(): blockers.append("UNKNOWN_POS_STATUS")
            if any(column not in frame for column in rules.line_identity): blockers.append("LINE_IDENTITY_COLUMN_MISSING")
            elif frame[list(rules.line_identity)].isna().any().any(): blockers.append("MISSING_LINE_IDENTITY")
            elif frame.duplicated(list(rules.line_identity)).any(): blockers.append("DUPLICATE_ORDER_LINE")
        if not as_of or not today or pd.Timestamp(as_of).date() > pd.Timestamp(today).date(): blockers.append("VALID_NONFUTURE_LIVE_ASOF_REQUIRED")
    flags = pd.DataFrame({"invalid_order_datetime": dates.isna(), "missing_sku_id": sku.isna(), "missing_or_invalid_quantity": quantity.isna(), "status_excluded": ~included_status})
    if menu_ids is not None:
        flags["unmapped_menu_sku"] = sku.notna() & ~sku.isin(menu_ids)
        if mode == "live" and flags.unmapped_menu_sku.any(): blockers.append("UNMAPPED_MENU_SKU")
    elif mode == "live": blockers.append("VERIFIED_MENU_CATALOG_REQUIRED")
    if as_of:
        flags["future_fact"] = dates.dt.normalize() > pd.Timestamp(as_of)
        if mode == "live" and flags.future_fact.any(): blockers.append("FUTURE_POS_FACTS_EXCLUDED")
    valid_dates = dates.dropna().dt.normalize()
    if valid_dates.empty and (not coverage_start or not coverage_end):
        raise InferenceError("NO_VALID_POS_DATES")
    start = pd.Timestamp(coverage_start).normalize() if coverage_start else valid_dates.min()
    end = pd.Timestamp(coverage_end).normalize() if coverage_end else valid_dates.max()
    if as_of: end = min(end, pd.Timestamp(as_of))
    if end < start: raise InferenceError("INVALID_COVERAGE_RANGE")
    first_week = start + pd.Timedelta(days=(-start.dayofweek) % 7)
    after_end = end + pd.Timedelta(days=1)
    last_week = after_end - pd.Timedelta(days=after_end.dayofweek + 7)
    full_weeks = pd.date_range(first_week, last_week, freq="W-MON", name="week_start")
    week = dates.dt.normalize() - pd.to_timedelta(dates.dt.dayofweek, unit="D")
    usable = dates.notna() & sku.notna() & included_status & dates.dt.normalize().between(start, end) & week.isin(full_weeks)
    if as_of: usable &= dates.dt.normalize() <= pd.Timestamp(as_of)
    sales = pd.DataFrame({"week_start": week[usable], "sku_id": sku[usable], "quantity": quantity[usable]})
    groups = sales.groupby(["week_start", "sku_id"]).quantity
    # A single invalid quantity invalidates the entire SKU/week target. Never
    # sum a partial group or fill unknown sales with zero.
    known = groups.sum().where(groups.count().eq(groups.size()))
    weekly = known.dropna().rename("target_qty").reset_index().sort_values(["week_start", "sku_id"]).reset_index(drop=True)
    valid_keys = pd.MultiIndex.from_frame(weekly[["week_start", "sku_id"]])
    keys = pd.MultiIndex.from_arrays([week, sku])
    included = usable & keys.isin(valid_keys)
    reason = pd.Series("included", index=frame.index, dtype="string")
    reason.loc[~included] = "invalid_quantity_week"
    reason.loc[~usable] = "partial_or_outside_coverage_week"
    for code in reversed(list(flags.columns)):
        if code not in {"missing_or_invalid_quantity", "unmapped_menu_sku"}:
            reason.loc[flags[code]] = code
    if mode == "live" and flags.missing_or_invalid_quantity.any(): blockers.append("INVALID_NET_QUANTITY")
    if mode == "live" and ambiguous: blockers.append("AMBIGUOUS_POS_COLUMN_ALIAS")
    if mode == "live" and blockers: weekly = weekly.iloc[:0].copy()
    public = {
        "mode": mode, "timezone": "Asia/Bangkok", "posRowsBeforeCleaning": len(raw), "posRowsAfterCleaning": len(frame),
        "blankRowsExcluded": len(raw) - len(frame), "duplicateRowsDetected": int(duplicated_rows.sum()), "duplicatesAutomaticallyRemoved": 0,
        "columnMapping": resolved, "normalizedHeaders": header_map, "ambiguousAliases": ambiguous,
        "headerNormalizationCollisions": len(headers) - len(set(clean_header(column) for column in raw.columns)),
        "missingByColumn": {column: int(frame[column].isna().sum()) for column in frame},
        "statusColumnPresent": status_present, "observedStatuses": observed,
        "statusPolicy": "INCLUDED_POS_STATUSES=None" if mode == "offline_colab" else "team-confirmed-net-only",
        "rawQuantityIsNet": False if mode == "offline_colab" else not blockers,
        "qualityFlags": {name: int(flags[name].sum()) for name in flags},
        "rowsIncludedInOfflineTargets": int(included.sum()), "rowsExcludedFromOfflineTargets": int((~included).sum()) + len(raw) - len(frame),
        "exclusionReasons": {**{str(key): int(value) for key, value in reason[~included].value_counts().items()}, "blank_row": len(raw) - len(frame)},
        "reviewRows": [{"sourceRow": int(index) + 2, "reasons": list(flags.columns[flags.loc[index]])} for index in flags.index[flags.any(axis=1)][:100]],
        "exclusionExamples": [{"sourceRow": int(index) + 2, "reason": str(reason.loc[index])} for index in frame.index[~included][:100]],
        "coverage": {"from": start.date().isoformat(), "through": end.date().isoformat(), "firstCompleteWeek": first_week.date().isoformat(), "lastCompleteWeek": last_week.date().isoformat(), "completeWeeks": len(full_weeks), "weeklyRows": len(weekly), "observedSkus": int(sku.nunique()), "missingObservedSkuWeeks": len(full_weeks) * int(sku.nunique()) - len(known.dropna()), "zeroTargets": int(weekly.target_qty.eq(0).sum()), "missingWeeksFilledWithZero": 0},
        "blockers": sorted(set(blockers)), "cleaningReady": mode == "offline_colab" or not blockers,
        "liveReady": False,  # Cleaning alone never proves full Supabase/model readiness.
    }
    prepared = pd.DataFrame({"source_row": frame.index + 2, "order_datetime": dates, "sku_id": sku, "raw_quantity": raw_quantity, "quantity": quantity, "net_quantity": quantity.where(included_status) if mode == "live" and not blockers else np.nan, "included_in_target": included, "exclusion_reason": reason})
    prepared = pd.concat([prepared, flags.add_prefix("flag_")], axis=1)
    return {"cleaned": frame, "prepared": prepared, "weekly": weekly, "report": public}
