BEGIN;
CREATE TEMP TABLE sbuild_test_admission_receipt(request_id uuid PRIMARY KEY) ON COMMIT DROP;
DO $fixture$
DECLARE o constant uuid:='00000000-0000-4000-8000-000000000001'; p constant uuid:='00000000-0000-4000-8000-000000000101'; i constant uuid:='00000000-0000-4000-8000-000000000290'; r constant uuid:='00000000-0000-4000-8000-000000000390'; w constant uuid:='00000000-0000-4000-8000-000000000490'; receipt jsonb;
BEGIN
 PERFORM set_config('sbuild_test.actor',o::text,true);
 INSERT INTO public.sbuild_invitations(id,project_id,invited_role) VALUES(i,p,'worker');
 PERFORM sbuild_private.record_pending_invitation_link(r,i,w);
 BEGIN
  PERFORM sbuild_private.decide_pending_invitation_link(r,i,p,'worker',1,'approve');
  INSERT INTO pg_temp.sbuild_test_admission_receipt VALUES(r);
  RAISE SQLSTATE 'P0344' USING MESSAGE='Synthetic downstream admission failure';
 EXCEPTION WHEN SQLSTATE 'P0344' THEN NULL; END;
 IF EXISTS(SELECT 1 FROM sbuild_private.pending_invitation_decisions WHERE request_id=r) OR EXISTS(SELECT 1 FROM pg_temp.sbuild_test_admission_receipt WHERE request_id=r) THEN RAISE EXCEPTION 'partial decision'; END IF;
 receipt:=sbuild_private.decide_pending_invitation_link(r,i,p,'worker',1,'approve');
 INSERT INTO pg_temp.sbuild_test_admission_receipt VALUES(r);
 IF receipt->>'replayed' IS DISTINCT FROM 'false' OR receipt->>'outcome' IS DISTINCT FROM 'approved' OR NOT EXISTS(SELECT 1 FROM sbuild_private.pending_invitation_decisions WHERE request_id=r) OR NOT EXISTS(SELECT 1 FROM pg_temp.sbuild_test_admission_receipt WHERE request_id=r) THEN RAISE EXCEPTION 'exact retry after rollback failed'; END IF;
 RAISE NOTICE 'SBUILD_344_DISPOSABLE_ADMISSION_CHAIN_PASS';
END;
$fixture$;
ROLLBACK;
