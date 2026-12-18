import type { AudioMarks } from '../audio/AudioPanel'
import type { calibrate, Size } from '../calibration/scale'
import type { Inspection } from '../video/fpsDetector'
import type { Track } from '../tracking/track'
import { bounces, collision } from '../physics/bounce'
import { derive, gravity, kinetic, segments } from '../physics/kinematics'
import { fitMotion, harmonic } from '../physics/fits'

export type Session = {
  id: string, title: string, image: Size, duration: number, inspection?: Inspection,
  fps: number | null, scale: ReturnType<typeof calibrate>, anchor: number | null, track: Track, audio?: AudioMarks
}
export const defaults = {
  origin: null as number | null, tilt: 0, realTime: false, smoothing: false, degree: 3, windowFrames: 7,
  vertical: false, mass: '', massSigma: '', timingMs: '', harmonicAxis: 'x' as 'x' | 'y', split: true
}
export type Settings = typeof defaults

export function analyze(session: Session, settings: Settings) {
  const { scale, track, inspection, fps, audio } = session
  const timeline = inspection?.timeline
  const playback = inspection?.rate.fps
  const ratio = playback && fps ? playback / fps : settings.realTime ? 1 : null
  const zero = timeline?.time(0) ?? 0
  const marks = audio?.marks ?? []
  const eventSigma = audio ? Math.hypot(1 / (Math.sqrt(12) * audio.rate), Math.max(0, +settings.timingMs) / 1000) : 0
  const impacts = marks.map(p => {
    const media = p.sample / audio!.rate + (audio!.alignment ?? 0)
    const time = ratio ? { value: (media - (audio!.alignment === null ? 0 : zero)) * ratio, sigma: eventSigma * ratio } : null
    return { ...p, sampleRateHz: audio!.rate, mediaMs: { value: media * 1000, sigma: eventSigma * 1000 },
      physicalMs: time && { value: time.value * 1000, sigma: time.sigma * 1000 } }
  })
  const times = impacts.flatMap(p => p.physicalMs ? [{ value: p.physicalMs.value / 1000, sigma: p.physicalMs.sigma / 1000 }] : [])
  const aligned = settings.split && audio?.alignment != null
  const cuts = aligned ? impacts.map(p => p.mediaMs.value / 1000) : []
  const origin = track.points.find(p => p.frame === settings.origin && p.pointPx) ?? track.points.find(p => p.pointPx)
  const s = scale?.scaleMPerPx
  const errors = { origin: origin?.frame ?? -1, placementM: 1.5 * (s?.value ?? 1), relativeScale: s ? s.sigma / s.value : 0 }
  const groups = origin?.pointPx && timeline ? segments(track.points, timeline, cuts, origin.pointPx, s?.value ?? 1,
    ratio ?? 1, settings.tilt * Math.PI / 180) : []
  const mass = +settings.mass > 0 && +settings.mass <= 1e9 ? +settings.mass : null
  const massSigma = settings.massSigma && +settings.massSigma >= 0 ? +settings.massSigma : null
  const fits = groups.map(group => {
    if (!s || !ratio) return null
    return { first: group[0]!.frame, last: group.at(-1)!.frame, ...fitMotion(group, errors),
      harmonic: harmonic(group, settings.harmonicAxis, errors) }
  })
  const manual = new Set(track.points.filter(p => p.source === 'manual').map(p => p.frame))
  const results = groups.flatMap((group, segment) =>
    derive(group, errors, settings.smoothing && s ? settings : { ...settings, smoothing: false }, !!ratio && !!s).map(row => {
      const v = row.velocityMps, q = row.positionM
      const k = mass && v ? kinetic({ value: mass, sigma: massSigma ?? 0 }, v) : null
      const kineticJ = k && { value: k.value, sigma: massSigma === null ? null : k.sigma }
      const potentialJ = s && mass && q && settings.vertical ? { value: mass * gravity * q.value.y,
        sigma: massSigma === null ? null : gravity * Math.hypot(mass * Math.sqrt(q.covariance.yy), q.value.y * massSigma) } : null
      return { ...row, manual: manual.has(row.frame), segment, kineticJ, potentialJ, mechanicalJ: kineticJ && potentialJ ? kineticJ.value + potentialJ.value : null }
    }))
  const collisions = []
  if (s && ratio && aligned && settings.vertical && timeline) {
    let i = 0
    for (const [k, event] of times.entries()) {
      while (i < groups.length && groups[i]!.at(-1)!.t < event.value) i++
      const before = groups[i - 1]?.slice(-7), after = groups[i]?.slice(0, 7)
      if (!before || !after || after[0]!.frame !== before.at(-1)!.frame + 1 ||
          timeline.gapAfter?.(before.at(-1)!.frame) || (times[k - 1]?.value ?? -Infinity) > before.at(-1)!.t ||
          (times[k + 1]?.value ?? Infinity) <= after[0]!.t) continue
      const restitution = collision(before, after, event, errors)
      collisions.push({ impact: k, normal: { x: 0, y: 1 }, beforeFrames: before.map(p => p.frame),
        afterFrames: after.map(p => p.frame), restitution, flags: !restitution ? ['unresolved approach or separation'] :
          restitution.value > 1 ? ['check geometry or energy input'] : [] })
    }
  }
  return { ratio, zero, origin, impacts, bounces: bounces(times), results, fits, collisions, mass, massSigma, settings }
}
export type Analysis = ReturnType<typeof analyze>
export type Row = Analysis['results'][number]
export type Model = NonNullable<Analysis['fits'][number]>
