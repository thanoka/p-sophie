# Database daily forecast

The default `/forecast/` page uses the new daily LightGBM model. It reads raw POS rows through the authenticated app server, prepares daily sales in Python, performs a seven-day recursive holdout check, and fits a fresh model using all available sales through the cutoff. The daily model is separate from the original weekly reference model.

Owner instructions for this version: use real dates, include November 26, 2026 rather than stopping at the prior Sunday, and treat the existing POS rows as completed sales without cancellations or refunds. Inspection found POS has no cancellation/refund status field, `Order_Type` contains sales channels, and quantities and revenue through the 26th are nonnegative. New negative quantities stop preparation and require review.

The server excludes POS timestamps after the execution time. Dates use Asia/Bangkok. The model uses calendar features, daily lags and rolling sales, preserving missing SKU-days as unknown. Current-day incomplete sales are explicitly disclosed. Promotion and festival features are not yet included in this daily version. Validation scores are shown alongside the seven-day seasonal baseline; successful fitting does not imply the model outperforms that baseline.

The server saves each fitted model, source hash, SKU encoding, training cutoff, validation metrics and immutable result under `backend/runs/daily/<authenticated-user>/<run-id>/`. An atomic `latest.json` points to the most recent completed result. Set `STOCKSOPHIE_DAILY_STORAGE_DIR` to a persistent volume on deployment. Generated models and results are ignored by Git. Previous completed results survive failed runs and app restarts.

Orders & Suppliers reads the same saved result. BOM demand, exact-date inventory snapshots, ingredient names, costs and supplier assignments come from the database. Missing recipes, unit mismatches, ambiguous masters or stock snapshots leave quantities unavailable. Shortages compare demand to on-hand stock, without subtracting unknown pending deliveries. They are planning quantities and do not automatically issue purchase orders.

## Midnight trigger

Hosting has not been selected, so no external schedule has been activated. Deploy an always-on Node/Python server and persistent storage first. A time API alone cannot execute scheduled jobs.

Configure a trusted external scheduler to POST `/api/forecast-data/daily/scheduled/` with an `Authorization: Bearer <secret>` header at cron `0 17 * * *` in UTC, corresponding to midnight Asia/Bangkok. The endpoint accepts calls only during the Bangkok midnight hour and skips a result already completed that day. It uses the previous run's horizon or defaults to 14 days.

Configure the three server-only schedule variables in `frontend/.env.example`. The background database credential must have authorized read access to the intended restaurant's source data. The manual path always uses the signed-in user's RLS access. Confirm that scheduled access covers the same restaurant before activation. Do not store browser session tokens for scheduled execution. Run one application worker until a shared job lock is added for multi-instance deployment.

## Checks

From the repository root: `backend/.venv/Scripts/python.exe -m unittest discover -s backend/tests -p test_daily_model.py`.

From frontend: `npm run typecheck`, `npm run test:purchasing`, and `npm run build`.
