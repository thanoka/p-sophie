"""Prepare the existing extraction locally. No database client, fitting or artifact writes."""
import argparse,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent/'src'))
from stocksophie_v4.real_preparation import prepare_real
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--source-dir',required=True);p.add_argument('--prepared-dir',required=True);p.add_argument('--output-dir',required=True);p.add_argument('--assets-dir',default=str(Path.home()/'Downloads'));p.add_argument('--cutoff',default='2026-11-22');p.add_argument('--supplement-dir');p.add_argument('--quantity-confirmation');a=p.parse_args()
 report=prepare_real(a.source_dir,a.prepared_dir,a.output_dir,a.assets_dir,a.cutoff,a.supplement_dir,a.quantity_confirmation)
 print(json.dumps({k:report[k] for k in ['posRows','skuRows','cleanedPosRows','rawRowsInCompleteCalendarWeeks','postCutoffRows','initialPartialWeekRows','weeklyCandidateRows','verifiedNetTargetRows','featureRows','v4FeaturesComputed','v4FeaturesUnknown','completeCalendarWeeks','gapRows','projectionParity','trainingReady']},allow_nan=False))
