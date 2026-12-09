-- Partneru portāla konti nav darbinieki.
-- profiles.is_partner ļauj galvenajai lietotnei tos izslēgt no darbinieku
-- sarakstiem un neielaist galvenajā lietotnē.

alter table public.profiles
  add column if not exists is_partner boolean not null default false;

update public.profiles p
set is_partner = true
where exists (
  select 1 from public.partner_portal_accounts a where a.user_id = p.id
);

create or replace function public.sync_partner_profile_flag()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.profiles set is_partner = true where id = new.user_id;
    return new;
  end if;
  if tg_op = 'DELETE' then
    update public.profiles set is_partner = false where id = old.user_id;
    return old;
  end if;
  if new.user_id is distinct from old.user_id then
    update public.profiles set is_partner = false where id = old.user_id;
    update public.profiles set is_partner = true where id = new.user_id;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_partner_profile_flag() from public, anon, authenticated;

drop trigger if exists sync_partner_profile_flag on public.partner_portal_accounts;
create trigger sync_partner_profile_flag
  after insert or update or delete on public.partner_portal_accounts
  for each row execute function public.sync_partner_profile_flag();

-- Partneris nekad nedrīkst iegūt piekļuvi galvenās lietotnes sadaļām,
-- pat ja kāds kļūdas pēc ieslēgtu piekļuves slēdzi.
create or replace function public.has_section_access(required_section text)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(
    (
      select
        not p.is_partner
        and (
          p.role = 'admin'
          or case required_section
            when 'workday' then p.can_access_workday
            when 'finance' then p.can_access_finance
            when 'calculators' then p.can_access_calculators
            when 'planned_tasks' then p.can_access_planned_tasks
            when 'fleet' then p.can_access_fleet
            when 'cargo_types' then p.can_access_cargo_types
            when 'partners' then p.can_access_partners
            else false
          end
        )
      from public.profiles p
      where p.id = (select auth.uid())
    ),
    false
  );
$$;

-- Kopsavilkuma un kalkulatoru lietotāju sarakstā rāda tikai darbiniekus.
create or replace function public.get_accessible_summary_users()
returns table(id uuid, email text, display_name text, avatar_url text)
language sql
stable security definer
set search_path = ''
as $$
  select p.id, p.email, p.display_name, p.avatar_url
  from public.profiles p
  where
    not p.is_partner
    and (
      p.id = auth.uid()
      or (select role from public.profiles where id = auth.uid()) = 'admin'
      or exists (
        select 1
        from public.summary_access a
        where a.viewer_id = auth.uid() and a.owner_id = p.id
      )
    )
  order by p.display_name, p.email nulls last, p.id;
$$;
