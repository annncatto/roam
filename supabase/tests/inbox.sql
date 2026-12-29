-- Run as the migration owner on a disposable local database.
begin;
set local plpgsql.check_asserts = on;
set local test.trip = '{
  "id":"test","city":{"name":"青岛","lat":36.06,"lon":120.35,"zoom":12},
  "start":"2028-02-29","end":"2028-03-01","day":0,"hotels":[],
  "days":[[{"name":"栈桥","lat":36.06,"lon":120.31}],[]]
}';
do $$
begin
  assert not exists (select from public.yaoye_submissions), 'Use an empty test database';
end;
$$;
alter table public.yaoye_submissions alter column id restart with 1;

set local role anon;
do $$
declare
  trip jsonb := current_setting('test.trip')::jsonb;
  bad jsonb;
  command text;
begin
  assert public.submit_yaoye_route(trip);
  assert public.submit_yaoye_route(trip);
  assert public.submit_yaoye_route(trip || '{"status":"approved","id":"second"}');
  assert not exists (select id, s.trip, status from public.yaoye_submissions s);

  foreach command in array array[
    'select created_at from public.yaoye_submissions',
    'select * from public.yaoye_submissions',
    'insert into public.yaoye_submissions (status, trip) values (''approved'', ''{}'')',
    'update public.yaoye_submissions set status = ''approved''',
    'delete from public.yaoye_submissions',
    'select nextval(''public.yaoye_submissions_id_seq'')'
  ] loop
    begin
      execute command;
      raise exception 'Unexpected access to %', command;
    exception when insufficient_privilege then null;
    end;
  end loop;

  foreach bad in array array[
    null, '{}'::jsonb, trip - 'days', trip - 'start', trip - 'end',
    trip || '{"city":{"name":" "}}', trip || '{"city":{"name":1}}',
    trip || '{"start":"2028-02-30"}', trip || '{"end":"2028-02-28"}',
    trip || '{"days":[[]]}', trip || '{"days":[[],[]]}', trip || '{"days":[{},[]]}',
    trip || '{"days":[[{}],[]]}', trip || '{"days":[[{"name":"x","lat":91,"lon":0}],[]]}',
    trip || jsonb_build_object('note', repeat('中', 32768)),
    trip || jsonb_build_object('days', jsonb_build_array(
      (select jsonb_agg(trip #> '{days,0,0}') from generate_series(1,301)), '[]'::jsonb)),
    trip || jsonb_build_object('end', '2028-05-29', 'days',
      (select jsonb_agg(trip #> '{days,0}') from generate_series(1,91)))
  ] loop
    begin
      perform public.submit_yaoye_route(bad);
      raise exception 'Invalid route accepted';
    exception when data_exception then null;
    end;
  end loop;
end;
$$;
reset role;

do $$
begin
  assert (select count(*) from public.yaoye_submissions where status = 'pending') = 2;
  assert (select trip from public.yaoye_submissions where id = 1) = current_setting('test.trip')::jsonb;
  update public.yaoye_submissions set status = 'approved' where id = 1;
  update public.yaoye_submissions set status = 'rejected' where id = 2;
end;
$$;
set local role anon;
do $$
begin
  assert public.submit_yaoye_route(current_setting('test.trip')::jsonb);
  assert public.submit_yaoye_route(current_setting('test.trip')::jsonb || '{"status":"approved","id":"second"}');
  assert (select array_agg(id order by id) from public.yaoye_submissions) = array[1]::bigint[];
  assert (select trip from public.yaoye_submissions where status = 'approved' order by id)
    = current_setting('test.trip')::jsonb;
end;
$$;
reset role;
update public.yaoye_submissions set status = 'rejected' where id = 1;
set local role authenticated;
do $$
begin
  assert not has_function_privilege('public.submit_yaoye_route(jsonb)', 'execute');
  assert not has_any_column_privilege('public.yaoye_submissions', 'select,insert,update');
end;
$$;
reset role;

-- Fill each quota separately. Replaying the original never reopens a rejected submission.
set local role anon;
do $$
declare
  trip jsonb := current_setting('test.trip')::jsonb;
begin
  assert not exists (select id from public.yaoye_submissions);
  for i in 3..20 loop
    assert public.submit_yaoye_route(trip || jsonb_build_object('id', i::text));
  end loop;
  assert public.submit_yaoye_route(trip);
  begin
    perform public.submit_yaoye_route(trip || '{"id":"21"}');
    raise exception 'Rate limit bypassed';
  exception when sqlstate 'PT429' then null;
  end;
end;
$$;
reset role;
update public.yaoye_submissions set created_at = now() - interval '1 hour';
insert into public.yaoye_submissions (trip, created_at)
  select jsonb_build_object('id', i), now() - interval '1 hour' from generate_series(21,202) i;
set local role anon;
do $$
begin
  perform public.submit_yaoye_route(current_setting('test.trip')::jsonb || '{"id":"new"}');
  raise exception 'Pending limit bypassed';
exception when sqlstate 'PT429' then null;
end;
$$;
reset role;
rollback;
