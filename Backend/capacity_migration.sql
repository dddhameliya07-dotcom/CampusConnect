-- Required once before using registration and event capacity controls.
-- Existing event rows start with a zero-seat capacity; organizers set their
-- real capacity in the dashboard before accepting new registrations.
alter table public.events
  add column if not exists capacity integer not null default 0,
  add column if not exists is_open boolean not null default true;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'events_capacity_nonnegative') then
    alter table public.events add constraint events_capacity_nonnegative check (capacity >= 0);
  end if;
end $$;

create unique index if not exists registrations_one_per_user_event
  on public.registrations (user_id, event_id);

-- Authentication is disabled in this app, so the public API role needs a
-- DELETE grant and policy for the deregistration endpoint to remove rows.
grant delete on public.registrations to anon;
do $$ begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'registrations'
      and policyname = 'public deregistration'
  ) then
    create policy "public deregistration" on public.registrations
      for delete to anon using (true);
  end if;
end $$;

create or replace function public.register_for_event(p_user_id uuid, p_event_id uuid)
returns setof public.registrations
language plpgsql
as $$
declare
  target public.events%rowtype;
  seats_taken bigint;
begin
  -- A transaction advisory lock serializes registrations for this event
  -- without requiring UPDATE privileges on the events row.
  perform pg_advisory_xact_lock(72120, hashtext(p_event_id::text));
  select * into target from public.events where id = p_event_id;
  if not found then
    raise exception 'Event not found';
  end if;
  if target.is_open is not true then
    raise exception 'Registration is closed for this event';
  end if;
  if exists (select 1 from public.registrations where user_id = p_user_id and event_id = p_event_id) then
    raise exception 'User is already registered for this event';
  end if;
  select count(*) into seats_taken from public.registrations where event_id = p_event_id;
  if seats_taken >= target.capacity then
    raise exception 'This event is full';
  end if;
  return query insert into public.registrations (user_id, event_id)
    values (p_user_id, p_event_id) returning *;
end;
$$;

create or replace function public.delete_event_and_registrations(p_event_id uuid)
returns boolean
language plpgsql
as $$
begin
  perform pg_advisory_xact_lock(72120, hashtext(p_event_id::text));
  perform 1 from public.events where id = p_event_id;
  if not found then
    return false;
  end if;
  delete from public.registrations where event_id = p_event_id;
  delete from public.events where id = p_event_id;
  return true;
end;
$$;

create or replace function public.get_event_registration_counts()
returns table(event_id uuid, registration_count bigint)
language sql
stable
as $$
  select e.id, count(r.id)
  from public.events e
  left join public.registrations r on r.event_id = e.id
  group by e.id;
$$;

notify pgrst, 'reload schema';
