import type { Point, Size } from '../calibration/scale'

export type Surface = HTMLVideoElement | HTMLCanvasElement

// Read only the bounded upright crop. Retain the seed's fractional pixel centre.
export function capture(surface: Surface, image: Size, center: Point, size: number, radius: number) {
  const x = Math.round(center.x - size / 2), y = Math.round(center.y - size / 2)
  const ratio = Math.ceil(size / 63)
  const left = Math.max(0, x - radius * ratio), top = Math.max(0, y - radius * ratio)
  const width = Math.floor((Math.min(image.width, x + size + radius * ratio) - left) / ratio)
  const height = Math.floor((Math.min(image.height, y + size + radius * ratio) - top) / ratio)
  if (width * ratio < size || height * ratio < size || width > 180 || height > 180) throw new Error('Incomplete crop')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const sx = surface instanceof HTMLCanvasElement ? surface.width / image.width : 1
  const sy = surface instanceof HTMLCanvasElement ? surface.height / image.height : 1
  ctx.drawImage(surface, left * sx, top * sy, width * ratio * sx, height * ratio * sy, 0, 0, width, height)
  const rgba = ctx.getImageData(0, 0, width, height).data
  canvas.width = canvas.height = 1
  const luma = new Uint8Array(width * height)
  for (let i = 0; i < luma.length; i++) {
    const k = 4 * i
    luma[i] = (77 * rgba[k]! + 150 * rgba[k + 1]! + 29 * rgba[k + 2]!) >> 8
  }
  return { origin: { x: left, y: top }, center, width, height, luma, ratio }
}
