"""Export the approved reference as the existing TS model input, simulation only.
Writes only to the ignored backend/runs folder. Does not read Supabase or secrets.
"""
from pathlib import Path
import json
import sys

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND / "src"))
from stocksophie_v4.artifacts import MODEL_VERSION, load_model
from stocksophie_v4.features import load_reference_data

if __name__ == "__main__":
    _, info, _ = load_model(Path.home() / "Downloads")
    history, tables = load_reference_data(Path.home() / "Downloads")
    history["week_start"] = history.week_start.dt.strftime("%Y-%m-%d")
    # DataFrame.to_json converts missing optional source values to JSON null.
    payload = {"runId": "local-v4-server-transport-check", "modelVersion": MODEL_VERSION,
               "dataAsOfDate": "2027-12-26", "horizonWeeks": 1,
               "featureColumns": info["feature_columns"], "historyWeekly": json.loads(history.to_json(orient="records")),
               "contextTables": {name: json.loads(table.to_json(orient="records")) for name, table in tables.items()}}
    output = BACKEND / "runs/reference-input.json"
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(payload, allow_nan=False), encoding="utf-8")
    print(json.dumps({"file": "backend/runs/reference-input.json", "origin": "historical_simulation", "weeks": 1, "historyRows": len(history)}))
