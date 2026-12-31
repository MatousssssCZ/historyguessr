import { useEffect, useState, useCallback, type MouseEvent, type CSSProperties, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { useIsMobile } from '@/hooks/useIsMobile'
import {
  getReportOverview, getReportMultiplayer, getReportDailySeries, getReportCategories,
  getReportEventsRanked, getReportEventsRated, getReportDailyChallenge, getReportCampaigns, getReportCampaignsOverview, getReportCampaignSeries, getReportInstalls, getReportPageViews, getReportActiveWindow, getReportHourly, type HourlyRow,
  type DailySeriesRow, type CategoryRow, type RankedEvent, type RatedEvent, type DailyChallengeRow, type CampaignReportRow, type CampaignSeriesRow, type PageViewRow,
} from '@/lib/supabase'

const PERIODS = [7, 30, 90] as const
const C_ACTIVE = 'var(--accent)'
const C_ROUNDS = '#5b7fa6'
const C_NEW = '#4e8c5a'

const nf = (n?: number) => (n != null ? n.toLocaleString('cs-CZ') : '—')
const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0)

// Seskupí denní řady do týdnů (pondělní start). sumKeys se sčítají, avgKeys průměrují.
function toWeekly<T extends { day: string }>(rows: T[], sumKeys: (keyof T)[], avgKeys: (keyof T)[] = []): T[] {
  const map = new Map<string, { row: Record<string, unknown>; n: number }>()
  const order: string[] = []
  for (const r of rows) {
    const d = new Date(r.day + 'T00:00:00')
    const dow = (d.getDay() + 6) % 7            // 0 = pondělí
    const mon = new Date(d); mon.setDate(d.getDate() - dow)
    const key = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`
    if (!map.has(key)) {
      const base: Record<string, unknown> = { ...r, day: key }
      for (const k of [...sumKeys, ...avgKeys]) base[k as string] = 0
      map.set(key, { row: base, n: 0 }); order.push(key)
    }
    const e = map.get(key)!; e.n++
    for (const k of sumKeys) e.row[k as string] = (Number(e.row[k as string]) || 0) + (Number(r[k]) || 0)
    for (const k of avgKeys) e.row[k as string] = (Number(e.row[k as string]) || 0) + (Number(r[k]) || 0)
  }
  return order.map(k => {
    const e = map.get(k)!
    for (const ak of avgKeys) e.row[ak as string] = e.n ? Math.round(Number(e.row[ak as string]) / e.n) : 0
    return e.row as T
  })
}

export default function AdminReportsPage() {
  const { isAdmin, loading } = useAuth()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const [days, setDays] = useState<number>(30)
  const [gran, setGran] = useState<'day' | 'week'>('day')
  const [overview, setOverview] = useState<Record<string, number>>({})
  const [mp, setMp] = useState<Record<string, number>>({})
  const [series, setSeries] = useState<DailySeriesRow[]>([])
  const [cats, setCats] = useState<CategoryRow[]>([])
  const [events, setEvents] = useState<RankedEvent[]>([])
  const [daily, setDaily] = useState<DailyChallengeRow[]>([])
  const [campSeries, setCampSeries] = useState<CampaignSeriesRow[]>([])
  const [pageViews, setPageViews] = useState<PageViewRow[]>([])
  const [campOv, setCampOv] = useState<Record<string, number>>({})
  const [camps, setCamps] = useState<CampaignReportRow[]>([])
  const [rated, setRated] = useState<{ best: RatedEvent[]; worst: RatedEvent[] }>({ best: [], worst: [] })
  const [installs, setInstalls] = useState<Record<string, number>>({})
  const [activeWindow, setActiveWindow] = useState(0)
  const todayISO = new Date().toLocaleDateString('sv-SE')   // YYYY-MM-DD lokálně
  const [hFrom, setHFrom] = useState(todayISO)
  const [hTo, setHTo] = useState(todayISO)
  const [hourly, setHourly] = useState<HourlyRow[]>([])
  const [hBusy, setHBusy] = useState(false)
  const [busy, setBusy] = useState(true)

  useEffect(() => { if (!loading && !isAdmin) navigate('/menu') }, [loading, isAdmin])

  useEffect(() => {
    Promise.all([getReportOverview(), getReportMultiplayer(), getReportCategories(), getReportEventsRanked(), getReportCampaignsOverview(), getReportCampaigns(), getReportEventsRated(), getReportInstalls().catch(() => ({}))])
      .then(([o, m, c, e, co, cr, rt, ins]) => { setOverview(o); setMp(m); setCats(c); setEvents(e); setCampOv(co); setCamps(cr); setRated(rt); setInstalls(ins) })
      .catch(() => {})
  }, [])

  const loadSeries = useCallback(async (d: number) => {
    setBusy(true)
    const [s, dc, cs, pv, aw] = await Promise.all([getReportDailySeries(d), getReportDailyChallenge(d), getReportCampaignSeries(d).catch(() => [] as CampaignSeriesRow[]), getReportPageViews(d).catch(() => [] as PageViewRow[]), getReportActiveWindow(d).catch(() => 0)])
    setSeries(s); setDaily(dc); setCampSeries(cs); setPageViews(pv); setActiveWindow(aw); setBusy(false)
  }, [])
  useEffect(() => { loadSeries(days) }, [days, loadSeries])

  useEffect(() => {
    let alive = true
    setHBusy(true)
    const fromISO = new Date(`${hFrom}T00:00:00`).toISOString()
    const toISO = new Date(`${hTo}T23:59:59`).toISOString()
    getReportHourly(fromISO, toISO).then(r => { if (alive) { setHourly(r); setHBusy(false) } }).catch(() => { if (alive) setHBusy(false) })
    return () => { alive = false }
  }, [hFrom, hTo])

  const topEvents = events.slice(0, 6)
  const bottomEvents = [...events].reverse().slice(0, 6)
  const maxCat = Math.max(1, ...cats.map(c => c.plays))

  // ── Odvozené metriky ────────────────────────────────────
  const sum = (k: keyof DailySeriesRow) => series.reduce((a, r) => a + (Number(r[k]) || 0), 0)
  const sumActive = sum('active_users'), sumRounds = sum('rounds')
  const roundsPerActive = sumActive > 0 ? (sumRounds / sumActive) : 0
  const campCompletion = pct(campOv.completions ?? 0, campOv.attempts ?? 0)
  const perfectShare = pct(campOv.perfect_runs ?? 0, campOv.completions ?? 0)
  const activation = pct(overview.active_30d ?? 0, overview.registered ?? 0)
  const mpFinish = pct(mp.rooms_finished ?? 0, mp.rooms_total ?? 0)

  // Grafy: buď denní řady, nebo týdenní agregace
  const weekly = gran === 'week'
  const chartSeries = weekly ? toWeekly(series, ['new_users', 'active_users', 'rounds']) : series
  const chartCamp = weekly ? toWeekly(campSeries, ['events', 'attempts', 'completions']) : campSeries
  const chartDaily = weekly ? toWeekly(daily, ['players'], ['avg_score']) : daily
  const avgDailyView = chartDaily.length ? Math.round(chartDaily.reduce((a, r) => a + (r.players || 0), 0) / chartDaily.length) : 0

  // Trend: druhá polovina období vs první polovina
  const half = Math.floor(series.length / 2)
  const trendOf = (k: keyof DailySeriesRow) => {
    if (series.length < 4) return null
    const a = series.slice(0, half).reduce((s, r) => s + (Number(r[k]) || 0), 0)
    const b = series.slice(half).reduce((s, r) => s + (Number(r[k]) || 0), 0)
    if (a === 0) return b > 0 ? 100 : 0
    return Math.round(((b - a) / a) * 100)
  }

  const span = (n: number): CSSProperties => ({ gridColumn: isMobile ? 'span 12' : `span ${n}` })

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper-200)' }}>
      <header style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: 'calc(13px + env(safe-area-inset-top, 0px)) max(24px, env(safe-area-inset-right, 0px)) 13px max(24px, env(safe-area-inset-left, 0px))', background: 'color-mix(in srgb, var(--surface) 86%, transparent)', backdropFilter: 'blur(10px)', borderBottom: '1px solid var(--line)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button className="btn btn-ghost" style={{ padding: '7px 12px', fontSize: 13 }} onClick={() => navigate('/admin')}>← Admin</button>
          <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 19, margin: 0 }}>Reporting</h1>
          <button className="btn btn-ghost" style={{ padding: '7px 12px', fontSize: 13 }} onClick={() => navigate('/admin/heatmap')}>🔥 Heatmapa kliků →</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', background: 'var(--paper-200)', borderRadius: 10, padding: 4, gap: 4 }}>
            {PERIODS.map(p => (
              <button key={p} onClick={() => setDays(p)} style={{
                border: 'none', padding: '6px 13px', borderRadius: 7, cursor: 'pointer', fontSize: 13,
                background: days === p ? 'var(--accent)' : 'transparent', color: days === p ? '#fff' : 'var(--ink-2)', fontWeight: days === p ? 700 : 500,
              }}>{p} dní</button>
            ))}
          </div>
          <div style={{ display: 'flex', background: 'var(--paper-200)', borderRadius: 10, padding: 4, gap: 4 }}>
            {(['day', 'week'] as const).map(g => (
              <button key={g} onClick={() => setGran(g)} style={{
                border: 'none', padding: '6px 13px', borderRadius: 7, cursor: 'pointer', fontSize: 13,
                background: gran === g ? 'var(--accent)' : 'transparent', color: gran === g ? '#fff' : 'var(--ink-2)', fontWeight: gran === g ? 700 : 500,
              }}>{g === 'day' ? 'Dny' : 'Týdny'}</button>
            ))}
          </div>
        </div>
      </header>

      <div style={{ maxWidth: 1360, margin: '0 auto', padding: isMobile ? '14px 12px calc(40px + env(safe-area-inset-bottom, 0px))' : '18px 22px 48px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 12 }}>

          {/* ── HERO KPI ───────────────────────────────── */}
          <Hero style={span(3)} label="Aktivní dnes" value={overview.active_today} sub={`za ${days} dní aktivních: ${nf(activeWindow)}`} accent trend={trendOf('active_users')} spark={series.map(r => r.active_users)} sparkLabels={series.map(r => r.day)} sparkColor={C_ACTIVE}/>
          <Hero style={span(3)} label={`Odehraná kola · ${days} dní`} value={sumRounds} trend={trendOf('rounds')} spark={series.map(r => r.rounds)} sparkLabels={series.map(r => r.day)} sparkColor={C_ROUNDS}/>
          <Hero style={span(3)} label={`Noví uživatelé · ${days} dní`} value={sum('new_users')} trend={trendOf('new_users')} spark={series.map(r => r.new_users)} sparkLabels={series.map(r => r.day)} sparkColor={C_NEW}/>
          <Hero style={span(3)} label="Dokončení kampaní" value={campOv.completions} ringPct={campCompletion} ringLabel="pokusů dokončeno"/>

          {/* ── Vývoj (graf) + Poměry ─────────────────── */}
          <Panel style={span(8)} title={`Vývoj za ${days} dní · ${weekly ? 'po týdnech' : 'po dnech'}`}>
            {busy ? <Spinner/> : <SeriesChart rows={chartSeries}/>}
          </Panel>
          <Panel style={span(4)} title="Poměry & zapojení">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Rate label="Kola / aktivního hráče" value={roundsPerActive.toFixed(1)} hint="hloubka zapojení"/>
              <Rate label="Aktivace" value={`${activation} %`} hint="aktivní 30 d / registr."/>
              <Rate label="Dokončenost kampaní" value={`${campCompletion} %`} hint="dokončení / pokusy"/>
              <Rate label="Podíl na 3 ★" value={`${perfectShare} %`} hint="z dokončení"/>
              <Rate label="Uloženo na plochu" value={nf(installs.installed_users)} hint={`${pct(installs.installed_users ?? 0, overview.registered ?? 0)} % registrovaných`}/>
              <Rate label="Notifikace zapnuté" value={nf(installs.push_enabled_users)} hint={`${pct(installs.push_enabled_users ?? 0, overview.registered ?? 0)} % registrovaných`}/>
              <Rate label="Kliknutí na kávu ☕" value={nf(installs.coffee_clicks)} hint="celkem kliknutí na Ko-fi"/>
            </div>
          </Panel>

          {/* ── Kategorie + Kampaně ───────────────────── */}
          <Panel style={span(5)} title="Hry podle kategorie">
            {cats.length === 0 ? <Empty/> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {cats.slice(0, 8).map(c => (
                  <div key={c.category} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 118, fontSize: 12, color: 'var(--ink-2)', flexShrink: 0, textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.category}</div>
                    <div style={{ flex: 1, height: 18, background: 'var(--paper-100)', borderRadius: 5, overflow: 'hidden' }}>
                      <div style={{ width: `${(c.plays / maxCat) * 100}%`, height: '100%', background: `linear-gradient(90deg, var(--accent), var(--accent-deep))`, borderRadius: 5 }}/>
                    </div>
                    <div style={{ width: 46, fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink)', flexShrink: 0, textAlign: 'right' }}>{c.plays}</div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
          <Panel style={span(7)} title="Kampaně — hraní" right={<MiniStat label="hráčů" value={campOv.players}/>}>
            <CampaignTable rows={camps}/>
          </Panel>

          <Panel style={span(12)} title="Kampaně — počet odehrání (porovnání)" right={
            <span style={{ display: 'flex', gap: 14 }}>
              <Legend color="rgba(217,119,87,0.28)" label="Pokusy"/>
              <Legend color="var(--accent)" label="Dokončení"/>
            </span>
          }>
            <CampaignBars rows={camps}/>
          </Panel>

          <Panel style={span(12)} title={`Kampaně — odehrané události za ${days} dní · ${weekly ? 'po týdnech' : 'po dnech'}`}>
            {busy ? <Spinner/> : <CampaignSeriesChart rows={chartCamp}/>}
          </Panel>

          {/* ── Nejčastější stránky ───────────────────── */}
          <Panel style={span(12)} title={`Nejčastější stránky (${days} dní)`}>
            {busy ? <Spinner/> : <PageViewsList rows={pageViews}/>}
          </Panel>

          {/* ── Po hodinách (od–do) ───────────────────── */}
          <Panel style={span(12)} title="Po hodinách" right={
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <input type="date" value={hFrom} max={hTo} onChange={e => setHFrom(e.target.value)} style={dateInput}/>
              <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>–</span>
              <input type="date" value={hTo} min={hFrom} max={todayISO} onChange={e => setHTo(e.target.value)} style={dateInput}/>
            </div>
          }>
            {hBusy ? <Spinner/> : <HourlyChart rows={hourly}/>}
          </Panel>

          {/* ── Události — hranost + hodnocení ────────── */}
          <Panel style={span(3)} title="Nejhranější události"><EventList rows={topEvents}/></Panel>
          <Panel style={span(3)} title="Nejméně hrané události"><EventList rows={bottomEvents}/></Panel>
          <Panel style={span(3)} title="Nejlíp hodnocené"><RatedList rows={rated.best}/></Panel>
          <Panel style={span(3)} title="Nejhůř hodnocené"><RatedList rows={rated.worst}/></Panel>

          {/* ── Kvalita obsahu ────────────────────────── */}
          <Panel style={span(12)} title="Obsah & kvalita dat">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
              <Rate label="Publikováno" value={nf(overview.events_published)}/>
              <Rate label="Skrytých" value={nf(overview.events_hidden)}/>
              <Rate label="Bez panoramatu" value={nf(overview.events_no_panorama)} warn={!!overview.events_no_panorama}/>
              <Rate label="Bez EN/DE" value={nf(overview.events_no_translation)} warn={!!overview.events_no_translation}/>
              <Rate label="Dny výzvy" value={`${overview.daily_assigned ?? 0}/366`}/>
              <Rate label="Registrovaných" value={nf(overview.registered)}/>
            </div>
          </Panel>

          {/* ── Denní výzva + Multiplayer ─────────────── */}
          <Panel style={span(8)} title={`Denní výzva — účast (${days} dní · ${weekly ? 'po týdnech' : 'po dnech'})`} right={<MiniStat label={weekly ? 'ø/týden' : 'ø/den'} value={avgDailyView}/>}>
            {busy ? <Spinner/> : <DailyChart rows={chartDaily}/>}
          </Panel>
          <Panel style={span(4)} title="Multiplayer">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <Rate label="Místností" value={nf(mp.rooms_total)}/>
              <Rate label="Dohráno" value={`${mpFinish} %`} hint={`${nf(mp.rooms_finished)} místn.`}/>
              <Rate label="Ø hráčů/místn." value={nf(mp.avg_players)}/>
              <Rate label="Klasik / BR" value={`${nf(mp.mode_classic)} / ${nf(mp.mode_br)}`}/>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  )
}

// ── Stavební prvky ────────────────────────────────────────
function Panel({ title, right, children, style }: { title: string; right?: ReactNode; children: ReactNode; style?: CSSProperties }) {
  return (
    <section style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: '14px 15px', minWidth: 0, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--ink-3)' }}>{title}</span>
        {right}
      </div>
      {children}
    </section>
  )
}

function Hero({ label, value, sub, accent, trend, spark, sparkLabels, sparkColor, ringPct, ringLabel, style }: {
  label: string; value?: number; sub?: string; accent?: boolean; trend?: number | null
  spark?: number[]; sparkLabels?: string[]; sparkColor?: string; ringPct?: number; ringLabel?: string; style?: CSSProperties
}) {
  return (
    <section style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: '15px 16px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>{label}</span>
        {trend != null && <Trend v={trend}/>}
      </div>
      {ringPct != null ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ fontFamily: 'var(--font-serif)', fontSize: 34, lineHeight: 1, letterSpacing: '-0.02em', color: accent ? 'var(--accent)' : 'var(--ink)' }}>{nf(value)}</div>
          <Ring pct={ringPct} label={ringLabel}/>
        </div>
      ) : (
        <div style={{ fontFamily: 'var(--font-serif)', fontSize: 34, lineHeight: 1, letterSpacing: '-0.02em', color: accent ? 'var(--accent)' : 'var(--ink)' }}>{nf(value)}</div>
      )}
      {sub && <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--ink-3)' }}>{sub}</div>}
      {spark && spark.length > 1 && <Sparkline data={spark} labels={sparkLabels} color={sparkColor ?? 'var(--accent)'}/>}
    </section>
  )
}

// Kruhový ukazatel procent (donut gauge)
function Ring({ pct, label, size = 54 }: { pct: number; label?: string; size?: number }) {
  const r = 20, C = 2 * Math.PI * r
  const p = Math.max(0, Math.min(100, pct))
  return (
    <div title={label ? `${p} % ${label}` : `${p} %`} style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg viewBox="0 0 48 48" style={{ width: size, height: size, transform: 'rotate(-90deg)' }}>
        <circle cx="24" cy="24" r={r} fill="none" stroke="var(--paper-300)" strokeWidth="5"/>
        <circle cx="24" cy="24" r={r} fill="none" stroke="var(--accent)" strokeWidth="5" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - p / 100)}/>
      </svg>
      <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>{p}%</span>
    </div>
  )
}

function Trend({ v }: { v: number }) {
  const up = v >= 0
  const c = v === 0 ? 'var(--ink-3)' : up ? 'var(--success-deep, #3f7a4d)' : 'var(--danger)'
  const bg = v === 0 ? 'var(--paper-200)' : up ? 'var(--success-soft, rgba(92,148,104,.16))' : 'var(--danger-soft)'
  return (
    <span title="2. polovina období vs 1." style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '2px 7px', borderRadius: 999, background: bg, color: c, fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 700 }}>
      {v === 0 ? '±' : up ? '▲' : '▼'} {Math.abs(v)} %
    </span>
  )
}

function Rate({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div style={{ background: warn ? 'var(--danger-soft)' : 'var(--paper-100)', border: `1px solid ${warn ? 'color-mix(in srgb, var(--danger) 30%, transparent)' : 'var(--line)'}`, borderRadius: 11, padding: '9px 11px' }}>
      <div style={{ fontFamily: 'var(--font-serif)', fontSize: 20, lineHeight: 1, color: warn ? 'var(--danger)' : 'var(--ink)' }}>{value}</div>
      <div style={{ fontSize: 10.5, color: 'var(--ink-3)', marginTop: 5 }}>{label}</div>
      {hint && <div style={{ fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--ink-3)', marginTop: 2 }}>{hint}</div>}
    </div>
  )
}

function MiniStat({ label, value }: { label: string; value?: number }) {
  return (
    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-3)' }}>
      <b style={{ fontFamily: 'var(--font-serif)', fontSize: 15, color: 'var(--ink)' }}>{nf(value)}</b> {label}
    </span>
  )
}

function Sparkline({ data, labels, color }: { data: number[]; labels?: string[]; color: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const H_PX = 30
  const w = 100, h = 26, max = Math.max(1, ...data)
  const xOf = (i: number) => (i / (data.length - 1)) * w
  const yOf = (v: number) => h - (v / max) * (h - 2) - 1
  const pts = data.map((v, i) => `${xOf(i)},${yOf(v)}`).join(' ')
  const area = `0,${h} ${pts} ${w},${h}`
  const gid = `sg-${color.replace(/[^a-z0-9]/gi, '')}`
  const onMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const rel = (e.clientX - rect.left) / rect.width
    setHover(Math.max(0, Math.min(data.length - 1, Math.round(rel * (data.length - 1)))))
  }
  return (
    <div style={{ position: 'relative', marginTop: 2 }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ width: '100%', height: H_PX, display: 'block' }}>
        <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.28"/><stop offset="100%" stopColor={color} stopOpacity="0"/></linearGradient></defs>
        <polygon points={area} fill={`url(#${gid})`}/>
        <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
      </svg>
      {hover != null && (
        <>
          <span aria-hidden style={{ position: 'absolute', left: `${xOf(hover)}%`, top: `${(yOf(data[hover]) / h) * H_PX}px`, width: 6, height: 6, borderRadius: '50%', background: color, border: '1.5px solid var(--surface)', transform: 'translate(-50%,-50%)', pointerEvents: 'none' }}/>
          <span style={{ position: 'absolute', left: `${xOf(hover)}%`, bottom: H_PX + 2, transform: 'translateX(-50%)', pointerEvents: 'none', whiteSpace: 'nowrap', background: 'var(--ink-dark, #1a1611)', color: '#f5f1e8', borderRadius: 7, padding: '3px 7px', fontFamily: 'var(--font-mono)', fontSize: 10, boxShadow: '0 4px 12px rgba(0,0,0,.3)', zIndex: 2 }}>
            <b style={{ fontFamily: 'var(--font-serif)', fontSize: 12 }}>{nf(data[hover])}</b>{labels?.[hover] ? ` · ${labels[hover]}` : ''}
          </span>
        </>
      )}
    </div>
  )
}

function Spinner() { return <div style={{ textAlign: 'center', padding: 28 }}><span className="spinner" style={{ width: 22, height: 22 }}/></div> }
function Empty() { return <p style={{ color: 'var(--ink-3)', fontSize: 13 }}>Žádná data.</p> }

function EventList({ rows }: { rows: RankedEvent[] }) {
  if (rows.length === 0) return <Empty/>
  const max = Math.max(1, ...rows.map(r => r.play_count))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {rows.map(e => (
        <div key={e.id} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10, padding: '7px 11px', background: 'var(--paper-100)', borderRadius: 9, overflow: 'hidden' }}>
          <span aria-hidden style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${(e.play_count / max) * 100}%`, background: 'rgba(217,119,87,0.10)' }}/>
          <span style={{ position: 'relative', flex: 1, fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.title}</span>
          <span style={{ position: 'relative', fontFamily: 'var(--font-mono)', fontSize: 11.5, color: 'var(--ink-3)' }}>{e.play_count}×</span>
        </div>
      ))}
    </div>
  )
}

function RatedList({ rows }: { rows: RatedEvent[] }) {
  if (rows.length === 0) return <p style={{ color: 'var(--ink-3)', fontSize: 12.5 }}>Zatím málo hodnocení.</p>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      {rows.map(e => {
        const c = e.avg >= 4 ? 'var(--success-deep, #3f7a4d)' : e.avg < 3 ? 'var(--danger)' : 'var(--ink-2)'
        return (
          <div key={e.id} title={`${e.avg.toFixed(2)} ★ · ${e.count} hodnocení`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 11px', background: 'var(--paper-100)', borderRadius: 9 }}>
            <span style={{ flex: 1, fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.title}</span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 700, color: c, whiteSpace: 'nowrap' }}>★ {e.avg.toFixed(1)}</span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 9.5, color: 'var(--ink-3)', whiteSpace: 'nowrap' }}>{e.count}×</span>
          </div>
        )
      })}
    </div>
  )
}

// Vodorovné porovnání kampaní: délka = pokusy, tmavý úsek = dokončení, vpravo % dokončenosti
function CampaignBars({ rows }: { rows: CampaignReportRow[] }) {
  const played = rows.filter(r => r.attempts > 0)
  if (played.length === 0) return <Empty/>
  const top = [...played].sort((a, b) => b.attempts - a.attempts).slice(0, 12)
  const max = Math.max(1, ...top.map(r => r.attempts))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {top.map(r => {
        const rate = pct(r.completions, r.attempts)
        return (
          <div key={r.campaign_id} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div title={r.campaign} style={{ width: 150, flexShrink: 0, fontSize: 12, color: 'var(--ink-2)', textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.campaign}</div>
            <div title={`${r.attempts} pokusů · ${r.completions} dokončení · ${rate} %`} style={{ position: 'relative', flex: 1, height: 20, background: 'var(--paper-100)', borderRadius: 5, overflow: 'hidden' }}>
              <div style={{ position: 'absolute', inset: 0, width: `${(r.attempts / max) * 100}%`, background: 'rgba(217,119,87,0.24)', borderRadius: 5 }}/>
              <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: `${(r.completions / max) * 100}%`, background: 'linear-gradient(90deg, var(--accent), var(--accent-deep))', borderRadius: 5 }}/>
            </div>
            <div style={{ width: 96, flexShrink: 0, display: 'flex', alignItems: 'baseline', gap: 6, justifyContent: 'flex-end', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
              <span style={{ color: 'var(--ink)', fontWeight: 700 }}>{r.attempts}</span>
              <span style={{ color: 'var(--ink-3)', fontSize: 10 }}>{rate} %</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function PageViewsList({ rows }: { rows: PageViewRow[] }) {
  if (rows.length === 0) return <Empty/>
  const max = Math.max(1, ...rows.map(r => r.views))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {rows.map(r => (
        <div key={r.path} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <code style={{ width: 200, flexShrink: 0, fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'right' }}>{r.path}</code>
          <div style={{ flex: 1, height: 18, background: 'var(--paper-100)', borderRadius: 5, overflow: 'hidden' }}>
            <div style={{ width: `${(r.views / max) * 100}%`, height: '100%', background: 'linear-gradient(90deg, var(--accent), var(--accent-deep))', borderRadius: 5 }}/>
          </div>
          <div title={`${nf(r.visitors)} návštěvníků`} style={{ width: 108, flexShrink: 0, display: 'flex', alignItems: 'baseline', gap: 6, justifyContent: 'flex-end', fontFamily: 'var(--font-mono)', fontSize: 12 }}>
            <span style={{ color: 'var(--ink)', fontWeight: 700 }}>{nf(r.views)}</span>
            <span style={{ color: 'var(--ink-3)', fontSize: 10 }}>· {nf(r.visitors)} 👤</span>
          </div>
        </div>
      ))}
    </div>
  )
}

function CampaignTable({ rows }: { rows: CampaignReportRow[] }) {
  if (rows.length === 0) return <Empty/>
  const maxComp = Math.max(1, ...rows.map(r => r.completions))
  const th: CSSProperties = { fontFamily: 'var(--font-mono)', fontSize: 9, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--ink-3)', fontWeight: 600, padding: '0 7px 6px', textAlign: 'right', whiteSpace: 'nowrap' }
  const td: CSSProperties = { fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink)', padding: '6px 7px', textAlign: 'right', whiteSpace: 'nowrap' }
  return (
    <div style={{ overflowX: 'auto', maxHeight: 260, overflowY: 'auto' }}>
      <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 560 }}>
        <thead><tr style={{ borderBottom: '1px solid var(--line)' }}>
          <th style={{ ...th, textAlign: 'left', paddingLeft: 4 }}>Kampaň</th>
          <th style={{ ...th, textAlign: 'left' }}>Kategorie</th>
          <th style={th}>Pokusy</th><th style={th}>Dokončení</th><th style={th}>Hráči</th><th style={th}>Ø ★</th><th style={th}>Ø skóre</th>
        </tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.campaign_id} style={{ borderBottom: '1px solid var(--line)' }}>
              <td style={{ padding: '6px 7px 6px 4px', fontSize: 12.5, color: 'var(--ink)', maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.campaign}</td>
              <td style={{ padding: '6px 7px', fontSize: 11.5, color: 'var(--ink-3)', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.category}</td>
              <td style={td}>{r.attempts}</td>
              <td style={{ ...td, position: 'relative' }}>
                <span style={{ position: 'relative', zIndex: 1, fontWeight: 700 }}>{r.completions}</span>
                <span aria-hidden style={{ position: 'absolute', right: 7, top: '50%', transform: 'translateY(-50%)', height: 15, width: `${(r.completions / maxComp) * 66}%`, background: 'rgba(217,119,87,0.16)', borderRadius: 4 }}/>
              </td>
              <td style={td}>{r.players}</td>
              <td style={td}>{r.avgStars != null ? r.avgStars.toFixed(2) : '—'}</td>
              <td style={td}>{r.avgScore != null ? r.avgScore.toLocaleString('cs-CZ') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── Interaktivní graf denní řady ──────────────────────────
const SERIES = [
  { key: 'active_users' as const, color: C_ACTIVE, label: 'Aktivní hráči' },
  { key: 'rounds' as const, color: C_ROUNDS, label: 'Kola' },
  { key: 'new_users' as const, color: C_NEW, label: 'Noví uživatelé' },
]
function SeriesChart({ rows }: { rows: DailySeriesRow[] }) {
  const [hover, setHover] = useState<number | null>(null)
  if (rows.length === 0) return <Empty/>
  const max = Math.max(1, ...rows.flatMap(r => [r.active_users, r.rounds, r.new_users]))
  const W = 100, H = 46
  const x = (i: number) => (rows.length === 1 ? W / 2 : (i / (rows.length - 1)) * W)
  const y = (v: number) => H - (v / max) * (H - 3) - 1.5
  const line = (k: keyof DailySeriesRow) => rows.map((r, i) => `${x(i)},${y(Number(r[k]))}`).join(' ')
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const rel = (e.clientX - rect.left) / rect.width
    setHover(Math.max(0, Math.min(rows.length - 1, Math.round(rel * (rows.length - 1)))))
  }
  const hv = hover != null ? rows[hover] : null
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', gap: 14, marginBottom: 8 }}>
        {SERIES.map(s => <Legend key={s.key} color={s.color} label={s.label}/>)}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onMouseMove={onMove} onMouseLeave={() => setHover(null)} style={{ width: '100%', height: 190, overflow: 'visible', cursor: 'crosshair' }}>
        {SERIES.map(s => (
          <polyline key={s.key} points={line(s.key)} fill="none" stroke={s.color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={0.95}/>
        ))}
        {hover != null && <line x1={x(hover)} y1="0" x2={x(hover)} y2={H} stroke="var(--ink-3)" strokeWidth="0.5" strokeDasharray="2 2" vectorEffect="non-scaling-stroke"/>}
      </svg>
      {/* Tečky jako HTML overlay — nezkreslí se roztažením SVG */}
      {hover != null && SERIES.map(s => (
        <span key={s.key} aria-hidden style={{
          position: 'absolute', left: `${x(hover)}%`, top: `${27 + (y(Number(rows[hover][s.key])) / H) * 190}px`,
          width: 7, height: 7, borderRadius: '50%', background: s.color, border: '1.5px solid var(--surface)',
          transform: 'translate(-50%,-50%)', pointerEvents: 'none',
        }}/>
      ))}
      {hv && (
        <div style={{ position: 'absolute', top: 24, left: `min(calc(${(hover! / Math.max(1, rows.length - 1)) * 100}% ), calc(100% - 150px))`, pointerEvents: 'none', background: 'var(--ink-dark, #1a1611)', color: '#f5f1e8', borderRadius: 10, padding: '9px 11px', fontSize: 11.5, boxShadow: 'var(--shadow-lg, 0 8px 24px rgba(0,0,0,.3))', minWidth: 140 }}>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, opacity: 0.6, marginBottom: 5 }}>{hv.day}</div>
          {SERIES.map(s => (
            <div key={s.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, margin: '2px 0' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: s.color }}/>{s.label}</span>
              <b style={{ fontFamily: 'var(--font-serif)' }}>{nf(Number(hv[s.key]))}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// Spojnicový graf denního vývoje odehrání kampaní
const CS_SERIES = [
  { key: 'events' as const, color: C_ACTIVE, label: 'Odehrané události' },
  { key: 'completions' as const, color: C_ROUNDS, label: 'Dokončené kampaně' },
]
function CampaignSeriesChart({ rows }: { rows: CampaignSeriesRow[] }) {
  const [hover, setHover] = useState<number | null>(null)
  if (rows.length === 0 || rows.every(r => r.events === 0 && r.completions === 0)) return <Empty/>
  const max = Math.max(1, ...rows.flatMap(r => [r.events, r.completions]))
  const W = 100, H = 46, CH = 190, TOP = 27
  const x = (i: number) => (rows.length === 1 ? W / 2 : (i / (rows.length - 1)) * W)
  const y = (v: number) => H - (v / max) * (H - 3) - 1.5
  const line = (k: 'events' | 'completions') => rows.map((r, i) => `${x(i)},${y(r[k])}`).join(' ')
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const rel = (e.clientX - rect.left) / rect.width
    setHover(Math.max(0, Math.min(rows.length - 1, Math.round(rel * (rows.length - 1)))))
  }
  const hv = hover != null ? rows[hover] : null
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', gap: 14, marginBottom: 8 }}>
        {CS_SERIES.map(s => <Legend key={s.key} color={s.color} label={s.label}/>)}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onMouseMove={onMove} onMouseLeave={() => setHover(null)} style={{ width: '100%', height: CH, overflow: 'visible', cursor: 'crosshair' }}>
        {CS_SERIES.map(s => (
          <polyline key={s.key} points={line(s.key)} fill="none" stroke={s.color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={0.95}/>
        ))}
        {hover != null && <line x1={x(hover)} y1="0" x2={x(hover)} y2={H} stroke="var(--ink-3)" strokeWidth="0.5" strokeDasharray="2 2" vectorEffect="non-scaling-stroke"/>}
      </svg>
      {hover != null && CS_SERIES.map(s => (
        <span key={s.key} aria-hidden style={{ position: 'absolute', left: `${x(hover)}%`, top: `${TOP + (y(rows[hover][s.key]) / H) * CH}px`, width: 7, height: 7, borderRadius: '50%', background: s.color, border: '1.5px solid var(--surface)', transform: 'translate(-50%,-50%)', pointerEvents: 'none' }}/>
      ))}
      {hv && (
        <div style={{ position: 'absolute', top: 24, left: `min(calc(${(hover! / Math.max(1, rows.length - 1)) * 100}%), calc(100% - 160px))`, pointerEvents: 'none', background: 'var(--ink-dark, #1a1611)', color: '#f5f1e8', borderRadius: 10, padding: '9px 11px', fontSize: 11.5, boxShadow: 'var(--shadow-lg, 0 8px 24px rgba(0,0,0,.3))', minWidth: 150 }}>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, opacity: 0.6, marginBottom: 5 }}>{hv.day}</div>
          {CS_SERIES.map(s => (
            <div key={s.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, margin: '2px 0' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: s.color }}/>{s.label}</span>
              <b style={{ fontFamily: 'var(--font-serif)' }}>{nf(hv[s.key])}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function DailyChart({ rows }: { rows: DailyChallengeRow[] }) {
  if (rows.length === 0) return <Empty/>
  const max = Math.max(1, ...rows.map(r => r.players))
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 120 }}>
      {rows.map(r => (
        <div key={r.day} title={`${r.day}: ${r.players} hráčů${r.avg_score != null ? `, ø ${r.avg_score}` : ''}`}
          style={{ flex: 1, minWidth: 0, height: `${(r.players / max) * 100}%`, minHeight: 2, background: 'linear-gradient(180deg, var(--accent), var(--accent-deep))', borderRadius: '3px 3px 0 0', opacity: 0.9 }}/>
      ))}
    </div>
  )
}

function Legend({ color, label }: { color: string; label: string }) {
  return <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--ink-2)' }}><span style={{ width: 9, height: 9, borderRadius: '50%', background: color }}/>{label}</span>
}

const dateInput: CSSProperties = { border: '1px solid var(--line)', borderRadius: 8, padding: '5px 8px', fontSize: 12.5, color: 'var(--ink)', background: 'var(--surface)', fontFamily: 'var(--font-sans)' }

// Hodinový sloupcový graf (zobrazení/hod), červeně neobvyklé špičky (možný bot).
function HourlyChart({ rows }: { rows: HourlyRow[] }) {
  if (!rows.length) return <Empty/>
  const views = rows.map(r => r.views)
  const max = Math.max(1, ...views)
  const nonzero = [...views].filter(v => v > 0).sort((a, b) => a - b)
  const median = nonzero.length ? nonzero[Math.floor(nonzero.length / 2)] : 0
  const spikeAt = Math.max(8, median * 3)
  const totalViews = views.reduce((a, b) => a + b, 0)
  const totalNew = rows.reduce((a, r) => a + r.new_users, 0)
  const peak = rows.reduce((p, r) => (r.views > p.views ? r : p), rows[0])
  const fmt = (iso: string) => new Date(iso).toLocaleString('cs-CZ', { day: '2-digit', month: '2-digit', hour: '2-digit', hour12: false }).replace(',', '') + ':00'
  const every = Math.max(1, Math.ceil(rows.length / 8))
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: rows.length > 60 ? 1 : 2, height: 140 }}>
        {rows.map((r, i) => {
          const spike = r.views > 0 && r.views >= spikeAt
          return (
            <div key={i} title={`${fmt(r.hour)} — ${r.views} zobrazení · ${r.new_users} nových · ${r.active} aktivních`}
              style={{ flex: 1, minWidth: 0, height: `${(r.views / max) * 100}%`, minHeight: r.views > 0 ? 2 : 0,
                background: spike ? 'linear-gradient(180deg,#e06b57,#c0392b)' : 'linear-gradient(180deg, var(--accent), var(--accent-deep))',
                borderRadius: '3px 3px 0 0', opacity: 0.92 }}/>
          )
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--ink-3)' }}>
        {rows.filter((_, i) => i % every === 0).map((r, i) => <span key={i}>{new Date(r.hour).toLocaleTimeString('cs-CZ', { hour: '2-digit', hour12: false })}</span>)}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12, fontSize: 11.5, color: 'var(--ink-2)' }}>
        <span>Σ zobrazení: <b>{nf(totalViews)}</b></span>
        <span>Σ noví: <b>{nf(totalNew)}</b></span>
        <span>Špička: <b>{peak ? fmt(peak.hour) : '—'}</b> ({nf(peak?.views ?? 0)})</span>
        <Legend color="#c0392b" label="neobvyklá špička (možný bot)"/>
      </div>
    </div>
  )
}
