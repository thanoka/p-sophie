import json
from pathlib import Path
import unittest
import numpy as np
import pandas as pd
from stocksophie_v4.live_training import selling_grid,recursive_predict,baseline_predict,notebook_model_factory,score
from stocksophie_v4.preparation_evidence import normalize_availability
from stocksophie_v4.real_preparation import SALES_FEATURES,sales_calendar_projection

class CaptureModel:
    feature_names_in_=SALES_FEATURES
    def __init__(self):self.calls=[]
    def predict(self,frame):
        self.calls.append(frame.copy())
        return np.log1p(np.full(len(frame),7.123456789))

class LiveTrainingTests(unittest.TestCase):
    def menu(self):
        return normalize_availability([{'SKU_ID':'SKU-A-01','Status':'Discontinued','Available_From':'2025-01-01','Available_Through':None},
            {'SKU_ID':'SKU-A-02','Status':'New','Available_From':'2025-03-05','Available_Through':'2025-03-19'}])
    def history(self):
        return pd.DataFrame({'week_start':pd.date_range('2025-01-06',periods=8,freq='W-MON'),'sku_id':['SKU-A-01']*8,'target_qty':np.arange(8,dtype=float)+1})
    def test_selling_grid_omits_partial_boundary_weeks(self):
        grid=selling_grid(self.menu(),pd.date_range('2025-03-03',periods=4,freq='W-MON'))
        self.assertEqual(grid[grid.sku_id.eq('SKU-A-02')].week_start.tolist(),[pd.Timestamp('2025-03-10')])
    def test_recursive_lags_use_prediction_not_future_truth(self):
        model=CaptureModel();history=self.history();out=recursive_predict(model,history,self.menu().loc[['SKU-A-01']],pd.date_range('2025-03-03',periods=2,freq='W-MON'))
        self.assertAlmostEqual(model.calls[1].sales_lag_1w.iloc[0],7.123456789)
        self.assertAlmostEqual(out.target_qty.iloc[0],7.123456789)
        self.assertEqual(model.calls[0].sales_lag_1w.iloc[0],8.)
    def test_future_history_cannot_enter_recursive_forecast(self):
        with self.assertRaisesRegex(ValueError,'FUTURE'):
            recursive_predict(CaptureModel(),self.history(),self.menu(),[pd.Timestamp('2025-02-24')])
    def test_zero_target_changes_lags_but_not_preceding_features(self):
        history=self.history();first=sales_calendar_projection(history)
        history.loc[history.index==6,'target_qty']=0;changed=sales_calendar_projection(history)
        self.assertEqual(changed.sales_lag_1w.iloc[7],0)
        pd.testing.assert_frame_equal(first.iloc[:7].drop(columns='target_qty'),changed.iloc[:7].drop(columns='target_qty'))
    def test_baselines_cover_unseen_sku_with_training_only_median(self):
        grid=pd.DataFrame({'week_start':[pd.Timestamp('2025-03-03')],'sku_id':['SKU-A-02']})
        for name in ['last_observed','last4_observed_mean','seasonal_52']:
            pred,fallback=baseline_predict(self.history(),grid,name)
            self.assertEqual(pred.prediction.iloc[0],4.5);self.assertEqual(fallback,1)
    def test_notebook_factory_preserves_architecture_and_unknown_sku_behavior(self):
        factory,_=notebook_model_factory(Path.home()/'Downloads/StockSophie_Data_Prep_V4_Loss_Tuning_WalkForward (1).ipynb')
        model=factory('regression');reg=model.named_steps['regressor']
        self.assertEqual(reg.n_estimators,300);self.assertEqual(reg.num_leaves,15);self.assertEqual(reg.objective,'regression')
        prep=model.named_steps['preprocessor'];encoder=prep.transformers[1][1]
        self.assertEqual(encoder.handle_unknown,'ignore')
    def test_metrics_and_invalid_outputs(self):
        m=score([1,3],[2,2]);self.assertEqual(m['MAE'],1);self.assertEqual(m['RMSE'],1);self.assertEqual(m['WAPE_pct'],50)
        with self.assertRaises(ValueError):score([1],[float('nan')])

if __name__=='__main__':unittest.main()
