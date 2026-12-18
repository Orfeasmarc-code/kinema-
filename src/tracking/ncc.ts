import type { Point } from '../calibration/scale'

export type Patch = { width: number, height: number, luma: Uint8Array }
export const limits = { score: 0.72, margin: 0.06, contrast: 3 }

function prepare(patch: Patch, circular: boolean) {
  const { width, height, luma } = patch
  if (width * height !== luma.length || !luma.length) return null
  // Circular support avoids following background pixels at the corners of a round target.
  const inset = Array.from({ length: height }, (_, i) => circular ?
    Math.round(width / 2 * (1 - Math.sqrt(1 - ((2 * i + 1) / height - 1) ** 2))) : 0)
  const values = luma.filter((_, i) => {
    const edge = inset[Math.floor(i / width)]!
    return i % width >= edge && i % width < width - edge
  })
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const centered = Float64Array.from(values, v => v - mean)
  const energy = centered.reduce((a, b) => a + b * b, 0)
  return energy >= limits.contrast ** 2 * values.length ? { centered, energy, inset } : null
}

// Zero-mean template makes the candidate mean cancel in the dot product.
export function match(template: Patch, crop: Patch, circular = false) {
  const cols = crop.width - template.width + 1, rows = crop.height - template.height + 1
  const t = prepare(template, circular)
  const missing = { offset: null, ncc: null, runnerUpNcc: null, confidence: 0 }
  if (!t) return { ...missing, reason: 'Low template contrast' }
  if (cols <= 0 || rows <= 0 || crop.width * crop.height !== crop.luma.length)
    return { ...missing, reason: 'Incomplete window' }
  const scores = new Float64Array(rows * cols).fill(-Infinity)
  let best = -Infinity, x = 0, y = 0
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let sum = 0, square = 0, dot = 0, n = 0
    for (let dy = 0; dy < template.height; dy++) {
      const edge = t.inset[dy]!
      let at = (j + dy) * crop.width + i + edge
      for (let dx = edge; dx < template.width - edge; dx++) {
        const v = crop.luma[at++]!
        sum += v
        square += v * v
        dot += t.centered[n++]! * v
      }
    }
    const energy = square - sum * sum / n
    if (energy < n * limits.contrast ** 2) continue
    const score = Math.max(-1, Math.min(1, dot / Math.sqrt(t.energy * energy)))
    scores[j * cols + i] = score
    if (score > best) { best = score; x = i; y = j }
  }
  if (!Number.isFinite(best)) return { ...missing, reason: 'No visible texture' }
  const exclusion = Math.max(2, Math.floor(Math.min(template.width, template.height) / 4))
  let second = -Infinity
  scores.forEach((v, i) => {
    if (Math.hypot(i % cols - x, Math.floor(i / cols) - y) > exclusion) second = Math.max(second, v)
  })
  const margin = best - second
  const reason = best < limits.score ? 'Low similarity' : margin < limits.margin ? 'Ambiguous match'
    : !x || !y || x === cols - 1 || y === rows - 1 ? 'Search boundary' : null
  return { offset: reason ? null : { x, y }, ncc: best, runnerUpNcc: Number.isFinite(second) ? second : null,
    confidence: Math.max(0, Math.min(best, limits.score * margin / limits.margin)), reason }
}

export function predict(last: Point, previous: Point | undefined, timeRatio: number, size: number, resolution = 1) {
  const vx = previous ? (last.x - previous.x) * timeRatio : 0
  const vy = previous ? (last.y - previous.y) * timeRatio : 0
  const radius = Math.min(56, Math.ceil(previous ? size / 2 + Math.hypot(vx, vy) * 0.65 / resolution : size * 1.5))
  return { center: { x: last.x + vx, y: last.y + vy }, radius }
}

export function abrupt(candidate: Point, center: Point, radiusPx: number) {
  return Math.hypot(candidate.x - center.x, candidate.y - center.y) > 0.9 * radiusPx
}
