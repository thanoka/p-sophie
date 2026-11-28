"""App-server entry point. Reads bounded raw DB rows from stdin; never contacts DB."""
import hashlib
import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from stocksophie_v4.daily_model import train_daily_forecast
from stocksophie_v4.artifacts import InferenceError

if __name__ == "__main__":
    try:
        parser = argparse.ArgumentParser()
        parser.add_argument("--output-dir")
        args = parser.parse_args()
        raw = sys.stdin.buffer.read(80_000_001)
        if len(raw) > 80_000_000:
            raise InferenceError("DAILY_INPUT_TOO_LARGE")
        payload = json.loads(raw)
        result, model, codes = train_daily_forecast(payload["rows"], payload["asOfDate"], payload["horizonDays"],
                                                  no_cancellations_confirmed=payload.get("noCancellationsConfirmed") is True)
        result["sourceSHA256"] = hashlib.sha256(raw).hexdigest()
        if args.output_dir:
            import joblib
            directory = Path(args.output_dir)
            directory.mkdir(parents=True, exist_ok=False)
            joblib.dump(model, directory / "daily_model.joblib")
            (directory / "manifest.json").write_text(json.dumps({"schemaVersion": "daily-1", "trainingThrough": result["trainingThrough"],
                "sourceSHA256": result["sourceSHA256"], "skuCodes": codes, "validation": result["validation"]}, allow_nan=False), encoding="utf8")
        print(json.dumps(result, allow_nan=False))
    except InferenceError as error:
        print(json.dumps({"error": str(error)}))
        sys.exit(1)
    except Exception:
        print(json.dumps({"error": "DAILY_TRAINING_FAILED"}))
        sys.exit(1)
