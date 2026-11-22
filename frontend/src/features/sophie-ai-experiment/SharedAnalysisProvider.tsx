"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { DemoProvider, useDemo } from "@/components/demo-provider";
import { analyzeSnapshot } from "./adviceEngine";
import { buildWorkspaceSnapshot, forecastWindow, selectWorkspaceForecast, type SharedHorizon } from "./sharedSnapshot";
import { initialPurchaseRows, preparePurchaseDraft, purchaseDocumentKey, type DemoPurchaseOrder, type PurchaseDraft, type PurchaseRow, type PurchaseRows } from "./purchaseDraft";
import { PurchaseDialogs } from "./PurchaseWorkflow";
import type { Decision, Topic } from "./NotificationCards";

function useAnalysisState() {
  const { state } = useDemo();
  const [horizon, setHorizon] = useState<SharedHorizon>(7);
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState<Topic>("shortage");
  const forecast = useMemo(() => selectWorkspaceForecast(state.sales), [state.sales]);
  const window = forecastWindow(horizon, forecast);
  const snapshot = useMemo(() => buildWorkspaceSnapshot(state, horizon, forecast), [state, horizon, forecast]);
  const version = JSON.stringify({ snapshot, window, forecastSource: forecast.kind, purchasing: state.ingredients.map(item => [item.id, item.cost, item.supplier]), suppliers: state.suppliers, store: state.profile.store });
  const analysis = useMemo(() => analyzeSnapshot(snapshot), [snapshot]);
  const [review, setReview] = useState<{ version: string; values: Record<string, Decision>; reasons: Record<string, string> }>({ version: "", values: {}, reasons: {} });
  const decisions = review.version === version ? review.values : {};
  const decisionReasons = review.version === version ? review.reasons : {};
  const [purchaseState, setPurchaseState] = useState<{ version: string; rows: PurchaseRows }>({ version: "", rows: {} });
  const defaults = useMemo(() => initialPurchaseRows(analysis), [analysis]);
  const purchaseRows = purchaseState.version === version ? purchaseState.rows : defaults;
  const [rejection, setRejection] = useState<{ version: string; ids: string[]; scope?: string } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [preview, setPreview] = useState<PurchaseDraft | null>(null);
  const [documents, setDocuments] = useState<DemoPurchaseOrder[]>([]);
  const [viewDocumentKey, setViewDocumentKey] = useState<string | null>(null);
  const viewedDocument = documents.find(document => purchaseDocumentKey(document) === viewDocumentKey) ?? null;

  function invalidateAcceptance() {
    setReview(previous => {
      if (previous.version !== version) return { version, values: {}, reasons: {} };
      const values = { ...previous.values }; const reasons = { ...previous.reasons };
      delete values.purchase; delete reasons.purchase;
      return { version, values, reasons };
    });
  }
  function editPurchase(id: string, patch: Partial<PurchaseRow>) {
    if (!defaults[id]) return;
    setPurchaseState(previous => ({ version, rows: { ...(previous.version === version ? previous.rows : defaults), [id]: { ...(previous.version === version ? previous.rows[id] : defaults[id]), ...patch } } }));
    invalidateAcceptance();
  }
  function selectPurchases(ids: string[], selected: boolean) {
    setPurchaseState(previous => {
      const rows = { ...(previous.version === version ? previous.rows : defaults) };
      for (const id of ids) if (rows[id] && !rows[id].rejectionReason) rows[id] = { ...rows[id], selected };
      return { version, rows };
    });
    invalidateAcceptance();
  }
  function requestRejection(ids: string[], scope?: string) { setRejection({ version, ids, scope }); }
  function confirmRejection(reason: string) {
    if (!rejection || rejection.version !== version) throw new Error("Data has changed. Review items and start rejection again.");
    const cleaned = reason.trim();
    if (!cleaned || cleaned.length > 500) throw new Error("Enter a reason of 1–500 characters");
    if (rejection.ids.length) {
      setPurchaseState(previous => {
        const rows = { ...(previous.version === version ? previous.rows : defaults) };
        for (const id of rejection.ids) if (rows[id]) rows[id] = { ...rows[id], selected: false, rejectionReason: cleaned };
        return { version, rows };
      });
    }
    const scope = rejection.scope;
    setReview(previous => ({ version, values: { ...(previous.version === version ? previous.values : {}), ...(scope ? { [scope]: "rejected" as const } : {}) }, reasons: { ...(previous.version === version ? previous.reasons : {}), ...(scope ? { [scope]: cleaned } : {}) } }));
    if (!scope) invalidateAcceptance();
    setRejection(null);
  }
  function decide(id: string, value: Decision) {
    if (value === "rejected") { requestRejection(id === "purchase" ? analysis.shortages.map(item => item.id) : [], id); return; }
    setReview(previous => ({ version, values: { ...(previous.version === version ? previous.values : {}), [id]: value }, reasons: { ...(previous.version === version ? previous.reasons : {}), [id]: "" } }));
  }
  const openChat = useCallback((nextTopic: Topic = "shortage") => { setTopic(nextTopic); setOpen(true); }, []);
  function prepare(note = "") { return preparePurchaseDraft(analysis, purchaseRows, state.ingredients.map(item => ({ ...item, supplierActive: state.suppliers.find(supplier => supplier.name === item.supplier)?.active ?? false })), { version, store: state.profile.store, ...window, note }); }
  function previewPurchase() { setPreview(prepare()); }
  let previewIsCurrent = false;
  if (preview) { try { previewIsCurrent = preview.sourceVersion === version && prepare().selectionKey === preview.selectionKey; } catch { /* Invalid selections cannot issue a document. */ } }
  function issuePreview() {
    if (!preview || !previewIsCurrent) throw new Error("Items or data changed. Prepare a new demo preview.");
    const key = purchaseDocumentKey(preview);
    const document = { ...preview, id: `DEMO-PO-${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, issuedAt: new Date().toISOString() };
    // Functional deduplication: repeated clicks cannot issue the same source + lines twice.
    setDocuments(previous => previous.some(item => purchaseDocumentKey(item) === key) ? previous : [...previous, document]);
    setPreview(null); setViewDocumentKey(key);
    setReview(previous => ({ version, values: { ...(previous.version === version ? previous.values : {}), purchase: "accepted" }, reasons: { ...(previous.version === version ? previous.reasons : {}), purchase: "" } }));
  }
  return { horizon, setHorizon, forecast, analysis, version, window, open, setOpen, openChat, topic, setTopic, decisions, decisionReasons, decide,
    purchaseRows, editPurchase, selectPurchases, rejection, requestRejection, confirmRejection, cancelRejection: () => setRejection(null),
    editorOpen, setEditorOpen, preview, previewPurchase, previewIsCurrent, setPreview, issuePreview, documents, viewedDocument, setViewDocumentKey };
}

const Context = createContext<ReturnType<typeof useAnalysisState> | null>(null);
function AnalysisProvider({ children }: { children: ReactNode }) {
  const value = useAnalysisState();
  return <Context.Provider value={value}>{children}<PurchaseDialogs /></Context.Provider>;
}
export function SharedSophieWorkspace({ children }: { children: ReactNode }) {
  return <DemoProvider><AnalysisProvider>{children}</AnalysisProvider></DemoProvider>;
}
export function useSharedAnalysis() {
  const value = useContext(Context);
  if (!value) throw new Error("SharedSophieWorkspace is required");
  return value;
}
