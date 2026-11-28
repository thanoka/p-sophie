"""Owner-approved Supabase Live13 preparation/training, separate from pinned V4.
No network/DDL. All artifacts are versioned; failed candidates never publish a model.
"""
import ast
from hashlib import sha256
import json
from pathlib import Path
import uuid
import numpy as np
import pandas as pd
from .artifacts import runtime_versions, checked_bytes
from .cleaning import parse_dates, safe_number
from .preparation_evidence import normalize_availability
from .real_preparation import SALES_FEATURES, approved_live_schedule, sales_calendar_projection
from .inference import inverse_target

OWNER_REFERENCE = 'owner-2026-11-26-final-legacy-rules'
NOTEBOOK_SHA = 'ff0a6e41d62f5ceecd00db4d71f536eb55bf4bdb34394fbec7720ec9f96a324a'


def write_json(path, value):
    Path(path).write_text(json.dumps(value,indent=2,allow_nan=False),encoding='utf-8')


def selling_grid(menu, weeks):
    rows=[]
    for week in pd.DatetimeIndex(weeks):
        for sku,row in menu.iterrows():
            if row.invalid_interval or pd.isna(row.from_date):raise ValueError('VERIFIED_AVAILABILITY_REQUIRED')
            if week>=row.from_date and (pd.isna(row.through_date) or week+pd.Timedelta(days=6)<=row.through_date):
                rows.append({'week_start':week,'sku_id':sku})
    return pd.DataFrame(rows,columns=['week_start','sku_id'])


def finalize_dataset(source, reviewed, rules_path, output):
    source,reviewed,rules_path,output=map(Path,[source,reviewed,rules_path,output])
    rules=json.loads(rules_path.read_text(encoding='utf-8'))
    for flag in ['quantityRepresentsCompletedEligibleSales','cancelledVoidedRefundedExcluded',
                 'legacySourceCertifiedEligibleByOwner','historicalCoverageComplete',
                 'missingWithinSellingPeriodMeansZero','originalAvailabilityDatesAreIntendedPeriods']:
        if rules.get(flag) is not True:raise ValueError('OWNER_DATA_RULE_REQUIRED:'+flag)
    if rules.get('authority')!='dataset_owner_user_message' or rules.get('reference')!=OWNER_REFERENCE or rules.get('cutoff')!='2026-11-22':raise ValueError('OWNER_EVIDENCE_SCOPE_MISMATCH')
    report=json.loads((reviewed/'preparation_report.json').read_text(encoding='utf-8'))
    manifest=json.loads((source/'manifest.json').read_text(encoding='utf-8'))
    if manifest['runId']!=rules['sourceRunId'] or report['sourceRunId']!=manifest['runId'] or manifest['source']!='authenticated_supabase':raise ValueError('SOURCE_MISMATCH')
    for name,digest in report['outputHashes'].items():
        if sha256((reviewed/name).read_bytes()).hexdigest()!=digest:raise ValueError('REVIEWED_CHECKSUM_MISMATCH')
    item=next(r for r in manifest['reports'] if r['table']=='POS')
    payload=(source/item['file']).read_bytes()
    if sha256(payload).hexdigest()!=item['sha256'] or not item['completePaginatedExtraction']:raise ValueError('INCOMPLETE_RAW_SOURCE')
    pos=pd.DataFrame(json.loads(payload));pos['source_row']=np.arange(1,len(pos)+1)
    if len(pos)!=item['rowsExtracted'] or pos.duplicated(item['uniqueKey']).any():raise ValueError('RAW_SOURCE_COUNT_OR_KEYS_INVALID')
    pos['sale_day']=parse_dates(pos.Order_DateTime).dt.normalize()
    pos['quantity']=pos.Quantity.map(safe_number)
    if pos.sale_day.isna().any() or pos.quantity.isna().any() or pos.quantity.le(0).any():raise ValueError('INVALID_ELIGIBLE_SALES')
    menu=normalize_availability(json.loads((reviewed/'q6_menu_source.json').read_text(encoding='utf-8')))
    if menu.invalid_interval.any() or menu.from_date.isna().any():raise ValueError('INVALID_AVAILABILITY')
    if not pos.Menu_SKU_ID.isin(menu.index).all():raise ValueError('UNMAPPED_POS_MENU')
    cutoff=pd.Timestamp(rules['cutoff']);first=pos.sale_day.min();first+=pd.Timedelta(days=(-first.dayofweek)%7)
    weeks=pd.date_range(first,cutoff-pd.Timedelta(days=6),freq='W-MON')
    if len(weeks)!=98:raise ValueError('APPROVED_98_WEEK_SCHEDULE_REQUIRES_REVIEW')
    pos['week_start']=pos.sale_day-pd.to_timedelta(pos.sale_day.dt.dayofweek,unit='D')
    exclusion=rules['excludedRecord'];target=pos.source_row.eq(exclusion['sourceRow'])
    if target.sum()!=1:raise ValueError('EXCLUDED_RECORD_IDENTITY_MISMATCH')
    row=pos.loc[target].iloc[0]
    if any(row[k]!=exclusion[k] for k in ['Menu_SKU_ID','Order_DateTime','Quantity']):raise ValueError('EXCLUDED_RECORD_IDENTITY_MISMATCH')
    lower=pos.Menu_SKU_ID.map(menu.from_date);upper=pos.Menu_SKU_ID.map(menu.through_date)
    reason=pd.Series('',index=pos.index)
    reason.loc[pos.sale_day.gt(cutoff)]='after_training_cutoff'
    reason.loc[reason.eq('') & target]='owner_confirmed_erroneous_ST011_record'
    reason.loc[reason.eq('') & pos.sale_day.lt(first)]='initial_incomplete_observation_week'
    outside=pos.sale_day.lt(lower) | (upper.notna() & pos.sale_day.gt(upper))
    reason.loc[reason.eq('') & outside]='outside_confirmed_selling_period'
    partial=pos.week_start.lt(lower) | (upper.notna() & (pos.week_start+pd.Timedelta(days=6)).gt(upper))
    reason.loc[reason.eq('') & partial]='partial_selling_week_excluded_no_proration'
    pos['exclusion_reason']=reason
    eligible=pos[reason.eq('')].copy()
    if (eligible.week_start+pd.Timedelta(days=6)>cutoff).any():raise ValueError('FUTURE_LEAKAGE')
    grid=selling_grid(menu,weeks)
    grouped=eligible.groupby(['week_start','Menu_SKU_ID'],as_index=False).agg(target_qty=('quantity','sum'),source_rows=('source_row','size')).rename(columns={'Menu_SKU_ID':'sku_id'})
    weekly=grid.merge(grouped,on=['week_start','sku_id'],how='left',validate='one_to_one')
    weekly['zero_filled']=weekly.target_qty.isna();weekly['target_qty']=weekly.target_qty.fillna(0.)
    weekly['source_rows']=weekly.source_rows.fillna(0).astype(int)
    weekly=weekly.sort_values(['week_start','sku_id']).reset_index(drop=True)
    features=sales_calendar_projection(weekly[['week_start','sku_id','target_qty']])
    if list(features.columns)!=['week_start','target_qty',*SALES_FEATURES] or len(features)!=len(grid):raise ValueError('LIVE13_FEATURE_SCHEMA_MISMATCH')
    if not report['projectionParity']['passed']:raise ValueError('PRIOR_FEATURE_DEFINITION_PARITY_REQUIRED')
    schedule=approved_live_schedule(weeks)
    if schedule['initialTrainingCalendarWeeks']!=54 or schedule['holdoutWeeks']!=20 or not schedule['calendarEligible']:raise ValueError('VALIDATION_SCHEDULE_CHANGED')
    schedule['trainingReady']=True
    output.mkdir(parents=True,exist_ok=False)
    eligible.to_csv(output/'cleaned_training_pos.csv',index=False)
    pos[reason.ne('')].to_csv(output/'excluded_pos_review.csv',index=False)
    weekly.to_csv(output/'weekly_targets.csv',index=False);features.to_csv(output/'features_13.csv',index=False)
    (output/'owner_rules.json').write_bytes(rules_path.read_bytes())
    lineage=eligible.groupby(['week_start','Menu_SKU_ID']).source_row.apply(list)
    with (output/'weekly_lineage.jsonl').open('w',encoding='utf-8') as target_file:
        for r in weekly.itertuples():target_file.write(json.dumps({'week_start':str(r.week_start.date()),'sku_id':r.sku_id,'source_rows':lineage.get((r.week_start,r.sku_id),[]),'zero_filled':bool(r.zero_filled),'rulesReference':OWNER_REFERENCE})+'\n')
    result={'preparationRunId':str(uuid.uuid4()),'sourceRunId':manifest['runId'],'source':'authenticated_supabase','rulesReference':OWNER_REFERENCE,
        'rulesAuthority':'dataset_owner_user_message_not_SQL_or_notebook_proof','weeklyThrough':rules['cutoff'],'timezone':'Asia/Bangkok',
        'rawPosRows':len(pos),'cutoffEligiblePosRowsAfterOwnerErrorExclusion':int(pos.sale_day.le(cutoff).sum())-1,
        'cleanedTrainingPosRows':len(eligible),'excludedRows':int(reason.ne('').sum()),'exclusionsByReason':reason[reason.ne('')].value_counts().to_dict(),
        'zeroFilledSkuWeeks':int(weekly.zero_filled.sum()),'weeklyTargetRows':len(weekly),'featureRows':len(features),'featureOrder':SALES_FEATURES,
        'menus':int(weekly.sku_id.nunique()),'calendarWeeks':len(weeks),'schedule':schedule,'trainingReady':True,'liveEnabled':False,
        'partialWeekPolicy':rules['partialWeekPolicy'],'sourcePosSha256':item['sha256'],'q6Sha256':sha256((reviewed/'q6_menu_source.json').read_bytes()).hexdigest(),
        'featureParityEvidence':report['projectionParity'],'sourceReviewReportSha256':sha256((reviewed/'preparation_report.json').read_bytes()).hexdigest(),
        'outputHashes':{p.name:sha256(p.read_bytes()).hexdigest() for p in output.iterdir() if p.is_file()}}
    write_json(output/'preparation_report.json',result)
    return weekly,features,menu,result


def notebook_model_factory(notebook):
    import lightgbm
    from sklearn.compose import ColumnTransformer
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder
    from sklearn.impute import SimpleImputer
    data=checked_bytes(Path(notebook),NOTEBOOK_SHA)
    cells=json.loads(data)['cells'];source=''.join(cells[15]['source'])
    tree=ast.parse(source);factory=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='create_model')
    namespace={'ColumnTransformer':ColumnTransformer,'Pipeline':Pipeline,'OneHotEncoder':OneHotEncoder,'SimpleImputer':SimpleImputer,
        'LGBMRegressor':lightgbm.LGBMRegressor,'NUMERIC':SALES_FEATURES[1:],'SEED':42}
    exec(compile(ast.Module(body=[factory],type_ignores=[]),str(notebook),'exec'),namespace)
    return namespace['create_model'],sha256(ast.dump(factory,include_attributes=False).encode()).hexdigest()


def recursive_predict(model,history,menu,weeks):
    """Never accept validation targets. Scaffolding target is unused by shifted features."""
    rows=history[['week_start','sku_id','target_qty']].copy();output=[]
    for week in pd.DatetimeIndex(weeks):
        if rows.week_start.max()>=week:raise ValueError('FUTURE_HISTORY_LEAKAGE')
        grid=selling_grid(menu,[week])
        if grid.empty:continue
        scaffold=grid.assign(target_qty=0.)
        frame=sales_calendar_projection(pd.concat([rows,scaffold],ignore_index=True))
        future=frame[frame.week_start.eq(week)].sort_values('sku_id').copy()
        if list(model.feature_names_in_)!=SALES_FEATURES:raise ValueError('MODEL_FEATURE_ORDER_MISMATCH')
        prediction=inverse_target(model.predict(future[SALES_FEATURES]),'log1p')
        future['target_qty']=prediction
        output.append(future[['week_start','sku_id','target_qty']])
        rows=pd.concat([rows,future[['week_start','sku_id','target_qty']]],ignore_index=True)
    return pd.concat(output,ignore_index=True)


def baseline_predict(history,grid,kind):
    train=history.sort_values('week_start')
    last=train.groupby('sku_id').target_qty.last();mean=train.groupby('sku_id').target_qty.agg(lambda v:v.tail(4).mean())
    seasonal=train.set_index(['week_start','sku_id']).target_qty
    cold=float(train.target_qty.median())
    values=[];fallback=0
    for row in grid.itertuples():
        value=last.get(row.sku_id,np.nan) if kind=='last_observed' else mean.get(row.sku_id,np.nan)
        if kind=='seasonal_52':value=seasonal.get((row.week_start-pd.Timedelta(weeks=52),row.sku_id),np.nan)
        if pd.isna(value):fallback+=1;value=last.get(row.sku_id,cold)
        values.append(float(value))
    result=grid.copy();result['prediction']=values
    return result,fallback


def score(actual,pred):
    actual=np.asarray(actual,float);pred=np.asarray(pred,float)
    if len(actual)==0 or actual.shape!=pred.shape or not np.isfinite(pred).all() or np.any(pred<0):raise ValueError('INVALID_VALIDATION_OUTPUT')
    error=actual-pred
    return {'rows':len(actual),'MAE':float(np.abs(error).mean()),'RMSE':float(np.sqrt(np.mean(error**2))),
        'WAPE_pct':float(100*np.abs(error).sum()/np.abs(actual).sum()) if np.abs(actual).sum()>0 else None}


def evaluate_block(model,history,menu,weeks,actual,scope):
    predicted=recursive_predict(model,history,menu,weeks).rename(columns={'target_qty':'prediction'})
    truth=actual[actual.week_start.isin(weeks)][['week_start','sku_id','target_qty']]
    joined=truth.merge(predicted,on=['week_start','sku_id'],how='outer',validate='one_to_one',indicator=True)
    if not joined._merge.eq('both').all():raise ValueError('VALIDATION_TARGET_SCOPE_MISMATCH')
    outputs={'model':joined.drop(columns='_merge')};fallbacks={}
    for kind in ['last_observed','last4_observed_mean','seasonal_52']:
        base,fallback=baseline_predict(history,truth[['week_start','sku_id']],kind)
        base=truth.merge(base,on=['week_start','sku_id'],validate='one_to_one')
        outputs[kind]=base;fallbacks[kind]=fallback
    metrics={name:score(frame.target_qty,frame.prediction) for name,frame in outputs.items()}
    return outputs,{'scope':scope,'metrics':metrics,'baselineFallbackRows':fallbacks,
        'unseenSkus':sorted(set(truth.sku_id)-set(history.sku_id))}


def train_validate(weekly,features,menu,prep,output,notebook):
    import joblib
    versions=runtime_versions();factory,factory_sha=notebook_model_factory(notebook)
    output=Path(output);schedule=prep['schedule'];folds=[];pooled={k:[] for k in ['model','last_observed','last4_observed_mean','seasonal_52']}
    # Fixed V4 Log_L2 architecture; no search/tuning and no selection on holdout.
    for split in schedule['splits']:
        start=pd.Timestamp(split['validationFrom']);end=pd.Timestamp(split['validationThrough'])
        history=weekly[weekly.week_start<start][['week_start','sku_id','target_qty']]
        fit=features[features.week_start<start]
        model=factory('regression');model.fit(fit[SALES_FEATURES],np.log1p(fit.target_qty))
        predictions,result=evaluate_block(model,history,menu,pd.date_range(start,end,freq='W-MON'),weekly,'fold_'+str(split['fold']))
        result.update(trainRows=len(fit),trainingThrough=str((history.week_start.max()+pd.Timedelta(days=6)).date()))
        folds.append(result)
        for name,frame in predictions.items():pooled[name].append(frame)
    combined={name:pd.concat(frames,ignore_index=True) for name,frames in pooled.items()}
    cv={name:score(frame.target_qty,frame.prediction) for name,frame in combined.items()}
    best=min([k for k in cv if k!='model'],key=lambda k:cv[k]['WAPE_pct'])
    frozen={'variant':'Log_L2','objective':'regression','targetTransform':'log1p','featureOrder':SALES_FEATURES,
        'bestCvBaseline':best,'factoryAstSha256':factory_sha,'noHyperparameterSearch':True,
        'gate':'Model pooled CV WAPE and frozen holdout WAPE must not exceed the CV-selected baseline; all scope/finite checks must pass.',
        'holdoutEvaluation':'Frozen pre-holdout model, sequential 8/8/4-week recursive blocks; observations revealed only between blocks, no refit.'}
    write_json(output/'frozen_selection_before_holdout.json',frozen)
    holdout_start=pd.Timestamp(schedule['holdoutStart']);pre=features[features.week_start<holdout_start]
    frozen_model=factory('regression');frozen_model.fit(pre[SALES_FEATURES],np.log1p(pre.target_qty))
    held_weeks=pd.date_range(holdout_start,pd.Timestamp(prep['weeklyThrough'])-pd.Timedelta(days=6),freq='W-MON')
    held={name:[] for name in pooled};blocks=[]
    for index in range(0,len(held_weeks),8):
        block=held_weeks[index:index+8];history=weekly[weekly.week_start<block[0]][['week_start','sku_id','target_qty']]
        predictions,result=evaluate_block(frozen_model,history,menu,block,weekly,'holdout_block_'+str(index//8+1));blocks.append(result)
        for name,frame in predictions.items():held[name].append(frame)
    holdout_frames={name:pd.concat(frames,ignore_index=True) for name,frames in held.items()}
    holdout={name:score(frame.target_qty,frame.prediction) for name,frame in holdout_frames.items()}
    cv_pass=cv['model']['WAPE_pct']<=cv[best]['WAPE_pct']
    holdout_pass=holdout['model']['WAPE_pct']<=holdout[best]['WAPE_pct']
    result={'validationPassed':bool(cv_pass and holdout_pass),'cvPassed':bool(cv_pass),'holdoutPassed':bool(holdout_pass),
        'folds':folds,'pooledCv':cv,'bestCvBaseline':best,'holdout':holdout,'holdoutBlocks':blocks,
        'modelSelectionFrozenBeforeHoldout':True,'holdoutRefitPerformed':False,'modelArtifactCreated':False,
        'trainingThrough':prep['weeklyThrough'],'validationModelTrainingThrough':str((pre.week_start.max()+pd.Timedelta(days=6)).date()),
        'versions':versions,'factoryAstSha256':factory_sha,'notebookSha256':NOTEBOOK_SHA,'liveEnabled':False}
    for name,frame in combined.items():frame.to_csv(output/('cv_predictions_'+name+'.csv'),index=False)
    for name,frame in holdout_frames.items():frame.to_csv(output/('holdout_predictions_'+name+'.csv'),index=False)
    write_json(output/'validation_report.json',result)
    if not result['validationPassed']:return None,result
    model=factory('regression');model.fit(features[SALES_FEATURES],np.log1p(features.target_qty))
    artifact=output/'live_sales_calendar_13.joblib';joblib.dump(model,artifact)
    result.update(modelArtifactCreated=True,artifactSha256=sha256(artifact.read_bytes()).hexdigest(),
        artifactPath=str(artifact.resolve()),finalRefitAfterHoldout=True)
    metadata={'modelVersion':'sha256:'+result['artifactSha256'],'algorithm':'LightGBM LGBMRegressor',
        'variant':'Log_L2','objective':'regression','target_transform':'log1p','forecast_method':'recursive',
        'feature_schema':'live_sales_calendar_13','feature_columns':SALES_FEATURES,'training_through':prep['weeklyThrough'],
        'training_start':'2025-01-06','sourceRunId':prep['sourceRunId'],'preparationRunId':prep['preparationRunId'],
        'rulesReference':OWNER_REFERENCE,'versions':versions,'validation':result,'releaseApproved':False}
    write_json(output/'model_info.json',metadata);write_json(output/'validation_report.json',result)
    return model,result


def load_live_model(directory, expected_sha256):
    """Load only the locally approved hash after validation/version checks."""
    import joblib
    from sklearn.pipeline import Pipeline
    directory=Path(directory)
    info=json.loads((directory/'model_info.json').read_text(encoding='utf-8'))
    validation=json.loads((directory/'validation_report.json').read_text(encoding='utf-8'))
    artifact=directory/'live_sales_calendar_13.joblib'
    if len(expected_sha256)!=64 or sha256(artifact.read_bytes()).hexdigest()!=expected_sha256 or validation.get('artifactSha256')!=expected_sha256 or not validation.get('validationPassed'):
        raise ValueError('UNVERIFIED_LIVE_ARTIFACT')
    if info['feature_columns']!=SALES_FEATURES or info['modelVersion']!='sha256:'+expected_sha256 or info['target_transform']!='log1p' or info['versions']!=runtime_versions():
        raise ValueError('LIVE_ARTIFACT_SCHEMA_OR_RUNTIME_MISMATCH')
    model=joblib.load(artifact)
    if not isinstance(model,Pipeline) or list(model.feature_names_in_)!=SALES_FEATURES or model.n_features_in_!=13 or model.steps[-1][1].__class__.__name__!='LGBMRegressor':
        raise ValueError('LIVE_PIPELINE_MISMATCH')
    return model,info
