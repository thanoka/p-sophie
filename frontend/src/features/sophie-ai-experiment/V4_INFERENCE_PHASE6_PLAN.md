# Phase 6 preparation — existing Python LightGBM V4, no retraining

## Actual files inspected on 2026-11-24

All four requested files exist under `C:\Users\atime\Downloads` and were read
without extracting, executing Notebook cells or unpickling the model.

| File | SHA256 |
| --- | --- |
| stocksophie_v4_loss_tuning.zip | b2eb8524b1895326652ce7f94d43d4b9046013c33898f1a4cdd8aac66802cd0d |
| stocksophie_prepared_v4.zip | 1cefb4fe46919e75ebe392cce1b09048831dc1b8db8cfb26d66d502025710961 |
| stocksophie_future_forecast_advice.zip | c8c30b829ee790114e07e2b5d80ea28595060c1d18026b2d5e038a8cdb75b27c |
| StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb | 42e72f355cd2ff9537a32c9c1f0fada8e0271f247d122f6c86e283ac1dbae5ea |

The model ZIP contains `global_v4_loss_model.joblib` (468,816 bytes) and
`model_info.json`. The actual model entry SHA256 is
`b8c4089c0a2a4d9ff06b3248582dbd4a0b8187e49fe629488bf5653a85d9db65`.
Use an artifact hash/version, not the nonunique variant name alone, for a future
production modelVersion. No artifact or Notebook was modified.

Prepared ZIP contains `weekly_sales_dataset.csv`, prepared POS, and source sheets
including Menu/BOM/SKU/SKU_Master/PO plus promotion item/archive links and festival
calendar. Archive headers/data are not evidence of the deployed Supabase schema.
No customer/transaction records were exported into this report or application.

The result ZIP contains forecast CSVs, ingredient demand, advice and run manifest.
Its source as-of is **2027-12-26**, last observed week **2027-12-20**, forecast
window **2027-12-27–2028-01-23**, four weeks. It is a future-dataset scenario relative
to the current date, not a current Live forecast or proof of fresh inference.

## Model and exact feature contract

Actual model metadata: variant `Log_L2`, loss `regression`, target `log1p` and
50 feature columns. Their exact order matches the existing Phase 1
`forecastV4Fixture.json.modelInfo.feature_columns` and is reused by
`v4InferenceReadiness.ts`. The complete ordered list and detailed original
algorithm remain in [FORECAST_V4_MODEL_PREPARATION.md](FORECAST_V4_MODEL_PREPARATION.md).
The feature list is not copied into a new forecast contract or reordered.

Families: SKU identity; 1/2/3/4/8-week lags; shifted rolling means and sample
standard deviation/trend; ISO-week sin/cos; main/archive promotion and SKU links,
discount/type/distance/pre-window features; festival types, overlap days and
event-distance features. Observed notebook uses shift before rolling and
`rolling(..., min_periods=...)`; missing history is not filled with zero.

Weekly target is `target_qty` grouped by source menu SKU and Monday week start,
in menu units. It is not an inventory base-unit or purchase-pack amount. Actual
net sales semantics must be verified before using Supabase POS as this target.

## Existing inference algorithm (read, not executed)

1. Load the existing model and ordered FEATURES from model_info.
2. Read weekly history, reject negative/invalid/duplicate menu-week records.
3. Build future week features with the unchanged `build_weekly_features`, using
   menu availability and event data known at the prediction as-of boundary.
4. Predict using `model.predict(future[FEATURES])`.
5. For log1p target apply `expm1(clip(prediction, -20, 20))`, clamp nonnegative and
   check finite values. The notebook exports quantities to three decimals.
6. Append the prediction into history, rebuild lag/rolling features and repeat
   recursively. Contract supports one to eight weeks; sample output covers four.

No TypeScript prediction formula, approximate substitute model or training step
was introduced. No current accuracy claim is made from a sample output archive.

## Required inputs and outputs

Reuse `ForecastV4ModelInput` from `forecastV4Model.ts`: runId, unique modelVersion,
dataAsOfDate, horizonWeeks, exact ordered featureColumns, historyWeekly and raw
contextTables. Six contexts are required: promotion, promotion_items,
promotion_archive, promo_archive_items, festival_calendar and menu. Validated event
summaries cannot replace those raw tables. Menu/SKU availability, historical
coverage and known-on/archive temporal semantics still need team evidence.

Reuse `forecastV4Contract.ts` and `forecastV4Adapter.ts` for output validation. The
existing CSV boundary is `week_start,menu_id,horizon_wk,forecast_qty,...` with a
matching run manifest/model_info. Require source SKU coverage, real run identity,
correct dates/units/horizon, finite nonnegative values and an as-of-compatible
inventory snapshot before advice. Demo/source-isolation guards remain active.

## Python runtime and unresolved parity

Notebook installation line requests lightgbm, scikit-learn, joblib, pandas and
matplotlib without pinned versions; numpy is imported/used. Exact training/serving
versions are not established by those names. Notebook language metadata only
identifies Python; it does not provide a pinned runtime. The workspace `python`
command was inaccessible, so no local Python package/runtime compatibility is
claimed and nothing was installed.

Before loading the approved joblib in an isolated backend, obtain compatible
Python/LightGBM/scikit-learn/joblib/pandas/numpy versions. Test pandas category
handling for sku_id (the notebook passes FEATURES directly), NaN handling,
feature-by-feature parity and recursive output parity against an approved fixture.
Do not invent encodings, fill missing values, alter features or refit the model.

## Implementation sequence and readiness tests

1. Finish reviewed Supabase schema/business/context evidence and authenticated
   bounded weekly preparation. Confirm at least eight prior weeks per SKU for
   the maximum lag and the feature builder's exact gap behavior.
2. Extract the original pure feature builder and recursive prediction loop into
   a backend module; exclude Notebook upload/setup, training, plotting and PO cells.
3. Pin the compatible runtime and approved artifact hash. Add parity tests for
   known-on boundaries, event archives, categorical values, NaN, rolling sample
   standard deviation, feature order and recursive steps. Use fixtures first.
4. Add a server-to-server authenticated inference transport with time/size budgets
   and request/run IDs only after the runner passes parity. No browser model load,
   database secret or service key is needed in frontend code.
5. Validate output through the existing V4 adapter, match as-of/source inventory,
   then call the existing Suggest & Advice engine and History interfaces. Release
   Live Forecast separately from the already useful stock Assistant categories.

`inspectV4InferenceReadiness` is a preparation report, not an inference runner.
It checks ordered feature metadata, unique artifact version, history chronology/
gaps, horizons and required context shape. Known-on/feature parity/runtime/categorical
audits remain explicit. `inferenceReady` always stays false while no runner is
connected, even if supplied input checks pass. Tests do not execute Python or
write to real Supabase. No Production Inference API is added in Phase 5D.
