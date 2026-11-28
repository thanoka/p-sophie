import unittest,json,tempfile
from pathlib import Path
from hashlib import sha256
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src"))
from stocksophie_v4.weekly_semantics import audit_weekly
class WeeklySemanticsTests(unittest.TestCase):
    def test_requires_real_manifest_before_review(self):
        with tempfile.TemporaryDirectory() as source:
            with self.assertRaises(FileNotFoundError): audit_weekly(source,"2026-11-22")
    def test_no_zero_imputation_or_stockout_inference(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp); reports=[]
            tables={
              "POS":([{"Order_DateTime":"2025-01-06T12:00:00+07:00","Menu_SKU_ID":"A","Quantity":2,"Invoice_Key":"1"},
                      {"Order_DateTime":"2025-01-20T12:00:00+07:00","Menu_SKU_ID":"B","Quantity":1,"Invoice_Key":"2"}],["Invoice_Key","Menu_SKU_ID"]),
              "Menu":([{"SKU_ID":"A"},{"SKU_ID":"B"}],["SKU_ID"]),
              "BOM":([{"Menu_SKU_ID":"A","Ingredient_SKU_ID":"I"},{"Menu_SKU_ID":"B","Ingredient_SKU_ID":"I"}],["Menu_SKU_ID","Ingredient_SKU_ID"]),
              "SKU":([{"Date":"2025-01-06","SKU_ID":"I","Closing_Stock":0}],["Date","SKU_ID"])}
            for table,(rows,key) in tables.items():
                data=json.dumps(rows).encode(); file=table+".raw.json";(root/file).write_bytes(data)
                reports.append({"table":table,"file":file,"sha256":sha256(data).hexdigest(),"completePaginatedExtraction":True,"visibleCount":len(rows),"uniqueKey":key})
            (root/"manifest.json").write_text(json.dumps({"runId":"test-only","reports":reports}))
            observed,gaps,summary=audit_weekly(root,"2025-01-19")
            self.assertEqual(len(observed),1);self.assertEqual(len(gaps),3)
            self.assertFalse(gaps.zero_sales_verified.any());self.assertFalse(gaps.stockout_cause_verified.any())
            self.assertFalse(summary["trainingReady"]);self.assertFalse(summary["netTargetsProduced"])
