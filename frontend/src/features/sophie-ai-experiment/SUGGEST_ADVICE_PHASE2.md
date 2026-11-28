# Phase 2 — isolated Forecast V4 Suggest & Advice

## Entry point and scope

`analyzeForecastV4(input: SuggestAdviceInput): SuggestAdviceResult` is a pure
function. It consumes the existing `ForecastV4Run`, normalized Phase 1.5 BOM,
menu/master records and an exact-date inventory snapshot. There is no Supabase
SDK dependency, UI, storage, model execution, training or purchase-order creation.
`adviceEngine.ts`, `SharedAnalysisProvider.tsx`, Forecast Phase 1 and all routes
remain unchanged. The old engine is demo/workspace-specific and assumes expiry
batches, review-day policy and its own pack metadata. This isolated module does
not manufacture those fields to feed that engine.

## Files

- `suggestAdviceContract.ts`: inputs, ingredient demand, shortage, surplus,
  reorder and typed quality warnings; versioned JSON result envelope.
- `suggestAdviceEngine.ts`: validation and calculations.
- `suggestAdviceFixtures.ts`: fresh synthetic two-menu/shared-ingredient fixture.
- `suggestAdviceEngine.test.ts`: unit tests, including invalid/incomplete inputs.
- `scripts/check-suggest-advice.cjs`: standalone compiler and Node test runner.
- This document.

## Input contract

Provide the **complete intended menu scope**, never a chart-filtered subset,
with one V4 point for every menu/week. Each recipe requires an explicit
`completeBomMenuSkuIds` audit; the presence of some BOM rows alone does not prove
the recipe is complete. Menu SKU identifiers stay in the V4/Supabase namespace;
workspace labels are not silently used as SKU keys.

Inventory includes Phase 1.5 `Snapshot` plus source type and snapshot ID. Every
row must match the forecast as-of and exact base unit. Demo/model sources cannot
be mixed. No unit conversion or inventory SUM is inferred. Duplicate inventory
SKUs, duplicate recipe menu/ingredient pairs and duplicate forecast menu/weeks
are rejected, so unknown source grain cannot silently double-count quantities.

Provide `packSizesBase[ingredientSkuId]`: base units per purchase unit, separately
from master MOQ. A master MOQ of four means four purchase units, not four kg.
Missing/invalid pack, lead/safety days or MOQ blocks the purchase quantity while
leaving valid demand/stock arithmetic available.

Pending POs use a discriminated union:

```ts
{ status: "unknown", quantityBase: null }
{ status: "known", quantityBase: 0, availableBy: null }
{ status: "known", quantityBase: 10, availableBy: "2026-11-23" }
```

Omitting a PO entry means unknown. A positive known incoming quantity may offset
reorder demand only when verified available after as-of and by forecast start.
Unknown/late/undated receipts never silently become zero or offset on-hand
shortage. No daily stockout claim is made from weekly forecasts.

## Calculations

1. Sum every week of each menu forecast in the declared horizon.
2. Multiply each menu quantity by each audited BOM quantity and add shared
   ingredient requirements across menus. Contributions retain their unit.
3. On-hand shortage = max(full demand − closing-stock snapshot, 0), independent
   of pending POs.
4. Surplus = max(closing-stock snapshot − full demand, 0). This is horizon
   remainder, not the old demo engine's stock > 2× demand heuristic, not a profit
   signal, and not evidence that any additional menu can be produced.
5. Reorder net shortage = max(demand − stock − verified timely pending PO, 0).
   When positive, purchase units = max(MOQ, ceil(net shortage / pack size));
   quantity in base units = purchase units × pack size. Zero net shortage produces
   zero purchase units, without ordering MOQ unnecessarily.
6. Lead plus safety days must fit within the forecast horizon. The policy is
   explicitly a **full-horizon top-up**, not an inferred daily demand distribution
   or a lead-time/safety-stock optimizer. `timingStatus` always says weekly
   forecasts do not assess delivery/stockout timing.

Finite nonnegative arithmetic and safe magnitude checks prevent NaN/Infinity
from entering results. Invalid forecasts, numeric inputs or duplicate keys throw
validation errors. Cross-date/source and stale snapshots instead return a
structured `blocked` report with no ingredient calculations.

## Certainty and quality handling

- `exact`: deterministic arithmetic conditional on supplied forecasts, snapshot
  and complete declared scope; it does not mean the prediction is guaranteed.
- `lower_bound`: known positive contributions exist but forecast/BOM completeness
  is unresolved. No exact total, surplus or final purchase quantity is asserted.
- `unavailable`: units or required stock/master data prevent comparison; the
  quantity is null, never an invented zero.

Missing/unattested BOM, missing forecast points, missing ingredient masters or
unit mismatches suppress all surplus and final reorder claims because omitted
recipes may share ingredients. Known on-hand shortage can remain a lower bound.
Unknown PO does not erase valid on-hand arithmetic but blocks finalized reorder.
Pending PO status, ingredient names and missing policy values remain explicit.

Result status is `calculated`, `partial` or `blocked`. Each reorder has its own
`calculated`/`needs_data` state and typed blocker codes. All reports carry a
snapshot limitation warning: future expiry, waste and daily timing are not
modeled. The module never emits a production capacity/menu plan.

## Synthetic example

Steak: 100 units; Burger: 50 units.

| Ingredient | Steak BOM | Burger BOM | Demand | Stock | Shortage | Surplus | Reorder |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Beef | 0.2 kg | 0.1 kg | 25 kg | 10 kg | 15 kg | 0 kg | 4 packs × 5 kg = 20 kg (MOQ 4) |
| Potato | 0.1 kg | 0.2 kg | 20 kg | 30 kg | 0 kg | 10 kg | 0 |

This baseline explicitly supplies verified zero pending POs. With unknown Beef
PO, demand is still 25 and on-hand shortage 15, but net/reorder quantities become
null and `UNKNOWN_PO` is returned. These numbers are synthetic, not live data.

## Messenger and History preparation

The JSON-safe result includes schema/algorithm versions, analysis ID, caller's
offset-aware generated timestamp, forecast run/model/source/status, data source,
inventory snapshot ID, as-of, period, menu scope, per-menu contributions, warnings
and assumptions. Caller-provided IDs/timestamps make tests and replay deterministic.
Messenger can render typed ingredient cards and quality warnings without parsing
natural-language answers. A future History layer should save an immutable result
alongside source fingerprints; this phase does not save any history or create a
database table. Preserve null and certainty fields in any future UI.

## Test commands (from frontend)

```text
node src/features/sophie-ai-experiment/scripts/check-suggest-advice.cjs
node src/features/sophie-ai-experiment/scripts/check-supabase-phase15.cjs
node src/features/sophie-ai-experiment/scripts/check-forecast-v4.cjs
npm.cmd run typecheck -- --incremental false
```

## Real-data integration still required

The last authorized connection check from Phase 1.5 returned Auth 200 but REST
schema 401; no new live requests are needed for this pure module. Before real
advice, verify actual schema/keys/RLS, full recipe/menu scope, source simulation
labels, snapshot grain and UOM, pack conversion, PO lifecycle/remaining quantity
and receipt timing. Expiry batches, daily demand/delivery timing and History
permissions need separate integration. Do not turn unknown POs into zero to
make a recommendation appear ready.
