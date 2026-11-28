# Phase 5D/6 finalization and Phase 7 preparation

Verified on 2026-11-24, branch `feature/atimet-forecast-v4-integration`.

## Completed commits

| Work | Commit | Reviewed files |
| --- | --- | --- |
| Phase 5D read-only Live Assistant | `1cebe5681426eb9715c760c2ab1b1b881a2075a1` | 16 |
| Phase 6 local LightGBM runtime | `1352ae7e269263d387b33d6e25eb50c2c8ebea28` | 18 |

Explicit file allowlists were staged and checked before each commit. No shared
hunks needed splitting. Credential-pattern/path checks passed. ZIP/joblib files,
`.venv`, `.env`, generated runs and model originals were not staged. Existing
tracked `.env` was not changed or included in either commit. There was no push,
pull, merge or cherry-pick. The working tree was clean immediately after both
commits. Phase 7 changes below were subsequently reviewed as a separate six-file
commit with fresh tests, typecheck and a production build, as requested by the owner.

## Current verification

- Existing Phase 1–5D tests: **158 passed**.
- Phase 6 TypeScript tests: **13 passed**, including adaptation of the actual
  344-row offline output; Python tests: **13 passed**; `pip check` passed.
- Actual Node -> Python inference rerun: **43 first-week rows**, matching the
  parity-verified reference. The check script now resolves `frontend/` regardless
  of the caller's current folder.
- Existing eight-week offline report: **344 rows**, first four weeks/172 rows
  exactly matching Colab at three decimal places (max/mean error 0). Weeks 5–8
  were recursively executed but have no supplied Colab reference. All are
  simulation data as of 2027-12-26, not a current Live run.
- New Phase 7 tests: **19 passed**, including a mock authenticated source bundle,
  source isolation, exact feature order, missing data, error handling, demand,
  cards, explicit History save and adaptation of actual eight-week output.
  The latter uses explicitly synthetic test BOM/inventory to validate arithmetic;
  those stock/demand amounts are not live business recommendations.
- Whole-app typecheck and isolated production builds passed for finalization and
  for the Phase 7 API addition. Build directories stay in the ignored node_modules
  cache. Next's automatically added tsconfig includes were removed afterward.
- A real isolated production HTTP server rejected unauthenticated requests to
  `action=phase7`, legacy inspection and Auth read-access with **401**, and
  `Cache-Control: private, no-store`. The temporary server was stopped afterward.
  This confirms unauthenticated protection, not a successful authenticated read.

## Phase 7 changes

New:

```text
liveForecastPipeline.ts
liveForecastPreflight.ts
liveForecastPipeline.test.ts
scripts/check-phase7.cjs
LIVE_FORECAST_PHASE7.md
```

Modified: `frontend/src/app/api/forecast-data/preparation/route.ts` only, to add
the bounded `action=phase7` inspection using the existing server Auth/client.
Existing `inspect` and `prepare` actions remain. No main UI, Login, Navbar,
Forecast model, Notebook, credentials or schema/RLS files were changed.

`runLiveForecastPipeline` reuses:

1. Existing server `getUser` verification and Phase 5B scope/date validation.
2. A trusted server source-provider port; no browser can submit a bundle or
   assertions that schema/known-on/training cutoff have been verified.
3. Phase 6 `executeAuthenticatedLocalV4` and the existing Python process port.
4. Existing CSV adapter and Forecast V4 Contract, with run/as-of/horizon/source checks.
5. Existing `analyzeForecastV4` for shared ingredient demand and advice.
6. Existing Messenger adapter for cards and stable Advice IDs.
7. A History payload with explicit Live/Simulation origin for the existing async
   repository on a later explicit user save. Computation does not write History.

No second Forecast contract, advice algorithm, Messenger or History repository
was created. Missing advice inputs preserve a valid forecast while reporting an
advice blocker. Unknown PO stays unknown; incomplete BOM suppresses exact surplus;
unit conversion is never guessed. Preparation/inference errors return safe codes,
not raw exception text or substitute Demo results. Every result keeps
`liveEnabled: false`: this preparation does not turn on a production UI/provider.

The existing Phase 6 server preparation still deliberately has `input: null`:
the full live model-input provider is **not yet connected**. The new orchestration
can be tested with injected validated bundles; it cannot invent the missing
Supabase schema, tables or business rules to produce one.

The original Forecast contract represents simulation internally as `demo`.
The outer pipeline preserves `mode`, `simulationId`, data source and explicit
`sourceLabel: SIMULATION` so future UI callers must not present it as Live or
silently combine its History with Workspace Demo.

## Actual Supabase access status

The owner previously confirmed authenticated 8/8 one-row reads with HTTP 206 and
the expected policy user. That is retained as **owner-reported access evidence**.
It does not establish constraints, dataset coverage or business semantics.

The agent's current HTTP request to localhost:3000 Auth read-access had no
browser cookie and returned **401**. CLI requests do not share the user's browser
session. No browser cookie/token was extracted, session fabricated, password
requested or Service Role used. Therefore, this phase has **no newly verified
authenticated live rows, date coverage or stock amounts** to report.

The new preflight reuses the existing authenticated read inspection: one-row
samples of Menu, BOM, POS, SKU, SKU_Master, Promotion, Festival_Calendar and
Purchase_Orders, plus one min and one max date endpoint for POS/SKU (12 bounded
queries total after Auth). It returns only read statuses, counts, field shapes
and dates. Future endpoint dates are diagnostic metadata, never inference input.
Successful sampling does not turn `constraintsVerified` or `rlsVerified` true.
Empty means no RLS-visible row, not a claim that the physical table is empty.
The response always keeps `forecastReady: false` and does not execute Python.

### Repeat with the real browser session

Sign in normally and run this **same-origin read-only** request in the browser
Developer Console, or open the URL in that signed-in browser:

```javascript
const response = await fetch('/api/forecast-data/preparation/?action=phase7&mode=live&asOfDate=2026-11-22&historyStart=2026-09-28');
console.log(response.status, await response.json());
```

The normal cookie is sent automatically; do not copy or paste tokens. These dates
are a complete Monday–Sunday eight-week request, not a claim of data availability.
Expected authenticated response is **422 with explicit readiness blockers** plus
per-table Success / Empty / Permission / Auth / Connection / Schema outcomes.
Missing Session gives 401; Auth service failure 503; invalid/future Live scope 400.
No inference, History write or purchase order occurs during this inspection.

## Evidence still required before Live

| Area | Required evidence / next action |
| --- | --- |
| POS pagination | Authorized PK/non-null Unique constraint export and line grain, not a passing sample or guessed datetime/SKU tuple |
| Reproducible reads | Owner-confirmed immutable dataset revision plus RLS-visible complete window coverage |
| Cancel/refund | Exact status column/values, completed net-quantity meaning, duplicate-line identity and refund reconciliation |
| Menu/BOM/master | Confirmed IDs/FKs, complete intended menu scope and audited recipe completeness |
| Inventory | Exact same As-of Date per ingredient, no duplicate SKU/day summing, matching base units and documented conversions |
| Purchase orders | Status and remaining quantity semantics, when those facts became known, expected receipt timing and coverage as of the run |
| Packs/MOQ | Base units per purchase unit, purchase unit meaning and historical known-on reference |
| Model context | Actual mappings/coverage for menu, promotion, promotion_items, promotion_archive, promo_archive_items and festival_calendar |
| Future information | Known-on/revision history for every event and plan; only announcements known at as-of may describe future dates |
| Feature parity | Compare all 50 **values and semantics**, categorical/NaN treatment and recursive updates, not just column names |
| History depth | Phase 5B currently bounds a window to 8 weeks. Notebook pre-promotion averages may require earlier four-week windows before a long-running promotion starts. Establish required context-dependent history depth before claiming live parity; do not zero-fill it or silently broaden reads |
| Model training | Document actual trained-through date <= Live As-of Date. Metadata's 2027-05-24 holdout start alone does not prove this for November 2026 |
| Deployment | Local Python/artifact availability, resource/concurrency/cancellation limits and audited artifact distribution |

Use the already checked read-only `scripts/read-phase5b-schema.sql` through an
authorized SQL Editor, and obtain owner-confirmed business rules separately.
No request for secret keys is needed. Keep main Forecast, advice UI and History
Live selection disabled until actual authenticated end-to-end source validation,
feature parity, inference and operator review have passed.

## Run Phase 7 tests

From `frontend/`, after producing the ignored Phase 6 reference run:

```powershell
$env:STOCKSOPHIE_OFFLINE_RESULT = 'C:\Users\atime\p-sophie\backend\runs\reference-8w\inference_report.json'
node src/features/sophie-ai-experiment/scripts/check-phase7.cjs
npm.cmd run typecheck
```

Without that environment variable the actual-output test is explicitly skipped.
Unit/mock tests never write real Supabase records. Phase 7 is finalized with the
separately authorized commit `feat(forecast): add live forecast orchestration and preflight validation`.
Live Forecast remains disabled; finalization does not certify the missing data
cleaning, business-rule or authenticated live-feature parity evidence above.
