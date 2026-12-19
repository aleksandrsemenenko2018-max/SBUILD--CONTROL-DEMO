begin;
insert into sbuild_mixed_load.scenarios (level,client_no)
select :level, client_no from generate_series(0,:level - 1) client_no;

insert into public.sbuild_projects (id,name)
select project_id,'Synthetic load site' from sbuild_mixed_load.scenarios where level = :level;

insert into public.sbuild_zones (id,project_id,name)
select zone_id,project_id,'Plant room' from sbuild_mixed_load.scenarios where level = :level;

insert into public.sbuild_profiles (user_id,full_name,role,active)
select actor.id,actor.role,actor.role,true
from sbuild_mixed_load.scenarios s
cross join lateral (values (s.worker_id,'worker'),(s.foreman_id,'foreman'),
  (s.accountant_id,'accountant'),(s.owner_id,'owner')) actor(id,role)
where s.level = :level;

insert into public.sbuild_project_members (project_id,user_id)
select project_id, actor.user_id
from sbuild_mixed_load.scenarios s
cross join lateral (values (s.worker_id),(s.foreman_id),(s.accountant_id)) actor(user_id)
where s.level = :level;
commit;
