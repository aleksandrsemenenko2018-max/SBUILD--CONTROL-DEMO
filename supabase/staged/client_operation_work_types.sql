-- Optional, explicit client-facing work type for newly issued operation lines.
begin;

create table sbuild_private.client_operation_work_types (
  operation_id uuid primary key references sbuild_private.client_operation_publications(operation_id),
  work_type text not null check (char_length(work_type) between 1 and 120)
);
alter table sbuild_private.client_operation_work_types enable row level security;
revoke all on sbuild_private.client_operation_work_types from public,anon,authenticated,service_role;

create function public.sbuild_publish_client_operation_v2(
  operation uuid,start_day date,end_day date,charge_ids uuid[],p_receipts jsonb,p_work_type text default null
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  label text := nullif(btrim(p_work_type,E' \n\r\t'),'');
  target_project uuid;
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then
    raise insufficient_privilege using message = 'An owner must publish the operation';
  end if;
  select target.project_id into target_project from sbuild_private.client_operations target where target.id = operation;
  if not found or sbuild_private.can_access_project(target_project) is distinct from true then
    raise insufficient_privilege using message = 'The publication project is unavailable';
  end if;
  if label is not null and (char_length(label) > 120 or label collate "C" ~ '[[:cntrl:]]') then
    raise invalid_parameter_value using message = 'Provide a client-facing work type of at most 120 characters on one line';
  end if;

  if not public.sbuild_publish_client_operation(operation,start_day,end_day,charge_ids,p_receipts) then
    return false;
  end if;
  if label is not null then
    insert into sbuild_private.client_operation_work_types(operation_id,work_type) values (operation,label);
  end if;
  return true;
end;
$$;

create function public.sbuild_client_operation_work_types(project uuid,start_day date,end_day date)
returns table(operation_id uuid,work_type text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
    or sbuild_private.can_access_project(project) is distinct from true then
    raise insufficient_privilege using message = 'An owner with project access must read published work types';
  end if;
  return query
    select pub.operation_id,typed.work_type
    from sbuild_private.client_operation_publications pub
    join sbuild_private.client_operations target on target.id = pub.operation_id
    left join sbuild_private.client_operation_work_types typed on typed.operation_id = pub.operation_id
    where target.project_id = project and pub.period_start = start_day and pub.period_end = end_day
    order by pub.operation_id;
end;
$$;

revoke execute on function public.sbuild_publish_client_operation_v2(uuid,date,date,uuid[],jsonb,text),
  public.sbuild_client_operation_work_types(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_publish_client_operation_v2(uuid,date,date,uuid[],jsonb,text),
  public.sbuild_client_operation_work_types(uuid,date,date) to authenticated;

notify pgrst, 'reload schema';
commit;
