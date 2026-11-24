# StockSophie Backend

Backend feature code belongs under `modules/sales/`, `modules/operations/`, or `modules/intelligence/`. Shared schemas, database infrastructure, and middleware belong under `shared/`.

The Storage Room access policy lives in [`modules/operations/inventory/storage-room-access.sql`](modules/operations/inventory/storage-room-access.sql).

The Waste Report access policy lives in [`modules/operations/waste/waste-report-access.sql`](modules/operations/waste/waste-report-access.sql).

The **Log Waste** database function and writer allowlist live in [`modules/operations/waste/waste-report-logging.sql`](modules/operations/waste/waste-report-logging.sql).

The waste edit and delete functions are installed by [`modules/operations/waste/waste-report-editing.sql`](modules/operations/waste/waste-report-editing.sql) after logging is enabled.

The frontend runs independently from `frontend/`.
