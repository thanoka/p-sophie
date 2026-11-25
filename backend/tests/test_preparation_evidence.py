import unittest
import pandas as pd
from stocksophie_v4.preparation_evidence import normalize_availability, apply_menu_availability, check_pos_availability

class PreparationEvidenceTests(unittest.TestCase):
    def menu(self, start='2026-02-04', end='2026-02-18', status='New'):
        return normalize_availability([{'SKU_ID':'A','Status':status,'Available_From':start,'Available_Through':end}])

    def weeks(self):
        return pd.DataFrame({'sku_id':['A']*5,'week_start':['2026-01-26','2026-02-02','2026-02-09','2026-02-16','2026-02-23'], 'target_qty':['1.23456789']*5})

    def test_full_weeks_and_partial_boundary_weeks(self):
        result=apply_menu_availability(self.weeks(),self.menu())
        self.assertEqual(result.classification.tolist(),['before_opening','unresolved','within_availability','unresolved','after_discontinuation'])
        self.assertFalse(result.zero_filled.any());self.assertFalse(result.historical_classification_verified.any())
        self.assertEqual(result.target_qty.tolist(),self.weeks().target_qty.tolist())

    def test_null_end_is_no_declared_end_but_not_verified_history(self):
        result=apply_menu_availability(self.weeks(),self.menu(end=None))
        self.assertEqual(result.classification.iloc[-1],'within_availability')
        self.assertFalse(result.zero_sales_verified.any());self.assertFalse(result.training_ready.any())

    def test_current_status_never_changes_historical_classification(self):
        a=apply_menu_availability(self.weeks(),self.menu(status='New'))
        b=apply_menu_availability(self.weeks(),self.menu(status='Discontinued'))
        pd.testing.assert_frame_equal(a,b)

    def test_invalid_missing_and_reversed_dates_are_not_assumed(self):
        for start,end in [('2026-02-30',None),('2026-04-01','2026-02-01'),(None,None)]:
            result=apply_menu_availability(self.weeks(),self.menu(start,end))
            self.assertTrue(result.classification.eq('unresolved').all())
        missing=self.weeks().assign(sku_id='missing')
        self.assertTrue(apply_menu_availability(missing,self.menu()).classification.eq('unresolved').all())
        with self.assertRaises(ValueError):normalize_availability([{'SKU_ID':'A'}])
        duplicate=pd.DataFrame([{'SKU_ID':'A','Status':'New','Available_From':None,'Available_Through':None}]*2)
        with self.assertRaises(ValueError):normalize_availability(duplicate)

    def test_sales_contradictions_use_bangkok_day_and_preserve_rows(self):
        pos=pd.DataFrame({'Menu_SKU_ID':['A']*4,'Order_DateTime':['2026-02-03T16:59:00Z','2026-02-03T17:00:00Z','2026-02-18T16:59:00Z','2026-02-18T17:00:00Z']})
        result=check_pos_availability(pos,self.menu(),'2026-02-15')
        self.assertEqual(result.contradiction.tolist(),[True,False,False,True])
        self.assertEqual(result.scope.tolist(),['through_training_cutoff']*2+['after_training_cutoff_evidence_only']*2)
        self.assertFalse(result.excluded_from_provisional_targets.any());self.assertEqual(len(result),4)

    def test_exact_open_and_close_dates_are_inclusive(self):
        pos=pd.DataFrame({'Menu_SKU_ID':['A','A'],'Order_DateTime':['2026-02-04','2026-02-18']})
        self.assertFalse(check_pos_availability(pos,self.menu(),'2026-02-22').contradiction.any())

if __name__=='__main__':unittest.main()
