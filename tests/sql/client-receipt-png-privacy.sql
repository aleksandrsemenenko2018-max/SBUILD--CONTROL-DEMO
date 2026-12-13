-- Run after client_receipt_png_privacy.sql in the disposable client publication suite.
begin;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select set_config('test.receipt.clean_png',
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAAFElEQVR4nGP4z8DAwMDAxAADAA0HAQAdL1IpAAAAAElFTkSuQmCC',true);

-- Both synthetic metadata chunks have valid lengths and CRCs. Nothing has been changed in IDAT.
do $$
declare
  clean constant bytea := decode(current_setting('test.receipt.clean_png'),'base64');
  metadata constant bytea := decode(
    '0000002674455874436f6d6d656e7400507269766174652073796e7468657469632072656365697074206e6f7465a98dc8ac'
    || '000000396558496649492a000800000001000e0102001f0000001a00000000000000507269766174652073796e7468657469632072656365697074206e6f746500f58a3954',
    'hex');
  with_metadata constant bytea := substring(clean from 1 for 33) || metadata || substring(clean from 34);
begin
  assert sbuild_private.sanitize_published_receipt_png(clean) = clean;
  assert sbuild_private.sanitize_published_receipt_png(with_metadata) = clean;
  perform set_config('test.receipt.metadata_png',replace(encode(with_metadata,'base64'),chr(10),''),true);

  -- Simulate bytes stored before the insert filter existed. This rollback-only change makes
  -- no alteration to the source expense or its private Storage object.
  update sbuild_private.client_operation_receipts set reviewed_png = with_metadata
  where receipt_id = '00000000-0000-4000-8000-000000009731';
end;
$$;
insert into public.sbuild_expenses(id,project_id,incurred_on,receipt_path,document_type)
values ('00000000-0000-4000-8000-000000009794','00000000-0000-4000-8000-000000009701','2026-01-04',
  '00000000-0000-4000-8000-000000009701/private-invoice.jpg','invoice');

set local role authenticated;
do $$
declare
  project constant uuid := '00000000-0000-4000-8000-000000009701';
  legacy_operation constant uuid := '00000000-0000-4000-8000-000000009721';
  operation constant uuid := '00000000-0000-4000-8000-000000009722';
  invoice constant uuid := '00000000-0000-4000-8000-000000009794';
  start_day constant date := '2026-01-01';
  end_day constant date := '2026-01-07';
  clean constant bytea := decode(current_setting('test.receipt.clean_png'),'base64');
  invalid_chunk bytea;
  invalid_image text;
begin
  assert exists (select 1 from public.sbuild_client_operation_receipts(project,start_day,end_day) receipt
    where receipt.operation_id = legacy_operation and decode(receipt.image_base64,'base64') = clean);
  assert exists (select 1 from public.sbuild_client_operation_documents(project,start_day,end_day) document
    where document.operation_id = legacy_operation and document.document_type = 'receipt'
      and decode(document.image_base64,'base64') = clean);

  foreach invalid_chunk in array array[
    decode('000f423f7445587400000000','hex'),  -- a chunk that exceeds the input
    decode('000000086163544c0000000100000000b42de9a0','hex')  -- animation control
  ] loop
    invalid_image := replace(encode(substring(clean from 1 for 33) || invalid_chunk || substring(clean from 34),
      'base64'),chr(10),'');
    begin
      perform public.sbuild_publish_client_operation_v2(operation,start_day,end_day,'{}'::uuid[],
        jsonb_build_array(jsonb_build_object('receipt_id',invoice,'image_base64',invalid_image)),'Finishing');
      raise exception 'Invalid PNG data was published';
    exception when invalid_parameter_value then null;
    end;
  end loop;
  assert not exists (select 1 from public.sbuild_client_operation_lines(project,start_day,end_day) line
    where line.operation_id = operation);

  assert public.sbuild_publish_client_operation_v2(operation,start_day,end_day,'{}'::uuid[],
    jsonb_build_array(jsonb_build_object('receipt_id',invoice,
      'image_base64',current_setting('test.receipt.metadata_png'))),'Finishing');
  assert exists (select 1 from public.sbuild_client_operation_documents(project,start_day,end_day) document
    where document.operation_id = operation and document.document_type = 'invoice'
      and decode(document.image_base64,'base64') = clean);
end;
$$;

reset role;
do $$ begin
  assert (select reviewed_png from sbuild_private.client_operation_receipts
    where receipt_id = '00000000-0000-4000-8000-000000009794') = decode(current_setting('test.receipt.clean_png'),'base64');
  assert (select reviewed_png from sbuild_private.client_operation_receipts
    where receipt_id = '00000000-0000-4000-8000-000000009731') = decode(current_setting('test.receipt.metadata_png'),'base64');
  assert (select receipt_path from public.sbuild_expenses where id = '00000000-0000-4000-8000-000000009794')
    = '00000000-0000-4000-8000-000000009701/private-invoice.jpg';
end $$;
rollback;
