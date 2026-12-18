import { describe, expect, it } from 'vitest'
import { abrupt, match, predict, type Patch } from './ncc'
import { current, edit, emptyTrack, manual, undo } from './track'

const target: Patch = { width: 7, height: 7, luma: Uint8Array.from({ length: 49 }, (_, i) => (i * i * 7 + i) % 97) }
function raster(...offsets: [number, number][]) {
  const luma = new Uint8Array(31 * 31).fill(13)
  for (const [x, y] of offsets) target.luma.forEach((v, i) => {
    luma[(y + Math.floor(i / 7)) * 31 + x + i % 7] = 2 * v + 10
  })
  return { width: 31, height: 31, luma }
}

describe('bounded NCC search', () => {
  it('recovers (+3,−2) px each frame under gain and bias', () => {
    for (let frame = 0; frame < 4; frame++) {
      const x = 7 + 3 * frame, y = 16 - 2 * frame
      const result = match(target, raster([x, y]))
      expect(result.offset).toEqual({ x, y })
      expect(result.ncc).toBeCloseTo(1, 12)
      expect(result.confidence).toBeCloseTo(1, 12)
      expect(result.runnerUpNcc).toBeLessThan(0.9)
    }
  })
  it('ignores corner distractors in a circular template', () => {
    const cropped = raster([10, 10])
    cropped.luma[10 * 31 + 10] = 255
    expect(match(target, cropped, true).ncc).toBeCloseTo(1, 12)
    expect(match(target, cropped).ncc).toBeLessThan(0.95)
  })
  it('preserves negative similarity, rejects flat and incomplete patches', () => {
    const inverse = match(target, { ...target, luma: target.luma.map(v => 255 - v) })
    expect(inverse.ncc).toBeCloseTo(-1, 12)
    expect(inverse.confidence).toBe(0)
    expect(match({ ...target, luma: new Uint8Array(49) }, raster()).reason).toMatch(/contrast/)
    expect(match(target, { ...target, width: 5 }).reason).toMatch(/Incomplete/)
  })
  it('pauses on repeated patterns, occlusion and boundary maxima', () => {
    const ambiguous = match(target, raster([3, 5], [19, 3]))
    expect(ambiguous.offset).toBeNull()
    expect(ambiguous.confidence).toBe(0)
    expect(ambiguous.runnerUpNcc).toBeCloseTo(1, 12)
    expect(match(target, raster()).offset).toBeNull()
    expect(match(target, raster([0, 5])).reason).toMatch(/boundary/)
  })
  it('propagates velocity using the elapsed time ratio and caps search radius', () => {
    expect(predict({ x: 3, y: 1 }, { x: 0, y: 3 }, 2, 15).center).toEqual({ x: 9, y: -3 })
    expect(abrupt({ x: 7, y: 7 }, { x: 0, y: 0 }, 10)).toBe(true)
    expect(abrupt({ x: 3, y: 2 }, { x: 0, y: 0 }, 10)).toBe(false)
    expect(predict({ x: 300, y: 0 }, { x: 0, y: 0 }, 5, 15).radius).toBe(56)
  })
})

describe('observation history', () => {
  const anchor = (frame: number) => manual(frame, { x: frame, y: 1 })
  const auto = (frame: number) => ({ ...anchor(frame), source: 'ncc' as const })
  const original = [anchor(0), auto(1), auto(2), anchor(3), auto(4)].reduce((t, p) => edit(t, p.frame, p), emptyTrack)
  it('protects manual anchors and restores invalidated runs on undo', () => {
    expect(edit(original, 3, auto(3))).toBe(original)
    const changed = edit(original, 1, anchor(1))
    expect(changed.points).toEqual([anchor(0), anchor(1), anchor(3), auto(4)])
    expect(undo(changed).points).toEqual(original.points)
    expect(undo(edit(original, 0, null)).points).toEqual(original.points)
    expect(undo(original).points).toHaveLength(4)
  })
  it('ignores canceled, stale or unrelated replies', () => {
    const job = { session: 'a', frame: 1, revision: 1, request: 1 }
    expect(current(job, job)).toBe(true)
    for (const key of Object.keys(job)) expect(current(job, { ...job, [key]: 2 })).toBe(false)
  })
})
