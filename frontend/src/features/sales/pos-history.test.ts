import test from "node:test";
import assert from "node:assert/strict";
import { readPosHistory } from "./pos-history";
import type { ReadClient } from "../sophie-ai-experiment/supabaseForecastRepository";
const now = new Date("2026-11-25T03:00:00Z");
const row = { Order_DateTime: "2026-11-24T18:30:00+00:00", Menu_SKU_ID: "SKU-M001", Quantity: "2.125", Promotion_ID: null };
function client(data: unknown[], count = data.length, status = 206, code?: string) {
  const calls: unknown[][] = [], response = { data, count, status, error: code ? { code } : null };
  const q = { order(...args: unknown[]) { calls.push(["order", ...args]); return q; }, range(...args: unknown[]) { calls.push(["range", ...args]); return Promise.resolve(response); }, abortSignal() { return q; } };
  return { calls, reader: { from(table: string) { calls.push(["from", table]); return { select(columns: string, options: unknown) { calls.push(["select", columns, options]); return q; } }; } } as unknown as ReadClient };
}
test("bounded verified-column preview preserves raw values and does not paginate", async () => {
  const c = client([row], 196541), r = await readPosHistory(c.reader, now);
  assert.deepEqual(c.calls.find(call => call[0] === "range"), ["range", 0, 99]); assert.equal(c.calls.filter(call => call[0] === "range").length, 1);
  assert.equal(r.rows[0].quantity, 2.125); assert.equal(r.truncated, true); assert.equal(r.complete, false);
  assert.deepEqual(r.rows[0], { soldAt: row.Order_DateTime, menuSkuId: "SKU-M001", quantity: 2.125, promotionId: null });
});
test("duplicates and signed quantities remain raw, without refund assumptions", async () => { const r = await readPosHistory(client([row,row,{ ...row, Quantity: -3 }]).reader,now); assert.equal(r.rows.length,3); assert.equal(r.rows[2].quantity,-3); });
test("future instants are excluded even on the current Bangkok day", async () => { const r=await readPosHistory(client([row,{ ...row, Order_DateTime: "2026-11-25T23:00:00+07:00" }]).reader,now); assert.equal(r.excludedFuture,1); assert.equal(r.rows.length,1); });
test("offset-free timestamps, nulls and invalid rows are counted", async () => { const r=await readPosHistory(client([{ ...row, Order_DateTime:"2026-11-24T10:00:00" },{ ...row, Quantity:null },{ ...row, Quantity:"bad" },{ Quantity:1 }]).reader,now); assert.equal(r.invalidRows,4); assert.equal(r.rows.length,0); });
test("empty RLS results never become Demo or a complete-history claim", async () => { const r=await readPosHistory(client([]).reader,now); assert.equal(r.sampledRows,0); assert.deepEqual(r.rows,[]); assert.equal(r.source,"supabase"); assert.equal(r.complete,false); });
test("permission and authentication errors remain distinct", async () => { await assert.rejects(readPosHistory(client([],0,403,"42501").reader,now),/permission_denied/); await assert.rejects(readPosHistory(client([],0,401,"PGRST301").reader,now),/authentication_required/); });
test("schema and invalid metadata fail closed", async () => { await assert.rejects(readPosHistory(client([],0,400,"42703").reader,now),/schema_mismatch/); await assert.rejects(readPosHistory(client([row],0).reader,now),/INVALID_READ_METADATA/); await assert.rejects(readPosHistory(client(Array(101).fill(row)).reader,now),/INVALID_READ_METADATA/); });
test("invalid as-of is rejected before querying", async () => { const c=client([row]); await assert.rejects(readPosHistory(c.reader,new Date("bad")),/INVALID_ASOF/); assert.equal(c.calls.length,0); });
