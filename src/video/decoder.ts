export type Packets = {
  file: Blob, config: VideoDecoderConfig, offsets: Float64Array, sizes: Uint32Array,
  sync: Uint32Array | null, decodePts: Float64Array, displayPts: Float64Array, scale: number, rotation: number
}

// ISO/IEC 14496-15 HEVC codec string. Compatibility flags use reverse bit order
// in the string, and trailing zero constraint bytes are omitted.
export function hevcProfile(box: DataView) {
  const byte = box.getUint8(1)
  const space = ['', 'A', 'B', 'C'][byte >>> 6]!
  const tier = (byte & 32) ? 'H' : 'L'
  const flags = box.getUint32(2)
  let compatibility = 0
  for (let i = 0; i < 32; i++) compatibility = compatibility * 2 + ((flags >>> i) & 1)
  const parts = [space + (byte & 31), compatibility.toString(16), tier + box.getUint8(12)]
  let last = 11
  while (last >= 6 && box.getUint8(last) === 0) last--
  for (let i = 6; i <= last; i++) parts.push(box.getUint8(i).toString(16).padStart(2, '0'))
  return parts.join('.').toUpperCase()
}

// Convert chunk runs into checked byte ranges without copying compressed media.
export function packetRanges(chunks: DataView, wide: boolean, stsc: DataView, stsz: DataView, count: number, fileSize: number) {
  const offsetSize = wide ? 8 : 4
  const total = chunks.getUint32(4), entries = stsc.getUint32(4)
  const fixed = stsz.getUint32(4)
  if (!total || total > count || !entries || entries > total || chunks.byteLength !== 8 + total * offsetSize ||
      stsc.byteLength !== 8 + 12 * entries || stsc.getUint32(8) !== 1 || stsz.getUint32(8) !== count ||
      stsz.byteLength !== 12 + (fixed ? 0 : count * 4)) return null

  const offsets = new Float64Array(count), sizes = new Uint32Array(count)
  let sample = 0, entry = 0, perChunk = 0
  for (let i = 0; i < total; i++) {
    if (entry < entries && stsc.getUint32(8 + entry * 12) === i + 1) {
      perChunk = stsc.getUint32(12 + entry * 12)
      if (!perChunk || sample + perChunk > count || stsc.getUint32(16 + entry * 12) !== 1) return null
      entry++
    }
    let byte = wide ? Number(chunks.getBigUint64(8 + 8 * i)) : chunks.getUint32(8 + 4 * i)
    for (let j = 0; j < perChunk; j++) {
      if (sample >= count) return null
      const size = fixed || stsz.getUint32(12 + 4 * sample)
      if (!size || !Number.isSafeInteger(byte) || byte + size > fileSize) return null
      offsets[sample] = byte
      sizes[sample++] = size
      byte += size
    }
  }
  return sample === count && entry === entries ? { offsets, sizes } : null
}

export function decodeRange(packets: Packets, frame: number) {
  const target = packets.displayPts[frame]
  if (target === undefined) return null
  const last = packets.decodePts.indexOf(target)
  let first = last
  if (packets.sync) {
    first = -1
    for (const key of packets.sync) {
      if (key > last) break
      first = key
    }
  }
  if (first < 0 || last - first > 600) return null
  return { first, last }
}

function paint(frame: VideoFrame, canvas: HTMLCanvasElement, rotation: number, width: number, height: number) {
  // Leave room under 32 MiB for the overlay and loupe. Coordinates stay in the native display space.
  const ratio = Math.min(1, Math.sqrt(5_000_000 / (width * height)), 4096 / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * ratio))
  canvas.height = Math.max(1, Math.round(height * ratio))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable.')
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(rotation * Math.PI / 180)
  const w = rotation % 180 ? canvas.height : canvas.width
  const h = rotation % 180 ? canvas.width : canvas.height
  ctx.drawImage(frame, -w / 2, -h / 2, w, h)
}

// Fallback for missing or inconsistent native presentation callbacks. Feed packets in decode
// order from the last sync sample and only paint the output matching the requested PTS.
export async function decodeFrame(packets: Packets, frame: number, canvas: HTMLCanvasElement,
  width: number, height: number, signal: AbortSignal) {
  const range = decodeRange(packets, frame)
  if (!range || typeof VideoDecoder !== 'function' || typeof EncodedVideoChunk !== 'function') return false
  const { config, file, offsets, sizes, scale, decodePts } = packets
  const timestamp = (i: number) => Math.round(decodePts[i]! / scale * 1e6)
  const wanted = timestamp(range.last)
  if (!Number.isSafeInteger(wanted)) return false
  let painted = false, failed = false
  const decoder = new VideoDecoder({
    output(output) {
      try {
        if (!signal.aborted && output.timestamp === wanted) {
          paint(output, canvas, packets.rotation, width, height)
          painted = true
        }
      } catch {
        failed = true
      } finally {
        output.close()
      }
    },
    error() { failed = true },
  })
  function close() {
    if (decoder.state !== 'closed') decoder.close()
  }
  signal.addEventListener('abort', close)
  const timeout = setTimeout(close, 4000)
  try {
    signal.throwIfAborted()
    decoder.configure(config)
    // Some WebKit pipelines buffer a lone keyframe even across flush().
    // Feed one lookahead packet, but still accept only the requested PTS.
    const end = range.first === range.last ? Math.min(range.last + 1, sizes.length - 1) : range.last
    for (let i = range.first; i <= end; i++) {
      if (failed || decoder.state === 'closed' || sizes[i]! > 8 * 1024 * 1024) return false
      // Cooperatively apply backpressure even if a decoder produces no output before flush.
      while (decoder.decodeQueueSize >= 4 && decoder.state === 'configured')
        await new Promise(resolve => setTimeout(resolve, 4))
      signal.throwIfAborted()
      const data = await file.slice(offsets[i]!, offsets[i]! + sizes[i]!).arrayBuffer()
      signal.throwIfAborted()
      decoder.decode(new EncodedVideoChunk({ type: i === range.first ? 'key' : 'delta', timestamp: timestamp(i), data }))
    }
    await decoder.flush()
    return painted && !failed && !signal.aborted
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', close)
    close()
  }
}
