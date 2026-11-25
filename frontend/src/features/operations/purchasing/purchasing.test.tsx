import { PurchaseLifecycleAvailability } from "./purchase-lifecycle-availability";
import { purchaseCandidate } from "./purchase-lifecycle";
import { analyzeForecastV4 } from "../../sophie-ai-experiment/suggestAdviceEngine";
import { createSuggestAdviceFixture } from "../../sophie-ai-experiment/suggestAdviceFixtures";
import { SupplierDirectory } from "./suppliers";
import { SupplierDetails, SupplierIngredientTable } from "./live-suppliers";
import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkspacePurchasingDemo as Purchasing } from "./purchasing";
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
test("supplier tab has one authenticated management entry without the redundant section", () => {
  const html=render("view=suppliers"); assert.match(html,/Checking your sign-in/);assert.doesNotMatch(html,/Demo supplier settings/);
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

test("recommendations and orders disable unsupported PO mutations explicitly", () => {for(const query of ["","view=orders"]){const html=render(query);assert.match(html,/database idempotency/);for(const label of ["Create confirmed PO","Confirm actual receipt","Cancel outstanding quantity"])assert.ok(html.includes('disabled="">'+label));}});

const liveSuppliers = [
  { name: "Fixture Live Supplier", description: "Verified-shape test fixture", supplies: [{ supply: "Fixture Flour", minimumOrder: 12, leadTime: 3 }, { supply: "Fixture Salt", minimumOrder: null, leadTime: null }] },
  { name: "Heritage Meats", description: null, supplies: [{ supply: "Fixture Beef", minimumOrder: 0, leadTime: 0 }] },
];
function renderSupplier(content = <SupplierDirectory liveSuppliers={liveSuppliers} />, locale: "en" | "th" = "en") {
  return renderToStaticMarkup(<LanguageProvider initialLanguage={locale}><SharedSophieWorkspace>{content}</SharedSophieWorkspace></LanguageProvider>);
}
test("single supplier management table includes live browsing, local controls and row details", () => {
  const html=renderSupplier();
  assert.equal((html.match(/<table>/g)??[]).length,1);
  assert.equal((html.match(/<h2>Supplier directory<\/h2>/g)??[]).length,1);
  assert.match(html,/Fixture Live Supplier/);assert.match(html,/Add supplier.*DEMO/);
  assert.match(html,/Deactivate/);assert.match(html,/Supabase suppliers are read-only/);
  assert.equal((html.match(/aria-label="View details: /g)??[]).length,11);
  assert.doesNotMatch(html,/View supplies for/);
});
test("same-name live and Demo suppliers retain separate sources and editing permissions", () => {
  const html=renderSupplier(), rows=[...html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(m=>m[1]);
  const live=rows.find(r=>r.includes("Fixture Live Supplier"))!;
  assert.match(live,/Supabase/);assert.match(live,/Read-only/);assert.match(live,/Unknown/);
  assert.doesNotMatch(live,/Edit |Deactivate|Delete /);
  const identical=rows.filter(r=>r.includes("<strong>Heritage Meats</strong>"));
  assert.equal(identical.length,2);
  assert.equal(identical.filter(r=>r.includes("Browser-local")).length,1);
});
test("ingredient detail table retains known MOQ/lead time and never turns null into zero", () => {
  const html=renderSupplier(<SupplierIngredientTable supplies={liveSuppliers[0].supplies} />);
  assert.match(html,/Fixture Flour/);assert.match(html,/Minimum order/);assert.match(html,/Lead time \(days\)/);
  assert.match(html,/>12<\/td>/);assert.match(html,/>3<\/td>/);
  const nullRow=html.slice(html.indexOf("Fixture Salt"));
  assert.equal((nullRow.match(/>—<\/td>/g)??[]).length,3);
  const zero=renderSupplier(<SupplierIngredientTable supplies={liveSuppliers[1].supplies} />);
  assert.equal((zero.match(/>0<\/td>/g)??[]).length,2);
});
test("details reuse the original dialog and table components with explicit source", () => {
  const html=renderSupplier(<SupplierDetails supplier={{...liveSuppliers[0],origin:"supabase"}} onClose={()=>{}} />);
  assert.match(html,/<dialog[^>]*class="dialog"/);assert.match(html,/Fixture Flour/);assert.match(html,/Supabase/);
  assert.match(html,/Read-only/);assert.match(html,/Close dialog/);
});
test("Thai details action and live-load errors remain explicit without a second directory", () => {
  const th=renderSupplier(undefined,"th");assert.match(th,/\u0e23\u0e32\u0e22\u0e25\u0e30\u0e40\u0e2d\u0e35\u0e22\u0e14\u0e27\u0e31\u0e15\u0e16\u0e38\u0e14\u0e34\u0e1a/);
  const html=renderSupplier(<SupplierDirectory liveNotice="Could not load suppliers from Supabase. Refresh to try again." />);
  assert.match(html,/Could not load suppliers/);assert.match(html,/DEMO/);
  assert.equal((html.match(/<table>/g)??[]).length,1);
});

test("confirmed PO presentation shows ordered reference and cancellation refresh without enabling writes", () => {
  const candidate=purchaseCandidate(analyzeForecastV4(createSuggestAdviceFixture()),"BEEF","demo");
  const confirmed={schemaVersion:1 as const,poId:"test-confirmed-PO",candidate,ordered:candidate.quantityBase,events:[]};
  const html=renderSupplier(<PurchaseLifecycleAvailability confirmed={confirmed} />);
  assert.match(html,/Ordered/); assert.match(html,/test-confirmed-PO/);assert.match(html,/disabled/);
});
