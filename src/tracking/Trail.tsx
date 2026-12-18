import { contain, type Point, type Size } from '../calibration/scale'
import { useCanvas } from '../ui/canvas'
import type { Observation } from './track'

export function drawTrail(ctx: CanvasRenderingContext2D, points: Observation[], frame: number | null,
  display: (p: Point) => Point) {
  ctx.strokeStyle = '#63f9d1c9'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  points.forEach(({ pointPx, frame, stride }, i) => {
    if (!pointPx) return
    const { x, y } = display(pointPx)
    const prev = points[i - 1]
    if (prev?.pointPx && frame - prev.frame <= stride) ctx.lineTo(x, y)
    else ctx.moveTo(x, y)
  })
  ctx.stroke()
  for (const p of points) {
    if (!p.pointPx) continue
    const { x, y } = display(p.pointPx)
    const manual = p.source === 'manual'
    ctx.fillStyle = manual ? '#fff' : '#62f0d1'
    if (manual) ctx.fillRect(x - 2, y - 2, 4, 4)
    else {
      ctx.beginPath()
      ctx.arc(x, y, 1.7, 0, 2 * Math.PI)
      ctx.fill()
    }
    if (p.frame === frame) {
      ctx.beginPath()
      ctx.arc(x, y, 7, 0, Math.PI * 2)
      ctx.strokeStyle = '#ffd083'
      ctx.lineWidth = 2
      ctx.stroke()
    }
  }
}

export function Trail({ points, image, frame }: { points: Observation[], image: Size, frame: number | null }) {
  const ref = useCanvas((ctx, width, height) => drawTrail(ctx, points, frame, contain(image, { width, height }).display))
  return <canvas className="overlay" style={{ pointerEvents: 'none' }} aria-hidden ref={ref}/>
}
