-- Stable named operations attach to an approved scoped estimate row, not a text match.
begin;
create table sbuild_private.estimate_operation_definitions (
 operation_key text primary key, unit text not null, label text not null
);
insert into sbuild_private.estimate_operation_definitions values
 ('plaster.substrate','м²','Підготовка основи під штукатурку'),
 ('plaster.coat','м²','Нанесення штукатурного шару'),
 ('drywall.frame','м.п.','Монтаж каркаса ГКЛ'),
 ('drywall.cladding','м²','Обшивка каркаса листами ГКЛ'),
 ('plumbing.pipes','м.п.','Монтаж ділянки трубопроводу'),
 ('plumbing.fixtures','шт','Монтаж сантехнічних приладів'),
 ('roofing.membrane','м²','Укладання покрівельної мембрани'),
 ('roofing.cover','м²','Монтаж покрівельного покриття'),
 ('painting.primer','м²','Ґрунтування поверхні під фарбування'),
 ('painting.coat','м²','Фарбування поверхні'),
 ('tiling.layout','м²','Облицювання поверхні плиткою'),
 ('tiling.joints','м²','Заповнення плиткових швів'),
 ('concrete.forms','м²','Монтаж опалубки'),
 ('concrete.placement','м³','Укладання бетонної суміші'),
 ('masonry.walls','м³','Мурування стін'),
 ('masonry.partitions','м²','Мурування перегородок'),
 ('flooring.screed','м²','Улаштування стяжки'),
 ('flooring.finish','м²','Монтаж підлогового покриття'),
 ('facade.insulation','м²','Монтаж фасадного утеплювача'),
 ('facade.reinforced-layer','м²','Улаштування армованого фасадного шару'),
 ('waterproofing.coat','м²','Нанесення гідроізоляційного шару'),
 ('waterproofing.junctions','м.п.','Гідроізоляція стиків та примикань'),
 ('general.dismantling','м²','Демонтаж визначеної конструкції'),
 ('general.preparation','м²','Підготовка зони виконання робіт'),
 ('electrical.breaker-count.devices','шт','Облік автоматів за штуками або полюсами · За штуками'),
 ('electrical.breaker-count.poles','полюс','Облік автоматів за штуками або полюсами · За полюсами'),
 ('electrical.panel-enclosure','шт','Встановлення корпусу щита'),
 ('electrical.panel-labeling','шт','Маркування груп щита'),
 ('electrical.panel-handover','комплект','Комплект документів і перевірок щита');
create table sbuild_private.estimate_operation_links (
 estimate_item_id uuid primary key references public.sbuild_estimate_items(id),
 operation_key text not null references sbuild_private.estimate_operation_definitions(operation_key),
 linked_by uuid not null references public.sbuild_profiles(user_id),
 linked_at timestamptz not null default statement_timestamp()
);
alter table sbuild_private.estimate_operation_definitions enable row level security;
alter table sbuild_private.estimate_operation_links enable row level security;
revoke all on sbuild_private.estimate_operation_definitions,sbuild_private.estimate_operation_links
 from public,anon,authenticated,service_role;

create function public.sbuild_link_estimate_operation(p_project_id uuid,p_estimate_item_id uuid,p_operation_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); item public.sbuild_estimate_items%rowtype; prior text;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 select * into item from public.sbuild_estimate_items
 where id=p_estimate_item_id and project_id=p_project_id and status::text='approved'
  and catalog_id is not null for no key update;
 if not found then raise check_violation using message='Виберіть погоджену позицію з каталогу'; end if;
 if not exists (select 1 from sbuild_private.estimate_operation_definitions k
   where k.operation_key=p_operation_key and k.unit=item.unit) then
   raise check_violation using message='Одиниця операції має збігатися з позицією кошторису';
 end if;
 select operation_key into prior from sbuild_private.estimate_operation_links where estimate_item_id=p_estimate_item_id;
 if found then
   if prior<>p_operation_key then raise check_violation using message='До позиції вже прив’язано іншу операцію'; end if;
   return p_estimate_item_id;
 end if;
 if exists (select 1 from public.sbuild_work_reports where estimate_item_id=p_estimate_item_id) then
   raise check_violation using message='Спочатку узгодьте вже подані звіти за цією позицією';
 end if;
 insert into sbuild_private.estimate_operation_links(estimate_item_id,operation_key,linked_by)
 values (p_estimate_item_id,p_operation_key,actor) on conflict do nothing;
 select operation_key into strict prior from sbuild_private.estimate_operation_links where estimate_item_id=p_estimate_item_id;
 if prior<>p_operation_key then raise check_violation using message='До позиції вже прив’язано іншу операцію'; end if;
 return p_estimate_item_id;
end $$;

create function public.sbuild_list_estimate_operations(p_project_id uuid,p_zone_id uuid)
returns table(estimate_item_id uuid,operation_key text,operation_label text)
language sql stable security definer set search_path='' as $$
 select e.id,d.operation_key,d.label from public.sbuild_estimate_items e
 join sbuild_private.estimate_operation_links l on l.estimate_item_id=e.id
 join sbuild_private.estimate_operation_definitions d on d.operation_key=l.operation_key and d.unit=e.unit
 where (select auth.uid()) is not null and sbuild_private.can_access_project(p_project_id) is true
   and e.project_id=p_project_id and e.zone_id is not distinct from p_zone_id
   and e.status::text='approved' and e.catalog_id is not null
 order by e.id
$$;

-- Preserve the unit and catalog identity even before the first report references the row.
create function sbuild_private.protect_estimate_operation_identity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (new.project_id,new.zone_id,new.catalog_id,new.unit) is distinct from
    (old.project_id,old.zone_id,old.catalog_id,old.unit)
    and exists(select 1 from sbuild_private.estimate_operation_links where estimate_item_id=old.id) then
   raise check_violation using message='Ідентичність прив’язаної операції змінювати не можна';
 end if;
 return new;
end $$;
create trigger protect_estimate_operation_identity before update of project_id,zone_id,catalog_id,unit
on public.sbuild_estimate_items for each row execute function sbuild_private.protect_estimate_operation_identity();
revoke execute on function sbuild_private.protect_estimate_operation_identity(),
 public.sbuild_link_estimate_operation(uuid,uuid,text),public.sbuild_list_estimate_operations(uuid,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_link_estimate_operation(uuid,uuid,text),
 public.sbuild_list_estimate_operations(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
