# StockSophie Supabase handoff

StockSophie uses one Supabase client and one sign-in flow for its connected pages. Use the existing integrations in Storage Room, Orders & Suppliers, and Waste Report as examples when connecting another page.

## Run the app and sign in

1. Use Node.js 22 or newer. In `frontend/.env`, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the shared project's **Connect** dialog. Use the publishable key in browser code. Keep secret and service-role keys server-side. [Supabase project](https://supabase.com/dashboard/project/hgzmglxmismrwvolvrpk) · [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)
2. From the repository root, run these commands.

   ```sh
   cd frontend
   npm install
   npm run test:supabase
   npm run dev
   ```

   `test:supabase` checks that the app can reach the Auth endpoint. Sign in and open a connected page to check that your account can read the data.
3. Ask the project administrator for a confirmed email-and-password account in **Authentication → Users** and the permissions your page needs. Open `http://localhost:3000/login/` and use your own account. [Supabase password-based Auth](https://supabase.com/docs/guides/auth/passwords)

## Shared login and permissions

Login signs in with `auth.signInWithPassword()` through `getSupabaseClient()`. It opens Storage Room by default. A protected page can send users to `/login/?next=...` with its encoded route. Add that route to `signInDestinations` in the Login component so the app can return users to it after sign-in. [Login code](../frontend/src/features/login.tsx) · [Supabase client](../frontend/src/lib/supabase.ts)

Wrap connected page content in `SupabaseAccountGate` to wait for a session before loading rows. Supabase row-level security policies decide which rows each account can read. The shared project uses `operations_members` and `operations_role()` for operations viewers and operators. The waste writer allowlist is configured through `can_log_waste()`. [Account gate](../frontend/src/components/supabase-account-gate.tsx) · [Supabase data access](https://supabase.com/docs/guides/database/secure-data)

## Connected pages

### Storage Room

`/inventory/` opens the current `operations_lots` view for receiving and available lot balances. **Historical snapshots** opens Rack and Table views backed by `public."SKU"` and `public."SKU_Master"`. **Daily stock** in the Storage Room opens the count table using those same snapshots. The Stock date picker works across the snapshot views and initially shows the latest available date on or before today. [Inventory loader](../frontend/src/features/operations/inventory/data.ts) · [Storage access SQL](../backend/modules/operations/inventory/storage-room-access.sql)

After installing the stock management SQL, operations operators can confirm one physical count, confirm all remaining counts for the selected date, or add a SKU. Corrections update `SKU.Closing_Stock` and save the system and counted quantities in `stock_count_confirmations`. A catalog SKU appears in Daily stock when it has a dated row in `SKU`. [Daily stock management SQL](../backend/modules/operations/inventory/daily-stock-management.sql)

### Orders & Suppliers

`/purchasing/` requires an operations `viewer` or `operator` for its live tabs. **Orders** reads `public."Purchase_Orders"`, joins `SKU_Master` for ingredient names and units, and filters and pages through rows in Supabase. **Suppliers** groups rows from `public."Supplier"` by name and shows their ingredients, minimum orders, and lead times. Both live tabs are read-only. Recommendations, demo supplier settings, and demo documents use browser data. [Purchasing loader](../frontend/src/features/operations/purchasing/data.ts)

### Waste Report

`/waste/` reads `public."WasteReport"` and uses `SKU_Master` for ingredient names. A row is identified by `Date`, `Batch_ID`, and `SKU_ID`. Approved writers can log, edit, and delete with the `record_waste`, `update_waste`, and `delete_waste` database functions. Supabase validates the batch and calculates loss when an entry is logged or its date, ingredient, batch, or quantity changes. Deletion in the app requires **Continue** and then **Delete permanently**. [Waste loader](../frontend/src/features/operations/waste/data.ts) · [Waste form](../frontend/src/features/operations/waste/waste-dialog.tsx)

The shared project has these functions installed. For a new database with the matching tables and `SKU_Master` access, run the read policy, logging setup, and editing setup in that order. Include every authorized writer when setting the logging allowlist. [Read policy](../backend/modules/operations/waste/waste-report-access.sql) · [Logging setup](../backend/modules/operations/waste/waste-report-logging.sql) · [Editing setup](../backend/modules/operations/waste/waste-report-editing.sql)

## Connect another page

1. Confirm the exact Supabase table and column names, the primary key, and any foreign keys the page needs. Use the same casing in queries as in the database.
2. Keep the route under `frontend/src/app/(workspace)/`, the UI and `data.ts` loader under the relevant folder in `frontend/src/features/`, and any new policies or database functions under the matching domain in `backend/modules/`.
3. Reuse the shared client and sign-in gate. Select the fields the page displays and use a stable sort with pagination for large tables. Handle loading, empty results, and query errors in the page.
4. Grant page access through Supabase policies. For pages that write data, follow the Waste Report pattern with a database function that checks the caller and validates inputs. Refresh the view after a successful write.
5. Test as signed out, signed in with access, and signed in without the required permission. Compare a specific row in the app against the Supabase Table Editor. Run `npm run typecheck` and `npm run build` from `frontend` before sharing your change.
