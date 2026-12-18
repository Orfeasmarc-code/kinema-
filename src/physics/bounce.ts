import { estimate, gravity, type Errors, type Estimate, type Sample } from './kinematics'
import { dot, polynomial } from './leastSquares'

export function bounces(events: Estimate[]) {
  return events.slice(1).map((end, i) => {
    const start = events[i]!, next = events[i + 2]
    const dt = end.value - start.value, sigma = Math.hypot(start.sigma, end.sigma)
    if (!(dt > sigma)) return null
    const ratio = next ? (next.value - end.value) / dt : null
    // Adjacent intervals share the middle timestamp with opposite signs.
    const e = next && ratio !== null && next.value - end.value > Math.hypot(next.sigma, end.sigma) ? { value: ratio,
      sigma: Math.hypot(ratio * start.sigma, (1 + ratio) * end.sigma, next.sigma) / dt } : null
    return { interval: { value: dt, sigma }, height: { value: gravity * dt * dt / 8, sigma: gravity * dt * sigma / 4 }, e }
  })
}

// Independent fits on disjoint sides of a fixed horizontal surface. Common
// spatial scale cancels in the ratio. Origin cancels in each slope.
export function collision(before: Sample[], after: Sample[], at: Estimate, errors: Errors) {
  function approach(samples: Sample[]) {
    const rows = polynomial(samples.map(p => p.t), at.value, 2)
    if (!rows) return null
    const y = samples.map(p => p.y)
    const v = estimate(dot(rows[1]!, y), rows[1]!, samples, errors, false)
    return { ...v, a: 2 * dot(rows[2]!, y) }
  }
  const u = approach(before), v = approach(after)
  if (!u || !v || u.value >= -Math.max(1e-10, u.sigma) || v.value < -1e-10) return null
  const value = -v.value / u.value
  return { value, sigma: Math.hypot(value * u.sigma, v.sigma, (value * u.a + v.a) * at.sigma) / Math.abs(u.value) }
}
