-- Heatmapa kliků (vlastní, admin). Kliky se logují jako analytics událost 'click'
-- s properties { route, device ('desktop'|'mobile'), x, y (0..1), label }.

-- Seznam obrazovek, kde se klikalo (pro výběr + split web/mobil).
create or replace function public.report_click_routes(p_days integer)
returns table(route text, total integer, web integer, mobile integer)
language plpgsql stable security definer set search_path = public
as $function$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
    select ae.properties->>'route' as route,
           count(*)::int as total,
           count(*) filter (where ae.properties->>'device' = 'desktop')::int as web,
           count(*) filter (where ae.properties->>'device' = 'mobile')::int as mobile
    from public.analytics_events ae
    where ae.event_name = 'click'
      and ae.created_at >= now() - make_interval(days => greatest(1, p_days))
      and ae.properties->>'route' is not null
    group by 1 order by 2 desc limit 100;
end; $function$;
grant execute on function public.report_click_routes(integer) to authenticated;

-- Heatmapa pro konkrétní obrazovku + zařízení: mřížka buněk (x,y 0..99) s počty,
-- žebříček popisků (na co se klikalo) a celkový počet. p_device: 'desktop'|'mobile'|'all'.
create or replace function public.report_click_heatmap(p_route text, p_device text, p_days integer)
returns jsonb
language plpgsql stable security definer set search_path = public
as $function$
declare v_since timestamptz := now() - make_interval(days => greatest(1, p_days));
        result jsonb;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  with base as (
    select ae.properties->>'x' as xs, ae.properties->>'y' as ys,
           coalesce(nullif(ae.properties->>'label', ''), '(bez popisku)') as label
    from public.analytics_events ae
    where ae.event_name = 'click' and ae.created_at >= v_since
      and ae.properties->>'route' = p_route
      and (p_device = 'all' or ae.properties->>'device' = p_device)
  )
  select jsonb_build_object(
    'total', (select count(*) from base),
    'cells', coalesce((select jsonb_agg(jsonb_build_array(gx, gy, n)) from (
        select floor(least(0.999, greatest(0, xs::float)) * 100)::int as gx,
               floor(least(0.999, greatest(0, ys::float)) * 100)::int as gy,
               count(*)::int as n
        from base where xs ~ '^[0-9]*\.?[0-9]+$' and ys ~ '^[0-9]*\.?[0-9]+$'
        group by 1, 2) q), '[]'::jsonb),
    'labels', coalesce((select jsonb_agg(jsonb_build_array(label, n)) from (
        select label, count(*)::int as n from base group by 1 order by n desc limit 30) l), '[]'::jsonb)
  ) into result;
  return result;
end; $function$;
grant execute on function public.report_click_heatmap(text, text, integer) to authenticated;
