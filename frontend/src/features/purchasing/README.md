# Orders & Suppliers workspace

Open `/purchasing/`, or use **Orders & Suppliers** in the bottom navigation.

By default, Orders & Suppliers reads the same persisted daily database forecast as `/forecast/`. Its ingredient demand, stock snapshot and supplier names come from database BOM, SKU and SKU_Master records. Missing data stays unavailable; no sample suppliers or quantities are substituted. See `backend/DAILY_FORECAST.md` for the daily training, storage and midnight trigger configuration.

Explicit legacy Forecast source selection remains available. LightGBM Simulation reads the completed `useSimulationForecast` result, keeping its full run horizon, ingredient SKU IDs, BOM demand, stock snapshot and shortage quantities. Workspace DEMO retains the older workflow described below.

Simulation supplier contacts and assignments start empty and are saved separately in `stocksophie-forecast-suppliers-v1`, keyed by ingredient SKU. The shared supplier editor supports contact edits, assignment, activation and deletion. Unknown pending orders and incomplete purchasing policies leave order quantities unavailable. Simulation documents remain unavailable because verified supplier pricing and pending orders are absent from this source.

Run `npm run typecheck` and `npm run test:purchasing` to check types and the actual archived eight-week forecast integration, including missing/mismatched runs and unknown PO handling.

- **Recommendations**: the existing shared analysis from original Forecast, BOM, and Inventory demo data. Select items, edit quantities, reject with a reason, and review/issue/download demo documents. The 7/14-day horizon is shared with Forecast and Sophie AI.
- **Suppliers**: add/edit supplier name, contact, phone, email, address and notes. Activate/deactivate suppliers, assign ingredients, and delete suppliers with no linked ingredients. Renaming synchronizes linked ingredient supplier names; removing an assignment sets it to Unassigned. Assigning an ingredient to another supplier replaces the previous assignment.
- **Documents**: view/download demo purchase documents issued during this browser session.

The recommendation table has been removed from Forecast; **Orders & Suppliers** links to this page. Sophie AI still uses the same analysis and can open the shared purchase editor. Overview cards summarize purchase needs, active suppliers, and session documents. The supplier directory includes search and status filters.

## Storage and compatibility

Supplier records are added to the existing `DemoProvider` state and `stocksophie-demo-v1` localStorage key. Initial records are derived from ingredient supplier names. Loading an older saved workspace merges missing supplier records without resetting stock, recipes, contacts, or existing supplier availability.

Supplier operations are local demo edits. No backend, external messaging, or real PO integration is introduced. Inactive or unassigned suppliers block preparation of new documents. Issued documents are immutable snapshots; later supplier edits do not rewrite them. Supplier and purchasing metadata changes invalidate open document previews and prior acceptance state.

All built-in website text, chat replies, warnings, forms, ARIA labels and new document exports are English. Thai chat keywords remain accepted as input; replies remain English. Existing user-entered supplier names, notes and rejection reasons are not translated or overwritten.

## Validation

Run `npm run typecheck` and `npm run build` from `frontend`.

For domain checks, compile the four tests with the installed TypeScript compiler:

```powershell
$testOutput = Join-Path $env:TEMP 'stocksophie-shared-tests'
& .\node_modules\.bin\tsc.cmd src/lib/suppliers.test.ts src/features/sophie-ai-experiment/adviceEngine.test.ts src/features/sophie-ai-experiment/sharedSnapshot.test.ts src/features/sophie-ai-experiment/purchaseDraft.test.ts --rootDir src --outDir $testOutput --module commonjs --moduleResolution node --target ES2020 --esModuleInterop --resolveJsonModule --skipLibCheck
if ($LASTEXITCODE -eq 0) {
  node (Join-Path $testOutput 'lib/suppliers.test.js')
  node (Join-Path $testOutput 'features/sophie-ai-experiment/adviceEngine.test.js')
  node (Join-Path $testOutput 'features/sophie-ai-experiment/sharedSnapshot.test.js')
  node (Join-Path $testOutput 'features/sophie-ai-experiment/purchaseDraft.test.js')
}
```

Supplier tests cover legacy migration, contact/status preservation, rename/reassignment, duplicate-name/email validation, and input immutability. Purchasing tests also verify inactive suppliers cannot prepare a document. Browser checks verify navigation order, no duplicate table on Forecast, English chat replies, supplier create/edit/deactivate/reload persistence and deletion of the temporary unused QA supplier.
