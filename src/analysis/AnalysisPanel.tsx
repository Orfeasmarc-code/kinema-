import { useMemo, type Dispatch, type SetStateAction } from 'react'
import { Export } from '../export/Export'
import type { Surface } from '../tracking/crop'
import { analyze, type Model, type Session, type Settings } from './model'
import { display, Plot } from './Plot'

function Fits({ fit, vertical }: { fit: Model, vertical: boolean }) {
  const { linear, projectile, harmonic } = fit
  const r2 = (n: number | null) => n === null ? '—' : n.toFixed(5)
  return <>
    <p>Raw fit · Frames {fit.first}–{fit.last} · t₀ = {fit.start.toFixed(4)} s</p>
    {linear ? <div className="readout">
      <strong>Linear x · R² {r2(linear.r2)}</strong>
      <span>v = {display(linear.v)} m/s</span>
    </div> : <p>Linear fit needs two continuous points.</p>}
    {projectile ? <div className="readout">
      <strong>Projectile y · R² {r2(projectile.r2)}</strong>
      <span>aᵧ = {display(projectile.ay)} m/s²</span>
      {vertical && projectile.ay.value < 0 && <strong className="warning">Measured g = {display({
        ...projectile.ay, value: -projectile.ay.value })} m/s²</strong>}
      <span>v₀ᵧ = {display(projectile.vy)} m/s</span>
      <span>Apex y = {display(projectile.apex)} m</span>
      {projectile.extrapolated && <p className="warning">Apex extrapolated beyond the measured interval.</p>}
      {!projectile.apex && <p>Downward curvature unresolved.</p>}
    </div> : <p>Projectile fit needs three continuous points.</p>}
    {harmonic ? <div className="readout">
      <strong>Harmonic {harmonic.axis} · R² {r2(harmonic.r2)}</strong>
      <span>T = {display(harmonic.period)} s</span>
      <span>f = {display(harmonic.frequency)} Hz</span>
      <span>A = {display(harmonic.amplitude)} m</span>
    </div> : <p>Period unresolved. Use at least eight points over a full cycle.</p>}
  </>
}

type Props = {
  session: Session, surface: Surface, settings: Settings, change: Dispatch<SetStateAction<Settings>>,
  frame: number | null, verified: boolean, step: (frame: number) => void
}

export function AnalysisPanel({ session, surface, settings, change, frame, verified, step }: Props) {
  const data = useMemo(() => analyze(session, settings), [session, settings])
  const { results, fits, ratio, origin, impacts } = data
  const { scale, audio } = session
  const row = results.find(r => r.frame === frame)
  const fit = fits[row?.segment ?? 0]
  const set = (patch: Partial<Settings>) => change({ ...settings, ...patch })
  return <section className="panel analysis" aria-label="Motion analysis">
    <div className="row">
      <h2>Motion analysis</h2>
      <span className="mono">{results.length} points</span>
    </div>
    {!results.length && <p>Mark an object in Track or review impacts in Audio to begin.</p>}
    {!scale && !!results.length && <p className="warning">Pixel view · Set a reference in Calibrate for SI measurements.</p>}
    {session.fps && session.inspection?.rate.fps ? <p>Capture confirmed · {session.fps} fps · {ratio?.toPrecision(4)} physical s per media s</p>
      : <label><input type="checkbox" checked={settings.realTime} onChange={e => set({ realTime: e.target.checked })}/>
        Confirm real-time playback</label>}
    {!ratio && <p className="warning">Confirm real time for physical results. For slow motion, confirm capture FPS in Video instead.</p>}
    {!!results.length && <>
      <Plot key={String(!!ratio)} data={data} frame={frame} step={step} scaled={!!scale}/>
      {frame !== null && !verified && <p role="status">Frame {frame} · Waiting for a verified image.</p>}
      {scale && <div className="row">
        <label><input type="checkbox" checked={settings.smoothing} onChange={e => set({ smoothing: e.target.checked })}/>
          Savitzky–Golay</label>
        <span className="mono">{settings.smoothing ? settings.windowFrames + ' points · degree ' + settings.degree : 'Raw differences'}</span>
      </div>}
      <details>
        <summary>Origin, axes, smoothing and energy</summary>
        <div className="settings">
          <div className="row">
            <span>Origin · frame {origin?.frame}</span>
            <button className="action" disabled={!row} onClick={() => set({ origin: row!.frame })}>Use selected</button>
            <button className="link" onClick={() => set({ origin: null })}>First</button>
          </div>
          <label>Axis tilt (° CCW) <input aria-label="Axis tilt" type="number" step="any" defaultValue={settings.tilt}
            onChange={e => set({ tilt: +e.target.value, vertical: false })}/></label>
          <p>At 0°, +x points right and +y points up. Confirm alignment for gravity, potential energy and video restitution.</p>
          <div className="row">
            <label>Window <select value={settings.windowFrames} onChange={e => set({ windowFrames: +e.target.value })}>
              {[5, 7, 9, 11, 15, 21].map(n => <option key={n}>{n}</option>)}</select></label>
            <label>Degree <select value={settings.degree} onChange={e => set({ degree: +e.target.value })}>
              {[2, 3].map(n => <option key={n}>{n}</option>)}</select></label>
          </div>
          <p>Longer windows can hide short events. Insufficient support leaves gaps. Fits always use raw points.</p>
          <label>Mass (kg) <input type="number" inputMode="decimal" min="0" step="any" value={settings.mass}
            onChange={e => set({ mass: e.target.value })}/></label>
          <label>Mass σ (kg) <input type="number" inputMode="decimal" min="0" step="any" value={settings.massSigma}
            onChange={e => set({ massSigma: e.target.value })}/></label>
          <p>Translational K and U relative to the selected origin. Standard g = 9.80665 m/s².</p>
        </div>
      </details>
      <label><input type="checkbox" checked={settings.vertical} onChange={e => set({ vertical: e.target.checked })}/>
        Confirm +y is vertical</label>
      {scale && ratio && <>
        <div className="row">
          <h2>Model fits</h2>
          <label>Pendulum <select value={settings.harmonicAxis} onChange={e => set({ harmonicAxis: e.target.value === 'x' ? 'x' : 'y' })}>
            <option>x</option><option>y</option></select></label>
        </div>
        {fit && <Fits fit={fit} vertical={settings.vertical}/>}
      </>}
    </>}
    <h2>Acoustic bounces</h2>
    {impacts.length < 2 ? <p>Mark two impacts in Audio for height, three for restitution.</p> : <>
      <p>{audio?.alignment === null ? 'Audio-relative only. Video sync unknown. ' : ''}
        Review peaks in Audio. Assumes free flight between equal elevations and g = 9.80665 m/s².</p>
      {audio?.alignment != null && <label><input type="checkbox" checked={settings.split}
        onChange={e => set({ split: e.target.checked })}/> Split motion at aligned impacts</label>}
      <label>Extra timing σ (ms) <input type="number" inputMode="decimal" min="0" step="any"
        value={settings.timingMs} onChange={e => set({ timingMs: e.target.value })}/></label>
      <p>Independent sample rounding plus extra timing error. Sync, codec and sound path biases excluded.</p>
      <div className="bounces">{data.bounces.map((bounce, i) => <div key={i} className="readout">
        <strong>Impacts {i + 1} → {i + 2}</strong>
        {!bounce ? <span>Interval unresolved</span> : <>
          <span>Δt = {display(bounce.interval)} s</span>
          <span>h = {display(bounce.height)} m</span>
          {bounce.e && <span>e = {display(bounce.e)} {bounce.e.value > 1 && ' · Check impact order or added energy'}</span>}
        </>}
      </div>)}</div>
    </>}
    {!!data.collisions.length && <>
      <p>Video restitution · Fixed horizontal surface, normal velocities fitted at contact</p>
      {data.collisions.map(c => <p key={c.impact}>Impact {c.impact + 1} · e = {display(c.restitution)} {c.flags.join(', ')}</p>)}
    </>}
    <details><summary>Uncertainty and limits</summary>
      <p>1σ assumes independent 1.5 px placements, shared scale and tracked origin, fixed axes and timestamps. Unknown ruler tolerance, perspective, timing drift and model mismatch are excluded. Confidence measures match similarity and ambiguity. It is not a probability. A dash means unavailable.</p>
    </details>
    <Export session={session} analysis={data} frame={verified ? frame : null} surface={surface}/>
  </section>
}
