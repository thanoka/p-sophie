import type { SourceRequest, SourceResult } from "./forecastDataSourceProvider";
import type { ForecastV4ModelInput } from "./forecastV4Model";
import type { AdviceCardKind, AdviceLocale, MessengerAdviceSnapshot } from "./adviceMessengerAdapter";
import { adviceCopy } from "./adviceMessengerAdapter";
import type { Analysis } from "./adviceEngine";
import type { Topic } from "./NotificationCards";
import { addDays, dateOnly, requiredNumber } from "./supabaseDataAdapter";
import type { LiveAssistantRequest } from "./liveAssistantContract";

export type MessengerTab = "forecast" | "assistant";
export type MessengerMode = SourceRequest["mode"];
export type SophieIntent = "forecast" | "inventory" | "top_selling" | "low_selling" | "shortage" | "surplus" | "reorder" | "promotion" | "festival" | "menu_recommendation";
export const suggestedQuestions: readonly { intent: SophieIntent; th: string; en: string }[] = [
  { intent: "shortage", th: "ตอนนี้มีวัตถุดิบอะไรใกล้หมด", en: "Which ingredients are running low?" },
  { intent: "top_selling", th: "เมนูไหนขายดีที่สุด", en: "Which menus sell best?" },
  { intent: "low_selling", th: "เมนูไหนขายไม่ดี", en: "Which menus sell least?" },
  { intent: "reorder", th: "ควรสั่งซื้ออะไรเพิ่ม", en: "What should I reorder?" },
  { intent: "surplus", th: "วัตถุดิบอะไรเหลือมาก", en: "Which ingredients are in surplus?" },
  { intent: "promotion", th: "โปรโมชั่นกระทบสต็อกอย่างไร", en: "How do promotions affect stock?" },
];
export function classifySophieIntent(question: string): SophieIntent | null {
  const rules: readonly [SophieIntent, RegExp][] = [
    ["low_selling", /ขายไม่ดี|ขายน้อย|ขายต่ำ|sell(?:s)?\s+(?:least|worst)|not\s+selling|low.?selling|slow.?selling|least.?sold/i],
    ["top_selling", /ขายดี|ขายมาก|ขายสูง|sell(?:s)?\s+best|best.?selling|top.?selling|most.?sold|popular/i],
    ["promotion", /โปรโมชั่น|โปรโมชัน|โปรโมชั่|promotion|promo\b|campaign|discount/i],
    ["festival", /เทศกาล|festival|holiday/i],
    ["reorder", /สั่งซื้อ|ซื้อเพิ่ม|เติมสต็อก|reorder|restock|purchas|order\s+more/i],
    ["surplus", /ส่วนเกิน|เหลือมาก|เหลือเยอะ|surplus|excess|overstock/i],
    ["shortage", /ขาด|ใกล้หมด(?!อายุ)|shortage|running\s+low|low\s+stock|run\s+out/i],
    ["menu_recommendation", /แนะนำเมนู|ทำเมนู|ควรทำ|เมนูไหนทำ|menus?.*(?:cook|make)|menu\s*(?:idea|recommend)|recommend\s*(?:a\s*)?menu/i],
    ["forecast", /พยากรณ์|แนวโน้ม|ภาพรวม|forecast|predict|overview|warning|data\s*quality|คุณภาพ|คำเตือน/i],
    ["inventory", /วัตถุดิบ|สต็อก|คงคลัง|หมดอายุ|inventory|stock|on.?hand|expir/i],
  ];
  return rules.find(([, expression]) => expression.test(question))?.[0] ?? null;
}
export function nextMessengerTab(current: MessengerTab, key: string): MessengerTab | null {
  if (key === "Home") return "forecast";
  if (key === "End") return "assistant";
  if (key === "ArrowLeft" || key === "ArrowRight") return current === "forecast" ? "assistant" : "forecast";
  return null;
}
export function navigateMessengerTab(event: { key: string; preventDefault(): void }, current: MessengerTab, select: (tab: MessengerTab) => void, focus: (tab: MessengerTab) => void) {
  const next = nextMessengerTab(current, event.key);
  if (!next) return;
  event.preventDefault(); select(next); focus(next);
}
/** The current provider prepares sources only. It cannot authorize model output. */
export function messengerSourceGate(mode: MessengerMode, providerResult?: SourceResult, authenticated = false) {
  if (mode === "demo") return { ready: true, reason: null } as const;
  if (!authenticated) return { ready: false, reason: "AUTH_AND_VALIDATED_PROVIDER_REQUIRED" } as const;
  if (!providerResult || providerResult.mode !== mode || providerResult.source !== "supabase") return { ready: false, reason: "SOURCE_NOT_CONFIGURED_OR_MISMATCHED" } as const;
  if (providerResult.status !== "ready") return { ready: false, reason: providerResult.reason } as const;
  // No inference output exists in SourceResult. Source-read readiness alone must
  // never relabel the Demo snapshot or claim a Live/Simulation model forecast.
  return { ready: false, reason: "PYTHON_V4_INFERENCE_NOT_READY" } as const;
}
export type VerifiedSalesHistory = {
  mode: MessengerMode; simulationId: string | null; dataSource: "fixture" | "supabase";
  asOfDate: string; from: string; through: string; coverageComplete: boolean;
  netSalesVerified: boolean; reference: string;
  menus: readonly { menuSkuId: string; name: string }[];
  rows: ForecastV4ModelInput["historyWeekly"];
};
export function rankVerifiedMenuSales(history: VerifiedSalesHistory | undefined, scope: { mode: MessengerMode; asOfDate: string; simulationId?: string | null }) {
  if (!history || history.mode !== scope.mode || history.asOfDate !== scope.asOfDate || !history.reference.trim() || !history.coverageComplete || !history.netSalesVerified) return null;
  if (history.simulationId !== (scope.simulationId ?? null) || (scope.mode === "simulation" ? !history.simulationId : history.simulationId !== null)) return null;
  if (history.dataSource !== (scope.mode === "demo" ? "fixture" : "supabase")) return null;
  try {
    if (dateOnly(history.from) !== history.from || dateOnly(history.through) !== history.through || history.from > history.through || history.through > scope.asOfDate || new Date(history.from).getUTCDay() !== 1 || new Date(history.through).getUTCDay() !== 0 || (Date.parse(history.through) - Date.parse(history.from)) / 86400000 >= 56) return null;
    const menus = new Map(history.menus.map(row => [row.menuSkuId, row.name]));
    if (!menus.size || menus.size !== history.menus.length || [...menus].some(([id, name]) => !id.trim() || !name.trim())) return null;
    const totals = new Map<string, number>(), seen = new Set<string>();
    for (const row of history.rows) {
      const week = dateOnly(row.week_start), key = JSON.stringify([week, row.sku_id]);
      if (week !== row.week_start || week < history.from || addDays(week, 6) > history.through || new Date(week).getUTCDay() !== 1 || !menus.has(row.sku_id) || seen.has(key)) return null;
      seen.add(key); totals.set(row.sku_id, requiredNumber((totals.get(row.sku_id) ?? 0) + requiredNumber(row.target_qty, "net historical sales"), "total sales"));
    }
    // Missing observations cannot be ranked as zero-selling menus.
    for (let week = history.from; week <= history.through; week = addDays(week, 7)) for (const id of menus.keys()) if (!seen.has(JSON.stringify([week, id]))) return null;
    const rows = [...totals].map(([menuSkuId, quantity]) => ({ menuSkuId, name: menus.get(menuSkuId)!, quantity }));
    return { from: history.from, through: history.through, top: [...rows].sort((a, b) => b.quantity - a.quantity || a.menuSkuId.localeCompare(b.menuSkuId)).slice(0, 3), low: [...rows].sort((a, b) => a.quantity - b.quantity || a.menuSkuId.localeCompare(b.menuSkuId)).slice(0, 3) };
  } catch { return null; }
}
export type SophieReply = { intent: SophieIntent | null; available: boolean; lines: string[]; adviceTopic?: AdviceCardKind | "all"; workspaceTopic?: Topic };
export function answerSophieQuestion(question: string, context: { locale: AdviceLocale; mode: MessengerMode; snapshot?: MessengerAdviceSnapshot | null; workspace?: Analysis; history?: VerifiedSalesHistory }): SophieReply {
  const intent = classifySophieIntent(question), c = (en: string, th: string) => adviceCopy(context.locale, en, th);
  const missing = (): SophieReply => ({ intent, available: false, lines: [c("No verified data is available yet.", "ยังไม่มีข้อมูลที่ตรวจสอบได้")] });
  // Live/Simulation answers stay blocked until a validated inference integration
  // exists. No fixture is consulted by these branches.
  if (context.mode !== "demo") return missing();
  const snapshot = context.snapshot;
  if (snapshot && (!snapshot.demo || snapshot.engineResult.dataSource !== "fixture" || snapshot.engineResult.sourceType !== "demo")) return missing();
  if (intent === "top_selling" || intent === "low_selling") {
    const asOfDate = snapshot?.asOfDate ?? context.workspace?.asOf;
    const ranks = asOfDate ? rankVerifiedMenuSales(context.history, { mode: context.mode, asOfDate }) : null;
    if (!ranks) return missing();
    return { intent, available: true, lines: [c(`Historical net sales · ${ranks.from} – ${ranks.through}`, `ยอดขายย้อนหลังสุทธิ · ${ranks.from} – ${ranks.through}`), ...(intent === "top_selling" ? ranks.top : ranks.low).map(row => `${row.name}: ${new Intl.NumberFormat(context.locale).format(row.quantity)} ${c("units sold", "หน่วยที่ขาย")}`)] };
  }
  if (intent === "promotion" || intent === "festival" || intent === null) return missing();
  if (snapshot) {
    if (intent === "forecast") return { intent, available: true, adviceTopic: "all", lines: [c(`DEMO · ${snapshot.periodStart} – ${snapshot.periodEnd}`, `DEMO · ${snapshot.periodStart} – ${snapshot.periodEnd}`), c(`Menus in scope: ${snapshot.engineResult.menuScope.length}. Analysis status: ${snapshot.engineResult.status}.`, `เมนูในขอบเขต ${snapshot.engineResult.menuScope.length} รายการ · สถานะการคำนวณ ${snapshot.engineResult.status}`)] };
    if (intent === "inventory") {
      const rows = snapshot.engineResult.ingredients.filter(row => row.availableStock !== null && row.baseUnit);
      if (!rows.length) return missing();
      return { intent, available: true, lines: [c(`DEMO · Stock as of ${snapshot.asOfDate}`, `DEMO · สต็อก ณ ${snapshot.asOfDate}`), ...rows.slice(0, 6).map(row => `${row.ingredientName ?? row.ingredientSkuId}: ${new Intl.NumberFormat(context.locale, { maximumFractionDigits: 20 }).format(row.availableStock!)} ${row.baseUnit}`)] };
    }
    if (intent === "shortage" || intent === "surplus" || intent === "reorder") {
      const cards = snapshot.cards.filter(card => card.kind === intent);
      if (!cards.length) return missing();
      const available = cards.some(card => card.certainty !== "unavailable");
      return { intent, available, adviceTopic: intent, lines: [`DEMO · ${snapshot.periodStart} – ${snapshot.periodEnd}`, ...(!available ? missing().lines : []), c("Engine calculation and its limitations", "ผลคำนวณจาก Engine พร้อมข้อจำกัด"), ...cards.slice(0, 5).flatMap(card => [`${card.title}: ${card.certainty === "unavailable" ? `${missing().lines[0]} — ` : ""}${card.message}`, ...card.limitations])] };
    }
    // V4's engine does not allocate a cross-menu production plan.
    return missing();
  }
  if (context.workspace) {
    const workspaceTopic: Topic | undefined = ({ forecast: "summary", inventory: "shortage", shortage: "shortage", surplus: "surplus", reorder: "purchase", menu_recommendation: "menus" } as Partial<Record<SophieIntent, Topic>>)[intent];
    if (!workspaceTopic) return missing();
    if (intent !== "inventory" && !context.workspace.completeDemand) return missing();
    if ((intent === "menu_recommendation" && !context.workspace.menuPlan.length)
      || (intent === "shortage" && !context.workspace.shortages.length)
      || (intent === "surplus" && !context.workspace.surplus.length)
      || (intent === "reorder" && !context.workspace.shortages.some(row => row.validPolicy))) return missing();
    return { intent, available: true, workspaceTopic, lines: [c(`DEMO · Existing Workspace calculation as of ${context.workspace.asOf}. Open Forecast to inspect quantities, recipes and limitations.`, `DEMO · ผลคำนวณ Workspace ณ ${context.workspace.asOf} เปิดแท็บพยากรณ์เพื่อดูปริมาณ สูตร และข้อจำกัด`)] };
  }
  return missing();
}
export type MessengerMessage = { id: number; user: string; liveRequest?: LiveAssistantRequest };
export type MessengerState = { tab: MessengerTab; draft: string; threads: Record<string, MessengerMessage[]>; sequence: number };
export const initialMessengerState: MessengerState = { tab: "forecast", draft: "", threads: {}, sequence: 0 };
export function messengerReducer(state: MessengerState, action: { type: "tab"; tab: MessengerTab } | { type: "draft"; value: string } | { type: "ask"; contextKey: string; question: string; liveRequest?: LiveAssistantRequest }): MessengerState {
  if (action.type === "tab") return { ...state, tab: action.tab };
  if (action.type === "draft") return { ...state, draft: action.value.slice(0, 300) };
  const question = action.question.trim().slice(0, 300);
  if (!question) return state;
  const sequence = state.sequence + 1;
  const threads = { ...state.threads, [action.contextKey]: [...(state.threads[action.contextKey] ?? []).slice(-11), { id: sequence, user: question, ...(action.liveRequest ? { liveRequest: action.liveRequest } : {}) }] };
  // Bound session memory while retaining independent source/run conversations.
  const retained = Object.keys(threads).sort((a, b) => (threads[b].at(-1)?.id ?? 0) - (threads[a].at(-1)?.id ?? 0)).slice(0, 12);
  return { ...state, draft: "", sequence, threads: Object.fromEntries(retained.map(key => [key, threads[key]])) };
}
