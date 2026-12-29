begin;

create table public.yaoye_submissions (
  id bigint generated always as identity primary key,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  trip jsonb not null check (octet_length(trip::text) <= 96 * 1024),
  created_at timestamptz not null default now()
);

create index on public.yaoye_submissions using hash (trip);
create index on public.yaoye_submissions (created_at);
create index on public.yaoye_submissions (status) where status = 'pending';

alter table public.yaoye_submissions enable row level security;
revoke all on public.yaoye_submissions from public, anon, authenticated;
revoke all on sequence public.yaoye_submissions_id_seq from public, anon, authenticated;
grant select (id, trip, status) on public.yaoye_submissions to anon;
create policy approved_routes on public.yaoye_submissions
  for select to anon using (status = 'approved');

create function public.submit_yaoye_route(route jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  stops jsonb;
  point jsonb;
  has_stop boolean := false;
begin
  if (octet_length(route::text) <= 96 * 1024
      and jsonb_typeof(route #> '{city,name}') = 'string'
      and route #>> '{city,name}' ~ '[^[:space:]]'
      and route->>'start' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and route->>'end' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      and jsonb_typeof(route->'days') = 'array') is not true then
    raise sqlstate '22023' using message = 'Invalid route';
  end if;
  if jsonb_array_length(route->'days') not between 1 and 90
     or jsonb_array_length(route->'days') <> (route->>'end')::date - (route->>'start')::date + 1 then
    raise sqlstate '22023' using message = 'Invalid date range';
  end if;
  for stops in select jsonb_array_elements(route->'days') loop
    if jsonb_typeof(stops) <> 'array' or jsonb_array_length(stops) > 300 then
      raise sqlstate '22023' using message = 'Invalid day';
    end if;
    for point in select jsonb_array_elements(stops) loop
      if (jsonb_typeof(point->'name') = 'string' and point->>'name' ~ '[^[:space:]]'
          and jsonb_typeof(point->'lat') = 'number' and (point->>'lat')::numeric between -90 and 90
          and jsonb_typeof(point->'lon') = 'number' and (point->>'lon')::numeric between -180 and 180
         ) is not true then
        raise sqlstate '22023' using message = 'Invalid stop';
      end if;
      has_stop := true;
    end loop;
  end loop;
  if not has_stop then
    raise sqlstate '22023' using message = 'Empty route';
  end if;

  -- Serialize only the duplicate and quota checks plus insertion. Readers can continue.
  lock table public.yaoye_submissions in share row exclusive mode;
  if exists (select from public.yaoye_submissions where trip = route) then
    return true;
  end if;
  if (select count(*) from public.yaoye_submissions where created_at >= now() - interval '10 minutes') >= 20
     or (select count(*) from public.yaoye_submissions where status = 'pending') >= 200 then
    raise sqlstate 'PT429' using message = 'Inbox busy';
  end if;
  insert into public.yaoye_submissions (trip) values (route);
  return true;
end;
$$;

revoke all on function public.submit_yaoye_route(jsonb) from public, anon, authenticated;
grant execute on function public.submit_yaoye_route(jsonb) to anon;

commit;
