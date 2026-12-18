import { matchesFrame, type Timeline } from './timeline'

export type Cursor = { seconds: number, presented: number | null, busy: boolean }
export type Target = { seek: number, seconds: number, timeline: Timeline | null }
export const initialCursor: Cursor = { seconds: 0, presented: null, busy: false }

// Keep only one native seek in flight. A newer scrub supersedes both its readout and its verification.
export function attachPlayhead(video: HTMLVideoElement, update: (cursor: Cursor) => void) {
  let active: Target | null = null
  let pending: Target | null = null
  let settled = false
  let callback: number | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  let revision = 0
  let presented: number | null = null
  const canObserve = typeof video.requestVideoFrameCallback === 'function' &&
    typeof video.cancelVideoFrameCallback === 'function'

  function observe() {
    if (!canObserve || document.hidden) return
    const id = revision
    callback = video.requestVideoFrameCallback((_, metadata) => {
      if (id !== revision) return
      presented = metadata.mediaTime
      if (active) {
        if (settled && !video.seeking && confirmed(active)) finish()
      } else if (!video.seeking) {
        // Some engines report unedited track PTS here. Keep the shared playback cursor
        // on the media clock and use the callback timestamp only as verification evidence.
        update({ seconds: video.currentTime, presented, busy: false })
      }
      if (id === revision) observe()
    })
  }

  function cancelObservation() {
    revision++
    if (callback !== undefined) video.cancelVideoFrameCallback(callback)
    callback = undefined
    presented = null
  }

  function confirmed(target: Target) {
    const t = target.timeline
    return t && presented !== null && matchesFrame(t, t.at(target.seconds), presented)
  }

  function finish() {
    if (!active) return
    if (!settled) presented = null
    clearTimeout(timeout)
    const target = active
    active = null
    if (pending) {
      const next = pending
      pending = null
      seek(next)
    } else {
      const arrived = Math.abs(video.currentTime - target.seek) <= 0.002
      update({ seconds: arrived ? target.seconds : video.currentTime, presented: arrived ? presented : null, busy: false })
    }
  }

  function seek(target: Target) {
    video.pause()
    update({ seconds: target.seconds, presented: null, busy: true })
    if (active) {
      pending = target
      return
    }
    settled = false
    active = target
    cancelObservation()
    observe()
    timeout = setTimeout(finish, 2000)
    try {
      video.currentTime = target.seek
    } catch {
      finish()
    }
  }

  function seeking() {
    if (active) return
    cancelObservation()
    observe()
    update({ seconds: video.currentTime, presented: null, busy: true })
  }

  function seeked() {
    if (video.seeking) return
    if (!active) return sync()
    settled = true
    if (!pending && canObserve && active.timeline?.indexed && !confirmed(active)) {
      // Safari can deliver the decoded frame after seeked. Never infer it from currentTime.
      clearTimeout(timeout)
      timeout = setTimeout(finish, 200)
    } else finish()
  }

  function sync() {
    if (!active && !video.seeking) update({ seconds: video.currentTime, presented, busy: false })
  }

  function cancel() {
    active = pending = null
    clearTimeout(timeout)
    cancelObservation()
  }

  function play() {
    cancel()
    observe()
    sync()
  }

  function visibility() {
    video.pause()
    cancel()
    if (!document.hidden) {
      observe()
      sync()
    }
  }

  const handlers = { seeking, seeked, play, timeupdate: sync, pause: sync, ended: sync }
  for (const [type, handler] of Object.entries(handlers)) video.addEventListener(type, handler)
  document.addEventListener('visibilitychange', visibility)
  observe()
  return {
    seek,
    dispose() {
      cancel()
      document.removeEventListener('visibilitychange', visibility)
      for (const [type, handler] of Object.entries(handlers)) video.removeEventListener(type, handler)
    },
  }
}
