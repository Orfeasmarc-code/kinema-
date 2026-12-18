import { hevcProfile, packetRanges, type Packets } from './decoder'
import { classifyRate, indexedTimeline, unknownRate, type Rate, type Timeline } from './timeline'

export type AudioTiming = { start: number, trim: number, rawDuration: number, duration: number }
export type Inspection = {
  rate: Rate
  timeline: Timeline | null
  audio: AudioTiming | 'absent' | 'unknown'
  rotation: number | null
  packets?: Packets
}

const MAX_MOOV = 8 * 1024 * 1024
const MAX_SAMPLES = 500_000
const invalid = 'Unsupported or incomplete sample table.'
const unsupportedEdit = 'Unsupported movie edit list.'

function check(valid: unknown, message = invalid): asserts valid {
  if (!valid) throw new Error(message)
}

function fourCC(view: DataView, pos: number) {
  return String.fromCharCode(view.getUint8(pos), view.getUint8(pos + 1), view.getUint8(pos + 2), view.getUint8(pos + 3))
}

function header(view: DataView, pos: number, remaining: number) {
  const size = view.getUint32(pos)
  const length = size === 1 ? Number(view.getBigUint64(pos + 8)) : size || remaining
  const prefix = size === 1 ? 16 : 8
  check(Number.isSafeInteger(length) && length >= prefix && length <= remaining)
  return { type: fourCC(view, pos + 4), length, prefix }
}

// Skip mdat even if moov follows gigabytes of video. Only the bounded metadata box is materialized.
async function movie(file: Blob, signal?: AbortSignal) {
  let pos = 0
  for (let i = 0; i < 512 && pos + 8 <= file.size; i++) {
    signal?.throwIfAborted()
    const bytes = await file.slice(pos, pos + 16).arrayBuffer()
    const { type, length, prefix } = header(new DataView(bytes), 0, file.size - pos)
    if (type === 'moov') {
      check(length <= MAX_MOOV, 'Movie metadata is too large to index.')
      signal?.throwIfAborted()
      return new DataView(await file.slice(pos + prefix, pos + length).arrayBuffer())
    }
    pos += length
  }
  throw new Error(invalid)
}

function children(parent: DataView, name: string) {
  const matches: DataView[] = []
  let pos = 0
  for (let i = 0; pos < parent.byteLength; i++) {
    check(i < 4096)
    const { type, length, prefix } = header(parent, pos, parent.byteLength - pos)
    if (type === name) matches.push(new DataView(parent.buffer, parent.byteOffset + pos + prefix, length - prefix))
    pos += length
  }
  return matches
}

function child(parent: DataView, name: string) {
  const boxes = children(parent, name)
  check(boxes.length <= 1)
  return boxes[0]
}

function required(parent: DataView, name: string) {
  const box = child(parent, name)
  check(box)
  return box
}

function wide(box: DataView) {
  check(box.getUint8(0) <= 1)
  return box.getUint8(0) === 1
}

function timescale(box: DataView) {
  const value = box.getUint32(wide(box) ? 20 : 12)
  check(value)
  return value
}

// Support a single continuous media segment with an optional leading empty edit.
function edit(moov: DataView, track: DataView) {
  const edts = child(track, 'edts')
  if (!edts) return { delay: 0, startTick: 0, duration: null }
  const list = required(edts, 'elst')
  const scale = timescale(required(moov, 'mvhd'))
  const count = list.getUint32(4)
  const size = wide(list) ? 8 : 4
  check(count === 1 || count === 2, unsupportedEdit)
  let delay = 0
  for (let i = 0; i < count; i++) {
    const pos = 8 + i * (2 * size + 4)
    const length = size === 8 ? Number(list.getBigUint64(pos)) : list.getUint32(pos)
    const startTick = size === 8 ? Number(list.getBigInt64(pos + size)) : list.getInt32(pos + size)
    check(Number.isSafeInteger(length) && Number.isSafeInteger(startTick) &&
      list.getInt32(pos + 2 * size) === 65536, unsupportedEdit)
    if (i === count - 1) {
      check(startTick >= 0, unsupportedEdit)
      return { delay, startTick, duration: length ? length / scale : null }
    }
    check(startTick === -1, unsupportedEdit)
    delay = length / scale
  }
  throw new Error(unsupportedEdit)
}

function rotation(track: DataView) {
  const tkhd = child(track, 'tkhd')
  if (!tkhd) return null
  const offset = wide(tkhd) ? 52 : 40
  const matrix = [0, 4, 12, 16].map(p => Math.sign(tkhd.getInt32(offset + p))).join(',')
  const quarter = ['1,0,0,1', '0,1,-1,0', '-1,0,0,-1', '0,-1,1,0'].indexOf(matrix)
  check(quarter >= 0, 'Unsupported display transform.')
  return quarter * 90
}

function readAudio(moov: DataView, track: DataView): AudioTiming | 'unknown' {
  try {
    const mdhd = required(required(track, 'mdia'), 'mdhd')
    const scale = timescale(mdhd)
    const ticks = wide(mdhd) ? Number(mdhd.getBigUint64(24)) : mdhd.getUint32(16)
    check(Number.isSafeInteger(ticks) && ticks > 0)
    const { delay, startTick, duration } = edit(moov, track)
    check(startTick < ticks)
    return { start: delay, trim: startTick / scale, rawDuration: ticks / scale,
      duration: duration ?? (ticks - startTick) / scale }
  } catch {
    return 'unknown'
  }
}

function runs(table: DataView, visit: (count: number, value: number) => void) {
  const count = table.getUint32(4)
  check(count && count <= MAX_SAMPLES && table.byteLength === 8 + count * 8)
  const signed = wide(table)
  for (let i = 8; i < table.byteLength; i += 8) {
    const n = table.getUint32(i)
    check(n)
    visit(n, signed ? table.getInt32(i + 4) : table.getUint32(i + 4))
  }
}

function readSync(table: DataView, samples: number) {
  const stss = child(table, 'stss')
  if (!stss) return null // All samples are sync samples.
  const count = stss.getUint32(4)
  check(count <= samples && stss.byteLength === 8 + count * 4)
  const keys = new Uint32Array(count)
  for (let i = 0; i < count; i++) {
    const key = stss.getUint32(8 + i * 4)
    check(key > 0 && key <= samples && (!i || keys[i - 1]! < key - 1))
    keys[i] = key - 1
  }
  return keys
}

// A single AVC/HEVC visual sample entry is sufficient for local WebCodecs fallback.
// Other codecs and compact size tables can still use the native presentation index.
function packetIndex(file: Blob, table: DataView, count: number) {
  const stsd = child(table, 'stsd')
  const stsz = child(table, 'stsz')
  const stsc = child(table, 'stsc')
  const co64 = child(table, 'co64')
  const chunks = co64 ?? child(table, 'stco')
  if (!stsd || !stsz || !stsc || !chunks || stsd.getUint32(4) !== 1) return
  const { type, length, prefix } = header(stsd, 8, stsd.byteLength - 8)
  const avc = type === 'avc1' || type === 'avc3'
  if (!avc && type !== 'hvc1' && type !== 'hev1') return
  const fields = new DataView(stsd.buffer, stsd.byteOffset + 8 + prefix + 78, length - prefix - 78)
  if (child(fields, 'clap')) return // Leave clean aperture cropping to native playback.
  const box = child(fields, avc ? 'avcC' : 'hvcC')
  if (!box || box.byteLength > 65536 || box.byteLength < (avc ? 7 : 23)) return
  const codedWidth = stsd.getUint16(8 + prefix + 24), codedHeight = stsd.getUint16(8 + prefix + 26)
  if (!codedWidth || !codedHeight || codedWidth * codedHeight > 4096 * 2160) return
  const description = new Uint8Array(box.byteLength)
  description.set(new Uint8Array(box.buffer, box.byteOffset, box.byteLength))
  const profile = avc ? Array.from(description.slice(1, 4), b => b.toString(16).padStart(2, '0')).join('')
    : hevcProfile(box)
  const config = { codec: type + '.' + profile, codedWidth, codedHeight, description }
  const ranges = packetRanges(chunks, !!co64, stsc, stsz, count, file.size)
  check(ranges)
  return { ...ranges, file, config }
}

function readVideo(moov: DataView, track: DataView, file: Blob) {
  const mdia = required(track, 'mdia')
  const scale = timescale(required(mdia, 'mdhd'))
  const table = required(required(mdia, 'minf'), 'stbl')
  const stts = required(table, 'stts')
  check(stts.getUint8(0) === 0)
  let samples = 0
  runs(stts, (n, delta) => {
    samples += n
    check(delta > 0 && samples <= MAX_SAMPLES)
  })
  const sizes = child(table, 'stsz') ?? child(table, 'stz2')
  if (sizes) check(sizes.getUint32(8) === samples)
  const syncSamples = readSync(table, samples)
  const pts = new Float64Array(samples)
  let cursor = 0, dts = 0, lastDelta = 0
  runs(stts, (n, delta) => {
    for (let i = 0; i < n; i++) {
      pts[cursor++] = dts
      dts += delta
    }
    lastDelta = delta
  })
  const ctts = child(table, 'ctts')
  if (ctts) {
    cursor = 0
    runs(ctts, (n, offset) => {
      check(cursor + n <= samples)
      for (let i = 0; i < n; i++, cursor++) pts[cursor] = pts[cursor]! + offset
    })
    check(cursor === samples)
  }
  const source = packetIndex(file, table, samples)
  const decodePts = ctts && source ? pts.slice() : pts
  if (ctts) pts.sort()
  for (let i = 1; i < samples; i++) check(pts[i]! > pts[i - 1]!, 'Duplicate presentation timestamps.')
  const { delay, startTick, duration } = edit(moov, track)
  const endTick = Math.min(pts[samples - 1]! + lastDelta, startTick + (duration ?? Infinity) * scale)
  let first = 0, last = samples
  while (first < samples && pts[first]! < startTick) first++
  while (last > first && pts[last - 1]! >= endTick) last--
  check(first < last && (!first || pts[first] === startTick), unsupportedEdit)
  const ticks = pts.subarray(first, last)
  const timeline = indexedTimeline(ticks, scale, startTick, delay, delay + (endTick - startTick) / scale)
  const angle = rotation(track)
  const packets = source && { ...source, rotation: angle ?? 0, scale, decodePts, displayPts: ticks, sync: syncSamples }
  return { rate: classifyRate(ticks, scale), timeline, rotation: angle, packets }
}

export async function detectFps(file: Blob, signal?: AbortSignal): Promise<Inspection> {
  let audio: Inspection['audio'] = 'unknown'
  try {
    const moov = await movie(file, signal)
    signal?.throwIfAborted()
    const tracks = children(moov, 'trak').map(track => ({
      track, kind: fourCC(required(required(track, 'mdia'), 'hdlr'), 8),
    }))
    const sound = tracks.filter(t => t.kind === 'soun')
    audio = !sound.length ? 'absent' : sound.length === 1 ? readAudio(moov, sound[0]!.track) : 'unknown'
    const videos = tracks.filter(t => t.kind === 'vide')
    check(videos.length === 1 && !child(moov, 'mvex'))
    return { ...readVideo(moov, videos[0]!.track, file), audio }
  } catch (error) {
    signal?.throwIfAborted()
    const message = error instanceof Error && error.constructor === Error ? error.message : invalid
    return { rate: unknownRate(message), timeline: null, audio, rotation: null }
  }
}
