-- Anonymous aggregate daily counters for voluntary interaction analytics.
create table if not exists public.analytics_daily (
 day date not null, event text not null check(event in ('app_open','catalog_view','pet_view','favorite_add','application_start')),
 total bigint not null default 0 check(total>=0), primary key(day,event)
);
alter table public.analytics_daily enable row level security;
revoke all on public.analytics_daily from public,anon,authenticated;
grant select,insert,update on public.analytics_daily to service_role;
create or replace function public.lapmost_count_event(p_event text) returns void language plpgsql security invoker set search_path='' as $$
begin
 if p_event not in ('app_open','catalog_view','pet_view','favorite_add','application_start') then
  raise exception 'invalid analytics event' using errcode='22023';
 end if;
 insert into public.analytics_daily(day,event,total) values ((now() at time zone 'UTC')::date,p_event,1)
 on conflict (day,event) do update set total=public.analytics_daily.total+1;
end
$$;
revoke all on function public.lapmost_count_event(text) from public,anon,authenticated;
grant execute on function public.lapmost_count_event(text) to service_role;