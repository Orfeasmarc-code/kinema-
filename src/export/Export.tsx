import { useState } from 'react'
import type { Analysis, Session } from '../analysis/model'
import type { Surface } from '../tracking/crop'
import { drawTrail } from '../tracking/Trail'
import { exportBlob } from './data'

async function save(blob: Blob, name: string) {
  if (navigator.canShare && navigator.share) {
    const files = [new File([blob], name, { type: blob.type })]
    try {
      if (navigator.canShare({ files })) return await navigator.share({ files })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }
  const link = document.createElement('a')
  link.download = name
  link.href = URL.createObjectURL(blob)
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}

function png(surface: Surface, session: Session, a: Analysis, frame: number) {
  const { image, track, scale, inspection } = session
  const canvas = document.createElement('canvas')
  const k = Math.min(1400 / image.width, 1200 / image.height)
  const w = Math.round(image.width * k), h = Math.round(image.height * k)
  canvas.width = Math.max(640, w)
  canvas.height = h + 112
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#090c11'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const left = (canvas.width - w) / 2
  ctx.drawImage(surface, left, 0, w, h)
  drawTrail(ctx, track.points, frame, p => ({ x: left + k * p.x, y: k * p.y }))
  ctx.fillStyle = '#ecf4ff'
  ctx.font = '17px monospace'
  const t = inspection!.timeline!.time(frame)
  const time = a.ratio ? ((t - a.zero) * a.ratio).toFixed(4) + ' s physical' : t.toFixed(4) + ' s media'
  ctx.fillText('KINEMA  /  Frame ' + frame + '  /  ' + time, 16, h + 26)
  ctx.fillText('■ Manual   ● NCC   ○ Selected   /   ±1.5 px (1σ)', 16, h + 56)
  ctx.fillRect(16, h + 83, 120, 3)
  const label = scale ? (120 / k * scale.scaleMPerPx.value).toPrecision(4) + ' ± ' +
    (120 / k * scale.scaleMPerPx.sigma).toPrecision(2) + ' m' : (120 / k).toFixed(2) + ' px'
  ctx.fillText(label, 150, h + 90)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
    canvas.width = canvas.height = 1
    if (blob) resolve(blob)
    else reject()
  }))
}

export function Export({ session, analysis, surface, frame }: {
  session: Session, analysis: Analysis, surface: Surface, frame: number | null
}) {
  const [error, setError] = useState(false)
  async function send(format: 'csv' | 'json' | 'png') {
    setError(false)
    try {
      const file = format === 'png' ? await png(surface, session, analysis, frame!) : exportBlob(session, analysis, format)
      await save(file, 'kinema.' + format)
    } catch { setError(true) }
  }
  return <>
    <div className="row exports">
      <button className="action accent" disabled={!session.inspection?.timeline} onClick={() => send('csv')}>Export CSV</button>
      <button className="action" onClick={() => send('json')}>Export JSON</button>
      <button className="action" disabled={frame === null} onClick={() => send('png')}>PNG</button>
    </div>
    {error && <p className="warning" role="alert">Couldn’t save this file. Check available storage and try again.</p>}
    <p>CSV includes every indexed frame. JSON includes settings, raw observations, impacts and model fits. PNG needs a verified frame.</p>
  </>
}
