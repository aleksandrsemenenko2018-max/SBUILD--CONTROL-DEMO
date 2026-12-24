-- Seed a pre-migration publication and financially cleared new operations in the disposable fixture.
begin;
do $$ begin
  if current_database() <> 'sbuild_client_operations_test'
    or to_regclass('sbuild_private.client_operation_dimensions') is not null then
    raise exception 'Use the disposable client operations database before applying dimensions';
  end if;
end $$;
insert into public.sbuild_projects(id,name,status) values
 ('00000000-0000-4000-8000-000000009701','Dimension test project','active'),
 ('00000000-0000-4000-8000-000000009702','Other publication project','active');
insert into public.sbuild_zones(id,project_id,parent_id,kind,name) values
 ('00000000-0000-4000-8000-000000009711','00000000-0000-4000-8000-000000009701',null,'floor','Floor 1'),
 ('00000000-0000-4000-8000-000000009712','00000000-0000-4000-8000-000000009701',null,'floor','Floor 2'),
 ('00000000-0000-4000-8000-000000009715','00000000-0000-4000-8000-000000009701',null,null,'Floor 8 / Room 3'),
 ('00000000-0000-4000-8000-000000009716','00000000-0000-4000-8000-000000009702',null,'floor','Foreign floor');
insert into public.sbuild_zones(id,project_id,parent_id,kind,name) values
 ('00000000-0000-4000-8000-000000009713','00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000009711','room','Room 3'),
 ('00000000-0000-4000-8000-000000009714','00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000009712','room','Room 3');
insert into public.sbuild_zones(id,project_id,parent_id,kind,name) values
 ('00000000-0000-4000-8000-000000009717','00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000009713','segment','B');
insert into sbuild_private.client_operation_cutovers(project_id,start_day,enabled_by)
select id,'2025-12-29','00000000-0000-4000-8000-000000000911'
from public.sbuild_projects where id in ('00000000-0000-4000-8000-000000009701','00000000-0000-4000-8000-000000009702');
insert into sbuild_private.client_operations(id,project_id,zone_id,label,quantity,unit,subtotal,closed_by,reviewed_by,reviewed_at)
select fixture.id,zone.project_id,zone.id,fixture.label,1,'шт',fixture.subtotal,
  '00000000-0000-4000-8000-000000000911','00000000-0000-4000-8000-000000000912','2026-01-06 12:00:00+02'
from (values
 ('00000000-0000-4000-8000-000000009721'::uuid,'00000000-0000-4000-8000-000000009713'::uuid,'Historic row',1100),
 ('00000000-0000-4000-8000-000000009722','00000000-0000-4000-8000-000000009717','First floor work',2200),
 ('00000000-0000-4000-8000-000000009723','00000000-0000-4000-8000-000000009714','Second floor work',3300),
 ('00000000-0000-4000-8000-000000009724','00000000-0000-4000-8000-000000009715','Legacy zone work',4400),
 ('00000000-0000-4000-8000-000000009725','00000000-0000-4000-8000-000000009716','Foreign project work',5500)
) fixture(id,zone_id,label,subtotal) join public.sbuild_zones zone on zone.id = fixture.zone_id;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
select public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000009721','2026-01-01','2026-01-07');
commit;
