begin read only;
select set_config('sbuild.recovery_photo_path', :'photo_path', true);
select set_config('sbuild.recovery_photo_size', :'photo_size', true);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000009101', true);
do $$
begin
  if (select count(*) from public.sbuild_work_photos
    where storage_path = current_setting('sbuild.recovery_photo_path')
      and uploaded_by = auth.uid() and note = 'rehearsal evidence' and stage = 'before') <> 1 then
    raise exception 'The restored photo row, author or evidence stage differs';
  end if;
  if (select count(*) from storage.objects
    where bucket_id = 'sbuild-work-photos' and name = current_setting('sbuild.recovery_photo_path')
      and owner_id = auth.uid()::text
      and metadata->>'size' = current_setting('sbuild.recovery_photo_size')) <> 1 then
    raise exception 'The restored Storage metadata differs';
  end if;
end
$$;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000009102', true);
do $$
begin
  if exists (select 1 from public.sbuild_work_photos
    where storage_path = current_setting('sbuild.recovery_photo_path'))
    or exists (select 1 from storage.objects
      where bucket_id = 'sbuild-work-photos' and name = current_setting('sbuild.recovery_photo_path')) then
    raise exception 'A different project can read restored private photo evidence';
  end if;
end
$$;
reset role;
set local role anon;
do $$
begin
  if exists (select 1 from storage.objects
    where bucket_id = 'sbuild-work-photos' and name = current_setting('sbuild.recovery_photo_path')) then
    raise exception 'An anonymous actor can read restored Storage metadata';
  end if;
end
$$;
reset role;
do $$
begin
  if exists (select 1 from public.sbuild_projects where id = '00000000-0000-4000-8000-000000009003') then
    raise exception 'A marker written after the backup was restored';
  end if;
end
$$;
rollback;
