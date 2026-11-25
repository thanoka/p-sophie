import test from "node:test";
import assert from "node:assert/strict";
import { liveObservationCutoff,trainingScheduleReadiness,exportPreparation } from "./realDataPreparationExport";
import { addDays } from "./supabaseDataAdapter";
const rows=(n:number)=>Array.from({length:n},(_,i)=>({week_start:addDays("2024-01-01",i*7),sku_id:"A",target_qty:2}));
test("Bangkok cutoff excludes the incomplete observation week",()=>{assert.equal(liveObservationCutoff(new Date("2026-11-25T01:00:00Z")).completeWeeksThrough,"2026-11-22");});
test("98 weeks cannot pass unchanged Colab validation; 125 weeks can",()=>{const a=rows(98),b=rows(125);assert.equal(trainingScheduleReadiness(a,addDays(a.at(-1)!.week_start,6)).ready,false);assert.equal(trainingScheduleReadiness(b,addDays(b.at(-1)!.week_start,6)).ready,true);});
test("missing weeks/menu coverage, duplicate and future rows never become ready",()=>{const r=rows(125),end=addDays(r.at(-1)!.week_start,6);assert.equal(trainingScheduleReadiness(r.filter((_,i)=>i!==2),end).ready,false);assert.throws(()=>trainingScheduleReadiness([...r,r[0]],end));assert.throws(()=>trainingScheduleReadiness(r,"2024-01-07"));});
test("unverified or Demo preparations cannot be exported as real Supabase",()=>{const result={mode:"demo",status:"ready",modelInputDraft:{dataAsOfDate:"2026-11-22",historyWeekly:rows(98)},validation:{forecastSourcesReady:true},issues:[],audit:{}};assert.throws(()=>exportPreparation(result,"2026-11-22",new Date("2026-11-25")));assert.throws(()=>exportPreparation({...result,mode:"live",validation:{forecastSourcesReady:false}},"2026-11-22",new Date("2026-11-25")));});

test("export retains Supabase provenance and cutoff but never enables features or Live",()=>{
  const cutoff="2026-11-22", history=rows(98);
  const output=exportPreparation({mode:"live",status:"ready",modelInputDraft:{dataAsOfDate:cutoff,historyWeekly:history},validation:{forecastSourcesReady:true},issues:[],audit:{completedRows:123}},cutoff,new Date("2026-11-25"));
  assert.equal(output.source,"authenticated_supabase");assert.equal(output.liveForecastEnabled,false);assert.equal(output.featureMatrixReady,false);
  assert.equal(output.training.ready,false);assert.equal(output.weekly,history);
});

import {validatePreparedRows,type PreparedWeeklyRow} from "./mlPersistenceContract";
test("ML persistence rejects sample/incomplete data and validates 50 ordered feature values",()=>{
 const order=Array.from({length:50},(_,i)=>"f"+i);
 const row:PreparedWeeklyRow={owner_id:"test",preparation_run_id:"test",sku_id:"sku",week_start:"2026-11-16",cutoff:"2026-11-22",target_qty:1,features:Array(50).fill(1),feature_order:order,pipeline_version:"test",source_provenance:{source:"authenticated_supabase",complete:true,quantityMeaning:"team-confirmed-net-nonnegative",rulesReference:"fixture-reviewed-rules"},validation_metadata:{trainingReady:true,featureParityVerified:true},dataset_sha256:"a".repeat(64)};
 validatePreparedRows([row],order);
 assert.throws(()=>validatePreparedRows([{...row,source_provenance:{source:"authenticated_supabase",complete:false}}],order),/UNVERIFIED/);
 assert.throws(()=>validatePreparedRows([{...row,features:[NaN,...row.features.slice(1)]}],order),/FEATURE/);
 assert.throws(()=>validatePreparedRows([row,row],order),/DUPLICATE/);
 assert.throws(()=>validatePreparedRows([{...row,week_start:"2026-11-23"}],order),/INCOMPLETE/);
});

import {reconcileInvoiceMirror} from './mlSupplementEvidence';
test('invoice-linked POS is compared, never added to its mirrored sale lines',()=>{
 const tables={sales_pos_invoices:[{id:'i',invoice_key:'bill'}],sales_pos_lines:[{id:'l',invoice_id:'i',payload:{menuId:'sku',status:'paid',quantity:2}},{id:'standalone',invoice_id:null,payload:{status:'refunded',quantity:1}}],POS_linkage:[{Invoice_Key:'bill',Menu_SKU_ID:'sku',Quantity:2}]};
 const reports=Object.keys(tables).map(table=>({table,complete:true}));
 const result=reconcileInvoiceMirror(tables,reports);assert.equal(result.verified,true);assert.equal(result.standaloneLines,1);assert.equal(result.combineSourcesAllowed,false);assert.equal(result.legacyQuantitySemanticsVerified,false);
 assert.equal(reconcileInvoiceMirror({...tables,POS_linkage:[{Invoice_Key:'bill',Menu_SKU_ID:'sku',Quantity:3}]},reports).verified,false);
 assert.equal(reconcileInvoiceMirror({},[]).verified,false);
});
test('reduced Live feature persistence requires explicit methodology approval and net-target evidence',()=>{
 const featureOrder=approvedLivePolicy.featureOrder;
 const row:PreparedWeeklyRow={owner_id:'fixture-owner',preparation_run_id:'fixture-run',sku_id:'sku',week_start:'2026-11-16',cutoff:'2026-11-22',target_qty:1,feature_schema:'live_sales_calendar_13',features:['sku',...Array(12).fill(null)],feature_order:featureOrder,pipeline_version:'test',source_provenance:{source:'authenticated_supabase',complete:true,quantityMeaning:'team-confirmed-net-nonnegative',rulesReference:'fixture-rules'},validation_metadata:{trainingReady:true,featureParityVerified:true},dataset_sha256:'a'.repeat(64)};
 assert.throws(()=>validatePreparedRows([row],featureOrder),/APPROVAL/);
 validatePreparedRows([{...row,validation_metadata:{...row.validation_metadata,approvalReference:approvedLivePolicy.approvalReference,validationSchedule:approvedSchedule}}],featureOrder);
 assert.throws(()=>validatePreparedRows([{...row,validation_metadata:{...row.validation_metadata,approvalReference:approvedLivePolicy.approvalReference,validationSchedule:approvedSchedule},source_provenance:{...row.source_provenance,quantityMeaning:'raw'}}],featureOrder),/UNVERIFIED/);
});

import {approvedLivePolicy,validateApprovedLiveMethodology} from './liveModelMethodology';
const approvedSchedule={calendarWeeks:98,folds:3,validationWeeksPerFold:8,holdoutFraction:0.2,holdoutWeeks:20,initialTrainingCalendarWeeks:54,holdoutUntouchedDuringSelection:true};
test('approved Live methodology preserves untouched holdout and rejects silent schedule changes',()=>{
 const metadata={approvalReference:approvedLivePolicy.approvalReference,validationSchedule:approvedSchedule};
 validateApprovedLiveMethodology(metadata);
 for(const change of [{folds:2},{holdoutWeeks:0},{holdoutUntouchedDuringSelection:false},{initialTrainingCalendarWeeks:30}])assert.throws(()=>validateApprovedLiveMethodology({...metadata,validationSchedule:{...approvedSchedule,...change}}),/METHODOLOGY/);
});

import {adaptApprovedLiveForecast,validateLiveModelEvidence,type ApprovedLiveModelEvidence} from './approvedLiveForecast';
import {localV4ModelVersion} from './localV4Inference';
const liveEvidence=():ApprovedLiveModelEvidence=>({featureSchema:'live_sales_calendar_13',featureOrder:approvedLivePolicy.featureOrder,artifactSha256:'b'.repeat(64),trainingThrough:'2026-11-22',targetTransform:'log1p',forecastMethod:'recursive',validationPassed:true,naiveBaselineComparisonPassed:true,frozenModelHoldoutEvaluationPassed:true,validationReference:'UNIT_TEST_ONLY',runtimeCompatibilityVerified:true});
test('Live output integration blocks unverified quantities before publishing any predictions',()=>{
 const row:PreparedWeeklyRow={owner_id:'owner',preparation_run_id:'run',sku_id:'SKU-A-01',week_start:'2026-11-16',cutoff:'2026-11-22',feature_schema:'live_sales_calendar_13',target_qty:2,features:['SKU-A-01',...Array(12).fill(null)],feature_order:approvedLivePolicy.featureOrder,pipeline_version:'test',source_provenance:{source:'authenticated_supabase',complete:true,quantityMeaning:'raw_recorded_not_verified_net'},validation_metadata:{trainingReady:false,featureParityVerified:true,approvalReference:approvedLivePolicy.approvalReference,validationSchedule:approvedSchedule},dataset_sha256:'a'.repeat(64)};
 const options={preparation:[row],verifiedOwnerId:'owner',model:liveEvidence(),csv:'week_start,menu_id,horizon_wk,forecast_qty\n2026-11-23,SKU-A-01,1,2.12345\n',metadata:{runId:'live-unit-test',modelVersion:'sha256:'+'b'.repeat(64),dataAsOfDate:'2026-11-22',lastObservedWeek:'2026-11-16',firstForecastWeek:'2026-11-23',forecastEndDate:'2026-11-29',skuCatalog:{'SKU-A-01':{unit:'units' as const}}}};
 assert.throws(()=>adaptApprovedLiveForecast(options),/UNVERIFIED_DATASET/);
 const verified={...row,source_provenance:{...row.source_provenance,quantityMeaning:'team-confirmed-net-nonnegative',rulesReference:'TEST_ONLY'},validation_metadata:{...row.validation_metadata,trainingReady:true}};
 const result=adaptApprovedLiveForecast({...options,preparation:[verified]});assert.equal(result.run.runId,'live-unit-test');assert.equal(result.run.sourceType,'model');assert.equal(result.forecasts[0].forecastQuantity,2.12345);
 assert.throws(()=>adaptApprovedLiveForecast({...options,preparation:[verified],verifiedOwnerId:'different'}),/OWNER/);
 assert.throws(()=>adaptApprovedLiveForecast({...options,preparation:[verified],metadata:{...options.metadata,dataAsOfDate:'2026-11-15'}}),/ASOF/);
});
test('Live model gate refuses Simulation, future cutoff, unvalidated metrics and altered features',()=>{
 for(const change of [{trainingThrough:'2027-05-23'},{validationPassed:false},{naiveBaselineComparisonPassed:false},{frozenModelHoldoutEvaluationPassed:false},{runtimeCompatibilityVerified:false},{featureOrder:[...approvedLivePolicy.featureOrder].reverse()}])assert.throws(()=>validateLiveModelEvidence({...liveEvidence(),...change},'2026-11-22','sha256:'+'b'.repeat(64)),/SEPARATE_LIVE_MODEL/);
 assert.throws(()=>validateLiveModelEvidence({...liveEvidence(),artifactSha256:localV4ModelVersion.slice(7)},'2026-11-22',localV4ModelVersion),/SEPARATE_LIVE_MODEL/);
});

import {connectApprovedLiveAdvice} from './approvedLiveForecast';
import {createSuggestAdviceFixture} from './suggestAdviceFixtures';
test('Live advice bridge shares one result and keeps Unknown PO and source guards',()=>{
 const input=createSuggestAdviceFixture();
 const forecast={...input.forecast,run:{...input.forecast.run,sourceType:'model' as const,status:'ready' as const,fixtureLabel:null}};
 const advice={...input,dataSource:'supabase' as const,inventory:{...input.inventory,sourceType:'model' as const}};
 const result=connectApprovedLiveAdvice({forecast,advice,locale:'th'});
 assert.equal(result.forecast,forecast);assert.equal(result.advice.forecastRunId,forecast.run.runId);
 assert.equal(result.liveEnabled,false);assert.ok(result.messenger.cards.length>0);
 assert.throws(()=>connectApprovedLiveAdvice({forecast,advice:{...advice,dataSource:'fixture'},locale:'th'}),/SOURCE/);
});

import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {prepareLocalLiveCandidate,type LocalLiveCandidate} from './liveCandidateIntegration';
const actualBundlePath=resolve(process.cwd(),'../tmp/live-ml/live13-owner-verified-20261126/candidate_bundle.json');
test('actual validated Supabase Live13 candidate shares Forecast/Advice/Messenger run and cannot activate', {skip:!existsSync(actualBundlePath)},()=>{
 const bundle=JSON.parse(readFileSync(actualBundlePath,'utf8')) as LocalLiveCandidate;
 validatePreparedRows(bundle.preparation,approvedLivePolicy.featureOrder);
 const result=prepareLocalLiveCandidate(bundle,'th','2026-11-26T12:00:00+07:00');
 assert.equal(result.forecast.forecasts.length,312);assert.equal(result.forecast.run.runId,bundle.metadata.runId);
 assert.equal(result.liveEnabled,false);assert.ok(result.activationBlockers.includes('ML_PERSISTENCE_NOT_VERIFIED'));
 assert.equal(result.status,'review_ready');assert.ok(result.advice);assert.ok(result.messenger);
 assert.equal(result.advice.forecastRunId,result.forecast.run.runId);
 assert.equal(result.advice.completeDemand,false);assert.ok(result.advice.ingredients.every(row=>row.reorder.quantityBase===null));
 assert.throws(()=>adaptApprovedLiveForecast({...bundle,confirmedMenuAvailability:undefined}),/SCOPE/);
});

import {prepareForecastPersistenceRows} from './mlForecastPersistence';
test('actual Live forecast persistence packet is local-only and links the same model/preparation run',{skip:!existsSync(actualBundlePath)},()=>{
 const bundle=JSON.parse(readFileSync(actualBundlePath,'utf8')) as LocalLiveCandidate;
 const forecast=adaptApprovedLiveForecast(bundle);
 const rows=prepareForecastPersistenceRows({verifiedOwnerId:bundle.verifiedOwnerId,forecast,preparation:bundle.preparation,
  featureOrder:approvedLivePolicy.featureOrder,mode:'live',modelTrainingThrough:bundle.model.trainingThrough,
  artifactReference:{sha256:bundle.model.artifactSha256},validationMetrics:{review:'actual validation report'},outputSha256:'c'.repeat(64),liveModelEvidence:bundle.model});
 assert.equal(rows.length,312);assert.ok(rows.every(row=>row.model_run_id===forecast.run.runId));
 assert.ok(rows.every(row=>row.preparation_run_id===bundle.preparation[0].preparation_run_id));
 assert.throws(()=>prepareForecastPersistenceRows({verifiedOwnerId:'wrong',forecast,preparation:bundle.preparation,
  featureOrder:approvedLivePolicy.featureOrder,mode:'live',modelTrainingThrough:bundle.model.trainingThrough,
  artifactReference:{sha256:bundle.model.artifactSha256},validationMetrics:{review:'test'},outputSha256:'c'.repeat(64),liveModelEvidence:bundle.model}),/PROVENANCE/);
});
