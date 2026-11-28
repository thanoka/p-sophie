import json
import tempfile
import unittest
from hashlib import sha256
from pathlib import Path
from prepare_supabase_raw import prepare

class RawPreparationTests(unittest.TestCase):
    def test_partial_source_is_quality_only_and_keeps_duplicates(self):
        with tempfile.TemporaryDirectory() as temp:
            source=Path(temp)/"source";source.mkdir()
            rows=[{"Order_DateTime":"2026-11-16T12:00:00+07:00","Menu_SKU_ID":"TEST","Quantity":2}]*2
            data=json.dumps(rows).encode()
            (source/"POS.raw.json").write_bytes(data)
            manifest={"source":"authenticated_supabase","project":"hgzmglxmismrwvolvrpk","runId":"test-only",
              "reports":[{"table":"POS","file":"POS.raw.json","sha256":sha256(data).hexdigest(),"rowsExtracted":2,"completeSingleResponse":False}]}
            (source/"manifest.json").write_text(json.dumps(manifest))
            result=prepare(source,Path(temp)/"output","2026-11-22")
            self.assertFalse(result["weeklyDatasetProduced"])
            self.assertFalse(result["trainingReady"])
            self.assertEqual(result["preparedRows"],2)
            self.assertIn("INCOMPLETE_RAW_EXTRACTION",result["blockers"])
            (source/"POS.raw.json").write_bytes(b"[]")
            with self.assertRaisesRegex(ValueError,"checksum"):
                prepare(source,Path(temp)/"other","2026-11-22")
