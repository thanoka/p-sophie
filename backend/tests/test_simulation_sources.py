import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from io import BytesIO
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import pandas as pd
from stocksophie_v4.simulation_sources import reference_advice_sources
from stocksophie_v4.artifacts import InferenceError, checked_bytes, PREPARED_SHA256, REFERENCE_SHA256

ROOT = Path(__file__).resolve().parents[2]


class SimulationSourceTests(unittest.TestCase):
    def ids(self):
        report = json.loads((ROOT / "backend/runs/simulation-e2e-8w/inference_report.json").read_text(encoding="utf-8"))
        return sorted(report["skuCatalog"])

    def test_real_reference_snapshot_and_menu_scope(self):
        result = reference_advice_sources(Path.home() / "Downloads", pd.Timestamp("2027-12-26"), self.ids())
        self.assertEqual(len(result["menus"]), 43)
        self.assertEqual(len(result["inventory"]), 57)
        self.assertEqual(len({row["ingredientSkuId"] for row in result["inventory"]}), 57)
        self.assertTrue(all(row["date"] == "2027-12-26" for row in result["inventory"]))
        self.assertEqual(result["recipeScope"], "prepared_reference_only")

    def test_minimal_sources_never_export_pos_customers_suppliers_or_future_po_statuses(self):
        result = reference_advice_sources(Path.home() / "Downloads", pd.Timestamp("2027-12-26"), self.ids())
        self.assertEqual(set(result), {"archiveSHA256", "asOfDate", "recipeScope", "menus", "bom", "masters", "inventory"})
        for row in result["masters"]:
            self.assertEqual(set(row), {"ingredientSkuId", "name", "baseUnit", "leadDays", "safetyDays", "minimumPurchaseUnits", "packSizeBase"})
        # JSON is finite; missing values are null rather than NaN or fake zero.
        json.dumps(result, allow_nan=False)

    def test_missing_archive_fails_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            with self.assertRaisesRegex(InferenceError, "ARTIFACT_MISSING"):
                reference_advice_sources(Path(directory), pd.Timestamp("2027-12-26"), [])

    def test_colab_advice_difference_is_handling_loss_not_a_model_prediction_mismatch(self):
        assets = Path.home() / "Downloads"
        with ZipFile(BytesIO(checked_bytes(assets / "stocksophie_prepared_v4.zip", PREPARED_SHA256))) as archive:
            bom = pd.read_csv(archive.open("sheets/10_bom.csv"))
            master = pd.read_csv(archive.open("sheets/11_sku_master.csv"))
        with ZipFile(BytesIO(checked_bytes(assets / "stocksophie_future_forecast_advice.zip", REFERENCE_SHA256))) as archive:
            expected = pd.read_csv(archive.open("ingredient_demand_weekly.csv"))
        actual = pd.read_csv(ROOT / "backend/runs/simulation-e2e-8w/forecast_future_weekly.csv")
        usage = actual.loc[actual.horizon_wk <= 4].merge(bom, left_on="menu_id", right_on="menu_sku_id").merge(master[["sku_id", "simulated_handling_loss_rate"]], left_on="ingredient_sku_id", right_on="sku_id")
        usage["nominal"] = usage.forecast_qty * usage.quantity
        usage["colab_basis"] = usage.nominal / (1 - usage.simulated_handling_loss_rate)
        keys = ["week_start", "horizon_wk", "ingredient_sku_id"]
        joined = usage.groupby(keys, as_index=False)[["nominal", "colab_basis"]].sum().merge(expected, on=keys, how="outer", indicator=True, validate="one_to_one")
        self.assertEqual(len(joined), 220)
        self.assertTrue(joined["_merge"].eq("both").all())
        self.assertLess((joined.colab_basis - joined.demand_base_units).abs().max(), 1e-6)
        self.assertGreater((joined.nominal - joined.demand_base_units).abs().max(), 1)

    def test_duplicate_snapshot_is_rejected_without_summing(self):
        simple = pd.DataFrame({"sku_id": ["TEST"]})
        duplicate = pd.DataFrame({"sku_id": ["TEST", "TEST"], "date": ["2027-12-26", "2027-12-26"]})
        with patch("stocksophie_v4.simulation_sources.pd.read_csv", side_effect=[simple, simple, simple, duplicate]):
            with self.assertRaisesRegex(InferenceError, "DUPLICATE_INVENTORY"):
                reference_advice_sources(Path.home() / "Downloads", pd.Timestamp("2027-12-26"), ["TEST"])


if __name__ == "__main__":
    unittest.main()
