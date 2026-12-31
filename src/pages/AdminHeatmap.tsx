import { useEffect, useRef, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { getReportClickRoutes, getReportClickHeatmap, type ClickRouteRow, type ClickHeatmap } from '@/lib/supabase'

type Device = 'desktop' | 'mobile'
const PERIODS = [7, 30, 90] as const

// Barevný přechod pro heatmapu (modrá → tyrkys → zelená → žlutá → červená)
function gradientLUT(): Uint8ClampedArray {
  const c = document.createElement('canvas'); c.width = 256; c.height = 1
  const ctx = c.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 256, 0)
  g.addColorStop(0.0, '#2b5bd7'); g.addColorStop(0.35, '#2bb6c9')
  g.addColorStop(0.55, '#7ed957'); g.addColorStop(0.75, '#f2c14e'); g.addColorStop(1.0, '#e0392b')
  ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 1)
  return ctx.getImageData(0, 0, 256, 1).data
}

function drawHeat(canvas: HTMLCanvasElement, cells: [number, number, number][], radius: number) {
  const W = canvas.width, H = canvas.height
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, W, H)
  if (!cells.length) return
  const max = Math.max(1, ...cells.map(c => c[2]))
  for (const [gx, gy, n] of cells) {
    const x = (gx + 0.5) / 100 * W, y = (gy + 0.5) / 100 * H
    const a = Math.min(1, 0.25 + (n / max) * 0.75)
    const grd = ctx.createRadialGradient(x, y, 0, x, y, radius)
    grd.addColorStop(0, `rgba(0,0,0,${a})`); grd.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2); ctx.fill()
  }
  const img = ctx.getImageData(0, 0, W, H), px = img.data, lut = gradientLUT()
  for (let i = 0; i < px.length; i += 4) {
    const alpha = px[i + 3]; if (alpha === 0) continue
    const o = alpha * 4
    px[i] = lut[o]; px[i + 1] = lut[o + 1]; px[i + 2] = lut[o + 2]
    px[i + 3] = Math.min(225, alpha + 50)
  }
  ctx.putImageData(img, 0, 0)
}

export default function AdminHeatmapPage() {
  const { isAdmin, loading } = useAuth()
  const navigate = useNavigate()
  const [routes, setRoutes] = useState<ClickRouteRow[]>([])
  const [route, setRoute] = useState<string>('')
  const [device, setDevice] = useState<Device>('desktop')
  const [days, setDays] = useState<number>(30)
  const [data, setData] = useState<ClickHeatmap>({ total: 0, cells: [], labels: [] })
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => { if (!loading && !isAdmin) navigate('/menu') }, [loading, isAdmin])

  useEffect(() => {
    getReportClickRoutes(days).then(r => {
      setRoutes(r)
      setRoute(prev => prev || r[0]?.route || '')
    }).catch(() => {})
  }, [days])

  const load = useCallback(async () => {
    if (!route) { setData({ total: 0, cells: [], labels: [] }); return }
    setBusy(true)
    try { setData(await getReportClickHeatmap(route, device, days)) } finally { setBusy(false) }
  }, [route, device, days])
  useEffect(() => { load() }, [load])

  const W = device === 'mobile' ? 300 : 920
  const H = device === 'mobile' ? 620 : 575
  useEffect(() => {
    if (canvasRef.current) drawHeat(canvasRef.current, data.cells, device === 'mobile' ? 15 : 22)
  }, [data, device, W, H])

  const total = data.total
  const sel = routes.find(r => r.route === route)

  return (
    <div style={{ minHeight: '100vh', background: 'var(--paper-200)' }}>
      <header style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: 'calc(13px + env(safe-area-inset-top,0px)) 24px 13px', background: 'color-mix(in srgb, var(--surface) 86%, transparent)', backdropFilter: 'blur(10px)', borderBottom: '1px solid var(--line)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button className="btn btn-ghost" style={{ padding: '7px 12px', fontSize: 13 }} onClick={() => navigate('/admin/reports')}>← Reporting</button>
          <h1 style={{ fontFamily: 'var(--font-serif)', fontSize: 19, margin: 0 }}>Heatmapa kliků</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', background: 'var(--paper-200)', borderRadius: 10, padding: 4, gap: 4 }}>
            {(['desktop', 'mobile'] as const).map(d => (
              <button key={d} onClick={() => setDevice(d)} style={seg(device === d)}>{d === 'desktop' ? '🖥 Web' : '📱 Mobil'}</button>
            ))}
          </div>
          <div style={{ display: 'flex', background: 'var(--paper-200)', borderRadius: 10, padding: 4, gap: 4 }}>
            {PERIODS.map(p => <button key={p} onClick={() => setDays(p)} style={seg(days === p)}>{p} dní</button>)}
          </div>
        </div>
      </header>

      <div style={{ maxWidth: 1360, margin: '0 auto', padding: '18px 22px 48px', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 320px', gap: 16, alignItems: 'start' }}>
        {/* Levý: výběr obrazovky + mapa */}
        <section style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
            <select value={route} onChange={e => setRoute(e.target.value)} style={{ border: '1px solid var(--line-strong)', borderRadius: 9, padding: '7px 10px', fontSize: 13, background: 'var(--surface)', color: 'var(--ink)', maxWidth: '100%' }}>
              {routes.length === 0 && <option value="">(zatím žádné kliky)</option>}
              {routes.map(r => <option key={r.route} value={r.route}>{r.route} · {r.total}×</option>)}
            </select>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink-3)' }}>
              {busy ? 'načítám…' : `${total} kliků · ${device === 'mobile' ? (sel?.mobile ?? 0) : (sel?.web ?? 0)} na tomto zařízení`}
            </span>
          </div>

          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <div style={{ position: 'relative', width: '100%', maxWidth: device === 'mobile' ? 300 : 920, aspectRatio: `${W} / ${H}`, background: 'repeating-linear-gradient(0deg, var(--paper-100), var(--paper-100) 1px, transparent 1px, transparent 40px), repeating-linear-gradient(90deg, var(--paper-100), var(--paper-100) 1px, transparent 1px, transparent 40px), var(--paper-200)', border: '1px solid var(--line-strong)', borderRadius: device === 'mobile' ? 26 : 12, overflow: 'hidden' }}>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)', fontFamily: 'var(--font-mono)', fontSize: 11, pointerEvents: 'none' }}>
                {total === 0 && !busy && 'žádné kliky pro tuto obrazovku'}
              </div>
              <canvas ref={canvasRef} width={W} height={H} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}/>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, fontSize: 11, color: 'var(--ink-3)' }}>
            <span>méně</span>
            <span style={{ flex: 1, height: 8, borderRadius: 999, background: 'linear-gradient(90deg,#2b5bd7,#2bb6c9,#7ed957,#f2c14e,#e0392b)' }}/>
            <span>více kliků</span>
          </div>
        </section>

        {/* Pravý: na co lidé klikali + % */}
        <section style={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 16, padding: 16 }}>
          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--ink-3)', margin: '0 0 12px' }}>Na co lidé klikali</p>
          {data.labels.length === 0 ? (
            <div style={{ color: 'var(--ink-3)', fontSize: 13 }}>Zatím žádná data.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {data.labels.map(([label, n], i) => {
                const pct = total > 0 ? Math.round((n / total) * 100) : 0
                return (
                  <div key={i}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, color: 'var(--ink-2)', marginBottom: 3 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
                      <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--ink)', flexShrink: 0 }}>{pct}% · {n}</span>
                    </div>
                    <div style={{ height: 6, borderRadius: 999, background: 'var(--paper-300)', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${pct}%`, background: 'var(--accent)', borderRadius: 999 }}/>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}

function seg(active: boolean): React.CSSProperties {
  return { border: 'none', padding: '6px 13px', borderRadius: 7, cursor: 'pointer', fontSize: 13, background: active ? 'var(--accent)' : 'transparent', color: active ? '#fff' : 'var(--ink-2)', fontWeight: active ? 700 : 500 }
}
