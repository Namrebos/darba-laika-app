-- Security cleanup (Supabase advisor):
-- 1) Functions that only make sense for signed-in users are no longer callable
--    by the "anon" role (not signed in). Signed-in users keep access.
-- 2) Two helper functions get a fixed search_path.

revoke execute on function public.can_read_summary_date(timestamp with time zone) from public, anon;
revoke execute on function public.can_read_summary_task(bigint) from public, anon;
revoke execute on function public.create_profile_for_new_user() from public, anon;
revoke execute on function public.current_app_role() from public, anon;
revoke execute on function public.current_data_owner_id() from public, anon;
revoke execute on function public.update_own_profile(text, text) from public, anon;

grant execute on function public.can_read_summary_date(timestamp with time zone) to authenticated, service_role;
grant execute on function public.can_read_summary_task(bigint) to authenticated, service_role;
grant execute on function public.create_profile_for_new_user() to authenticated, service_role, supabase_auth_admin;
grant execute on function public.current_app_role() to authenticated, service_role;
grant execute on function public.current_data_owner_id() to authenticated, service_role;
grant execute on function public.update_own_profile(text, text) to authenticated, service_role;

alter function public.increment_tag_usage(text) set search_path = public;
alter function public.set_updated_at() set search_path = public;
