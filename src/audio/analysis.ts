import type { AudioTiming } from '../video/fpsDetector'

export type Peak = { sample: number, amplitude: number, flags: string[], source: 'detector' | 'manual' }
export type Bins = { stride: number, min: Float32Array, max: Float32Array }
export type Signal = ReturnType<typeof analyze>
export const defaults = { multiplier: 6, refractoryMs: 35 }

// A minimum onset of -54 dBFS prevents rounding noise in quiet recordings from firing.
const floor = 0.002
const stride = 32

function pyramid(base: Bins) {
  const levels = [base]
  while (base.min.length > 1) {
    const min = new Float32Array(Math.ceil(base.min.length / 2))
    const max = new Float32Array(min.length)
    for (let i = 0; i < min.length; i++) {
      min[i] = Math.min(base.min[i * 2]!, base.min[i * 2 + 1] ?? Infinity)
      max[i] = Math.max(base.max[i * 2]!, base.max[i * 2 + 1] ?? -Infinity)
    }
    base = { stride: base.stride * 2, min, max }
    levels.push(base)
  }
  return levels
}

// One pass over each channel, keeping sample indices of absolute extrema for refinement.
// RMS and display bins use DC-corrected samples, never a phase-cancelling stereo mix.
export function analyze(channels: Float32Array[], rate: number) {
  const length = channels[0]?.length
  if (!length || !Number.isFinite(rate) || rate < 8000 || rate > 192000 ||
      channels.some(channel => channel.length !== length)) throw new RangeError('Invalid audio format.')
  const windowSize = Math.round(rate * 0.002)
  const windows = Math.ceil(length / windowSize)
  const rms = new Float32Array(windows), amplitude = new Float32Array(windows)
  const samples = new Uint32Array(windows), clipped = new Uint8Array(windows)
  const min = new Float32Array(Math.ceil(length / stride)).fill(Infinity)
  const max = new Float32Array(min.length).fill(-Infinity)

  const means = channels.map(data => {
    const dc = new Float32Array(windows)
    for (let i = 0; i < windows; i++) {
      const start = i * windowSize, end = Math.min(length, start + windowSize)
      // Borrow context for a partial final window so even a one-sample tail is measurable.
      const dcStart = Math.max(0, end - windowSize)
      let mean = 0
      for (let j = dcStart; j < end; j++) mean += data[j]!
      mean /= end - dcStart
      dc[i] = mean
      let energy = 0
      for (let j = start; j < end; j++) {
        const value = data[j]! - mean
        const bin = Math.floor(j / stride)
        min[bin] = Math.min(min[bin]!, value)
        max[bin] = Math.max(max[bin]!, value)
        energy += value * value
        if (Math.abs(value) > amplitude[i]!) {
          amplitude[i] = Math.abs(value)
          samples[i] = j
        }
        if (Math.abs(data[j]!) >= 0.999) clipped[i] = 1
      }
      rms[i] = Math.max(rms[i]!, Math.sqrt(energy / (end - start)))
    }
    return dc
  })
  const changes = rms.map((v, i) => v - (rms[i - 1] ?? 0))
  return { rate, length, channels, means, levels: pyramid({ min, max, stride }), samples, amplitude, clipped, changes, windowSize }
}

// Recover detail finer than a display bin from the original PCM at high zoom.
export function sampleBounds(signal: Signal, sample: number) {
  const window = Math.floor(sample / signal.windowSize)
  let min = Infinity, max = -Infinity
  for (let i = 0; i < signal.channels.length; i++) {
    const value = signal.channels[i]![sample]! - signal.means[i]![window]!
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  return { min, max }
}

function median(data: number[]) {
  data.sort((a, b) => a - b)
  const mid = Math.floor(data.length / 2)
  return (data[mid]! + data[Math.floor((data.length - 1) / 2)]!) / 2
}

export function detectPeaks(signal: Signal, options = defaults): Peak[] {
  const { changes, rate, samples, amplitude, clipped } = signal
  const { multiplier, refractoryMs } = options
  if (!(multiplier > 0 && Number.isFinite(multiplier) && refractoryMs >= 0 && Number.isFinite(refractoryMs)))
    throw new RangeError('Invalid detector parameters.')
  const peaks: Peak[] = []
  let strongest = 0
  for (let i = 0; i < changes.length; i++) {
    const strength = Math.max(0, changes[i]!)
    if (strength < floor) continue
    // Estimate noise from signed changes over 100 ms. Rectifying the background would
    // make its MAD collapse to zero whenever at least half the windows are falling.
    const local = Array.from(changes.subarray(Math.max(0, i - 25), i + 26))
    const middle = median(local)
    const mad = median(local.map(v => Math.abs(v - middle)))
    const threshold = Math.max(floor, middle + multiplier * Math.max(floor / defaults.multiplier, 1.4826 * mad))
    if (strength < threshold) continue
    const sample = samples[i]!
    const prev = peaks[peaks.length - 1]
    const distance = prev ? (sample - prev.sample) * 1000 / rate : Infinity
    const flags: string[] = []
    if (clipped[i]) flags.push('clipped')
    if (strength < threshold * 2) flags.push('weak')
    if (distance < refractoryMs) {
      if (strength <= strongest) continue
      peaks.pop()
    } else if (prev && distance < 120 && amplitude[i]! < prev.amplitude * 0.6) flags.push('possible echo')
    peaks.push({ sample, amplitude: amplitude[i]!, source: 'detector', flags })
    strongest = strength
  }
  return peaks
}

export function sampleMs(sample: number, rate: number, startS = 0, primingS = 0) {
  if (!Number.isSafeInteger(sample) || sample < 0 || !Number.isFinite(rate) || rate <= 0 ||
    !Number.isFinite(startS) || !Number.isFinite(primingS)) throw new RangeError('Invalid sample time.')
  return 1000 * (startS + sample / rate - primingS)
}

export function atMs(ms: number, signal: Signal, offset: number) {
  return Math.min(signal.length - 1, Math.max(0, Math.round((ms / 1000 - offset) * signal.rate)))
}

export function manualPeak(signal: Signal, sample: number): Peak {
  if (!Number.isInteger(sample) || sample < 0 || sample >= signal.length) throw new RangeError('Invalid sample index.')
  const amplitude = Math.max(...signal.channels.map(c => Math.abs(c[sample]!)))
  return { sample, amplitude, source: 'manual', flags: amplitude >= 0.999 ? ['clipped'] : [] }
}

// Browsers disagree on whether decoder priming and leading edits are already applied.
// Only choose an origin when the decoded extent distinguishes all plausible alignments.
export function audioOffset(timing: AudioTiming | 'unknown' | 'absent', length: number, rate: number) {
  if (typeof timing === 'string') return null
  const { start, trim, rawDuration, duration } = timing
  const aligned = [
    { seconds: rawDuration, offset: start - trim },
    { seconds: rawDuration - trim, offset: start },
    { seconds: duration, offset: start },
    { seconds: duration + start, offset: 0 },
  ].filter(case_ => Math.abs(case_.seconds - length / rate) < 0.001 + 1 / rate)
  const result = aligned[0]?.offset
  if (result === undefined || aligned.some(a => Math.abs(a.offset - result) > 1 / rate)) return null
  return result
}
