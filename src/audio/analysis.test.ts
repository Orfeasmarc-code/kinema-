import { describe, expect, it } from 'vitest'
import { analyze, atMs, audioOffset, defaults, detectPeaks, manualPeak, sampleBounds, sampleMs } from './analysis'

function impulses(...events: [number, number][]) {
  const pcm = new Float32Array(48000)
  for (const [i, amplitude] of events) pcm[i] = amplitude
  return pcm
}

describe('local acoustic timing', () => {
  it('refines to sample 6000 at 48 kHz and accounts for offset and priming once', () => {
    const signal = analyze([impulses([6000, 1])], 48000)
    const peaks = detectPeaks(signal)
    expect(peaks).toHaveLength(1)
    expect(peaks[0]).toMatchObject({ sample: 6000, flags: ['clipped'] })
    expect(sampleMs(peaks[0]!.sample, signal.rate)).toBe(125)
    expect(sampleMs(6000, signal.rate, 0.015)).toBe(140)
    expect(sampleMs(6000, signal.rate, 0.025, 0.010)).toBeCloseTo(140, 10)
    expect(atMs(140, signal, 0.015)).toBe(6000)
    expect(atMs(140.02, signal, 0.015)).toBe(6001)
    expect(manualPeak(signal, 6000)).toMatchObject({ source: 'manual', amplitude: 1 })
  })
  it('uses the decoded sample rate after resampling', () => {
    const signal = analyze([impulses([4410, -0.5])], 44100)
    expect(sampleMs(detectPeaks(signal)[0]!.sample, signal.rate)).toBe(100)
  })
  it('resolves reversed polarity, stereo cancellation, window boundaries and the last partial window', () => {
    const a = impulses([0, 0.25], [4799, 0.75], [9600, -0.25], [14401, 0.5], [47999, -0.75])
    const b = a.map(v => -v)
    const signal = analyze([a, b], 48000)
    expect(detectPeaks(signal).map(p => p.sample)).toEqual([0, 4799, 9600, 14401, 47999])
    expect(sampleBounds(signal, 4799).max).toBeCloseTo(0.75 * 95 / 96, 6)
    expect(sampleBounds(signal, 4799).min).toBeCloseTo(-0.75 * 95 / 96, 6)
    const coarsest = signal.levels[signal.levels.length - 1]!
    expect(coarsest.min[0]).toBeCloseTo(-0.75 * 95 / 96, 6)
    expect(coarsest.max[0]).toBeCloseTo(0.75 * 95 / 96, 6)
    const tail = impulses([960, 1]).subarray(0, 961)
    expect(detectPeaks(analyze([tail], 48000))[0]?.sample).toBe(960)
  })
  it('keeps the strongest onset inside the refractory period and flags possible echoes', () => {
    const signal = analyze([impulses([3000, 0.5], [3960, 1], [4500, 0.8], [7800, 0.25])], 48000)
    const results = detectPeaks(signal)
    expect(results.map(p => p.sample)).toEqual([3960, 7800])
    expect(results[1]?.flags).toContain('possible echo')
    expect(detectPeaks(signal, { ...defaults, refractoryMs: 5 })).toHaveLength(4)
  })
  it('rejects silence, DC and low noise, and marks weak events', () => {
    for (const data of [impulses(), impulses().fill(0.5), impulses().map((_, i) => 0.001 * Math.sin(i))])
      expect(detectPeaks(analyze([data], 48000))).toEqual([])
    const quiet = analyze([impulses([6900, 0.03])], 48000)
    expect(detectPeaks(quiet)[0]?.flags).toContain('weak')
    expect(detectPeaks(quiet, { ...defaults, multiplier: 12 })).toHaveLength(0)
  })
  it('isolates an impulse inside a fluctuating background above the noise floor', () => {
    let seed = 41
    const noise = impulses().map((_, i) => {
      seed = Math.imul(1664525, seed) + 1013904223 >>> 0
      return Math.min(1, i / 4800) * (seed / 2 ** 32 - 0.5) * 0.16
    })
    noise[26001] = -0.95
    expect(detectPeaks(analyze([noise], 48000)).map(p => p.sample)).toEqual([26001])
  })
  it('only aligns unambiguous decoder trimming', () => {
    const track = { rawDuration: 1.02, duration: 1, start: 0.015, trim: 0.02 }
    expect(audioOffset(track, 48000, 48000)).toBe(0.015)
    expect(audioOffset(track, 48960, 48000)).toBeCloseTo(-0.005, 10)
    expect(audioOffset(track, 48720, 48000)).toBe(0)
    expect(audioOffset(track, 22050, 48000)).toBeNull()
    expect(audioOffset('unknown', 48000, 48000)).toBeNull()
  })
  it('rejects impossible input and parameters', () => {
    expect(() => analyze([], 48000)).toThrow()
    expect(() => analyze([impulses()], 0)).toThrow()
    expect(() => detectPeaks(analyze([impulses()], 48000), { multiplier: -1, refractoryMs: 0 })).toThrow()
    expect(() => sampleMs(-1, 48000)).toThrow()
    expect(() => sampleMs(0, NaN)).toThrow()
  })
})
