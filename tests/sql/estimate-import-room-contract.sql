begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020010',true);
do $body$ declare
 p constant uuid := '00000000-0000-4000-8000-000000020001';
 draft constant uuid := '00000000-0000-4000-8000-000000020021';
 save_id constant uuid := '00000000-0000-4000-8000-000000020022';
 approval_id constant uuid := '00000000-0000-4000-8000-000000020023';
 rows constant jsonb := '[{"label":"Ґрунтування","unit":"м²","quantity":12.5,"kind":"work","roomLabel":"Кімната Б","roomSource":"Приміщення: Кімната Б"}]';
 saved jsonb;
begin
 saved := public.sbuild_save_estimate_import(p,draft,save_id,0,'Тест із приміщенням',rows);
 assert saved->>'version'='1';
 assert public.sbuild_get_estimate_import(p,draft,1)->'rows'=rows;
 assert public.sbuild_approve_estimate_import_version(approval_id,p,draft,1)=approval_id;
 assert (select count(*) from public.sbuild_estimate_import_version_approvals a where a.operation_id=approval_id)=1;
end $body$;
reset role;
rollback;
