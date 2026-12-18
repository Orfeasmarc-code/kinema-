import { useRef, useState, type PointerEvent, type TouchEvent } from 'react'
import { formatEstimate } from '../calibration/scale'
import { magnitude, type Vector } from '../physics/kinematics'
import { useCanvas } from '../ui/canvas'
import type { Analysis, Model, Row } from './model'

const plots = ['y(t)', 'x(t)', 'v(t)', 'a(t)', 'y(x)'] as const
type PlotName = typeof plots[number]
type Reading = { value: number, sigma: number | null }
export function display(v?: Reading | null) {
  if (!v) return '—'
  return v.sigma == null ? Number(v.value.toPrecision(5)) + ' ± ?' :
    formatEstimate({ value: v.value, sigma: v.sigma })
}

function read(v: Vector | null, axis: string) {
  if (!v) return null
  return axis === 'norm' ? magnitude(v) : axis === 'x'
    ? { value: v.value.x, sigma: Math.sqrt(v.covariance.xx) }
    : { value: v.value.y, sigma: Math.sqrt(v.covariance.yy) }
}

function curve(fit: Model, plot: PlotName, t: number, sine: boolean, component: string) {
  const { linear, projectile, harmonic } = fit
  const u = t - fit.start
  const x = linear && linear.x0.value + linear.v.value * u
  const y = projectile && projectile.y0.value + projectile.vy.value * u + projectile.ay.value * u * u / 2
  if (sine && harmonic && plot[0] === harmonic.axis && plot !== 'y(x)') {
    const angle = 2 * Math.PI * harmonic.frequency.value * u
    return { x: t, y: harmonic.c + harmonic.a * Math.sin(angle) + harmonic.b * Math.cos(angle) }
  }
  if (plot === 'x(t)') return { x: t, y: x }
  if (plot === 'y(t)' || plot === 'y(x)') return { x: plot === 'y(x)' ? x : t, y }
  if (!projectile || !linear) return null
  const vx = plot === 'v(t)' ? linear.v.value : 0
  const vy = plot === 'v(t)' ? projectile.vy.value + projectile.ay.value * u : projectile.ay.value
  return { x: t, y: component === 'norm' ? Math.hypot(vx, vy) : component === 'x' ? vx : vy }
}

export function Plot({ data, frame, step, scaled }: {
  data: Analysis, frame: number | null, step: (frame: number) => void, scaled: boolean
}) {
  const [plot, setPlot] = useState<PlotName>('y(t)')
  const [component, setComponent] = useState('norm')
  const [zoom, setZoom] = useState(1)
  const [sine, setSine] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const pinch = useRef<{ distance: number, zoom: number } | null>(null)
  const targets = useRef<{ x: number, y: number, frame: number }[]>([])
  const { results, fits } = data
  const trajectory = plot === 'y(x)'
  const derivative = plot === 'v(t)' || plot === 'a(t)'
  const units = plot === 'v(t)' ? 'm/s' : plot === 'a(t)' ? 'm/s²' : scaled ? 'm' : 'px'
  const axis = derivative ? component : plot[0]!
  const get = (r: Row) => plot === 'v(t)' ? r.velocityMps : plot === 'a(t)' ? r.accelerationMps2 : r.positionM
  const selected = results.findIndex(r => r.frame === frame)
  const row = results[selected]
  const count = Math.max(3, Math.ceil(results.length / zoom))
  const start = drag ?? Math.max(0, Math.min(results.length - count, selected - Math.floor(count / 2)))
  const visible = results.slice(start, start + count)
  const canZoom = zoom * 3 < results.length
  const showSine = !derivative && !trajectory && axis === data.settings.harmonicAxis && fits.some(f => f?.harmonic)
  const ref = useCanvas((ctx, w, h) => {
    targets.current = []
    const pts = visible.map(r => {
      const q = get(r)
      const val = read(q, axis)
      const raw = !derivative && scaled && data.settings.smoothing ? read(r.raw, axis) : null
      return { x: trajectory ? (q ?? r.raw).value.x : r.t, val, raw, r }
    })
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity
    for (const p of pts) {
      xmin = Math.min(xmin, p.x)
      xmax = Math.max(xmax, p.x)
      for (const v of [p.val, p.raw]) if (v) {
        ymin = Math.min(ymin, v.value - (v.sigma ?? 0))
        ymax = Math.max(ymax, v.value + (v.sigma ?? 0))
      }
    }
    ctx.font = '11px monospace'
    ctx.fillStyle = '#b3c5df'
    if (!Number.isFinite(ymin)) {
      ctx.fillText('Insufficient continuous samples', 16, 55)
      return
    }
    if (xmin === xmax) { xmin -= 0.5; xmax += 0.5 }
    const pad = (ymax - ymin) * 0.08 || 0.1
    ymin -= pad; ymax += pad
    const px = (x: number) => 56 + (x - xmin) / (xmax - xmin) * (w - 78)
    const py = (y: number) => h - 30 - (y - ymin) / (ymax - ymin) * (h - 46)
    const label = (v: number) => String(+v.toPrecision(3))
    ctx.textAlign = 'right'
    for (let i = 0; i <= 4; i++) {
      const y = ymin + (ymax - ymin) * i / 4
      ctx.fillStyle = '#253347'
      ctx.fillRect(53, py(y), w - 67, 1)
      ctx.fillStyle = '#abbed7'
      ctx.fillText(label(y), 48, py(y) + 4, 45)
    }
    ctx.textAlign = 'center'
    for (let i = 0; i <= 2; i++) {
      const x = xmin + (xmax - xmin) * i / 2
      ctx.fillText(label(x), px(x), h - 9, 42)
    }
    ctx.beginPath()
    ctx.rect(49, 5, w - 58, h - 30)
    ctx.clip()
    const stride = Math.max(1, Math.ceil(pts.length / (2 * w)))
    const drawn = pts.filter((p, i) => !(i % stride) || p.r === row || i === pts.length - 1)
    // Connect error bounds only inside the same continuous time segment.
    if (!trajectory) {
      ctx.fillStyle = '#59e5c722'
      for (let i = 1; i < drawn.length; i++) {
        const a = drawn[i - 1]!, b = drawn[i]!
        if (a.r.segment !== b.r.segment || a.val?.sigma == null || b.val?.sigma == null) continue
        ctx.beginPath()
        ctx.moveTo(px(a.x), py(a.val.value + a.val.sigma))
        ctx.lineTo(px(b.x), py(b.val.value + b.val.sigma))
        ctx.lineTo(px(b.x), py(b.val.value - b.val.sigma))
        ctx.lineTo(px(a.x), py(a.val.value - a.val.sigma))
        ctx.fill()
      }
    }
    for (const p of drawn) {
      if (p.raw) {
        ctx.fillStyle = '#8396b6'
        ctx.fillRect(px(trajectory ? p.r.raw.value.x : p.x) - 2, py(p.raw.value) - 2, 4, 4)
      }
      if (!p.val) continue
      const x = px(p.x), y = py(p.val.value), sigma = p.val.sigma ?? 0
      targets.current.push({ x, y, frame: p.r.frame })
      ctx.fillStyle = '#59e5c745'
      ctx.fillRect(x - 1.5, py(p.val.value + sigma), 3, py(p.val.value - sigma) - py(p.val.value + sigma))
      ctx.fillStyle = '#70f0d1'
      if (p.r.manual) ctx.fillRect(x - 2.5, y - 2.5, 5, 5)
      else {
        ctx.beginPath()
        ctx.arc(x, y, 2.7, 0, 2 * Math.PI)
        ctx.fill()
      }
      if (p.r === row) {
        ctx.strokeStyle = '#fff'
        ctx.beginPath()
        ctx.arc(x, y, 6, 0, 2 * Math.PI)
        ctx.stroke()
      }
    }
    ctx.strokeStyle = '#ffbd70'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    for (let i = 0; i < visible.length;) {
      const first = visible[i]!
      while (i < visible.length && visible[i]!.segment === first.segment) i++
      const fit = fits[first.segment]
      if (!fit) continue
      const end = visible[i - 1]!.t
      for (let j = 0; j <= 180; j++) {
        const p = curve(fit, plot, first.t + (end - first.t) * j / 180, showSine && sine, component)
        if (p?.x == null || p.y === null) break
        if (!j) ctx.moveTo(px(p.x), py(p.y))
        else ctx.lineTo(px(p.x), py(p.y))
      }
    }
    ctx.stroke()
  })

  function inspect(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    let nearest = Infinity, target = frame
    for (const p of targets.current) {
      const d = Math.hypot(e.clientX - rect.left - p.x, trajectory ? e.clientY - rect.top - p.y : 0)
      if (d < nearest) { nearest = d; target = p.frame }
    }
    if (target !== frame && target !== null) step(target)
  }
  function pinchZoom(e: TouchEvent) {
    if (e.touches.length !== 2) { pinch.current = null; return }
    const a = e.touches[0]!, b = e.touches[1]!
    const distance = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
    if (!pinch.current) pinch.current = { distance, zoom }
    else setZoom(Math.max(1, Math.min(results.length / 3, pinch.current.zoom * distance / pinch.current.distance)))
  }
  return <>
    <div className="switch plots">{plots.map(p => <button key={p} aria-pressed={p === plot}
      disabled={['v(t)', 'a(t)'].includes(p) && !(scaled && data.ratio)} onClick={() => setPlot(p)}>{p}</button>)}</div>
    {derivative && <div className="switch plots">{['norm', 'x', 'y'].map(c => <button key={c}
      aria-pressed={component === c} onClick={() => setComponent(c)}>{c === 'norm' ? 'Magnitude' : c}</button>)}</div>}
    <div className="row">
      <span className="mono">{units} / {trajectory ? units : data.ratio ? 'physical s' : 'media s'}</span>
      <div className="switch">
        <button aria-label="Zoom plot out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom / 2))}>−</button>
        <button aria-label="Zoom plot in" disabled={!canZoom} onClick={() => setZoom(zoom * 2)}>+</button>
      </div>
    </div>
    <canvas className="plot" ref={ref} aria-label={plot + ' in ' + units}
      onTouchStart={pinchZoom} onTouchMove={pinchZoom} onTouchEnd={pinchZoom}
      onPointerDown={e => {
        if (!e.isPrimary) return
        setDrag(start); e.currentTarget.setPointerCapture(e.pointerId); inspect(e)
      }}
      onPointerMove={e => { if (drag !== null && !pinch.current && e.isPrimary) inspect(e) }}
      onLostPointerCapture={() => setDrag(null)}/>
    <div className="row">
      <p>■ Manual · ● NCC · ±1σ {data.settings.smoothing && !derivative && ' · Gray raw'} {scaled && data.ratio && <span className="warning"> · ━ Fit</span>}</p>
      {showSine && <label><input type="checkbox" checked={sine} onChange={e => setSine(e.target.checked)}/> Sine</label>}
    </div>
    <div className="readout">
      {row ? <>
        <span>Frame {row.frame} · {row.t.toFixed(4)} s</span>
        {trajectory && <span>x = {display(read(row.positionM, 'x'))} {units}</span>}
        <span>{plot} = {display(read(get(row), axis))} {units}</span>
        {!!row.flags.length && <p>{row.flags.join(' · ')}</p>}
        {row.kineticJ && <span>K = {display(row.kineticJ)} J</span>}
        {row.potentialJ && <span>U = {display(row.potentialJ)} J</span>}
        {row.mechanicalJ != null && <span>K + U = {+row.mechanicalJ.toPrecision(5)} J</span>}
      </> : <p>Tap the plot to inspect a point.</p>}
    </div>
    <input type="range" min={0} max={results.length - 1} value={Math.max(0, selected)}
      aria-label="Inspect tracked sample" onChange={e => step(results[+e.target.value]!.frame)}/>
  </>
}
