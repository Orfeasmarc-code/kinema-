import { describe, it, expect } from 'vitest'
import { manual } from '../tracking/track'
import { indexedTimeline } from '../video/timeline'
import { bounces, collision } from './bounce'
import { fitMotion, harmonic } from './fits'
import { derive, gravity, kinetic, magnitude, position, segments } from './kinematics'
import { leastSquares, polynomial } from './leastSquares'

const errors = { origin: 0, placementM: 0.015, relativeScale: 0.02 }
const raw = { smoothing: false, degree: 3, windowFrames: 7 }
const sg = { ...raw, smoothing: true }
const times = [0, 0.1, 0.25, 0.39, 0.5, 0.66, 0.78, 0.9, 1, 1.15, 1.25]
const motion = times.map((t, frame) => ({ frame, t, x: 2 + 3 * t + 4 * t ** 2, y: 8 - t }))

describe('spatial and temporal transformations', () => {
  it('translates, scales, inverts screen y and rotates into the selected basis', () => {
    const p = { x: 300, y: 100 }, origin = { x: 100, y: 500 }
    expect(position(p, origin, 0.004)).toEqual({ x: 0.8, y: 1.6 })
    expect(position(p, origin, 0.004, Math.PI / 2).y).toBeCloseTo(-0.8, 12)
  })
  it('splits at impacts, missing observations, dropped frames and long timestamp gaps', () => {
    const timeline = indexedTimeline(Float64Array.of(0, 1, 2, 3, 4, 5, 6, 20, 21), 10, 0, 0, 2.2)
    const points = [0, 1, 2, 3, 4, 6, 7, 8].map(i => manual(i, { x: i, y: 0 }))
    const groups = segments(points, timeline, [0.2], { x: 0, y: 0 }, 1, 0.125, 0)
    expect(groups.map(g => g.map(p => p.frame))).toEqual([[0, 1], [2, 3, 4], [6], [7, 8]])
    expect(groups[1]![0]!.t).toBeCloseTo(0.025, 12)
    expect(derive(groups[2]!, errors, raw)[0]!.velocityMps).toBeNull()
  })
  it('respects intentional two-frame sampling but never bridges a failed match', () => {
    const timeline = indexedTimeline(Float64Array.of(0, 1, 2, 3, 4), 10, 0, 0, 0.5)
    const at = (i: number) => manual(i, { x: i, y: 0 }, 2)
    const groups = segments([at(0), at(2), { ...at(3), pointPx: null }, at(4)], timeline, [], { x: 0, y: 0 }, 1, 1, 0)
    expect(groups.map(g => g.length)).toEqual([2, 1])
  })
})

describe('local QR derivatives', () => {
  it.each([sg, raw])('recovers velocity and acceleration at irregular PTS and edges ($smoothing)', opts => {
    const results = derive(motion, errors, opts)
    for (const r of results) {
      expect(r.velocityMps!.value.x).toBeCloseTo(3 + 8 * r.t, 9)
      expect(r.accelerationMps2!.value.x).toBeCloseTo(8, 9)
      expect(r.velocityMps!.value.y).toBeCloseTo(-1, 9)
    }
    expect(results[0]!.flags).toContain('one-sided')
    expect(results.at(-1)!.flags).toContain('one-sided')
  })
  it.each([0, 1, 2, 3])('reproduces monomials of degree %i with SG', n => {
    const rows = derive(motion.map(p => ({ ...p, x: p.t ** n })), errors, sg)
    for (const row of rows) expect(row.positionM!.value.x).toBeCloseTo(row.t ** n, 9)
  })
  it('rejects insufficient support and rank failure', () => {
    expect(derive(motion.slice(0, 6), errors, sg)[0]!.positionM).toBeNull()
    expect(polynomial([1, 1, 2], 1, 2)).toBeNull()
    expect(leastSquares([[1, 1], [2, 2]])).toBeNull()
    expect(derive(motion, errors, raw, false)[3]!.velocityMps).toBeNull()
  })
})

describe('global models and uncertainty', () => {
  const projectile = times.map((t, frame) => ({ frame, t, x: 2 + 4 * t, y: 3 + 5 * t - 9.81 * t * t / 2 }))
  it('recovers exact signed gravity, speed, apex and R²', () => {
    const { linear, projectile: fit } = fitMotion(projectile, errors)
    expect(linear!.v.value).toBeCloseTo(4, 9)
    expect(linear!.x0.value).toBeCloseTo(2, 9)
    expect(linear!.r2).toBeCloseTo(1, 12)
    expect(fit!.ay.value).toBeCloseTo(-9.81, 9)
    expect(fit!.vy.value).toBeCloseTo(5, 9)
    expect(fit!.apex!.value).toBeCloseTo(3 + 25 / 19.62, 9)
    expect(fit!.r2).toBeCloseTo(1, 12)
  })
  it('matches finite differences for shared scale and independent placements', () => {
    const acceleration = (points: typeof projectile) => fitMotion(points, errors).projectile!.ay.value
    const h = 1e-5
    const derivatives = projectile.map((_, i) => {
      const shifted = (d: number) => projectile.map((p, j) => ({ ...p, y: p.y + (i === j ? d : 0) }))
      return (acceleration(shifted(h)) - acceleration(shifted(-h))) / (2 * h)
    })
    expect(fitMotion(projectile, errors).projectile!.ay.sigma).toBeCloseTo(
      Math.hypot(9.81 * errors.relativeScale, ...derivatives.map(d => d * errors.placementM)), 9)
  })
  it('handles shared origin covariance and preserves systematic scale in slopes', () => {
    const rows = derive([0, 1, 2].map(t => ({ frame: t, t, x: t, y: 2 * t })), errors, raw)
    expect(rows[0]!.positionM!.covariance.xx).toBe(0)
    const mid = rows[1]!
    expect(mid.positionM!.covariance.xx).toBeCloseTo(2 * 0.015 ** 2 + 0.02 ** 2, 12)
    expect(mid.velocityMps!.covariance.xx).toBeCloseTo(0.015 ** 2 / 2 + 0.02 ** 2, 12)
    expect(mid.velocityMps!.covariance.xy).toBeCloseTo(2 * 0.02 ** 2, 12)
    expect(magnitude(mid.velocityMps!).value).toBeCloseTo(Math.sqrt(5), 12)
  })
  it('recovers a phase-shifted pendulum and rejects flat traces', () => {
    const swing = Array.from({ length: 101 }, (_, i) => ({
      frame: i, t: i / 20, x: 2 + 0.6 * Math.sin(i / 20 * 2 * Math.PI / 1.37 + 0.2), y: 0 }))
    const fit = harmonic(swing, 'x', errors)!
    expect(fit.period.value).toBeCloseTo(1.37, 6)
    expect(fit.frequency.value).toBeCloseTo(1 / 1.37, 6)
    expect(fit.amplitude.value).toBeCloseTo(0.6, 6)
    expect(fit.period.sigma).toBeGreaterThan(0)
    expect(harmonic(swing, 'y', errors)).toBeNull()
    expect(harmonic(projectile, 'x', errors)).toBeNull()
    expect(harmonic(projectile, 'y', errors)).toBeNull()
  })
})

describe('mechanics', () => {
  it('computes translational kinetic energy with velocity covariance', () => {
    const k = kinetic({ value: 2, sigma: 0 }, { value: { x: 3, y: 4 }, covariance: { xx: 0.01, xy: 0, yy: 0.01 } })
    expect(k.value).toBe(25)
    expect(k.sigma).toBeCloseTo(1, 12)
  })
  it('fits a −4 to +3 m/s collision, cancels scale and rejects unresolved approach', () => {
    const path = (v: number, sign: number) => times.slice(1, 7).map((time, i) => {
      const t = time * sign
      return { t, frame: i, x: 0, y: v * t - 4.905 * t * t }
    })
    const bounce = (v: number, relativeScale: number) =>
      collision(path(v, -1), path(3, 1), { value: 0, sigma: 0.001 }, { ...errors, relativeScale })
    expect(bounce(-4, 0)!.value).toBeCloseTo(0.75, 9)
    expect(bounce(-4, 1)).toEqual(bounce(-4, 0))
    expect(bounce(-0.001, 0)).toBeNull()
  })
  it('uses the shared impact time in both intervals and propagates into height and e', () => {
    const [first, last] = bounces([3, 4, 4.75].map(value => ({ value, sigma: 0.001 })))
    expect(first!.interval.value).toBe(1)
    expect(first!.height.value).toBeCloseTo(gravity / 8, 12)
    expect(first!.height.sigma).toBeCloseTo(gravity / 4 * Math.SQRT2 * 0.001, 12)
    expect(first!.e!.value).toBe(0.75)
    expect(first!.e!.sigma).toBeCloseTo(0.001 * Math.hypot(0.75, 1.75, 1), 12)
    expect(last!.e).toBeNull()
    expect(bounces([{ value: 0, sigma: 1 }, { value: 0, sigma: 1 }])[0]).toBeNull()
  })
})
