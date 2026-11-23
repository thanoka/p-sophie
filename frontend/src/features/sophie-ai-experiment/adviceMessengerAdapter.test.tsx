import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { adaptAdviceForMessenger, adviceTopicFromText, mergeAdviceCards } from "./adviceMessengerAdapter";
import { loadMessengerAdviceDemo } from "./adviceMessengerDemo";
import { AdviceMessengerCards } from "./AdviceMessengerCards";

test("cards use engine shortage/surplus/reorder and carry period, reason, units", () => {
  const snapshot = loadMessengerAdviceDemo("complete", "en");
  assert.equal(snapshot.demo, true);
  const shortage = snapshot.cards.find(card => card.kind === "shortage")!;
  assert.match(shortage.message, /15 kg/); assert.match(shortage.title, /Beef/);
  assert.ok(shortage.details.some(line => /2026-11-23.*2026-11-29/.test(line)));
  assert.ok(shortage.details.some(line => /Reason:/.test(line)));
  assert.match(snapshot.cards.find(card => card.kind === "surplus")!.message, /10 kg/);
  assert.match(snapshot.cards.find(card => card.kind === "reorder")!.message, /20 kg.*4 purchase units/);
  assert.ok(snapshot.cards.some(card => card.kind === "warning"));
});
test("unknown PO hides exact reorder even if supplied result accidentally contains a quantity", () => {
  const snapshot = loadMessengerAdviceDemo("unknown_po", "en");
  for (const card of snapshot.cards.filter(card => card.kind === "reorder")) {
    assert.equal(card.certainty, "unavailable"); assert.doesNotMatch(card.message, /\d/);
    assert.ok(card.limitations.some(line => /Unknown/.test(line)));
  }
  snapshot.engineResult.ingredients[0].reorder.quantityBase = 999;
  snapshot.engineResult.ingredients[0].reorder.status = "calculated";
  assert.ok(adaptAdviceForMessenger(snapshot.engineResult, "en").cards.filter(card => card.kind === "reorder").every(card => !card.message.includes("999")));
});
test("lower-bound and unavailable cards preserve limitations; no false surplus", () => {
  const incomplete = loadMessengerAdviceDemo("missing_bom", "en");
  assert.equal(incomplete.cards.some(card => card.kind === "surplus"), false);
  const card = incomplete.cards.find(card => card.kind === "shortage")!;
  assert.equal(card.certainty, "lower_bound"); assert.match(card.message, /at least/); assert.ok(card.limitations.length);
  const mismatch = loadMessengerAdviceDemo("unit_mismatch", "en");
  assert.ok(mismatch.cards.some(card => card.kind === "shortage" && card.certainty === "unavailable"));
  assert.ok(mismatch.cards.some(card => card.kind === "data_quality"));
});
test("stable advice IDs upsert repeated prompts and locale changes, isolate forecast runs", () => {
  const snapshot = loadMessengerAdviceDemo("complete", "en");
  const translated = adaptAdviceForMessenger(snapshot.engineResult, "th");
  assert.deepEqual(snapshot.cards.map(card => card.adviceId), translated.cards.map(card => card.adviceId));
  assert.equal(mergeAdviceCards(snapshot.cards, translated.cards).length, snapshot.cards.length);
  assert.deepEqual(mergeAdviceCards(snapshot.cards, translated.cards), translated.cards);
  const other = structuredClone(snapshot.engineResult); other.forecastRunId = "another-run";
  assert.notEqual(adaptAdviceForMessenger(other, "en").cards[0].adviceId, snapshot.cards[0].adviceId);
});
test("warning groups retain all unique affected entities and avoid duplicate warnings", () => {
  const result = loadMessengerAdviceDemo("unknown_po", "en").engineResult;
  result.warnings.push(result.warnings.find(w => w.code === "UNKNOWN_PO")!);
  const cards = adaptAdviceForMessenger(result, "en").cards;
  assert.equal(cards.filter(card => card.title.includes("UNKNOWN_PO")).length, 1);
  const details = cards.find(card => card.title.includes("UNKNOWN_PO"))!.details;
  assert.equal(details.filter(line => line.includes("BEEF")).length, 1);
  assert.ok(details.some(line => line.includes("POTATO")));
});
test("details and overflow groups render as keyboard-accessible native details", () => {
  const snapshot = loadMessengerAdviceDemo("complete", "en");
  const template = snapshot.cards.find(card => card.kind === "shortage")!;
  for (let i = 0; i < 5; i++) snapshot.cards.push({ ...template, adviceId: `extra-${i}`, title: `Extra ${i}` });
  const html = renderToStaticMarkup(createElement(AdviceMessengerCards, { snapshot, topic: "all" }));
  assert.match(html, /V4 DEMO advice cards/); assert.match(html, /<details><summary>View details/);
  assert.match(html, /Show more/); assert.match(html, /Extra 4/); assert.match(html, /data-advice-id=/);
  assert.doesNotMatch(html, /<button[^>]*>.*(?:Create PO|Purchase now)/);
});
test("filtered cards retain expandable data-quality warnings; no-data does not claim sufficiency", () => {
  const snapshot = loadMessengerAdviceDemo("missing_bom", "en");
  const html = renderToStaticMarkup(createElement(AdviceMessengerCards, { snapshot, topic: "surplus" }));
  assert.match(html, /not a claim that stock is sufficient/); assert.match(html, /Data quality checks for this run/);
  const thai = loadMessengerAdviceDemo("unit_mismatch", "th");
  const translated = renderToStaticMarkup(createElement(AdviceMessengerCards, { snapshot: thai, topic: "all" }));
  assert.match(translated, /ดูรายละเอียด/); assert.match(translated, /ยังสรุปไม่ได้/);
});
test("blocked engine report becomes data-quality cards without stock/forecast invention", () => {
  const result = loadMessengerAdviceDemo("complete", "en").engineResult;
  result.status = "blocked"; result.ingredients = [];
  result.warnings = [{ code: "AS_OF_MISMATCH", severity: "blocking", message: "Different snapshot dates", ingredientSkuId: null, menuSkuId: null }];
  const snapshot = adaptAdviceForMessenger(result, "en");
  assert.equal(snapshot.cards.length, 1); assert.equal(snapshot.cards[0].kind, "data_quality");
  assert.doesNotMatch(snapshot.cards[0].message, /kg/);
});
test("history snapshot is detached, JSON-safe, and reproducible", () => {
  const original = loadMessengerAdviceDemo("complete", "en");
  const snapshot = adaptAdviceForMessenger(original.engineResult, "en");
  const saved = JSON.parse(JSON.stringify(snapshot)); assert.deepEqual(saved, snapshot);
  original.engineResult.ingredients[0].availableStock = 999;
  assert.equal(snapshot.engineResult.ingredients[0].availableStock, 10);
  assert.equal(snapshot.schemaVersion, "1.0.0");
});
test("Thai/English topic routing is deterministic and never treats numeric requests as predictions", () => {
  for (const [text, expected] of [["วัตถุดิบขาด", "shortage"], ["ส่วนเกิน", "surplus"], ["จัดซื้อ", "reorder"], ["คุณภาพข้อมูล", "data_quality"], ["warning", "warning"], ["summary", "all"], ["forecast tomorrow 100000", null]] as const) assert.equal(adviceTopicFromText(text), expected);
});
