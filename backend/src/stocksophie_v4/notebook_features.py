"""Feature builder copied verbatim from the approved V4 Notebook.
No Colab/setup/training/purchasing cells are included.
Notebook SHA256: 42e72f355cd2ff9537a32c9c1f0fada8e0271f247d122f6c86e283ac1dbae5ea
Function source SHA256: 8ea8d9384973dcaa7aa1b886b10df63d2d79636d35db935027bcce5d6dbe868a
Globals are bound per request by features.py; no shared session state.
"""

def build_weekly_features(base_rows):
    import numpy as np
    weekly_dataset=base_rows[['week_start','sku_id','target_qty']].copy().sort_values(['week_start','sku_id']).reset_index(drop=True)
    full_weeks = pd.date_range(weekly_history.week_start.min(),weekly_dataset.week_start.max(),freq='W-MON')
    all_weeks = pd.DatetimeIndex(full_weeks)
    # ฟีเจอร์เบื้องต้น: ค่า lag ทั้งหมดใช้ shift(1+) เท่านั้น
    matrix=weekly_dataset.pivot(index='week_start',columns='sku_id',values='target_qty').reindex(all_weeks)
    lookup=pd.MultiIndex.from_frame(weekly_dataset[['week_start','sku_id']])
    for lag in (1,2,4):
        weekly_dataset[f'sales_lag_{lag}w']=matrix.shift(lag).stack(future_stack=True).reindex(lookup).to_numpy()
    weekly_dataset['sales_mean_prev_4w']=matrix.shift(1).rolling(4,min_periods=4).mean().stack(future_stack=True).reindex(lookup).to_numpy()
    tables={name:load_sheet(name) for name in sheet_names}
    def clean_header(value):return str(value).strip().lower()
    # =======================================================
    # Feature Engineering V2: Past sales + Promotion + Festival
    # ใช้สำหรับ rolling 1-week-ahead evaluation เท่านั้น
    # =======================================================

    # คืนตารางจากชีต โดยค้นหาชื่อแบบไม่สนตัวพิมพ์ใหญ่/เล็ก
    sheet_lookup = {clean_header(name): data for name, data in tables.items()}
    def get_sheet(sheet_name):
        if sheet_name not in sheet_lookup:
            raise ValueError(f"ไม่พบชีต {sheet_name}; มีชีต {list(sheet_lookup)}")
        return sheet_lookup[sheet_name].copy()

    # ยอดขายในสัปดาห์ปัจจุบันไม่มีส่วนในการสร้าง lag/rolling ของสัปดาห์เดียวกัน
    all_weeks = pd.DatetimeIndex(full_weeks)
    sales_matrix = (weekly_dataset.pivot(index="week_start", columns="sku_id", values="target_qty")
                    .reindex(all_weeks))
    extra_lags = {}
    for lag in [3, 8]:
        extra_lags[f"sales_lag_{lag}w"] = sales_matrix.shift(lag)
    extra_lags["sales_mean_prev_2w"] = sales_matrix.shift(1).rolling(2, min_periods=2).mean()
    extra_lags["sales_mean_prev_8w"] = sales_matrix.shift(1).rolling(8, min_periods=8).mean()
    extra_lags["sales_std_prev_4w"] = sales_matrix.shift(1).rolling(4, min_periods=4).std()
    extra_lags["sales_trend_vs_4w"] = sales_matrix.shift(1) - sales_matrix.shift(1).rolling(4, min_periods=4).mean()

    for feature_name, matrix in extra_lags.items():
        feature_values = matrix.stack(future_stack=True).rename(feature_name)
        key_index = pd.MultiIndex.from_frame(weekly_dataset[["week_start", "sku_id"]])
        weekly_dataset[feature_name] = feature_values.reindex(key_index).to_numpy()

    # โปรโมชั่น: ใช้ช่วงที่ตั้งไว้ และรายการเมนูที่เข้าร่วมเท่านั้น
    # หลีกเลี่ยง redeemed_orders, revenue, discount_usd, usage_count เพราะทราบหลังขายจริง
    promo_sources = [
        ("promotion", "promotion_items", "start_date", "end_date"),
        ("promotion_archive", "promo_archive_items", "start_date", "expired_date"),
    ]
    promo_definitions = []
    promo_mappings = []
    for source, item_source, start_col, end_col in promo_sources:
        defs = get_sheet(source)
        items = get_sheet(item_source)
        required_def = {"promotion_id", start_col, end_col}
        required_items = {"promotion_id", "menu_sku_id"}
        if not required_def.issubset(defs.columns) or not required_items.issubset(items.columns):
            raise ValueError(f"คอลัมน์ Promotion ไม่ครบ: {source} / {item_source}")
        defs = defs[["promotion_id", start_col, end_col]].copy()
        defs.columns = ["promotion_id", "start", "end"]
        defs["start"] = pd.to_datetime(defs["start"], errors="coerce").dt.normalize()
        defs["end"] = pd.to_datetime(defs["end"], errors="coerce").dt.normalize()
        defs["promotion_key"] = source + "::" + defs["promotion_id"].astype(str)
        defs = defs.dropna(subset=["start", "end"])
        defs = defs.loc[defs["end"].ge(defs["start"])]
        promo_definitions.append(defs[["promotion_key", "start", "end"]].drop_duplicates("promotion_key"))
        items = items[["promotion_id", "menu_sku_id"]].dropna().copy()
        items["promotion_key"] = source + "::" + items["promotion_id"].astype(str)
        items["sku_id"] = items["menu_sku_id"].astype(str).str.strip()
        promo_mappings.append(items[["promotion_key", "sku_id"]].drop_duplicates())

    promo_dates = pd.concat(promo_definitions, ignore_index=True)
    promo_items = pd.concat(promo_mappings, ignore_index=True)
    promo_items = promo_items.merge(promo_dates, on="promotion_key", how="inner")
    festival = get_sheet("festival_calendar")
    if not {"start", "end"}.issubset(festival.columns):
        raise ValueError("Festival_Calendar ต้องมีคอลัมน์ start และ end")
    festival["start"] = pd.to_datetime(festival["start"], errors="coerce").dt.normalize()
    festival["end"] = pd.to_datetime(festival["end"], errors="coerce").dt.normalize()
    festival = festival.dropna(subset=["start", "end"])
    festival = festival.loc[festival["end"].ge(festival["start"])]

    # นับจำนวนวันที่ช่วงโปรโมชั่น/เทศกาลทับกับสัปดาห์เป้าหมาย
    # โปรโมชั่นต่อ SKU นับเฉพาะรายการที่เชื่อมผ่านชีตรายการเมนู
    rows = []
    for week in all_weeks:
        week_end = week + pd.Timedelta(days=6)
        active_promo = promo_dates.loc[
            promo_dates["start"].le(week_end) & promo_dates["end"].ge(week)
        ]
        active_festival = festival.loc[
            festival["start"].le(week_end) & festival["end"].ge(week)
        ]
        festival_days = set()
        for start_date, end_date in zip(active_festival["start"], active_festival["end"]):
            left, right = max(start_date, week), min(end_date, week_end)
            festival_days.update(pd.date_range(left, right, freq="D"))
        rows.append({
            "week_start": week,
            "promo_global_active_count": active_promo["promotion_key"].nunique(),
            "festival_active_count": len(active_festival),
            "festival_days_in_week": len(festival_days),
        })
    calendar_features = pd.DataFrame(rows)
    weekly_dataset = weekly_dataset.merge(calendar_features, on="week_start", how="left", validate="many_to_one")

    # SKU-specific promotion active counts และวันโปรโมชั่นต่อ SKU
    promo_by_week_sku = []
    for week in all_weeks:
        week_end = week + pd.Timedelta(days=6)
        active = promo_items.loc[
            promo_items["start"].le(week_end) & promo_items["end"].ge(week)
        ].copy()
        if active.empty:
            continue
        active["overlap_days"] = (
            active["end"].clip(upper=week_end) - active["start"].clip(lower=week)
        ).dt.days + 1
        summary = active.groupby("sku_id", as_index=False).agg(
            promo_sku_active_count=("promotion_key", "nunique"),
            promo_sku_active_days_sum=("overlap_days", "sum"),
        )
        summary["week_start"] = week
        promo_by_week_sku.append(summary)

    if promo_by_week_sku:
        weekly_dataset = weekly_dataset.merge(
            pd.concat(promo_by_week_sku, ignore_index=True),
            on=["week_start", "sku_id"], how="left", validate="one_to_one"
        )
    else:
        weekly_dataset["promo_sku_active_count"] = 0
        weekly_dataset["promo_sku_active_days_sum"] = 0

    promo_calendar_features = [
        "promo_global_active_count", "promo_sku_active_count",
        "promo_sku_active_days_sum", "festival_active_count", "festival_days_in_week"
    ]
    weekly_dataset[promo_calendar_features] = weekly_dataset[promo_calendar_features].fillna(0).astype(float)


    # เตรียมชื่อและ DataFrame จากชีตที่ Clean แล้ว
    festival_calendar = get_sheet('festival_calendar')
    promotion_schedule = get_sheet('promotion')
    promotion_items = get_sheet('promotion_items')
    promotion_archive = get_sheet('promotion_archive')
    promo_archive_items = get_sheet('promo_archive_items')

    weekly_dataset = weekly_dataset.sort_values(['week_start','sku_id']).reset_index(drop=True)
    weekly_dataset['week_start'] = pd.to_datetime(weekly_dataset['week_start'])
    weekly_dataset['sku_id'] = weekly_dataset['sku_id'].astype(str)
    weekly_dataset['target_qty'] = pd.to_numeric(weekly_dataset['target_qty'], errors='raise')
    if (weekly_dataset['target_qty'] < 0).any():
        raise ValueError('พบยอดขายติดลบ ตรวจข้อมูลและการคืนสินค้าก่อนเทรน')
    if weekly_dataset.duplicated(['week_start','sku_id']).any():
        raise ValueError('มี SKU ซ้ำในสัปดาห์เดียวกัน')

    week_number = weekly_dataset['week_start'].dt.isocalendar().week.astype(int)
    weekly_dataset['week_sin'] = np.sin(2*np.pi*week_number/52.1775)
    weekly_dataset['week_cos'] = np.cos(2*np.pi*week_number/52.1775)

    ORIGINAL = ['sku_id','sales_lag_1w','sales_lag_2w','sales_lag_4w','sales_mean_prev_4w','week_sin','week_cos']
    v2_sales = ['sales_lag_3w','sales_lag_8w','sales_mean_prev_2w','sales_mean_prev_8w','sales_std_prev_4w','sales_trend_vs_4w']
    v2_events = ['promo_global_active_count','promo_sku_active_count','promo_sku_active_days_sum','festival_active_count','festival_days_in_week']
    FEATURE_SETS = {'Festival_V3': [], 'Promotion_V4': []}
    V2 = ORIGINAL + v2_sales + v2_events
    weeks = sorted(pd.to_datetime(weekly_dataset['week_start'].unique()))
    print('จำนวนสัปดาห์:',len(weeks),'| จำนวนแถว:',len(weekly_dataset))

    # Cell 3B — Festival/Promotion V3 (ใช้เฉพาะข้อมูลปฏิทินและแผนโปรโมชั่น)
    import numpy as np

    festival_calendar = festival_calendar.copy()
    for col in ['start','end']:
        festival_calendar[col] = pd.to_datetime(festival_calendar[col], errors='coerce').dt.normalize()
    festival_calendar = festival_calendar.dropna(subset=['start','end'])
    festival_calendar = festival_calendar[festival_calendar['end'] >= festival_calendar['start']].copy()

    promotion_schedule = promotion_schedule.copy()
    for col in ['start_date','end_date']:
        promotion_schedule[col] = pd.to_datetime(promotion_schedule[col], errors='coerce').dt.normalize()
    promotion_schedule = promotion_schedule.dropna(subset=['promotion_id','start_date','end_date'])
    promotion_schedule = promotion_schedule[promotion_schedule['end_date'] >= promotion_schedule['start_date']].copy()
    promotion_schedule['discount_rate'] = pd.to_numeric(promotion_schedule['discount_rate'], errors='coerce').fillna(0).clip(lower=0)
    promotion_schedule['fixed_discount_usd'] = pd.to_numeric(promotion_schedule['fixed_discount_usd'], errors='coerce').fillna(0).clip(lower=0)

    promotion_items = promotion_items.dropna(subset=['promotion_id','menu_sku_id'])[['promotion_id','menu_sku_id']].drop_duplicates()
    promo_with_items = promotion_schedule.merge(promotion_items, on='promotion_id', how='inner')

    # Festival type: สร้างชื่อคอลัมน์ที่คงที่ตามตารางต้นทาง ไม่อ้างอิงยอดขาย Test
    festival_types = sorted(festival_calendar['type'].fillna('Unknown').astype(str).unique())
    type_flags = {t: 'festival_type_' + ''.join(ch if ch.isalnum() else '_' for ch in t.lower()).strip('_') for t in festival_types}
    if len(set(type_flags.values())) != len(type_flags):
        raise ValueError('ชื่อประเภทเทศกาลชนกันหลัง normalize กรุณาตรวจสอบ type')

    week_rows = []
    for wk in sorted(weekly_dataset['week_start'].unique()):
        week_start = pd.Timestamp(wk).normalize()
        week_end = week_start + pd.Timedelta(days=6)
        active = festival_calendar[(festival_calendar['start'] <= week_end) & (festival_calendar['end'] >= week_start)]
        # ระยะห่างของเทศกาล ก่อน/หลัง ใช้เฉพาะ Event Calendar ที่ทราบล่วงหน้า
        future = festival_calendar[festival_calendar['start'] > week_end]
        past = festival_calendar[festival_calendar['end'] < week_start]
        nearest_before = int((future['start'].min() - week_end).days) if len(future) else np.nan
        nearest_after = int((week_start - past['end'].max()).days) if len(past) else np.nan
        days_union = set()
        for _, event in active.iterrows():
            lo,hi = max(week_start,event['start']), min(week_end,event['end'])
            days_union.update(pd.date_range(lo,hi, freq='D').date)
        record = {'week_start':week_start,
                  'festival_v3_flag':int(len(active)>0),
                  'festival_v3_days':len(days_union),
                  'days_until_festival':nearest_before,
                  'days_after_festival':nearest_after,
                  'festival_v3_events':len(active)}
        for typ,col in type_flags.items():
            record[col] = int((active['type'].fillna('Unknown').astype(str)==typ).any())
        week_rows.append(record)

    calendar_features = pd.DataFrame(week_rows)
    weekly_dataset = weekly_dataset.merge(calendar_features, on='week_start', how='left', validate='many_to_one')

    # โปรโมชันรายเมนู: เฉพาะโปรโมชั่นที่มี sku ผูกอยู่จริงใน Promotion_Items
    # ถ้าข้อเสนอเป็นระดับตะกร้าโดยไม่ระบุ SKU จะไม่นับว่าใช้ได้กับทุกเมนู
    promo_records = []
    for wk, sku in weekly_dataset[['week_start','sku_id']].itertuples(index=False,name=None):
        start = pd.Timestamp(wk).normalize()
        end = start + pd.Timedelta(days=6)
        active = promo_with_items[
            (promo_with_items['menu_sku_id']==sku) &
            (promo_with_items['start_date']<=end) &
            (promo_with_items['end_date']>=start)
        ]
        covered = set()
        for _, p in active.iterrows():
            covered.update(pd.date_range(max(start,p['start_date']),min(end,p['end_date']),freq='D').date)
        promo_records.append((len(active), len(covered),
                              float(active['discount_rate'].max()) if len(active) else 0.0,
                              float(active['fixed_discount_usd'].max()) if len(active) else 0.0))

    cols=['promo_v3_count','promo_v3_days','promo_v3_max_discount_rate','promo_v3_max_fixed_discount_usd']
    weekly_dataset[cols] = pd.DataFrame(promo_records, index=weekly_dataset.index, columns=cols)
    weekly_dataset['festival_promo_flag'] = ((weekly_dataset['festival_v3_flag']>0) & (weekly_dataset['promo_v3_count']>0)).astype(int)

    V3_NEW = (['festival_v3_flag','festival_v3_days','festival_v3_events',
               'days_until_festival','days_after_festival'] + list(type_flags.values()) +
              cols + ['festival_promo_flag'])
    FEATURE_SETS['Festival_V3'] = list(dict.fromkeys(V2 + V3_NEW))

    # Cell 3C — Promotion Analysis V4: รวมโปรหลัก + Archive และ Feature ยอดขายก่อนโปร
    import bisect
    from collections import defaultdict

    # ห้ามนำฟิลด์ผลจริงหลังโปรมาเป็น Feature
    main = promotion_schedule[['promotion_id','start_date','end_date','type','discount_rate','fixed_discount_usd']].copy()
    main['source'] = 'main'
    main['promotion_type_v4'] = main['type'].fillna('Unknown').astype(str)
    main = main.drop(columns='type')

    arc = promotion_archive[['promotion_id','start_date','expired_date','promotion_type','discount_value']].copy()
    arc = arc.rename(columns={'expired_date':'end_date','discount_value':'discount_rate',
                              'promotion_type':'promotion_type_v4'})
    arc['fixed_discount_usd'] = 0.0  # ไม่มี field fixed-off ที่ยืนยันหน่วยเงินได้ใน Archive
    arc['source'] = 'archive'
    for df in [main,arc]:
        for date_col in ['start_date','end_date']:
            df[date_col] = pd.to_datetime(df[date_col],errors='coerce').dt.normalize()
        for c in ['discount_rate','fixed_discount_usd']:
            df[c] = pd.to_numeric(df[c],errors='coerce').fillna(0).clip(lower=0)
        df['promotion_id'] = df['promotion_id'].astype(str).str.strip()
    main = main.dropna(subset=['start_date','end_date'])
    arc = arc.dropna(subset=['start_date','end_date'])
    all_plans = pd.concat([main,arc],ignore_index=True)
    all_plans = all_plans[all_plans.end_date>=all_plans.start_date].copy()
    # ถ้า ID ซ้ำข้ามตาราง การเลือกอัตโนมัติไม่ปลอดภัย
    if all_plans.promotion_id.duplicated().any():
        collision=all_plans.loc[all_plans.promotion_id.duplicated(False),'promotion_id'].unique().tolist()
        raise ValueError(f'รหัสโปรโมชั่นซ้ำระหว่างตาราง: {collision[:10]}')

    main_items = promotion_items[['promotion_id','menu_sku_id']].copy()
    arc_items = promo_archive_items[['promotion_id','menu_sku_id']].copy()
    for t in [main_items,arc_items]:
        t['promotion_id']=t['promotion_id'].astype(str).str.strip()
        t['menu_sku_id']=t['menu_sku_id'].astype(str).str.strip()
    all_items=pd.concat([main_items,arc_items],ignore_index=True).dropna().drop_duplicates()
    all_items=all_items[(all_items.promotion_id!='') & (all_items.menu_sku_id!='')]
    all_promo_sku=all_plans.merge(all_items,on='promotion_id',how='inner',validate='one_to_many')
    all_promo_sku=all_promo_sku.drop_duplicates(['promotion_id','menu_sku_id'])
    if all_promo_sku.empty:
        raise ValueError('ไม่มีโปรโมชั่นที่เชื่อมกับเมนูได้ กรุณาตรวจ promotion_id / menu_sku_id')

    # ข้อมูล pre-promo: ใช้ยอดขายจากสัปดาห์ที่จบก่อน start_date เท่านั้น
    history = {}
    for sku, part in weekly_dataset.groupby('sku_id'):
        part=part.sort_values('week_start')
        history[sku]=(list(pd.to_datetime(part['week_start'])), list(pd.to_numeric(part['target_qty'])))

    promo_by_sku=defaultdict(list)
    promo_audit=[]
    for rec in all_promo_sku.itertuples(index=False):
        d=rec._asdict(); sku=d['menu_sku_id']; start=d['start_date']; end=d['end_date']
        weeks,qty=history.get(sku,([],[]))
        # สัปดาห์ข้อมูลเป็นจันทร์-อาทิตย์; วันอาทิตย์ต้องก่อนวันโปรเริ่ม
        cutoff=bisect.bisect_left(weeks,start-pd.Timedelta(days=6))
        prev=np.asarray(qty[max(0,cutoff-4):cutoff],dtype=float)
        pre_avg=float(np.mean(prev)) if len(prev)==4 and np.isfinite(prev).all() else np.nan
        d['prepromo_avg_4w']=pre_avg
        promo_by_sku[sku].append(d)
        promo_audit.append({'promotion_id':d['promotion_id'],'source':d['source'],
             'menu_id':sku,'start_date':start,'end_date':end,
             'prepromo_4w_avg':pre_avg,'prepromo_weeks_available':min(cutoff,4)})
    promo_audit=pd.DataFrame(promo_audit)

    # โปรเภท: Flag ที่ชื่อแน่นอน ไม่สร้างจาก Target ใน Test
    V4_FLAGS=['promo_v4_type_bundle','promo_v4_type_discount','promo_v4_type_other']
    records=[]
    for wk,sku in weekly_dataset[['week_start','sku_id']].itertuples(index=False,name=None):
        ws=pd.Timestamp(wk).normalize(); we=ws+pd.Timedelta(days=6)
        promos=promo_by_sku.get(sku,[])
        active=[p for p in promos if p['start_date']<=we and p['end_date']>=ws]
        upcoming=[p for p in promos if p['start_date']>we]
        ended=[p for p in promos if p['end_date']<ws]
        nearest_start=min((p['start_date']-we).days for p in upcoming) if upcoming else np.nan
        nearest_end=min((ws-p['end_date']).days for p in ended) if ended else np.nan
        dates=set()
        for p in active:
            dates.update(pd.date_range(max(ws,p['start_date']),min(we,p['end_date']),freq='D').date)
        typical=np.nanmean([p['prepromo_avg_4w'] for p in active if pd.notna(p['prepromo_avg_4w'])]) if any(pd.notna(p['prepromo_avg_4w']) for p in active) else np.nan
        types=' '.join(str(p['promotion_type_v4']).lower() for p in active)
        is_bundle=int('bundle' in types)
        is_discount=int('discount' in types or 'percent' in types or 'fixed' in types)
        records.append({
            'promo_v4_active_count':len(active),
            'promo_v4_active_days':len(dates),
            'promo_v4_archive_active_count':sum(p['source']=='archive' for p in active),
            'promo_v4_main_active_count':sum(p['source']=='main' for p in active),
            'promo_v4_max_discount_rate':max([p['discount_rate'] for p in active],default=0.),
            'promo_v4_max_fixed_discount_usd':max([p['fixed_discount_usd'] for p in active],default=0.),
            'promo_v4_days_since_start':min([(ws-p['start_date']).days for p in active if p['start_date']<=ws],default=np.nan),
            'promo_v4_days_until_end':min([(p['end_date']-we).days for p in active if p['end_date']>=we],default=np.nan),
            'promo_v4_days_to_next_start':nearest_start,
            'promo_v4_days_since_prev_end':nearest_end,
            'promo_v4_prepromo_avg_4w':typical,
            'promo_v4_pre_window_14d':int(pd.notna(nearest_start) and nearest_start<=14),
            'promo_v4_post_window_14d':int(pd.notna(nearest_end) and nearest_end<=14),
            'promo_v4_festival_overlap':int(bool(active) and bool(weekly_dataset.loc[(weekly_dataset.week_start==ws)&(weekly_dataset.sku_id==sku),'festival_v3_flag'].iloc[0])),
            'promo_v4_type_bundle':is_bundle,
            'promo_v4_type_discount':is_discount,
            'promo_v4_type_other':int(bool(active) and not(is_bundle or is_discount))
        })
    v4_columns=list(records[0].keys())
    weekly_dataset=pd.concat([weekly_dataset,pd.DataFrame(records,index=weekly_dataset.index)],axis=1)
    FEATURE_SETS['Promotion_V4']=list(dict.fromkeys(FEATURE_SETS['Festival_V3']+v4_columns))
    missing=[f for f in FEATURES if f not in weekly_dataset.columns]
    if missing:raise ValueError('Feature ที่โมเดลต้องการแต่สร้างไม่ได้: '+str(missing))
    return weekly_dataset
