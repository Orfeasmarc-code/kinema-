export const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)
export const times = (a: number[], factor: number) => a.map(v => v * factor)
export const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]!)

/** Thin QR by modified Gram-Schmidt with reorthogonalization. Return R⁻¹Qᵀ
 * so the same linear map can be used for x, y and covariance propagation. */
export function leastSquares(columns: number[][]) {
  const n = columns[0]?.length ?? 0
  if (n < columns.length || !n) return null
  const q: number[][] = [], r: number[][] = []
  for (const column of columns) {
    if (column.length !== n) return null
    const v = column.slice()
    const coefficients = Array<number>(q.length).fill(0)
    for (let pass = 0; pass < 2; pass++) q.forEach((basis, j) => {
      const projection = dot(basis, v)
      coefficients[j]! += projection
      for (let i = 0; i < n; i++) v[i]! -= projection * basis[i]!
    })
    const norm = Math.sqrt(dot(v, v))
    if (!Number.isFinite(norm) || norm <= 1e-10 * Math.max(1, Math.sqrt(dot(column, column)))) return null
    q.push(times(v, 1 / norm))
    r.push([...coefficients, norm])
  }
  for (let i = q.length - 1; i >= 0; i--) {
    for (let j = i + 1; j < q.length; j++) q[i] = add(q[i]!, times(q[j]!, -r[j]![i]!))
    q[i] = times(q[i]!, 1 / r[i]![i]!)
  }
  return q
}

export function polynomial(t: number[], center: number, degree: number) {
  const h = t.reduce((max, v) => Math.max(max, Math.abs(v - center)), 0)
  if (!(h > 0) || degree < 1 || degree > 5) return null
  const rows = leastSquares(Array.from({ length: degree + 1 }, (_, k) => t.map(v => ((v - center) / h) ** k)))
  return rows?.map((row, k) => times(row, 1 / h ** k)) ?? null
}

export function rSquared(values: number[], fitted: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const total = values.reduce((s, v) => s + (v - mean) ** 2, 0)
  return total > 1e-24 ? 1 - values.reduce((s, v, i) => s + (v - fitted[i]!) ** 2, 0) / total : null
}
