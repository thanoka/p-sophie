"""Cutoff-limited Colab parity audit and schema proposal. No database or training side effects.
The archived workbook is explicit offline evidence, never authenticated Live source data.
"""
from __future__ import annotations
from hashlib import sha256
from io import BytesIO
import ast
import json
from pathlib import Path
from zipfile import ZipFile
import pandas as pd
from .artifacts import PREPARED_SHA256, MODEL_ZIP_SHA256, MODEL_SHA256, NOTEBOOK_SHA256, checked_bytes, InferenceError
from .cleaning import prepare_pos
from .cleaning_audit import PREP_NOTEBOOK_SHA
from .features import load_reference_data, feature_builder
from .preparation import audit_contexts, compare_columns

SOURCE_CUTOFF = "2026-11-23"
WEEKLY_THROUGH = "2026-11-22"

def colab_schedule(weeks, notebook):
    """Notebook cell 15 schedule, with its original minimum-history refusal intact."""
    checked_bytes(notebook, PREP_NOTEBOOK_SHA)
    source = "".join(json.loads(notebook.read_text(encoding="utf8"))["cells"][15]["source"])
    settings = {}
    for node in ast.parse(source).body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name) and isinstance(node.value, ast.Constant):
            settings[node.targets[0].id] = node.value.value
    if [settings.get(k) for k in ["HOLDOUT_FRACTION", "WINDOW", "N_FOLDS"]] != [.20, 12, 4]:
        raise InferenceError("NOTEBOOK_SCHEDULE_CHANGED")
    weeks = pd.DatetimeIndex(sorted(pd.to_datetime(weeks).unique()))
    if len(weeks) == 0 or any(weeks.dayofweek != 0) or not weeks.equals(pd.date_range(weeks[0], weeks[-1], freq="W-MON")):
        raise InferenceError("CONTIGUOUS_MONDAY_WEEKS_REQUIRED")
    holdout = int(len(weeks) * (1 - settings["HOLDOUT_FRACTION"]))
    first = holdout - settings["N_FOLDS"] * settings["WINDOW"]
    return {"weeks": len(weeks), "folds": 4, "validationWeeksPerFold": 12, "holdoutWeeks": len(weeks) - holdout,
            "firstTrainingWeeks": first, "minimumTrainingWeeks": 52,
            "eligible": first >= 52, "holdoutStart": weeks[holdout].date().isoformat(),
            "blockers": [] if first >= 52 else ["COLAB_4X12_FOLDS_REQUIRE_AT_LEAST_52_INITIAL_TRAIN_WEEKS"]}

def cutoff_audit(assets: Path):
    checked_bytes(assets / "StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb", NOTEBOOK_SHA256)
    archive_bytes = checked_bytes(assets / "stocksophie_prepared_v4.zip", PREPARED_SHA256)
    model_bytes = checked_bytes(assets / "stocksophie_v4_loss_tuning.zip", MODEL_ZIP_SHA256)
    with ZipFile(BytesIO(model_bytes)) as archive:
        info = json.loads(archive.read("model_info.json"))
    _, contexts = load_reference_data(assets)
    with ZipFile(BytesIO(archive_bytes)) as archive:
        raw = pd.read_csv(archive.open("sheets/02_pos.csv"), dtype=object, keep_default_na=False)
        golden = pd.read_csv(archive.open("weekly_sales_dataset.csv"), parse_dates=["week_start"])
    prepared = prepare_pos(raw, as_of=SOURCE_CUTOFF, today=SOURCE_CUTOFF, menu_ids=set(contexts["menu"].sku_id))
    weekly = prepared["weekly"]
    if weekly.empty or (weekly.week_start + pd.Timedelta(days=6) > pd.Timestamp(WEEKLY_THROUGH)).any():
        raise InferenceError("COMPLETE_CUTOFF_WEEK_REQUIRED")
    golden = golden[golden.week_start + pd.Timedelta(days=6) <= pd.Timestamp(WEEKLY_THROUGH)].copy()
    weekly_parity = compare_columns(weekly, golden[["week_start", "sku_id", "target_qty"]], ["target_qty"], tolerance=1e-9)
    features = feature_builder(weekly, contexts, info["feature_columns"])(weekly)
    parity = compare_columns(features, golden, info["feature_columns"], tolerance=1e-9)
    _, context_report = audit_contexts(contexts, as_of=WEEKLY_THROUGH, horizon=8, mode="live")
    schedule = colab_schedule(weekly.week_start, assets / "StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward.ipynb")
    blockers = ["AUTHENTICATED_SUPABASE_IMMUTABLE_SOURCE_EXPORT_REQUIRED", "SOURCE_SCHEMA_AND_UNIQUE_LINE_KEY_REQUIRED",
                "TEAM_CONFIRMED_CANCEL_REFUND_TARGET_AND_COVERAGE_REQUIRED", "POINT_IN_TIME_KNOWN_ON_PER_VALIDATION_ORIGIN_REQUIRED",
                "SOURCE_AVAILABILITY_AND_ACTIVE_MENU_HISTORY_REQUIRED", "PREPARED_TABLE_CATALOG_AND_ROLE_BINDINGS_REQUIRED"]
    blockers += schedule["blockers"] + context_report["blockers"]
    if not weekly_parity["passed"]: blockers.append("WEEKLY_PARITY_FAILED")
    if not parity["passed"]: blockers.append("FEATURE_PARITY_FAILED")
    report = {"schemaVersion": "1.0.0", "mode": "offline_colab_cutoff_audit", "source": "approved_colab_archive_not_supabase_export",
              "sourceCutoff": SOURCE_CUTOFF, "timezone": "Asia/Bangkok", "trainingWeeksThrough": WEEKLY_THROUGH,
              "dataAvailabilityVerified": False, "sourceHashes": {"preparedArchive": sha256(archive_bytes).hexdigest(), "dataPrepNotebook": PREP_NOTEBOOK_SHA, "featureNotebook": NOTEBOOK_SHA256},
              "dataQuality": prepared["report"], "weeklyParity": weekly_parity, "featureParity": parity,
              "featureOrder": info["feature_columns"], "contextReadiness": context_report, "walkForward": schedule,
              "trainingExecuted": False, "artifactCreated": False, "liveEnabled": False, "trainingReady": False, "pipelineStatus": "blocked", "metrics": None, "baselineComparison": None,
              "modelProvenance": {"newArtifact": None, "referenceArtifactSHA256": MODEL_SHA256, "referenceTrainingThrough": "2027-05-23", "referenceUsedForTraining": False},
              "blockers": sorted(set(blockers)), "adviceReadiness": "Inventory/BOM/unit conversion/pending PO/pack evidence is separate; no order creation",
              "integration": "Use existing ForecastV4Run and model-version hash adapter after candidate validation; do not register with V4 pinned loader automatically"}
    return report, weekly, features

# New namespace is private by default; no grants, source-table changes, RLS changes or execution.
ROLE_COLUMNS = {
    "pipeline_runs": "run_id uuid primary key, pipeline_version text not null, mode text not null check (mode in ('demo','simulation','live')), source_cutoff date not null, weekly_through date not null check (extract(isodow from weekly_through)=7 and weekly_through<=source_cutoff), source_manifest jsonb not null, feature_order jsonb not null check (jsonb_typeof(feature_order)='array' and jsonb_array_length(feature_order)=50), status text not null check (status in ('blocked','prepared','validated','trained')), metrics jsonb",
    "cleaned_pos": "run_id uuid not null references stocksophie_ml.pipeline_runs(run_id), source_row_key text not null, sold_at timestamptz not null, menu_sku_id text not null, raw_quantity double precision, net_quantity double precision, excluded_reason text, primary key(run_id,source_row_key)",
    "weekly_sales": "run_id uuid not null references stocksophie_ml.pipeline_runs(run_id), week_start date not null check (extract(isodow from week_start)=1), menu_sku_id text not null, quantity double precision not null check (quantity>=0 and quantity<'Infinity'::double precision), primary key(run_id,week_start,menu_sku_id)",
    "feature_matrix": "run_id uuid not null references stocksophie_ml.pipeline_runs(run_id), week_start date not null, menu_sku_id text not null, known_as_of timestamptz not null, feature_values jsonb not null check (jsonb_typeof(feature_values)='array' and jsonb_array_length(feature_values)=50), primary key(run_id,week_start,menu_sku_id)",
    "forecast_outputs": "run_id uuid not null references stocksophie_ml.pipeline_runs(run_id), forecast_run_id text not null, model_version text not null, week_start date not null, menu_sku_id text not null, horizon integer not null check (horizon between 1 and 8), quantity double precision not null check (quantity>=0 and quantity<'Infinity'::double precision), contract jsonb not null, primary key(run_id,forecast_run_id,week_start,menu_sku_id)"
}

def propose_sql(catalog):
    """Review-only DDL after an authorized catalog export and explicit role reconciliation.
    Never connects, executes SQL, replaces a table, grants access or changes RLS.
    Existing equivalents must be bound by the reviewer rather than guessed by name.
    """
    if not isinstance(catalog, dict) or not catalog.get("exportReference") or catalog.get("reviewedAllPreparedTables") is not True:
        raise InferenceError("AUTHORIZED_SCHEMA_AUDIT_REQUIRED")
    bindings = catalog.get("roleBindings", {})
    if set(bindings) != set(ROLE_COLUMNS) or not isinstance(catalog.get("tables"), dict):
        raise InferenceError("EXISTING_PREPARED_ROLES_MUST_BE_RECONCILED")
    missing = [role for role in ROLE_COLUMNS if bindings[role] is None]
    # Run lineage FK must not be split across a new and an unreviewed existing registry.
    if missing and bindings["pipeline_runs"] not in [None, "stocksophie_ml.pipeline_runs"]:
        raise InferenceError("EXISTING_RUN_REGISTRY_FK_MAPPING_REQUIRED")
    for role, binding in bindings.items():
        if binding is not None:
            columns = catalog["tables"].get(binding)
            required = {
                "pipeline_runs": {"run_id", "pipeline_version", "source_cutoff", "weekly_through", "source_manifest", "feature_order", "status", "mode", "metrics"},
                "cleaned_pos": {"run_id", "source_row_key", "sold_at", "menu_sku_id", "raw_quantity", "net_quantity", "excluded_reason"},
                "weekly_sales": {"run_id", "week_start", "menu_sku_id", "quantity"},
                "feature_matrix": {"run_id", "week_start", "menu_sku_id", "known_as_of", "feature_values"},
                "forecast_outputs": {"run_id", "forecast_run_id", "model_version", "week_start", "menu_sku_id", "horizon", "quantity", "contract"}
            }[role]
            if role not in catalog.get("verifiedContractRoles", []) or not isinstance(columns, list) or not required.issubset(columns):
                raise InferenceError("EXISTING_PREPARED_TABLE_CONTRACT_REVIEW_REQUIRED")
        elif "stocksophie_ml." + role in catalog["tables"]:
            raise InferenceError("EXISTING_TABLE_WOULD_BE_DUPLICATED")
    if not missing: return "-- Existing prepared tables cover every role; no DDL proposed.\n"
    sql = ["-- REVIEW ONLY. Owner approval required. Never automatically executed.",
           "-- Private namespace; no API grants or source/Auth/RLS changes.", "BEGIN;", "CREATE SCHEMA IF NOT EXISTS stocksophie_ml;"]
    for role in ROLE_COLUMNS:
        if role in missing: sql.append(f"CREATE TABLE stocksophie_ml.{role} ({ROLE_COLUMNS[role]});")
    return "\n".join(sql + ["COMMIT;", ""])
