"""Prediction-only recursive loop adapted from Notebook cell 6. Never calls fit."""
from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo
import json
import re

import numpy as np
import pandas as pd

from .artifacts import InferenceError, MODEL_VERSION
from .features import CONTEXT_COLUMNS, CONTEXT_TABLES, feature_builder, validate_contexts, validate_history


def inverse_target(prediction, transform: str):
    values = np.asarray(prediction, dtype=float)
    if transform != "log1p" or not np.isfinite(values).all():
        raise InferenceError("INVALID_TARGET_TRANSFORM_OR_PREDICTION")
    result = np.maximum(np.expm1(np.clip(values, -20, 20)), 0)
    if not np.isfinite(result).all():
        raise InferenceError("INVALID_MODEL_OUTPUT")
    return result


def validate_model_input(payload: dict, info: dict):
    if not isinstance(payload, dict) or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,120}", payload.get("runId", "")):
        raise InferenceError("INVALID_RUN_ID")
    if payload.get("modelVersion") != MODEL_VERSION or payload.get("featureColumns") != info["feature_columns"]:
        raise InferenceError("MODEL_VERSION_OR_FEATURE_ORDER_MISMATCH")
    weeks = payload.get("horizonWeeks")
    if type(weeks) is not int or not 1 <= weeks <= 8:
        raise InferenceError("HORIZON_MUST_BE_1_TO_8")
    as_of = payload.get("dataAsOfDate")
    if not isinstance(as_of, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", as_of) or pd.Timestamp(as_of).dayofweek != 6:
        raise InferenceError("SUNDAY_ASOF_REQUIRED")
    history = validate_history(pd.DataFrame(payload.get("historyWeekly", [])), as_of)
    contexts = payload.get("contextTables")
    if not isinstance(contexts, dict) or set(contexts) != set(CONTEXT_TABLES):
        raise InferenceError("SIX_RAW_CONTEXT_TABLES_REQUIRED")
    # JSON [] conveys no headers. Required columns preserve an explicitly empty
    # source schema; event completeness/known-on still must be audited upstream.
    tables = {name: pd.DataFrame(rows, columns=None if rows else sorted(CONTEXT_COLUMNS[name])) for name, rows in contexts.items() if isinstance(rows, list)}
    return history, validate_contexts(tables)


def forecast(model, info: dict, history: pd.DataFrame, tables: dict[str, pd.DataFrame], horizon: int, *, as_of: str | None = None, progress=None):
    if type(horizon) is not int or not 1 <= horizon <= 8:
        raise InferenceError("HORIZON_MUST_BE_1_TO_8")
    history = validate_history(history, as_of)
    as_of_day = pd.Timestamp(as_of) if as_of else history.week_start.max().normalize() + pd.Timedelta(days=6)
    if as_of_day.dayofweek != 6 or as_of_day != history.week_start.max().normalize() + pd.Timedelta(days=6):
        raise InferenceError("ASOF_AND_LAST_OBSERVED_WEEK_MISMATCH")
    build = feature_builder(history, tables, info["feature_columns"])
    menu = tables["menu"].copy()
    menu["sku_id"] = menu.sku_id.astype(str).str.strip()
    for column in ["available_from", "available_through"]:
        if column in menu.columns:
            menu[column] = pd.to_datetime(menu[column], errors="raise")
    known_skus = sorted(set(history.sku_id) & set(menu.sku_id))
    if not known_skus:
        raise InferenceError("NO_MATCHING_SOURCE_MENU_SKUS")
    rows, predictions = history.copy(), []
    for step in range(1, horizon + 1):
        target_week = as_of_day + pd.Timedelta(days=1, weeks=step - 1)
        active = menu[menu.sku_id.isin(known_skus)].copy()
        if "available_from" in active.columns:
            active = active[active.available_from.isna() | (active.available_from <= target_week + pd.Timedelta(days=6))]
        if "available_through" in active.columns:
            active = active[active.available_through.isna() | (active.available_through >= target_week)]
        if active.empty:
            raise InferenceError("NO_ACTIVE_MENUS_IN_FORECAST_WEEK")
        upcoming = pd.DataFrame({"week_start": target_week, "sku_id": active.sku_id.to_list(), "target_qty": np.nan})
        combined = pd.concat([rows, upcoming], ignore_index=True)
        frame = build(combined)
        future = frame[frame.week_start == target_week].copy().sort_values("sku_id")
        if len(future) != len(upcoming) or future.sku_id.duplicated().any():
            raise InferenceError("INCOMPLETE_FORECAST_SCOPE")
        ordered = future[info["feature_columns"]]
        if list(ordered.columns) != list(model.feature_names_in_) or ordered.shape[1] != 50:
            raise InferenceError("FEATURE_ORDER_MISMATCH_AT_PREDICT")
        prediction = inverse_target(model.predict(ordered), info["target_transform"])
        if prediction.shape != (len(future),):
            raise InferenceError("MODEL_OUTPUT_SHAPE_MISMATCH")
        future["forecast_qty"], future["horizon_wk"] = prediction, step
        predictions.append(future[["week_start", "sku_id", "horizon_wk", "forecast_qty", "promo_v4_active_count", "festival_v3_flag"]].rename(columns={"sku_id": "menu_id"}))
        # Append unrounded model quantities, exactly as in the original recursion.
        rows = pd.concat([rows, pd.DataFrame({"week_start": future.week_start, "sku_id": future.sku_id, "target_qty": prediction})], ignore_index=True)
        if progress:
            progress(step, len(future))
    output = pd.concat(predictions, ignore_index=True)
    output["forecast_qty"] = output.forecast_qty.round(3)
    return output, as_of_day


def envelope(frame, as_of, horizon: int, run_id: str, origin: str, versions: dict):
    if origin not in {"historical_simulation", "validated_live"}:
        raise InferenceError("EXPLICIT_SOURCE_ORIGIN_REQUIRED")
    if origin == "validated_live" and as_of.date() > datetime.now(ZoneInfo("Asia/Bangkok")).date():
        raise InferenceError("FUTURE_DATASET_CANNOT_BE_LIVE")
    first = as_of + pd.Timedelta(days=1)
    csv = frame.to_csv(index=False, date_format="%Y-%m-%d", lineterminator="\n")
    manifest = {"model_variant": "Log_L2", "model_artifact_version": MODEL_VERSION, "target_transform": "log1p", "forecast_method": "Recursive multi-week forecast (week 1 uses observed history; future weeks use prior predictions)", "forecast_weeks": horizon, "last_observed_week": (as_of - pd.Timedelta(days=6)).date().isoformat(), "stock_as_of_date": as_of.date().isoformat(), "first_forecast_week": first.date().isoformat(), "forecast_end_date": (first + pd.Timedelta(weeks=horizon) - pd.Timedelta(days=1)).date().isoformat()}
    return {"execution": "local_lightgbm_v4", "origin": origin, "runId": run_id, "modelVersion": MODEL_VERSION, "runtime": versions, "manifest": manifest, "skuCatalog": {str(sku): {"unit": "units"} for sku in sorted(frame.menu_id.unique())}, "csv": csv, "rowCount": len(frame), "modelTrainingPerformed": False}
