CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA sbuild_private;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('sbuild_test.actor',true),'')::uuid$$;
CREATE FUNCTION sbuild_private.is_owner() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT auth.uid()='00000000-0000-4000-8000-000000000001'::uuid$$;
CREATE FUNCTION sbuild_private.can_access_project(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT p IN ('00000000-0000-4000-8000-000000000101'::uuid,'00000000-0000-4000-8000-000000000102'::uuid)$$;
CREATE TABLE public.sbuild_invitations(id uuid PRIMARY KEY,project_id uuid NOT NULL,invited_role text NOT NULL);
CREATE TABLE public.sbuild_project_members(project_id uuid NOT NULL,user_id uuid NOT NULL,member_role text NOT NULL,PRIMARY KEY(project_id,user_id));
INSERT INTO public.sbuild_invitations VALUES ('00000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000101','worker');
INSERT INTO public.sbuild_project_members VALUES ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000003','worker');

