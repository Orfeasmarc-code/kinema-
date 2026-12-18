import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachPlayhead, type Cursor } from './playhead'
import { indexedTimeline, stepTarget } from './timeline'

const timeline = indexedTimeline(Float64Array.from({ length: 60 }, (_, i) => i * 10), 600, 0, 0, 1)
function target(index: number) {
  const { start, seek } = stepTarget(timeline, index, 1)
  return { seconds: start, seek, timeline }
}

function player() {
  vi.useFakeTimers()
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }))
  const callbacks: VideoFrameRequestCallback[] = []
  const updates: Cursor[] = []
  const video = Object.assign(new EventTarget(), {
    pause: vi.fn(), currentTime: 0, paused: true, seeking: false,
    requestVideoFrameCallback: (callback: VideoFrameRequestCallback) => callbacks.push(callback),
    cancelVideoFrameCallback: vi.fn(),
  })
  const head = attachPlayhead(video as unknown as HTMLVideoElement, cursor => updates.push(cursor))
  const present = (index: number, callback = callbacks.at(-1)!) =>
    callback(0, { mediaTime: index / 60 } as VideoFrameCallbackMetadata)
  return { head, video, callbacks, updates, present, seeked: () => video.dispatchEvent(new Event('seeked')) }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('seek verification', () => {
  it('coalesces scrubs and ignores stale callbacks from previous targets', () => {
    const { head, video, callbacks, present, updates, seeked } = player()
    head.seek(target(1))
    const old = callbacks.at(-1)!
    head.seek(target(5))
    head.seek(target(20))
    expect(video.currentTime).toBe(target(1).seek)
    seeked()
    expect(video.currentTime).toBe(target(20).seek)
    present(1, old)
    expect(updates.at(-1)).toMatchObject({ seconds: 20 / 60, busy: true, presented: null })
    present(20)
    expect(updates.at(-1)?.busy).toBe(true)
    seeked()
    expect(updates.at(-1)).toEqual({ seconds: 20 / 60, presented: 20 / 60, busy: false })
    head.dispose()
  })

  it('waits for a late frame after seeked and times out without inventing evidence', () => {
    const { head, present, updates, seeked } = player()
    head.seek(target(5))
    seeked()
    expect(updates.at(-1)?.busy).toBe(true)
    present(5)
    expect(updates.at(-1)?.presented).toBe(5 / 60)
    head.seek(target(7))
    seeked()
    vi.advanceTimersByTime(250)
    expect(updates.at(-1)).toEqual({ busy: false, seconds: 7 / 60, presented: null })
    head.dispose()
  })

  it('keeps the waveform on the media clock when callback timestamps include a track offset', () => {
    const { head, video, present, updates } = player()
    video.paused = false
    video.currentTime = 0.1
    video.dispatchEvent(new Event('play'))
    present(8)
    expect(updates.at(-1)).toMatchObject({ seconds: 0.1, presented: 8 / 60 })
    head.dispose()
  })

  it('cancels pending work on backgrounding and teardown', () => {
    const { head, updates, present, seeked, video } = player()
    head.seek(target(5))
    head.seek(target(25))
    Object.assign(document, { hidden: true })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(video.cancelVideoFrameCallback).toHaveBeenCalled()
    const n = updates.length
    head.dispose()
    present(5)
    seeked()
    vi.runAllTimers()
    expect(updates).toHaveLength(n)
    expect(video.currentTime).toBe(target(5).seek)
  })
})
