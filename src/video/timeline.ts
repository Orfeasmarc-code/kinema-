export type Rate = {
  kind: 'constant' | 'variable' | 'unknown'
  fps: number | null
  rational: string | null
  evidence: 'sample-table' | 'none'
  intervals: number
  reason: string | null
}

export function unknownRate(reason: string, intervals = 0): Rate {
  return { kind: 'unknown', fps: null, rational: null, evidence: intervals ? 'sample-table' : 'none', intervals, reason }
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

// Fit accumulated PTS, so small but systematic drift cannot hide inside per-frame rounding.
export function classifyRate(ticks: Float64Array, scale: number): Rate {
  const count = ticks.length - 1
  if (count < 1 || !Number.isInteger(scale) || scale <= 0) return unknownRate('Missing timing data.')
  const deltas = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    const delta = ticks[i + 1]! - ticks[i]!
    if (!Number.isSafeInteger(delta) || delta <= 0) return unknownRate('Ambiguous presentation times.')
    deltas[i] = delta
  }
  const median = deltas.sort()[Math.floor(count / 2)]!
  const gaps = deltas.filter(d => d > median * 3).length
  const intervals = count - gaps
  if (intervals < 8) return unknownRate('Fewer than eight continuous intervals.', intervals)
  const span = ticks[count]! - ticks[0]!
  const fits = (period: number) => ticks.every((t, i) => Math.abs(t - ticks[0]! - period * i) <= 1 + 1e-8)
  const evidence = 'sample-table'
  if (!gaps) {
    // Exact constant deltas take precedence over nearby nominal standards (e.g. 59.94 vs 60).
    if (deltas[0] !== deltas[count - 1]) {
      for (const n of [24, 25, 30, 50, 60, 120, 240]) {
        for (const d of [1000, 1001]) {
          if (fits(scale * d / (n * 1000))) {
            return { kind: 'constant', fps: n * 1000 / d, rational: d === 1000 ? String(n) : n * 1000 + '/1001',
              evidence, intervals, reason: 'Fits within one timing tick.' }
          }
        }
      }
    }
    if (fits(span / count)) {
      const divisor = gcd(count * scale, span)
      const denominator = span / divisor
      return { kind: 'constant', fps: count * scale / span, evidence, intervals, reason: null,
        rational: String(count * scale / divisor) + (denominator === 1 ? '' : '/' + denominator) }
    }
  }
  return { kind: 'variable', fps: null, rational: null, evidence, intervals,
    reason: gaps ? gaps + ' timing gap(s) over three median intervals.' : 'Using individual presentation times.' }
}

export type Timeline = {
  count: number
  ticksPerSecond?: number, ptsTicks?: (frame: number) => string, gapAfter?: (frame: number) => boolean
  indexed: boolean
  tolerance: number
  time: (frame: number) => number
  at: (seconds: number) => number
  end: number
}

export function indexedTimeline(ticks: Float64Array, scale: number, startTick: number, delay: number, end: number): Timeline {
  const deltas = ticks.slice(1).map((tick, i) => tick - ticks[i]!).sort()
  const median = deltas[Math.floor(deltas.length / 2)] ?? Infinity
  const time = (i: number) => delay + (ticks[i]! - startTick) / scale
  return {
    ticksPerSecond: scale, ptsTicks: i => String(ticks[i]), gapAfter: i => ticks[i + 1]! - ticks[i]! > median * 3,
    indexed: true, count: ticks.length, tolerance: Math.max(1 / scale, 1e-6), time, end,
    at(seconds) {
      let lo = 0, hi = ticks.length
      while (hi - lo > 1) {
        const mid = Math.floor((hi + lo) / 2)
        if (time(mid) <= seconds + 1e-9) lo = mid
        else hi = mid
      }
      return lo
    },
  }
}

export function manualTimeline(duration: number, fps: number): Timeline | null {
  const count = Math.ceil(duration * fps - 1e-9)
  if (!(duration > 0 && fps > 0 && count > 0 && Number.isSafeInteger(count))) return null
  return {
    indexed: false, count, tolerance: 0, end: duration, time: i => i / fps,
    at: seconds => Math.max(0, Math.min(count - 1, Math.floor(seconds * fps + 1e-9))),
  }
}

export function stepTarget(timeline: Timeline, index: number, duration: number) {
  const frame = Math.max(0, Math.min(timeline.count - 1, index))
  const start = timeline.time(frame)
  const end = Math.min(duration, frame + 1 < timeline.count ? timeline.time(frame + 1) : timeline.end)
  return { frame, start, seek: start + Math.max(0, end - start) / 2 }
}

export function matchesFrame(timeline: Timeline, index: number, mediaTime: number) {
  if (!timeline.indexed || index < 0 || index >= timeline.count) return false
  const t = timeline.time(index)
  const left = index ? t - timeline.time(index - 1) : Infinity
  const right = index + 1 < timeline.count ? timeline.time(index + 1) - t : timeline.end - t
  const distance = Math.abs(mediaTime - t)
  return distance <= timeline.tolerance && distance < Math.min(left, right) / 2
}

// Valid only after the user confirms a one-to-one capture / playback relationship.
export function physicalTime(mediaS: number, playbackFps: number, captureFps: number) {
  if (![mediaS, playbackFps, captureFps].every(Number.isFinite) || playbackFps <= 0 || captureFps <= 0) return null
  const t = mediaS * playbackFps / captureFps
  return Number.isFinite(t) ? t : null
}
