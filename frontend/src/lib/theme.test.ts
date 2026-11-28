import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { defaultTheme, themeStartupScript, themeStorageKey } from "./theme";
function startup(saved: string | null, blocked = false) {
  const state = { saved }, document = { documentElement: { dataset: {} as Record<string,string> } };
  let listener: (event: { key: string | null }) => void = () => {};
  runInNewContext(themeStartupScript, { document, localStorage: { getItem(key: string) { assert.equal(key, themeStorageKey); if (blocked) throw Error("Storage blocked"); return state.saved; } }, window: { addEventListener(event: string, callback: typeof listener) { assert.equal(event,"storage"); listener=callback; } } });
  return { state, document, change(key: string | null) { listener({ key }); }, theme() { return document.documentElement.dataset.theme; } };
}
test("new origins use original dark/gold before rendering", () => { assert.equal(defaultTheme,"dark"); assert.equal(startup(null).theme(),"dark"); });
test("explicit saved Light and Dark choices are preserved", () => { assert.equal(startup("light").theme(),"light"); assert.equal(startup("dark").theme(),"dark"); });
test("blocked storage and invalid preferences retain usable dark mode", () => { assert.equal(startup(null,true).theme(),"dark"); assert.equal(startup("invalid").theme(),"dark"); });
test("cross-tab preference changes and clearing storage stay consistent", () => { const s=startup("dark");s.state.saved="light";s.change("unrelated");assert.equal(s.theme(),"dark");s.change(themeStorageKey);assert.equal(s.theme(),"light");s.state.saved=null;s.change(null);assert.equal(s.theme(),"dark"); });
