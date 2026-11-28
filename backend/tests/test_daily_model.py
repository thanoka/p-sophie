from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import pandas as pd
from stocksophie_v4.daily_model import prepare_daily_sales, daily_features, train_daily_forecast, FEATURES
from stocksophie_v4.artifacts import InferenceError


class DailyModelTests(unittest.TestCase):
    def test_bangkok_cutoff_includes_26th_and_excludes_27th(self):
        rows = [{"Order_DateTime": date, "Menu_SKU_ID": "A", "Quantity": 2} for date in
                ["2026-11-25T18:00:00Z", "2026-11-26T16:59:59Z", "2026-11-26T17:00:00Z"]]
        daily, audit = prepare_daily_sales(rows, "2026-11-26", no_cancellations_confirmed=True)
        self.assertEqual(daily.quantity.sum(), 4)
        self.assertEqual(audit["futureRowsExcluded"], 1)
        self.assertEqual(audit["lastSalesDate"], "2026-11-26")

    def test_refunds_cannot_silently_enter_training(self):
        rows = [{"Order_DateTime": "2026-11-26T12:00:00+07:00", "Menu_SKU_ID": "A", "Quantity": -2}]
        with self.assertRaisesRegex(InferenceError, "REFUND"):
            prepare_daily_sales(rows, "2026-11-26", no_cancellations_confirmed=True)
        with self.assertRaisesRegex(InferenceError, "CANCELLATION_RULE"):
            prepare_daily_sales(rows, "2026-11-26")

    def test_training_features_never_read_same_day_or_future_target(self):
        history = pd.DataFrame({"date": pd.date_range("2026-01-01", periods=40), "sku_id": "A", "quantity": range(40)})
        before = daily_features(history, [pd.Timestamp("2026-01-30")], {"A": 0})
        history.loc[history.date >= "2026-01-30", "quantity"] = 999999
        after = daily_features(history, [pd.Timestamp("2026-01-30")], {"A": 0})
        pd.testing.assert_frame_equal(before, after)

    def test_missing_dates_stay_unknown_and_duplicate_lines_are_not_dropped(self):
        row = {"Order_DateTime": "2026-11-26T12:00:00+07:00", "Menu_SKU_ID": "A", "Quantity": 2}
        daily, _ = prepare_daily_sales([row, row], "2026-11-26", no_cancellations_confirmed=True)
        self.assertEqual(daily.quantity.sum(), 4)
        features = daily_features(daily, [pd.Timestamp("2026-11-27")], {"A": 0})
        self.assertTrue(pd.isna(features.iloc[0].lag_7))

    def test_daily_fit_and_recursive_forecast_use_latest_partial_week(self):
        rows = [{"Order_DateTime": date.strftime("%Y-%m-%dT12:00:00+07:00"), "Menu_SKU_ID": sku,
                 "Quantity": 10 + date.dayofweek + offset}
                for date in pd.date_range("2026-08-01", "2026-11-26") for sku, offset in [("A", 0), ("B", 5)]]
        result, model, _ = train_daily_forecast(rows, "2026-11-26", 7, no_cancellations_confirmed=True)
        self.assertEqual(result["trainingThrough"], "2026-11-26")
        self.assertEqual(result["from"], "2026-11-27")
        self.assertEqual(len(result["predictions"]), 14)
        self.assertEqual(list(model.feature_name_), FEATURES)
        self.assertTrue(all(row["quantity"] >= 0 for row in result["predictions"]))


if __name__ == "__main__":
    unittest.main()
