import type { Point } from '../calibration/scale'
import type { Patch } from './ncc'

export type Observation = {
  frame: number, pointPx: Point | null, source: 'manual' | 'ncc' | 'missing',
  ncc: number | null, runnerUpNcc: number | null, confidence: number | null,
  reason: string | null, stride: number, patchSize?: number, circular?: boolean, seedFrame?: number
}
export function manual(frame: number, pointPx: Point, stride = 1): Observation {
  return { frame, pointPx, source: 'manual', ncc: null, runnerUpNcc: null, confidence: null, reason: null, stride }
}

type Change = { frame: number, previous: Observation[] }
export type Track = { points: Observation[], history: Change[], revision: number }
export const emptyTrack: Track = { points: [], history: [], revision: 0 }

// Only a deliberate user edit can replace an anchor. Undo stores changed runs, not full tracks.
export function edit(track: Track, frame: number, next: Observation | null): Track {
  const { points, history, revision } = track
  const at = points.findIndex(p => p.frame >= frame)
  const start = at < 0 ? points.length : at
  if (next && next.source !== 'manual' && points[start]?.frame === frame && points[start].source === 'manual') return track
  let end = start
  if (points[end]?.frame === frame) end++
  while (points[end] && points[end]!.source !== 'manual') end++
  const updated = points.slice()
  const previous = updated.splice(start, end - start, ...next ? [next] : [])
  return { points: updated, history: [...history.slice(-199), { frame, previous }], revision: revision + 1 }
}

export function undo(track: Track): Track {
  const change = track.history.at(-1)
  if (!change) return track
  const points = track.points.filter(p => p.frame !== change.frame).concat(change.previous).sort((a, b) => a.frame - b.frame)
  return { points, history: track.history.slice(0, -1), revision: track.revision + 1 }
}

type Tag = { session: string, revision: number, request: number, frame: number }
export type Job = Tag & Patch & { type: 'seed' | 'search', circular: boolean, origin: Point, center: Point, ratio: number, radius?: number }
export type Reply = Tag & Pick<Observation, 'pointPx' | 'reason' | 'ncc' | 'runnerUpNcc'> & { seedFrame: number, confidence: number }
export function current(job: Tag, result: Tag) {
  return job.session === result.session && job.revision === result.revision &&
    job.frame === result.frame && job.request === result.request
}
