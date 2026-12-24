-- Extend the disposable client-operation fixture before applying operation attachments.
create table public.sbuild_expenses (
  id uuid primary key, project_id uuid not null references public.sbuild_projects(id),
  incurred_on date not null, receipt_path text
);
