import { useCallback, useRef, useState, type PointerEvent, type TouchEvent } from 'react'
import { useCanvas } from '../ui/canvas'
import { atMs, sampleBounds, sampleMs, type Peak, type Signal } from './analysis'

type Props = {
  signal: Signal, offset: number, marks: Peak[], seconds: number,
  select: (sample: number) => void
}

export function Waveform({ signal, offset, marks, seconds, select }: Props) {
  const { length, rate, levels } = signal
  const [zoom, setZoom] = useState(1)
  const [drag, setDrag] = useState<{ id: number, start: number } | null>(null)
  const pinch = useRef<{ distance: number, zoom: number } | null>(null)
  const maxZoom = 2 ** Math.max(0, Math.floor(Math.log2(length / 512)))
  const cursor = atMs(seconds * 1000, signal, offset)
  const span = Math.ceil(length / zoom)
  const start = drag?.start ?? Math.max(0, Math.min(length - span, Math.round(cursor - span / 2)))
  const end = start + span
  const canvas = useCanvas(useCallback((ctx, width, height) => {
    const mid = height / 2
    const resolution = span / ctx.canvas.width
    let bins = levels[0]!
    for (const level of levels) {
      if (level.stride > resolution) break
      bins = level
    }
    const gain = (mid - 10) / Math.max(0.01, levels.at(-1)!.max[0]!, -levels.at(-1)!.min[0]!)
    ctx.fillStyle = '#243752'
    for (let i = 1; i < 10; i++) ctx.fillRect(i * width / 10, 0, 1, height)
    ctx.fillRect(0, mid, width, 1)
    ctx.fillStyle = '#79baff'
    if (span / width < bins.stride) {
      // Draw at sample resolution, retaining extrema on both sides of zero.
      for (let i = start; i < end; i++) {
        const { min, max } = sampleBounds(signal, i)
        const top = Math.max(0, max), bottom = Math.min(0, min)
        ctx.fillRect((i - start) * width / span, mid - top * gain, Math.max(1, width / span), Math.max(1, (top - bottom) * gain))
      }
    } else {
      const binWidth = width * bins.stride / span
      for (let i = Math.floor(start / bins.stride); i < Math.ceil(end / bins.stride); i++) {
        const hi = bins.max[i]!, lo = bins.min[i]!
        ctx.fillRect((i * bins.stride - start) * width / span, mid - hi * gain,
          Math.max(1, binWidth), Math.max(1, (hi - lo) * gain))
      }
    }
    for (const mark of marks) {
      if (mark.sample < start || mark.sample >= end) continue
      const x = (mark.sample - start) * width / span
      ctx.fillStyle = mark.source === 'manual' ? '#ffd483' : '#64f6cd'
      ctx.fillRect(x, 0, 1.5, height)
      ctx.fillRect(x - 3, 0, 7, mark.source === 'manual' ? 12 : 6)
    }
  }, [levels, signal, start, end, span, marks]))

  function pinchZoom(e: TouchEvent) {
    if (e.touches.length !== 2) {
      pinch.current = null
      return
    }
    const a = e.touches[0]!, b = e.touches[1]!
    const distance = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
    if (!pinch.current) {
      pinch.current = { distance, zoom }
      setDrag(null)
    } else {
      const factor = pinch.current.zoom * distance / pinch.current.distance
      setZoom(Math.max(1, Math.min(maxZoom, 2 ** Math.round(Math.log2(factor)))))
    }
  }

  function point(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width))
    select(start + Math.round((span - 1) * ratio))
  }

  return <>
    <div className="row">
      <h2>Waveform</h2>
      <span className="mono">{sampleMs(cursor, rate, offset).toFixed(2)} ms</span>
      <div className="switch">
        <button disabled={zoom === 1} aria-label="Zoom out" onClick={() => setZoom(zoom / 2)}>−</button>
        <button disabled={zoom >= maxZoom} aria-label="Zoom in" onClick={() => setZoom(zoom * 2)}>+</button>
      </div>
    </div>
    <div className="waveform">
      <canvas ref={canvas} aria-label="Audio waveform in milliseconds" role="slider" tabIndex={0}
        aria-valuenow={cursor} aria-valuemin={0} aria-valuemax={length - 1}
        aria-valuetext={sampleMs(cursor, rate, offset).toFixed(3) + ' ms'}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            select(Math.max(0, Math.min(length - 1, cursor + (e.key === 'ArrowLeft' ? -1 : 1))))
          }
        }}
        onTouchStart={pinchZoom} onTouchMove={pinchZoom} onTouchEnd={pinchZoom} onTouchCancel={pinchZoom}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag({ id: e.pointerId, start })
          point(e)
        }}
        onPointerMove={e => { if (drag?.id === e.pointerId) point(e) }}
        onLostPointerCapture={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
        onPointerUp={() => setDrag(null)} />
      <span className="playhead" style={{ left: (cursor - start) * 100 / span + '%' }}/>
    </div>
    <div className="axis mono"><span>{sampleMs(start, rate, offset).toFixed(1)} ms</span>
      <span>{zoom}×</span><span>{sampleMs(end, rate, offset).toFixed(1)} ms</span></div>
  </>
}
