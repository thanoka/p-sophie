# StockSophie

StockSophie is a Next.js and TypeScript app for a steakhouse manager. The default Demand Forecast trains a daily LightGBM model from authenticated database sales, with preparation on the application server. Forecast, Orders & Suppliers and Sophie AI share the saved result. The other workspace screens retain their existing data sources.

Daily forecast setup, model limitations, checks and the hosting-independent midnight trigger are documented in [backend/DAILY_FORECAST.md](backend/DAILY_FORECAST.md). Manual forecasting is available through the Forecast button. The external midnight schedule requires hosting and server-only configuration before activation.

Orders & Suppliers (`/purchasing/`) contains shared Forecast/BOM/Inventory purchase recommendations, an editable supplier directory, and demo purchase documents. Forecast links to Orders & Suppliers instead of duplicating its table. The interface and exported PDF documents support English and Thai.

Supplier contacts and ingredient assignments are saved with the existing browser demo data. Purchase selections, rejection reasons, and generated demo documents remain session-only. No orders are sent to suppliers and no real purchase orders are created.

## Run locally

Use Node.js 22 or newer.

```sh
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and sign in with an existing Supabase account. Run `npm run typecheck` for TypeScript checks and `npm run test:auth` for mocked authentication tests. Production requires a Next.js server: run `npm run build`, then `npm start`. Static hosting of `frontend/out/` no longer supports the server-side authentication checks.

## Supabase client

To configure access to a Supabase project, copy its Project URL and publishable key from the dashboard's **Connect** dialog into `frontend/.env`.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

Set the same public variables in the build and server runtime environments. This workspace validates the configured StockSophie project. Call the existing `getSupabaseClient()` from `frontend/src/lib/supabase.ts` in browser code. Request-scoped server clients use the same configuration and the signed-in user's cookies. The workspace still saves demo edits in local storage. See [authentication and manual verification](frontend/AUTHENTICATION.md) for deployment and RLS checks.

From the repository root, run `npm --prefix frontend run test:supabase` to check the Supabase Auth endpoint using `frontend/.env`. A successful check prints `Supabase connection OK (HTTP 200).`

## Purchase PDF export

Open an issued document under **Orders & Suppliers → Documents → View / download**,
then choose **Download PDF**. The app creates an A4 PDF directly in the browser,
using the immutable document snapshot and current app language. It embeds local
Noto Sans Thai fonts, repeats table headers across pages, and includes the
document ID, issue time in Asia/Bangkok, supplier groups, quantities, costs,
warnings, total and note. No document data is sent to a PDF service.

The export button shows progress, prevents duplicate clicks, and allows retry
after font loading or PDF generation errors. The PDF library is loaded only when
exporting. Font sources and redistribution terms are in `frontend/public/fonts/`.

Run `npm run test:pdf` from `frontend/` to generate English, Thai and 100-line
regression PDFs under `tmp/pdfs/` for visual review. Deploy the Next.js server
with its public assets, including `fonts/`. The PDF fonts are served by the
same host as the application.

Account authentication uses Supabase email/password login. Forecast, Sophie AI and
purchase documents still use Demo data. Documents are demo snapshots kept in the
current session; download PDFs before reloading. No real supplier orders are created.

## Project structure

```text
frontend/
  public/meals/   WebP photos for the demo menu
  src/
    app/          Next.js routes, shared layouts, and theme styles
    components/   Workspace shell, chart, and interface components
    data/         Editable JSON fixtures for sales and restaurant operations
    features/     Home, forecast, storage, waste, menu, promotions, and settings
    lib/          Frontend calculations, formatting, and CSV exports
backend/
  src/            Reserved for future backend code
  tests/          Reserved for future backend tests
  README.md       Backend folder guide
```

The demo snapshot is June 30, 2026. Forecasts and campaigns use illustrative values. The browser saves local edits to inventory, pricing, campaigns, and settings. Use **Settings → Reset demo** to restore the fixtures.

## Demo photography

The ten WebP files in `frontend/public/meals/` were made with the built-in image generation tool.

<details>
<summary>Image generation prompts</summary>

> Photorealistic menu photography for StockSophie, an elegant steakhouse. Make one landscape image of exactly four equal-sized rectangular photographs in a clean 2-by-2 grid. No gutters, no border, no text, no lines or captions. The split between cells must be precisely at the 50% width and 50% height. Each cell is a different complete photo, each dish centered independently with space around it. Top left: medium-rare grilled rib eye with a golden seared crust, few slices, rosemary and potatoes on a dark stoneware plate. Top right: classic beef cheeseburger with brioche, lettuce and a little house sauce beside a few fries. Bottom left: pan-seared salmon fillet with lemon and seasonal vegetables. Bottom right: Caesar salad with romaine, Parmesan and croutons. Editorial steakhouse photography, warm low-key directional lighting, very dark charcoal table and black plates, warm gold highlights, lifelike varied food textures, cohesive upscale aesthetic. No branding, no people, no typography.

> Photorealistic menu photography for StockSophie, an elegant steakhouse. Make one wide landscape image of exactly six equal-sized rectangular photographs in a clean 3-column by 2-row grid. No gutters, no border, no text, no lines or captions. Each cell must be equal and independently framed with the dish centered. Top row from left: herb-crusted lamb rack (several bone-in chops); beef ragu pappardelle pasta; Parmesan fries as a side on a black dish. Bottom row from left: grilled mixed seasonal vegetables as a side; a tall glass of house iced black tea with ice and a subtle lemon slice; a small ramekin of whipped herb butter. Warm low-key directional lighting and elegant dark restaurant food styling, black stoneware, charcoal table, warm gold highlights, natural editorial photography. No branding, no people, no typography.

</details>


## Operations integration reference

The following teammate handoff is retained for its module descriptions. This integrated branch uses the SSR Next.js server, not a static export. SQL files are reference-only; none were executed during integration.

# StockSophie

StockSophie is a Next.js and TypeScript demo for a steakhouse manager. Home shows sales, category, and waste charts. Storage offers rack and table views. The separate Waste Report tracks discarded stock. The menu includes meal photography, recipe editing, and pricing tools.

Orders & Suppliers (`/purchasing/`) shows purchase orders and the supplier directory from Supabase. The Recommendations tab contains shared Forecast/BOM/Inventory demo recommendations. The interface and exported PDF documents support English and Thai.

Demo supplier contacts and ingredient assignments are saved with the existing browser demo data. Purchase selections, rejection reasons, and generated demo documents remain session-only.

## Run locally

Use Node.js 22 or newer.

```sh
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Run `npm run typecheck` for TypeScript checks or `npm run build` for a static production export in `frontend/out/`.

## Supabase client

See the [Supabase handoff](docs/supabase-handoff.md) for the shared login, connected pages, and steps to connect another page.

To configure access to a Supabase project, copy its Project URL and publishable key from the dashboard's **Connect** dialog into `frontend/.env`.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_KEY
```

Set the same variables in the build environment for a deployed static export.

From the repository root, run `npm --prefix frontend run test:supabase` to check the Supabase Auth endpoint using `frontend/.env`. A successful check prints `Supabase connection OK (HTTP 200).`

### Storage Room

The Storage Room at `/inventory/` reads snapshots from `public."SKU"` and storage zones and supplier names from `public."SKU_Master"`. It defaults to the latest snapshot on or before today. The rack shows one box per SKU with positive closing stock. Each SKU can show its oldest FIFO batch as additional detail.

1. Create or confirm an email-and-password account in your project's **Authentication → Users**.
2. Open [storage-room-access.sql](backend/modules/operations/inventory/storage-room-access.sql), replace the example email with the accounts that should see stock, and run the script in the Supabase SQL Editor. Include every allowed email each time you run it.
3. Open `/login/` in StockSophie and sign in with that account. The app opens the Storage Room and shows the snapshot date.

The Rack, Table, and Daily stock views use the same stock snapshot. Run [daily-stock-management.sql](backend/modules/operations/inventory/daily-stock-management.sql) to enable stock writes for accounts with the operations `operator` role.

- Choose the stock date and select **Confirm** beside a SKU. Compare the system quantity with the physical count, enter the actual quantity, and confirm. Supabase updates `SKU.Closing_Stock` and records both quantities in `stock_count_confirmations` for that date and SKU.
- Select **Confirm all** to review and edit every unconfirmed count for the selected date. Supabase saves the reviewed counts together.
- Select **Unconfirm** beside a confirmed SKU to reopen it for review using the saved closing quantity.
- In **Rack**, select **Add SKU to stock** to add an existing catalog SKU to the selected date or create a new SKU. For a new SKU, enter its ID, name, base unit, storage zone, and starting quantity. Supabase creates the `SKU_Master` catalog entry and the dated `SKU` row together. Each other date uses its own snapshot.

### Waste Report

The Waste Report at `/waste/` reads recorded losses from `public."WasteReport"` and ingredient names from `public."SKU_Master"`. It opens on the most recent 30 days and supports earlier date ranges, reason and ingredient filters, and CSV export.

After setting up Storage Room access, run [waste-report-access.sql](backend/modules/operations/waste/waste-report-access.sql) in the Supabase SQL Editor. The policy lets signed-in users read waste records for SKUs they can already read in `SKU_Master`. Open **Waste** in the workspace with the same login.

To enable **Log Waste**, add the confirmed Auth emails of the permitted writers to [waste-report-logging.sql](backend/modules/operations/waste/waste-report-logging.sql) and run it in the SQL Editor. Include every writer each time you run it. Refresh the Waste page while signed in. A successful save adds one `WasteReport` row for the selected date, SKU, and batch. Supabase calculates the loss using that batch's purchase cost and base quantity.

Run [waste-report-editing.sql](backend/modules/operations/waste/waste-report-editing.sql) after the logging setup to enable edits and deletions for the same writers. Open **Edit** on a row in **Waste log** to change its details. Deletion requires selecting **Continue** and then **Delete permanently**.

### Orders & Suppliers

Sign in as a Supabase operations viewer or operator and open **Orders & Suppliers**. The **Orders** tab reads `Purchase_Orders` with ingredient names and units from `SKU_Master`. Filter by batch, order date, supplier, or status. The **Suppliers** tab groups `Supplier` rows by name and shows the supplies, minimum orders, and lead times for each supplier. Both tabs are read-only.

## Purchase PDF export

Open an issued document under **Orders & Suppliers → Documents → View / download**,
then choose **Download PDF**. The app creates an A4 PDF directly in the browser,
using the immutable document snapshot and current app language. It embeds local
Noto Sans Thai fonts, repeats table headers across pages, and includes the
document ID, issue time in Asia/Bangkok, supplier groups, quantities, costs,
warnings, total and note. No document data is sent to a PDF service.

The export button shows progress, prevents duplicate clicks, and allows retry
after font loading or PDF generation errors. The PDF library is loaded only when
exporting. Font sources and redistribution terms are in `frontend/public/fonts/`.

Run `npm run test:pdf` from `frontend/` to generate English, Thai and 100-line
regression PDFs under `tmp/pdfs/` for visual review. Run `npm run build` before
deploying `frontend/out/`, including its `fonts/` and `_next/` directories at the
domain root. The PDF fonts are served by the same host as the application.

Purchase documents are demo snapshots kept in the current session. Download PDFs before reloading. Purchase flows stay local to the demo workspace.

## Project structure

```text
frontend/
  public/meals/   WebP photos for the demo menu
  src/
    app/          Next.js routes, shared layouts, and theme styles
    components/   Workspace shell, chart, and interface components
    data/         Editable JSON fixtures for sales and restaurant operations
    features/
      sales/         POS, menu, promotions, and calendar
      operations/    Inventory, waste, purchasing, and suppliers
      intelligence/  Forecast and Sophie AI
    lib/          Frontend calculations, formatting, and CSV exports
backend/
  modules/
    operations/inventory/  Storage Room database access policy
    operations/waste/      Waste Report database access policy
  README.md       Backend folder guide
```

The demo snapshot is June 30, 2026. Forecasts and campaigns use illustrative values. The browser saves local edits to inventory, pricing, campaigns, and settings. Use **Settings → Reset demo** to restore the fixtures.

## Demo photography

The ten WebP files in `frontend/public/meals/` were made with the built-in image generation tool.

<details>
<summary>Image generation prompts</summary>

> Photorealistic menu photography for StockSophie, an elegant steakhouse. Make one landscape image of exactly four equal-sized rectangular photographs in a clean 2-by-2 grid. No gutters, no border, no text, no lines or captions. The split between cells must be precisely at the 50% width and 50% height. Each cell is a different complete photo, each dish centered independently with space around it. Top left: medium-rare grilled rib eye with a golden seared crust, few slices, rosemary and potatoes on a dark stoneware plate. Top right: classic beef cheeseburger with brioche, lettuce and a little house sauce beside a few fries. Bottom left: pan-seared salmon fillet with lemon and seasonal vegetables. Bottom right: Caesar salad with romaine, Parmesan and croutons. Editorial steakhouse photography, warm low-key directional lighting, very dark charcoal table and black plates, warm gold highlights, lifelike varied food textures, cohesive upscale aesthetic. No branding, no people, no typography.

> Photorealistic menu photography for StockSophie, an elegant steakhouse. Make one wide landscape image of exactly six equal-sized rectangular photographs in a clean 3-column by 2-row grid. No gutters, no border, no text, no lines or captions. Each cell must be equal and independently framed with the dish centered. Top row from left: herb-crusted lamb rack (several bone-in chops); beef ragu pappardelle pasta; Parmesan fries as a side on a black dish. Bottom row from left: grilled mixed seasonal vegetables as a side; a tall glass of house iced black tea with ice and a subtle lemon slice; a small ramekin of whipped herb butter. Warm low-key directional lighting and elegant dark restaurant food styling, black stoneware, charcoal table, warm gold highlights, natural editorial photography. No branding, no people, no typography.

</details>
