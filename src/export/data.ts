import type { Analysis, Session } from '../analysis/model'
import { endpointCovariance } from '../calibration/scale'
import { gravity, magnitude } from '../physics/kinematics'
import { limits } from '../tracking/ncc'

export const headers = 'frame,time_s,x_px,y_px,x_m,y_m,vx_mps,vy_mps,speed_mps,ax_mps2,ay_mps2,confidence,' +
  'media_s,source,sigma_x_m,sigma_y_m,sigma_vx_mps,sigma_vy_mps,sigma_ax_mps2,sigma_ay_mps2,flags'

function field(value: unknown) {
  if (typeof value === 'string' && value) return '"' + value.replace(/^([\s]*[=+@-])/, "'$1").replaceAll('"', '""') + '"'
  return Number.isFinite(value) ? String(value) : ''
}

function* frames(session: Session, analysis: Analysis) {
  const timeline = session.inspection?.timeline
  if (!timeline) return
  let i = 0, j = 0
  for (let frame = 0; frame < timeline.count; frame++) {
    const mediaS = timeline.time(frame)
    const p = session.track.points[i]?.frame === frame ? session.track.points[i++] : undefined
    const row = analysis.results[j]?.frame === frame ? analysis.results[j++] : undefined
    const seconds = analysis.ratio ? (mediaS - analysis.zero) * analysis.ratio : null
    yield { frame, mediaS, seconds, p, row }
  }
}

export function* csv(session: Session, analysis: Analysis) {
  yield headers + '\r\n'
  for (const { frame, mediaS, seconds, p, row } of frames(session, analysis)) {
    const q = session.scale && row?.positionM, v = row?.velocityMps, a = row?.accelerationMps2
    const sigma = (variance?: number) => variance == null ? null : Math.sqrt(variance)
    yield [frame, seconds, p?.pointPx?.x, p?.pointPx?.y, q?.value.x, q?.value.y, v?.value.x, v?.value.y,
      v && magnitude(v).value, a?.value.x, a?.value.y, p?.confidence, mediaS, p?.source,
      sigma(q?.covariance.xx), sigma(q?.covariance.yy), sigma(v?.covariance.xx), sigma(v?.covariance.yy),
      sigma(a?.covariance.xx), sigma(a?.covariance.yy), p?.reason ?? row?.flags.join(' | ')].map(field).join(',') + '\r\n'
  }
}

export function* json(session: Session, a: Analysis) {
  const { id, title, inspection, duration, image, anchor, scale, fps, track, audio } = session
  const timeline = inspection?.timeline
  const { settings, ratio, mass, massSigma, origin, impacts, collisions, fits, bounces } = a
  const warnings = ['1σ placement only, independent ±1.5 px per axis. Shared scale and tracked origin.',
    'Fits use raw points and fixed indexed timestamps. Ruler tolerance and capture timing errors unknown.',
    'Confidence is similarity, not probability. Audio timing excludes sync, path and codec bias.']
  if (!ratio) warnings.push('Physical time unconfirmed.')
  if (!scale) warnings.push('No physical scale.')
  if (audio?.alignment === null) warnings.push('Audio-relative only.')
  if (scale?.short) warnings.push('Short reference.')
  const metadata = {
    schemaVersion: 1, version: '1.0.0', id, revision: track.revision,
    video: { title, widthPx: image.width, heightPx: image.height, rotationDeg: inspection?.rotation ?? null,
      durationS: duration, ticksPerSecond: timeline?.ticksPerSecond ?? null, presentation: inspection?.rate ?? null,
      captureFps: fps ? { value: fps, sigma: null } : null,
      timeMap: ratio ? [{ startMediaS: a.zero, endMediaS: timeline?.end ?? duration, startPhysicalS: 0,
        physicalPerMedia: { value: ratio, sigma: null }, source: 'user' }] : [] },
    calibration: scale && { ...scale, frame: anchor, originPx: origin?.pointPx ?? scale.aPx },
    tracking: { limits, placementSigmaPx: 1.5, originFrame: origin?.frame ?? null, axisTiltDeg: settings.tilt },
    audio: audio ? { alignmentS: audio.alignment, settings: audio.settings, timing: inspection?.audio } : null,
    impacts, bounces, collisions, fits, settings,
    fit: { degree: settings.smoothing ? settings.degree : 2, windowFrames: settings.smoothing ? settings.windowFrames : 3,
      splitAtFrames: a.results.filter((r, i) => i && a.results[i - 1]!.segment !== r.segment).map(r => r.frame) },
    massKg: mass ? { value: mass, sigma: massSigma } : null, gravityMps2: { value: gravity, sigma: 0 }, warnings,
  }
  yield JSON.stringify(metadata).slice(0, -1) + ',"frames":['
  for (const { frame, seconds, mediaS, p } of frames(session, a)) {
    const end = frame + 1 < timeline!.count ? timeline!.time(frame + 1) : timeline!.end
    yield (frame ? ',' : '') + JSON.stringify({ index: frame, ptsTicks: timeline!.ptsTicks?.(frame),
      mediaS, durationS: end - mediaS, physicalS: seconds === null ? null : { value: seconds, sigma: null },
      seek: p ? 'verified' : 'unavailable' })
  }
  yield '],"observations":['
  for (const [i, p] of track.points.entries()) {
    yield (i ? ',' : '') + JSON.stringify({ ...p, covariancePx2: p.pointPx && endpointCovariance,
      review: p.pointPx ? 'accepted' : 'rejected' })
  }
  yield '],"results":['
  if (scale) for (const [i, row] of a.results.entries()) yield (i ? ',' : '') + JSON.stringify(row)
  yield ']}'
}

export function exportBlob(session: Session, analysis: Analysis, format: 'csv' | 'json') {
  const chunks: Blob[] = []
  let part = ''
  for (const line of (format === 'csv' ? csv : json)(session, analysis)) {
    part += line
    if (part.length >= 262144) { chunks.push(new Blob([part])); part = '' }
  }
  return new Blob([...chunks, part], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' })
}
