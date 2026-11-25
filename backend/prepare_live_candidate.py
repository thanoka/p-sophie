"""Offline evidence audit only. No DB access or fitting until source gates are resolved."""
import argparse
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from stocksophie_v4.live_candidate import cutoff_audit, propose_sql
if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets-dir", type=Path, default=Path.home() / "Downloads")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--schema-evidence", type=Path)
    args = parser.parse_args()
    # Exclusive new output directory avoids overwriting any earlier run or artifact.
    args.output_dir.mkdir(parents=True, exist_ok=False)
    report, weekly, features = cutoff_audit(args.assets_dir)
    if args.schema_evidence:
        sql = propose_sql(json.loads(args.schema_evidence.read_text(encoding="utf8")))
        (args.output_dir / "prepared_tables_proposal.sql").write_text(sql, encoding="utf8")
    (args.output_dir / "report.json").write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf8")
    weekly.to_csv(args.output_dir / "weekly_offline_only.csv", index=False)
    features.to_csv(args.output_dir / "features_offline_only.csv", index=False)
    print(json.dumps({"report": str(args.output_dir / "report.json"), "weeklyRows": len(weekly), "weeklyParity": report["weeklyParity"]["passed"], "featureParity": report["featureParity"]["passed"], "walkForward": report["walkForward"], "trainingExecuted": False, "blockers": report["blockers"]}))
