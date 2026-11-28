"""Evidence-preserving weekly raw-observation and gap review. Never emits net targets."""
from pathlib import Path
from hashlib import sha256
import json
import pandas as pd
from .cleaning import parse_dates, safe_number

def audit_weekly(source, cutoff):
    source=Path(source)
    manifest=json.loads((source/"manifest.json").read_text())
    def read(table):
        report=next(r for r in manifest["reports"] if r["table"]==table)
        payload=(source/report["file"]).read_bytes()
        if sha256(payload).hexdigest()!=report["sha256"] or not report.get("completePaginatedExtraction"):
            raise ValueError("Complete checksum-verified extraction required")
        rows=pd.DataFrame(json.loads(payload))
        if len(rows)!=report["visibleCount"] or rows.duplicated(report["uniqueKey"]).any():
            raise ValueError("Count/key mismatch")
        return rows
    pos,menu,bom,stock=map(read,["POS","Menu","BOM","SKU"])
    dates=parse_dates(pos.Order_DateTime)
    quantity=pos.Quantity.map(safe_number)
    days=dates.dt.normalize()
    end=pd.Timestamp(cutoff)
    if end.dayofweek!=6: raise ValueError("Sunday cutoff required")
    start=days.min()
    first=start+pd.Timedelta(days=(-start.dayofweek)%7)
    weeks=pd.date_range(first,end-pd.Timedelta(days=6),freq="W-MON")
    skus=sorted(pos.Menu_SKU_ID.dropna().unique())
    frame=pd.DataFrame({"week_start":days-pd.to_timedelta(days.dt.dayofweek,unit="D"),
        "sku_id":pos.Menu_SKU_ID,"raw_quantity":quantity,"day":days})
    valid=dates.notna() & quantity.notna() & quantity.ge(0) & days.le(end) & frame.week_start.isin(weeks)
    observed=frame[valid].groupby(["week_start","sku_id"],as_index=False).agg(
        recorded_rows=("raw_quantity","size"),raw_quantity_sum=("raw_quantity","sum"),observed_days=("day","nunique"))
    observed["quantity_meaning"]="raw_recorded_not_verified_net"
    observed["training_ready"]=False
    keys=set(zip(observed.week_start,observed.sku_id))
    spans=frame[dates.notna() & days.le(end)].groupby("sku_id").week_start.agg(["min","max"])
    lifecycle=set(["Available_From","Available_Through"]).issubset(menu.columns)
    gaps=[]
    stock_days=parse_dates(stock.Date)
    stock=stock.assign(parsed_date=stock_days)
    for week in weeks:
        for sku in skus:
            if (week,sku) in keys: continue
            span=spans.loc[sku] if sku in spans.index else None
            cls="within_observed_span_unknown" if span is not None and span["min"]<=week<=span["max"] else "outside_observed_span_unverified"
            recipe=bom[bom.Menu_SKU_ID==sku]
            ingredients=set(recipe.Ingredient_SKU_ID)
            snapshots=stock[(stock.parsed_date>=week)&(stock.parsed_date<=week+pd.Timedelta(days=6))&stock.SKU_ID.isin(ingredients)]
            zero=(pd.to_numeric(snapshots.Closing_Stock,errors="coerce")<=0).sum()
            gaps.append({"week_start":week,"sku_id":sku,"classification":cls,
                "lifecycle_columns_available":lifecycle,"bom_lines":len(recipe),
                "inventory_rows_observed":len(snapshots),"nonpositive_closing_stock_observations":int(zero),
                "stockout_cause_verified":False,"zero_sales_verified":False,"imputation_performed":False})
    gaps=pd.DataFrame(gaps)
    summary={"sourceRunId":manifest["runId"],"cutoff":cutoff,"posRows":len(pos),
        "rowsAfterCutoff":int((days>end).sum()),"negativeQuantities":int(quantity.lt(0).sum()),
        "zeroQuantityRows":int(quantity.eq(0).sum()),"observedWeeklyRows":len(observed),
        "calendarCompleteWeeks":len(weeks),"observedSkuUniverse":len(skus),"gapRows":len(gaps),
        "gapClassifications":gaps.classification.value_counts().to_dict(),
        "verifiedZeroGaps":0,"verifiedStockoutGaps":0,"menuLifecycleAvailable":lifecycle,
        "netTargetsProduced":False,"modelFeaturesProduced":False,"trainingReady":False,
        "blockers":["POS_NET_CANCEL_REFUND_SEMANTICS_UNCONFIRMED","MENU_LIFECYCLE_NOT_EXTRACTED",
          "POS_SOURCE_SYNC_RELATIONSHIP_UNCONFIRMED","CONTEXT_KNOWN_ON_UNCONFIRMED",
          "PROMOTION_ITEM_AND_ARCHIVE_CONTEXT_NOT_EXTRACTED","CROSS_TABLE_REVISION_UNVERIFIED"]}
    return observed,gaps,summary
