import { useLayoutEffect, useRef } from 'react'

export type Paint = (ctx: CanvasRenderingContext2D, width: number, height: number) => void

// Draw in CSS pixels. Limit each backing store to 8 MiB, independent of the source resolution.
export function useCanvas(paint: Paint) {
  const ref = useRef<HTMLCanvasElement>(null)
  const latest = useRef(paint)
  function draw() {
    const canvas = ref.current
    if (!canvas) return
    const { width, height } = canvas.getBoundingClientRect()
    if (!width || !height) return
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(2_000_000 / (width * height)), 4096 / Math.max(width, height))
    const w = Math.round(width * dpr), h = Math.round(height * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.save()
    latest.current(ctx, width, height)
    ctx.restore()
  }
  useLayoutEffect(() => {
    latest.current = paint
    draw()
  }, [paint])
  useLayoutEffect(() => {
    const canvas = ref.current!
    const observer = new ResizeObserver(draw)
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      canvas.width = canvas.height = 1
    }
  }, [])
  return ref
}
