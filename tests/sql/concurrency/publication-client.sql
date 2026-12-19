begin;
select pg_sleep(greatest(0,extract(epoch from (:'start_at'::timestamptz - clock_timestamp()))));
set local role authenticated;
select set_config('request.jwt.claim.sub',
  case when :'client_id'::integer % 2 = 1 then '00000000-0000-4000-8000-000000000911'
    else '00000000-0000-4000-8000-000000008503' end,true);

with period as (
  select timezone('Europe/Kyiv', reviewed_at)::date as end_day
  from public.sbuild_client_operations_for_review('00000000-0000-4000-8000-000000008501')
  where operation_id = '00000000-0000-4000-8000-000000008530'
)
insert into sbuild_private.publication_fixture_attempts(client_id, period_start, period_end, accepted)
select :'client_id'::integer, end_day - (4 + 2 * (:'client_id'::integer % 2)), end_day,
  public.sbuild_publish_client_operation('00000000-0000-4000-8000-000000008530',
    end_day - (4 + 2 * (:'client_id'::integer % 2)), end_day)
from period;
commit;
