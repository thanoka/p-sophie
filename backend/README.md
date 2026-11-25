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
