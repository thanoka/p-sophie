"""Validation around the existing verbatim feature builder; no second model pipeline."""
from __future__ import annotations

import numpy as np
import pandas as pd
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from .artifacts import InferenceError
from .cleaning import parse_dates, safe_number
from .features import validate_contexts

DATE_COLUMNS = {"promotion": ("start_date", "end_date"), "promotion_archive": ("start_date", "expired_date"), "festival_calendar": ("start", "end")}
NUMBER_COLUMNS = {"promotion": ("discount_rate", "fixed_discount_usd"), "promotion_archive": ("discount_value",)}


def required_history_start(tables, as_of, horizon):
    first = pd.Timestamp(as_of) + pd.Timedelta(days=1)
    end = first + pd.Timedelta(weeks=horizon) - pd.Timedelta(days=1)
    required = pd.Timestamp(as_of) - pd.Timedelta(days=55)  # lag 8
    for name, end_column in [("promotion", "end_date"), ("promotion_archive", "expired_date")]:
        table = tables[name]
        starts, ends = parse_dates(table.start_date).dt.normalize(), parse_dates(table[end_column]).dt.normalize()
        for start in starts[(starts <= end) & (ends >= first)].dropna():
            # Four *complete* weeks strictly before the promotion starts, as
            # in Notebook bisect_left(weeks, start - 6 days).
            threshold = start.normalize() - pd.Timedelta(days=6)
            last = threshold - pd.Timedelta(days=threshold.dayofweek)
            if last >= threshold: last -= pd.Timedelta(weeks=1)
            required = min(required, last - pd.Timedelta(weeks=3))
    return required.date().isoformat()


def audit_contexts(tables, *, as_of, horizon, mode="offline_colab", known_on_columns=None, reference=None):
    tables = validate_contexts(tables)
    original = {name: table.copy() for name, table in tables.items()}
    blockers, reports = [], {}
    for name, table in tables.items():
        report = {"rows": len(table), "duplicateRows": int(table.duplicated().sum()), "invalidDates": {}, "invalidNumbers": {}, "rowsExcludedKnownAfterAsOf": 0}
        for column in DATE_COLUMNS.get(name, ()):
            parsed = parse_dates(table[column])
            count = int(parsed.isna().sum())
            report["invalidDates"][column] = count
            if mode == "live" and count: blockers.append("INVALID_CONTEXT_DATE:" + name + ":" + column)
            if mode == "live":
                ambiguous = table[column].map(lambda value: isinstance(value, str) and not re.match(r"^\d{4}-\d{2}-\d{2}(?:$|T|\s)", value.strip()))
                if ambiguous.any(): blockers.append("AMBIGUOUS_LIVE_CONTEXT_DATE:" + name + ":" + column)
                tables[name][column] = parsed.dt.normalize().dt.strftime("%Y-%m-%d")
        for column in NUMBER_COLUMNS.get(name, ()):
            count = int(table[column].map(safe_number).isna().sum())
            report["invalidNumbers"][column] = count
            if mode == "live" and count: blockers.append("INVALID_CONTEXT_NUMBER:" + name + ":" + column)
        if mode == "live":
            column = (known_on_columns or {}).get(name)
            if not reference or not column or column not in table:
                blockers.append("CONTEXT_KNOWN_ON_NOT_VERIFIED:" + name)
            else:
                known = parse_dates(table[column])
                if known.isna().any(): blockers.append("INVALID_CONTEXT_KNOWN_ON:" + name)
                excluded = known.dt.normalize() > pd.Timestamp(as_of)
                report["rowsExcludedKnownAfterAsOf"] = int(excluded.sum())
                tables[name] = tables[name].loc[known.notna() & ~excluded].copy()
        reports[name] = report
    if mode == "live":
        menus = set(original["menu"].sku_id.astype(str).str.strip())
        for definitions, items in [("promotion", "promotion_items"), ("promotion_archive", "promo_archive_items")]:
            plans, links = original[definitions], original[items]
            ids = plans.promotion_id.astype(str).str.strip()
            if plans.promotion_id.isna().any() or ids.duplicated().any(): blockers.append("DUPLICATE_OR_MISSING_PLAN_ID:" + definitions)
            if links.promotion_id.isna().any() or not links.promotion_id.astype(str).str.strip().isin(set(ids)).all(): blockers.append("DANGLING_PROMOTION_LINK:" + items)
            if links.menu_sku_id.isna().any() or not links.menu_sku_id.astype(str).str.strip().isin(menus).all(): blockers.append("UNKNOWN_CONTEXT_MENU_SKU:" + items)
            # An item known earlier than an unannounced definition cannot make
            # that future plan available. Exclude with an explicit count.
            before = len(tables[items])
            tables[items] = tables[items][tables[items].promotion_id.astype(str).str.strip().isin(set(tables[definitions].promotion_id.astype(str).str.strip()))].copy()
            reports[items]["rowsExcludedUnannouncedDefinition"] = before - len(tables[items])
    if mode not in {"offline_colab", "live"}: raise InferenceError("EXPLICIT_CONTEXT_MODE_REQUIRED")
    return tables, {"mode": mode, "tables": reports, "blockers": sorted(set(blockers)), "requiredHistoryStart": required_history_start(tables, as_of, horizon), "offlineCoercionsAreNotLiveRules": True}


def training_period(info, history):
    weeks = pd.DatetimeIndex(sorted(history.week_start.unique()))
    index = int(len(weeks) * 0.8)  # Data Prep cell 15, no training executed.
    holdout = pd.Timestamp(info["holdout_start"])
    if index < 1 or weeks[index] != holdout:
        raise InferenceError("TRAINING_DATASET_HOLDOUT_METADATA_MISMATCH")
    return {"trainingLastWeekStart": weeks[index - 1].date().isoformat(),
            "trainingDataThrough": (weeks[index - 1] + pd.Timedelta(days=6)).date().isoformat(),
            "holdoutStart": holdout.date().isoformat(), "trainingRowsDerived": int(history.week_start.isin(weeks[:index]).sum()),
            "evidence": "Source Notebook export cell 19 + prepared weekly data + approved model_info.json; not an independently signed training manifest",
            "dataAvailabilityDate": None, "sourceKnownOnVerified": False}


def validate_live_preparation(payload, info, history, tables):
    audit = payload.get("dataPreparation")
    if not isinstance(audit, dict) or audit.get("mode") != "live" or audit.get("dataSource") != "supabase" or audit.get("quantityMeaning") != "team-confirmed-net-nonnegative" or not audit.get("rulesReference"):
        raise InferenceError("LIVE_BUSINESS_RULES_NOT_VERIFIED")
    as_of = pd.Timestamp(payload["dataAsOfDate"])
    # The approved artifact's Notebook trains before this holdout. Never accept
    # a caller's invented earlier training cutoff for the same artifact hash.
    derived = pd.Timestamp(info["holdout_start"]) - pd.Timedelta(days=1)
    if as_of < derived:
        raise InferenceError("ARTIFACT_TRAINING_PERIOD_AFTER_LIVE_ASOF")
    if as_of.date() > datetime.now(ZoneInfo("Asia/Bangkok")).date():
        raise InferenceError("FUTURE_LIVE_ASOF")
    if audit.get("trainingDataThrough") != derived.date().isoformat() or not audit.get("trainingReference"):
        raise InferenceError("ARTIFACT_TRAINING_CUTOFF_EVIDENCE_MISMATCH")
    available = audit.get("dataAvailabilityDate")
    if not available or pd.Timestamp(available).normalize() > as_of:
        raise InferenceError("DATA_AVAILABILITY_AFTER_LIVE_ASOF")
    filtered, report = audit_contexts(tables, as_of=payload["dataAsOfDate"], horizon=payload["horizonWeeks"], mode="live", known_on_columns=audit.get("knownOnColumns"), reference=audit.get("contextReference"))
    if report["blockers"]: raise InferenceError("LIVE_CONTEXT_VALIDATION_FAILED")
    required = pd.Timestamp(report["requiredHistoryStart"])
    # Completeness is per intended menu, not merely the global minimum date.
    wanted = pd.date_range(required, as_of - pd.Timedelta(days=6), freq="W-MON")
    for sku in filtered["menu"].sku_id:
        observed = pd.DatetimeIndex(history.loc[history.sku_id == str(sku).strip(), "week_start"])
        if not wanted.isin(observed).all(): raise InferenceError("CONTEXT_DEPENDENT_HISTORY_INCOMPLETE")
    return filtered, report


def compare_columns(actual, expected, columns, *, tolerance=1e-9):
    keys = ["week_start", "sku_id"]
    joined = actual.merge(expected, on=keys, how="outer", suffixes=("_actual", "_expected"), validate="one_to_one", indicator=True)
    key_mismatch = int(joined._merge.ne("both").sum())
    matched = joined[joined._merge.eq("both")]
    reports = []
    for name in columns:
        if name in keys:
            reports.append({"column": name, "compared": len(matched), "mismatches": key_mismatch, "maxAbsoluteError": 0.0})
            continue
        left = matched[name + "_actual"].to_numpy(float)
        right = matched[name + "_expected"].to_numpy(float)
        equal = np.isclose(left, right, rtol=0, atol=tolerance, equal_nan=True)
        finite = np.isfinite(left) & np.isfinite(right)
        reports.append({"column": name, "compared": len(matched), "mismatches": int((~equal).sum()), "nanActual": int(np.isnan(left).sum()), "nanExpected": int(np.isnan(right).sum()), "maxAbsoluteError": float(np.abs(left[finite] - right[finite]).max()) if finite.any() else 0.0,
                        "differenceExamples": [{"weekStart": row.week_start.date().isoformat(), "menuSkuId": row.sku_id, "actual": None if pd.isna(a) else float(a), "expected": None if pd.isna(b) else float(b)} for row, a, b in list(zip(matched.loc[~equal, keys].itertuples(index=False), left[~equal], right[~equal]))[:5]]})
    return {"passed": key_mismatch == 0 and all(row["mismatches"] == 0 for row in reports), "keyMismatches": key_mismatch, "rows": len(matched), "tolerance": tolerance, "columns": reports}
