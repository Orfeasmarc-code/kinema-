export type Point = { x: number, y: number }
export type Size = { width: number, height: number }
export type Covariance = { xx: number, xy: number, yy: number }
export const endpointCovariance: Covariance = { xx: 1.5 ** 2, xy: 0, yy: 1.5 ** 2 }

function valid(c: Covariance) {
  return [c.xx, c.xy, c.yy].every(Number.isFinite) && c.xx >= 0 && c.yy >= 0 && c.xx * c.yy >= c.xy ** 2
}

// Independent endpoints. With unknown ruler tolerance, report placement uncertainty alone.
export function calibrate(a: Point, b: Point, metres: number, covA = endpointCovariance,
  covB = endpointCovariance, lengthSigma: number | null = null) {
  const dx = b.x - a.x, dy = b.y - a.y
  const pixels = Math.hypot(dx, dy)
  if (!(pixels >= 1 && metres > 0) || !valid(covA) || !valid(covB) ||
    (lengthSigma !== null && !(lengthSigma >= 0))) return null
  const x = dx / pixels, y = dy / pixels
  const variance = x * x * (covA.xx + covB.xx) + 2 * x * y * (covA.xy + covB.xy) + y * y * (covA.yy + covB.yy)
  const sigmaD = Math.sqrt(Math.max(0, variance))
  if (pixels <= sigmaD) return null
  const relative = Math.hypot(sigmaD / pixels, lengthSigma === null ? 0 : lengthSigma / metres)
  const s = metres / pixels, inverse = pixels / metres
  if (![pixels, metres, s, inverse, sigmaD, relative * s, relative * inverse].every(Number.isFinite)) return null
  return {
    aPx: a, bPx: b, originPx: a, covA, covB, lengthM: { value: metres, sigma: lengthSigma },
    pixels, sigmaD, short: pixels < 20 * sigmaD,
    scaleMPerPx: { value: s, sigma: s * relative },
    scalePxPerM: { value: inverse, sigma: inverse * relative },
  }
}

export function formatEstimate({ value, sigma }: { value: number, sigma: number }) {
  if (sigma === 0) return String(value) + ' ± 0'
  const digits = 1 - Math.floor(Math.log10(Number(sigma.toPrecision(2))))
  const round = (n: number) => digits < 0 ? String(Math.round(n / 10 ** -digits) * 10 ** -digits)
    : digits > 12 ? n.toExponential(3) : n.toFixed(digits)
  return round(value) + ' ± ' + round(sigma)
}

export function clampPoint(p: Point, size: Size) {
  return { x: Math.max(0.5, Math.min(size.width - 0.5, p.x)), y: Math.max(0.5, Math.min(size.height - 0.5, p.y)) }
}

// The browser has already applied the track matrix, pixel aspect and aperture to videoWidth/Height
// and to drawImage(video). The same upright display raster feeds both overlay and magnifier.
export function contain(image: Size, box: Size) {
  const scale = Math.min(box.width / image.width, box.height / image.height)
  const left = (box.width - image.width * scale) / 2
  const top = (box.height - image.height * scale) / 2
  function display(p: Point) {
    return { x: left + p.x * scale, y: top + p.y * scale }
  }
  function raster(p: Point, drag = false) {
    const x = (p.x - left) / scale, y = (p.y - top) / scale
    if (!drag && (x < 0 || y < 0 || x > image.width || y > image.height)) return null
    return clampPoint({ x, y }, image)
  }
  return { display, raster, scale }
}

export function loupePosition(p: Point, viewport: Size, diameter: number) {
  const offset = diameter / 2 + 38
  const bound = (v: number, extent: number) => Math.max(4, Math.min(extent - diameter - 4, v - diameter / 2))
  const x = bound(p.x, viewport.width)
  if (p.y >= diameter + 42) return { x, y: bound(p.y - offset, viewport.height) }
  if (viewport.height - p.y >= diameter + 42) return { x, y: bound(p.y + offset, viewport.height) }
  return { x: bound(p.x + (p.x > viewport.width / 2 ? -offset : offset), viewport.width), y: bound(p.y, viewport.height) }
}

// Clip source and destination together so the target stays at the centre, even on an edge.
export function crop(target: Point, image: Size, diameter: number, zoom: number) {
  const r = diameter / (2 * zoom)
  const x = Math.max(0, target.x - r), y = Math.max(0, target.y - r)
  const w = Math.min(image.width, target.x + r) - x, h = Math.min(image.height, target.y + r) - y
  return { x, y, w, h, dx: (r + x - target.x) * zoom, dy: (r + y - target.y) * zoom }
}
