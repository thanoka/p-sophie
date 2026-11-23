# Phase 5B — authenticated data inspection and bounded preparation

## Git baseline and actual access evidence

Separate commits created after 111 tests and typecheck passed:

- Phase 5A: `2e67a9038d75a7ec8af5c07347eb340a6ca84899`
- Authentication and tested Login/CSS/Logo: `6d18311f368b18c03104e97abce1d7cb11f3ac53`

The working tree was clean between these commits and the start of Phase 5B.
Each stage listed exact paths; no reset, clean, push, pull, merge or cherry-pick.
No environment file or credentials were staged. Phase 5B finalization was
authorized on 2026-11-24 as a separate commit after tests, typecheck, production
build and review of exactly its nine new files plus the repository change.

On 2026-11-24 the owner reported Browser login, refresh/session restore, logout,
protected routes, the reference UID match and all eight authenticated reads passed.
Each read returned HTTP 206 and one visible row. This confirms access, not complete
datasets, SQL types, constraints, relationships or net-sales semantics. The agent
did not replay that session or export Browser cookies/tokens into a terminal.

Earlier user-supplied totals were POS 310,289 and SKU 62,415 rows, both spanning
2025-01-01 through 2027-12-31. These are **previously supplied figures**, not new
Phase 5B measurements. Exact visible counts/ranges and completeness of the selected
history window remain to be established by the authenticated inspector and a team
coverage audit. Future dates may be inspected as metadata; they are never silently
included in Live model inputs.

The owner confirmed no additional schema/business evidence is available yet.
Accordingly `src/lib/forecast-preparation-evidence.ts` deliberately exports `null`.
No production key, status value, conversion factor, pack size or known-on column
was invented. A successful one-row sample cannot enable pagination.

## Existing-session inspection (manual authenticated execution pending)

After Login, open:

`/api/forecast-data/preparation/?action=inspect`

The new server-protected, no-store endpoint uses the existing request-scoped
Supabase client and verifies `getUser()`. It reuses the existing eight-table
one-row probe and makes four additional one-row extrema reads: minimum/maximum
`POS.Order_DateTime` and `SKU.Date`. Results contain only date ranges, counts,
column shapes/types observed in JavaScript, UID match boolean and status codes.
No raw orders, customer fields, tokens or passwords are returned. No new UI page
or navigation entry is introduced. Zero visible rows are not proof of an empty
physical table. Extrema are not proof that every date/record in between is valid.

This endpoint has not been run with the owner's Browser session by the agent.
Its authenticated behavior is covered with mocked clients; real range/coverage
results must not be inferred from those fixtures or the earlier 8/8 access check.

An explicit preparation request is:

`/api/forecast-data/preparation/?action=prepare&mode=live&historyStart=2026-11-16&asOfDate=2026-11-22`

Until reviewed evidence is configured, this returns HTTP 422 with
`TRUSTED_SCHEMA_AND_SEMANTICS_EVIDENCE_MISSING`, `modelInputDraft: null`, and
readiness false. No paginated reads begin. `mode=simulation` additionally requires
`simulationId` and owner-confirmed simulation classification. The server derives
today in Asia/Bangkok; it never trusts a client-supplied current date or manifest.

## Pipeline and safety gates

The preparation module reuses the existing repository, adapters, `weeklySales`,
inventory validation, context feature selection, and normalized advice structure.
It does not create a Forecast contract or alter model/advice inference logic.

- All eight tables require reviewed SQL column types, exact mappings, a non-null
  PK/unique constraint export, and one owner-confirmed immutable dataset revision.
  A sample is only observational, never authoritative constraint evidence.
- Repository pagination defaults remain compatible. Phase 5B opts into composite
  lexicographic keyset filters and ordered ranges starting at zero, using only
  reviewed key columns. Remaining-count consistency and duplicate/null/unsafe keys
  are checked. Keys must use reviewed simple identifiers; values are escaped as
  PostgREST literals. Unsafe numeric bigint keys must be returned losslessly as
  strings rather than rounded JavaScript numbers.
- Separate Data API calls are not an MVCC transaction. Same-count updates cannot
  be excluded by counts alone. Mutable datasets remain blocked until the team
  supplies a stable revision/export or designs a separately authorized consistent
  read service. No schema/RPC changes are made to obtain one.
- Windows must start Monday and end Sunday, span at most eight complete weeks,
  and be covered by an owner audit for this RLS scope. Live as-of cannot be after
  the server's Bangkok today. Simulation keeps a separate ID and source label.
- POS batches are at most 500 rows; total raw reads per table are capped at 20,000,
  collections at 5,000, and pages at 100. The route has a 45-second cancellation
  budget. Larger jobs require a separately scoped server/offline batch process.
  Counts use exact queries and can cost database work even when payloads are small.
- POS streams into weekly totals without collecting the entire sales window.
  Completed net nonnegative quantities require owner semantics; explicitly mapped
  cancelled statuses are excluded. Refund rows block output pending reconciliation
  rules; negative/invalid quantities, unknown statuses, duplicate logical order
  lines, unknown menu SKUs and out-of-window responses block output. Multiple valid
  lines of the same order are allowed. Missing SKU/weeks are not imputed as zero.
- Menu → BOM → ingredient references and duplicate BOM grain are validated.
  Inventory must be the exact as-of snapshot, with one row per SKU/day. Stock is
  never summed across days/lots and future snapshots are not substitutes.
- Unit conversion requires one explicit, dated, referenced factor. BOM quantity
  and per-unit cost are converted consistently; extended cost stays unchanged.
  Pack size and purchase unit remain null/Unknown when not confirmed. Lead time,
  safety days and MOQ use the existing validated numeric mappings.
- Pending PO remains null/Unknown by default. Known totals require a reviewed
  remaining-base-unit column, status meaning, status/quantity known-on date and
  complete as-of audit. Ordered quantity is not treated as remaining quantity.
  Unknown/future status knowledge never becomes zero. Confirmed complete empty
  pending sets may be zero only after those gates pass.
- Promotion/Festival require exact date and known-on mappings. Events learned
  after as-of are excluded, even if their dates would otherwise match. Future
  events are usable only when already known as-of. No synthetic events fill gaps.
- Warnings/blockers distinguish usable weekly data from incomplete advice inputs.
  `inferenceReady` is always false; a weekly history draft is not a prediction.

Pagination behavior follows [Supabase range documentation](https://supabase.com/docs/reference/javascript/using-modifiers-range),
[PostgREST pagination/count](https://docs.postgrest.org/en/v16/references/api/pagination_count.html)
and [reserved-character quoting](https://docs.postgrest.org/en/v13/references/api/url_grammar.html).

## Fixture-only weekly input example

The following is a synthetic test result, **not Live Supabase output**:

```json
{
  "dataAsOfDate": "2026-11-22",
  "historyWeekly": [
    {"week_start": "2026-11-16", "sku_id": "SKU-M-A", "target_qty": 10},
    {"week_start": "2026-11-16", "sku_id": "SKU-M-B", "target_qty": 4}
  ]
}
```

Three POS fixture rows were read: two completed rows and one cancelled row with
quantity 100, which was excluded. Shared ingredient BOM 200 g normalizes to 0.2 kg
only because that fixture includes conversion evidence. Stock is 5 kg on the same
as-of date, pack size is a fixture 5 kg/bag, and pending PO remains null/Unknown.

## Files

New:

- `authenticatedPreparationContract.ts`
- `authenticatedForecastPreparation.ts`
- `authenticatedDataInspection.ts`
- `authenticatedForecastPreparation.test.ts`
- `scripts/check-phase5b.cjs`
- `scripts/read-phase5b-schema.sql` (read-only metadata and aggregated quality queries; not executed)
- `src/lib/forecast-preparation-evidence.ts`
- `src/app/api/forecast-data/preparation/route.ts`
- This document.

Modified: `supabaseForecastRepository.ts` adds opt-in keyset pagination, read
budgets, cancellation, batch inspection and an audited sales-filter hook. Existing
offset callers, table names, columns and contracts remain compatible.

## Validation and prerequisites for Python LightGBM V4

Run `node src/features/sophie-ai-experiment/scripts/check-phase5b.cjs` from
`frontend/`, followed by the existing Phase 1–5A/auth scripts and
`npm run typecheck`. Tests use fixtures/mock transports only, never database writes.

Results: 15 Phase 5B tests and 111 existing Phase 1–5A/Auth tests passed (126 total).
Whole-application typecheck and the isolated Next.js production build passed.
Production HTTP checks without cookies returned 401 for both inspector/preparation
requests, 307 to Login for Forecast, and 200 for Login; responses were no-store.
These are server access checks, not a replay of the owner's authenticated session.
No lint command is configured, so a lint pass is not claimed.

Before enabling production preparation:

1. Run the supplied read-only metadata SQL through the team's authorized SQL
   Editor; obtain PK/unique keys, SQL types and FKs. No private credentials needed.
2. Confirm source classification, immutable revision, RLS-scoped full history
   coverage, POS logical line identity and cancel/refund/net-quantity semantics.
3. Confirm inventory grain/unit conversion, pack size, PO remaining-quantity and
   historical status knowledge, and Promotion/Festival known-on/archive mappings.
4. Populate the trusted server evidence with reviewed references. Do not use the
   fixtures, arbitrary Browser JSON or sampled uniqueness as production evidence.
5. Run authenticated inspection/preparation and record actual counts, ranges,
   rejected rows, coverage and quality. Keep Forecast and Sophie AI in Demo meanwhile.
6. Supply the existing LightGBM V4 artifact/runtime identity, exact ordered feature
   list and unchanged Python feature builder. The contract still needs six raw
   context tables: promotion, promotion_items, promotion_archive,
   promo_archive_items, festival_calendar and menu. Event summaries do not replace
   those raw tables. No model training or production inference API is added here.

## SQL verification groups

The SQL file contains only SELECT statements: PK/unique constraints (POS first),
columns/types, aligned foreign keys, SKU date-shape/duplicate-snapshot summaries,
PO status/remaining-column discovery, Promotion/Festival date-column discovery,
and base-unit/purchase-unit metadata. The snapshot example explicitly uses
2026-11-22; change that literal to the intended as-of date before running group 4b.
It never sums Closing_Stock or labels Qty_Base as pending quantity. Missing
candidate columns remain a missing-data finding, not a reason to invent fields.
Date shape checks are not full calendar validation. SQL Editor visibility may
differ from the app's authenticated RLS role; rerun the app inspector afterwards.
Only metadata and grouped summaries are returned, not customer/order records.

After verified results are available, populate the server-owned evidence module
with exact types, non-null unique-key order, mapping references and a confirmed
immutable dataset revision. Then use the existing authenticated preparation GET
with an explicit Monday-to-Sunday window: its keyset batches normalize only
owner-verified completed net sales, filter reviewed cancellation statuses and
block unreviewed refunds. Weekly totals retain gaps rather than zero-impute them.

For LightGBM feature coverage, match the existing artifact's exact ordered
feature_columns against the unchanged Python builder output, separately auditing
every raw context table, SKU/week, history window and known-on boundary. Missing
or nonfinite features and unknown provenance block inference. Once inputs pass,
the later inference integration should load the existing versioned model and
apply its existing transform/recursive horizon rules without fitting a model.
Production inference wiring is not added by this finalization.

Constraint inspection follows PostgreSQL's documented
[pg_constraint catalog](https://www.postgresql.org/docs/16/catalog-pg-constraint.html)
and [ordered array expansion](https://www.postgresql.org/docs/15/functions-array.html).
