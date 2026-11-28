"""Real Supabase evidence preparation. Unknown target semantics never become training approval."""
from hashlib import sha256
from pathlib import Path
import json
from io import BytesIO
from .artifacts import checked_bytes,MODEL_ZIP_SHA256,NOTEBOOK_SHA256
from .cleaning_audit import PREP_NOTEBOOK_SHA
import numpy as np
import pandas as pd
from .weekly_semantics import audit_weekly
from .cleaning import parse_dates, safe_number
from .features import validate_history, load_reference_data, feature_builder
from .preparation import compare_columns

LIVE_POLICY = json.loads((Path(__file__).resolve().parents[3] / 'frontend/src/features/sophie-ai-experiment/liveModelPolicy.json').read_text(encoding='utf-8'))
SALES_FEATURES = LIVE_POLICY['featureOrder']


def approved_live_schedule(weeks):
    policy = LIVE_POLICY['validation']
    schedule = validation_schedule(weeks, policy['folds'], policy['validationWeeksPerFold'])
    schedule.update(methodologyApproved=True, approvalReference=LIVE_POLICY['approvalReference'],
                    holdoutUntouchedDuringSelection=True, holdoutFraction=policy['holdoutFraction'])
    # Approval of a method never establishes data validity or permits fitting.
    schedule['trainingReady'] = False
    return schedule


def sales_calendar_projection(history):
    """The context-independent V4 definitions, value-checked against the original builder.
    Missing SKU-weeks remain NaN, with the exact Colab min_periods and ddof defaults.
    This approved separate Live subset never substitutes for the pinned 50-column model.
    """
    frame=validate_history(history)
    weeks=pd.date_range(frame.week_start.min(),frame.week_start.max(),freq='W-MON')
    matrix=frame.pivot(index='week_start',columns='sku_id',values='target_qty').reindex(weeks)
    index=pd.MultiIndex.from_frame(frame[['week_start','sku_id']])
    values={f'sales_lag_{lag}w':matrix.shift(lag) for lag in (1,2,3,4,8)}
    for window in (2,4,8):values[f'sales_mean_prev_{window}w']=matrix.shift(1).rolling(window,min_periods=window).mean()
    values['sales_std_prev_4w']=matrix.shift(1).rolling(4,min_periods=4).std()
    values['sales_trend_vs_4w']=matrix.shift(1)-matrix.shift(1).rolling(4,min_periods=4).mean()
    for name,value in values.items():frame[name]=value.stack(future_stack=True).reindex(index).to_numpy()
    week=frame.week_start.dt.isocalendar().week.astype(int)
    frame['week_sin']=np.sin(2*np.pi*week/52.1775);frame['week_cos']=np.cos(2*np.pi*week/52.1775)
    return frame[['week_start','target_qty',*SALES_FEATURES]]

def validation_schedule(weeks, folds, window):
    weeks=pd.DatetimeIndex(sorted(pd.to_datetime(weeks).unique()))
    if not len(weeks) or not weeks.equals(pd.date_range(weeks[0],weeks[-1],freq='W-MON')):raise ValueError('Contiguous calendar weeks required')
    holdout=int(len(weeks)*.8);first=holdout-folds*window
    split=[]
    if first>0:
        for fold in range(folds):
            start=first+fold*window
            split.append({'fold':fold+1,'trainThrough':str(weeks[start-1].date()),'validationFrom':str(weeks[start].date()),'validationThrough':str((weeks[start+window-1]+pd.Timedelta(days=6)).date()),'trainingCalendarWeeks':start})
    return {'calendarWeeks':len(weeks),'folds':folds,'validationWeeksPerFold':window,'initialTrainingCalendarWeeks':first,'minimumInitialCalendarWeeks':52,'calendarEligible':first>=52,'holdoutWeeks':len(weeks)-holdout,'holdoutStart':str(weeks[holdout].date()),'splits':split,'methodologyApproved':False,'trainingReady':False}

def diagnostic_baselines(weekly, schedule):
    """Recursive-horizon baselines on RAW candidates only; untouched holdout is never scored."""
    results=[]
    for split in schedule['splits']:
        start=pd.Timestamp(split['validationFrom']);end=pd.Timestamp(split['validationThrough'])
        train=weekly[weekly.week_start<start];valid=weekly[weekly.week_start.between(start,end)].copy()
        last=train.sort_values('week_start').groupby('sku_id').target_qty.last()
        seasonal=train.set_index(['week_start','sku_id']).target_qty
        for name in ['last_observed','seasonal_52w']:
            predicted=valid.sku_id.map(last) if name=='last_observed' else pd.Series([seasonal.get((w-pd.Timedelta(weeks=52),sku),np.nan) for w,sku in zip(valid.week_start,valid.sku_id)],index=valid.index)
            ok=predicted.notna();actual=valid.loc[ok,'target_qty'];error=predicted[ok]-actual
            results.append({'fold':split['fold'],'baseline':name,'observedRowsScored':int(ok.sum()),'rowsUnscorable':int((~ok).sum()),'mae':float(error.abs().mean()) if ok.any() else None,'rmse':float(np.sqrt((error**2).mean())) if ok.any() else None,'wape':float(error.abs().sum()/actual.sum()) if actual.sum()>0 else None,'quantityMeaning':'raw_unverified_net','validationAccepted':False})
    return results

def reference_projection_parity(assets, feature_order):
    history,contexts=load_reference_data(Path(assets))
    expected=feature_builder(history,contexts,feature_order)(history)
    actual=sales_calendar_projection(history)
    return compare_columns(actual,expected,SALES_FEATURES,tolerance=1e-9)

def validate_quantity_confirmation(confirmation, run_id):
    """Owner evidence establishes net meaning, never methodology or training approval."""
    if confirmation is not None and run_id == LIVE_POLICY['sourceRunId']:
        raise ValueError('QUANTITY_CONFIRMATION_SUPERSEDED_OWNER_RULE_REFERENCE_REQUIRED')
    if confirmation is not None and (
        confirmation.get('sourceRunId') != run_id
        or confirmation.get('authority') != 'project_owner_chat_confirmation'
        or confirmation.get('quantityMeaning') != 'completed_net_sales'
    ):
        raise ValueError('Invalid owner quantity evidence')
    return confirmation


def prepare_real(source, prepared, output, assets, cutoff='2026-11-22', supplement=None, quantity_confirmation=None):
    source,prepared,output=map(Path,[source,prepared,output])
    manifest=json.loads((source/'manifest.json').read_text(encoding='utf-8'))
    if manifest.get('source')!='authenticated_supabase' or manifest.get('project')!='hgzmglxmismrwvolvrpk':raise ValueError('Authenticated Supabase provenance required')
    tables={};hashes={}
    for report in manifest['reports']:
        table=report['table'];payload=(source/report['file']).read_bytes()
        if sha256(payload).hexdigest()!=report['sha256'] or not report.get('completePaginatedExtraction'):raise ValueError('Incomplete/checksum-invalid source:'+table)
        frame=pd.DataFrame(json.loads(payload))
        if len(frame)!=report['rowsExtracted'] or frame.duplicated(report['uniqueKey']).any():raise ValueError('Invalid source count/key:'+table)
        tables[table]=frame;hashes[table]=report['sha256']
    prepared_pos=pd.read_csv(prepared/'cleaned_pos_raw_quantities.csv')
    if len(prepared_pos)!=len(tables['POS']):raise ValueError('Prepared/raw count differs')
    observed,gaps,review=audit_weekly(source,cutoff)
    confirmation=json.loads(Path(quantity_confirmation).read_text(encoding='utf-8')) if quantity_confirmation else None
    validate_quantity_confirmation(confirmation, manifest['runId'])
    meaning='owner_confirmed_completed_net_sales' if confirmation else 'raw_recorded_not_verified_net'
    observed['quantity_meaning']=meaning
    # Net semantics may be attested explicitly; no synthetic paid status or refund subtraction.

    weekly=observed[['week_start','sku_id','raw_quantity_sum']].rename(columns={'raw_quantity_sum':'target_qty'})
    projected=sales_calendar_projection(weekly)
    dates=parse_dates(tables['POS'].Order_DateTime).dt.normalize()
    first=weekly.week_start.min();last=pd.Timestamp(cutoff)
    eligible=dates.between(first,last)
    quantity=tables['POS'].Quantity.map(safe_number)
    quality=[]
    for position,row in tables['POS'].iterrows():
        flags=[('owner_confirmed_net_formal_reference_pending' if confirmation else 'legacy_net_quantity_unverified'),'historical_availability_unverified']
        if pd.isna(dates.iloc[position]):flags.append('invalid_date')
        elif dates.iloc[position]>last:flags.append('after_training_cutoff')
        elif dates.iloc[position]<first:flags.append('initial_partial_week')
        if pd.isna(quantity.iloc[position]) or quantity.iloc[position]<0:flags.append('invalid_quantity')
        quality.append({'source_row':position+1,'invoice_key':row.Invoice_Key,'sku_id':row.Menu_SKU_ID,'quality_flags':'|'.join(flags),'training_ready':False})
    import zipfile
    checked_bytes(Path(assets)/'StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb',NOTEBOOK_SHA256)
    checked_bytes(Path(assets)/'StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward.ipynb',PREP_NOTEBOOK_SHA)
    with zipfile.ZipFile(BytesIO(checked_bytes(Path(assets)/'stocksophie_v4_loss_tuning.zip',MODEL_ZIP_SHA256))) as archive:info=json.loads(archive.read('model_info.json'))
    order=info['feature_columns']
    if len(order)!=50 or order[:13]!=SALES_FEATURES:raise ValueError('Pinned V4 feature schema changed')
    parity=reference_projection_parity(assets,order)
    v4=projected.copy()
    for name in order:
        if name not in v4:v4[name]=np.nan
    v4=v4[['week_start','target_qty',*order]]
    v4['quantity_meaning']=meaning;v4['training_ready']=False
    projected['quantity_meaning']=meaning
    projected['training_ready']=False;projected['feature_schema']='live_sales_calendar_13';projected['methodology_approval_reference']=LIVE_POLICY['approvalReference']
    for name in ['menu_availability_history_unverified','point_in_time_context_unverified']:gaps[name]=True
    gaps['net_quantity_unverified']=not bool(confirmation)
    gaps['zero_filled']=False
    supplemental={'available':False,'invoiceSyncVerified':False,'legacyQuantitySemanticsVerified':False}
    if supplement:
        directory=Path(supplement);evidence=json.loads((directory/'manifest.json').read_text(encoding='utf-8'))
        if evidence.get('parentRunId')!=manifest['runId'] or evidence.get('source')!='authenticated_supabase' or evidence.get('project')!=manifest['project']:raise ValueError('Supplement provenance mismatch')
        for table,digest in evidence.get('hashes',{}).items():
            if sha256((directory/(table+'.raw.json')).read_bytes()).hexdigest()!=digest:raise ValueError('Supplement checksum mismatch')
        supplemental={'available':True,'runId':evidence['runId'],'invoiceSyncVerified':bool(evidence.get('invoiceSynchronization',{}).get('verified')),'legacyQuantitySemanticsVerified':False,'hashes':evidence.get('hashes',{})}
        menu_report=next((r for r in evidence['reports'] if r['table']=='Menu' and r.get('complete')),None)
        if menu_report:
            lifecycle=pd.DataFrame(json.loads((directory/'Menu.raw.json').read_text(encoding='utf-8')))
            if {'SKU_ID','Available_From','Available_Through'}.issubset(lifecycle):
                if lifecycle.SKU_ID.duplicated().any():raise ValueError('Duplicate supplemental menu key')
                from .preparation_evidence import normalize_availability, apply_menu_availability
                gaps=apply_menu_availability(gaps, normalize_availability(lifecycle))


    weeks=pd.date_range(first,last-pd.Timedelta(days=6),freq='W-MON')
    original=validation_schedule(weeks,4,12);proposal=approved_live_schedule(weeks)
    for split in proposal['splits']:
        train=projected[projected.week_start<=pd.Timestamp(split['trainThrough'])]
        split['rawTrainingRows']=len(train);split['rowsWithAllSalesLags']=int(train[SALES_FEATURES[1:]].notna().all(axis=1).sum())
    counts=weekly.groupby('sku_id').week_start.nunique()
    dense_skus=counts[counts==len(weeks)].index
    dense=projected[projected.sku_id.isin(dense_skus)].copy()
    output.mkdir(parents=True,exist_ok=False)
    dense.to_csv(output/'dense_observed_menu_feature_candidate.csv',index=False)
    weekly.assign(quantity_meaning=meaning,training_ready=False,feature_schema='live_sales_calendar_13').to_csv(output/'weekly_targets_provisional.csv',index=False)
    (output/'methodology_and_quantity_decision.json').write_text(json.dumps(LIVE_POLICY,indent=2),encoding='utf-8')
    if confirmation:
        weekly.assign(quantity_meaning=meaning,training_ready=False).to_csv(output/'weekly_net_targets_owner_confirmed.csv',index=False)
        (output/'quantity_semantics_evidence.json').write_text(json.dumps(confirmation,indent=2),encoding='utf-8')

    missing_menus=tables['Menu'][~tables['Menu'].SKU_ID.isin(set(weekly.sku_id))].copy()
    missing_menus['classification']='no_observations_availability_unknown'
    missing_menus.to_csv(output/'menus_without_weekly_observations.csv',index=False)
    observed.to_csv(output/'weekly_observed_candidates.csv',index=False)
    projected.to_csv(output/'sales_calendar_features_13_review.csv',index=False)
    v4.to_csv(output/'v4_feature_matrix_50_review.csv',index=False)
    gaps.to_csv(output/'sku_week_gap_review.csv',index=False)
    pd.DataFrame(quality).to_csv(output/'pos_quality_flags.csv',index=False)
    lineage=pd.DataFrame({'source_row':np.arange(1,len(dates)+1),'sku_id':tables['POS'].Menu_SKU_ID,'week_start':dates-pd.to_timedelta(dates.dt.dayofweek,unit='D')})
    with (output/'weekly_lineage.jsonl').open('w',encoding='utf-8') as target:
        for (week,sku),group in lineage[eligible].groupby(['week_start','sku_id']):target.write(json.dumps({'week_start':str(week.date()),'sku_id':sku,'source_rows':group.source_row.tolist(),'raw_pos_sha256':hashes['POS']})+'\n')
    outputs={p.name:sha256(p.read_bytes()).hexdigest() for p in output.iterdir() if p.is_file()}
    result={'schemaVersion':1,'sourceRunId':manifest['runId'],'source':'authenticated_supabase','sourceCutoff':'2026-11-23','weeklyThrough':cutoff,'timezone':'Asia/Bangkok','posRows':len(tables['POS']),'skuRows':len(tables['SKU']),'cleanedPosRows':len(prepared_pos),'rawRowsInCompleteCalendarWeeks':int(eligible.sum()),'postCutoffRows':int((dates>last).sum()),'initialPartialWeekRows':int((dates<first).sum()),'invalidDateRows':int(dates.isna().sum()),'invalidQuantityRows':int((quantity.isna()|quantity.lt(0)).sum()),'weeklyCandidateRows':len(weekly),'verifiedNetTargetRows':len(weekly) if confirmation else 0,'quantitySemanticsEvidence':confirmation,'pipelineVersion':'supabase-real-provisional-v2','methodologyApproval':LIVE_POLICY['approvalReference'],'productionTrainingPermitted':False,'quantitySemantics':'unverified','supersedesOwnerNetTargetsFrom':'2026-11-25','pipelineCodeSha256':sha256(Path(__file__).read_bytes()).hexdigest(),'posDateCoverage':{'from':str(dates.min().date()),'through':str(dates.max().date())},'skuDateCoverage':{'from':str(parse_dates(tables['SKU'].Date).min().date()),'through':str(parse_dates(tables['SKU'].Date).max().date())},'observedWeeklyMenus':int(weekly.sku_id.nunique()),'denseObservedMenus':len(dense_skus),'denseFeatureRows':len(dense),'featureRows':len(projected),'v4FeaturesComputed':len(SALES_FEATURES),'v4FeaturesUnknown':50-len(SALES_FEATURES),'completeCalendarWeeks':len(weeks),'verifiedTrainingReadyWeeks':0,'gapRows':len(gaps),'menusWithoutWeeklyObservations':len(missing_menus),'catalogSkuWeekGapsIncludingUnobservedMenus':len(tables['Menu'])*len(weeks)-len(weekly),'gapClassifications':review['gapClassifications'],'zeroFilledGaps':0,'projectionParity':parity,'originalValidation':original,'proposedValidation':proposal,'quantityBaselineDiagnostics':diagnostic_baselines(weekly,proposal),'denseMenuBaselineDiagnostics':diagnostic_baselines(weekly[weekly.sku_id.isin(dense_skus)],proposal),'sourceHashes':hashes,'supplementalEvidence':supplemental,'outputHashes':outputs,'trainingReady':False,'trainingExecuted':False,'liveEnabled':False,'full50FeatureParityVerified':False,'blockers':[b for b in review['blockers'] if not(confirmation and b=='POS_NET_CANCEL_REFUND_SEMANTICS_UNCONFIRMED')]+(['FORMAL_LEGACY_NET_QUANTITY_RULE_REFERENCE_PENDING'] if confirmation else ['LEGACY_NET_QUANTITY_RULE_REFERENCE_REQUIRED']),'preparedInputUsed':str(prepared.resolve()),'preparedInputSha256':sha256((prepared/'cleaned_pos_raw_quantities.csv').read_bytes()).hexdigest(),'referenceArtifactZipSha256':MODEL_ZIP_SHA256}
    result['live13TrainingBlockers']=[b for b in result['blockers'] if b not in ['CONTEXT_KNOWN_ON_UNCONFIRMED','PROMOTION_ITEM_AND_ARCHIVE_CONTEXT_NOT_EXTRACTED']]
    result['contextFeatureLimitations']={'usedByLive13':False,'unsupportedColumns':37,'requiredForOriginal50FeatureLive':True}
    result['denseCandidateScopeApprovedForTraining']=False
    for group in ['quantityBaselineDiagnostics','denseMenuBaselineDiagnostics']:
        for row in result[group]:row['quantityMeaning']=meaning
    (output/'preparation_report.json').write_text(json.dumps(result,indent=2,allow_nan=False),encoding='utf-8')
    return result
