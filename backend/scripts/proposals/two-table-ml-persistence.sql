-- EXECUTABLE PROPOSAL ONLY. Do not execute until schema inventory and permissions are approved.
-- Creates exactly TWO tables. No registry, separate POS, or separate feature tables.
-- Owner supplied catalog screenshot: no prepared_data/ml_data rows found (2026-11-25).
-- Source PKs verified by constraint/index exports; these ML tables do not alter them.
-- Guard still rechecks target names at execution; metadata is not deployment approval.
BEGIN;
DO $guard$ BEGIN
  IF to_regclass('public.prepared_data') IS NOT NULL OR to_regclass('public.ml_data') IS NOT NULL THEN
    RAISE EXCEPTION 'Existing ML object found: review/reuse its schema; no replacement permitted';
  END IF;
END $guard$;

CREATE TABLE public.prepared_data (
  owner_id uuid NOT NULL REFERENCES auth.users(id),
  preparation_run_id uuid NOT NULL,
  sku_id text NOT NULL CHECK (length(btrim(sku_id)) > 0),
  week_start date NOT NULL CHECK (extract(isodow FROM week_start)=1),
  cutoff date NOT NULL CHECK (week_start + 6 <= cutoff),
  target_qty double precision NOT NULL CHECK (target_qty >= 0 AND target_qty < 'Infinity'::double precision),
  feature_schema text NOT NULL DEFAULT 'colab_v4_50' CHECK (feature_schema IN ('colab_v4_50','live_sales_calendar_13')),
  -- Original 50-feature order includes categorical sku_id; numeric NaN uses JSON null.
  -- Trusted adapter validates per-column types/order against the approved model metadata.
  features jsonb NOT NULL CHECK (jsonb_typeof(features)='array' AND jsonb_array_length(features)=CASE feature_schema WHEN 'colab_v4_50' THEN 50 ELSE 13 END),
  feature_order jsonb NOT NULL CHECK (jsonb_typeof(feature_order)='array' AND jsonb_array_length(feature_order)=CASE feature_schema WHEN 'colab_v4_50' THEN 50 ELSE 13 END),
  pipeline_version text NOT NULL,
  source_provenance jsonb NOT NULL CHECK (jsonb_typeof(source_provenance)='object'
    AND COALESCE(source_provenance->>'complete','false')='true'
    AND COALESCE(source_provenance->>'quantityMeaning','')='team-confirmed-net-nonnegative'
    AND length(COALESCE(source_provenance->>'rulesReference',''))>0),
  validation_metadata jsonb NOT NULL CHECK (jsonb_typeof(validation_metadata)='object'
    AND COALESCE(validation_metadata->>'trainingReady','false')='true'
    AND COALESCE(validation_metadata->>'featureParityVerified','false')='true'
    AND (feature_schema='colab_v4_50' OR (
      COALESCE(validation_metadata->>'approvalReference','')='owner-2026-11-26-live13-3x8'
      AND COALESCE(validation_metadata->'validationSchedule'->>'folds','')='3'
      AND COALESCE(validation_metadata->'validationSchedule'->>'validationWeeksPerFold','')='8'
      AND COALESCE(validation_metadata->'validationSchedule'->>'holdoutFraction','')='0.2'
      AND COALESCE(validation_metadata->'validationSchedule'->>'holdoutUntouchedDuringSelection','')='true'
    ))),
  dataset_sha256 text NOT NULL CHECK (dataset_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id, preparation_run_id, sku_id, week_start)
);
CREATE TABLE public.ml_data (
  owner_id uuid NOT NULL,
  model_run_id text NOT NULL CHECK (length(model_run_id) BETWEEN 1 AND 120),
  preparation_run_id uuid NOT NULL,
  sku_id text NOT NULL,
  preparation_week_start date NOT NULL,
  forecast_week_start date NOT NULL CHECK (extract(isodow FROM forecast_week_start)=1),
  as_of_date date NOT NULL,
  forecast_qty double precision NOT NULL CHECK (forecast_qty >= 0 AND forecast_qty < 'Infinity'::double precision),
  unit text NOT NULL CHECK (unit='units'),
  mode text NOT NULL CHECK (mode IN ('live','simulation')),
  model_version text NOT NULL,
  training_through date NOT NULL,
  feature_schema text NOT NULL CHECK (feature_schema IN ('colab_v4_50','live_sales_calendar_13')),
  validation_metrics jsonb NOT NULL CHECK (jsonb_typeof(validation_metrics)='object'),
  artifact_reference jsonb NOT NULL CHECK (jsonb_typeof(artifact_reference)='object'),
  output_sha256 text NOT NULL CHECK (output_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,model_run_id,sku_id,forecast_week_start),
  FOREIGN KEY(owner_id,preparation_run_id,sku_id,preparation_week_start)
    REFERENCES public.prepared_data(owner_id,preparation_run_id,sku_id,week_start),
  CHECK (forecast_week_start > as_of_date AND preparation_week_start+6 <= as_of_date),
  CHECK (mode<>'live' OR (training_through<=as_of_date
    AND feature_schema='live_sales_calendar_13'
    AND COALESCE(artifact_reference->>'sha256','') ~ '^[a-f0-9]{64}$'
    AND COALESCE(validation_metrics->>'approvalReference','')='owner-2026-11-26-live13-3x8'
    AND COALESCE(validation_metrics->>'validationPassed','false')='true'
    AND COALESCE(validation_metrics->>'naiveBaselineComparisonPassed','false')='true'
    AND COALESCE(validation_metrics->>'frozenModelHoldoutEvaluationPassed','false')='true'
    AND length(COALESCE(validation_metrics->>'validationReference',''))>0))
);
ALTER TABLE public.prepared_data ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ml_data ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.prepared_data, public.ml_data FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.prepared_data, public.ml_data TO authenticated;
CREATE POLICY prepared_data_owner_read ON public.prepared_data FOR SELECT TO authenticated
  USING ((SELECT auth.uid())=owner_id);
CREATE POLICY ml_data_owner_read ON public.ml_data FOR SELECT TO authenticated
  USING ((SELECT auth.uid())=owner_id);
-- Trusted server batch writer only; credentials must never enter browser code.
GRANT SELECT, INSERT ON public.prepared_data, public.ml_data TO service_role;
-- No UPDATE/DELETE granted here. Plain INSERT detects immutable-run duplicate conflicts.
-- Write all rows for a run in one atomic request, with a bounded reviewed batch size.
-- Cross-owner/team read rules and a different writer role need separate explicit approval.
COMMIT;

-- The owner approved the separate Live 13-feature / 3x8 method on 2026-11-26,
-- conditional on passing quality/validation gates. This is NOT DDL/write approval.
-- Final legacy eligibility/coverage/availability rules were owner-confirmed under
-- owner-2026-11-26-final-legacy-rules; this is not independent SQL/notebook proof.
-- Earlier provisional rows remain ineligible. Only the finalized validated run
-- may be submitted after explicit schema/write approval and owner verification.
-- The trusted adapter also validates exact feature order and complete holdout sizing.
