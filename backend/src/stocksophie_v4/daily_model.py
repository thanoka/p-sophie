"""Daily database forecast V1. Preparation and fitting run on the app server.

The existing weekly reference artifact and notebook remain unchanged.
"""
from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo
import numpy as np
import pandas as pd
from lightgbm import LGBMRegressor

from .artifacts import InferenceError

TIMEZONE = "Asia/Bangkok"
FEATURES = ["sku_code", "weekday", "month", "day_of_year", "lag_1", "lag_7", "lag_14", "lag_28", "mean_7", "mean_28"]


def prepare_daily_sales(rows, as_of, *, no_cancellations_confirmed=False):
    if not no_cancellations_confirmed:
        raise InferenceError("POS_CANCELLATION_RULE_REQUIRED")
    end = pd.Timestamp(as_of)
    if end.strftime("%Y-%m-%d") != as_of or end.tzinfo is not None:
        raise InferenceError("DATE_ONLY_CUTOFF_REQUIRED")
    frame = pd.DataFrame(rows)
    if frame.empty or not {"Order_DateTime", "Menu_SKU_ID", "Quantity"}.issubset(frame):
        raise InferenceError("POS_HISTORY_REQUIRED")
    # The inspected DB column is timestamptz: reject timestamps without offsets.
    values = frame.Order_DateTime.astype(str)
    if not values.str.contains(r"(?:Z|[+-]\d{2}:?\d{2})$", regex=True).all():
        raise InferenceError("POS_TIMEZONE_OFFSET_REQUIRED")
    timestamps = pd.to_datetime(values, utc=True, errors="coerce")
    if timestamps.isna().any():
        raise InferenceError("INVALID_POS_TIMESTAMP")
    frame["date"] = timestamps.dt.tz_convert(TIMEZONE).dt.tz_localize(None).dt.normalize()
    future = frame.date > end
    frame = frame.loc[~future].copy()
    if frame.empty:
        raise InferenceError("NO_SALES_BEFORE_CUTOFF")
    frame["sku_id"] = frame.Menu_SKU_ID.astype("string").str.strip()
    if frame.sku_id.isna().any() or frame.sku_id.eq("").any():
        raise InferenceError("MISSING_POS_MENU_SKU")
    quantities = pd.to_numeric(frame.Quantity, errors="coerce")
    if frame.Quantity.map(lambda value: isinstance(value, (bool, np.bool_))).any() or not np.isfinite(quantities).all() or (quantities < 0).any():
        raise InferenceError("INVALID_OR_REFUND_QUANTITY_REQUIRES_REVIEW")
    frame["quantity"] = quantities.astype(float)
    daily = frame.groupby(["date", "sku_id"], as_index=False).quantity.sum().sort_values(["date", "sku_id"])
    # Missing SKU-days remain unknown. No invented zero sales or deduplication.
    return daily, {"rowsRead": len(rows), "rowsIncluded": len(frame), "futureRowsExcluded": int(future.sum()),
                   "firstSalesDate": daily.date.min().strftime("%Y-%m-%d"), "lastSalesDate": daily.date.max().strftime("%Y-%m-%d"),
                   "noCancellationsOrRefunds": True, "missingDaysFilledWithZero": False}


def daily_features(history, dates, codes):
    matrix = history.pivot(index="date", columns="sku_id", values="quantity")
    end = max(pd.Timestamp(day) for day in dates)
    matrix = matrix.reindex(pd.date_range(history.date.min(), end, freq="D"))
    data = []
    selected = pd.DatetimeIndex(dates)
    for sku, code in codes.items():
        series = matrix[sku] if sku in matrix else pd.Series(np.nan, index=matrix.index)
        frame = pd.DataFrame({"date": matrix.index, "sku_id": sku, "sku_code": code,
                              "weekday": matrix.index.dayofweek, "month": matrix.index.month,
                              "day_of_year": matrix.index.dayofyear}, index=matrix.index)
        for lag in [1, 7, 14, 28]:
            frame[f"lag_{lag}"] = series.shift(lag)
        for window in [7, 28]:
            frame[f"mean_{window}"] = series.shift(1).rolling(window, min_periods=1).mean()
        data.append(frame.loc[frame.index.isin(selected)].reset_index(drop=True))
    return pd.concat(data, ignore_index=True).sort_values(["date", "sku_code"]).reset_index(drop=True)


def estimator():
    return LGBMRegressor(objective="regression", n_estimators=180, learning_rate=0.05,
                         num_leaves=15, min_child_samples=20, random_state=42,
                         n_jobs=2, verbosity=-1, deterministic=True, force_col_wise=True)


def predict_days(model, history, codes, start, days):
    working, predictions = history.copy(), []
    for day in pd.date_range(start, periods=days, freq="D"):
        features = daily_features(working, [day], codes)
        quantities = np.maximum(np.expm1(np.clip(model.predict(features[FEATURES]), -20, 20)), 0)
        if not np.isfinite(quantities).all():
            raise InferenceError("INVALID_DAILY_PREDICTION")
        future = features[["date", "sku_id"]].copy()
        future["quantity"] = quantities
        predictions.append(future)
        working = pd.concat([working, future], ignore_index=True)
    return pd.concat(predictions, ignore_index=True)


def train_daily_forecast(rows, as_of, horizon, *, no_cancellations_confirmed=False):
    if type(horizon) is not int or not 1 <= horizon <= 56:
        raise InferenceError("DAILY_HORIZON_1_TO_56_REQUIRED")
    if pd.Timestamp(as_of).date() > datetime.now(ZoneInfo(TIMEZONE)).date():
        raise InferenceError("FUTURE_TRAINING_CUTOFF")
    history, audit = prepare_daily_sales(rows, as_of, no_cancellations_confirmed=no_cancellations_confirmed)
    if history.date.max() != pd.Timestamp(as_of):
        raise InferenceError("SALES_CUTOFF_NOT_AVAILABLE")
    if history.date.nunique() < 56:
        raise InferenceError("AT_LEAST_56_OBSERVED_SALES_DAYS_REQUIRED")
    codes = {sku: index for index, sku in enumerate(sorted(history.sku_id.unique()))}
    features = daily_features(history, sorted(history.date.unique()), codes)
    training = features.merge(history, on=["date", "sku_id"], how="inner")
    # Exclude initial lag warm-up, not the latest partial calendar week.
    training = training[training.date >= history.date.min() + pd.Timedelta(days=28)]
    validation_start = pd.Timestamp(as_of) - pd.Timedelta(days=6)
    fit = training[training.date < validation_start]
    if fit.date.nunique() < 21:
        raise InferenceError("INSUFFICIENT_DAILY_TRAINING_HISTORY")
    model = estimator()
    model.fit(fit[FEATURES], np.log1p(fit.quantity))
    past = history[history.date < validation_start]
    validation = predict_days(model, past, codes, validation_start, 7).merge(
        history, on=["date", "sku_id"], suffixes=("_predicted", "_actual"))
    absolute = np.abs(validation.quantity_predicted - validation.quantity_actual)
    baseline = history.copy()
    baseline["date"] += pd.Timedelta(days=7)
    compared = validation.merge(baseline, on=["date", "sku_id"], how="inner")
    model.fit(training[FEATURES], np.log1p(training.quantity))
    start = pd.Timestamp(as_of) + pd.Timedelta(days=1)
    predictions = predict_days(model, history, codes, start, horizon)
    metrics = {"from": validation_start.strftime("%Y-%m-%d"), "through": as_of, "rows": len(validation),
               "mae": float(absolute.mean()), "wape": float(absolute.sum() / validation.quantity_actual.sum()) if validation.quantity_actual.sum() > 0 else None,
               "seasonalBaselineMae": float(np.abs(compared.quantity - compared.quantity_actual).mean()) if len(compared) else None,
               "modelMaeOnBaselineRows": float(np.abs(compared.quantity_predicted - compared.quantity_actual).mean()) if len(compared) else None}
    output = {"schemaVersion": "daily-1", "source": "database", "status": "ready", "modelType": "LightGBM daily log1p",
              "asOfDate": as_of, "from": start.strftime("%Y-%m-%d"), "to": predictions.date.max().strftime("%Y-%m-%d"),
              "horizonDays": horizon, "menuCount": len(codes), "audit": audit, "validation": metrics,
              "trainingRows": len(training), "trainingThrough": as_of,
              "predictions": [{"date": row.date.strftime("%Y-%m-%d"), "menuSkuId": row.sku_id, "quantity": float(row.quantity)} for row in predictions.itertuples()],
              "warnings": ["Missing SKU-days remain unknown; no zero sales are invented.", "No cancellations or refunds assumed under owner confirmation.", "Forecast uses sales calendar and lag features; promotion and festival effects are not yet included."]}
    return output, model, codes
