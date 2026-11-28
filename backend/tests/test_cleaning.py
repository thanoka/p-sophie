from pathlib import Path
import json
import sys
import unittest
import tempfile
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import numpy as np
import pandas as pd
from stocksophie_v4.cleaning import LiveRules, clean_header, unique_headers, clean_sheet, prepare_pos, parse_dates, safe_number
from stocksophie_v4.preparation import required_history_start, audit_contexts, validate_live_preparation, compare_columns
from stocksophie_v4.features import CONTEXT_COLUMNS
from stocksophie_v4.artifacts import InferenceError
from stocksophie_v4.xlsx_source import read_sheet


def raw():
    return pd.DataFrame({"Order_DateTime": ["06/01/2025", "07/01/2025", "13/01/2025", "14/01/2025"], "Menu_SKU_ID": ["SKU-M-A"] * 4, "Quantity": [2, 3, 4, 5], "Status": ["Paid"] * 4, "Line_ID": [1, 2, 3, 4]})


def contexts():
    result = {name: pd.DataFrame(columns=sorted(columns)) for name, columns in CONTEXT_COLUMNS.items()}
    result["menu"] = pd.DataFrame({"sku_id": ["SKU-M-A"]})
    result["promotion"] = pd.DataFrame({"promotion_id": ["P1"], "start_date": ["2024-10-02"], "end_date": ["2025-12-31"], "type": ["Discount"], "discount_rate": [0.1], "fixed_discount_usd": [0]})
    return result


def prepare(frame=None, **options):
    return prepare_pos(raw() if frame is None else frame, coverage_start="2025-01-06", coverage_end="2025-01-19", **options)


class CleaningTests(unittest.TestCase):
    def test_nfkc_headers_collision_and_thai_preserved(self):
        self.assertEqual(clean_header(" ＳＫＵ  ID ($) "), "sku_id")
        self.assertEqual(unique_headers(["A B", "A_B", "A_B_2", "A B"]), ["a_b", "a_b_2", "a_b_2_2", "a_b_3"])
        self.assertEqual(clean_header("วัตถุดิบ ($)"), "วัตถุดิบ")

    def test_whitespace_empty_null_blank_row_and_source_tracking(self):
        frame = raw(); frame.loc[0, "Menu_SKU_ID"] = " SKU-M-A "
        frame.loc[len(frame)] = ["", " ", None, "", None]
        result = prepare(frame)
        self.assertEqual(result["report"]["blankRowsExcluded"], 1)
        self.assertEqual(result["prepared"].source_row.to_list(), [2, 3, 4, 5])
        self.assertEqual(result["cleaned"].sku_id.iloc[0], "SKU-M-A")

    def test_safe_numeric_missing_comma_and_invalid_do_not_become_zero(self):
        self.assertEqual(safe_number("21,601.88", grouped=True), 21601.88)
        for value in ["", " ", None, "bad", "1,2", np.inf, True]:
            self.assertTrue(np.isnan(safe_number(value, grouped=True)))
        self.assertEqual(safe_number(0), 0)
        self.assertTrue(np.isnan(safe_number("21,601.88")))

    def test_mixed_excel_dates_leap_and_bangkok_offset(self):
        dates = parse_dates(pd.Series([45663, "06/01/2025", "2025-01-06", "2024-02-29", "2025-02-29", "2025-01-05T18:30:00Z"]))
        self.assertEqual(dates.iloc[1], pd.Timestamp("2025-01-06"))
        self.assertEqual(dates.iloc[2], pd.Timestamp("2025-01-06"))
        self.assertEqual(dates.iloc[0], pd.Timestamp("1899-12-30") + pd.Timedelta(days=45663))
        self.assertTrue(pd.isna(dates.iloc[4]))
        self.assertEqual(dates.iloc[5], pd.Timestamp("2025-01-06T01:30:00"))

    def test_weekly_targets_complete_weeks_and_no_missing_zero(self):
        result = prepare()
        self.assertEqual(result["weekly"].target_qty.to_list(), [5, 9])
        self.assertEqual(result["weekly"].week_start.to_list(), [pd.Timestamp("2025-01-06"), pd.Timestamp("2025-01-13")])
        self.assertEqual(result["report"]["coverage"]["missingWeeksFilledWithZero"], 0)

    def test_invalid_quantity_invalidates_whole_group_with_accounted_rows(self):
        frame = raw(); frame["Quantity"] = frame.Quantity.astype(object); frame.loc[1, "Quantity"] = "bad"
        result = prepare(frame)
        self.assertEqual(result["weekly"].target_qty.to_list(), [9])
        self.assertEqual(result["report"]["qualityFlags"]["missing_or_invalid_quantity"], 1)
        self.assertEqual(result["report"]["rowsExcludedFromOfflineTargets"], 2)
        self.assertEqual(result["report"]["exclusionReasons"]["invalid_quantity_week"], 2)
        self.assertEqual(result["prepared"].exclusion_reason.iloc[0], "invalid_quantity_week")

    def test_partial_weeks_are_excluded_with_reason(self):
        result = prepare_pos(raw(), coverage_start="2025-01-07", coverage_end="2025-01-19")
        self.assertEqual(result["weekly"].target_qty.to_list(), [9])
        self.assertEqual(result["report"]["rowsExcludedFromOfflineTargets"], 2)

    def test_zero_is_observed_not_fabricated(self):
        frame = raw(); frame.Quantity = [0, 0, 4, 5]
        self.assertEqual(prepare(frame)["weekly"].target_qty.to_list(), [0, 9])

    def test_duplicates_are_detected_but_retained_for_colab(self):
        frame = pd.concat([raw(), raw().iloc[:1]], ignore_index=True)
        result = prepare(frame)
        self.assertEqual(result["report"]["duplicateRowsDetected"], 1)
        self.assertEqual(result["weekly"].target_qty.to_list(), [7, 9])
        self.assertEqual(result["report"]["duplicatesAutomaticallyRemoved"], 0)

    def test_offline_status_none_does_not_claim_net(self):
        frame = raw(); frame.Status = ["Cancelled", "Refund", "Paid", "Paid"]
        result = prepare(frame)
        self.assertEqual(result["weekly"].target_qty.to_list(), [5, 9])
        self.assertEqual(result["report"]["observedStatuses"]["cancelled"], 1)
        self.assertFalse(result["report"]["rawQuantityIsNet"])
        self.assertTrue(result["prepared"].net_quantity.isna().all())

    def test_live_without_rules_or_status_is_blocked(self):
        result = prepare(mode="live", as_of="2025-01-19", today="2025-01-20", menu_ids=["SKU-M-A"])
        self.assertTrue(result["weekly"].empty)
        self.assertIn("LIVE_CANCEL_REFUND_NET_RULES_NOT_VERIFIED", result["report"]["blockers"])

    def test_live_confirmed_status_filter_and_duplicate_refund_guards(self):
        rules = LiveRules("TEST ONLY", "status", ("paid",), ("cancelled",), ("refund",), ("line_id",))
        options = {"mode": "live", "rules": rules, "mapping": {"order_datetime": "order_datetime", "sku_id": "menu_sku_id", "quantity": "quantity"}, "coverage_reference": "TEST ONLY", "as_of": "2025-01-19", "today": "2025-01-20", "menu_ids": ["SKU-M-A"]}
        frame = raw(); frame.Status = ["Paid", "Cancelled", "Paid", "Paid"]
        result = prepare(frame, **options)
        self.assertEqual(result["weekly"].target_qty.to_list(), [2, 9])
        self.assertTrue(pd.isna(result["prepared"].net_quantity.iloc[1]))
        frame.loc[1, "Status"] = "Refund"
        self.assertIn("REFUND_RECONCILIATION_REQUIRED", prepare(frame, **options)["report"]["blockers"])
        duplicate = pd.concat([raw(), raw().iloc[:1]], ignore_index=True)
        self.assertIn("DUPLICATE_ORDER_LINE", prepare(duplicate, **options)["report"]["blockers"])

    def test_missing_menu_mapping_and_future_facts_remain_explicit(self):
        result = prepare(mode="live", menu_ids=["SKU-M-OTHER"], as_of="2025-01-12", today="2025-01-12")
        self.assertIn("UNMAPPED_MENU_SKU", result["report"]["blockers"])
        self.assertTrue(result["weekly"].empty)

    def test_promotion_baseline_requires_more_than_eight_weeks(self):
        self.assertEqual(required_history_start(contexts(), "2025-01-19", 8), "2024-09-02")

    def test_known_on_filters_later_plans_without_changing_offline_context(self):
        tables = contexts()
        for name in tables: tables[name]["known_on"] = "2024-01-01"
        tables["promotion"]["known_on"] = "2025-02-01"
        filtered, report = audit_contexts(tables, as_of="2025-01-19", horizon=4, mode="live", known_on_columns={name: "known_on" for name in tables}, reference="TEST ONLY")
        self.assertTrue(filtered["promotion"].empty)
        self.assertEqual(report["tables"]["promotion"]["rowsExcludedKnownAfterAsOf"], 1)
        self.assertEqual(len(tables["promotion"]), 1)

    def test_unknown_known_on_and_invalid_context_values_block_live(self):
        tables = contexts(); tables["promotion"]["discount_rate"] = tables["promotion"].discount_rate.astype(object); tables["promotion"].loc[0, "discount_rate"] = "bad"
        _, report = audit_contexts(tables, as_of="2025-01-19", horizon=4, mode="live")
        self.assertIn("INVALID_CONTEXT_NUMBER:promotion:discount_rate", report["blockers"])
        self.assertIn("CONTEXT_KNOWN_ON_NOT_VERIFIED:promotion", report["blockers"])

    def test_context_link_must_reference_verified_plan_and_menu(self):
        tables = contexts()
        tables["promotion_items"] = pd.DataFrame({"promotion_id": ["MISSING"], "menu_sku_id": ["SKU-M-UNKNOWN"]})
        _, report = audit_contexts(tables, as_of="2025-01-19", horizon=1, mode="live")
        self.assertIn("DANGLING_PROMOTION_LINK:promotion_items", report["blockers"])
        self.assertIn("UNKNOWN_CONTEXT_MENU_SKU:promotion_items", report["blockers"])

    def test_live_context_dates_require_explicit_iso_mapping(self):
        tables = contexts(); tables["promotion"].loc[0, "start_date"] = "02/01/2025"
        _, report = audit_contexts(tables, as_of="2025-01-19", horizon=1, mode="live")
        self.assertIn("AMBIGUOUS_LIVE_CONTEXT_DATE:promotion:start_date", report["blockers"])

    def test_live_runtime_does_not_trust_fabricated_training_cutoff(self):
        payload = {"dataAsOfDate": "2026-11-22", "dataPreparation": {"mode": "live", "dataSource": "supabase", "quantityMeaning": "team-confirmed-net-nonnegative", "rulesReference": "TEST ONLY", "trainingDataThrough": "2020-01-01"}}
        with self.assertRaisesRegex(InferenceError, "TRAINING_PERIOD_AFTER"):
            validate_live_preparation(payload, {"holdout_start": "2027-05-24"}, pd.DataFrame(), contexts())
        payload["dataAsOfDate"] = "2099-01-04"
        with self.assertRaisesRegex(InferenceError, "FUTURE_LIVE_ASOF"):
            validate_live_preparation(payload, {"holdout_start": "2027-05-24"}, pd.DataFrame(), contexts())

    def test_feature_difference_report_preserves_nan_and_reports_mismatch(self):
        frame = pd.DataFrame({"week_start": [pd.Timestamp("2025-01-06")], "sku_id": ["SKU-M-A"], "target_qty": [np.nan]})
        self.assertTrue(compare_columns(frame, frame, ["target_qty"])["passed"])
        other = frame.assign(target_qty=0)
        report = compare_columns(frame, other, ["target_qty"])
        self.assertFalse(report["passed"])
        self.assertEqual(report["columns"][0]["differenceExamples"][0]["actual"], None)

    def test_all_invalid_rows_are_accounted_for_instead_of_partial_sums(self):
        frame = raw(); frame.Order_DateTime = "not-a-date"
        result = prepare(frame)
        self.assertTrue(result["weekly"].empty)
        self.assertEqual(result["report"]["qualityFlags"]["invalid_order_datetime"], 4)
        self.assertEqual(result["report"]["rowsExcludedFromOfflineTargets"], 4)

    def test_live_requires_explicit_coverage_even_with_confirmed_status(self):
        result = prepare(mode="live", rules=LiveRules("TEST", "status", ("paid",), (), (), ("line_id",)), mapping={"order_datetime": "order_datetime", "sku_id": "menu_sku_id", "quantity": "quantity"}, as_of="2025-01-19", today="2025-01-20", menu_ids=["SKU-M-A"])
        self.assertIn("LIVE_COVERAGE_NOT_VERIFIED", result["report"]["blockers"])
        self.assertFalse(result["report"]["liveReady"])

    def test_ooxml_reader_uses_cached_values_and_never_executes_formulas(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "test.xlsx"
            with ZipFile(path, "w") as archive:
                archive.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="POS" sheetId="1" r:id="r1"/></sheets></workbook>')
                archive.writestr("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>')
                archive.writestr("xl/styles.xml", '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs><xf numFmtId="0"/></cellXfs></styleSheet>')
                archive.writestr("xl/worksheets/sheet1.xml", '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Quantity</t></is></c></row><row r="2"><c r="A2"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>')
            self.assertEqual(read_sheet(path, "POS").iloc[0, 0], 2)

    def test_actual_offline_golden_report_has_weekly_feature_and_forecast_parity(self):
        report = Path(__file__).resolve().parents[1] / "runs/phase75/cleaning_parity_report.json"
        if not report.exists(): self.skipTest("Run backend/audit_preparation.py for actual source parity first")
        data = json.loads(report.read_text(encoding="utf8"))
        self.assertEqual(data["dataQuality"]["posRowsBeforeCleaning"], 310289)
        self.assertEqual(data["weeklyParity"]["rows"], 5798)
        self.assertTrue(data["weeklyParity"]["passed"])
        self.assertEqual(len(data["featureParity"]["columns"]), 50)
        self.assertTrue(data["featureParity"]["passed"])
        self.assertTrue(data["forecastParity"]["passed"])
        self.assertEqual(data["forecastParity"]["rowsProduced"], 344)
        self.assertFalse(data["liveReady"])


if __name__ == "__main__": unittest.main(verbosity=2)
