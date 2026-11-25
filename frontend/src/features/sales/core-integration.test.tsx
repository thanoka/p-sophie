import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { LanguageProvider } from "../../lib/language";
import { DemoProvider } from "../../components/demo-provider";
import { PointOfSale } from "./point-of-sale";
import { WorkspaceDemoPointOfSale } from "./workspace-demo-point-of-sale";
import { readProduction, writeOperation } from "../operations/production";
import { outstandingQuantity, receivePurchase, type PurchaseOrder } from "../../../../backend/modules/operations/purchasing";
import { validReceipt } from "../../../../backend/modules/operations/inventory";
import type { SupabaseClient } from "@supabase/supabase-js";

function render(content: React.ReactNode) {
  return renderToStaticMarkup(<LanguageProvider initialLanguage="en"><DemoProvider>{content}</DemoProvider></LanguageProvider>);
}

test("real POS is default while read-only and local Demo remain selectable outside the Sales gate", () => {
  const html = render(<PointOfSale />);
  assert.match(html, /value="live" selected=""/);
  assert.match(html, /value="demo"/);
  assert.match(html, /Workspace - DEMO - Local/);
  assert.match(html, /Supabase - READ ONLY/);
  assert.ok(html.indexOf('</select>') < html.indexOf('Sales in Supabase'));
  assert.doesNotMatch(html, /Add sale|Import CSV/);
});

test("original local POS retains its independent entry and CSV workflow", () => {
  const html = render(<WorkspaceDemoPointOfSale />);
  assert.match(html, /Add sale/);
  assert.match(html, /Import/);
  assert.doesNotMatch(html, /Sales in Supabase/);
});

test("Operations permission absence never substitutes local Demo data", async () => {
  const calls: string[] = [];
  const client = {rpc(name: string) { calls.push(name); return {abortSignal() { return {returns: async () => ({data: null,error: null})}; }}; }, from() {throw new Error('Unexpected table read');}} as unknown as SupabaseClient;
  assert.equal(await readProduction(client, 'purchasing', new AbortController().signal), null);
  assert.deepEqual(calls, ['operations_role']);
});

test("Operations role errors propagate instead of falling back", async () => {
  const failure = {code: '42501',message: 'permission denied'};
  const client = {rpc() {return {abortSignal() {return {returns: async () => ({data: null,error: failure})}; }};}} as unknown as SupabaseClient;
  await assert.rejects(readProduction(client, 'inventory', new AbortController().signal), error => error === failure);
});

test("existing write adapter preserves caller idempotency key, action and payload", async () => {
  const calls: unknown[] = [];
  const client = {rpc: async (...args: unknown[]) => {calls.push(args);return {error: null};}} as unknown as SupabaseClient;
  const details = {order_id: 'order-1', quantity: '2', received_on: '2026-11-25'};
  for(let attempt=0; attempt<2; attempt++) await writeOperation(client, 'same-request-id', 'receive_order', details);
  assert.deepEqual(calls[0], ['operations_command', {request_id: 'same-request-id',action: 'receive_order',details}]);
  assert.deepEqual(calls[1],calls[0]); // Server RPC owns atomic deduplication.
});

test("write authorization errors do not report successful persistence", async () => {
  const failure = {code: '42501',message: 'operator required'};
  const client = {rpc: async () => ({error: failure})} as unknown as SupabaseClient;
  await assert.rejects(writeOperation(client, 'request-id', 'cancel_order', {order_id: 'order-1'}), error => error === failure);
});

test("shared receipt helper retains partial balance and prevents duplicate batches or cancelled receipts", () => {
  const orders: PurchaseOrder[] = [{id:'o1',ingredientId:'sku1',quantity:10,status:'Approved' as const}];
  const batch = {id:'b1',ingredientId:'sku1',quantity:4,expiry:'2026-12-01',receivedOn:'2026-11-25'};
  const partial = receivePurchase(orders, [], 'o1', batch)!;
  assert.equal(outstandingQuantity(partial.orders[0]),6);
  assert.equal(partial.orders[0].receivedQuantity,4);
  assert.equal(receivePurchase(partial.orders, partial.batches, 'o1', batch),null);
  assert.equal(receivePurchase([{...orders[0],status:'Cancelled'}], [], 'o1', batch),null);
  assert.equal(orders[0].quantity,10);
});

test("shared receipt validation rejects future receipts and over-receipt", () => {
  const batch = {id:'b1',ingredientId:'sku1',quantity:4,expiry:'2026-12-01',receivedOn:'2026-11-26'};
  assert.equal(validReceipt(batch,'2026-11-25',10,1),false);
  assert.equal(validReceipt({...batch,receivedOn:'2026-11-25'},'2026-11-25',3,1),false);
  assert.equal(validReceipt({...batch,receivedOn:'2026-11-25'},'2026-11-25',10,1),true);
});
