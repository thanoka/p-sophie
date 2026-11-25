import unittest
import numpy as np
import pandas as pd
from stocksophie_v4.real_preparation import sales_calendar_projection,validation_schedule,diagnostic_baselines,validate_quantity_confirmation,approved_live_schedule,LIVE_POLICY
class RealPreparationTests(unittest.TestCase):
 def history(self,n=98):
  return pd.DataFrame({'week_start':pd.date_range('2025-01-06',periods=n,freq='W-MON'),'sku_id':['SKU-A-01']*n,'target_qty':np.arange(n,dtype=float)+1})
 def test_missing_weeks_remain_unknown_not_zero(self):
  h=self.history(12).drop(index=5);f=sales_calendar_projection(h)
  after=f[f.week_start==pd.Timestamp('2025-02-17')].iloc[0]
  self.assertTrue(pd.isna(after.sales_lag_1w));self.assertFalse((f.target_qty==0).any());self.assertEqual(len(f),11)
 def test_current_and_future_target_changes_do_not_change_current_lags(self):
  h=self.history(15);a=sales_calendar_projection(h);changed=h.copy();changed.loc[changed.index>=10,'target_qty']=99999;b=sales_calendar_projection(changed)
  cols=[c for c in a if c not in ['target_qty']]
  pd.testing.assert_frame_equal(a.loc[a.index<=10,cols],b.loc[b.index<=10,cols])
 def test_schedule_preserves_original_refusal_and_proposes_without_approval(self):
  weeks=self.history().week_start;old=validation_schedule(weeks,4,12);new=validation_schedule(weeks,3,8)
  self.assertEqual(old['initialTrainingCalendarWeeks'],30);self.assertFalse(old['calendarEligible'])
  self.assertEqual(new['initialTrainingCalendarWeeks'],54);self.assertTrue(new['calendarEligible']);self.assertEqual(new['holdoutWeeks'],20);self.assertFalse(new['methodologyApproved']);self.assertFalse(new['trainingReady'])
 def test_baselines_do_not_score_or_use_untouched_holdout(self):
  h=self.history();schedule=validation_schedule(h.week_start,3,8);before=diagnostic_baselines(h,schedule);changed=h.copy();changed.loc[changed.week_start>=pd.Timestamp(schedule['holdoutStart']),'target_qty']=999999
  self.assertEqual(before,diagnostic_baselines(changed,schedule));self.assertTrue(all(not r['validationAccepted'] for r in before))
 def test_duplicate_history_and_noncontiguous_schedule_rejected(self):
  h=self.history(10)
  with self.assertRaises(ValueError):sales_calendar_projection(pd.concat([h,h.iloc[:1]]))
  with self.assertRaises(ValueError):validation_schedule(h.week_start.drop(index=4),3,8)
 def test_owner_net_evidence_is_run_scoped_and_does_not_approve_training(self):
  evidence={'sourceRunId':'run-1','authority':'project_owner_chat_confirmation','quantityMeaning':'completed_net_sales','formalRuleReference':None}
  self.assertIs(validate_quantity_confirmation(evidence,'run-1'),evidence)
  self.assertIsNone(evidence['formalRuleReference']);self.assertNotIn('trainingReady',evidence)
  self.assertIsNone(validate_quantity_confirmation(None,'run-1'))
  for changes in [{'sourceRunId':'other'},{'quantityMeaning':'gross_sales'},{'authority':'inferred_from_code'}]:
   with self.assertRaises(ValueError):validate_quantity_confirmation({**evidence,**changes},'run-1')
 def test_approved_method_preserves_holdout_and_unverified_training_gate(self):
  schedule=approved_live_schedule(self.history().week_start)
  self.assertTrue(schedule['methodologyApproved']);self.assertFalse(schedule['trainingReady'])
  self.assertEqual(schedule['folds'],3);self.assertEqual(schedule['validationWeeksPerFold'],8)
  self.assertEqual(schedule['holdoutWeeks'],20);self.assertTrue(schedule['holdoutUntouchedDuringSelection'])
  self.assertEqual(LIVE_POLICY['quantitySemantics'],'unverified')
 def test_superseded_net_claim_cannot_be_used_for_this_run(self):
  with self.assertRaisesRegex(ValueError,'SUPERSEDED'):
   validate_quantity_confirmation({'sourceRunId':LIVE_POLICY['sourceRunId'],'authority':'project_owner_chat_confirmation','quantityMeaning':'completed_net_sales'},LIVE_POLICY['sourceRunId'])
if __name__=='__main__':unittest.main()
