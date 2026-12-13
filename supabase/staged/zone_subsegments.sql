-- Retain the existing typed-zone migration and extend it with optional segment children.
begin;

alter table public.sbuild_zones drop constraint sbuild_zones_typed_shape;
alter table public.sbuild_zones add constraint sbuild_zones_typed_shape check (
  kind is null or (
    name is not null and char_length(name) between 1 and 120
    and (
      (kind = 'floor' and parent_id is null)
      or (kind = 'room' and parent_id is not null)
      or (kind = 'segment' and parent_id is not null and name collate "C" ~ '^[A-G]$')
      or (kind = 'subsegment' and parent_id is not null and name collate "C" ~ '^[A-G][1-3]$')
    )
  )
);

create unique index sbuild_zones_parent_subsegment_name_idx
  on public.sbuild_zones (parent_id,name) where kind = 'subsegment';

-- A foreign key (rather than a child lookup on parent rename) keeps the path
-- valid even when a new child and a parent rename are attempted concurrently.
alter table public.sbuild_zones
  add column parent_segment_name text generated always as (
    case when kind = 'subsegment' then left(name,1) end
  ) stored;
alter table public.sbuild_zones add constraint sbuild_zones_segment_reference
  unique(id,project_id,name);
alter table public.sbuild_zones add constraint sbuild_zones_subsegment_parent
  foreign key(parent_id,project_id,parent_segment_name)
  references public.sbuild_zones(id,project_id,name);

create or replace function sbuild_private.enforce_typed_zone()
returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.kind is not null or old.kind is not null)
      and row(new.id, new.project_id, new.kind, new.parent_id) is distinct from
          row(old.id, old.project_id, old.kind, old.parent_id) then
    raise check_violation using message = 'A typed zone cannot be moved or reclassified';
  end if;
  if new.kind is null then return new; end if;

  new.name := btrim(new.name);
  if new.kind in ('segment','subsegment') then new.name := upper(new.name); end if;

  if new.kind in ('room','segment','subsegment') and not exists (
    select 1 from public.sbuild_zones parent
    where parent.id = new.parent_id and parent.project_id = new.project_id
      and parent.kind = case new.kind when 'room' then 'floor' when 'segment' then 'room' else 'segment' end
      and (new.kind <> 'subsegment' or parent.name = left(new.name,1))
  ) then
    raise check_violation using message = 'The parent type and project must match the zone hierarchy';
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
commit;
