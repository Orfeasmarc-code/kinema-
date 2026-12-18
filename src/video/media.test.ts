import { describe, expect, it } from 'vitest'
import { clock, fileProblem, readMetadata } from './media'

describe('local file selection', () => {
  it.each(['video/quicktime', 'video/mp4', '', 'application/octet-stream'])('accepts a MOV with type "%s"', type => {
    expect(fileProblem({ name: 'IMG_0001.MOV', type, size: 42 })).toBeNull()
  })
  it('rejects empty or non-video input', () => {
    expect(fileProblem({ name: 'x.mov', type: 'video/quicktime', size: 0 })).toMatch(/empty/)
    expect(fileProblem({ name: 'x.mov', type: 'image/png', size: 42 })).toBeTruthy()
    expect(fileProblem({ name: 'clip.mp4.txt', type: '', size: 42 })).toBeTruthy()
  })
})

describe('presentation metadata', () => {
  it.each([[0, '0:00'], [59.99, '0:59'], [60, '1:00'], [3723, '62:03'],
    [NaN, '—'], [Infinity, '—'], [-1, '—']] as const)('formats %s seconds as %s', (n, expected) => {
    expect(clock(n)).toBe(expected)
  })
  it('preserves portrait dimensions and never infers fps from duration', () => {
    expect(readMetadata({ videoWidth: 1080, videoHeight: 1920, duration: 4.5 }))
      .toEqual({ width: 1080, height: 1920, duration: '0:04' })
  })
  it('rejects audio without video', () => {
    expect(readMetadata({ videoWidth: 0, videoHeight: 0, duration: 4 })).toBeNull()
  })
})
