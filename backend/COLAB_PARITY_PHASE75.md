# Phase 7.5 — Colab cleaning and feature parity

Verified locally on 2026-11-24, starting from Phase 7 commit
`853e87215f21e0560aca1baed2700dbef0806b6f`.
This phase is finalized in the separately authorized commit
`feat(forecast): add Colab parity cleaning and feature validation` after fresh
tests, typecheck and a production build. Live Forecast remains disabled.

## Source evidence

Read-only sources in Downloads:

- `Final_yet.xlsx` — the actual POS workbook, not a generated fixture.
- `StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward.ipynb`
  SHA-256 `a68755e0103a2dafc2ffc8d52e042e6657c08e70ea4697b1841d6eacadfeb3a2`.
- `StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb`
  SHA-256 `42e72f355cd2ff9537a32c9c1f0fada8e0271f247d122f6c86e283ac1dbae5ea`.
- The three already approved prepared/model/future-output ZIPs; existing
  SHA-256 checks remain in force before reading or loading them.

Notebook code was read as JSON. No original cell, upload, training, export or
purchase routine was executed. The existing fitted sklearn Pipeline and its
imputer/encoder/regressor remain unchanged. No dependency was added.

The offline run reads only the POS sheet from the workbook. Six model-context
tables come from the approved Prepared ZIP. It does not read customer/supplier
records or publish POS invoice keys. Reports contain counts, column names,
dates, menu SKUs for bounded parity differences, and source row numbers.

## Colab vs pipeline comparison

| Step | Before Phase 7.5 | Implemented / intentional difference | Verification |
| --- | --- | --- | --- |
| Raw workbook read | Backend consumed prepared CSV history | Read-only OOXML reader; cached formula values only; no macros/formulas executed | Actual workbook -> weekly golden; reader unit test |
| Header names | TS exact schema mapping; Python expected cleaned columns | Colab NFKC, Unicode letters/marks/numbers, lowercase, underscore, collision suffixes | Unit tests, actual POS header mapping |
| Whitespace/null | Partial field-level parsing | Colab trim, empty-string null, blank-row removal with counts | Unit tests and real source counts |
| Dates | ISO weekly rows only in Python | POS mixed/day-first + Excel 1900 serial; offset timestamps use Bangkok calendar time | Mixed/leap/Excel/UTC boundary tests |
| Numeric text | TS parser existed; no raw Python counterpart | Offline matches Colab `pd.to_numeric`; grouped comma conversion is separate and opt-in for reviewed Live rules | Missing/invalid/comma/zero tests |
| Duplicates | TS rejected verified logical duplicates | Offline reports and retains duplicates as Colab does; Live requires reviewed identity and blocks duplicate lines | Duplicate tests; real source 0 duplicates |
| POS status | Live required reviewed rules, Colab had none | Offline keeps `INCLUDED_POS_STATUSES=None`; Live never treats that as a net-sales rule | Status/null/refund tests; source has no status column |
| Raw vs net | No Python raw/net separation | Separate raw quantity, parsed quantity and nullable net quantity; cancelled rows have no claimed net quantity | Live-rule unit tests |
| Invalid rows | No Python row review report | Source positions, overlapping flags, partitioned exclusion reasons; whole invalid SKU/week target suppressed | Invalid-group/all-invalid tests |
| Weekly targets | TS aggregation existed; raw Colab equivalence unverified | Full Monday–Sunday coverage, group count=size requirement, no missing-zero fill | 5,798 actual weekly targets, exact |
| Lag/rolling/context values | Existing verbatim Future Notebook builder; column identity tests | Same builder; now compared against independently saved Colab values | 289,900 key/feature cells, all 50 columns |
| Pre-promotion lookback | Global eight-week request restriction | Calendar-derived earliest four full pre-promo weeks plus lag 8; explicit longer history permitted | Python + TS planning tests |
| Known-on | TS event gate but no Python raw-context guard | Reviewed columns/reference required; later-known plans/links excluded with counts, dangling links and invalid dates/numbers blocked | Known-on, FK/link, ambiguity tests |
| Training period | Caller-declared cutoff plus metadata warning | Artifact-bound derived cutoff used in Python and server gates; caller cannot invent an earlier date | Forged-cutoff tests |
| Recursive inference | Existing model runtime | Same 1–8-week loop, log1p inverse, unrounded recursive history | Actual 8-week forecast from newly cleaned data |

Header normalization is internal only. Supabase tables/columns are not renamed.
Live mapping must still come from reviewed actual schema. Offline alias precedence
matches Colab and reports ambiguous candidates; it is not an authorization to guess
Live column names. Live ambiguous date strings require an ISO source mapping.

Colab numeric conversion does not accept comma-grouped POS quantities. Offline
therefore flags such a value instead of changing the reference behavior. The
separate safe parser accepts e.g. `21,601.88` only under an explicit grouping policy,
never converting missing/invalid values to zero. Notebook NaN feature values still
reach the existing trained imputer. Malformed Live event inputs do not silently
inherit Notebook `coerce/fillna(0)` behavior.

## Actual data quality and parity

| Metric | Result |
| --- | --- |
| POS before / after generic cleaning | 310,289 / 310,289 |
| Blank / duplicate POS rows | 0 / 0 |
| Invalid date / missing SKU / invalid quantity | 0 / 0 / 0 |
| Observed status column | Absent in workbook and Prepared POS; `order_type` is not a status substitute |
| POS rows contributing targets | 307,573 |
| POS rows excluded | 2,716, all partial/outside complete boundary weeks |
| Raw date coverage | 2025-01-01 through 2027-12-31 |
| Complete weekly starts | 2025-01-06 through 2027-12-20, 155 weeks |
| Observed source menu SKUs | 48; future active forecast scope is 43 |
| Weekly rows | 5,798 |
| Weekly target parity | Passed, max absolute error 0 |
| Empty observed SKU/week slots | 1,642; left missing, not zero |
| Observed zero targets | 0 |
| Feature parity | 50 columns × 5,798 rows = 289,900 comparisons |
| Feature differences above threshold | 0 at absolute tolerance 1e-9; NaN patterns match |
| Largest numeric feature difference | 2.842170943040401e-14 (floating/CSV round-trip precision) |
| Recursive output | 43 active menus × 8 weeks = 344 rows |
| Forecast parity | First 4 weeks / 172 rows exact at 3 decimals; max error 0, tolerance 0.001 |
| Weeks 5–8 | Actual execution passed; no supplied Colab forecast reference for these weeks |
| Supabase Live readiness | Blocked |

The 1,642 missing grid slots are relative to every observed SKU across all 155
weeks. They are not proof of lost sales: introduction/retirement/availability
rules must be audited before claiming each is an expected active-menu week.
No zero-sales observations or artificial menu availability were manufactured.

Reports under the ignored `backend/runs/phase75/` directory:

- `cleaning_parity_report.json`: source hashes, row accounting, coverage,
  per-column errors/NaN counts, bounded difference examples, context quality,
  training period and Live blockers.
- `weekly_reconstructed.csv`: date/SKU/quantity only.
- `forecast_reconstructed.csv`: model output from reconstructed history.
- `excluded_source_rows.csv`: source row positions, reasons and flags only.

No generated dataset/report, ZIP or model is added to Git. Full row dispositions
are also returned in memory by `prepare_pos`; public review examples are bounded.
No anomalous row is silently deduplicated or discarded.

## Time identities and the current-model blocker

From Data Prep cells 15/19, the matching weekly dataset and approved metadata:

- Last training week starts **2027-05-17**, with data through **2027-05-23**.
- Derived training row count: **4,462**.
- Holdout starts **2027-05-24**.
- Offline forecast As-of Date / simulation date: **2027-12-26**.
- Data availability/known-on date: **unknown**, not inferred from file modification time.

These are source-derived training-period evidence, not an independently signed
artifact training manifest. Nonetheless they prohibit pretending this artifact
was trained before a November 2026 Live as-of date. Python and server code both
reject an invented earlier cutoff. Cutting future input rows alone cannot remove
future information already learned by a fitted model.

This artifact remains usable for the explicit reference simulation. A current
2026 Live deployment needs an approved compatible artifact trained by the actual
as-of, or independently verified provenance resolving the cutoff evidence. This
phase does not train or alter a model to achieve that.

## Integration with Phase 5B / 7

The existing authenticated repository, scope, contracts, Phase 5B aggregation and
Phase 7 coordinator remain the integration path. Phase 5B now exposes a cleaning
audit summary. `buildColabModelInput` joins its validated weekly draft to the six
approved context tables using the existing `ForecastV4ModelInput` contract, with
an optional server-owned `dataPreparation` evidence field. `v4-inference-server.ts`
uses this join rather than an unconditional hardcoded null input.

There are still no authorized raw item/archive/known-on context mappings in the
server configuration: context/evidence remain explicitly null. Therefore the real
server path continues returning blockers, never using a Workbook/ZIP fixture in
their place. No production inference endpoint or UI source default was changed.
Python validates Live preparation evidence before its first prediction; the
authenticated server gate also checks it before starting Python.

The old 8-week cap has been replaced with an explicit requested-history bound of
5 years, not an automatic broader query. Existing verified keyset, immutable
snapshot, row/page budgets and complete-coverage checks remain. If more source
rows are required than the current read budget allows, return a budget blocker;
use a reviewed server-side batch job before widening those limits. Missing
context-dependent weeks produce a blocker, not imputed values or a shortened
lookback. Menu availability/cold-start policy remains an owner-evidence question.

## Validation and remaining work

- Python tests **37 passed**: cleaning, mixed/Excel dates, quantities, duplicates,
  whole invalid weeks, status/coverage, known-on, joins, source tracking, cutoff,
  model/feature validation and actual offline parity report.
- TypeScript tests **198 passed**, including 8 new bridge/history/cutoff tests and
  regression for Auth, Forecast, advice, Messenger, History and Phase 5A–7.
- Total **235 tests**, no skips in this run. Whole-app typecheck, production build
  and `pip check` passed. Existing fitted-model feature-name warning after its
  ColumnTransformer remains; it did not change the parity results.

Remaining Live evidence: actual authenticated source audit; POS PK/Unique and
logical line grain; completed/cancel/refund/net rules; immutable source revision
and data availability; all six model context mappings and known-on revisions;
menu/recipe coverage; exact-day inventory; units, packs and pending PO meaning;
artifact training provenance suitable for the Live as-of. No fresh authenticated
Supabase read is claimed by these local Workbook tests.

Run from project root:

```powershell
& .\backend\.venv\Scripts\python.exe backend/audit_preparation.py
& .\backend\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```

The audit checks original hashes, reconstructs from the workbook, compares the
saved targets and features, and actually predicts eight weeks. It returns nonzero
on parity differences. If the workbook is absent it explicitly reports
`prepared_pos_csv_only` and `rawWorkbookParityAvailable: false`; this run used the
real workbook. An absent actual audit report is explicitly skipped in the
optional report test, not counted as an actual source pass.

From `frontend/`:

```powershell
node src/features/sophie-ai-experiment/scripts/check-phase75.cjs
npm.cmd run typecheck
```

## File inventory

New files:

```text
backend/audit_preparation.py
backend/COLAB_PARITY_PHASE75.md
backend/src/stocksophie_v4/cleaning.py
backend/src/stocksophie_v4/cleaning_audit.py
backend/src/stocksophie_v4/preparation.py
backend/src/stocksophie_v4/xlsx_source.py
backend/tests/test_cleaning.py
frontend/src/features/sophie-ai-experiment/colabPreparationBridge.ts
frontend/src/features/sophie-ai-experiment/colabPreparationBridge.test.ts
frontend/src/features/sophie-ai-experiment/scripts/check-phase75.cjs
```

Modified: backend CLI `__main__.py` and README; frontend
`authenticatedForecastPreparation.ts`, `forecastV4Model.ts`, `localV4Inference.ts`,
`localV4Inference.test.ts`, `liveForecastPipeline.test.ts`, `liveForecastPreflight.ts`,
and `src/lib/v4-inference-server.ts`. Model/Notebook originals, verbatim feature
function, Login/Navbar, database/schema/RLS, credentials and package locks were
not modified. The Phase 7.5 code/document commit is explicitly authorized;
no push, pull, merge, cherry-pick or purchase order.
