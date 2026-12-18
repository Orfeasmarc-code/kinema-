import { useState } from 'react'
import { physicalTime, type Rate, type Timeline } from './timeline'

type Props = {
  timeline: Timeline | null, frame: number | null, seconds: number,
  verified: boolean, busy: boolean, playing: boolean, step: (index: number) => void,
  preview?: () => void, rate?: Rate, fps: number | null, confirm: (fps: number | null) => void
}

export function rateLabel(rate?: Rate) {
  if (!rate) return 'Indexing…'
  if (rate.kind === 'variable') return 'Variable FPS (VFR)'
  if (!rate.fps) return 'FPS unknown'
  return Number(rate.fps.toFixed(3)) + ' fps playback'
}

const rates = [30, 60, 120, 240]
export function FrameControls({ timeline, frame, seconds, verified, busy, playing, step, rate, fps, confirm, preview }: Props) {
  const [choice, choose] = useState('')
  const [custom, change] = useState('')
  const selected = choice === 'custom' ? Number(custom) : choice ? Number(choice) : rate?.fps
  const valid = selected && selected > 0 && selected <= 10000
  const t = timeline && frame !== null ? timeline.time(frame) : seconds
  const physical = rate?.fps && fps && timeline ? physicalTime(t - timeline.time(0), rate.fps, fps) : null

  return <section className="panel timing" aria-label="Frame controls">
    <div className="row counter">
      <span>{frame !== null && timeline ? 'Frame ' + frame + ' / ' + timeline.count : 'Frame —'}</span>
      <span>t {t.toFixed(3)} s</span>
      <span className={verified && !playing ? 'verified' : ''}>
        {busy ? 'Seeking…' : playing ? 'Playing' : verified ? 'Verified' : 'Approximate'}
      </span>
    </div>
    <input type="range" min={0} step={1} max={(timeline?.count ?? 1) - 1} disabled={!timeline}
      value={frame ?? 0} onChange={e => step(Number(e.target.value))} aria-label="Scrub by frame"/>
    <div className="steps">
      {[-10, -1, 1, 10].map(delta => <button className="action" key={delta}
        disabled={!timeline || frame === null || (delta < 0 ? !frame : frame >= timeline.count - 1)}
        onClick={() => step((frame ?? 0) + delta)}>{delta > 0 ? '+' : ''}{delta}f</button>)}
    </div>
    {preview && <button className="link" onClick={preview}>Return to preview</button>}
    <div className="row evidence" role="status">
      <strong>{rateLabel(rate)}</strong>
      <span>{rate?.evidence === 'sample-table' ? 'Sample table · ' + rate.intervals + ' intervals' : ''}</span>
    </div>
    {rate?.reason && <p>{rate.reason}</p>}
    {rate?.rational?.includes('/') && <p>Measured cadence {rate.rational} fps</p>}
    {rate && !timeline?.indexed && <p>Confirm an FPS to use an approximate preview grid.</p>}
    <form className={choice === 'custom' ? 'custom' : ''} onSubmit={event => {
      event.preventDefault()
      if (valid) confirm(selected)
    }}>
      <label htmlFor="fps">Capture FPS</label>
      <select id="fps" value={choice} onChange={e => choose(e.target.value)}>
        <option value="">{rate?.fps ? 'Playback' : 'Choose'}</option>
        {rates.map(n => <option key={n}>{n}</option>)}
        <option value="custom">Custom</option>
      </select>
      {choice === 'custom' && <input type="number" step="any" min="0" max="10000" inputMode="decimal" aria-label="Custom FPS"
        value={custom} placeholder="FPS" onChange={e => change(e.target.value)}/>}
      <button className="action" disabled={!valid} type="submit">Confirm</button>
    </form>
    {fps ? <div className="row manual">
      <span>Manual · {Number(fps.toFixed(5))} fps{physical !== null && ' · Physical ' + physical.toFixed(3) + ' s'}</span>
      <button className="link" onClick={() => confirm(null)}>Clear</button>
    </div> : <p>Capture rate unknown. Confirm only for one captured frame per playback frame.</p>}
    {fps && <p>{timeline?.indexed ? 'Stepping follows file timestamps.' : 'Manual preview only.'}
      {physical === null && ' Physical timing unavailable.'}</p>}
  </section>
}
