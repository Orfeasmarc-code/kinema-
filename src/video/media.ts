export const samples = [
  { id: 'bounce', title: 'Ball bounce', seconds: 3 },
  { id: 'pendulum', title: 'Pendulum swing', seconds: 4 },
  { id: 'projectile', title: 'Projectile motion', seconds: 3 },
] as const

export type Sample = typeof samples[number]
export type Clip = { source: 'local', file: File } | { source: 'sample', sample: Sample }

export function fileProblem(file: Pick<File, 'type' | 'name' | 'size'>): string | null {
  if (!file.size) return 'This file is empty. Choose another video.'
  if (file.type.startsWith('video/')) return null
  // Files may omit the MIME type. Decoding still decides actual support.
  if ((!file.type || file.type === 'application/octet-stream') &&
      /\.(mp4|mov|m4v|webm|ogv|avi|mkv|3gp)$/i.test(file.name)) return null
  return 'Choose a video from Photos or Files.'
}

export function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export function readMetadata(video: Pick<HTMLVideoElement, 'duration' | 'videoWidth' | 'videoHeight'>) {
  if (!video.videoWidth || !video.videoHeight) return null
  return { width: video.videoWidth, height: video.videoHeight, duration: clock(video.duration) }
}
