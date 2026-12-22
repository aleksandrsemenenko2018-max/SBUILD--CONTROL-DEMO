-- After plan_analysis_caps.sql and estimate_measurements.sql. No document text stored.
begin;
create function public.sbuild_claim_estimate_review(
  p_project_id uuid, p_pdf_sha256 text, p_owner_consent boolean
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_owner_consent is distinct from true or auth.uid() is null or p_project_id is null
     or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege;
  end if;
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[a-f0-9]{64}$' then raise invalid_parameter_value; end if;
  -- Preserve the existing project scope and quota lock. A caller cannot grant
  -- permission by sending a role or another actor's identifier.
  return public.sbuild_claim_plan_analysis(p_project_id);
end;
$$;
revoke all on function public.sbuild_claim_estimate_review(uuid,text,boolean) from public,anon,service_role;
grant execute on function public.sbuild_claim_estimate_review(uuid,text,boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
