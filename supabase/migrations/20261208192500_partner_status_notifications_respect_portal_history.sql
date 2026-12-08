create or replace function public.queue_partner_task_status_notification()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  status_label text;
begin
  if old.status is not distinct from new.status
    or new.transport_request_id is null
  then
    return new;
  end if;

  status_label := case new.status
    when 'new' then 'Nosūtīts'
    when 'planned' then 'Plānots'
    when 'started' then 'Sākts'
    when 'completed' then 'Pabeigts'
    when 'canceled' then 'Atcelts'
    else new.status
  end;

  insert into public.notification_queue(
    recipient_id,
    notification_type,
    title,
    body,
    url
  )
  select
    account.user_id,
    'partner_status_' || new.status,
    'Brauciena statuss: ' || status_label,
    new.title,
    '/partner-portal'
  from public.transport_requests request
  join public.partners partner
    on partner.id = request.partner_id
  join public.partner_portal_accounts account
    on account.partner_id = request.partner_id
  join public.notification_preferences preference
    on preference.user_id = account.user_id
  where request.id = new.transport_request_id
    and (partner.portal_history_from is null or request.created_at >= partner.portal_history_from)
    and preference.enabled
    and (
      preference.partner_all_status_changes
      or case new.status
        when 'new' then preference.partner_status_sent
        when 'planned' then preference.partner_status_planned
        when 'started' then preference.partner_status_started
        when 'completed' then preference.partner_status_completed
        when 'canceled' then preference.partner_status_canceled
        else false
      end
    );

  return new;
end;
$function$;
