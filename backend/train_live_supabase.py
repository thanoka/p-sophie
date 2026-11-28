"""Explicit local preparation/training command. No Supabase connection or writes."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent/'src'))
from stocksophie_v4.live_training import finalize_dataset,train_validate,write_json,recursive_predict,selling_grid,OWNER_REFERENCE
from stocksophie_v4.real_preparation import SALES_FEATURES,LIVE_POLICY
import pandas as pd

def persistence_rows(features,prep,owner,output):
    digest=sha256((output/'features_13.csv').read_bytes()).hexdigest()
    provenance={'source':'authenticated_supabase','complete':True,'quantityMeaning':'team-confirmed-net-nonnegative',
        'rulesReference':OWNER_REFERENCE,'rulesAuthority':'dataset_owner_user_message','sourceRunId':prep['sourceRunId'],
        'rawPosSha256':prep['sourcePosSha256'],'partialWeekPolicy':prep['partialWeekPolicy']}
    validation={'trainingReady':True,'featureParityVerified':True,'approvalReference':LIVE_POLICY['approvalReference'],
        'validationSchedule':prep['schedule']}
    rows=[]
    for _,row in features.iterrows():
        values=[str(row.sku_id) if name=='sku_id' else None if pd.isna(row[name]) else float(row[name]) for name in SALES_FEATURES]
        rows.append({'owner_id':owner,'preparation_run_id':prep['preparationRunId'],'sku_id':row.sku_id,
            'week_start':str(row.week_start.date()),'cutoff':prep['weeklyThrough'],'target_qty':float(row.target_qty),
            'feature_schema':'live_sales_calendar_13','features':values,'feature_order':SALES_FEATURES,
            'pipeline_version':'owner-verified-live13-v1','source_provenance':provenance,'validation_metadata':validation,'dataset_sha256':digest})
    write_json(output/'prepared_data.rows.json',rows)
    return rows

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    for name in ['source-dir','reviewed-dir','rules','output-dir','owner-id']:parser.add_argument('--'+name,required=True)
    parser.add_argument('--notebook',default=str(Path.home()/'Downloads/StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward (1).ipynb'))
    parser.add_argument('--train',action='store_true');args=parser.parse_args()
    output=Path(args.output_dir)
    weekly,features,menu,prep=finalize_dataset(args.source_dir,args.reviewed_dir,args.rules,output)
    persistence_rows(features,prep,args.owner_id,output)
    print(json.dumps({k:prep[k] for k in ['cleanedTrainingPosRows','exclusionsByReason','zeroFilledSkuWeeks','weeklyTargetRows','featureRows','trainingReady']}),flush=True)
    if args.train:
        model,validation=train_validate(weekly,features,menu,prep,output,args.notebook)
        if model is not None:
            future_weeks=pd.date_range(pd.Timestamp(prep['weeklyThrough'])+pd.Timedelta(days=1),periods=8,freq='W-MON')
            grid=selling_grid(menu,future_weeks);counts=grid.groupby('sku_id').size()
            complete_skus=counts[counts.eq(8)].index
            scope=menu.loc[complete_skus]
            predicted=recursive_predict(model,weekly,scope,future_weeks).rename(columns={'sku_id':'menu_id','target_qty':'forecast_qty'})
            predicted['horizon_wk']=((predicted.week_start-future_weeks[0]).dt.days//7+1).astype(int)
            predicted[['week_start','menu_id','horizon_wk','forecast_qty']].to_csv(output/'forecast_future_weekly.csv',index=False)
            excluded=[]
            for sku,row in menu.iterrows():
                if sku not in complete_skus:excluded.append({'sku_id':sku,'availableFrom':str(row.from_date.date()),
                    'availableThrough':None if pd.isna(row.through_date) else str(row.through_date.date()),
                    'fullSellingWeeksInHorizon':int(counts.get(sku,0)),'reason':'not_available_for_all_8_complete_forecast_weeks'})
            write_json(output/'forecast_scope.json',{'forecastMenus':list(complete_skus),'forecastRows':len(predicted),
                'intendedMenusWithAnyCompleteSellingWeek':len(counts),'excludedMenus':excluded,
                'partialFutureAvailabilityMustRemainAdviceUnknown':True,'liveEnabled':False})
        print(json.dumps({'validationPassed':validation['validationPassed'],'cv':validation['pooledCv'],
            'holdout':validation['holdout'],'modelArtifactCreated':validation['modelArtifactCreated']}),flush=True)
