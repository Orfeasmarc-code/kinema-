import { useEffect, useMemo, useState } from 'react'
import { atMs, audioOffset, defaults, detectPeaks, manualPeak, sampleMs, type Peak, type Signal } from './analysis'
import { Waveform } from './Waveform'
import type { Inspection } from '../video/fpsDetector'

type Props = {
  onMarks: (marks: AudioMarks) => void, active: boolean, signal: Signal, timing: Inspection['audio'], seconds: number, seek: (s: number) => void
}

export type AudioMarks = { marks: Peak[], settings: typeof defaults, rate: number, alignment: number | null }

export function AudioPanel({ onMarks, active, signal, timing, seconds, seek }: Props) {
  const [settings, configure] = useState(defaults)
  const [manual, setManual] = useState<Peak[]>([])
  const [removed, setRemoved] = useState<number[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const picks = useMemo(() => detectPeaks(signal, settings), [signal, settings])
  const marks = useMemo(() => {
    const skip = new Set([...removed, ...manual.map(p => p.sample)])
    return [...picks.filter(p => !skip.has(p.sample)), ...manual].sort((a, b) => a.sample - b.sample)
  }, [picks, manual, removed])

  const { rate, length } = signal
  const alignment = audioOffset(timing, length, rate)
  useEffect(() => onMarks({ marks, settings, rate, alignment }), [onMarks, marks, settings, rate, alignment])
  if (!active) return null
  const offset = alignment ?? 0
  const ms = (sample: number) => sampleMs(sample, rate, offset)
  const index = marks.findIndex(p => p.sample === selected)
  const chosen = marks[index]
  const valid = draft !== '' && Number(draft) >= ms(0) - 0.0005 && Number(draft) <= ms(length - 1) + 0.0005

  function select(sample: number) {
    setSelected(sample)
    setDraft(ms(sample).toFixed(3))
    seek(ms(sample) / 1000)
  }

  function edit(sample: number | null, old?: Peak) {
    if (old?.source === 'detector') setRemoved([...removed, old.sample])
    const keep = manual.filter(p => p !== old && p.sample !== sample)
    if (sample !== null) {
      keep.push(manualPeak(signal, sample))
      select(sample)
    } else setSelected(null)
    setManual(keep)
  }

  return <section className="panel sound" aria-label="Acoustic impacts">
    <Waveform signal={signal} marks={marks} offset={offset} seconds={seconds}
      select={sample => { setSelected(null); seek(ms(sample) / 1000) }}/>
    <p>{rate.toLocaleString('en-US')} Hz · {alignment === null ? 'Audio-relative only. Video sync unknown, seeking is approximate.'
      : 'Media time · Tap or drag to seek.'}</p>
    <div className="row">
      <h2>Impacts · {marks.length}</h2>
      <button className="action accent" onClick={() => edit(atMs(seconds * 1000, signal, offset))}>Mark impact</button>
    </div>
    {marks.length ? <div className="peak-list" aria-label="Impact timestamps">
      {marks.map((mark, i) => <button key={mark.sample} aria-pressed={mark === chosen} onClick={() => select(mark.sample)}>
        <span>{i + 1}</span><strong>{ms(mark.sample).toFixed(3)} ms</strong>
        <span>{mark.source === 'manual' ? 'Manual' : 'Peak'}{mark.flags.length ? ' · ' + mark.flags.join(', ') : ''}</span>
      </button>)}
    </div> : <p>No peaks detected. Tap the waveform and mark an impact manually.</p>}
    {chosen && <div className="readout">
      <div className="row">
        <span>#{index + 1}</span>
        <input aria-label="Impact time in milliseconds" type="number" step="any" inputMode="decimal"
          value={draft} onChange={e => setDraft(e.target.value)}/>
        <span>ms</span>
        <button className="action" disabled={!valid} onClick={() => edit(atMs(Number(draft), signal, offset), chosen)}>Apply</button>
      </div>
      {!valid && <p className="warning">Enter a time within the audio track.</p>}
      <p>Sample {chosen.sample} · Amplitude {chosen.amplitude.toFixed(3)}</p>
      <div className="row">
        <button className="action" disabled={!chosen.sample} onClick={() => edit(chosen.sample - 1, chosen)}>−1 sample</button>
        <button className="action" disabled={chosen.sample === length - 1} onClick={() => edit(chosen.sample + 1, chosen)}>+1 sample</button>
        <button className="link" onClick={() => edit(null, chosen)}>Remove</button>
      </div>
    </div>}
    <details>
      <summary>Peak detection settings</summary>
      <label>Threshold · {settings.multiplier}×
        <input type="range" min="1" max="20" value={settings.multiplier}
          onChange={e => configure({ ...settings, multiplier: Number(e.target.value) })}/></label>
      <label>Minimum separation · {settings.refractoryMs} ms
        <input type="range" min="5" max="200" step="5" value={settings.refractoryMs}
          onChange={e => configure({ ...settings, refractoryMs: Number(e.target.value) })}/></label>
      <p>Events mark the absolute peak within a 2 ms RMS rise. The threshold uses local median and median absolute deviation with a −54 dBFS floor. Codec delay, synchronization, resampling, onset width and sound travel limit accuracy.</p>
    </details>
  </section>
}
