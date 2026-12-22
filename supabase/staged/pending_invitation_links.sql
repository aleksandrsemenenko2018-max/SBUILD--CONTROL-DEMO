BEGIN;
CREATE TABLE sbuild_private.pending_invitation_links (
 request_id uuid PRIMARY KEY, invitation_id uuid NOT NULL, applicant_id uuid NOT NULL,
 project_id uuid NOT NULL, requested_role text NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(invitation_id,applicant_id)
);
CREATE TABLE sbuild_private.pending_invitation_decisions (
 request_id uuid PRIMARY KEY REFERENCES sbuild_private.pending_invitation_links(request_id),
 checked_version integer NOT NULL CHECK(checked_version>0),
 outcome text NOT NULL CHECK(outcome IN ('approved','rejected')),
 decided_by uuid NOT NULL, decided_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sbuild_private.pending_invitation_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE sbuild_private.pending_invitation_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sbuild_private.pending_invitation_links,sbuild_private.pending_invitation_decisions FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sbuild_private.record_pending_invitation_link(p_request_id uuid,p_invitation_id uuid,p_applicant_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE offer_project uuid; offer_role text; linked sbuild_private.pending_invitation_links%ROWTYPE;
BEGIN
 SELECT i.project_id,i.invited_role INTO offer_project,offer_role FROM public.sbuild_invitations i WHERE i.id=p_invitation_id FOR SHARE;
 IF NOT FOUND OR offer_project IS NULL OR offer_role IS NULL OR p_request_id IS NULL OR p_applicant_id IS NULL THEN
  RAISE invalid_parameter_value USING MESSAGE='Linked scoped invitation required'; END IF;
 INSERT INTO sbuild_private.pending_invitation_links(request_id,invitation_id,applicant_id,project_id,requested_role)
 VALUES(p_request_id,p_invitation_id,p_applicant_id,offer_project,offer_role) ON CONFLICT(request_id) DO NOTHING;
 SELECT * INTO STRICT linked FROM sbuild_private.pending_invitation_links r WHERE r.request_id=p_request_id FOR UPDATE;
 IF (linked.invitation_id,linked.applicant_id,linked.project_id,linked.requested_role) IS DISTINCT FROM (p_invitation_id,p_applicant_id,offer_project,offer_role) THEN
  RAISE unique_violation USING MESSAGE='Request ID already bound'; END IF;
 IF EXISTS(SELECT 1 FROM sbuild_private.pending_invitation_decisions d WHERE d.request_id=p_request_id) THEN
  RAISE serialization_failure USING MESSAGE='Request is already decided'; END IF;
 RETURN jsonb_build_object('requestId',linked.request_id,'invitationId',linked.invitation_id,'projectId',linked.project_id,'requestedRole',linked.requested_role,'version',linked.version,'state','pending');
END; $$;
REVOKE ALL ON FUNCTION sbuild_private.record_pending_invitation_link(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION sbuild_private.decide_pending_invitation_link(p_request_id uuid,p_invitation_id uuid,p_project_id uuid,p_requested_role text,p_version integer,p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); linked sbuild_private.pending_invitation_links%ROWTYPE;
 prior sbuild_private.pending_invitation_decisions%ROWTYPE; outcome text;
BEGIN
 IF actor IS NULL OR sbuild_private.is_owner() IS DISTINCT FROM true OR sbuild_private.can_access_project(p_project_id) IS DISTINCT FROM true THEN RAISE insufficient_privilege; END IF;
 outcome:=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' END;
 IF outcome IS NULL THEN RAISE invalid_parameter_value; END IF;
 SELECT * INTO linked FROM sbuild_private.pending_invitation_links r WHERE r.request_id=p_request_id FOR UPDATE;
 IF NOT FOUND OR (linked.invitation_id,linked.project_id,linked.requested_role,linked.version) IS DISTINCT FROM (p_invitation_id,p_project_id,p_requested_role,p_version) THEN
  RAISE serialization_failure USING MESSAGE='Pending link does not match'; END IF;
 SELECT * INTO prior FROM sbuild_private.pending_invitation_decisions d WHERE d.request_id=linked.request_id;
 IF FOUND THEN
  IF (prior.checked_version,prior.outcome,prior.decided_by) IS DISTINCT FROM (p_version,outcome,actor) THEN RAISE serialization_failure USING MESSAGE='Request is already decided'; END IF;
  RETURN jsonb_build_object('requestId',linked.request_id,'invitationId',linked.invitation_id,'projectId',linked.project_id,
   'requestedRole',linked.requested_role,'version',linked.version,'checkedPendingVersion',p_version,'outcome',outcome,'replayed',true);
 END IF;
 PERFORM 1 FROM public.sbuild_invitations i WHERE i.id=linked.invitation_id AND i.project_id=linked.project_id AND i.invited_role=linked.requested_role FOR SHARE;
 IF NOT FOUND THEN RAISE serialization_failure USING MESSAGE='Invitation scope changed'; END IF;
 INSERT INTO sbuild_private.pending_invitation_decisions(request_id,checked_version,outcome,decided_by) VALUES(linked.request_id,p_version,outcome,actor);
 RETURN jsonb_build_object('requestId',linked.request_id,'invitationId',linked.invitation_id,'projectId',linked.project_id,
  'requestedRole',linked.requested_role,'version',linked.version,'checkedPendingVersion',p_version,'outcome',outcome,'replayed',false);
END; $$;
REVOKE ALL ON FUNCTION sbuild_private.decide_pending_invitation_link(uuid,uuid,uuid,text,integer,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
