"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DemoProvider, useDemo } from "@/components/demo-provider";
import { analyzeSnapshot } from "./adviceEngine";
import { buildWorkspaceSnapshot, forecastWindow, selectWorkspaceForecast, type SharedHorizon } from "./sharedSnapshot";
import { initialPurchaseRows, preparePurchaseDraft, purchaseDocumentKey, type DemoPurchaseOrder, type PurchaseDraft, type PurchaseRow, type PurchaseRows } from "./purchaseDraft";
import {applyDemoDocumentCoverage,demoDocumentCoverage,issueDemoPurchase,cancelDemoDocument,validateDemoDocuments,demoPurchaseDocumentsKey,updateStoredDemoDocuments} from "./purchaseDocumentLifecycle";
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
  const currentAdviceRef=useRef({analysis,version});currentAdviceRef.current={analysis,version};
  const [review, setReview] = useState<{ version: string; values: Record<string, Decision>; reasons: Record<string, string> }>({ version: "", values: {}, reasons: {} });
  const decisions = review.version === version ? review.values : {};
  const decisionReasons = review.version === version ? review.reasons : {};
  const [purchaseState, setPurchaseState] = useState<{ version: string; rows: PurchaseRows }>({ version: "", rows: {} });
  const [rejection, setRejection] = useState<{ version: string; ids: string[]; scope?: string } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [preview, setPreview] = useState<PurchaseDraft | null>(null);
  const [documents,setDocuments]=useState<DemoPurchaseOrder[]>([]);
  const documentsRef=useRef<DemoPurchaseOrder[]>([]),previewToken=useRef<string|null>(null);
  const [purchaseStorageReady,setPurchaseStorageReady]=useState(false),[purchaseStorageError,setPurchaseStorageError]=useState(false);
  const storageWritable=useRef(true);
  useEffect(()=>{
    function restore(){try{const saved=localStorage.getItem(demoPurchaseDocumentsKey);const restored=saved?validateDemoDocuments(JSON.parse(saved)):[];documentsRef.current=restored;setDocuments(restored);if(!navigator.locks)throw new Error("Safe local document locking unavailable");}catch{storageWritable.current=false;setPurchaseStorageError(true);}finally{setPurchaseStorageReady(true);}}
    restore();const changed=(event:StorageEvent)=>{if(event.key===demoPurchaseDocumentsKey)restore();};globalThis.window.addEventListener("storage",changed);return()=>globalThis.window.removeEventListener("storage",changed);
  },[]);
  const defaults=useMemo(()=>applyDemoDocumentCoverage(analysis,initialPurchaseRows(analysis),documents,version),[analysis,documents,version]);
  const purchaseRows=applyDemoDocumentCoverage(analysis,purchaseState.version===version?purchaseState.rows:defaults,documents,version);
  const purchaseCoverage=Object.fromEntries(analysis.stock.map(item=>[item.id,demoDocumentCoverage(documents,version,item.id,item.unit,item.orderQuantity)]));
  async function cancelDocument(id:string){
    if(!storageWritable.current||!navigator.locks)throw new Error("Demo storage is unavailable");
    const next=await updateStoredDemoDocuments<DemoPurchaseOrder[]>(localStorage,operation=>navigator.locks.request(demoPurchaseDocumentsKey,operation),existing=>{const documents=cancelDemoDocument(existing,id,new Date().toISOString());return {documents,result:documents};});
    documentsRef.current=next;setDocuments(next);setPurchaseState({version:"",rows:{}});setPreview(null);previewToken.current=null;invalidateAcceptance();
  }
  const [viewDocumentKey, setViewDocumentKey] = useState<string | null>(null);
  const viewedDocument = documents.find(document => document.id===viewDocumentKey || purchaseDocumentKey(document) === viewDocumentKey) ?? null;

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
  function previewPurchase() { if(!purchaseStorageReady||!storageWritable.current)throw new Error("Demo document storage is unavailable. Review existing documents first."); previewToken.current=crypto.randomUUID();setPreview(prepare()); }
  let previewIsCurrent = false;
  if (preview) { try { previewIsCurrent = preview.sourceVersion === version && prepare().selectionKey === preview.selectionKey; } catch { /* Invalid selections cannot issue a document. */ } }
  const issuing=useRef(false);
  async function issuePreview() {
    if(issuing.current)return;
    if(!preview||!previewIsCurrent||!previewToken.current||!storageWritable.current||!navigator.locks)throw new Error("Demo preview changed, already issued, or storage is unavailable.");
    issuing.current=true;
    try{
      const token=previewToken.current;
      const result=await updateStoredDemoDocuments<ReturnType<typeof issueDemoPurchase>>(localStorage,operation=>navigator.locks.request(demoPurchaseDocumentsKey,operation),existing=>{
        if(currentAdviceRef.current.version!==preview.sourceVersion)throw new Error("Current demand or stock changed. Prepare a new Demo preview.");
        const issued=issueDemoPurchase(existing,preview,{id:'DEMO-PO-'+crypto.randomUUID(),issuedAt:new Date().toISOString(),issuanceKey:token},analysis);
        return {documents:issued.documents,result:issued};
      });
      previewToken.current=null;documentsRef.current=result.documents;setDocuments(result.documents);
      setPurchaseState({version:"",rows:{}});setPreview(null);setViewDocumentKey(result.document.id);
      setReview(previous=>({version,values:{...(previous.version===version?previous.values:{}),purchase:"accepted"},reasons:{...(previous.version===version?previous.reasons:{}),purchase:""}}));
    }finally{issuing.current=false;}
  }
  return { horizon, setHorizon, forecast, analysis, version, window, open, setOpen, openChat, topic, setTopic, decisions, decisionReasons, decide,
    purchaseRows, purchaseCoverage, purchaseStorageReady, purchaseStorageError, cancelDocument, editPurchase, selectPurchases, rejection, requestRejection, confirmRejection, cancelRejection: () => setRejection(null),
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
