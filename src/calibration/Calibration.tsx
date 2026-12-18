import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Overlay, type Endpoint, type Pair } from './Overlay'
import { calibrate, clampPoint, formatEstimate, type Size } from './scale'

type Props = {
  active: boolean, surface: HTMLVideoElement | HTMLCanvasElement, image: Size, frame: number | null,
  verified: boolean, busy: boolean, anchor: number | null, setAnchor: (index: number | null) => void,
  onScale: (scale: ReturnType<typeof calibrate>) => void, revisit: () => void
}

const nudges = [['←', -1, 0], ['↑', 0, -1], ['↓', 0, 1], ['→', 1, 0]] as const

export function Calibration({ active, surface, image, frame, verified, busy, anchor, setAnchor, revisit, onScale }: Props) {
  const [points, setPoints] = useState<Pair>([null, null])
  const [history, setHistory] = useState<Pair[]>([])
  const [selected, select] = useState<Endpoint>(0)
  const [length, setLength] = useState('1.00')
  const [unit, setUnit] = useState<'m' | 'cm'>('m')
  const metres = Number(length) / (unit === 'cm' ? 100 : 1)
  const [a, b] = points
  const scale = useMemo(() => a && b && calibrate(a, b, metres), [a, b, metres])
  useEffect(() => onScale(scale), [onScale, scale])
  if (!active) return null
  const locked = !verified || (anchor !== null && frame !== anchor)
  const current = points[selected]

  function commit(pair: Pair, endpoint: Endpoint) {
    if (locked) return
    setHistory([...history.slice(-39), points])
    setPoints(pair)
    select(endpoint)
    setAnchor(frame)
  }

  function nudge(dx: number, dy: number) {
    const p = current ?? { x: image.width * (selected ? 0.75 : 0.25), y: image.height / 2 }
    const pair: Pair = [...points]
    pair[selected] = clampPoint({ x: p.x + dx, y: p.y + dy }, image)
    commit(pair, selected)
  }

  return <section className="panel calibration" aria-label="Spatial calibration">
    {!locked && createPortal(<Overlay surface={surface} image={image} points={points} selected={selected}
      commit={commit}/>, surface.parentElement!)}
    <div className="row">
      <h2>Reference length</h2>
      <input type="number" aria-label="Reference length" inputMode="decimal" min="0" step="any"
        value={length} onChange={e => setLength(e.target.value)}/>
      <div className="switch">
        {(['m', 'cm'] as const).map(u => <button key={u} aria-pressed={unit === u} onClick={() => {
          if (unit === u) return
          if (length) setLength(String(Number((metres * (u === 'cm' ? 100 : 1)).toPrecision(12))))
          setUnit(u)
        }}>{u}</button>)}
      </div>
    </div>
    {locked ? <div className="row" role="status">
      <p>{busy ? 'Checking decoded frame…' : 'Calibration needs a verified frame. Choose a frame in Video or try again.'}</p>
      {frame !== null && <button className="action" disabled={busy} onClick={revisit}>
        {anchor === null ? 'Verify frame' : 'Return to frame ' + anchor}</button>}
    </div> : <>
      <p>Frame {frame} · {!a || !b ? 'Tap two points on a known length. Hold to magnify.' : 'Drag a point or select one and nudge by 1 px.'}</p>
      <div className="row nudge">
        <div className="switch">{([0, 1] as const).map(i => <button key={i} aria-pressed={selected === i}
          onClick={() => select(i)}>{i ? 'P₂' : 'P₁'}</button>)}</div>
        {nudges.map(([label, x, y]) => <button key={label} className="action" onClick={() => nudge(x, y)}
          aria-label={'Nudge P' + (selected + 1) + ' ' + label}>{label}</button>)}
      </div>
      <div className="row">
        <span className="mono">{current ? current.x.toFixed(1) + ', ' + current.y.toFixed(1) + ' px' : 'Unplaced'}</span>
        <button className="link" disabled={!history.length} onClick={() => {
          const previous = history[history.length - 1]!
          setPoints(previous)
          setHistory(history.slice(0, -1))
          if (!previous.some(Boolean)) setAnchor(null)
        }}>Undo</button>
        <button className="link" disabled={!a && !b} onClick={() => {
          setAnchor(null)
          setPoints([null, null])
          setHistory([])
          select(0)
        }}>Reset</button>
      </div>
    </>}
    {(!(metres > 0) || a && b && !scale) && <p className="warning" role="alert">Use a positive length and separate the endpoints by more than their combined uncertainty (2.12 px).</p>}
    {scale && <div className="readout" role="status">
      <div>{formatEstimate(scale.scalePxPerM)} px/m</div>
      <div>{formatEstimate(scale.scaleMPerPx)} m/px</div>
      <p>{scale.pixels.toFixed(1)} px · Placement only, ±1.5 px per endpoint (1σ, independent). Reference uncertainty unknown.</p>
      {scale.short && <p className="warning">Short baseline. Use a longer reference to reduce uncertainty.</p>}
    </div>}
    <details><summary>Calibration assumptions</summary>
      <p>Use a fixed camera and a reference in the plane of motion. Analysis starts at the first tracked point. Tilt, lens distortion, perspective and rolling shutter can bias scale. Recalibrate after panning or zooming.</p>
    </details>
  </section>
}
