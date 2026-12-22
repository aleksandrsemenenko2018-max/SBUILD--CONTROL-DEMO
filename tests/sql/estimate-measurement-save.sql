-- Session 1 commits a new measurement, deliberately discarding the RPC response.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020010',true);
do $$
declare
  p constant uuid := '00000000-0000-4000-8000-000000020001';
  d constant uuid := '00000000-0000-4000-8000-000000020021';
  legacy constant jsonb := '[{"label":"Legacy","quantity":2,"unit":"м","kind":"work","roomLabel":"R1","roomSource":"Room: R1"}]';
  mark constant jsonb := '{
    "label":"A","kind":"work","unit":"м.п.","quantity":6,"page":1,
    "source":"graphic-plan.pdf · M1.1","roomLabel":"R1","roomSource":"Room: R1",
    "measurement":{
      "schema":1,"id":"M1.1","page":1,"unit":"м.п.","verified":true,
      "pdfSha256":"ef15d807d1e095ab79d0d63a4703b5232a0772d42b5caf1d1e179a0175011271",
      "points":[[40,160],[160,160]],"scale":{"points":[[40,200],[140,200]],"metres":5},
      "depthMetres":null,"review":{"label":"A","kind":"work","unit":"м.п.","quantity":6},
      "binding":{"projectId":"00000000-0000-4000-8000-000000020001","importId":"00000000-0000-4000-8000-000000020021","version":2,"row":2},
      "document":{"pdfId":"00000000-0000-4000-8000-000000020005","projectId":"00000000-0000-4000-8000-000000020001","roomId":"00000000-0000-4000-8000-000000020004"}
    }
  }';
begin
  perform public.sbuild_save_estimate_import(p,d,gen_random_uuid(),0,'Previous version',legacy);
  perform public.sbuild_save_estimate_import(p,d,'00000000-0000-4000-8000-000000020022',1,'Measured',legacy||mark);
end $$;
commit;
