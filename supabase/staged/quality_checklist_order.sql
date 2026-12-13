-- Ordered templates opt in when creating an unchecked draft. Existing checklists keep their behavior.
begin;

alter table public.sbuild_quality_checklists add column ordered_steps boolean not null default false;
grant select (ordered_steps),insert (ordered_steps) on public.sbuild_quality_checklists to authenticated;

create function sbuild_private.enforce_quality_checklist_order()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  first_open bigint;
  last_done bigint;
begin
  if tg_op = 'UPDATE' and new.ordered_steps is distinct from old.ordered_steps then
    raise check_violation using message = 'The checklist order rule is fixed at registration';
  end if;
  if not new.ordered_steps then return new; end if;

  -- The earlier checklist review trigger validates the item array and freezes its definition.
  select min(step.position) filter (where step.item->'done' = 'false'::jsonb),
    max(step.position) filter (where step.item->'done' = 'true'::jsonb)
  into first_open,last_done
  from jsonb_array_elements(new.items) with ordinality step(item,position);
  if tg_op = 'INSERT' and (new.status is distinct from 'draft' or last_done is not null) then
    raise check_violation using message = 'An ordered checklist must start as an unchecked draft';
  end if;
  if last_done > first_open then
    raise check_violation using message = 'Complete earlier checklist steps before marking later steps done';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_quality_checklist_order() from public,anon,authenticated;
create trigger zz_enforce_quality_checklist_order before insert or update of ordered_steps,items
  on public.sbuild_quality_checklists for each row execute function sbuild_private.enforce_quality_checklist_order();

notify pgrst, 'reload schema';
commit;
