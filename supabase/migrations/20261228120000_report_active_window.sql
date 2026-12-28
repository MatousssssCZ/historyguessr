-- Reporting: počet UNIKÁTNÍCH aktivních uživatelů za zvolené období (X dní).
-- „Aktivní" = spustil hru nebo denní výzvu. Admina nepočítá.
create or replace function public.report_active_window(p_days integer)
returns integer
language plpgsql stable security definer set search_path = public
as $function$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return (
    select count(distinct ae.user_id)::int
    from public.analytics_events ae
    where ae.user_id is not null
      and ae.event_name in ('game_started', 'daily_challenge_started')
      and ae.created_at >= now() - make_interval(days => greatest(1, p_days))
      and ae.user_id not in (select id from public.profiles where role = 'admin')
  );
end; $function$;
grant execute on function public.report_active_window(integer) to authenticated;
