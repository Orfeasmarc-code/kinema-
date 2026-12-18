import { useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useCanvas } from '../ui/canvas'
import { contain, crop, loupePosition, type Point, type Size } from './scale'

export type Pair = [Point | null, Point | null]
export type Endpoint = 0 | 1
type Drag = { id: number, endpoint: Endpoint, target: Point, finger: Point }

function Loupe({ surface, drag, image }: { surface: HTMLVideoElement | HTMLCanvasElement, drag: Drag, image: Size }) {
  const diameter = 124
  const viewport = window.visualViewport
  const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0
  const pos = loupePosition({ x: drag.finger.x - left, y: drag.finger.y - top },
    viewport ?? { width: innerWidth, height: innerHeight }, diameter)
  const canvas = useCanvas((ctx, width, height) => {
    const zoom = Math.max(4, 5 * contain(image, surface.getBoundingClientRect()).scale)
    const c = crop(drag.target, image, width, zoom)
    ctx.imageSmoothingEnabled = false
    if (surface instanceof HTMLVideoElement) {
      if (surface.readyState >= 2) ctx.drawImage(surface, c.x, c.y, c.w, c.h, c.dx, c.dy, c.w * zoom, c.h * zoom)
    } else {
      const sx = surface.width / image.width, sy = surface.height / image.height
      ctx.drawImage(surface, c.x * sx, c.y * sy, c.w * sx, c.h * sy, c.dx, c.dy, c.w * zoom, c.h * zoom)
    }
    // Align a one-CSS-pixel stroke with the backing pixel grid and give it a dark halo.
    const dpr = ctx.canvas.width / width
    const offset = (Math.round(dpr) % 2) / (2 * dpr)
    const x = width / 2 + offset, y = height / 2 + offset
    ctx.beginPath()
    ctx.moveTo(x, 6)
    ctx.lineTo(x, height - 6)
    ctx.moveTo(6, y)
    ctx.lineTo(width - 6, y)
    ctx.lineWidth = 3
    ctx.strokeStyle = '#000a'
    ctx.stroke()
    ctx.lineWidth = 1
    ctx.strokeStyle = '#fff'
    ctx.stroke()
  })
  return createPortal(<canvas className="loupe" aria-hidden ref={canvas}
    style={{ left: pos.x + left, top: pos.y + top, width: diameter, height: diameter }}/>, document.body)
}

export function Overlay({ surface, image, points, selected, commit, patch, circular }: {
  surface: HTMLVideoElement | HTMLCanvasElement, image: Size, points: Pair, selected: Endpoint,
  patch?: number, circular?: boolean, commit: (pair: Pair, endpoint: Endpoint) => void
}) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const canvas = useCanvas((ctx, width, height) => {
    const preview: Pair = [...points]
    if (drag) preview[drag.endpoint] = drag.target
    const { display, scale } = contain(image, { width, height })
    const [a, b] = preview.map(p => p && display(p))
    ctx.shadowColor = '#000'
    ctx.shadowBlur = 4
    if (a && b) {
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.lineWidth = 2
      ctx.strokeStyle = '#71f4d0'
      ctx.stroke()
    }
    preview.forEach((point, i) => {
      if (!point) return
      const { x, y } = display(point)
      const active = i === (drag?.endpoint ?? selected)
      ctx.beginPath()
      ctx.arc(x, y, active ? 12 : 9, 0, Math.PI * 2)
      ctx.strokeStyle = active ? '#71f4d0' : '#fff'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = '#fff'
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3)
      if (patch) {
        const side = patch * scale
        ctx.setLineDash([4, 3])
        if (circular) {
          ctx.beginPath()
          ctx.arc(x, y, side / 2, 0, Math.PI * 2)
          ctx.stroke()
        } else ctx.strokeRect(x - side / 2, y - side / 2, side, side)
        return
      }
      ctx.font = 'bold 13px Inter, sans-serif'
      const lx = x + (x > width - 46 ? -30 : 14), ly = y + (y < 30 ? 25 : -13)
      ctx.fillStyle = '#061329'
      ctx.fillRect(lx - 4, ly - 14, 24, 19)
      ctx.fillStyle = '#fff'
      ctx.fillText(i ? 'P₂' : 'P₁', lx, ly)
    })
  })

  function move(e: PointerEvent<HTMLCanvasElement>, starting: boolean) {
    const box = e.currentTarget.getBoundingClientRect()
    const finger = { x: e.clientX, y: e.clientY }
    const map = contain(image, box)
    const target = map.raster({ x: finger.x - box.left, y: finger.y - box.top }, !starting)
    if (!target) return null
    if (starting) {
      const distances = points.map(p => p ? Math.hypot(p.x - target.x, p.y - target.y) * map.scale : Infinity)
      const nearest = distances[0]! <= distances[1]! ? 0 : 1
      const endpoint = patch ? 0 : distances[nearest]! <= 22 ? nearest : !points[0] ? 0 : !points[1] ? 1 : selected
      e.currentTarget.setPointerCapture(e.pointerId)
      return { id: e.pointerId, endpoint, target, finger } satisfies Drag
    }
    return drag && { ...drag, target, finger }
  }

  return <>
    <canvas className="overlay" ref={canvas} aria-label={patch ? 'Place or drag tracked point' : 'Place or drag reference endpoints'}
      onPointerDown={e => { if (!drag && e.isPrimary && e.button === 0) setDrag(move(e, true)) }}
      onPointerMove={e => { if (drag?.id === e.pointerId) setDrag(move(e, false)) }}
      onPointerUp={e => {
        if (drag?.id !== e.pointerId) return
        const pair: Pair = [...points]
        pair[drag.endpoint] = move(e, false)?.target ?? drag.target
        commit(pair, drag.endpoint)
        setDrag(null)
      }}
      onPointerCancel={() => setDrag(null)}
      onLostPointerCapture={() => setDrag(null)}/>
    {drag && <Loupe surface={surface} image={image} drag={drag}/>}
  </>
}
