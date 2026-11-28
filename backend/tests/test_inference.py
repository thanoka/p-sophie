"""Read-only tests. Real artifact loading plus isolated validation/recursion tests."""
from pathlib import Path
import ast
import hashlib
import inspect
import json
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import numpy as np
import pandas as pd
from stocksophie_v4 import artifacts, features, inference, notebook_features

ROOT = Path(__file__).resolve().parents[2]
ASSETS = Path.home() / "Downloads"
INFO = json.loads((ROOT / "frontend/src/features/sophie-ai-experiment/forecastV4Fixture.json").read_text(encoding="utf-8"))["modelInfo"]


def history():
    return pd.DataFrame({"week_start": pd.date_range("2026-09-28", periods=8, freq="W-MON"), "sku_id": "SKU-M-TEST", "target_qty": np.arange(1., 9.)})


def payload():
    return {"runId": "unit-test", "modelVersion": artifacts.MODEL_VERSION, "featureColumns": INFO["feature_columns"], "horizonWeeks": 2, "dataAsOfDate": "2026-11-22", "historyWeekly": [{**row, "week_start": row["week_start"].date().isoformat()} for row in history().to_dict("records")], "contextTables": {name: ([{"sku_id": "SKU-M-TEST"}] if name == "menu" else []) for name in features.CONTEXT_TABLES}}


class ValidationTests(unittest.TestCase):
    def test_target_inverse_and_clipping(self):
        np.testing.assert_allclose(inference.inverse_target(np.log1p([0, 5, 42]), "log1p"), [0, 5, 42])
        self.assertEqual(inference.inverse_target([-3], "log1p")[0], 0)
        self.assertTrue(np.isfinite(inference.inverse_target([1000], "log1p")).all())

    def test_invalid_transform_or_output(self):
        for values, transform in [([np.nan], "log1p"), ([np.inf], "log1p"), ([1], "identity")]:
            with self.assertRaises(artifacts.InferenceError):
                inference.inverse_target(values, transform)

    def test_exact_feature_order_and_count(self):
        self.assertEqual(len(INFO["feature_columns"]), 50)
        features.validate_history(history(), "2026-11-22")
        inference.validate_model_input(payload(), INFO)
        for columns in [INFO["feature_columns"][:-1], list(reversed(INFO["feature_columns"]))]:
            value = payload(); value["featureColumns"] = columns
            with self.assertRaisesRegex(artifacts.InferenceError, "FEATURE_ORDER"):
                inference.validate_model_input(value, INFO)

    def test_missing_history_and_context(self):
        for field, value in [("historyWeekly", []), ("contextTables", {}), ("modelVersion", "other")]:
            data = payload(); data[field] = value
            with self.assertRaises(artifacts.InferenceError):
                inference.validate_model_input(data, INFO)

    def test_invalid_or_duplicate_quantities_and_dates(self):
        invalids = [pd.concat([history(), history().iloc[:1]]), history().assign(target_qty=-1), history().assign(target_qty=np.inf), history().assign(target_qty=True), history().assign(target_qty="12"), history().assign(sku_id=""), history().assign(week_start=pd.Timestamp("2026-11-24")), history().assign(week_start=pd.NaT)]
        for frame in invalids:
            with self.assertRaises((artifacts.InferenceError, ValueError)):
                features.validate_history(frame)

    def test_future_history_and_asof_alignment(self):
        with self.assertRaisesRegex(artifacts.InferenceError, "FUTURE_HISTORY"):
            features.validate_history(history(), "2026-11-15")
        data = payload(); data["dataAsOfDate"] = "2026-11-24"
        with self.assertRaisesRegex(artifacts.InferenceError, "SUNDAY"):
            inference.validate_model_input(data, INFO)

    def test_bad_horizon(self):
        for horizon in [0, 9, True, "4"]:
            data = payload(); data["horizonWeeks"] = horizon
            with self.assertRaises(artifacts.InferenceError):
                inference.validate_model_input(data, INFO)

    def test_artifact_hash_and_runtime_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "fake.joblib"; file.write_bytes(b"not a model")
            with self.assertRaisesRegex(artifacts.InferenceError, "HASH_MISMATCH"):
                artifacts.checked_bytes(file, "0" * 64)
        with patch.object(artifacts, "version", return_value="0"):
            with self.assertRaisesRegex(artifacts.InferenceError, "RUNTIME_VERSION_MISMATCH"):
                artifacts.runtime_versions()

    def test_notebook_feature_function_is_verbatim_and_prediction_only(self):
        source = inspect.getsource(notebook_features.build_weekly_features)
        self.assertEqual(hashlib.sha256(source.encode()).hexdigest(), "8ea8d9384973dcaa7aa1b886b10df63d2d79636d35db935027bcce5d6dbe868a")
        for node in ast.walk(ast.parse(source)):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                self.assertNotIn(node.func.attr, {"fit", "fit_transform", "train"})

    def test_recursion_appends_unrounded_predictions(self):
        captured = []
        names = INFO["feature_columns"]
        def builder(_history, _tables, _features):
            def build(rows):
                captured.append(rows.copy())
                frame = pd.DataFrame(0., index=rows.index, columns=[name for name in names if name != "sku_id"])
                frame["sku_id"] = rows.sku_id
                frame["week_start"] = rows.week_start
                return frame
            return build
        class Model:
            feature_names_in_ = names
            def predict(self, frame):
                self.assert_order = list(frame.columns)
                return np.full(len(frame), np.log1p(12.3456789))
        tables = {"menu": pd.DataFrame({"sku_id": ["SKU-M-TEST"]})}
        with patch.object(inference, "feature_builder", builder):
            result, asof = inference.forecast(Model(), INFO, history(), tables, 8)
        self.assertEqual(len(result), 8)
        self.assertEqual(asof.date().isoformat(), "2026-11-22")
        self.assertAlmostEqual(captured[1].iloc[-2].target_qty, 12.3456789)
        self.assertEqual(result.forecast_qty.iloc[0], 12.346)
        self.assertTrue(captured[0].iloc[-1].target_qty != captured[0].iloc[-1].target_qty)

    def test_future_reference_never_live(self):
        with self.assertRaisesRegex(artifacts.InferenceError, "CANNOT_BE_LIVE"):
            inference.envelope(pd.DataFrame(), pd.Timestamp("2099-01-04"), 1, "test", "validated_live", {})


class ActualArtifactTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model, cls.info, cls.versions = artifacts.load_model(ASSETS)
        cls.history, cls.tables = features.load_reference_data(ASSETS)

    def test_actual_pipeline_loaded_and_feature_identity(self):
        self.assertEqual(list(self.model.feature_names_in_), INFO["feature_columns"])
        self.assertEqual(self.model.n_features_in_, 50)
        self.assertEqual(self.model.steps[-1][1].__class__.__name__, "LGBMRegressor")
        self.assertEqual(self.info["target_transform"], "log1p")

    def test_actual_feature_preparation_no_current_target_leakage(self):
        # Same feature builder with different current-week targets must yield the
        # same model inputs for that week: every lag/rolling window is shifted.
        short = self.history[self.history.week_start >= self.history.week_start.max() - pd.Timedelta(weeks=8)].copy()
        build = features.feature_builder(short, self.tables, self.info["feature_columns"])
        target = short.week_start.max()
        left = build(short)
        altered = short.copy(); altered.loc[altered.week_start == target, "target_qty"] = 999999.
        right = build(altered)
        pd.testing.assert_frame_equal(left.loc[left.week_start == target, self.info["feature_columns"]].reset_index(drop=True), right.loc[right.week_start == target, self.info["feature_columns"]].reset_index(drop=True))
        self.assertTrue(left[self.info["feature_columns"]].isna().any().any())


if __name__ == "__main__":
    unittest.main(verbosity=2)
