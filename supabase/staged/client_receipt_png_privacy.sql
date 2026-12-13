-- Apply after client_operation_project_scope.sql. Original private Storage objects are untouched.
begin;

do $$ begin
  if to_regprocedure('public.sbuild_client_operation_receipts(uuid,date,date)') is null
    or to_regprocedure('public.sbuild_client_operation_documents(uuid,date,date)') is null then
    raise exception 'Stage both published receipt APIs before installing PNG privacy filtering';
  end if;
end $$;

create function sbuild_private.sanitize_published_receipt_png(source_png bytea)
returns bytea language plpgsql immutable strict security invoker set search_path = '' as $$
declare
  png_signature constant bytea := decode('89504e470d0a1a0a','hex');
  result bytea := png_signature;
  total integer := octet_length(source_png);
  cursor_offset integer := 8;
  chunk_count integer := 0;
  chunk_size bigint;
  chunk_type text;
  next_offset integer;
  saw_image_data boolean := false;
  image_data_ended boolean := false;
  image_data_bytes integer := 0;
  keep_chunk boolean;
begin
  if total not between 57 and 524288 or substring(source_png from 1 for 8) <> png_signature then
    raise invalid_parameter_value using message = 'A bounded PNG raster is required';
  end if;

  while cursor_offset < total loop
    chunk_count := chunk_count + 1;
    if chunk_count > 256 or total-cursor_offset < 12 then
      raise invalid_parameter_value using message = 'Too many PNG chunks or incomplete PNG data';
    end if;
    chunk_size := get_byte(source_png,cursor_offset)::bigint * 16777216
      + get_byte(source_png,cursor_offset+1) * 65536
      + get_byte(source_png,cursor_offset+2) * 256 + get_byte(source_png,cursor_offset+3);
    if chunk_size > total-cursor_offset-12 then
      raise invalid_parameter_value using message = 'Invalid PNG chunk size';
    end if;
    next_offset := cursor_offset+12+chunk_size::integer;
    chunk_type := encode(substring(source_png from cursor_offset+5 for 4),'escape');
    if (chunk_type collate "C") !~ '^[A-Za-z]{2}[A-Z][A-Za-z]$'
      or (chunk_count = 1) <> (chunk_type = 'IHDR') then
      raise invalid_parameter_value using message = 'Invalid PNG chunk structure';
    end if;

    if chunk_type = 'IHDR' then
      if chunk_size <> 13
        or get_byte(source_png,16) <> 0 or get_byte(source_png,17) <> 0
        or get_byte(source_png,20) <> 0 or get_byte(source_png,21) <> 0
        or (get_byte(source_png,18) * 256 + get_byte(source_png,19)) not between 1 and 1600
        or (get_byte(source_png,22) * 256 + get_byte(source_png,23)) not between 1 and 1600 then
        raise invalid_parameter_value using message = 'A PNG raster up to 1600 × 1600 is required';
      end if;
    end if;

    -- Preserve compressed image data and the chunks needed for static raster rendering.
    -- Reject ICC profile and animation chunks rather than silently changing their appearance.
    if chunk_type in ('iCCP','acTL','fcTL','fdAT')
      or ((left(chunk_type,1) collate "C") ~ '^[A-Z]$' and chunk_type not in ('IHDR','PLTE','IDAT','IEND')) then
      raise invalid_parameter_value using message = 'Use a static PNG without a custom color profile';
    end if;
    keep_chunk := case chunk_type
      when 'IHDR' then true
      when 'PLTE' then chunk_size between 3 and 768 and chunk_size % 3 = 0
      when 'IDAT' then true
      when 'IEND' then true
      when 'tRNS' then chunk_size between 1 and 256
      when 'gAMA' then chunk_size = 4
      when 'cHRM' then chunk_size = 32
      when 'sRGB' then chunk_size = 1
      when 'sBIT' then chunk_size between 1 and 4
      when 'bKGD' then chunk_size in (1,2,6)
      when 'cICP' then chunk_size = 4
      else false
    end;
    if not keep_chunk and chunk_type in ('PLTE','tRNS','gAMA','cHRM','sRGB','sBIT','bKGD','cICP') then
      raise invalid_parameter_value using message = 'Invalid PNG raster attributes';
    end if;

    if chunk_type = 'IDAT' then
      if image_data_ended then
        raise invalid_parameter_value using message = 'PNG image data must be contiguous';
      end if;
      saw_image_data := true;
      image_data_bytes := image_data_bytes+chunk_size::integer;
    elsif saw_image_data then
      image_data_ended := true;
    end if;

    if chunk_type = 'IEND' then
      if chunk_size <> 0 or next_offset <> total or image_data_bytes = 0
        or substring(source_png from cursor_offset+1 for 12) <> decode('0000000049454e44ae426082','hex') then
        raise invalid_parameter_value using message = 'A complete PNG raster with no trailing data is required';
      end if;
      return result || substring(source_png from cursor_offset+1 for 12);
    end if;

    if keep_chunk then
      result := result || substring(source_png from cursor_offset+1 for chunk_size::integer+12);
    end if;
    cursor_offset := next_offset;
  end loop;
  raise invalid_parameter_value using message = 'The PNG raster has no end marker';
end;
$$;
revoke execute on function sbuild_private.sanitize_published_receipt_png(bytea)
  from public, anon, authenticated, service_role;

create function sbuild_private.sanitize_new_publication_receipt()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.reviewed_png := sbuild_private.sanitize_published_receipt_png(new.reviewed_png);
  return new;
end;
$$;
revoke execute on function sbuild_private.sanitize_new_publication_receipt()
  from public, anon, authenticated, service_role;
create trigger sanitize_new_publication_receipt before insert on sbuild_private.client_operation_receipts
for each row execute function sbuild_private.sanitize_new_publication_receipt();

-- Sanitize on read too so historical publications cannot export old metadata.
-- CREATE OR REPLACE preserves the existing RPC ACLs.
create or replace function public.sbuild_client_operation_receipts(project uuid, start_day date, end_day date)
returns table(operation_id uuid, receipt_date date, image_base64 text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read reviewed publication receipts';
  end if;
  return query
    select r.operation_id, r.receipt_date, replace(encode(sbuild_private.sanitize_published_receipt_png(r.reviewed_png), 'base64'), chr(10),'')
    from sbuild_private.client_operation_receipts r
    join sbuild_private.client_operation_publications p on p.operation_id = r.operation_id
    join sbuild_private.client_operations o on o.id = p.operation_id
    where o.project_id = project and p.period_start = start_day and p.period_end = end_day
    order by r.receipt_date, r.receipt_id;
end;
$$;

create or replace function public.sbuild_client_operation_documents(project uuid,start_day date,end_day date)
returns table(operation_id uuid,receipt_date date,image_base64 text,document_type text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read published documents';
  end if;
  return query
    select receipt.operation_id,receipt.receipt_date,replace(encode(sbuild_private.sanitize_published_receipt_png(receipt.reviewed_png),'base64'),chr(10),''),
      coalesce(receipt.document_type,'receipt')
    from sbuild_private.client_operation_receipts receipt
    join sbuild_private.client_operation_publications pub on pub.operation_id = receipt.operation_id
    join sbuild_private.client_operations operation on operation.id = pub.operation_id
    where operation.project_id = project and pub.period_start = start_day and pub.period_end = end_day
    order by receipt.receipt_date,receipt.receipt_id;
end;
$$;

notify pgrst, 'reload schema';
commit;
