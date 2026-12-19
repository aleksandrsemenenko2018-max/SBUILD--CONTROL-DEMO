-- Central authorization and linked business records on the restored database, not on the source.
begin read only;
select set_config('sbuild.recovery_photo_path',:'photo_path',true);
select set_config('sbuild.recovery_question_path',:'question_path',true);
select set_config('sbuild.recovery_receipt_path',:'receipt_path',true);
select set_config('sbuild.recovery_pdf_path',:'pdf_path',true);
do $$begin
  if (select count(*) from storage.buckets where id in
    ('sbuild-work-photos','sbuild-question-media','sbuild-receipts','sbuild-project-pdfs') and not public) <> 4
  then raise exception 'Four private bucket settings must survive recovery'; end if;
  if not exists (select 1 from public.sbuild_projects where id='00000000-0000-4000-8000-000000009001')
     or exists (select 1 from public.sbuild_projects where id='00000000-0000-4000-8000-000000009003')
  then raise exception 'Recovery checkpoint or post-checkpoint marker is wrong'; end if;
end$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009101',true);
do $$begin
  if not exists (select 1 from public.sbuild_work_photos where storage_path=current_setting('sbuild.recovery_photo_path')
    and uploaded_by=auth.uid() and note='rehearsal evidence' and stage='before') then
    raise exception 'Missing author-visible registered photo'; end if;
  if not exists (select 1 from public.sbuild_question_messages where media_path=current_setting('sbuild.recovery_question_path'))
    then raise exception 'Missing project-visible question message'; end if;
  if not exists (select 1 from public.sbuild_project_pdfs where storage_path=current_setting('sbuild.recovery_pdf_path')
    and title='Synthetic drawing') then raise exception 'Missing project-visible PDF catalog entry'; end if;
end$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009103',true);
do $$begin
  if not exists (
    select 1 from jsonb_array_elements(
      public.sbuild_owner_expense_summary('00000000-0000-4000-8000-000000009001')->'items'
    ) item where item->>'receipt_path'=current_setting('sbuild.recovery_receipt_path')
      and (item->>'amount')::numeric=125.27
  ) then raise exception 'Missing owner-visible receipt or amount'; end if;
end$$;
rollback;
