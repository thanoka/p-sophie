"""Local quality preparation of authenticated raw extraction. No training or DB access."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
import pandas as pd
sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))
from stocksophie_v4.cleaning import prepare_pos

def prepare(source, output, cutoff):
    source, output = Path(source).resolve(), Path(output).resolve()
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf8"))
    if manifest.get("source") != "authenticated_supabase" or manifest.get("project") != "hgzmglxmismrwvolvrpk":
        raise ValueError("Authenticated Supabase provenance required")
    report = next(r for r in manifest["reports"] if r["table"] == "POS")
    if report.get("file") != "POS.raw.json":
        raise ValueError("Expected raw POS file")
    raw_bytes = (source / report["file"]).read_bytes()
    if sha256(raw_bytes).hexdigest() != report["sha256"]:
        raise ValueError("Raw POS checksum mismatch")
    raw = pd.DataFrame(json.loads(raw_bytes))
    if len(raw) != report["rowsExtracted"]:
        raise ValueError("Raw POS row count mismatch")
    # Reuse Live cleaner without invented rules: it emits per-row quality flags and
    # raw quantity, while suppressing weekly net targets when business rules are absent.
    menu_ids = None
    menu_report = next((r for r in manifest["reports"] if r["table"] == "Menu"), None)
    if menu_report and (menu_report.get("completePaginatedExtraction") or menu_report.get("completeSingleResponse")):
        menu_bytes = (source / "Menu.raw.json").read_bytes()
        if sha256(menu_bytes).hexdigest() != menu_report["sha256"]:
            raise ValueError("Menu checksum mismatch")
        menu_rows = json.loads(menu_bytes)
        menu_ids = {r["SKU_ID"] for r in menu_rows}
        if len(menu_ids) != len(menu_rows):
            raise ValueError("Duplicate Menu primary key")
    result = prepare_pos(raw, mode="live", menu_ids=menu_ids,
        mapping={"order_datetime":"order_datetime", "sku_id":"menu_sku_id", "quantity":"quantity"},
        as_of=cutoff, today=pd.Timestamp.now(tz="Asia/Bangkok").date().isoformat())
    output.mkdir(parents=True, exist_ok=False)
    result["cleaned"].to_csv(output / "cleaned_pos_raw_quantities.csv", index=False)
    result["prepared"].to_csv(output / "pos_quality_review.csv", index=False)
    # Never export the empty blocked weekly frame as a usable training dataset.
    summary = {**result["report"], "sourceRunId":manifest["runId"],
        "rawSHA256":report["sha256"], "sourceExtractionComplete":(report.get("completePaginatedExtraction", False) or report["completeSingleResponse"]),
        "preparedRows":len(result["prepared"]), "weeklyDatasetProduced":False,
        "featureMatrixProduced":False, "featureCount":0, "featureParityVerified":False,
        "trainingReady":False, "cutoff":cutoff}
    summary["blockers"] = sorted(set(summary["blockers"] + (
        [] if summary["sourceExtractionComplete"] else ["INCOMPLETE_RAW_EXTRACTION"])))
    (output / "quality_report.json").write_text(json.dumps(summary, indent=2, allow_nan=False), encoding="utf8")
    return summary

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--source-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--cutoff", required=True)
    args=parser.parse_args()
    print(json.dumps(prepare(args.source_dir,args.output_dir,args.cutoff),allow_nan=False))
