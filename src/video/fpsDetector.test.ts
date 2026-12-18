import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectFps } from './fpsDetector'
import { samples } from './media'
import { classifyRate, manualTimeline, matchesFrame, physicalTime, stepTarget } from './timeline'

function words(...values: number[]) {
  const b = Buffer.alloc(values.length * 4)
  values.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4))
  return b
}
function atom(type: string, ...data: Uint8Array[]) {
  const payload = Buffer.concat(data)
  return Buffer.concat([words(payload.length + 8), Buffer.from(type), payload])
}
function movie(scale: number, durations: number[], extra = Buffer.alloc(0), edits = Buffer.alloc(0), v1 = false) {
  function track(kind: string) {
    return atom('trak', edits, atom('mdia', atom('hdlr', words(0, 0), Buffer.from(kind)),
      atom('mdhd', v1 ? words(1 << 24, 0, 0, 0, 0, scale, 0, 20000) : words(0, 0, 0, scale, 20000)),
      atom('minf', atom('stbl', atom('stts', words(0, durations.length / 2, ...durations)), extra))))
  }
  const bytes = atom('moov', atom('mvhd', words(0, 0, 0, 1000)), track('soun'), track('vide'))
  return new Blob([words(1), Buffer.from('mdat'), words(0, 100000), Buffer.alloc(99984), bytes])
}

describe('MOV / MP4 presentation index', () => {
  it.each([[30, 600, 20], [60, 600, 10], [120, 600, 5], [240, 24000, 100],
    [30000 / 1001, 30000, 1001]] as const)('measures %s fps from the video track', async (fps, scale, dt) => {
    const found = await detectFps(movie(scale, [300, dt], undefined, undefined, true))
    expect(found.rate).toMatchObject({ kind: 'constant', fps, intervals: 299, evidence: 'sample-table' })
    expect(found.rate.rational).toBe(dt === 1001 ? '30000/1001' : String(fps))
    expect(found.timeline?.time(217)).toBeCloseTo(217 / fps, 12)
    expect(found.timeline?.at(217 / fps)).toBe(217)
    expect(found).not.toHaveProperty('captureFps')
  })

  it.each(samples)('reads $id with AVC composition offsets and edit list', async ({ id, seconds }) => {
    const bytes = readFileSync(new URL('../../public/samples/' + id + '.mp4', import.meta.url))
    const { audio, timeline, rate } = await detectFps(new Blob([bytes]))
    expect(audio).toBe('absent')
    expect(rate.fps).toBe(60)
    expect(timeline?.count).toBe(seconds * 60)
    expect(timeline?.time(0)).toBe(0)
    expect(timeline?.end).toBe(seconds)
  })

  it('distinguishes quantization from variable cadence and keeps VFR timings', async () => {
    const quantized = Float64Array.from({ length: 60 }, (_, i) => Math.round(i * 1000 / 30))
    expect(classifyRate(quantized, 1000).fps).toBe(30)
    const { timeline, rate } = await detectFps(movie(600, [6, 10, 5, 20, 1, 10]))
    expect(rate).toMatchObject({ kind: 'variable', fps: null })
    expect(timeline!.time(7)).toBeCloseTo(80 / 600, 12)
    expect(timeline!.at(0.132)).toBe(6)
    expect(stepTarget(timeline!, 7, 1).seek).toBeCloseTo(0.15, 12)
    expect((await detectFps(movie(600, [6, 10, 1, 90, 8, 10]))).rate.reason).toMatch(/gap/)
  })

  it('sorts signed composition offsets, applies a trim and a leading empty edit once', async () => {
    const offsets = atom('ctts', words(1 << 24, 4, 1, 0, 1, 10, 1, -10, 9, 0))
    const edits = atom('edts', atom('elst', words(0, 2, 15, -1, 65536, 100, 10, 65536)))
    const { timeline, rate, audio } = await detectFps(movie(1000, [12, 10], offsets, edits))
    expect(rate.fps).toBe(100)
    expect(timeline?.time(0)).toBe(0.015)
    expect(timeline?.count).toBe(10)
    expect(audio).toMatchObject({ start: 0.015, trim: 0.01 })
  })

  it('rejects duplicates, contradictory sizes, impossible runs, unsupported edits and incomplete atoms', async () => {
    for (const file of [
      movie(600, [20, 10], atom('ctts', words(0, 2, 1, 10, 19, 0))),
      movie(600, [20, 10], atom('stsz', words(0, 0, 17))),
      movie(600, [0xffffffff, 5]), movie(600, [20, 0]), movie(0, [20, 5]),
      movie(600, [20, 10], undefined, atom('edts', atom('elst', words(0, 1, 12, 0, 32768)))),
      movie(600, [20, 10]).slice(0, -1), new Blob([words(4, 0)]),
    ]) {
      const result = await detectFps(file)
      expect(result.rate.kind).toBe('unknown')
      expect(result.timeline).toBeNull()
    }
  })

  it('requires eight good intervals, regardless of declared duration', async () => {
    expect((await detectFps(movie(600, [8, 20]))).rate.fps).toBeNull()
    expect((await detectFps(movie(600, [9, 20]))).rate.fps).toBe(30)
  })

  it('honors cancellation and skips media data', async () => {
    const file = movie(600, [20, 10])
    const controller = new AbortController()
    const result = detectFps(file, controller.signal)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    let read = 0
    const slice = file.slice.bind(file)
    file.slice = (a, b) => {
      const part = slice(a, b)
      read += part.size
      return part
    }
    await detectFps(file)
    expect(read).toBeLessThan(1024)
  })
})

describe('frame cursor', () => {
  it('clamps both ends, targets interiors and never verifies manual or dropped frames', async () => {
    const { timeline } = await detectFps(movie(600, [60, 10]))
    expect(stepTarget(timeline!, -10, 1)).toEqual({ frame: 0, start: 0, seek: 1 / 120 })
    expect(stepTarget(timeline!, 90, 1).frame).toBe(59)
    expect(matchesFrame(timeline!, 2, 2 / 60)).toBe(true)
    expect(matchesFrame(timeline!, 2, 4 / 60)).toBe(false)
    expect(matchesFrame(manualTimeline(1, 60)!, 2, 2 / 60)).toBe(false)
  })
  it('keeps fractional manual rates, partial last frames and physical time separate', () => {
    const manual = manualTimeline(1.01, 120)!
    expect(manual.count).toBe(122)
    expect(manual.at(manual.time(121))).toBe(121)
    expect(stepTarget(manual, 121, 1.01).seek).toBeLessThan(1.01)
    expect(manualTimeline(10.01, 30000 / 1001)?.count).toBe(300)
    expect(manualTimeline(1, NaN)).toBeNull()
    expect(manualTimeline(1, 0)).toBeNull()
    expect(physicalTime(8, 30, 240)).toBe(1)
    expect(physicalTime(8, 30, 0)).toBeNull()
  })
})
