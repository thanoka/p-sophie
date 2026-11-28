-- PROPOSAL ONLY. DO NOT EXECUTE without owner approval and deployed-schema verification.
-- Reuses b47ec03 tables and operations_role(); adds no tables, columns or RLS changes.
-- API proposal: POST /api/operations/suppliers/{uuid}/delete
-- Body: { requestId: UUID, confirmation: true }. Server: getUser(), then this RPC.
-- UI must verify deployment + operator role and require confirmation before enabling.
-- Legacy Supplier rows have no verified immutable ID link: NEVER delete them by name.
BEGIN;
CREATE OR REPLACE FUNCTION public.operations_delete_supplier(request_id uuid, supplier_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor_id uuid := auth.uid(); target public.operations_suppliers%rowtype;
  inserted integer; command_payload jsonb := jsonb_build_object('supplier_id',supplier_id);
BEGIN
  IF actor_id IS NULL OR public.operations_role() IS DISTINCT FROM 'operator' THEN
    RAISE EXCEPTION 'Operations operator required' USING ERRCODE='42501';
  END IF;
  IF request_id IS NULL OR supplier_id IS NULL THEN
    RAISE EXCEPTION 'Request and supplier IDs required' USING ERRCODE='22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(supplier_id::text, 170925));
  INSERT INTO public.operations_commands(id,actor,kind,payload)
    VALUES(request_id,actor_id,'delete_supplier',command_payload) ON CONFLICT(id) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted=0 THEN
    IF EXISTS(SELECT 1 FROM public.operations_commands c WHERE c.id=request_id AND c.actor=actor_id AND c.kind='delete_supplier' AND c.payload=command_payload) THEN RETURN; END IF;
    RAISE EXCEPTION 'Idempotency conflict' USING ERRCODE='23505';
  END IF;
  SELECT s.* INTO target FROM public.operations_suppliers s WHERE s.id=supplier_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier not found' USING ERRCODE='22023'; END IF;
  IF target.active THEN RAISE EXCEPTION 'Deactivate supplier before deletion' USING ERRCODE='23514'; END IF;
  -- Existing create_order/assign_supplier lock this same supplier row. FK checks also
  -- prevent racing references. Preserve cancelled and fully received orders too.
  IF EXISTS(SELECT 1 FROM public.operations_orders o WHERE o.supplier_id=target.id)
    OR EXISTS(SELECT 1 FROM public.operations_commands c WHERE c.id<>request_id
       AND (c.id=target.id OR c.payload->>'supplier_id'=target.id::text))
    OR EXISTS(SELECT 1 FROM public.operations_lots l JOIN public.operations_supplier_items i ON i.sku_id=l.sku_id WHERE i.supplier_id=target.id)
    OR EXISTS(SELECT 1 FROM public."Supplier" l WHERE lower(btrim(l."Supplier name"))=lower(btrim(target.name)))
    OR EXISTS(SELECT 1 FROM public."SKU_Master" m WHERE lower(btrim(m."Supplier_Name"))=lower(btrim(target.name))) THEN
    RAISE EXCEPTION 'Supplier has historical or legacy dependencies; deactivate instead' USING ERRCODE='23503';
  END IF;
  DELETE FROM public.operations_supplier_items i WHERE i.supplier_id=target.id;
  DELETE FROM public.operations_suppliers s WHERE s.id=target.id;
  -- The immutable command record remains for authorized retry/audit.
END;
$$;
REVOKE ALL ON FUNCTION public.operations_delete_supplier(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.operations_delete_supplier(uuid,uuid) TO authenticated;
COMMIT;
-- Pre-approval checks: exact live table/column types, FK inventory (including any
-- teammate additions), function owner privileges and operator policy. Unknown
-- additional FK dependencies must fail closed; never add CASCADE.
