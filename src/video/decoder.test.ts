import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeFrame, decodeRange, hevcProfile, packetRanges } from './decoder'
import { detectFps } from './fpsDetector'

function table(...values: number[]) {
  const view = new DataView(new ArrayBuffer(values.length * 4))
  values.forEach((v, i) => view.setUint32(i * 4, v))
  return view
}

async function fixture() {
  const bytes = readFileSync(new URL('../../public/samples/bounce.mp4', import.meta.url))
  const { packets } = await detectFps(new Blob([bytes]))
  return packets!
}

afterEach(() => vi.unstubAllGlobals())

describe('bounded WebCodecs demux', () => {
  it('reads HEVC tier, level, compatibility and constraints without assuming a profile', () => {
    expect(hevcProfile(table(0x01016000, 0x0000b000, 0, 0x5d000000))).toBe('1.6.L93.B0')
    expect(hevcProfile(table(0x01222000, 0x00009001, 0, 0x99000000))).toBe('2.4.H153.90.01')
  })

  it('expands variable chunk runs and co64 offsets within file bounds', () => {
    const chunks = table(0, 2, 1, 0, 1, 20)
    const runs = table(0, 2, 1, 2, 1, 2, 1, 1)
    const sizes = table(0, 0, 3, 5, 6, 8)
    const base = 2 ** 32
    const ranges = packetRanges(chunks, true, runs, sizes, 3, base + 28)
    expect(ranges?.offsets).toEqual(new Float64Array([base, base + 5, base + 20]))
    expect(ranges?.sizes).toEqual(new Uint32Array([5, 6, 8]))
    expect(packetRanges(chunks, true, runs, sizes, 3, base + 27)).toBeNull()
    expect(packetRanges(chunks, true, runs, sizes, 4, base + 28)).toBeNull()
  })

  it('maps reordered AVC pictures back to the preceding sync sample', async () => {
    const packets = await fixture()
    expect(packets.config.codec).toMatch(/^avc1\./)
    const index = packets.displayPts.findIndex((tick, i) => tick !== packets.decodePts[i])
    expect(index).toBeGreaterThan(0)
    const { first, last } = decodeRange(packets, index)!
    expect(packets.sync).toContain(first)
    expect(packets.decodePts[last]).toBe(packets.displayPts[index])
    expect(last).not.toBe(index)
    expect(decodeRange(packets, 180)).toBeNull()
  })

  it('primes a buffered keyframe without painting the lookahead frame', async () => {
    const packets = await fixture()
    const drawImage = vi.fn(), close = vi.fn()
    vi.stubGlobal('EncodedVideoChunk', class {
      timestamp: number
      constructor(chunk: EncodedVideoChunkInit) { this.timestamp = chunk.timestamp }
    })
    vi.stubGlobal('VideoDecoder', class {
      state = 'configured'
      queue: EncodedVideoChunk[] = []
      constructor(private callbacks: VideoDecoderInit) {}
      configure() {}
      decode(chunk: EncodedVideoChunk) { this.queue.push(chunk) }
      flush() {
        if (this.queue.length > 1) for (const { timestamp } of this.queue)
          this.callbacks.output({ timestamp, close } as unknown as VideoFrame)
      }
      close() { this.state = 'closed' }
    })
    const canvas = { getContext: () => ({ translate: vi.fn(), rotate: vi.fn(), drawImage }) }
    expect(await decodeFrame(packets, 0, canvas as unknown as HTMLCanvasElement,
      960, 540, new AbortController().signal)).toBe(true)
    expect(drawImage).toHaveBeenCalledOnce()
    expect(drawImage.mock.calls[0]![0].timestamp).toBe(Math.round(packets.displayPts[0]! / packets.scale * 1e6))
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('closes the decoder when canceled while a packet is being read', async () => {
    const packets = await fixture()
    const close = vi.fn(), decode = vi.fn()
    vi.stubGlobal('EncodedVideoChunk', class {})
    vi.stubGlobal('VideoDecoder', class {
      state = 'configured'
      configure() {}
      decode = decode
      close() { close(); this.state = 'closed' }
    })
    const controller = new AbortController()
    const work = decodeFrame(packets, 10, {} as HTMLCanvasElement, 960, 540, controller.signal)
    controller.abort()
    await expect(work).rejects.toMatchObject({ name: 'AbortError' })
    expect(close).toHaveBeenCalledOnce()
    expect(decode).not.toHaveBeenCalled()
  })
})
