# Orders & Suppliers workspace

Open `/purchasing/`, or use **Orders & Suppliers** in the bottom navigation.

- **Recommendations**: the existing shared analysis from original Forecast, BOM, and Inventory demo data. Select items, edit quantities, reject with a reason, and review/issue/download demo documents. The 7/14-day horizon is shared with Forecast and Sophie AI.
- **Orders** shows Supabase purchase orders with filters and paginated results.
- **Suppliers** shows the Supabase directory and each supplier's ingredients, minimum orders, and lead times.
- **Documents**: view/download demo purchase documents issued during this browser session.

The Forecast link opens Recommendations. Sophie AI uses the same analysis and can open the shared purchase editor. Open **Demo supplier settings** on Recommendations to manage the suppliers used in that demo workflow.

## Storage and compatibility

Orders and Suppliers use the existing Supabase `operations_role()` check and read policies for viewers and operators. Demo supplier records use the existing `DemoProvider` state and `stocksophie-demo-v1` localStorage key.

Demo supplier edits are local to the browser. Inactive or unassigned suppliers block preparation of new demo documents. Existing demo documents are immutable snapshots.

The interface and document exports support English and Thai. Database values such as supplier names and descriptions display as stored.

## Validation

Run `npm run typecheck` and `npm run build` from `frontend`.

For domain checks, compile the four tests with the installed TypeScript compiler:

```powershell
$testOutput = Join-Path $env:TEMP 'stocksophie-shared-tests'
& .\node_modules\.bin\tsc.cmd src/lib/suppliers.test.ts src/features/intelligence/sophie-ai-experiment/adviceEngine.test.ts src/features/intelligence/sophie-ai-experiment/sharedSnapshot.test.ts src/features/intelligence/sophie-ai-experiment/purchaseDraft.test.ts --rootDir src --outDir $testOutput --module commonjs --moduleResolution node --target ES2020 --esModuleInterop --resolveJsonModule --skipLibCheck
if ($LASTEXITCODE -eq 0) {
  node (Join-Path $testOutput 'lib/suppliers.test.js')
  node (Join-Path $testOutput 'features/intelligence/sophie-ai-experiment/adviceEngine.test.js')
  node (Join-Path $testOutput 'features/intelligence/sophie-ai-experiment/sharedSnapshot.test.js')
  node (Join-Path $testOutput 'features/intelligence/sophie-ai-experiment/purchaseDraft.test.js')
}
```

Supplier tests cover legacy migration, contact/status preservation, rename/reassignment, duplicate-name/email validation, and input immutability. Purchasing tests also verify inactive suppliers cannot prepare a document. Browser checks verify navigation order, no duplicate table on Forecast, English chat replies, supplier create/edit/deactivate/reload persistence and deletion of the temporary unused QA supplier.
