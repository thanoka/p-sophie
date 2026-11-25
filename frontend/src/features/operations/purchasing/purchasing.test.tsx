import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { Purchasing } from "./purchasing";
import { LanguageProvider, languageFromPreference } from "../../../lib/language";
import { SharedSophieWorkspace } from "../../sophie-ai-experiment/SharedAnalysisProvider";
import { Workspace } from "../../../components/workspace";
import thai from "../../../lib/thai.json";
declare global { var purchasingTestQuery: string | undefined; }
function render(query = "", locale: "en" | "th" = "en", navigation = false) {
  globalThis.purchasingTestQuery = query;
  const body = <Purchasing />;
  return renderToStaticMarkup(<LanguageProvider initialLanguage={locale}><SharedSophieWorkspace>{navigation ? <Workspace>{body}</Workspace> : body}</SharedSophieWorkspace></LanguageProvider>);
}
test("original hierarchy keeps header, three summary cards, tabs and recommendations visible", () => {
  const html=render();
  assert.equal((html.match(/class="metric"/g) ?? []).length,3);
  assert.ok(html.indexOf('class="metrics three"') < html.indexOf('aria-label="Orders and suppliers sections"'));
  assert.ok(html.indexOf('aria-label="Orders and suppliers sections"') < html.indexOf('Purchase recommendations'));
  assert.match(html,/aria-pressed="true"[^>]*>.*?Recommendations/);
  assert.match(html,/Ask Sophie AI/); assert.match(html,/Active demo suppliers/);
});
test("authenticated Orders is an additional tab, not a replacement for recommendations", () => {
  const html=render("view=orders");
  assert.match(html,/aria-pressed="true"[^>]*>.*?Purchase orders/);
  assert.doesNotMatch(html,/How recommendations are calculated/);
  assert.match(html,/Checking your sign-in/); assert.match(html,/Supabase purchasing records/);
});
test("supplier tab preserves the gated Supabase directory and explicit local demo editor", () => {
  const html=render("view=suppliers"); assert.match(html,/Checking your sign-in/);assert.match(html,/Demo supplier settings/);
});
test("document tab preserves review action and Demo labeling", () => {
  const html=render("view=documents"); assert.match(html,/No documents yet/);assert.match(html,/Review recommendations/);assert.match(html,/No orders are sent to suppliers/);
});
test("existing stock-planner deep link opens its original Supabase component", () => {
  const html=render("view=recommendations");assert.match(html,/<details id="supabase-purchase-planner" open="">/);assert.match(html,/Purchase planner/);assert.match(html,/not an automatic Live forecast/);
});
test("Thai title, fourth tab and all original navigation destinations remain available", () => {
  const html=render("","th",true); assert.ok(html.includes(thai["Orders & Suppliers"])); assert.ok(html.includes(thai["Purchase orders"]));
  for(const href of ["/forecast/","/menu/","/promotions/","/pos/","/","/purchasing/","/inventory/","/waste/","/settings/"])assert.ok([...html.matchAll(/href="([^"]*)"/g)].some(match => (match[1].replace(/\/$/, "") || "/") === (href.replace(/\/$/, "") || "/")), href);
});
test("Thai is default and explicit saved English remains selectable", () => {assert.equal(languageFromPreference(null),"th");assert.equal(languageFromPreference("th"),"th");assert.equal(languageFromPreference("en"),"en");});
