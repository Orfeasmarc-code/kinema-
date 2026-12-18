import { useEffect, useRef, useState } from 'react'
import { Icon } from '../ui/Icon'
import { readMetadata, type Clip } from './media'

export default function Player({ clip, close }: { clip: Clip, close: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [meta, setMeta] = useState<ReturnType<typeof readMetadata>>(null)
  const [failed, setFailed] = useState(false)
  const title = clip.source === 'local' ? clip.file.name : clip.sample.title

  useEffect(() => {
    const video = ref.current!
    const url = clip.source === 'local' ? URL.createObjectURL(clip.file) : './samples/' + clip.sample.id + '.mp4'
    video.src = url
    if (clip.source === 'sample') void video.play().catch(() => { /* Native controls remain available. */ })
    return () => {
      video.pause()
      video.removeAttribute('src')
      video.load()
      if (clip.source === 'local') URL.revokeObjectURL(url)
    }
  }, [clip])

  return <section className="viewer" aria-label="Video preview">
    <div className="viewer-heading">
      <h1 title={title}>{title}</h1>
      <button className="round" autoFocus aria-label="Close video" onClick={close}><Icon name="close"/></button>
    </div>
    <video ref={ref} controls playsInline preload="metadata" loop={clip.source === 'sample'}
      aria-label={title} hidden={failed}
      onLoadedMetadata={event => {
        const data = readMetadata(event.currentTarget)
        if (!data) setFailed(true)
        setMeta(data)
      }}
      onError={() => setFailed(true)} />
    {failed ? <p className="error" role="alert">This video couldn’t be played. Try an H.264 MP4 or MOV file.</p>
      : <div className="details" role="status">{meta ? <>
        <span>{meta.width} × {meta.height}</span><span>{meta.duration}</span>
        <span>{clip.source === 'sample' ? '60 fps playback' : 'FPS unknown'}</span>
      </> : 'Loading video…'}</div>}
  </section>
}
