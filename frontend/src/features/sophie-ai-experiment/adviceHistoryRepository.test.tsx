import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { asAsyncAdviceHistoryRepository, createAdviceHistoryRepository, demoHistoryStorageKey, historyStorageKey, type AdviceHistoryRepository, type DemoHistoryStorage } from "./adviceHistoryRepository";
import { loadMessengerAdviceDemo } from "./adviceMessengerDemo";
import { adaptAdviceForMessenger } from "./adviceMessengerAdapter";
import { AdviceHistoryView } from "./AdviceHistoryView";
import { AdviceMessengerCards } from "./AdviceMessengerCards";

const time = "2026-11-23T10:00:00+07:00", later = "2026-11-23T10:01:00+07:00";
function setup() { const snapshot = loadMessengerAdviceDemo("complete", "en"); return { snapshot, id: snapshot.cards[0].adviceId, repo: createAdviceHistoryRepository("demo") }; }
function fakeStorage() { const data = new Map<string, string>(); const storage: DemoHistoryStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } }; return { data, storage }; }

test("create detached history with V4 provenance, computation and actual supplied event time", () => {
  const { snapshot, id, repo } = setup(); const saved = repo.create(snapshot, id, time);
  assert.equal(saved.status, "viewed"); assert.equal(saved.modelVersion, snapshot.engineResult.modelVersion);
  assert.equal(saved.forecastRunId, snapshot.forecastRunId); assert.equal(saved.snapshotId, snapshot.inventorySnapshotId);
  assert.equal(saved.recordedAt, time); assert.equal(saved.events[0].actor, null); assert.equal(saved.events[0].reason, null);
  assert.equal(saved.snapshot.engineResult.ingredients[0].shortage.quantity, 15);
  snapshot.engineResult.ingredients[0].availableStock = 999; saved.events[0].actor = "changed";
  assert.equal(repo.list()[0].snapshot.engineResult.ingredients[0].availableStock, 10); assert.equal(repo.list()[0].events[0].actor, null);
});
test("duplicate Advice ID, locale rerender and repeated status do not duplicate audit or overwrite", () => {
  const { snapshot, id, repo } = setup(); repo.create(snapshot, id, time);
  repo.transition(id, "acknowledged", later, "Checked", "fixture-reviewer");
  repo.create(adaptAdviceForMessenger(snapshot.engineResult, "th"), id, later);
  repo.transition(id, "acknowledged", later, "Repeated");
  assert.equal(repo.list().length, 1); assert.equal(repo.list()[0].events.length, 2);
  assert.equal(repo.list()[0].snapshot.locale, "en"); assert.equal(repo.list()[0].events[1].actor, "fixture-reviewer");
});
test("acknowledge then approve records append-only audit; final decision cannot be reversed", () => {
  const { snapshot, id, repo } = setup(); repo.create(snapshot, id, time);
  repo.transition(id, "acknowledged", later);
  const entry = repo.transition(id, "approved", "2026-11-23T10:02:00+07:00", "  Reviewed in demo  ");
  assert.deepEqual(entry.events.map(event => event.status), ["viewed", "acknowledged", "approved"]);
  assert.equal(entry.events[2].reason, "Reviewed in demo");
  assert.throws(() => repo.transition(id, "rejected", "2026-11-23T10:03:00+07:00"), /final/);
});
test("rejection preserves optional reasons and does not fabricate a missing one", () => {
  for (const reason of [undefined, "", "   ", "Supplier timing unknown"]) {
    const { snapshot, id, repo } = setup(); repo.create(snapshot, id, time);
    const entry = repo.transition(id, "rejected", later, reason);
    assert.equal(entry.events.at(-1)!.reason, reason?.trim() || null);
    assert.equal(entry.status, "rejected");
  }
});
test("Demo and Live repositories are isolated; fixture data cannot become Live History", () => {
  const { snapshot, id, repo } = setup(); const live = createAdviceHistoryRepository("live");
  assert.throws(() => live.create(snapshot, id, time, null, { mode: "live", simulationId: null }), /isolation/);
  const result = structuredClone(snapshot.engineResult); result.sourceType = "model"; result.forecastStatus = "ready"; result.dataSource = "supabase";
  const realSnapshot = adaptAdviceForMessenger(result, "en");
  assert.throws(() => repo.create(realSnapshot, realSnapshot.cards[0].adviceId, time), /isolation/);
  live.create(realSnapshot, realSnapshot.cards[0].adviceId, time, null, { mode: "live", simulationId: null }); assert.equal(live.list().length, 1); assert.equal(repo.list().length, 0);
  assert.throws(() => createAdviceHistoryRepository("live", fakeStorage().storage), /demo-only/);
});
test("history sorting/filtering uses actual instants, status, kind and Forecast Run ID", () => {
  const { snapshot, id, repo } = setup(); repo.create(snapshot, id, time);
  const other = snapshot.cards.find(card => card.kind === "surplus")!; repo.create(snapshot, other.adviceId, "2026-11-23T04:00:00Z");
  repo.transition(id, "rejected", later);
  assert.equal(repo.list()[0].adviceId, other.adviceId); assert.equal(repo.list({ sort: "oldest" })[0].adviceId, id);
  assert.equal(repo.list({ status: "rejected" }).length, 1); assert.equal(repo.list({ adviceType: "surplus" }).length, 1);
  assert.equal(repo.list({ forecastRunId: "missing" }).length, 0);
});
test("invalid ID, dates, quantity, provenance, reasons, backward time and status rejected", () => {
  const { snapshot, id, repo } = setup();
  assert.throws(() => repo.create(snapshot, "unknown", time));
  for (const invalid of ["2026-02-30T10:00:00+07:00", "2026-11-23", "2026-11-23T10:00:00"]) assert.throws(() => repo.create(snapshot, id, invalid));
  const invalid = structuredClone(snapshot); invalid.engineResult.ingredients[0].availableStock = NaN;
  assert.throws(() => repo.create(invalid, id, time));
  const wrong = structuredClone(snapshot); wrong.forecastRunId = "wrong"; assert.throws(() => repo.create(wrong, id, time));
  repo.create(snapshot, id, time);
  assert.throws(() => repo.transition(id, "approved", "2026-11-23T09:59:00+07:00"), /backwards/);
  assert.throws(() => repo.transition(id, "rejected", later, "x".repeat(501)));
  assert.throws(() => repo.transition(id, "bad" as never, later));
});
test("Demo persistence round-trips decisions across repository instances and uses its own key", () => {
  const { snapshot, id } = setup(), { data, storage } = fakeStorage();
  const first = createAdviceHistoryRepository("demo", storage); first.create(snapshot, id, time); first.transition(id, "rejected", later, "Not needed");
  const second = createAdviceHistoryRepository("demo", storage);
  assert.equal(second.list()[0].status, "rejected"); assert.equal(second.list()[0].events[1].reason, "Not needed");
  second.create(snapshot, id, later); assert.equal(first.list().length, 1);
  assert.deepEqual([...data.keys()], [demoHistoryStorageKey]);
});
test("corrupt/duplicate storage is preserved and quota failure does not mutate memory", () => {
  const { snapshot, id } = setup(), { data, storage } = fakeStorage();
  data.set(demoHistoryStorageKey, "broken-json"); const repo = createAdviceHistoryRepository("demo", storage);
  assert.throws(() => repo.create(snapshot, id, time)); assert.equal(data.get(demoHistoryStorageKey), "broken-json");
  data.delete(demoHistoryStorageKey); repo.create(snapshot, id, time);
  const payload = JSON.parse(data.get(demoHistoryStorageKey)!); payload.entries.push(payload.entries[0]);
  data.set(demoHistoryStorageKey, JSON.stringify(payload)); assert.throws(() => repo.list(), /Duplicate/);
  const failing = createAdviceHistoryRepository("demo", { getItem: () => null, setItem: () => { throw new Error("quota"); } });
  assert.throws(() => failing.create(snapshot, id, time), /quota/); assert.equal(failing.list().length, 0);
});
test("saved History renders operator, decision, reason, dates and explicit DEMO label", () => {
  const { snapshot, id, repo } = setup(); repo.create(snapshot, id, time); repo.transition(id, "rejected", later, "Not needed");
  const html = renderToStaticMarkup(createElement(AdviceHistoryView, { entries: repo.list(), locale: "en", onDecision: () => true }));
  for (const expected of [/DEMO/, /Forecast Run ID/, /Rejected/, /Not needed/, /Unknown \(not authenticated\)/, /Asia\/Bangkok/, /15 kg/]) assert.match(html, expected);
  assert.doesNotMatch(html, /<textarea/); // Final decisions cannot be edited by the UI.
  const card = renderToStaticMarkup(createElement(AdviceMessengerCards, { snapshot, topic: "all", onSaveAdvice: () => {}, savedAdviceIds: [id] }));
  assert.match(card, /disabled=""[^>]*>Saved to Demo History/); assert.match(card, /Save Viewed to Demo History/);
});
test("Simulation runs require explicit origin and are isolated from Demo, Live and each other", () => {
  const { snapshot, id } = setup(), { storage, data } = fakeStorage();
  const demo = createAdviceHistoryRepository("demo", storage);
  const a = createAdviceHistoryRepository("simulation", storage, "scenario-A");
  const b = createAdviceHistoryRepository("simulation", storage, "scenario-B");
  assert.throws(() => createAdviceHistoryRepository("simulation"), /simulation ID/);
  assert.throws(() => a.create(snapshot, id, time), /origin/);
  assert.throws(() => a.create(snapshot, id, time, null, { mode: "simulation", simulationId: "scenario-B" }), /namespace/);
  demo.create(snapshot, id, time);
  const entry = a.create(snapshot, id, time, null, { mode: "simulation", simulationId: "scenario-A" });
  assert.equal(entry.mode, "simulation"); assert.equal(entry.sourceType, "demo"); assert.equal(entry.simulationId, "scenario-A");
  assert.notEqual(entry.historyId, demo.list()[0].historyId);
  assert.equal(b.list().length, 0);
  b.create(snapshot, id, time, null, { mode: "simulation", simulationId: "scenario-B" });
  a.transition(id, "rejected", later);
  assert.equal(demo.list()[0].status, "viewed"); assert.equal(b.list()[0].status, "viewed");
  assert.deepEqual([...data.keys()].sort(), [demoHistoryStorageKey, historyStorageKey("simulation", "scenario-A"), historyStorageKey("simulation", "scenario-B")].sort());
  assert.throws(() => historyStorageKey("live"));
  const html = renderToStaticMarkup(createElement(AdviceHistoryView, { entries: a.list(), locale: "en", onDecision: async () => true }));
  assert.match(html, /SIMULATION/); assert.match(html, /scenario-A/); assert.doesNotMatch(html, /LIVE DATA/);
});
test("Live and Simulation cannot be selected just by choosing a repository", () => {
  const { snapshot, id } = setup();
  const result = structuredClone(snapshot.engineResult); result.sourceType = "model"; result.forecastStatus = "ready"; result.dataSource = "supabase";
  const liveSnapshot = adaptAdviceForMessenger(result, "en");
  assert.throws(() => createAdviceHistoryRepository("live").create(liveSnapshot, liveSnapshot.cards[0].adviceId, time), /origin/);
  const simulation = createAdviceHistoryRepository("simulation", undefined, "S1");
  assert.throws(() => simulation.create(liveSnapshot, liveSnapshot.cards[0].adviceId, time, null, { mode: "simulation", simulationId: "S1" }), /isolation/);
  const { data, storage } = fakeStorage();
  const demo = createAdviceHistoryRepository("demo", storage); demo.create(snapshot, id, time);
  data.set(historyStorageKey("simulation", "S1"), data.get(demoHistoryStorageKey)!);
  assert.throws(() => createAdviceHistoryRepository("simulation", storage, "S1").list(), /namespace/);
});
test("existing v1 Demo storage reads without deletion, rewrite or loss of audit", () => {
  const { snapshot, id } = setup(), { storage, data } = fakeStorage();
  createAdviceHistoryRepository("demo", storage).create(snapshot, id, time);
  const payload = JSON.parse(data.get(demoHistoryStorageKey)!);
  delete payload.simulationId; delete payload.entries[0].simulationId;
  const legacy = JSON.stringify(payload); data.set(demoHistoryStorageKey, legacy);
  const rows = createAdviceHistoryRepository("demo", storage).list();
  assert.equal(rows[0].mode, "demo"); assert.equal(rows[0].simulationId, null); assert.equal(rows[0].events.length, 1);
  assert.equal(data.get(demoHistoryStorageKey), legacy);
});
test("UI-facing async repository contract works with local storage or a delayed mock backend", async () => {
  for (const delayed of [false, true]) {
    const { snapshot, id } = setup();
    const port = asAsyncAdviceHistoryRepository(createAdviceHistoryRepository("demo", fakeStorage().storage));
    const repo: AdviceHistoryRepository = delayed ? {
      mode: port.mode, simulationId: port.simulationId,
      list: async filter => { await Promise.resolve(); return port.list(filter); },
      create: async (...args) => { await Promise.resolve(); return port.create(...args); },
      transition: async (...args) => { await Promise.resolve(); return port.transition(...args); },
    } : port;
    await repo.create(snapshot, id, time); await repo.create(snapshot, id, later);
    await repo.transition(id, "acknowledged", later);
    assert.equal((await repo.list({ status: "acknowledged" })).length, 1);
    assert.equal((await repo.list())[0].events.length, 2);
    await assert.rejects(repo.transition(id, "approved", "bad timestamp"));
  }
});
