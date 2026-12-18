import { describe, expect, it } from 'vitest'
import { calibrate, contain, crop, formatEstimate, loupePosition } from './scale'

const a = { x: 0, y: 0 }, b = { x: 300, y: 400 }
const unit = { xx: 1, xy: 0, yy: 1 }

describe('two independent endpoints', () => {
  it('propagates the 3-4-5 reference and preserves the origin under rotation', () => {
    for (const p of [b, { x: -400, y: 300 }, { x: 500, y: 0 }]) {
      const result = calibrate(a, p, 2, unit, unit, 0)!
      expect(result.pixels).toBe(500)
      expect(result.originPx).toEqual(a)
      expect(result.scaleMPerPx.value).toBe(0.004)
      expect(result.scaleMPerPx.sigma).toBeCloseTo(0.000011313708499, 14)
      expect(result.scalePxPerM.sigma).toBeCloseTo(Math.SQRT1_2, 12)
    }
  })
  it('uses 1.5 px per endpoint by default, with no invented reference tolerance', () => {
    const result = calibrate(a, b, 1)!
    expect(result.lengthM.sigma).toBeNull()
    expect(result.sigmaD).toBeCloseTo(Math.SQRT2 * 1.5, 12)
    expect(formatEstimate(result.scalePxPerM)).toBe('500.0 ± 2.1')
    expect(formatEstimate(result.scaleMPerPx)).toBe('0.0020000 ± 0.0000085')
    expect(calibrate(a, { x: 4, y: 0 }, 1)?.short).toBe(true)
  })
  it('agrees with a finite-difference Jacobian for anisotropic endpoints and uncertain length', () => {
    const cov = { xx: 4, xy: 1, yy: 9 }
    const result = calibrate(a, b, 2, cov, unit, 0.01)!
    const s = (x: number, y: number, l: number) => l / Math.hypot(x, y)
    const h = 0.001
    const u = (s(300 + h, 400, 2) - s(300 - h, 400, 2)) / (2 * h)
    const v = (s(300, 400 + h, 2) - s(300, 400 - h, 2)) / (2 * h)
    const w = (s(300, 400, 2 + h) - s(300, 400, 2 - h)) / (2 * h)
    expect(result.scaleMPerPx.sigma).toBeCloseTo(Math.sqrt(5*u*u + 2*u*v + 10*v*v + 0.0001*w*w), 12)
  })
  it('rejects degenerate scales and non-PSD covariance', () => {
    for (const length of [0, -2, Infinity, NaN]) expect(calibrate(a, b, length)).toBeNull()
    expect(calibrate(a, a, 1)).toBeNull()
    expect(calibrate(a, { x: 2, y: 0 }, 1)).toBeNull()
    expect(calibrate(a, b, 1, { ...unit, xy: 2 })).toBeNull()
    expect(calibrate(a, b, 1, unit, unit, -1)).toBeNull()
  })
})

describe('display pixel mapping', () => {
  it.each([[1080, 1920], [1920, 1080]])('round trips %s × %s corners and preserves the loupe target', (width, height) => {
    const size = { width, height }
    const map = contain(size, { width: 375, height: 320 })
    expect(map.raster(a)).toBeNull()
    for (const x of [0.5, width / 2, width - 0.5]) for (const y of [0.5, height / 2, height - 0.5]) {
      const point = map.raster(map.display({ x, y }))!
      expect(point.x).toBeCloseTo(x, 9)
      expect(point.y).toBeCloseTo(y, 9)
      const c = crop(point, size, 120, 4)
      expect(c.dx + (x - c.x) * 4).toBeCloseTo(60, 9)
      expect(c.dy + (y - c.y) * 4).toBeCloseTo(60, 9)
      expect(c.x + c.w).toBeLessThanOrEqual(width)
      expect(c.y + c.h).toBeLessThanOrEqual(height)
    }
  })
  it('flips the loupe and keeps it in the viewport away from the contact', () => {
    const size = { width: 360, height: 640 }
    for (const p of [a, b, { x: 359, y: 639 }]) {
      const l = loupePosition(p, size, 120)
      expect(l.x).toBeGreaterThanOrEqual(0)
      expect(l.x + 120).toBeLessThanOrEqual(360)
      expect(Math.abs(l.y + 60 - p.y)).toBeGreaterThan(90)
    }
  })
})
