import { abrupt, match } from './ncc'
import type { Job, Reply } from './track'

let seed: Job
self.onmessage = ({ data }: MessageEvent<Job>) => {
  if (data.type === 'seed') { seed = data; return }
  const { session, revision, request, frame, origin, ratio } = data
  const scores = match(seed, data, seed.circular)
  const { offset, ncc, runnerUpNcc, confidence } = scores
  const pointPx = offset && {
    x: origin.x + offset.x * ratio + seed.center.x - seed.origin.x,
    y: origin.y + offset.y * ratio + seed.center.y - seed.origin.y,
  }
  const jump = pointPx && data.radius && abrupt(pointPx, data.center, data.radius * ratio)
  self.postMessage({ session, revision, request, frame, seedFrame: seed.frame, ncc, runnerUpNcc, confidence,
    pointPx: jump ? null : pointPx, reason: jump ? 'Abrupt jump' : scores.reason } satisfies Reply)
}
