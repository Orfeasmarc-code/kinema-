import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { Overlay } from '../calibration/Overlay'
import { clampPoint, type Point, type Size } from '../calibration/scale'
import type { Timeline } from '../video/timeline'
import { capture, type Surface } from './crop'
import { predict } from './ncc'
import { current, edit, manual, undo, type Job, type Reply, type Track } from './track'

type Props = {
  session: string, surface: Surface, image: Size, timeline: Timeline | null, frame: number | null,
  verified: boolean, busy: boolean, step: (frame: number) => void, track: Track,
  setTrack: Dispatch<SetStateAction<Track>>
}

export function Tracker({ session, surface, image, timeline, frame, verified, busy, step, track, setTrack }: Props) {
  const [advance, setAdvance] = useState(false)
  const [stride, setStride] = useState(1)
  const [circular, setCircular] = useState(true)
  const [size, setSize] = useState(image.width >= 900 ? 63 : 31)
  const [message, setMessage] = useState('')
  const [target, setTarget] = useState<number | null>(null)
  const worker = useRef<Worker | null>(null)
  const request = useRef(0)
  const running = target !== null
  const count = track.points.filter(p => p.pointPx).length
  const point = track.points.find(p => p.frame === frame)
  const ready = verified && !busy && frame !== null && !!timeline?.indexed
  const last = (timeline?.count ?? 1) - 1

  function cancel() {
    worker.current?.terminate()
    worker.current = null
    request.current++
  }
  function stop(reason: string) {
    cancel()
    setMessage(reason)
    setTarget(null)
  }
  useLayoutEffect(() => {
    function pause() { if (document.hidden && worker.current) stop('Paused in background. Verify the frame to resume.') }
    document.addEventListener('visibilitychange', pause)
    return () => { cancel(); document.removeEventListener('visibilitychange', pause) }
  }, [])

  function navigate(index: number) {
    setMessage('')
    step(index)
  }

  function start() {
    if (!ready || !point?.pointPx || frame >= last) return
    try {
      const job: Job = { session, circular, revision: track.revision, request: ++request.current, type: 'seed', frame,
        ...capture(surface, image, point.pointPx, size, 0) }
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      worker.current = w
      w.onerror = () => { if (worker.current === w) stop('Tracker unavailable. Continue manually.') }
      w.postMessage(job, [job.luma.buffer])
      setMessage('')
      setTarget(frame + 1)
      step(frame + 1)
    } catch { stop('Choose a smaller patch away from the image edge or continue manually.') }
  }

  useEffect(() => {
    const w = worker.current
    if (!w || target === null || busy || !timeline) return
    if (frame !== target || !ready) return stop('Paused. Verify this frame before continuing.')
    if (point?.source === 'manual') return stop('Manual anchor reached. Start again from this point.')
    const prev = track.points.find(p => p.frame === frame - 1)?.pointPx
    const earlier = timeline.gapAfter?.(frame - 2) ? null : track.points.find(p => p.frame === frame - 2)?.pointPx
    if (!prev || timeline.gapAfter?.(frame - 1)) return stop('Timing gap. Mark a new anchor.')
    const time = timeline.time
    const ratio = earlier ? (time(frame) - time(frame - 1)) / (time(frame - 1) - time(frame - 2)) : 1
    const resolution = Math.ceil(size / 63)
    const { center, radius } = predict(prev, earlier ?? undefined, ratio, size / resolution, resolution)
    try {
      const job: Job = { session, circular, revision: track.revision, request: ++request.current, frame, type: 'search',
        ...capture(surface, image, center, size, radius), radius }
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (worker.current !== w || request.current !== job.request || !current(job, data) || document.hidden) return
        const { pointPx, confidence, ncc, runnerUpNcc, reason } = data
        setTrack(old => old.revision === job.revision ? edit(old, frame, { frame, pointPx, ncc, runnerUpNcc,
          confidence, reason, source: pointPx ? 'ncc' : 'missing', patchSize: size, circular, seedFrame: data.seedFrame, stride: 1 }) : old)
        if (!pointPx) return stop(reason + '. Place or nudge a point to resume.')
        if (frame === last) return stop('End of clip.')
        setTarget(frame + 1)
        step(frame + 1)
      }
      w.postMessage(job, [job.luma.buffer])
    } catch { stop('Target near the edge. Place a new point.') }
    return () => { request.current++ }
  }, [target, circular, busy, ready, frame, point, image, session, size, surface, timeline, track, setTrack, step, last])

  function place(p: Point, move = false) {
    if (!ready || running) return
    setMessage('')
    setTrack(edit(track, frame, manual(frame, p, advance ? stride : point?.stride)))
    if (move && advance && frame < last && !point) step(frame + stride)
  }
  function nudge(dx: number, dy: number) {
    const p = point?.pointPx ?? track.points.find(p => p.frame === (frame ?? 0) - 1)?.pointPx ??
      { x: image.width / 2, y: image.height / 2 }
    place(clampPoint({ x: p.x + dx, y: p.y + dy }, image))
  }

  if (!timeline?.indexed || frame === null) return <section className="panel" role="status">
    Tracking needs an indexed video. Check timing in Video.</section>
  return <section className="panel timing" aria-label="Object tracking">
    {ready && !running && createPortal(<Overlay key={frame} surface={surface} image={image} patch={size} circular={circular}
      points={[point?.pointPx ?? null, null]} selected={0} commit={pair => place(pair[0]!, true)}/>, surface.parentElement!)}
    <div className="row counter">
      <span>Frame {frame} / {timeline.count}</span><span>{timeline.time(frame).toFixed(3)} s</span>
      <span className={ready ? 'verified' : ''}>{busy ? 'Seeking…' : ready ? 'Verified' : 'Approximate'}</span>
    </div>
    <input type="range" min={0} max={last} value={frame} disabled={running}
      aria-label="Tracking frame" onChange={e => navigate(+e.target.value)}/>
    <div className="row">
      <button className="action" disabled={running || !frame} onClick={() => navigate(frame - 1)}>−1f</button>
      <button className="action" disabled={running || frame === last} onClick={() => navigate(frame + 1)}>+1f</button>
      <span className="mono">{count} {count === 1 ? 'point' : 'points'}</span>
      {running ? <button className="action accent" onClick={() => stop('Paused.')}>Pause</button> :
        <button className="action accent" disabled={!ready || !point?.pointPx || frame === last || !window.Worker}
          onClick={start}>Auto-track</button>}
    </div>
    {message && <p role="status" className="warning">{message}</p>}
    {!ready && !busy && <button className="action" onClick={() => step(frame)}>Verify frame</button>}
    <div className="readout">
      {point?.pointPx ? <span>{point.source === 'manual' ? 'Manual' : 'NCC'} · {point.pointPx.x.toFixed(1)}, {point.pointPx.y.toFixed(1)} px</span>
        : <p>{running ? 'Matching target…' : 'Tap the object centre. Hold and drag to magnify.'}</p>}
      {point?.confidence != null && <span>{point.reason ?? 'Match'} · Confidence {point.confidence.toFixed(2)}</span>}
    </div>
    {!running && <>
      <div className="row nudge">
        {([['←', -1, 0], ['↑', 0, -1], ['↓', 0, 1], ['→', 1, 0]] as const).map(([label, x, y]) =>
          <button key={label} className="action" disabled={!ready} aria-label={'Nudge point ' + label}
            onClick={() => nudge(x, y)}>{label}</button>)}
        <button className="link" disabled={!track.history.length || busy} onClick={() => {
          step(track.history.at(-1)!.frame); setTrack(undo(track)); setMessage('')
        }}>Undo</button>
        <button className="link" disabled={!point || !ready} onClick={() => {
          setTrack(edit(track, frame, null)); setMessage('')
        }}>Delete point</button>
      </div>
      <div className="row">
        <label><input type="checkbox" checked={advance} onChange={e => setAdvance(e.target.checked)}/> Auto-advance</label>
        <div className="switch">{[1, 2, 5].map(n => <button key={n} aria-pressed={stride === n}
          onClick={() => setStride(n)}>{n}f</button>)}</div>
      </div>
      <div className="row">
        <label htmlFor="patch">Target</label>
        <div className="switch">
          <button aria-pressed={circular} onClick={() => setCircular(true)}>Circle</button>
          <button aria-pressed={!circular} onClick={() => setCircular(false)}>Square</button>
        </div>
        <select id="patch" value={size} onChange={e => setSize(+e.target.value)}>
          {[15, 23, 31, 47, 63, 126, 189].map(n => <option key={n} value={n}>{n} px</option>)}
        </select>
      </div>
      <p>Include a textured edge inside the patch. Auto-track checks every frame. White squares mark manual anchors. Editing a point clears automatic matches up to the next anchor.</p>
    </>}
  </section>
}
