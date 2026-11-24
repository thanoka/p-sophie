import { classifySophieIntent } from "./sophieMessengerController";
import type { LiveAssistantIntent } from "./liveAssistantContract";

export function routeLiveAssistantIntent(question: string): LiveAssistantIntent {
  if (/พยากรณ์|forecast|predict/i.test(question)) return "forecast";
  if (/หมดอายุ|expiry|expire|profit|กำไร|weather|อากาศ/i.test(question)) return "unsupported";
  if (/เปรียบเทียบ|เทียบ.*ยอด|compare|comparison|versus|\bvs\b/i.test(question)) return "sales_comparison";
  if (/(?:วัตถุดิบ|สต็อก).*(?:มีอยู่มาก|มากที่สุด)|highest\s+stock|most\s+stock/i.test(question)) return "high_stock";
  if (/สต็อกต่ำ|วัตถุดิบ.*ต่ำกว่า|below.*threshold/i.test(question)) return "shortage";
  if (/อันดับ|จัดอันดับ|ranking|\brank\b|highest revenue/i.test(question)) return classifySophieIntent(question) === "low_selling" ? "low_selling" : "top_selling";
  const intent = classifySophieIntent(question);
  return intent === "surplus" ? "high_stock" : intent ?? "unsupported";
}
