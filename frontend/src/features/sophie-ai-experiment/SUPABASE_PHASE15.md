# Phase 1.5 — Supabase read-only data preparation

## Scope and current status

New isolated adapters, repository, preparation report and mock tests. No existing
Forecast, advice engine, shared provider, login, route, layout, database or RLS
changes. No production inference, training, forecast UI integration, PO issuance
or history persistence is performed here.

Connection rechecked on 2026-11-23: Project URL matches
`hgzmglxmismrwvolvrpk`; a publishable key is present (value never logged).
Auth health returned 200; REST OpenAPI/schema returned 401. No table data was
downloaded. The supplied row counts/date ranges are user-provided evidence, not
independently revalidated in this implementation. The full 62,415-row SKU date
audit still requires an authorized read. Tests use synthetic fixtures only.

`@supabase/supabase-js` is installed at 2.119.2, matching the existing lockfile.
All direct dependencies were compared to lockfile versions with no differences.
An initial `npm ci` encountered a locked Next SWC binary; dependencies were restored
with `npm install --ignore-scripts --package-lock=false --no-audit --no-fund`.
No running process was terminated. npm reported a leftover locked cleanup
directory under node_modules; no manual deletion was attempted.

## Files and entry points

- `supabaseDataAdapter.ts`: exact column mapping, strict parsers, snapshot,
  weekly history, event context and normalized advice inputs.
- `supabaseForecastRepository.ts`: read-only repository; lazily reuses
  `../../lib/supabase.ts#getSupabaseClient`, or accepts the same existing client
  through `asReadClient`. Never creates a second SDK client.
- `supabaseForecastPreparation.ts`: quality-gated preparation report using
  `ForecastV4ModelInput` from Phase 1. No duplicate prediction contract.
- Matching `.test.ts` files: deterministic unit/mock integration tests.
- `scripts/check-supabase-phase15.cjs`: follows the Phase 1 compile-then-node-test
  runner pattern, emitting only into ignored node_modules/.cache.

## Exact mapping

| Source | Internal fields |
| --- | --- |
| POS | Order_DateTime → soldAt → date (Bangkok), Menu_SKU_ID → menuSkuId, Quantity → quantity, Promotion_ID → promotionId |
| Menu | SKU_ID → menuSkuId, SKU_Name → name |
| BOM | Menu_SKU_ID → menuSkuId, Ingredient_SKU_ID → ingredientSkuId, Quantity → quantity, UOM → unit, Unit_Cost ($) → unitCost, Extended_Cost ($) → extendedCost |
| SKU | Date → date, SKU_ID → ingredientSkuId, Closing_Stock → closingStock, Base_Unit → baseUnit |
| SKU_Master | SKU_ID → ingredientSkuId, SKU_Name → name, Base_Unit → baseUnit, Lead_Time_Days → leadDays, Safety_Days_Assumed → safetyDays, Min_Order_Purchase_Units → minimumPurchaseUnits |
| Purchase_Orders | Batch_ID → batchId, SKU_ID → ingredientSkuId, Order_Date → orderDate, Receipt_Date → receiptDate, Qty_Base → quantityBase, Status → status |
| Weekly_Summary | Week_Start → weekStart, Net_USD → netUsd |
| Promotion / Festival_Calendar | Explicit verified bindings required for id, startDate, endDate, knownOn, menuSkuId; exact database names are deliberately not guessed |

Defaults are limited to column names supplied by the user or observed in the
earlier Dashboard inspection. Each repository table additionally requires a
`VerifiedTable` with actual columns, a verified non-null unique key for pagination,
and date storage type for filters. Missing metadata fails before the network read.
No production PK/FK or POS line identifier has been asserted. `mock_line_id` and
calendar names in tests exist only in fixtures.

Usage after authorized schema verification:

```ts
const repository = createSupabaseForecastRepository(verifiedSchema, {
  asOfDate: "2026-11-22", today: "2026-11-23", mode: "historical_simulation",
});
const menus = await repository.getMenus();
const bom = await repository.getBOM();
const masters = await repository.getSkuMaster();
const stock = await repository.getInventorySnapshot("2026-11-22", masters.map(x => x.ingredientSkuId));
// Small windows only. Large jobs use streamSalesHistory on a server/worker.
const sales = await repository.getSalesHistory("2026-11-16", "2026-11-22");
```

Callers must obtain `today` from a trusted clock in Asia/Bangkok, and must not set
`mode: live` for the supplied synthetic/future source dataset. Modes preserve
`dataSource: supabase`; live maps to the existing contract's `model` source,
demo/historical_simulation map to `demo`. `validateRunScope` applies the existing
Forecast/inventory identity guard. This label alone does not imply inference ran.

## Validation behavior and synthetic examples

```text
{ Week_Start: "2026-11-16", Net_USD: "21,601.88" }
→ { weekStart: "2026-11-16", netUsd: 21601.88 }

{ Date: "2026-11-22", SKU_ID: "I1", Closing_Stock: "12", Base_Unit: "kg" }
→ { date: "2026-11-22", ingredientSkuId: "I1", closingStock: 12, baseUnit: "kg" }

"" / null → null, never zero; "1,00" / "NaN" / Infinity → error
"2025-02-29" / "2026-04-31" → error
"2026-11-22T18:00:00Z" → Bangkok date "2026-11-23"
```

Date-only strings retain their calendar date. Offset-aware timestamps and Date
objects convert to Bangkok; PostgreSQL timestamps without timezone are explicitly
interpreted as Bangkok local time. Verify that interpretation with the data owner
before configuring a timestamp column. No locale-dependent date guessing.

Inventory requires an explicit expected ingredient SKU catalog and exact as-of
day. An absent SKU marks missing; directly supplied earlier-only snapshots mark
stale. The repository reads only the exact day and returns missing when absent,
without silently searching an earlier day. Duplicate SKU/day rows fail even if
quantities match. No cross-day/batch SUM or UOM conversion is inferred. Advice
requires exact agreement between BOM, master and stock units. Missing/invalid
mandatory numeric values fail. Optional missing summary/cost values stay null.
Pending PO quantities always remain null/unknown until status, receipts and
purchase/base-unit semantics have been verified; they are never assumed zero.

Weekly targets use Monday–Sunday in Bangkok and exclude incomplete weeks.
Unknown menu SKUs, invalid quantities and future transactions fail. Missing
SKU/weeks stay absent and block preparation readiness, rather than becoming zero.
POS cancellation/return semantics and historical availability coverage need an
authoritative audit before marking source data ready. Menu seasonal availability
must be agreed before resolving missing weeks.

Promotion/festival context preserves only events known by as-of, including future
plans known at that date. Unknown known-on metadata blocks context readiness.
These source-event overlaps are not a reimplementation of the existing Python
50-feature builder. Raw main/archive/item context, model metadata and the existing
Python feature builder are still required. The preparation report always marks
`inferenceReady: false`; it never fabricates a forecast.

## Pagination, permissions and deployment

All methods select explicit quoted columns. Default pages are 500 rows, at most
1,000; collection stops with an error above 10,000 rows. POS batch iteration never
requests all 310,289 rows in one request. Range offsets advance by the actual
returned row count, supporting server caps below page size. Exact filtered counts,
unique ordering keys, duplicate checks and maximum pages protect against silent
truncation. Count changes during pagination fail. Offset paging is not MVCC:
same-count concurrent edits cannot all be detected. For reproducible bulk runs,
use a stable exported dataset or server-side read-only transaction/snapshot.

401/403/42501 become explicit permission errors. RLS may also legally return an
empty visible result; this cannot prove the physical table is empty. There is no
silent fixture fallback in production. Tests inject fixtures explicitly.
Service-role keys, database writes and policy changes are absent.

The current Next.js app uses `output: export`. A real server batch job cannot be
hosted by that static export alone. Phase 2 should use a separate trusted worker
or an explicitly reviewed server deployment; stream bounded windows, aggregate
weekly targets on that server, and expose only normalized results to the browser.
Use existing authorized user access and RLS. Do not embed privileged credentials
or add an inference route to the current static app as part of this phase.

## Verification

Run from frontend:

```text
node src/features/sophie-ai-experiment/scripts/check-supabase-phase15.cjs
node src/features/sophie-ai-experiment/scripts/check-forecast-v4.cjs
npm.cmd run typecheck -- --incremental false
```

Phase 1.5: 20 tests passed. Phase 1: 32 tests passed. No lint script or lint
dependency exists in the current package; lint is not claimed as run.

## Remaining integration gates / Phase 2

1. Obtain authorized schema metadata, PK/unique keys, date column types and actual
   Promotion/Festival/known-on bindings. Recheck table reads and RLS with the
   application's user role, without disabling protections.
2. Run the real date/numeric/duplicate/unit/coverage audit in batches; verify
   which future data is simulation and the POS completed/net-sales semantics.
3. Confirm menu SKU/workspace mapping, seasonal coverage and snapshot grain.
4. Verify PO lifecycle, received quantities, pack conversions and outstanding
   base quantity before changing pending PO unknown values.
5. Supply main/archive/promotion item links to the existing Python builder;
   verify feature order, artifact version and model metadata from Phase 1.
6. Connect normalized advice to the existing engine only after its pack size,
   review days, expiry batches and horizon requirements are met. The current
   advice DTO is preparation data, not an engine Snapshot or purchase command.
7. Design History persistence and access controls separately; this phase creates
   no tables and stores no real AI/Forecast history.
