"""Bind the copied Notebook feature builder to request-local input tables."""
from __future__ import annotations

from contextlib import redirect_stdout
from io import BytesIO, StringIO
from numbers import Real
import re
from types import FunctionType
from zipfile import ZipFile

import numpy as np
import pandas as pd

from .artifacts import InferenceError, PREPARED_SHA256, checked_bytes
from .notebook_features import build_weekly_features

CONTEXT_TABLES = ("promotion", "promotion_items", "promotion_archive", "promo_archive_items", "festival_calendar", "menu")
CONTEXT_COLUMNS = {
    "promotion": {"promotion_id", "start_date", "end_date", "type", "discount_rate", "fixed_discount_usd"},
    "promotion_items": {"promotion_id", "menu_sku_id"},
    "promotion_archive": {"promotion_id", "start_date", "expired_date", "promotion_type", "discount_value"},
    "promo_archive_items": {"promotion_id", "menu_sku_id"},
    "festival_calendar": {"start", "end", "type"}, "menu": {"sku_id"},
}


def validate_history(history: pd.DataFrame, as_of: str | None = None) -> pd.DataFrame:
    if not {"week_start", "sku_id", "target_qty"}.issubset(history.columns) or history.empty or len(history) > 25_000:
        raise InferenceError("BOUNDED_WEEKLY_HISTORY_REQUIRED")
    frame = history[["week_start", "sku_id", "target_qty"]].copy()
    if frame.sku_id.isna().any():
        raise InferenceError("INVALID_HISTORY_SKU")
    frame["sku_id"] = frame.sku_id.astype(str).str.strip()
    if not frame.target_qty.map(lambda value: isinstance(value, Real) and not isinstance(value, (bool, np.bool_))).all():
        raise InferenceError("NUMERIC_WEEKLY_QUANTITY_REQUIRED")
    try:
        frame["week_start"] = pd.to_datetime(frame.week_start, errors="raise")
        frame["target_qty"] = pd.to_numeric(frame.target_qty, errors="raise")
    except (ValueError, TypeError, OverflowError):
        raise InferenceError("INVALID_HISTORY_DATE_OR_QUANTITY") from None
    if frame.week_start.dt.tz is not None or (frame.week_start != frame.week_start.dt.normalize()).any() or (frame.week_start.dt.dayofweek != 0).any():
        raise InferenceError("MONDAY_DATE_ONLY_HISTORY_REQUIRED")
    if not frame.sku_id.str.fullmatch(r"SKU-[AM]-[A-Z0-9]+(?:-[A-Z0-9]+)*").all() or frame.duplicated(["week_start", "sku_id"]).any():
        raise InferenceError("INVALID_OR_DUPLICATE_HISTORY_SKU_WEEK")
    if not np.isfinite(frame.target_qty.to_numpy(dtype=float)).all() or (frame.target_qty < 0).any():
        raise InferenceError("INVALID_WEEKLY_QUANTITY")
    if as_of is not None and (frame.week_start + pd.Timedelta(days=6) > pd.Timestamp(as_of)).any():
        raise InferenceError("FUTURE_HISTORY_LEAKAGE")
    return frame.sort_values(["week_start", "sku_id"]).reset_index(drop=True)


def validate_contexts(tables: dict[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
    if set(tables) != set(CONTEXT_TABLES):
        raise InferenceError("SIX_RAW_CONTEXT_TABLES_REQUIRED")
    for name, required in CONTEXT_COLUMNS.items():
        if len(tables[name]) > 10_000 or not required.issubset(tables[name].columns):
            raise InferenceError("CONTEXT_SCHEMA_MISMATCH:" + name)
    if tables["menu"].empty or tables["menu"].sku_id.isna().any() or tables["menu"].sku_id.astype(str).str.strip().duplicated().any():
        raise InferenceError("UNIQUE_MENU_CATALOG_REQUIRED")
    return {name: table.copy() for name, table in tables.items()}


def load_reference_data(assets_dir):
    data = checked_bytes(assets_dir / "stocksophie_prepared_v4.zip", PREPARED_SHA256)
    with ZipFile(BytesIO(data)) as archive:
        history = pd.read_csv(archive.open("weekly_sales_dataset.csv"), parse_dates=["week_start"])
        tables = {}
        for name in CONTEXT_TABLES:
            matches = [path for path in archive.namelist() if re.search(r"/\d+_" + re.escape(name) + r"\.csv$", path, re.I)]
            if len(matches) != 1 or archive.getinfo(matches[0]).file_size > 5_000_000:
                raise InferenceError("REFERENCE_CONTEXT_MISSING_OR_OVERSIZED")
            tables[name] = pd.read_csv(archive.open(matches[0]), low_memory=False)
    return validate_history(history), validate_contexts(tables)


def feature_builder(history: pd.DataFrame, tables: dict[str, pd.DataFrame], feature_names: list[str]):
    bound_tables = validate_contexts(tables)

    def load_sheet(name):
        return bound_tables[name].copy()

    # No Notebook exec/eval: bind the static vendored function's code object to
    # per-request globals. Parallel requests cannot share or replace each other's history.
    namespace = {"__builtins__": __builtins__, "pd": pd, "weekly_history": history.copy(), "FEATURES": list(feature_names), "sheet_names": list(CONTEXT_TABLES), "load_sheet": load_sheet}
    original = FunctionType(build_weekly_features.__code__, namespace, build_weekly_features.__name__)

    def build(rows):
        with redirect_stdout(StringIO()):
            result = original(rows)
        missing = [name for name in feature_names if name not in result.columns]
        if missing or len(feature_names) != 50 or len(set(feature_names)) != 50:
            raise InferenceError("MISSING_OR_DUPLICATE_MODEL_FEATURES")
        numeric = result[[name for name in feature_names if name != "sku_id"]].to_numpy(dtype=float)
        # Notebook NaNs are retained for the trained Pipeline's imputer, never zero-filled.
        if np.isinf(numeric).any():
            raise InferenceError("INFINITE_MODEL_FEATURE")
        return result

    return build
