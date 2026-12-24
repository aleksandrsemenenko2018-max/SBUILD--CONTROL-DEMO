create function sbuild_private.is_owner() returns boolean language sql stable security definer as $$
 select exists(select 1 from public.sbuild_profiles where user_id=auth.uid() and active and role='owner')
$$;
insert into public.sbuild_projects(id) values('00000000-0000-4000-8000-000000020001');
insert into public.sbuild_profiles(user_id,full_name,role,active) values
 ('00000000-0000-4000-8000-000000020010','Owner','owner',true),
 ('00000000-0000-4000-8000-000000020011','First employee','worker',true),
 ('00000000-0000-4000-8000-000000020012','Second employee','worker',true);
