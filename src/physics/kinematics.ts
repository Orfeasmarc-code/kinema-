import type { Point } from '../calibration/scale'
import type { Observation } from '../tracking/track'
import type { Timeline } from '../video/timeline'
import { dot, polynomial, times } from './leastSquares'

export type Estimate = { value: number, sigma: number }
export type Sample = Point & { t: number, frame: number }
export type Errors = { origin: number, placementM: number, relativeScale: number }
export type Options = { smoothing: boolean, degree: number, windowFrames: number }
export const gravity = 9.80665

export function position(p: Point, origin: Point, scale: number, tilt = 0) {
  const dx = (p.x - origin.x) * scale, dy = (origin.y - p.y) * scale
  return { x: dx * Math.cos(tilt) + dy * Math.sin(tilt), y: dy * Math.cos(tilt) - dx * Math.sin(tilt) }
}

// A selected tracked origin shares its localization error with that row of the design.
function independentVariance(weights: number[], samples: Sample[], errors: Errors) {
  const sum = weights.reduce((s, v) => s + v, 0)
  const shared = weights[samples.findIndex(p => p.frame === errors.origin)] ?? 0
  return Math.max(0, dot(weights, weights) + sum * sum - 2 * sum * shared) * errors.placementM ** 2
}

export function estimate(value: number, weights: number[], samples: Sample[], errors: Errors, scaleSensitive = true) {
  return { value, sigma: Math.hypot(Math.sqrt(independentVariance(weights, samples, errors)),
    scaleSensitive ? errors.relativeScale * value : 0) }
}

function vector(weights: number[], samples: Sample[], errors: Errors) {
  const x = dot(weights, samples.map(p => p.x)), y = dot(weights, samples.map(p => p.y))
  const variance = independentVariance(weights, samples, errors)
  const s2 = errors.relativeScale ** 2
  return { value: { x, y }, covariance: { xx: variance + x * x * s2, xy: x * y * s2, yy: variance + y * y * s2 } }
}
export type Vector = ReturnType<typeof vector>

export function magnitude({ value: { x, y }, covariance: { xx, xy, yy } }: Vector) {
  const value = Math.hypot(x, y)
  return { value, sigma: value ? Math.sqrt(Math.max(0, x * x * xx + 2 * x * y * xy + y * y * yy)) / value : null }
}

export function kinetic(mass: Estimate, velocity: Vector) {
  const { value, sigma } = magnitude(velocity)
  return { value: mass.value * value ** 2 / 2, sigma: sigma === null ? null :
    Math.hypot(value ** 2 * mass.sigma / 2, mass.value * value * sigma) }
}

export function segments(points: Observation[], timeline: Timeline, impacts: number[], origin: Point,
  scale: number, ratio: number, tilt: number) {
  const groups: Sample[][] = []
  let previous: Sample | undefined
  let impact = 0
  for (const p of points) {
    if (!p.pointPx) { previous = undefined; continue }
    const media = timeline.time(p.frame)
    let split = !previous || p.frame - previous.frame > p.stride
    if (previous && !split) {
      for (let i = previous.frame; i < p.frame; i++) if (timeline.gapAfter?.(i)) split = true
    }
    while (impact < impacts.length && impacts[impact]! <= media) { split = true; impact++ }
    if (split) groups.push([])
    previous = { frame: p.frame, t: (media - timeline.time(0)) * ratio, ...position(p.pointPx, origin, scale, tilt) }
    groups.at(-1)!.push(previous)
  }
  return groups
}

// Three-point interpolation gives central differences on a uniform grid and
// the proper asymmetric weights on irregular PTS. SG uses a larger local QR fit.
export function derive(group: Sample[], errors: Errors, options: Options, physical = true) {
  const { smoothing, degree, windowFrames } = options
  const n = smoothing ? windowFrames : Math.min(3, group.length)
  return group.map((sample, i) => {
    const flags: string[] = []
    const half = Math.floor(n / 2)
    const start = Math.max(0, Math.min(i - half, group.length - n))
    const local = group.slice(start, start + n)
    const raw = vector([1], [sample], errors)
    const valid = !smoothing || (degree >= 2 && n % 2 === 1 && n > degree + 1 && local.length === n)
    const rows = valid ? polynomial(local.map(p => p.t), sample.t, smoothing ? degree : n - 1) : null
    if (rows && (i < half || i + half >= group.length)) flags.push('one-sided')
    if (!rows || !rows[2]) flags.push('insufficient support')
    if (!physical) flags.push('media time only')
    const positionM = smoothing ? rows ? vector(rows[0]!, local, errors) : null : raw
    const velocityMps = physical && rows?.[1] ? vector(rows[1], local, errors) : null
    const accelerationMps2 = physical && rows?.[2] ? vector(times(rows[2], 2), local, errors) : null
    return { frame: sample.frame, t: sample.t, raw, positionM, velocityMps, accelerationMps2, flags }
  })
}
export type Result = ReturnType<typeof derive>[number]
