-- Reporting: hodinový přehled za zvolený rozsah (od–do). Pro každou hodinu:
-- zobrazení (page_view), noví uživatelé (profily) a aktivní (unikátní user_id).
-- Admina nepočítá. Kapacita omezená na ~45 dní (1080 hodin) kvůli výkonu.
create or replace function public.report_hourly(p_from timestamptz, p_to timestamptz)
returns table(hour timestamptz, views integer, new_users integer, active integer)
language plpgsql stable security definer set search_path = public
as $function$
declare v_from timestamptz := date_trunc('hour', p_from);
        v_to   timestamptz := date_trunc('hour', p_to);
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if v_to < v_from then v_to := v_from; end if;
  if v_to > v_from + interval '45 days' then v_to := v_from + interval '45 days'; end if;
  return query
  with hours as (
    select generate_series(v_from, v_to, interval '1 hour') as h
  )
  select hrs.h,
    (select count(*)::int from public.analytics_events ae
       where ae.event_name = 'page_view' and ae.created_at >= hrs.h and ae.created_at < hrs.h + interval '1 hour'),
    (select count(*)::int from public.profiles p
       where p.created_at >= hrs.h and p.created_at < hrs.h + interval '1 hour' and (p.role <> 'admin' or p.role is null)),
    (select count(distinct ae.user_id)::int from public.analytics_events ae
       where ae.user_id is not null and ae.created_at >= hrs.h and ae.created_at < hrs.h + interval '1 hour'
         and ae.user_id not in (select id from public.profiles where role = 'admin'))
  from hours hrs order by hrs.h;
end; $function$;
grant execute on function public.report_hourly(timestamptz, timestamptz) to authenticated;
