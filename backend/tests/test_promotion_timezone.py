"""Characterize existing parsers/Notebook features; do not select Live business rules."""
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import pandas as pd
from stocksophie_v4.cleaning import parse_dates
from stocksophie_v4.features import CONTEXT_COLUMNS, feature_builder

ROOT = Path(__file__).resolve().parents[2]
FEATURES = json.loads((ROOT / "frontend/src/features/sophie-ai-experiment/forecastV4Fixture.json").read_text(encoding="utf-8"))["modelInfo"]["feature_columns"]


def contexts():
    tables = {name: pd.DataFrame(columns=sorted(columns)) for name, columns in CONTEXT_COLUMNS.items()}
    tables["menu"] = pd.DataFrame({"sku_id": ["SKU-M-TEST"]})
    tables["promotion"] = pd.DataFrame({"promotion_id": ["TEST-PROMO"], "start_date": ["2026-11-16"], "end_date": ["2026-11-22"], "type": ["Discount"], "discount_rate": [0.1], "fixed_discount_usd": [0]})
    tables["promotion_items"] = pd.DataFrame({"promotion_id": ["TEST-PROMO"], "menu_sku_id": ["SKU-M-TEST"]})
    # Preserve the trained festival category columns; all mock events are outside the tested weeks.
    tables["festival_calendar"] = pd.DataFrame({"start": ["2026-01-01"] * 5, "end": ["2026-01-01"] * 5, "type": ["Chinese", "Thai", "Thai Buddhist", "Thai Public Holiday", "Western"]})
    return tables


class PromotionTimezoneTests(unittest.TestCase):
    def test_existing_parser_keeps_calendar_end_and_converts_aware_sales_to_bangkok(self):
        values = pd.Series(["2026-11-22", "2026-11-22T17:02:53Z", "2026-11-22T22:51:58Z", "2026-11-23T00:02:53+07:00"])
        before = values.copy(deep=True)
        parsed = parse_dates(values)
        self.assertEqual(parsed.iloc[0], pd.Timestamp("2026-11-22"))
        self.assertEqual(parsed.iloc[1], pd.Timestamp("2026-11-23T00:02:53"))
        self.assertEqual(parsed.iloc[2], pd.Timestamp("2026-11-23T05:51:58"))
        self.assertEqual(parsed.iloc[1], parsed.iloc[3])
        pd.testing.assert_series_equal(values, before)

    def test_notebook_mixed_parser_has_no_explicit_bangkok_conversion(self):
        # Literal date-parser operation from Data Prep Notebook cell 4, line 97.
        aware = pd.Series(["2026-11-22T17:02:53Z"])
        colab = pd.to_datetime(aware, dayfirst=True, format="mixed", errors="coerce")
        backend = parse_dates(aware)
        self.assertEqual(colab.iloc[0].date().isoformat(), "2026-11-22")
        self.assertEqual(backend.iloc[0].date().isoformat(), "2026-11-23")
        naive = pd.Series(["2026-11-22 17:02:53"])
        pd.testing.assert_series_equal(parse_dates(naive), pd.to_datetime(naive, dayfirst=True, format="mixed", errors="coerce"))
        # This characterizes a difference; it does not approve UTC or Bangkok.

    def test_existing_50_feature_builder_includes_end_date_without_extra_day(self):
        history = pd.DataFrame({"week_start": pd.date_range("2026-09-28", periods=9, freq="W-MON"), "sku_id": "SKU-M-TEST", "target_qty": [10.] * 9})
        tables = contexts()
        before = {name: frame.copy(deep=True) for name, frame in tables.items()}
        result = feature_builder(history, tables, FEATURES)(history)
        ending = result.loc[result.week_start == pd.Timestamp("2026-11-16")].iloc[0]
        following = result.loc[result.week_start == pd.Timestamp("2026-11-23")].iloc[0]
        self.assertEqual(ending.promo_v4_active_days, 7)
        self.assertEqual(ending.promo_sku_active_days_sum, 7)
        self.assertEqual(following.promo_v4_active_count, 0)
        self.assertEqual(following.promo_v4_active_days, 0)
        self.assertEqual(len(FEATURES), 50)
        for name in tables:
            pd.testing.assert_frame_equal(tables[name], before[name])


if __name__ == "__main__":
    unittest.main()
