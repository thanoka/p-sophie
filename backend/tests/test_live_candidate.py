from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src"))
import pandas as pd
from stocksophie_v4.live_candidate import colab_schedule, propose_sql, ROLE_COLUMNS
from stocksophie_v4.artifacts import InferenceError
NOTEBOOK=Path.home()/"Downloads/StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward.ipynb"
class CandidateTests(unittest.TestCase):
    def test_original_four_fold_schedule_blocks_short_history(self):
        r=colab_schedule(pd.date_range("2025-01-06","2026-11-16",freq="W-MON"),NOTEBOOK)
        self.assertEqual(r["weeks"],98); self.assertEqual(r["firstTrainingWeeks"],30)
        self.assertFalse(r["eligible"]); self.assertEqual(r["validationWeeksPerFold"],12)
    def test_original_schedule_allows_long_enough_history(self):
        r=colab_schedule(pd.date_range("2025-01-06",periods=125,freq="W-MON"),NOTEBOOK)
        self.assertTrue(r["eligible"]); self.assertEqual(r["firstTrainingWeeks"],52)
    def test_missing_weeks_are_not_silently_zero_filled_or_reindexed(self):
        with self.assertRaisesRegex(InferenceError,"CONTIGUOUS"):
            colab_schedule(pd.to_datetime(["2025-01-06","2025-01-20"]),NOTEBOOK)
    def evidence(self):
        return {"exportReference":"owner-reviewed-catalog", "reviewedAllPreparedTables":True,"roleBindings":dict.fromkeys(ROLE_COLUMNS),"tables":{}}
    def test_no_schema_proposal_before_catalog_and_role_review(self):
        for e in [None,{}, {"exportReference":"sample"}]:
            with self.assertRaises(InferenceError): propose_sql(e)
    def test_minimal_isolated_proposal_never_grants_or_changes_source_tables(self):
        sql=propose_sql(self.evidence())
        self.assertEqual(sql.count("CREATE TABLE"),5)
        self.assertNotIn("GRANT ",sql);self.assertNotIn("ALTER ",sql)
        self.assertNotIn("INSERT ",sql);self.assertNotIn("public.POS",sql)
        self.assertIn("references stocksophie_ml.pipeline_runs",sql)
    def test_existing_tables_cannot_be_declared_absent(self):
        e=self.evidence();e["tables"]["stocksophie_ml.weekly_sales"]=["run_id"]
        with self.assertRaisesRegex(InferenceError,"DUPLICATED"):propose_sql(e)
    def test_unreviewed_existing_contract_blocks_instead_of_creating_duplicate(self):
        e=self.evidence();e["roleBindings"]["weekly_sales"]="public.existing_weekly";e["tables"]["public.existing_weekly"]=["run_id"]
        with self.assertRaisesRegex(InferenceError,"CONTRACT_REVIEW"):propose_sql(e)
    def test_other_existing_run_registry_needs_explicit_foreign_key_reconciliation(self):
        e=self.evidence();e["roleBindings"]["pipeline_runs"]="public.runs"
        with self.assertRaisesRegex(InferenceError,"FK_MAPPING"):propose_sql(e)
    def test_schema_audit_is_catalog_select_only(self):
        import re
        s=(Path(__file__).resolve().parents[1]/"scripts/read-ml-preparation-schema.sql").read_text()
        s=re.sub(r"--[^\n]*", "",s)
        self.assertFalse(re.search(r"\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|GRANT|REVOKE|TRUNCATE|COPY|DO|CALL)\b",s,re.I))
        self.assertEqual(len([x for x in s.split(";") if x.strip()]),2)
if __name__=="__main__":unittest.main()
