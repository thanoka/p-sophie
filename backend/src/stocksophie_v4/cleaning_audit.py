"""Read-only source-to-weekly/feature audit. Never executes Notebook cells."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZipFile

import pandas as pd

from .artifacts import PREPARED_SHA256, NOTEBOOK_SHA256, REFERENCE_SHA256, checked_bytes, load_model
from .cleaning import prepare_pos
from .features import load_reference_data, feature_builder
from .preparation import compare_columns, training_period, audit_contexts
from .xlsx_source import read_sheet
from .inference import forecast

PREP_NOTEBOOK_SHA = "a68755e0103a2dafc2ffc8d52e042e6657c08e70ea4697b1841d6eacadfeb3a2"


def audit(assets: Path, output: Path):
    # Verify source files before any comparison, never mutate them.
    checked_bytes(assets / "StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward.ipynb", PREP_NOTEBOOK_SHA)
    checked_bytes(assets / "StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb", NOTEBOOK_SHA256)
    model, info, versions = load_model(assets)
    history, contexts = load_reference_data(assets)
    data = checked_bytes(assets / "stocksophie_prepared_v4.zip", PREPARED_SHA256)
    with ZipFile(BytesIO(data)) as archive:
        expected = pd.read_csv(archive.open("weekly_sales_dataset.csv"), parse_dates=["week_start"])
        source = pd.read_csv(archive.open("sheets/02_pos.csv"), dtype=object, keep_default_na=False)
        index = pd.read_csv(archive.open("sheet_index.csv"))
    workbook = assets / "Final_yet.xlsx"
    raw = read_sheet(workbook, "POS") if workbook.exists() else source
    prepared = prepare_pos(raw, menu_ids=set(contexts["menu"].sku_id))
    print("V4 cleaning audit: POS cleaned; comparing weekly targets", flush=True)
    weekly = compare_columns(prepared["weekly"], expected[["week_start", "sku_id", "target_qty"]], ["target_qty"], tolerance=1e-9)
    actual_features = feature_builder(prepared["weekly"], contexts, info["feature_columns"])(prepared["weekly"])
    feature_parity = compare_columns(actual_features, expected, info["feature_columns"], tolerance=1e-9)
    _, context_report = audit_contexts(contexts, as_of="2027-12-26", horizon=8)
    train = training_period(info, history)
    print("V4 cleaning audit: weekly and 50-column comparison complete; running recursive inference", flush=True)
    predicted, _ = forecast(model, info, prepared["weekly"], contexts, 8, as_of="2027-12-26", progress=lambda step, count: print(f"Reconstructed-history prediction {step}/8: {count} menus", flush=True))
    with ZipFile(BytesIO(checked_bytes(assets / "stocksophie_future_forecast_advice.zip", REFERENCE_SHA256))) as archive:
        golden = pd.read_csv(archive.open("forecast_future_weekly.csv"), parse_dates=["week_start"])
    forecast_parity = compare_columns(predicted[predicted.horizon_wk <= 4].rename(columns={"menu_id": "sku_id"}), golden.rename(columns={"menu_id": "sku_id"}), ["forecast_qty", "horizon_wk"], tolerance=0.001)
    forecast_parity.update({"recursiveWeeksExecuted": 8, "rowsProduced": len(predicted), "colabReferenceWeeks": 4, "weeksWithoutColabReference": [5, 6, 7, 8]})
    source_meta = index[index.sheet.astype(str).str.casefold() == "pos"].iloc[0]
    report = {"schemaVersion": "1.0.0", "mode": "offline_colab", "source": "raw_workbook" if workbook.exists() else "prepared_pos_csv_only", "rawWorkbookParityAvailable": workbook.exists(),
              "sourceHashes": {"dataPrepNotebook": PREP_NOTEBOOK_SHA, "futureNotebook": NOTEBOOK_SHA256, "preparedZIP": PREPARED_SHA256, "workbook": sha256(workbook.read_bytes()).hexdigest() if workbook.exists() else None},
              "runtime": versions, "dataQuality": prepared["report"], "originalPOSSheetIndex": {key: int(source_meta[key]) for key in ["rows", "blank_rows_removed", "duplicate_rows_after_first"]},
              "weeklyParity": weekly, "featureParity": feature_parity, "forecastParity": forecast_parity, "contextQuality": context_report, "trainingPeriod": train,
              "forecastAsOfDate": "2027-12-26", "simulationDate": "2027-12-26", "dataAvailabilityDate": None,
              "liveReady": False, "blockers": ["LIVE_CANCEL_REFUND_NET_RULES_NOT_VERIFIED", "SUPABASE_SCHEMA_KEYS_AND_CONTEXT_MAPPINGS_NOT_VERIFIED", "KNOWN_ON_AND_DATA_AVAILABILITY_NOT_VERIFIED", "MODEL_TRAINING_PERIOD_AFTER_CURRENT_DATE"]}
    output.mkdir(parents=True, exist_ok=True)
    (output / "cleaning_parity_report.json").write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf8")
    # Only normalized non-personal weekly/model data is generated, under ignored runs.
    prepared["weekly"].to_csv(output / "weekly_reconstructed.csv", index=False)
    predicted.to_csv(output / "forecast_reconstructed.csv", index=False)
    disposition = prepared["prepared"]
    columns = ["source_row", "exclusion_reason"] + [name for name in disposition if name.startswith("flag_")]
    disposition.loc[~disposition.included_in_target, columns].to_csv(output / "excluded_source_rows.csv", index=False)
    print(json.dumps({"report": str(output / "cleaning_parity_report.json"), "source": report["source"], "posRows": prepared["report"]["posRowsBeforeCleaning"], "weeklyRows": weekly["rows"], "weeklyPassed": weekly["passed"], "featuresPassed": feature_parity["passed"], "featureMismatches": [{"name": row["column"], "count": row["mismatches"], "maxError": row["maxAbsoluteError"]} for row in feature_parity["columns"] if row["mismatches"]], "liveReady": False}), flush=True)
    return 0 if weekly["passed"] and feature_parity["passed"] and forecast_parity["passed"] else 2


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets-dir", type=Path, default=Path.home() / "Downloads")
    parser.add_argument("--output-dir", type=Path, default=Path("backend/runs/phase75"))
    args = parser.parse_args()
    raise SystemExit(audit(args.assets_dir, args.output_dir))
