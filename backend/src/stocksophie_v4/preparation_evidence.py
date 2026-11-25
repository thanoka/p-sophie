"""Incremental evidence review of an existing provisional run. No extraction or fitting."""
from hashlib import sha256
from pathlib import Path
import json
import shutil
import pandas as pd
from .cleaning import parse_dates


def normalize_availability(rows):
    frame = pd.DataFrame(rows).copy()
    required = {'SKU_ID', 'Status', 'Available_From', 'Available_Through'}
    if not required.issubset(frame):
        raise ValueError('Q6_COLUMNS_REQUIRED')
    if frame.SKU_ID.isna().any() or frame.SKU_ID.astype(str).str.strip().eq('').any() or frame.SKU_ID.duplicated().any():
        raise ValueError('Q6_UNIQUE_MENU_KEY_REQUIRED')
    for raw, parsed in [('Available_From', 'from_date'), ('Available_Through', 'through_date')]:
        text = frame[raw].astype('string').str.strip()
        present = text.notna() & text.ne('')
        strict = text.str.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}').fillna(False)
        frame[parsed] = pd.to_datetime(text.where(strict), format='%Y-%m-%d', errors='coerce')
        frame[parsed + '_invalid'] = present & frame[parsed].isna()
    frame['invalid_interval'] = (frame.from_date_invalid | frame.through_date_invalid |
        (frame.from_date.notna() & frame.through_date.notna() & frame.from_date.gt(frame.through_date)))
    return frame.set_index('SKU_ID')


def apply_menu_availability(weekly, menu):
    """Classify against declared date bounds only. Current Status is never consulted.
    Missing Through means no declared end, as in the existing Sales availability RPC.
    These labels do NOT verify historical lifecycle or justify zero targets.
    """
    result = weekly.copy()
    if 'classification' in result:
        result['prior_classification'] = result['classification']
    start = pd.to_datetime(result.week_start)
    end = start + pd.Timedelta(days=6)
    lower = result.sku_id.map(menu.from_date)
    upper = result.sku_id.map(menu.through_date)
    known = result.sku_id.isin(menu.index)
    invalid = result.sku_id.map(menu.invalid_interval).eq(True)
    result['classification'] = 'unresolved'
    result['availability_reason'] = 'partial_boundary_week_or_missing_opening_date'
    result.loc[~known, 'availability_reason'] = 'menu_not_in_q6'
    result.loc[invalid, 'availability_reason'] = 'invalid_availability_dates'
    usable = known & ~invalid
    before = usable & lower.notna() & end.lt(lower)
    after = usable & upper.notna() & start.gt(upper)
    within = usable & lower.notna() & start.ge(lower) & (upper.isna() | end.le(upper))
    for mask, label in [(before, 'before_opening'), (after, 'after_discontinuation'), (within, 'within_availability')]:
        result.loc[mask, 'classification'] = label
        result.loc[mask, 'availability_reason'] = 'declared_current_date_window_only'
    result['current_available_from'] = lower
    result['current_available_through'] = upper
    result['lifecycle_columns_available'] = known
    result['classification_basis'] = 'supplied_q6_dates_not_historical_point_in_time_evidence'
    result['historical_classification_verified'] = False
    result['zero_sales_verified'] = False
    result['zero_filled'] = False
    result['training_ready'] = False
    return result


def check_pos_availability(pos, menu, cutoff):
    days = parse_dates(pos.Order_DateTime).dt.normalize()
    lower = pos.Menu_SKU_ID.map(menu.from_date)
    upper = pos.Menu_SKU_ID.map(menu.through_date)
    invalid = pos.Menu_SKU_ID.map(menu.invalid_interval).eq(True)
    known = pos.Menu_SKU_ID.isin(menu.index)
    reason = pd.Series('within_declared_bounds_not_historical_verification', index=pos.index)
    reason.loc[days.isna()] = 'invalid_pos_date'
    reason.loc[~known] = 'menu_not_in_q6'
    reason.loc[invalid] = 'invalid_availability_dates'
    valid = days.notna() & known & ~invalid
    reason.loc[valid & lower.notna() & days.lt(lower)] = 'sale_before_declared_opening'
    reason.loc[valid & upper.notna() & days.gt(upper)] = 'sale_after_declared_end'
    result = pd.DataFrame({'source_row': range(1, len(pos)+1), 'sku_id': pos.Menu_SKU_ID,
        'sale_day_bangkok': days, 'current_available_from': lower, 'current_available_through': upper,
        'availability_review': reason})
    result['scope'] = 'after_training_cutoff_evidence_only'
    result.loc[days.le(pd.Timestamp(cutoff)), 'scope'] = 'through_training_cutoff'
    result.loc[days.isna(), 'scope'] = 'unknown_date'
    result['contradiction'] = reason.isin(['sale_before_declared_opening', 'sale_after_declared_end'])
    result['excluded_from_provisional_targets'] = False
    return result


def update_preparation_evidence(prepared, source, output, q6_path, evidence_path):
    """Annotate existing targets/features; preserve all quantity/feature cell values."""
    from .real_preparation import SALES_FEATURES
    prepared, source, output, q6_path, evidence_path = map(Path, [prepared, source, output, q6_path, evidence_path])
    report = json.loads((prepared/'preparation_report.json').read_text(encoding='utf-8'))
    evidence = json.loads(evidence_path.read_text(encoding='utf-8'))
    if report['sourceRunId'] != evidence['sourceRunId'] or report.get('quantitySemantics') != 'unverified':
        raise ValueError('PROVISIONAL_SOURCE_EVIDENCE_REQUIRED')
    for filename, digest in report['outputHashes'].items():
        if sha256((prepared/filename).read_bytes()).hexdigest() != digest:
            raise ValueError('PREPARATION_CHECKSUM_MISMATCH')
    manifest = json.loads((source/'manifest.json').read_text(encoding='utf-8'))
    if manifest['runId'] != report['sourceRunId'] or manifest['source'] != 'authenticated_supabase':
        raise ValueError('RAW_SOURCE_MISMATCH')
    pos_report = next(r for r in manifest['reports'] if r['table']=='POS')
    payload = (source/pos_report['file']).read_bytes()
    if sha256(payload).hexdigest() != pos_report['sha256']:
        raise ValueError('RAW_POS_CHECKSUM_MISMATCH')
    pos = pd.DataFrame(json.loads(payload))
    menu = normalize_availability(json.loads(q6_path.read_text(encoding='utf-8-sig')) if q6_path.suffix.lower()=='.json'
        else pd.read_csv(q6_path, dtype=str, keep_default_na=False))
    gaps = pd.read_csv(prepared/'sku_week_gap_review.csv', dtype={'sku_id':str})
    gaps = apply_menu_availability(gaps, menu)
    targets = pd.read_csv(prepared/'weekly_targets_provisional.csv', dtype=str, keep_default_na=False)
    features = pd.read_csv(prepared/'sales_calendar_features_13_review.csv', dtype=str, keep_default_na=False)
    annotated_targets = apply_menu_availability(targets, menu)
    annotated_features = apply_menu_availability(features, menu)
    review = check_pos_availability(pos, menu, report['weeklyThrough'])
    historical = review.scope.eq('through_training_cutoff')
    local_count = int(historical.sum())
    coverage_count_matches = local_count == evidence['q5']['legacyUnlinkedPosRows']
    local_invoice_keys = int(pos.loc[historical,'Invoice_Key'].nunique())
    coverage_keys_match = local_invoice_keys == evidence['q5']['invoiceKeys']
    contradictions = review[review.contradiction].copy()
    flags = review[~review.availability_review.eq('within_declared_bounds_not_historical_verification')].copy()
    contradiction_weeks = pd.to_datetime(contradictions.sale_day_bangkok)
    contradictions['week_start'] = contradiction_weeks - pd.to_timedelta(contradiction_weeks.dt.dayofweek,unit='D')
    counts = contradictions.groupby(['sku_id','week_start']).size().to_dict()
    for frame in [annotated_targets, annotated_features]:
        frame['pos_availability_contradiction_rows'] = [int(counts.get((sku,pd.Timestamp(week)),0)) for sku,week in zip(frame.sku_id,frame.week_start)]
        frame['quantity_semantics_verified'] = False
    schedule = json.loads(json.dumps(report['proposedValidation']))
    feature_days = pd.to_datetime(features.week_start)
    complete_features = features[SALES_FEATURES[1:]].apply(pd.to_numeric, errors='coerce').notna().all(axis=1)
    menu_coverage = []
    for split in schedule['splits']:
        train = feature_days.le(pd.Timestamp(split['trainThrough']))
        valid = feature_days.between(pd.Timestamp(split['validationFrom']), pd.Timestamp(split['validationThrough']))
        split.update(candidateTrainingRows=int(train.sum()), featureCompleteTrainingRows=int((train & complete_features).sum()),
            candidateTrainingMenus=int(features.loc[train,'sku_id'].nunique()),
            candidateValidationRows=int(valid.sum()), productionUsableRows=0,
            unseenValidationMenus=sorted(set(features.loc[valid,'sku_id'])-set(features.loc[train,'sku_id'])))
        for sku in sorted(menu.index):
            selected = features.sku_id.eq(sku)
            menu_coverage.append({'fold':split['fold'], 'sku_id':sku, 'training_rows':int((train & selected).sum()),
                'feature_complete_training_rows':int((train & selected & complete_features).sum()),
                'validation_rows':int((valid & selected).sum()), 'scope_selected_for_training':False})
    # No target/feature changes, gap imputation, model selection or holdout scoring.
    assert annotated_targets.target_qty.equals(targets.target_qty)
    assert annotated_features[SALES_FEATURES].equals(features[SALES_FEATURES])
    output.mkdir(parents=True, exist_ok=False)
    gaps.to_csv(output/'sku_week_gap_review.csv', index=False)
    annotated_targets.to_csv(output/'weekly_targets_provisional.csv', index=False)
    annotated_features.to_csv(output/'sales_calendar_features_13_review.csv', index=False)
    flags.to_csv(output/'pos_availability_review.csv', index=False)
    pd.DataFrame(menu_coverage).to_csv(output/'validation_menu_coverage.csv', index=False)
    gaps.groupby(['sku_id','classification']).size().rename('gap_weeks').reset_index().to_csv(output/'menu_gap_coverage.csv',index=False)
    contradictions.groupby(['scope','sku_id','availability_review']).size().rename('pos_rows').reset_index().to_csv(output/'availability_contradictions_by_menu.csv',index=False)
    for src, filename in [(q6_path,'q6_menu_source'+q6_path.suffix),(evidence_path,'q3_q5_evidence_summary.json'),(prepared/'weekly_lineage.jsonl','weekly_lineage.jsonl')]:
        shutil.copyfile(src,output/filename)
    sync_verified = (evidence['q4'].get('reviewFlagsEmpty') is True
        and evidence['q3'].get('allAfterTrainingCutoff') is True
        and evidence['q4'].get('allAfterTrainingCutoff') is True
        and evidence['q4'].get('reconciledSkuInvoiceGroups',0)>0
        and evidence['q3'].get('paidInvoiceLinkedLines')==evidence['q4'].get('reconciledSkuInvoiceGroups')
        and all(evidence['q3'].get(k)==0 for k in ['invalidRows','negativeRows','zeroRows']))
    blockers = ['LEGACY_NET_QUANTITY_REFUND_RULE_UNVERIFIED', 'AUTHORITATIVE_HISTORICAL_COVERAGE_UNVERIFIED',
        'HISTORICAL_MENU_AVAILABILITY_AND_ZERO_GAP_EVIDENCE_UNVERIFIED']
    if not sync_verified: blockers.append('DEPLOYED_INVOICE_RECONCILIATION_NOT_VERIFIED')
    if not coverage_count_matches or not coverage_keys_match: blockers.append('LOCAL_POS_COVERAGE_COUNTS_DIFFER_FROM_Q5')
    if len(contradictions): blockers.append('POS_CONTRADICTS_CURRENT_AVAILABILITY_DATES_REQUIRES_REVIEW')
    result = {**report, 'pipelineVersion':'supabase-real-q6-evidence-v1',
        'parentPreparationReportSha256':sha256((prepared/'preparation_report.json').read_bytes()).hexdigest(),
        'evidenceProcessorSha256':sha256(Path(__file__).read_bytes()).hexdigest(),
        'q6Menus':len(menu), 'q6InvalidDateIntervals':int(menu.invalid_interval.sum()),
        'gapClassifications':gaps.classification.value_counts().to_dict(), 'gapRows':len(gaps),
        'observedTargetAvailabilityClasses':annotated_targets.classification.value_counts().to_dict(),
        'availabilityContradictionRows':len(contradictions),
        'trainingPeriodAvailabilityContradictionRows':int((contradictions.scope=='through_training_cutoff').sum()),
        'availabilityContradictionsByReason':contradictions.availability_review.value_counts().to_dict(),
        'localRowsThroughCutoffIncludingInitialPartialWeek':local_count,
        'q5RowCountMatchesExistingExtraction':coverage_count_matches,
        'localHistoricalInvoiceKeys':local_invoice_keys,'q5InvoiceKeyCountMatchesExistingExtraction':coverage_keys_match,
        'q6EvidenceOrigin':'user_supplied_sql_editor_rows',
        'quantitySemantics':'unverified','verifiedNetTargetRows':0,'zeroFilledGaps':0,
        'proposedValidation':schedule,'verifiedTrainingReadyWeeks':0,
        'supplementalEvidence':{'deployedInvoiceSynchronizationVerified':sync_verified,
            'evidenceOrigin':evidence['evidenceOrigin'], 'reconciledGroups':evidence['q4']['reconciledSkuInvoiceGroups'],
            'scope':'post_training_cutoff_only', 'legacySynchronizationVerified':False,
            'historicalCoverageOwnerVerified':False, 'combineSalesSourcesAllowed':False},
        'historicalMenuStatusUsedAsFeature':False,'currentAvailabilityUsedAsModelFeature':False,
        'targetsAndFeatureValuesUnchanged':True,'holdoutScored':False,
        'trainingReady':False,'trainingExecuted':False,'liveEnabled':False,
        'blockers':blockers,'live13TrainingBlockers':blockers,
        'outputHashes':{p.name:sha256(p.read_bytes()).hexdigest() for p in output.iterdir() if p.is_file()}}
    (output/'preparation_report.json').write_text(json.dumps(result,indent=2,allow_nan=False),encoding='utf-8')
    return result
