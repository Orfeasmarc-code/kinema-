import { useEffect, useRef, useState } from 'react'
import type { Clip } from '../video/media'
import type { Inspection } from '../video/fpsDetector'
import { analyze, type Signal } from './analysis'

type State = { status: 'idle' | 'loading' } | { status: 'error', message: string } | { status: 'ready', signal: Signal }
const limit = 32 * 1024 * 1024
const shorter = 'Audio needs a shorter clip. Try up to 60 seconds and 64 MiB with stereo sound.'

export function useAudio(clip: Clip, timing: Inspection['audio'], duration: number) {
  const [state, setState] = useState<State>({ status: 'idle' })
  const current = useRef<AudioContext | null>(null)

  useEffect(() => {
    function stop() {
      const context = current.current
      current.current = null
      if (context) void context.close().catch(() => {})
    }
    function hide() {
      if (!document.hidden || !current.current) return
      stop()
      setState({ status: 'idle' })
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      stop()
    }
  }, [])

  // Called directly from the Audio tab gesture. No file read for known silent clips.
  async function load() {
    if (current.current || state.status === 'ready') return
    const error = (message: string) => setState({ status: 'error', message })
    if (clip.source === 'sample' || timing === 'absent') return error('No audio track in this clip. Video and calibration are still available.')
    if (typeof AudioContext === 'undefined') return error('Web Audio is unavailable in this browser.')
    if (!(duration > 0 && duration <= 60) || clip.file.size > 64 * 1024 * 1024 ||
        (typeof timing !== 'string' && timing.rawDuration > 61)) return error(shorter)
    let context: AudioContext
    try {
      context = new AudioContext()
    } catch {
      return error('Couldn’t open Web Audio. Close other media and try again.')
    }
    current.current = context
    setState({ status: 'loading' })
    try {
      await context.resume()
      if (current.current !== context) return
      if (4 * 2 * context.sampleRate * duration > limit) return error(shorter)
      const bytes = await clip.file.arrayBuffer()
      if (current.current !== context) return
      const buffer = await context.decodeAudioData(bytes)
      if (current.current !== context) return
      if (4 * buffer.length * buffer.numberOfChannels > limit || buffer.duration > 61) return error(shorter)
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
      setState({ status: 'ready', signal: analyze(channels, buffer.sampleRate) })
    } catch {
      if (current.current === context) error('No decodable audio track. Try a short MP4 or MOV with AAC audio.')
    } finally {
      if (current.current === context) {
        current.current = null
        void context.close().catch(() => {})
      }
    }
  }
  return { state, load }
}
