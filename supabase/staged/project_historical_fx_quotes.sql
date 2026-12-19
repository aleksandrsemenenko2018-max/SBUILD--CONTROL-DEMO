-- Manually verified historical quotes only. No provider use or balance changes.
begin;
create table sbuild_private.project_historical_fx_quotes (
 operation_id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 currency text not null check(currency in ('USD','EUR','PLN')),
 effective_on date not null check(isfinite(effective_on)),
 revision integer not null check(revision>0),
 uah_per_unit numeric not null check(uah_per_unit>0 and uah_per_unit<=1000000 and uah_per_unit=round(uah_per_unit,8)),
 source_label text not null check(char_length(source_label) between 1 and 120 and source_label !~ '[[:cntrl:]@]'),
 recorded_by uuid not null references public.sbuild_profiles(user_id),
 recorded_at timestamptz not null default statement_timestamp(),
 unique(project_id,currency,effective_on,revision)
);
alter table sbuild_private.project_historical_fx_quotes enable row level security;
revoke all on sbuild_private.project_historical_fx_quotes from public,anon,authenticated,service_role;

create function public.sbuild_record_project_fx_quote(
 p_operation_id uuid,p_project_id uuid,p_currency text,p_effective_on date,p_expected_revision integer,
 p_uah_per_unit numeric,p_source_label text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 label_value text := btrim(p_source_label,E' \t\n\r');
 saved sbuild_private.project_historical_fx_quotes%rowtype;
 latest integer;
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true
   or not exists(select 1 from public.sbuild_projects p where p.id=p_project_id) then raise insufficient_privilege; end if;
 if p_operation_id is null or p_currency is null or p_currency not in ('USD','EUR','PLN')
   or p_effective_on is null or not isfinite(p_effective_on) or p_expected_revision is null
   or p_expected_revision not between 0 and 2147483646 or p_uah_per_unit is null
   or p_uah_per_unit not between 0.00000001 and 1000000 or p_uah_per_unit<>round(p_uah_per_unit,8)
   or label_value is null or char_length(label_value) not between 1 and 120 or label_value ~ '[[:cntrl:]@]'
 then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:fx-quote:'||p_project_id||':'||p_currency||':'||(p_effective_on-date '2000-01-01'),0));
 select * into saved from sbuild_private.project_historical_fx_quotes where operation_id=p_operation_id;
 if found then
   if (saved.project_id,saved.currency,saved.effective_on,saved.revision-1,saved.uah_per_unit,saved.source_label,saved.recorded_by)
     is distinct from (p_project_id,p_currency,p_effective_on,p_expected_revision,p_uah_per_unit,label_value,actor)
   then raise unique_violation; end if;
   return saved.revision;
 end if;
 select coalesce(max(q.revision),0) into latest from sbuild_private.project_historical_fx_quotes q
 where q.project_id=p_project_id and q.currency=p_currency and q.effective_on=p_effective_on;
 if latest<>p_expected_revision then raise serialization_failure; end if;
 insert into sbuild_private.project_historical_fx_quotes
 (operation_id,project_id,currency,effective_on,revision,uah_per_unit,source_label,recorded_by)
 values(p_operation_id,p_project_id,p_currency,p_effective_on,latest+1,trim_scale(p_uah_per_unit),label_value,actor);
 return latest+1;
end;
$$;

create function public.sbuild_project_fx_quote_history(
 p_project_id uuid,p_currency text,p_effective_on date,p_limit integer default 30,p_before_revision integer default null
) returns table(operation_id uuid,project_id uuid,currency text,quote_currency text,effective_on date,revision integer,
  uah_per_unit text,source_label text,recorded_by uuid,recorded_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_currency is null or p_currency not in ('USD','EUR','PLN') or p_effective_on is null or not isfinite(p_effective_on)
  or p_limit is null or p_limit not between 1 and 100 or p_before_revision<1 then raise invalid_parameter_value; end if;
 return query select q.operation_id,q.project_id,q.currency,'UAH'::text,q.effective_on,q.revision,
   q.uah_per_unit::text,q.source_label,q.recorded_by,q.recorded_at
 from sbuild_private.project_historical_fx_quotes q
 where q.project_id=p_project_id and q.currency=p_currency and q.effective_on=p_effective_on
   and (p_before_revision is null or q.revision<p_before_revision)
 order by q.revision desc limit p_limit;
end;
$$;
revoke execute on function public.sbuild_record_project_fx_quote(uuid,uuid,text,date,integer,numeric,text),
 public.sbuild_project_fx_quote_history(uuid,text,date,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_record_project_fx_quote(uuid,uuid,text,date,integer,numeric,text),
 public.sbuild_project_fx_quote_history(uuid,text,date,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
