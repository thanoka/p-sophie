"""Apply Q6 and reported SQL evidence to an existing provisional run; no remote access."""
import argparse
import json
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent/'src'))
from stocksophie_v4.preparation_evidence import update_preparation_evidence
if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    for name in ['prepared-dir','source-dir','output-dir','q6','evidence']:
        parser.add_argument('--'+name,required=True)
    args=parser.parse_args()
    result=update_preparation_evidence(args.prepared_dir,args.source_dir,args.output_dir,args.q6,args.evidence)
    print(json.dumps({k:result[k] for k in ['q6Menus','gapRows','gapClassifications','availabilityContradictionRows','trainingPeriodAvailabilityContradictionRows','weeklyCandidateRows','featureRows','completeCalendarWeeks','q5RowCountMatchesExistingExtraction','trainingReady']},allow_nan=False))
