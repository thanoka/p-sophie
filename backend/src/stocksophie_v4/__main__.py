"""JSON CLI for offline replay or a validated server-to-server request."""
from __future__ import annotations

import argparse
from io import BytesIO
import json
from pathlib import Path
import sys
from zipfile import ZipFile

from .artifacts import InferenceError, REFERENCE_SHA256, checked_bytes, load_model
from .features import load_reference_data
from .inference import envelope, forecast, validate_model_input
from .preparation import validate_live_preparation


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets-dir", type=Path, default=Path.home() / "Downloads")
    parser.add_argument("--reference", action="store_true")
    parser.add_argument("--weeks", type=int, default=4)
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--origin", choices=["historical_simulation", "validated_live"], default="historical_simulation")
    parser.add_argument("--run-id", default="local-v4-offline-reference")
    parser.add_argument("--compare-colab", action="store_true")
    parser.add_argument("--with-advice-sources", action="store_true")
    args = parser.parse_args()
    try:
        if not 1 <= args.weeks <= 8:
            raise InferenceError("HORIZON_MUST_BE_1_TO_8")
        if args.with_advice_sources and (not args.reference or args.origin != "historical_simulation"):
            raise InferenceError("REFERENCE_ADVICE_REQUIRES_SIMULATION")
        model, info, versions = load_model(args.assets_dir)
        if args.reference:
            if args.origin != "historical_simulation":
                raise InferenceError("REFERENCE_ASSETS_REQUIRE_SIMULATION")
            history, tables = load_reference_data(args.assets_dir)
            horizon, run_id, as_of = args.weeks, args.run_id, None
        else:
            raw = sys.stdin.buffer.read(2_000_001)
            if len(raw) > 2_000_000:
                raise InferenceError("INPUT_TOO_LARGE")
            payload = json.loads(raw)
            history, tables = validate_model_input(payload, info)
            if args.origin == "validated_live":
                tables, _ = validate_live_preparation(payload, info, history, tables)
            horizon, run_id, as_of = payload["horizonWeeks"], payload["runId"], payload["dataAsOfDate"]
        frame, as_of = forecast(model, info, history, tables, horizon, as_of=as_of, progress=lambda step, count: print(f"V4 prediction week {step}/{horizon}: {count} menus", file=sys.stderr, flush=True))
        result = envelope(frame, as_of, horizon, run_id, args.origin, versions)
        if args.with_advice_sources:
            from .simulation_sources import reference_advice_sources
            result["simulationSources"] = reference_advice_sources(args.assets_dir, as_of, sorted(frame.menu_id.unique()))
        if args.compare_colab:
            if not args.reference:
                raise InferenceError("PARITY_REQUIRES_REFERENCE_INPUTS")
            import numpy as np
            import pandas as pd
            reference_bytes = checked_bytes(args.assets_dir / "stocksophie_future_forecast_advice.zip", REFERENCE_SHA256)
            with ZipFile(BytesIO(reference_bytes)) as archive:
                expected = pd.read_csv(archive.open("forecast_future_weekly.csv"), parse_dates=["week_start"])
            keys = ["week_start", "menu_id", "horizon_wk"]
            expected_horizon = int(expected.horizon_wk.max())
            compared = min(horizon, expected_horizon)
            actual = frame[frame.horizon_wk <= compared]
            expected = expected[expected.horizon_wk <= compared]
            joined = actual.merge(expected, on=keys, suffixes=("_local", "_colab"), how="outer", validate="one_to_one", indicator=True)
            if not joined._merge.eq("both").all():
                raise InferenceError("PARITY_KEY_COVERAGE_MISMATCH")
            error = np.abs(joined.forecast_qty_local - joined.forecast_qty_colab)
            result["parity"] = {"comparedWeeks": compared, "comparedRows": len(joined), "referenceHorizon": expected_horizon, "maxAbsoluteError": float(error.max()), "meanAbsoluteError": float(error.mean()), "tolerance": 0.001, "passed": bool((error <= 0.001 + 1e-12).all()), "uncomparedLocalWeeks": max(0, horizon - expected_horizon)}
        if args.output_dir:
            args.output_dir.mkdir(parents=True, exist_ok=True)
            (args.output_dir / "forecast_future_weekly.csv").write_text(result["csv"], encoding="utf-8", newline="")
            (args.output_dir / "run_manifest.json").write_text(json.dumps(result["manifest"], indent=2), encoding="utf-8")
            (args.output_dir / "inference_report.json").write_text(json.dumps({key: value for key, value in result.items() if key != "csv"}, indent=2, allow_nan=False), encoding="utf-8")
        print(json.dumps(result, allow_nan=False), flush=True)
        return 0 if result.get("parity", {}).get("passed", True) else 2
    except Exception as error:
        code = str(error) if isinstance(error, InferenceError) else "LOCAL_INFERENCE_RUNTIME_ERROR"
        print(json.dumps({"error": code, "errorType": type(error).__name__, "modelTrainingPerformed": False}), flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
