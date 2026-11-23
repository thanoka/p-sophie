# Forecast V4 — Model Integration Preparation

## Scope

เอกสารนี้สรุปจาก `StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb`, `model_info.json`, และ ZIP ผลรอบ ที่ตรวจสอบแล้วใน Downloads โดยไม่มีการฝึกโมเดลใหม่ โหลด joblib ใน browser หรือแก้ artifact เดิม

## Model Identity

- `model_info.json.selected_variant` / `run_manifest.json.model_variant`: `Log_L2` (variant name, not a unique trained artifact version; use SHA256 until the team assigns a version)
- `target_transform`: `log1p`
- `loss`: `regression`
- Forecast horizon: 1–4 weeks in the sample run; contract supports 1–8 weeks
- Run stock as-of: `2027-12-26`
- First forecast week: `2027-12-27`
- End date: `2028-01-23`
- Last observed week: `2027-12-20`
- These values are a historical/synthetic 2027–2028 scenario and must never be presented as a current forecast or combined with the 2026 inventory snapshot.

## Feature Columns in Exact Order

1. `sku_id`
2. `sales_lag_1w`
3. `sales_lag_2w`
4. `sales_lag_4w`
5. `sales_mean_prev_4w`
6. `week_sin`
7. `week_cos`
8. `sales_lag_3w`
9. `sales_lag_8w`
10. `sales_mean_prev_2w`
11. `sales_mean_prev_8w`
12. `sales_std_prev_4w`
13. `sales_trend_vs_4w`
14. `promo_global_active_count`
15. `promo_sku_active_count`
16. `promo_sku_active_days_sum`
17. `festival_active_count`
18. `festival_days_in_week`
19. `festival_v3_flag`
20. `festival_v3_days`
21. `festival_v3_events`
22. `days_until_festival`
23. `days_after_festival`
24. `festival_type_chinese`
25. `festival_type_thai`
26. `festival_type_thai_buddhist`
27. `festival_type_thai_public_holiday`
28. `festival_type_western`
29. `promo_v3_count`
30. `promo_v3_days`
31. `promo_v3_max_discount_rate`
32. `promo_v3_max_fixed_discount_usd`
33. `festival_promo_flag`
34. `promo_v4_active_count`
35. `promo_v4_active_days`
36. `promo_v4_archive_active_count`
37. `promo_v4_main_active_count`
38. `promo_v4_max_discount_rate`
39. `promo_v4_max_fixed_discount_usd`
40. `promo_v4_days_since_start`
41. `promo_v4_days_until_end`
42. `promo_v4_days_to_next_start`
43. `promo_v4_days_since_prev_end`
44. `promo_v4_prepromo_avg_4w`
45. `promo_v4_pre_window_14d`
46. `promo_v4_post_window_14d`
47. `promo_v4_festival_overlap`
48. `promo_v4_type_bundle`
49. `promo_v4_type_discount`
50. `promo_v4_type_other`

## Target Transform and Output

- Training target: `log1p(quantity)`.
- Notebook inference uses `expm1(clip(prediction, -20, 20))`, then `maximum(prediction, 0)`, and rejects NaN/Inf. It exports CSV quantities rounded to 3 decimal places. The adapter preserves the exported values.
- The reverse-transform result must be finite and nonnegative.
- Output is a weekly menu sales count (`units`), not kg, g, purchase packs, or inventory base units. The CSV and menu sheet have no physical unit column. The fixture explicitly declares this interpretation; physical unit normalization and real workspace SKU mapping require team review in Phase 2.

## Feature Construction

- Aggregate historical sales by menu SKU and ISO week.
- Lag features derive from 1, 2, 3, 4 and 8 prior observed/predicted weekly values.
- Rolling means use `matrix.shift(1).rolling(n, min_periods=n).mean()` for n=2,4,8. Four-week standard deviation uses Pandas `.std()` (sample std, ddof=1). Missing weeks stay NaN, not zero.
- Trend is `matrix.shift(1) - matrix.shift(1).rolling(4, min_periods=4).mean()`.
- Calendar uses ISO week number: `sin(2*pi*week/52.1775)` and `cos(2*pi*week/52.1775)`.
- Promotion and festival feature families reflect information known before that future week.
- Promotion features use main/archive definitions and SKU links, week overlap counts/days, maximum discounts, distance to start/end, 14-day pre/post flags, type flags, and festival overlap. Pre-promotion average uses exactly 4 finite weekly values before the promotion start (otherwise NaN); active promotions average the available pre-promotion averages.
- Festival features use calendar ranges, overlapping days, event counts, type flags, and distances before/after festivals. The full algorithm remains in `build_weekly_features` in the original Notebook; this phase does not reimplement it in TypeScript.
- Notebook passes `future[FEATURES]` directly to `model.predict`. It does not explicitly cast `sku_id` to category in this inference notebook. Verify the existing joblib model/pipeline's categorical handling and compatible Python package versions before extraction; do not invent encodings or reorder columns.

## Recursive Forecast

1. Read `weekly_sales_dataset.csv` requiring `week_start`, `sku_id`, `target_qty`; normalize SKU strings, coerce quantities and drop missing targets, reject duplicate SKU/week and negative values. Last observed Monday is `2027-12-20`, as-of is Sunday `2027-12-26`.
2. Build week 1 features from observed history and known future promotion/festival context.
3. Intersect historical SKUs with the menu sheet, filter availability dates per future week, append that week's NaN target placeholders, rebuild features, select exact `FEATURES`, predict and reverse the target using the formula above.
4. Append week 1 prediction to the SKU history and rebuild lag/rolling features.
5. Repeat for week 2, 3 and subsequent horizon weeks.
6. In week 1 the model can use observed history; future weeks use prior predictions.
7. No synthetic extrapolation beyond the model's declared horizon may occur silently.

## Input/Output Schema for a Future Python Service

These are proposed transport-neutral types (`forecastV4Model.ts`), not an existing API. No backend framework has been selected. The feature builder currently loads all 10 sheet names, including BOM, SKU, SKU master and purchase orders; isolate the six prediction-context tables before connecting a forecast-only runner. Do not run notebook setup/training or downstream purchasing cells.

Input:

```json
{
  "runId": "string",
  "modelVersion": "Log_L2",
  "dataAsOfDate": "YYYY-MM-DD",
  "horizonWeeks": 1,
  "featureColumns": ["sku_id", "... remaining 49 columns in exact order above ..."],
  "historyWeekly": [{"week_start": "2027-12-20", "sku_id": "SKU-M-BG001", "target_qty": 50}],
  "contextTables": {
    "promotion": [], "promotion_items": [], "promotion_archive": [],
    "promo_archive_items": [], "festival_calendar": [], "menu": []
  }
}
```

Python output boundary: UTF-8 `forecast_future_weekly.csv` plus `run_manifest.json` and matching `model_info.json`. The observed CSV header is:

```text
week_start,menu_id,horizon_wk,forecast_qty,promo_v4_active_count,festival_v3_flag
```

`week_start` is Monday YYYY-MM-DD; `menu_id` is a source menu SKU; `horizon_wk` is integer 1–8; `forecast_qty` is finite, nonnegative menu units. Two event columns are diagnostics, not demand. The manifest supplies dates, model identity, method, transform and declared horizon. Run ID is assigned locally because the source has no run ID.

Adapter output example (one weekly record):

```json
{
  "run": {
    "runId": "stocksophie-future-forecast-advice-v4-demo",
    "modelVersion": "Log_L2", "targetTransform": "log1p", "forecastMethod": "recursive",
    "sourceType": "demo", "status": "historical_synthetic_demo",
    "dataAsOfDate": "2027-12-26", "lastObservedWeek": "2027-12-20",
    "firstForecastWeek": "2027-12-27", "forecastEndDate": "2028-01-23",
    "horizonWeeks": 4, "fixtureLabel": "historical-synthetic-demo",
    "sourceFile": "forecast_future_weekly.csv"
  },
  "forecasts": [
    {
      "menuSkuId": "SKU-M-BG001",
      "workspaceMenuId": null,
      "weekStart": "2027-12-27",
      "weekEnd": "2028-01-02",
      "horizonWeek": 1,
      "forecastQuantity": 54.033,
      "unit": "units"
    }
  ]
}
```

This is an excerpt; the validated bundled run contains 172 records, not just this one. Run-level metadata and weekly rows can later map to separate Supabase tables with run ID as a foreign key; no database changes are made here.

The actual backend framework, API framework and inference process are deliberately not selected in this phase.

## Validation and Safety

- Reject NaN, Infinity, negative quantities, unknown SKU IDs and unknown/duplicate SKU mappings.
- Require an exact ordered `feature_columns` set at inference time.
- Require declared model version, target transform and run metadata to match.
- Require future promotion/festival inputs to be complete and known at prediction time.
- Keep inventory as-of dates separate; never reconcile forecasts with mismatched stock snapshots.
- Evaluation currently uses 4-fold expanding walk-forward; the declared last 20% holdout is not evaluated.
- `forecast_future_weekly.csv` is a scenario/demo artifact, not a live forecast.

## Phase 1 implementation and local checks

- `forecastV4Contract.ts`: run/weekly interfaces, status, source, horizon and inventory identity guard.
- `forecastV4Adapter.ts`: CSV/schema/numeric/SKU/unit/date/duplicate/coverage validation; deterministic sorted output; no missing-week extrapolation.
- `forecastV4Csv.ts`: local copy of the existing POS CSV reader, avoiding app fixture and alias dependencies. Shared `pos.ts` remains untouched.
- `forecastV4Model.ts`: proposed Python request types and model metadata validator.
- `forecastV4Fixture.json`: source CSV, manifest, model info, 43-SKU catalog checked against `sheets/09_menu.csv`, source SHA256 hashes. No inventory or purchase data.
- `forecastV4DemoData.ts` / `ForecastV4Demo.tsx`: offline demo loader and isolated table component, not mounted in the main app.
- `forecastV4Adapter.test.ts`: tests include all 1–8 horizons, actual 172-row result, invalid/missing data, mapping/units, and inventory/source isolation.
- `scripts/import-forecast-v4-fixture.ps1`: explicit local-only ZIP-to-browser-fixture conversion. Reads archives without executing notebook/joblib or changing source artifacts.
- `scripts/check-forecast-v4.cjs`: compile isolated experiment with installed TypeScript, run Node tests, generate standalone HTML preview in ignored `node_modules/.cache/forecast-v4-phase1/`.

From `C:\Users\atime\p-sophie\frontend`:

```powershell
node src/features/sophie-ai-experiment/scripts/check-forecast-v4.cjs
npm.cmd run typecheck -- --incremental false
```

Open `frontend/node_modules/.cache/forecast-v4-phase1/forecast-v4-demo.html` in a browser after the first command. No new route, server, Downloads access, login, or Supabase is needed for that preview.

Validation on this workspace: isolated TypeScript compilation and all 32 Node tests pass. Full-project typecheck reports `src/lib/supabase.ts(1,51): TS2307 Cannot find module '@supabase/supabase-js'`; that existing dependency is declared in package.json but unavailable in the local node_modules. No dependency installation or Supabase modification was performed in this phase.

Optional fixture regeneration from workspace root (explicit build-time import only):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File frontend/src/features/sophie-ai-experiment/scripts/import-forecast-v4-fixture.ps1 -SourceDirectory 'C:\Users\atime\Downloads'
```

The `Bypass` flag applies only to that process on machines that disable local PowerShell scripts. It does not change the machine policy.

## Phase 2 decisions and limitations

1. Agree on model artifact version/hash, Python environment and exact categorical/NaN behavior; extract and parity-test the existing feature builder and recursive loop without retraining.
2. Agree on a backend framework and inference transport. Add validation of raw context table schemas and feature-by-feature parity before any API is deployed.
3. Approve source-to-workspace SKU mapping and menu-unit meaning. No name-based guessed mappings are used; Phase 1 leaves `workspaceMenuId` null.
4. Decide expected SKU availability per horizon. Phase 1 requires every catalog SKU in every week and rejects incomplete runs; original notebook can vary active menus by availability dates.
5. Wire the as-of/source guard at the future inventory integration boundary. Phase 1 does not connect to `sharedSnapshot.ts`, the provider, or advice engine, so existing UI behavior is unchanged. Matching dates alone do not permit demo-to-real combinations.
6. Agree on event completeness/known-at-prediction metadata. Notebook only warns when the latest event end date is too early; this does not prove plan completeness or prevent information leakage.
7. Add persistence/history and real-data evaluation only after team agreement. Current sample demonstrates four recursive weeks; 5–8 week adapter support is tested with generated contract data, not model accuracy claims. The reported walk-forward evaluation is rolling one-week-ahead and does not establish recursive 8-week accuracy.
