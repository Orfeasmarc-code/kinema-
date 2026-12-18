import { describe, expect, it } from 'vitest'
import { analyze, defaults, type Session } from '../analysis/model'
import { calibrate } from '../calibration/scale'
import { manual } from '../tracking/track'
import { classifyRate, indexedTimeline } from '../video/timeline'
import { csv, exportBlob, headers, json } from './data'

const ticks = Float64Array.from({ length: 10 }, (_, i) => 50 + i * 10)
const session: Session = {
  id: 'test', title: '=untrusted,"clip"', duration: 1, image: { width: 400, height: 300 },
  inspection: { timeline: indexedTimeline(ticks, 100, 50, 0, 1), rate: classifyRate(ticks, 100), rotation: 0, audio: 'absent' },
  fps: 20, anchor: 0, scale: calibrate({ x: 0, y: 0 }, { x: 100, y: 0 }, 1),
  track: { revision: 3, history: [], points: [0, 1, 2].map(i => manual(i, { x: i * 10, y: 100 - i * 5 })) },
}

describe('session export', () => {
  it('uses stable SI columns, explicit media time, quoted sources and blank missing cells', async () => {
    const data = analyze(session, defaults)
    const file = await exportBlob(session, data, 'csv').text()
    const rows = file.trim().split('\r\n')
    expect(rows).toHaveLength(11)
    expect(rows[0]).toBe(headers)
    expect(rows[0]).toMatch(/^frame,time_s,x_px,y_px,x_m,y_m,vx_mps,vy_mps,speed_mps,ax_mps2,ay_mps2,confidence,/)
    const fields = rows[2]!.split(',')
    expect(fields.slice(0, 6)).toEqual(['1', '0.05', '10', '95', '0.1', '0.05'])
    expect(+fields[6]!).toBeCloseTo(2, 9)
    expect(+fields[7]!).toBeCloseTo(1, 9)
    expect(fields[13]).toBe('"manual"')
    expect(rows[4]!.split(',').slice(2, 12)).toEqual(Array(10).fill(''))
    expect(file).not.toMatch(/untrusted|Infinity|NaN|null|undefined/)
  })
  it('retains tick evidence and observation precision, excludes binary video handles', () => {
    const data = analyze(session, defaults)
    const parsed = JSON.parse([...json(session, data)].join(''))
    expect(parsed.schemaVersion).toBe(1)
    expect(parsed.video.title).toBe(session.title)
    expect(parsed.frames[1].ptsTicks).toBe('60')
    expect(parsed.frames[1].physicalS.value).toBe(0.05)
    expect(parsed.observations[0].covariancePx2.xx).toBe(2.25)
    expect(parsed.fits[0].linear.v.value).toBeCloseTo(2, 9)
    expect(parsed.results).toEqual(data.results)
    expect(parsed.video.packets).toBeUndefined()
  })
  it('never promotes pixels or unconfirmed playback to SI results', () => {
    const input = { ...session, fps: null, scale: null }
    const a = analyze(input, defaults)
    expect([...csv(input, a)][2]!.split(',').slice(0, 8)).toEqual(['1', '', '10', '95', '', '', '', ''])
    expect(a.fits[0]).toBeNull()
    expect(a.results[0]!.velocityMps).toBeNull()
    expect(JSON.parse([...json(input, a)].join('')).results).toEqual([])
  })
  it('recomputes time and audio intervals on user override, preserves unknown mass tolerance', () => {
    const audio = { rate: 48000, alignment: null, settings: { multiplier: 6, refractoryMs: 35 },
      marks: [0, 24000, 42000].map(sample => ({ sample, amplitude: 1, source: 'manual' as const, flags: [] })) }
    const a = analyze({ ...session, audio }, { ...defaults, mass: '2', vertical: true })
    expect(a.bounces[0]!.interval.value).toBe(0.25)
    expect(a.bounces[0]!.e!.value).toBe(0.75)
    expect(a.results[1]!.kineticJ!.sigma).toBeNull()
    expect(a.results[1]!.mechanicalJ).toBeCloseTo(5 + 2 * 9.80665 * 0.05, 9)
    expect(analyze({ ...session, fps: null, audio }, defaults).bounces).toHaveLength(0)
  })
})
