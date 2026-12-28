create table public.user_salary_rate_periods (
  user_id uuid not null references public.profiles(id) on delete cascade,
  effective_from date not null check (extract(day from effective_from) = 1),
  hourly_rate numeric(10,2) not null check (hourly_rate between 0 and 10000),
  official_hourly_rate numeric(10,2) not null check (official_hourly_rate between 0 and 10000),
  primary key(user_id,effective_from)
);
alter table public.user_salary_rate_periods enable row level security;
revoke all on table public.user_salary_rate_periods from public, anon, authenticated;
grant select,insert,update on table public.user_salary_rate_periods to authenticated;

create policy "Read permitted salary rate periods"
on public.user_salary_rate_periods for select to authenticated
using (public.has_section_access('calculators') and user_id in (select id from public.get_accessible_summary_users()));

create policy "Insert own or admin salary rate periods"
on public.user_salary_rate_periods for insert to authenticated
with check (
  public.has_section_access('calculators')
  and user_id in (select id from public.get_accessible_summary_users())
  and (user_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role::text = 'admin'
  ))
);

create policy "Update own or admin salary rate periods"
on public.user_salary_rate_periods for update to authenticated
using (
  public.has_section_access('calculators')
  and user_id in (select id from public.get_accessible_summary_users())
  and (user_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role::text = 'admin'
  ))
)
with check (
  public.has_section_access('calculators')
  and user_id in (select id from public.get_accessible_summary_users())
  and (user_id = (select auth.uid()) or exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role::text = 'admin'
  ))
);
