# Phase 5C — two-tab Sophie AI Messenger

Starting branch: `feature/atimet-forecast-v4-integration`.
Starting HEAD: `ea87c8a2d484cb4f5faa0c1b49cb6c1a505a1d4e`.
Working tree was clean: Phase 5B was already committed. No files are staged or
committed by Phase 5C. Login/Logo, Navbar, main routes, model artifacts, Supabase
schema/RLS and Phase 5B files remain unchanged.

## UI changes

Before: V4 DEMO and Workspace Demo were the primary switch above one mixed thread
of advice cards, History, questions and the composer. Scenario selection appeared
in the ordinary advice header.

After: the same Messenger has two equal-width primary tabs: **พยากรณ์ / ผู้ช่วยถามตอบ**
or **Forecast / Ask Sophie**. Demo V4 is the default source. Forecast contains a
source/run overview, existing Shortage/Surplus/Reorder/Warning/Data Quality cards,
existing expandable details and the unchanged Demo History module. Historical
selling ranks require explicit net-sales/coverage evidence; the fixture forecast
does not supply that evidence, so both ranks show missing data by default.

Ask Sophie uses the existing thread, composer, message bubbles and close behavior.
Six bilingual suggested questions use a deterministic intent adapter. Ten intents
are recognized: forecast, inventory, top_selling, low_selling, shortage, surplus,
reorder, promotion, festival, and menu_recommendation. Numbers and limitations are
read from existing engine results/cards. Missing promotion/festival effect,
historical rankings or production-plan evidence returns exactly
`ยังไม่มีข้อมูลที่ตรวจสอบได้` in Thai. No external LLM is called.

The primary panels stay mounted while hidden, preserving expanded cards, History
filters/reason drafts and selected History view when switching between them.
Conversation threads stay separate by selected source, Demo dataset and run;
draft input and tab selection remain in the existing Messenger component.
Locale changes retain advice/run IDs and the user's messages. Saved History keeps
using the original isolated Demo local-storage repository. Closing/reopening the
Messenger restores saved History; transient child-view state may reset on close,
as before. This is distinct from primary-tab switching, which does not unmount it.

Demo scenario controls and the existing Workspace Demo are preserved under the
closed **Test / Developer options** disclosure, not primary navigation. The
Workspace keeps its existing horizon, topic and decision behavior. Nothing
automatically invokes purchasing actions or creates an order.

## Sources and future integration

The source selector has Demo / Simulation / Live. Selecting unavailable sources
shows an explicit not-ready notice and missing-data answers. It never switches
back to Demo or displays a fixture under a Live badge. The fixture loader is not
called for non-Demo selections. Existing Demo History is not shown as Live History.

The source gate uses the existing Provider's SourceRequest/SourceResult contract.
It preserves provider errors and rejects mismatched modes, missing verified auth
and preparation-only results. Even a successful source preparation is not a model
forecast. The current Provider has no inference output, so Live/Simulation remain
blocked until Phase 5B schema/business evidence, authenticated source readiness
and a matching Python V4 inference run are integrated. No new network loader,
production inference API, duplicated data provider or forecast contract is added.

`rankVerifiedMenuSales` is a presentation adapter over the existing weekly-history
shape. It requires matching source/as-of/simulation scope, verified net quantities,
an explicit coverage reference, unique menu/week rows and every menu/week in the
declared complete Monday–Sunday window. Invalid/future/missing observations block
ranking. The shipped Demo snapshot has no verified historical sales attached;
the ranking tests' data is fixture-only and is not wired into the product.

## Accessibility and responsive behavior

The segmented control uses tablist/tab/tabpanel, stable aria-controls/labelledby,
one tab stop, selected-state attributes, automatic activation with Left/Right and
Home/End, and native Enter/Space button activation. The selected tab is focused
when opening the dialog. Hidden panels and composer are removed from keyboard
navigation using the hidden attribute and an explicit CSS hidden rule.

Both segments share a two-column minmax grid and 44px minimum touch height. The
existing viewport-constrained Messenger retains its independently scrolling body.
Suggested questions stack at widths below 420px; compact-height rules and safe
area offsets keep controls/composer within the available viewport. Theme variables
and existing light/dark styling are retained. Actual small-screen layout remains
a manual Browser verification item; stylesheet rules are not visual-test evidence.

## Files

Modified:

- `SophieChatDemo.tsx`
- `sophie-demo.module.css`

New:

- `SophieMessengerTabs.tsx`
- `SophieForecastOverview.tsx`
- `sophieMessengerController.ts`
- `sophieMessengerController.test.tsx`
- `scripts/check-phase5c.cjs`
- This document.

`AdviceMessengerCards.tsx`, `AdviceHistoryDemo.tsx`, `AdviceHistoryView.tsx`, both
advice engines, SharedAnalysisProvider, data source providers and repositories
were read/reused and were not modified.

## Verification

Run from frontend:

`node src/features/sophie-ai-experiment/scripts/check-phase5c.cjs`

The eleven new tests cover semantic tab markup in both languages, the actual
keyboard-handler selection/focus callbacks, all suggested-question intents,
engine-only values/limitations, missing data, unknown PO, source isolation,
historical-ranking coverage, reducer retention and existing History persistence.
Component static rendering checks markup only, not real browser interactions.

Verification results: 11 Phase 5C tests plus 126 existing Auth/Phase 1–5B tests
passed (137 total). Whole-application TypeScript and the isolated Next.js production
build passed. No dependency was added. There is no configured lint command, so no
lint pass is claimed.

Computer Use initialization/inventory worked, but the browser interaction was
stopped by the tool because it could not determine the current browser URL with
enough confidence to enforce policy. No further browser input was attempted.
Actual Browser interaction, console inspection and responsive visual verification
are **pending**. No SSR/static markup or unit-test result is reported as a passed
Browser UI test. No credentials or browser tokens were inspected.

Before Phase 5D, the owner reported manually clicking and switching both primary
tabs successfully in a Browser. This verifies that interaction only; console,
responsive and the remaining manual checklist items are not inferred to pass.

## Manual Browser checklist

1. Use the existing authenticated account, open Sophie AI, and confirm exactly two
   primary tabs plus a visible DEMO badge. Check English/Thai and light/dark themes.
2. Focus a tab: test Left/Right wrapping and Home/End. Enter/Space should activate
   its button; Tab should move into the selected panel. Escape closes Messenger
   and returns focus to its existing launcher.
3. In Forecast expand a card, save Viewed, open Demo History, type an optional
   reason/filter, switch to Ask Sophie and back. Expanded state, History view,
   filter/reason and saved count must remain. Reload and confirm saved History.
4. Send all six suggested questions and a typed inventory/forecast question. Check
   that engine amounts, units, as-of and period match the existing cards. The
   current fixture has no verified top/low sales or promotion effects; expect the
   missing-data message for those questions.
5. From a supported answer choose View cards in Forecast and confirm the matching
   topic. Check repeated questions do not duplicate saved advice.
6. Under Test / Developer options exercise Unknown PO, Missing BOM and Unit
   Mismatch; confirm no exact order or false surplus appears. Switch Workspace
   Demo and verify its previous controls still work; return to V4 DEMO explicitly.
7. Select Live and Simulation. Confirm an explicit unavailable notice, no Demo
   cards/amounts, and missing-data answers. Select Demo to return. Conversation
   contexts remain distinct; no data-source fallback occurs.
8. Test approximately 320px, 390px and desktop widths, and short landscape height.
   Check equal tabs, wrapping text, independently scrolling cards, visible composer,
   no horizontal page overflow, touch controls and console errors.

Before Live integration: finish Phase 5B evidence and data coverage validation,
attach a verified inference run and source-matched engine result, and attach
verified historical sales if selling ranks should be shown. The existing model
and feature builder must remain unchanged; no training is needed for this UI.
