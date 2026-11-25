# StockSophie local LightGBM V4 inference — Phase 6

Phase 7.5 adds a raw-source cleaning/parity audit; see
[COLAB_PARITY_PHASE75.md](COLAB_PARITY_PHASE75.md). Run
`backend/audit_preparation.py` with this project's venv Python from the project root.
The approved artifact's source-derived training period ends 2027-05-23; it must
not be relabeled as a model trained by a November 2026 Live as-of date.

Prediction-only local process; no training, database writes or HTTP listener.
Before this phase, backend contained placeholders only. No existing Python
inference process was found; port 3000 was the existing Next.js application.
The main Forecast/Messenger still use their existing source selection.

## Run on this Windows workstation

The isolated environment is installed in `backend/.venv` (Python 3.12.14).
From `C:\Users\atime\p-sophie`:

```powershell
& .\backend\.venv\Scripts\python.exe backend/run_v4.py --reference --weeks 8 --compare-colab --output-dir backend/runs/reference-8w
& .\backend\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v
```

The first command prints JSON and writes CSV, manifest and a report to the
ignored `backend/runs/reference-8w/`. PowerShell 5 `>` redirects as UTF-16;
use these UTF-8 output files for downstream consumers instead of redirecting JSON.
For another workstation, use an installed Python **3.12** executable to run
`-m venv backend/.venv`, then install the checked-in serving pins:

```powershell
& .\backend\.venv\Scripts\python.exe -m pip install --only-binary=:all: -r backend/requirements-inference.txt
```

Keep the original files in Downloads, or pass `--assets-dir` with their folder.
There is no automatic artifact download or copying into Git. `.venv`, runs,
ZIPs, joblib files and credentials are ignored. The original ZIP is 470,784
bytes and model entry is 468,816 bytes; team artifact storage policy is still
needed before distributing it. All model/reference archives are verified by
SHA-256 before use; only the approved model hash reaches joblib deserialization.

## Exact model and Notebook rules

- `global_v4_loss_model.joblib` is the original **sklearn Pipeline**, including
  its fitted ColumnTransformer, OneHotEncoder, SimpleImputer and LGBMRegressor.
  Load the complete Pipeline; do not replace its preprocessing with fresh fit.
- Variant `Log_L2`, regression loss, target `log1p`. Artifact identity is
  `sha256:b8c4089c0a2a4d9ff06b3248582dbd4a0b8187e49fe629488bf5653a85d9db65`.
- All **50 ordered feature names** are loaded from the original `model_info.json`
  and compared to `model.feature_names_in_`. Tests also compare them with the
  existing frontend `forecastV4Fixture.json`; there is no second Forecast contract.
- `src/stocksophie_v4/notebook_features.py` contains only the complete original
  `build_weekly_features` function, copied verbatim from Notebook cell 4. Its
  source hash is tested. No Notebook cells are executed. Source Notebook SHA:
  `42e72f355cd2ff9537a32c9c1f0fada8e0271f247d122f6c86e283ac1dbae5ea`.
- Request-local history/context globals prevent cross-request state reuse.
  Shifted lags 1/2/3/4/8, means 2/4/8, std 4, trend, seasonal, promotion and
  festival features follow the Notebook. NaN feature values are preserved for
  the trained imputer; absent feature columns and infinity are rejected.
- Six context tables: `menu`, `promotion`, `promotion_items`,
  `promotion_archive`, `promo_archive_items`, `festival_calendar`.
  Required headers are checked in `features.py`. No POS/customer/supplier
  detail is loaded by the offline reference runner.
- Weekly dates are date-only Monday–Sunday periods in business timezone
  Asia/Bangkok; no UTC conversion of these calendar dates. As-of is Sunday.
  JSON history is unique by SKU/week, numeric, nonnegative, finite and bounded
  at 25,000 rows. Context tables are bounded at 10,000 rows each.
- Recursion 1–8 weeks follows Notebook cell 6: intersect known menu SKUs and
  availability dates, predict in the exact feature order, then apply
  `max(expm1(clip(prediction, -20, 20)), 0)`. Append **unrounded** quantities to
  the next week's history; round only exported forecast quantities to 3 decimals.

## Actual validation on 2026-11-24

Model loaded and `predict` executed successfully with Python 3.12.14,
LightGBM 4.6.0, sklearn 1.6.1, numpy 2.0.2, pandas 2.2.3,
scipy 1.15.2, joblib 1.4.2 and threadpoolctl 3.6.0.
Only sklearn 1.6.1 was recoverable from the pickle. Other pins are an empirically
validated **serving environment**, not a claim about exact Colab training versions.
Model loading rejects sklearn version warnings and mismatched serving pins.
The Pipeline emits LightGBM's feature-name warning after its ColumnTransformer
produces an array; the outer 50-column identity is explicitly checked before
prediction. The warning did not change the parity results.

| Check | Observed result |
| --- | --- |
| Approved input | 5,798 weekly SKU rows + six source context tables |
| Offline output | 43 menus × 8 weeks = 344 rows |
| Reference as-of | 2027-12-26; always `historical_simulation` |
| Forecast period | 2027-12-27 through 2028-02-20 |
| Colab parity | First 4 weeks / 172 rows, exact keys and quantities |
| Max / mean absolute error | 0 / 0 at the Colab CSV's 3-decimal precision |
| Parity threshold | 0.001; passed |
| Weeks 5–8 | Actual recursive execution passed; no Colab reference supplied |
| Python unit + artifact tests | 13 passed |
| TypeScript/server preparation tests | 13 passed, including actual 344-row output adaptation |
| Node → Python process integration | 43 rows; matched parity-verified first-week output |
| Existing Phase 1–5D regression tests | 158 passed |
| Typecheck / production build | Passed; build isolated under ignored node_modules cache |
| Python dependency check | `pip check` passed |

For example, first week `SKU-A-BC001` = 9.080 menu units and
`SKU-M-AP002` = 11.184 menu units. These are model results from the reference
simulation, not current sales or Live Supabase forecasts. Although the user has
confirmed the business dataset's origin, the future-dated reference cannot
be treated as a current live snapshot. Parity reproduces inference, not accuracy
on new/live data or proof of the model's training cutoff.

## Next.js server preparation and verification

`frontend/src/lib/v4-python-process.ts` is server-only. It spawns the local
venv process without a shell and communicates the existing ForecastV4ModelInput
as bounded JSON over stdin/stdout. No Supabase credentials are passed to Python.
It has an abort signal, five-minute timeout, input/output limits and safe errors.
Optional server-only environment variables `STOCKSOPHIE_PYTHON` and
`STOCKSOPHIE_V4_ASSETS_DIR` must be absolute local paths; no `.env` was changed.
This process integration requires a local Node host with Python/artifact access;
it is not a supported serverless/Edge deployment design.

`frontend/src/lib/v4-inference-server.ts` reuses the existing request-scoped
Supabase client, `getUser` verification and Phase 5B authenticated preparation.
It deliberately returns blockers until trusted schema/semantics and all six
context tables with known-on coverage can be supplied. Browser JSON cannot
assert readiness. There is no new production inference endpoint or UI switch.
`localV4Inference.ts` adapts output through the existing Forecast V4 adapter:
the outer result records `local_lightgbm_v4` plus explicit simulation/live origin.
For compatibility, the old inner contract uses `demo` for simulation and `model`
only for validated live. It never silently falls back between sources.
Live additionally requires documented model training cutoff <= run As-of Date.

To repeat TypeScript and actual transport checks:

```powershell
# Project root: generate bounded, ignored reference JSON for the existing input contract.
& .\backend\.venv\Scripts\python.exe backend/scripts/export-reference-input.py
Set-Location frontend
$env:STOCKSOPHIE_OFFLINE_RESULT = 'C:\Users\atime\p-sophie\backend\runs\reference-8w\inference_report.json'
node src/features/sophie-ai-experiment/scripts/check-phase6.cjs
node scripts/check-local-v4-runtime.cjs
npm.cmd run typecheck
```

The test runner emulates Next's server-only module alias in its ignored Node
test cache; application code retains the real server-only boundary. Without
`STOCKSOPHIE_OFFLINE_RESULT`, the actual-output adaptation test is explicitly
skipped, not reported as an executed model test. Unit/mock tests use test-only
records; the separate transport command actually loads/predicts with the model.

## Blockers before Supabase Live

1. Reviewed SQL column types, PK/unique keys and immutable snapshot evidence,
   especially POS line identity for stable pagination (no guessed timestamp/SKU key).
2. Confirm cancel/refund/net-quantity rules, SKU mapping and complete weekly coverage.
3. Map and verify all six Notebook context tables, including promotion item/archive
   tables not yet proven available through the live repository. Confirm event
   known-on, revisions and full lookahead coverage. Unknown is not event-zero.
4. Verify the model's actual training cutoff and source dates against the requested
   Live As-of Date. `model_info.json` mentions holdout starting 2027-05-24;
   this alone does not prove a safe training cutoff for November 2026.
5. Validate exact-day inventory, BOM units, pack size, pending PO semantics and
   operator-reviewed advice readiness independently of menu-unit predictions.
6. Authenticated end-to-end inference with validated Supabase input remains pending;
   current offline tests do not reuse a browser session or claim live access.
7. Agree artifact distribution/hosting, resource limits, cancellation/concurrency,
   audit logging and deployment/runtime packaging before exposing an inference API.

No model/Notebook originals, database, RLS, Login, Navbar, routes or main Forecast
were changed. No new model was trained. No automatic commit or push.

## Phase 6 file inventory and original validation Git snapshot

New files (17):

```text
backend/.gitignore
backend/requirements-inference.txt
backend/run_v4.py
backend/scripts/export-reference-input.py
backend/src/stocksophie_v4/__init__.py
backend/src/stocksophie_v4/__main__.py
backend/src/stocksophie_v4/artifacts.py
backend/src/stocksophie_v4/features.py
backend/src/stocksophie_v4/inference.py
backend/src/stocksophie_v4/notebook_features.py
backend/tests/test_inference.py
frontend/scripts/check-local-v4-runtime.cjs
frontend/src/features/sophie-ai-experiment/localV4Inference.ts
frontend/src/features/sophie-ai-experiment/localV4Inference.test.ts
frontend/src/features/sophie-ai-experiment/scripts/check-phase6.cjs
frontend/src/lib/v4-python-process.ts
frontend/src/lib/v4-inference-server.ts
```

Modified in this phase: `backend/README.md` only. Existing Phase 5D changes
(three modified and thirteen new files) were preserved. The isolated build's
automatic tsconfig includes were removed and original line endings restored;
`frontend/tsconfig.json` has no final change.

At the end of initial Phase 6 development (before the separately requested
Phase 5D/6 finalization), branch `feature/atimet-forecast-v4-integration`, HEAD was
`b6ac773fc38d448c802847be8d46dc12764128c2`. That working tree had four modified
and thirty new files across both phases; staging area was empty. `git diff --check`
passed. ZIP/model/runtime/output files remain ignored, with no artifact or
credential added to the index.


## Operations integration reference

The following teammate handoff is retained for its module descriptions. This integrated branch uses the SSR Next.js server, not a static export. SQL files are reference-only; none were executed during integration.

# StockSophie Backend

Backend feature code belongs under `modules/sales/`, `modules/operations/`, or `modules/intelligence/`. Shared schemas, database infrastructure, and middleware belong under `shared/`.

The Storage Room access policy lives in [`modules/operations/inventory/storage-room-access.sql`](modules/operations/inventory/storage-room-access.sql).

The Waste Report access policy lives in [`modules/operations/waste/waste-report-access.sql`](modules/operations/waste/waste-report-access.sql).

The **Log Waste** database function and writer allowlist live in [`modules/operations/waste/waste-report-logging.sql`](modules/operations/waste/waste-report-logging.sql).

The waste edit and delete functions are installed by [`modules/operations/waste/waste-report-editing.sql`](modules/operations/waste/waste-report-editing.sql) after logging is enabled.

The frontend runs independently from `frontend/`.

## Operations with Supabase

The live Operations pages use the migration in
`modules/operations/migrations/001_live_operations.sql`. Install the migration
in the Supabase SQL Editor as the database owner. Assign the operator's existing
Supabase Auth user ID the `operator` role in `public.operations_members`.
`viewer` can read Operations and the historical imports. Use a distinct `pos`
identity for the POS integration. The application uses its publishable key and
the signed-in user session.

The migration initializes supplier names and SKU associations from the imported
catalog. Enter confirmed physical opening balances by SKU and lot. The
historical `SKU` daily closing balances are available at
`/operations/history/`. Live stock is the sum of available quantities in
`operations_lots`, with receipt and use-by date filters applied as needed.

### POS handoff

The POS integration calls `public.operations_command(request_id, action, details)`
with `action = 'post_sale'` as the `pos` identity. Use a stable UUID per incoming
sales line and send every required ingredient in one request.

```json
{
  "sale_line": "receipt-123-line-1",
  "sold_on": "2026-11-23",
  "ingredients": [
    { "sku_id": "YOUR_INGREDIENT_SKU", "quantity": "2.000" }
  ]
}
```

Use base units from `operations_catalog()`. The function deducts from the oldest
usable lots in a single transaction. Retrying the same request ID with the same
payload returns the previous success without deducting again. If an ingredient
has insufficient stock, the entire deduction rolls back. A sale line already
recorded with a different request ID is rejected.
