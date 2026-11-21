# StockSophie

StockSophie is a Next.js and TypeScript demo for a steakhouse manager. Home shows sales, category, and waste charts. Storage offers rack and table views. The separate Waste Report tracks discarded stock. The menu includes meal photography, recipe editing, and pricing tools.

Orders & Suppliers (`/purchasing/`) contains shared Forecast/BOM/Inventory purchase recommendations, an editable supplier directory, and demo purchase documents. Forecast links to Orders & Suppliers instead of duplicating its table. All built-in interface text, Sophie AI responses, validation messages, and newly exported demo documents are in English.

Supplier contacts and ingredient assignments are saved with the existing browser demo data. Purchase selections, rejection reasons, and generated demo documents remain session-only. No orders are sent to suppliers and no real purchase orders are created.

## Run locally

Use Node.js 20.9 or newer.

```sh
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Run `npm run typecheck` for TypeScript checks or `npm run build` for a static production export in `frontend/out/`.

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
