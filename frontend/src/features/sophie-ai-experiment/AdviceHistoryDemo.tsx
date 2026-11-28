"use client";

import { useEffect, useRef, useState } from "react";
import { adviceCopy, type AdviceCardKind, type MessengerAdviceSnapshot } from "./adviceMessengerAdapter";
import { AdviceMessengerCards } from "./AdviceMessengerCards";
import { AdviceHistoryView, type HistoryViewStyles } from "./AdviceHistoryView";
import { asAsyncAdviceHistoryRepository, createAdviceHistoryRepository, demoHistoryStorageKey, type AdviceHistoryEntry, type AdviceHistoryRepository, type HistoryStatus } from "./adviceHistoryRepository";

const defaultRepositoryFactory = () => asAsyncAdviceHistoryRepository(createAdviceHistoryRepository("demo", window.localStorage));

export function AdviceHistoryDemo({ snapshot, topic, styles, repositoryFactory = defaultRepositoryFactory }: { snapshot: MessengerAdviceSnapshot; topic: AdviceCardKind | "all"; styles: HistoryViewStyles; repositoryFactory?: () => AdviceHistoryRepository }) {
  const c = (en: string, th: string) => adviceCopy(snapshot.locale, en, th);
  const repository = useRef<AdviceHistoryRepository | null>(null);
  const busy = useRef(false);
  const [entries, setEntries] = useState<AdviceHistoryEntry[]>([]);
  const [view, setView] = useState<"advice" | "history">("advice");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<"saved" | "decision" | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true, generation = 0;
    async function read() {
      const request = ++generation;
      try {
        const repo = repositoryFactory();
        if (repo.mode !== "demo" || repo.simulationId !== null) throw new Error("Demo Messenger requires a Demo History repository");
        const rows = await repo.list();
        if (!active || request !== generation) return;
        repository.current = repo; setEntries(rows); setReady(true); setError(null);
      } catch { if (active && request === generation) { repository.current = null; setReady(false); setError("storage"); } }
    }
    read();
    const sync = (event: StorageEvent) => { if (event.key === demoHistoryStorageKey || event.key === null) read(); };
    window.addEventListener("storage", sync);
    return () => { active = false; repository.current = null; window.removeEventListener("storage", sync); };
  }, [repositoryFactory]);
  async function save(adviceId: string) {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!repository.current) throw new Error("Storage unavailable");
      const repo = repository.current;
      await repo.create(snapshot, adviceId, new Date().toISOString(), null, { mode: "demo", simulationId: null });
      const rows = await repo.list();
      if (repository.current === repo) { setEntries(rows); setError(null); setNotice("saved"); }
    } catch { setError("save"); setNotice(null); } finally { busy.current = false; }
  }
  async function decide(adviceId: string, status: HistoryStatus, reason: string) {
    if (busy.current) return false;
    busy.current = true;
    try {
      if (!repository.current) throw new Error("Storage unavailable");
      const repo = repository.current;
      await repo.transition(adviceId, status, new Date().toISOString(), reason, null);
      const rows = await repo.list();
      if (repository.current !== repo) return false;
      setEntries(rows); setError(null); setNotice("decision"); return true;
    } catch { setError("decision"); setNotice(null); return false; } finally { busy.current = false; }
  }
  return <>
    <div className={styles.topics} role="group" aria-label={c("Advice and History", "คำแนะนำและประวัติ")}>
      <button type="button" aria-pressed={view === "advice"} onClick={() => setView("advice")}>{c("Advice", "คำแนะนำ")}</button>
      <button type="button" aria-pressed={view === "history"} onClick={() => setView("history")}>{c("Demo History", "ประวัติ Demo")} ({entries.length})</button>
    </div>
    <p className={styles.caption}>{c("Only explicitly saved DEMO cards are kept in this browser. No identity is inferred, no Supabase write and no PO is created.", "เก็บเฉพาะการ์ด DEMO ที่กดบันทึกในเบราว์เซอร์นี้ ไม่เดาตัวตนผู้ใช้ ไม่เขียน Supabase และไม่สร้าง PO")}</p>
    {error && <p role="alert">{c("History operation failed. Storage may be unavailable, full, invalid, or the decision has already changed. No successful save is assumed; existing data is preserved.", "ดำเนินการประวัติไม่สำเร็จ พื้นที่จัดเก็บอาจใช้ไม่ได้ เต็ม ข้อมูลไม่ถูกต้อง หรือสถานะเปลี่ยนแล้ว จะไม่ถือว่าบันทึกสำเร็จและไม่ลบข้อมูลเดิม")}</p>}
    {notice && <p role="status">{notice === "saved" ? c("Saved to Demo History (duplicate advice is kept once).", "บันทึก Demo History แล้ว (คำแนะนำซ้ำเก็บเพียงครั้งเดียว)") : c("Decision recorded locally; no purchase order was created.", "บันทึกการตัดสินใจในเครื่องแล้ว ไม่ได้สร้าง PO")}</p>}
    {view === "advice" ? <AdviceMessengerCards snapshot={snapshot} topic={topic} styles={styles} onSaveAdvice={ready ? save : undefined} savedAdviceIds={entries.map(entry => entry.adviceId)} /> : <AdviceHistoryView entries={entries} locale={snapshot.locale} onDecision={decide} styles={styles} />}
  </>;
}
