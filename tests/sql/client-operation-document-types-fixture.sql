-- One approved receipt already existed before document types were introduced.
begin;
do $$ begin
  if current_database() <> 'sbuild_client_operations_test'
    or exists (select 1 from information_schema.columns where table_schema = 'public'
      and table_name = 'sbuild_expenses' and column_name = 'document_type') then
    raise exception 'Use the disposable client operations database before applying document types';
  end if;
end $$;
insert into public.sbuild_expenses(id,project_id,incurred_on,receipt_path)
values ('00000000-0000-4000-8000-000000009731','00000000-0000-4000-8000-000000009701','2026-01-03',
 '00000000-0000-4000-8000-000000009701/older.jpg');
insert into sbuild_private.client_operation_receipts(receipt_id,operation_id,receipt_date,source_path,reviewed_png)
values ('00000000-0000-4000-8000-000000009731','00000000-0000-4000-8000-000000009721','2026-01-03',
 '00000000-0000-4000-8000-000000009701/older.jpg',
 decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAAFElEQVR4nGP4z8DAwMDAxAADAA0HAQAdL1IpAAAAAElFTkSuQmCC','base64'));
commit;
