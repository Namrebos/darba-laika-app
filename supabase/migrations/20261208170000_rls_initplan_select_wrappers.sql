-- Ātrdarbība: auth.uid() un tiesību funkcijas RLS politikās ietinam (select ...),
-- lai Postgres tās izrēķina vienreiz vaicājumam, nevis katrai rindai.
-- Noteikumu jēga nemainās (Supabase performance advisor: auth_rls_initplan).

-- monthly_expenses
alter policy "Users add own expenses" on public.monthly_expenses
  with check ((user_id = (select auth.uid())) and (select public.has_section_access('finance')));
alter policy "Users delete own expenses" on public.monthly_expenses
  using ((user_id = (select auth.uid())) and (select public.has_section_access('finance')));
alter policy "Users read own expenses" on public.monthly_expenses
  using ((user_id = (select auth.uid())) and (select public.has_section_access('finance')));
alter policy "Users update own expenses" on public.monthly_expenses
  using ((user_id = (select auth.uid())) and (select public.has_section_access('finance')))
  with check (user_id = (select auth.uid()));

-- summary_access
alter policy "Viewers read own grants and admins read all" on public.summary_access
  using ((viewer_id = (select auth.uid())) or ((select public.current_app_role()) = 'admin'::public.app_role));

-- work_logs, task_logs, task_images, task_timeline_events
do $$
declare t text;
begin
  foreach t in array array['work_logs','task_logs','task_images','task_timeline_events'] loop
    execute format('alter policy "Role based insert" on public.%I with check ((select public.has_section_access(''workday'')) and (user_id = (select auth.uid())))', t);
    execute format('alter policy "Role based update" on public.%I using ((select public.has_section_access(''workday'')) and (user_id = (select auth.uid()))) with check (user_id = (select auth.uid()))', t);
    execute format('alter policy "Role based delete" on public.%I using ((select public.has_section_access(''workday'')) and (user_id = (select auth.uid())))', t);
  end loop;
end $$;

-- task_timers
alter policy "Role based insert" on public.task_timers
  with check ((select public.has_section_access('workday')) and exists (
    select 1 from public.task_logs
    where task_logs.id = task_timers.task_log_id and task_logs.user_id = (select auth.uid())));
alter policy "Role based update" on public.task_timers
  using ((select public.has_section_access('workday')) and exists (
    select 1 from public.task_logs
    where task_logs.id = task_timers.task_log_id and task_logs.user_id = (select auth.uid())))
  with check (exists (
    select 1 from public.task_logs
    where task_logs.id = task_timers.task_log_id and task_logs.user_id = (select auth.uid())));
alter policy "Role based delete" on public.task_timers
  using ((select public.has_section_access('workday')) and exists (
    select 1 from public.task_logs
    where task_logs.id = task_timers.task_log_id and task_logs.user_id = (select auth.uid())));
