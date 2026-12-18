import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

// Exercise the shipped fetch handler with a tiny cached MP4 stand-in.
const scope = 'https://example.test/kinema-/'
const file = 'samples/test.mp4'
const worker = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8')
function request(path: string, range: string) {
  type FetchEvent = { request: Request, respondWith: (response: Promise<Response>) => void }
  let handle!: (event: FetchEvent) => void
  let result: Promise<Response> | undefined
  runInNewContext(worker, {
    URL, Response, __FILES__: [file],
    self: {
      registration: { scope },
      addEventListener(name: string, listener: typeof handle) {
        if (name === 'fetch') handle = listener
      },
    },
    caches: {
      open: async () => ({
        match: async () => new Response('abcdef', { headers: { 'Content-Type': 'video/mp4' } }),
      }),
    },
  })
  handle({
    request: new Request(new URL(path, scope), { headers: { Range: range } }),
    respondWith: response => { result = response },
  })
  return result
}

describe('offline media', () => {
  it.each([
    ['0-1', 'ab', '0-1'],
    ['2-2', 'c', '2-2'],
    ['4-', 'ef', '4-5'],
    ['-3', 'def', '3-5'],
    ['1-99', 'bcdef', '1-5'],
  ])('returns the inclusive range %s', async (range, expected, actualRange) => {
    const response = await request(file, 'bytes=' + range)
    expect(response?.status).toBe(206)
    expect(response?.headers.get('Content-Range')).toBe('bytes ' + actualRange + '/6')
    expect(response?.headers.get('Content-Length')).toBe(String(expected.length))
    expect(await response?.text()).toBe(expected)
  })

  it('rejects ranges beyond the end of the clip', async () => {
    expect((await request(file, 'bytes=6-'))?.status).toBe(416)
  })

  it('ignores user media and paths outside the build allowlist', () => {
    expect(request('blob:https://example.test/123', 'bytes=0-')).toBeUndefined()
    expect(request('/elsewhere/' + file, 'bytes=0-')).toBeUndefined()
  })
})

describe('release updates', () => {
  it('installs before taking over, retires only this scope and prefers live HTML', async () => {
    const previous = 'kinema:' + scope + ':old'
    const keys = [previous, 'kinema:https://example.test/other/:old', 'unrelated']
    let online = true, installed = false, waitingSkipped = false, claimed = false
    const callbacks: Record<string, (event: unknown) => void> = {}
    runInNewContext(worker, {
      URL, Request, Response, __FILES__: ['index.html'],
      self: {
        registration: { scope },
        addEventListener(name: string, cb: (event: unknown) => void) { callbacks[name] = cb },
        skipWaiting() { waitingSkipped = installed },
        clients: { claim() { claimed = true } },
      },
      caches: {
        open: async (name: string) => {
          keys.push(name)
          return { addAll: async () => { installed = true } }
        },
        keys: async () => keys.slice(),
        delete: async (name: string) => keys.splice(keys.indexOf(name), 1),
        match: async () => new Response('offline'),
      },
      fetch: async () => {
        if (!online) throw new Error()
        return new Response('live')
      },
    })
    for (const event of ['install', 'activate']) {
      await new Promise(resolve => callbacks[event]!({ waitUntil: resolve }))
    }
    expect(waitingSkipped && claimed).toBe(true)
    expect(keys).toEqual(['kinema:https://example.test/other/:old', 'unrelated', expect.stringContaining('v1.0.0')])
    const navigate = () => new Promise<Response>(resolve =>
      callbacks.fetch!({ request: new Request(scope), respondWith: resolve }))
    expect(await (await navigate()).text()).toBe('live')
    online = false
    expect(await (await navigate()).text()).toBe('offline')
  })
})
