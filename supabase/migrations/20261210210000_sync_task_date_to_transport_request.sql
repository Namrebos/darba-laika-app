-- Kad plānotā uzdevuma (kartītes) datums vai laiks tiek mainīts,
-- tas pats datums/laiks tiek ierakstīts saistītajā pieteikumā.
-- Izkraušanas datumi tiek pārbīdīti par tikpat dienām, lai brauciens
-- nesāktos pēc izkraušanas.
-- Otrs virziens (pieteikums -> kartīte) jau notiek API maršrutā
-- app/api/transport-requests/[requestId]/route.ts.

create or replace function public.sync_planned_task_schedule_to_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_pickup date;
  day_shift integer;
begin
  if new.transport_request_id is null or new.scheduled_date is null then
    return new;
  end if;
  if new.scheduled_date is not distinct from old.scheduled_date
     and new.scheduled_time is not distinct from old.scheduled_time then
    return new;
  end if;

  select request.pickup_date
  into current_pickup
  from public.transport_requests request
  where request.id = new.transport_request_id;

  if not found then
    return new;
  end if;

  day_shift := coalesce(new.scheduled_date - current_pickup, 0);

  update public.transport_requests request
  set
    pickup_date = new.scheduled_date,
    pickup_time = new.scheduled_time,
    dropoff_date = case
      when request.dropoff_date is null then null
      else request.dropoff_date + day_shift
    end,
    additional_dropoffs = case
      when day_shift = 0 or jsonb_typeof(request.additional_dropoffs) <> 'array'
        then request.additional_dropoffs
      else coalesce((
        select jsonb_agg(
          case
            when item ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$'
              then jsonb_set(item, '{date}', to_jsonb(((item ->> 'date')::date + day_shift)::text))
            else item
          end
          order by position
        )
        from jsonb_array_elements(request.additional_dropoffs) with ordinality as entries(item, position)
      ), '[]'::jsonb)
    end,
    updated_at = now()
  where request.id = new.transport_request_id
    and (
      request.pickup_date is distinct from new.scheduled_date
      or request.pickup_time is distinct from new.scheduled_time
    );

  return new;
end;
$$;

revoke all on function public.sync_planned_task_schedule_to_request()
from public, anon, authenticated;

drop trigger if exists sync_planned_task_schedule_to_request on public.planned_tasks;
create trigger sync_planned_task_schedule_to_request
after update of scheduled_date, scheduled_time on public.planned_tasks
for each row
execute function public.sync_planned_task_schedule_to_request();

-- Vienreizēji salabo aktīvās kartītes, kuru datums jau atšķiras no pieteikuma
-- (kartītes datums ir pareizais, jo to mainīja plānotājs).
update public.transport_requests request
set
  pickup_date = task.scheduled_date,
  pickup_time = task.scheduled_time,
  dropoff_date = case
    when request.dropoff_date is null then null
    else request.dropoff_date + (task.scheduled_date - request.pickup_date)
  end,
  updated_at = now()
from public.planned_tasks task
where task.transport_request_id = request.id
  and task.scheduled_date is not null
  and task.status in ('new', 'planned', 'started')
  and (
    request.pickup_date is distinct from task.scheduled_date
    or request.pickup_time is distinct from task.scheduled_time
  );
