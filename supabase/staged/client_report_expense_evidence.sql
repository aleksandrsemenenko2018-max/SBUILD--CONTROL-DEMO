-- Prospective evidence-only membership and one-to-one owner confirmation.
-- Apply after client_report_identity_context.sql and client_operation_attachments.sql.
begin;
create table sbuild_private.client_report_issue_evidence_members (
  project_id uuid not null,
  report_id uuid not null,
  kind text not null check (kind in ('charge','receipt')),
  source_id uuid not null,
  charge_cents bigint,
  receipt_path text,
  primary key (report_id,kind,source_id),
  foreign key (project_id,report_id) references sbuild_private.client_report_issues(project_id,id),
  check ((kind='charge' and charge_cents is not null and receipt_path is null)
      or (kind='receipt' and charge_cents is null and receipt_path is not null))
);
create table sbuild_private.client_report_expense_evidence (
  operation_id uuid primary key,
  project_id uuid not null,
  report_id uuid not null,
  charge_id uuid not null unique,
  expense_id uuid not null unique,
  source_version text not null,
  actual_cents bigint not null check (actual_cents between 1 and 9007199254740991),
  actual_currency text not null check (actual_currency in ('UAH','USD','EUR','PLN')),
  client_charge_cents bigint not null,
  no_receipt_reason text,
  approved_by uuid not null references public.sbuild_profiles(user_id),
  approved_at timestamptz not null default statement_timestamp(),
  foreign key (project_id,report_id) references sbuild_private.client_report_issues(project_id,id),
  check (no_receipt_reason is null or char_length(btrim(no_receipt_reason)) between 1 and 500)
);
alter table sbuild_private.client_report_issue_evidence_members enable row level security;
alter table sbuild_private.client_report_expense_evidence enable row level security;
revoke all on sbuild_private.client_report_issue_evidence_members,sbuild_private.client_report_expense_evidence
from public,anon,authenticated,service_role;
create trigger immutable_client_report_issue_evidence_members before update or delete
  on sbuild_private.client_report_issue_evidence_members for each row
  execute function sbuild_private.reject_client_report_identity_change();
create trigger immutable_client_report_expense_evidence before update or delete
  on sbuild_private.client_report_expense_evidence for each row
  execute function sbuild_private.reject_client_report_identity_change();

create function sbuild_private.capture_client_report_issue_evidence()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Snapshot actual visible publication membership, not date-based identity or a clock approximation.
  insert into sbuild_private.client_report_issue_evidence_members
    (project_id,report_id,kind,source_id,charge_cents,receipt_path)
  select new.project_id,new.id,line.kind,line.source_id,line.charge_cents,line.receipt_path
  from sbuild_private.client_operation_publications p
  join sbuild_private.client_operations o on o.id=p.operation_id and o.project_id=new.project_id
  cross join lateral (
    select 'charge'::text,c.charge_id,c.subtotal,null::text
      from sbuild_private.client_operation_charges c where c.operation_id=p.operation_id
    union all
    select 'receipt'::text,r.receipt_id,null::bigint,r.source_path
      from sbuild_private.client_operation_receipts r where r.operation_id=p.operation_id
  ) line(kind,source_id,charge_cents,receipt_path)
  where (p.period_start,p.period_end)=(new.period_start,new.period_end);
  return null;
end
$$;
revoke all on function sbuild_private.capture_client_report_issue_evidence() from public,anon,authenticated,service_role;
create trigger capture_client_report_issue_evidence after insert on sbuild_private.client_report_issues
  for each row execute function sbuild_private.capture_client_report_issue_evidence();

create function sbuild_private.client_report_expense_evidence_context(p_project_id uuid,p_report_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare charges jsonb; expenses jsonb; approved jsonb;
begin
  if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only a project owner may review expense evidence';
  end if;
  if not exists (select 1 from sbuild_private.client_report_issues i
      where (i.project_id,i.id)=(p_project_id,p_report_id))
    or exists (select 1 from sbuild_private.client_report_issue_cancellations k
      where (k.project_id,k.report_id)=(p_project_id,p_report_id)) then
    return jsonb_build_object('projectId',p_project_id,'reportId',p_report_id,'status','unavailable');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('chargeId',m.source_id,'description',c.description,
    'chargeCents',m.charge_cents::text) order by c.description,m.source_id),'[]'::jsonb) into charges
  from sbuild_private.client_report_issue_evidence_members m
  join sbuild_private.client_operation_charges c on c.charge_id=m.source_id
  join public.sbuild_client_report_charges active
    on active.id=m.source_id and active.project_id=p_project_id and active.revoked_at is null
  where (m.project_id,m.report_id,m.kind)=(p_project_id,p_report_id,'charge')
    and not exists(select 1 from sbuild_private.client_report_expense_evidence x where x.charge_id=m.source_id);
  select coalesce(jsonb_agg(to_jsonb(visible) order by visible."incurredOn" desc,visible."expenseId"),'[]'::jsonb)
  into expenses
  from (
    select e.id as "expenseId",e.description,e.incurred_on as "incurredOn",
      jsonb_build_array(e.xmin::text,e.amount,e.incurred_on,e.receipt_path is not null,e.description)::text as "sourceVersion",(e.amount*100)::bigint::text as "actualCents",
      (e.receipt_path is not null) as "hasReceipt"
    from public.sbuild_expenses e
    where e.project_id=p_project_id and e.amount*100 between 1 and 9007199254740991
      and e.amount*100=trunc(e.amount*100)
      and not exists(select 1 from sbuild_private.client_report_expense_evidence x where x.expense_id=e.id)
      and (e.receipt_path is null or exists(
        select 1 from sbuild_private.client_report_issue_evidence_members m
        where (m.project_id,m.report_id,m.kind,m.source_id,m.receipt_path)
          =(p_project_id,p_report_id,'receipt',e.id,e.receipt_path)
      ))
    order by e.incurred_on desc,e.id limit 50
  ) visible;

  select coalesce(jsonb_agg(jsonb_build_object('chargeId',x.charge_id,'expenseId',x.expense_id,
    'actualCents',x.actual_cents::text,'actualCurrency',x.actual_currency,
    'chargeCents',x.client_charge_cents::text,
    'status',case when c.revoked_at is not null or c.id is null or e.id is null or
      jsonb_build_array(e.xmin::text,e.amount,e.incurred_on,e.receipt_path is not null,e.description)::text
        is distinct from x.source_version then 'unavailable' else 'approved' end)
    order by x.approved_at,x.charge_id),'[]'::jsonb)
  into approved from sbuild_private.client_report_expense_evidence x
  left join public.sbuild_client_report_charges c on c.id=x.charge_id and c.project_id=x.project_id
  left join public.sbuild_expenses e on e.id=x.expense_id and e.project_id=x.project_id
  where (x.project_id,x.report_id)=(p_project_id,p_report_id);
  return jsonb_build_object('projectId',p_project_id,'reportId',p_report_id,'status','available',
    'charges',charges,'expenses',expenses,'approved',approved);
end
$$;

create function sbuild_private.confirm_client_report_expense_evidence(
  p_project_id uuid,p_report_id uuid,p_charge_id uuid,p_expense_id uuid,
  p_source_version text,p_actual_currency text,p_no_receipt_reason text,p_operation_id uuid,p_confirm boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
  reviewed record;
  captured record;
  saved sbuild_private.client_report_expense_evidence%rowtype;
begin
  if actor is null or sbuild_private.is_owner() is distinct from true
      or sbuild_private.can_access_project(p_project_id) is distinct from true then
    raise insufficient_privilege using message = 'Only the project owner may confirm expense evidence';
  end if;
  if p_confirm is distinct from true or p_operation_id is null or p_source_version is null
      or p_actual_currency is null or p_actual_currency not in ('UAH','USD','EUR','PLN')
      or (p_no_receipt_reason is not null and char_length(btrim(p_no_receipt_reason)) not between 1 and 500) then
    raise check_violation using message = 'Explicit confirmation and actual source currency are required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sbuild-report-identity:' || p_project_id::text,0));
  if not exists (select 1 from sbuild_private.client_report_issues i
      where (i.project_id,i.id)=(p_project_id,p_report_id))
    or exists (select 1 from sbuild_private.client_report_issue_cancellations k
      where (k.project_id,k.report_id)=(p_project_id,p_report_id)) then
    raise check_violation using message = 'Issued report is unavailable';
  end if;
  select m.charge_cents into captured
  from sbuild_private.client_report_issue_evidence_members m
  join public.sbuild_client_report_charges c
    on c.id=m.source_id and c.project_id=p_project_id and c.revoked_at is null
  where (m.project_id,m.report_id,m.kind,m.source_id)=(p_project_id,p_report_id,'charge',p_charge_id)
  for share of c;
  if not found then raise check_violation using message = 'Select an approved charge from this exact issued report'; end if;
  select e.amount,e.receipt_path,
    jsonb_build_array(e.xmin::text,e.amount,e.incurred_on,e.receipt_path is not null,e.description)::text as source_version
  into reviewed
  from public.sbuild_expenses e where e.id=p_expense_id and e.project_id=p_project_id for share;
  if not found or reviewed.source_version is distinct from p_source_version
      or reviewed.amount is null or not (reviewed.amount*100 between 1 and 9007199254740991)
      or reviewed.amount*100<>trunc(reviewed.amount*100) then
    raise check_violation using message = 'The reviewed expense version is unavailable';
  end if;
  if reviewed.receipt_path is null then
    if p_no_receipt_reason is null then raise check_violation using message = 'Confirm why this expense lacks a receipt'; end if;
  elsif p_no_receipt_reason is not null or not exists (
    select 1 from sbuild_private.client_report_issue_evidence_members m
    where (m.project_id,m.report_id,m.kind,m.source_id,m.receipt_path)
      =(p_project_id,p_report_id,'receipt',p_expense_id,reviewed.receipt_path)
  ) then raise check_violation using message = 'Select an authorized reviewed receipt from this exact issued report'; end if;
  select * into saved from sbuild_private.client_report_expense_evidence x where x.operation_id=p_operation_id;
  if found then
    if (saved.project_id,saved.report_id,saved.charge_id,saved.expense_id,saved.source_version,saved.actual_currency,
        saved.no_receipt_reason,saved.approved_by)
      is distinct from (p_project_id,p_report_id,p_charge_id,p_expense_id,p_source_version,p_actual_currency,
        p_no_receipt_reason,actor) then
      raise unique_violation using message = 'An approval cannot be replayed with other terms';
    end if;
    return saved.operation_id;
  end if;
  insert into sbuild_private.client_report_expense_evidence
    (operation_id,project_id,report_id,charge_id,expense_id,source_version,actual_cents,actual_currency,
     client_charge_cents,no_receipt_reason,approved_by)
  values (p_operation_id,p_project_id,p_report_id,p_charge_id,p_expense_id,p_source_version,
    (reviewed.amount*100)::bigint,p_actual_currency,captured.charge_cents,p_no_receipt_reason,actor);
  return p_operation_id;
end
$$;
create function public.sbuild_client_report_expense_evidence_context(p_project_id uuid,p_report_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select sbuild_private.client_report_expense_evidence_context($1,$2)
$$;
create function public.sbuild_confirm_client_report_expense_evidence(
  p_project_id uuid,p_report_id uuid,p_charge_id uuid,p_expense_id uuid,
  p_source_version text,p_actual_currency text,p_no_receipt_reason text,p_operation_id uuid,p_confirm boolean
)
returns uuid language sql security invoker set search_path = '' as $$
  select sbuild_private.confirm_client_report_expense_evidence($1,$2,$3,$4,$5,$6,$7,$8,$9)
$$;
revoke all on function sbuild_private.client_report_expense_evidence_context(uuid,uuid),
  public.sbuild_client_report_expense_evidence_context(uuid,uuid),
  sbuild_private.confirm_client_report_expense_evidence(uuid,uuid,uuid,uuid,text,text,text,uuid,boolean),
  public.sbuild_confirm_client_report_expense_evidence(uuid,uuid,uuid,uuid,text,text,text,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function sbuild_private.client_report_expense_evidence_context(uuid,uuid),
  public.sbuild_client_report_expense_evidence_context(uuid,uuid),
  sbuild_private.confirm_client_report_expense_evidence(uuid,uuid,uuid,uuid,text,text,text,uuid,boolean),
  public.sbuild_confirm_client_report_expense_evidence(uuid,uuid,uuid,uuid,text,text,text,uuid,boolean)
  to authenticated;
notify pgrst,'reload schema';
commit;
