// The build substitutes a content revision and an explicit static asset allowlist.
const scope = self.registration.scope
const prefix = 'kinema:' + scope + ':'
const revision = prefix + 'v1.0.0:__REVISION__'
const urls = new Set(__FILES__.map(path => new URL(path, scope).href))

self.addEventListener('install', event => {
  event.waitUntil(caches.open(revision).then(cache =>
    cache.addAll([...urls].map(url => new Request(url, { cache: 'reload' })))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== revision) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

// Safari sends single-byte-range requests even for short inline MP4s.
async function partial(response, range) {
  const blob = await response.blob()
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!match || (!match[1] && !match[2])) return new Response(blob)
  const start = match[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), blob.size - 1) : blob.size - 1
  if (start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + blob.size } })
  }
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': blob.type,
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${blob.size}`,
      'Content-Length': String(end - start + 1),
    },
  })
}

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  url.search = ''
  const key = url.href === scope ? scope + 'index.html' : url.href
  if (!urls.has(key)) return
  event.respondWith((async () => {
    // Keep the installed HTML paired with its hashed assets for offline use.
    // Only a successful complete install may replace that fallback.
    if (request.mode === 'navigate' || key.endsWith('.html')) {
      try {
        const response = await fetch(request, { cache: 'no-store' })
        if (response.ok) return response
      } catch { /* Offline */ }
      return (await caches.match(key, { cacheName: revision })) ?? Response.error()
    }
    const cached = await (await caches.open(revision)).match(key)
    if (!cached) return fetch(request)
    const range = request.headers.get('range')
    return range ? partial(cached, range) : cached
  })())
})
