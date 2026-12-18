import { Tracker } from '../tracking/Tracker'
import { Trail } from '../tracking/Trail'
import { emptyTrack } from '../tracking/track'
import { AnalysisPanel } from '../analysis/AnalysisPanel'
import { defaults, type Session } from '../analysis/model'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AudioPanel } from '../audio/AudioPanel'
import { useAudio } from '../audio/useAudio'
import { Calibration } from '../calibration/Calibration'
import { Icon } from '../ui/Icon'
import { useDecodedFrame } from './useDecodedFrame'
import { FrameControls } from './FrameControls'
import { detectFps, type Inspection } from './fpsDetector'
import { readMetadata, type Clip } from './media'
import { attachPlayhead, initialCursor } from './playhead'
import { manualTimeline, matchesFrame, stepTarget, unknownRate } from './timeline'

const modes = ['Video', 'Calibrate', 'Audio', 'Track', 'Analysis'] as const
const icons = ['video', 'ruler', 'wave', 'track', 'chart'] as const
type Mode = typeof modes[number]

export default function Player({ clip, close }: { clip: Clip, close: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const controller = useRef<ReturnType<typeof attachPlayhead> | null>(null)
  const [meta, setMeta] = useState<ReturnType<typeof readMetadata>>(null)
  const [failed, setFailed] = useState(false)
  const [mode, setMode] = useState<Mode>('Video')
  const [inspection, setInspection] = useState<Inspection>()
  const [stepped, setStepped] = useState(false)
  const [fps, confirm] = useState<number | null>(null)
  const [cursor, setCursor] = useState(initialCursor)
  const [id] = useState(() => crypto.randomUUID?.() ?? String(Date.now()))
  const [scale, setScale] = useState<Session['scale']>(null)
  const [marks, setMarks] = useState<Session['audio']>()
  const [track, setTrack] = useState(emptyTrack)
  const [settings, change] = useState(defaults)
  const [anchor, setAnchor] = useState<number | null>(null)
  const title = clip.source === 'local' ? clip.file.name : clip.sample.title
  const duration = meta ? ref.current!.duration : 0
  const audioTiming = inspection?.audio ?? 'unknown'
  const audio = useAudio(clip, audioTiming, duration)
  const timeline = useMemo(() => inspection?.timeline ?? (fps ? manualTimeline(duration, fps) : null),
    [inspection, fps, duration])
  const frame = timeline?.at(cursor.seconds) ?? null
  const nativeMatch = !!timeline && frame !== null && !cursor.busy && cursor.presented !== null &&
    matchesFrame(timeline, frame, cursor.presented)
  const session = useMemo(() => meta && ({ id, title, image: meta, duration, inspection, fps, scale, anchor, track, audio: marks }),
    [id, title, meta, duration, inspection, fps, scale, anchor, track, marks])
  const measuring = mode === 'Track' || mode === 'Analysis'
  const exact = measuring || mode === 'Calibrate' || (mode === 'Video' && stepped)
  const decoded = useDecodedFrame(inspection?.packets, exact && !cursor.busy && !nativeMatch && !failed ? frame : null,
    meta?.width ?? 0, meta?.height ?? 0)
  const verified = nativeMatch || decoded.ready
  const busy = cursor.busy || decoded.busy

  useEffect(() => {
    const video = ref.current!
    const abort = new AbortController()
    const { signal } = abort
    let url: string | undefined
    controller.current = attachPlayhead(video, setCursor)
    async function index() {
      try {
        const blob = clip.source === 'local' ? clip.file :
          await (await fetch('./samples/' + clip.sample.id + '.mp4', { signal })).blob()
        if (signal.aborted) return
        url = URL.createObjectURL(blob)
        video.src = url
        if (clip.source === 'sample') void video.play().catch(() => { /* Keep native controls. */ })
        const result = await detectFps(blob, signal)
        if (!signal.aborted) setInspection(result)
      } catch {
        if (!signal.aborted && !url) setFailed(true)
        else if (!signal.aborted) setInspection({ rate: unknownRate('Couldn’t read timing data.'),
          timeline: null, audio: 'unknown', rotation: null })
      }
    }
    void index()
    return () => {
      abort.abort()
      controller.current?.dispose()
      controller.current = null
      video.pause()
      video.removeAttribute('src')
      video.load()
      if (url) URL.revokeObjectURL(url)
    }
  }, [clip])

  const step = useCallback((index: number) => {
    if (!timeline) return
    setStepped(true)
    const { start, seek } = stepTarget(timeline, index, duration)
    controller.current?.seek({ seconds: start, seek, timeline })
  }, [timeline, duration])

  function seek(time: number) {
    const seconds = Math.max(0, Math.min(time, duration))
    controller.current?.seek({ seconds, seek: seconds, timeline })
  }

  function revisit() {
    if (frame !== null) step(anchor ?? frame)
  }

  function switchMode(next: Mode) {
    const video = ref.current!
    if (next === 'Calibrate') {
      const playing = !video.paused
      video.pause()
      if (playing || !verified || (anchor !== null && anchor !== frame)) revisit()
    }
    if (next === 'Track' || next === 'Analysis') {
      const playing = !video.paused
      video.pause()
      if (frame !== null && (playing || !verified)) step(frame)
    }
    if (next === 'Audio') void audio.load()
    setMode(next)
  }

  return <section className="viewer" aria-label="Video workspace">
    <div className="viewer-heading">
      <h1 title={title}>{title}</h1>
      {meta && <span className="metadata">{meta.width} × {meta.height} · {meta.duration}</span>}
      <button className="round" autoFocus aria-label="Close video" onClick={close}><Icon name="close"/></button>
    </div>
    {!failed && <nav aria-label="Workspace">
      {modes.map((name, i) => <button key={name} aria-pressed={mode === name} disabled={!meta}
        title={name} onClick={() => switchMode(name)}>
        <Icon name={icons[i]!} size={17}/>{name}
      </button>)}
    </nav>}
    <div className="stage" hidden={failed}>
      <video ref={ref} controls={!measuring && mode !== 'Calibrate' && !decoded.ready}
        onPlay={() => setStepped(false)} playsInline preload="metadata" loop={clip.source === 'sample'}
        aria-label={title} onLoadedMetadata={event => {
          const video = event.currentTarget
          const data = readMetadata(video)
          if (!data) return setFailed(true)
          setMeta(data)
          // Force Safari to decode the first frame of local MOV/MP4 files.
          video.currentTime = 0.001
        }}
        onError={() => setFailed(true)}/>
      <canvas ref={decoded.ref} className="exact" hidden={!decoded.ready} aria-label="Verified decoded frame"/>
      {measuring && meta && <Trail points={track.points} image={meta} frame={frame}/>}
    </div>
    {failed ? <p className="error" role="alert">This video couldn’t be played. Try an H.264 MP4 or MOV file.</p>
      : !meta ? <div className="details" role="status">Loading video…</div> : <>
        <div hidden={mode !== 'Video'}>
          <FrameControls frame={frame} timeline={timeline} step={step} verified={verified} seconds={cursor.seconds}
            playing={!ref.current!.paused} preview={decoded.ready ? () => setStepped(false) : undefined}
            busy={busy} rate={inspection?.rate} fps={fps} confirm={value => {
              confirm(value)
              change(prev => ({ ...prev, realTime: false }))
            }}/>
        </div>
        {mode === 'Track' && <Tracker session={id} surface={decoded.ready ? decoded.ref.current! : ref.current!}
          image={meta} timeline={timeline} frame={frame} verified={verified} busy={busy} step={step}
          track={track} setTrack={setTrack}/>}
        {mode === 'Analysis' && session && <AnalysisPanel session={session} settings={settings} change={change}
          surface={decoded.ready ? decoded.ref.current! : ref.current!} frame={frame} verified={verified} step={step}/>}
        <Calibration onScale={setScale} active={mode === 'Calibrate'} image={meta} surface={decoded.ready ? decoded.ref.current! : ref.current!}
          anchor={anchor} setAnchor={setAnchor}
          verified={verified} frame={frame} busy={busy} revisit={revisit}/>
        {audio.state.status === 'ready'
          ? <AudioPanel onMarks={setMarks} active={mode === 'Audio'} timing={audioTiming} signal={audio.state.signal} seconds={cursor.seconds} seek={seek}/>
          : mode === 'Audio' && <section className="panel" role="status">
            <h2>Audio</h2>
            <p>{audio.state.status === 'loading' ? 'Decoding audio on this device…' :
              audio.state.status === 'error' ? audio.state.message : 'Audio decoding paused.'}</p>
            {audio.state.status !== 'loading' && audioTiming !== 'absent' && clip.source === 'local' &&
              <button className="action" onClick={audio.load}>Retry audio</button>}
          </section>}
      </>}
  </section>
}
