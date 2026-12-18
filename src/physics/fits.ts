import { add, dot, leastSquares, polynomial, rSquared, times } from './leastSquares'
import { estimate, type Errors, type Sample } from './kinematics'

export function fitMotion(samples: Sample[], errors: Errors) {
  const start = samples[0]?.t ?? 0
  const t = samples.map(p => p.t - start)
  const x = samples.map(p => p.x), y = samples.map(p => p.y)
  const line = polynomial(t, 0, 1), quad = polynomial(t, 0, 2)
  function measure(row: number[], values: number[]) {
    return estimate(dot(row, values), row, samples, errors)
  }
  let linear = null, projectile = null
  if (line) {
    const x0 = measure(line[0]!, x), v = measure(line[1]!, x)
    linear = { x0, v, r2: rSquared(x, t.map(s => x0.value + v.value * s)) }
  }
  if (quad) {
    const y0 = measure(quad[0]!, y), vy = measure(quad[1]!, y), ay = measure(times(quad[2]!, 2), y)
    // At the vertex dy/dt vanishes, so this row also gives the first-order height Jacobian.
    const apexT = ay.value < -Math.max(1e-12, ay.sigma) ? -vy.value / ay.value : null
    const apex = apexT === null ? null : measure(add(quad[0]!, add(times(quad[1]!, apexT), times(quad[2]!, apexT ** 2))), y)
    projectile = { y0, vy, ay, apex, apexT, extrapolated: apexT !== null && (apexT < 0 || apexT > t.at(-1)!),
      r2: rSquared(y, t.map(s => y0.value + vy.value * s + ay.value * s * s / 2)) }
  }
  return { start, linear, projectile }
}

function sinusoid(t: number[], values: number[], frequency: number) {
  const phase = t.map(s => s * 2 * Math.PI * frequency)
  const columns = [t.map(() => 1), phase.map(Math.sin), phase.map(Math.cos)]
  const rows = leastSquares(columns)
  if (!rows) return null
  const c = dot(rows[0]!, values), a = dot(rows[1]!, values), b = dot(rows[2]!, values)
  const fitted = phase.map(v => c + a * Math.sin(v) + b * Math.cos(v))
  return { a, b, c, columns, r2: rSquared(values, fitted) }
}

// Profile the residual over frequency, then refine the best lobe. Bound work
// on long clips and evaluate the final solution on every original timestamp.
export function harmonic(samples: Sample[], axis: 'x' | 'y', errors: Errors) {
  if (samples.length < 8) return null
  const t = samples.map(p => p.t - samples[0]!.t), y = samples.map(p => p[axis])
  const span = t.at(-1)!
  if (!(span > 0)) return null
  const subset = Array.from({ length: Math.min(512, t.length) }, (_, i) =>
    Math.round(i * (t.length - 1) / Math.min(511, t.length - 1)))
  const ts = subset.map(i => t[i]!), ys = subset.map(i => y[i]!)
  // A partial sine can explain a large fraction of a monotone trend or a single arc.
  // Require a better fit than a quadratic on the same samples before claiming a period.
  const baseline = polynomial(ts, 0, 2)
  if (!baseline) return null
  const coefficients = baseline.map(row => dot(row, ys))
  const trend = rSquared(ys, ts.map(u => coefficients[0]! + u * coefficients[1]! + u * u * coefficients[2]!))
  if (trend === null || trend > 1 - 1e-10) return null
  const score = (cycles: number) => sinusoid(ts, ys, cycles / span)?.r2 ?? -Infinity
  const max = Math.min(64, (t.length - 1) / 3)
  let best = -Infinity, cycles = 1
  for (let k = 1; k <= max; k += 0.125) {
    const v = score(k)
    if (v > best) { best = v; cycles = k }
  }
  if (best < 0.75) return null
  let left = Math.max(1, cycles - 0.125), right = Math.min(max, cycles + 0.125)
  for (let i = 0; i < 48; i++) {
    const d = (right - left) / 3
    if (score(left + d) < score(right - d)) left += d
    else right -= d
  }
  const f = (left + right) / (2 * span)
  const fit = sinusoid(t, y, f)
  if (!fit || fit.r2 === null || fit.r2 < 0.75 || fit.r2 <= trend) return null
  const { a, b, c, columns, r2 } = fit
  const amplitude = Math.hypot(a, b)
  const df = t.map((s, i) => 2 * Math.PI * s * (a * columns[2]![i]! - b * columns[1]![i]!))
  const rows = leastSquares([...columns, df])
  if (!rows || !amplitude) return null
  const frequency = estimate(f, rows[3]!, samples, errors, false)
  const A = estimate(amplitude, add(times(rows[1]!, a / amplitude), times(rows[2]!, b / amplitude)), samples, errors)
  return { axis, frequency, period: { value: 1 / f, sigma: frequency.sigma / f ** 2 }, amplitude: A, a, b, c, r2 }
}
