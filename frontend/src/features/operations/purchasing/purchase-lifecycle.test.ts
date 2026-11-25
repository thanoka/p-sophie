import { adaptAdviceForMessenger } from "../../sophie-ai-experiment/adviceMessengerAdapter";
import test from "node:test";
import assert from "node:assert/strict";
import { refreshCancelledPurchaseAdvice, purchaseCandidate, purchaseBalance, appendConfirmedEvent, linkConfirmedOrder, purchaseWriteResponse, blockedPurchaseLifecycleResponse, type ConfirmedPurchase, type ConfirmedQuantityEvent } from "./purchase-lifecycle";
import { analyzeForecastV4 } from "../../sophie-ai-experiment/suggestAdviceEngine";
import { createSuggestAdviceFixture } from "../../sophie-ai-experiment/suggestAdviceFixtures";
import { mergeSupplierDirectory, saveSupplier, supplierError, type Supplier } from "../../../lib/suppliers";
const result = () => analyzeForecastV4(createSuggestAdviceFixture());
function order(): ConfirmedPurchase { const candidate = purchaseCandidate(result(), "BEEF", "demo"); return { schemaVersion: 1, poId: "test-PO", candidate, ordered: candidate.quantityBase, events: [] }; }
const context = { verifiedManagerId: "test-manager", now: "2026-11-25T12:00:00+07:00" };
const event = (kind: "receipt" | "cancellation", quantity: number, eventId: string = kind): ConfirmedQuantityEvent => ({ eventId, kind, quantity, actorId: "test-manager", occurredAt: context.now, reason: null });
test("reuse Advice contract quantities and stable identity across duplicate analysis/clicks", () => {
  const first = purchaseCandidate(result(), "BEEF", "demo"), repeated = result();
  repeated.analysisId = "new-render";
  assert.equal(first.quantityBase, 20);
  assert.equal(first.idempotencyKey, purchaseCandidate(repeated, "BEEF", "demo").idempotencyKey);
  const po = order(), registry = linkConfirmedOrder([], po);
  assert.equal(linkConfirmedOrder(registry, po).length, 1);
  assert.throws(() => linkConfirmedOrder(registry, { ...po, poId: "other" }), /Duplicate/);
});
test("confirmed PO links survive JSON refresh without generating a new order", () => {
  const po = order(), restored = JSON.parse(JSON.stringify(linkConfirmedOrder([], po)));
  assert.equal(linkConfirmedOrder(restored, po).length, 1);
  assert.equal(restored[0].poId, po.poId); assert.equal(purchaseBalance(restored[0]).adviceStatus, "ordered");
});
test("partial actual receipts retain open quantity and do not assume full receipt", () => {
  const next = appendConfirmedEvent(order(), event("receipt", 7), context);
  assert.deepEqual(purchaseBalance(next), { ordered:20, received:7, cancelled:0, open:13, status:"partially_received", adviceStatus:"ordered", refreshRequired:false });
  assert.equal(order().events.length, 0);
  const full = appendConfirmedEvent(next, event("receipt",13,"receipt-2"), context);
  assert.equal(purchaseBalance(full).status,"received");
});
test("repeated receipt events are idempotent; changed payload and overreceipt fail", () => {
  const e = event("receipt",7), next = appendConfirmedEvent(order(),e,context);
  assert.equal(appendConfirmedEvent(next,e,context),next);
  assert.throws(() => appendConfirmedEvent(next,{...e,quantity:8},context),/Idempotency/);
  assert.throws(() => appendConfirmedEvent(next,event("receipt",14,"new"),context),/exceeds/);
});
test("manager confirmation and nonfuture actual receipt are required", () => {
  assert.throws(() => appendConfirmedEvent(order(),event("receipt",1),{...context,verifiedManagerId:null}),/manager/);
  assert.throws(() => appendConfirmedEvent(order(),{...event("receipt",1),actorId:"viewer"},context),/manager/);
  assert.throws(() => appendConfirmedEvent(order(),{...event("receipt",1),occurredAt:"2026-11-26T00:00:00+07:00"},context),/Future/);
  assert.equal(purchaseBalance(order()).received,0);
});
test("cancellation retains actual receipts and invalidates old advice rather than reopening it", () => {
  const partial=appendConfirmedEvent(order(),event("receipt",7),context);
  const cancelled=appendConfirmedEvent(partial,event("cancellation",13),context);
  assert.deepEqual(purchaseBalance(cancelled),{ordered:20,received:7,cancelled:13,open:0,status:"cancelled",adviceStatus:"refresh_required",refreshRequired:true});
  assert.throws(() => appendConfirmedEvent(cancelled,event("receipt",1,"late"),context),/exceeds/);
});
test("reject invalid quantity, duplicated records and missing actor on persisted replay", () => {
  for (const quantity of [0,-1,NaN,Infinity]) assert.throws(() => appendConfirmedEvent(order(),event("receipt",quantity),context));
  const e=event("receipt",1);
  assert.throws(() => purchaseBalance({...order(),events:[e,e]}));
  assert.throws(() => purchaseBalance({...order(),events:[{...e,actorId:""}]}));
});
test("unknown pending PO and incomplete BOM cannot become a purchase candidate", () => {
  const input=createSuggestAdviceFixture(); input.pendingPurchaseOrders={BEEF:{status:"unknown",quantityBase:null}};
  assert.throws(() => purchaseCandidate(analyzeForecastV4(input),"BEEF","demo"));
  input.completeBomMenuSkuIds=[];
  assert.throws(() => purchaseCandidate(analyzeForecastV4(input),"BEEF","demo"));
  assert.throws(() => purchaseCandidate(result(),"POTATO","demo"));
});
test("Live is never a Demo fallback and simulation idempotency is isolated", () => {
  assert.throws(() => purchaseCandidate(result(),"BEEF","live"));
  assert.notEqual(purchaseCandidate(result(),"BEEF","demo").idempotencyKey,purchaseCandidate(result(),"BEEF","simulation").idempotencyKey);
});
test("writes fail closed for signed out, signed in and repeated submissions", () => {
  assert.equal(purchaseWriteResponse(false).status,401);
  for(let i=0;i<2;i++){ const r=purchaseWriteResponse(true); assert.equal(r.status,409);assert.equal(r.body.create,false);assert.equal(r.body.receive,false);assert.equal(r.body.cancel,false); }
});
test("local supplier create/edit/status and persistence round trip preserve live-independent quantities", () => {
  const ingredients=[{id:"test-sku",supplier:"Unassigned",quantity:12}];
  const draft:Supplier={id:"test-supplier",name:" Test Supplier ",contact:"",email:"",phone:"",address:"",notes:"",active:true};
  const created=saveSupplier([],ingredients,draft,["test-sku"]);
  assert.equal(created.suppliers[0].name,"Test Supplier");assert.equal(created.ingredients[0].quantity,12);
  const inactive=saveSupplier(created.suppliers,created.ingredients,{...created.suppliers[0],active:false,name:"Renamed"},["test-sku"]);
  const restored=JSON.parse(JSON.stringify(inactive));
  assert.equal(mergeSupplierDirectory(restored.suppliers,restored.ingredients)[0].active,false);
  assert.equal(restored.ingredients[0].supplier,"Renamed");assert.equal(restored.ingredients[0].quantity,12);
  const active=saveSupplier(restored.suppliers,restored.ingredients,{...restored.suppliers[0],active:true},["test-sku"]);
  assert.equal(active.suppliers[0].active,true);
  assert.ok(supplierError({...draft,id:"other",name:"Renamed"},active.suppliers));
  assert.equal(ingredients[0].supplier,"Unassigned");
});

test("server handler denies anonymous, blocks authenticated writes and hides auth failures", async () => {
  for(const [identity,status] of [["unauthenticated",401],["authenticated",409],["error",503]] as const){
    const response=await blockedPurchaseLifecycleResponse(async()=>identity);
    assert.equal(response.status,status);assert.equal(response.headers.get("Cache-Control"),"private, no-store");
    assert.equal((await response.json()).create,identity==="error"?undefined:false);
  }
  const response=await blockedPurchaseLifecycleResponse(async()=>{throw Error("private auth details");});
  assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/private auth details/);
});
test("purchase candidates reuse Sophie Messenger advice identities", () => {
  const r=result(), card=adaptAdviceForMessenger(r,"en").cards.find(c=>c.kind==="reorder"&&c.ingredientSkuId==="BEEF")!;
  assert.equal(purchaseCandidate(r,"BEEF","demo").adviceId,card.adviceId);
});

test("cancellation recomputes existing engine advice only from refreshed stock and remaining POs", async () => {
  const cancelled=appendConfirmedEvent(order(),event("cancellation",20),context);
  const input=createSuggestAdviceFixture();
  input.analysisId="refresh-analysis"; input.inventory.snapshotId="refreshed-snapshot";
  input.inventory.items=input.inventory.items.map(i=>({...i,closingStock:i.ingredientSkuId==="BEEF"?18:i.closingStock}));
  input.pendingPurchaseOrders={BEEF:{status:"known",quantityBase:2,availableBy:"2026-11-23"},POTATO:{status:"known",quantityBase:0,availableBy:null}};
  const refreshed=await refreshCancelledPurchaseAdvice(cancelled,async()=>input);
  assert.equal(refreshed.inventorySnapshotId,"refreshed-snapshot");
  assert.equal(refreshed.ingredients.find(i=>i.ingredientSkuId==="BEEF")!.availableStock,18);
  assert.notEqual(refreshed.analysisId,result().analysisId);
  await assert.rejects(()=>refreshCancelledPurchaseAdvice(cancelled,async()=>createSuggestAdviceFixture()),/Fresh/);
  input.pendingPurchaseOrders={BEEF:{status:"unknown",quantityBase:null}};
  await assert.rejects(()=>refreshCancelledPurchaseAdvice(cancelled,async()=>input),/not ready/);
});
