import { useEffect, useRef, useState } from 'react'
import { decodeFrame, type Packets } from './decoder'

export function useDecodedFrame(packets: Packets | undefined, target: number | null, width: number, height: number) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [result, setResult] = useState<{ index: number, ready: boolean } | null>(null)
  const enabled = !!packets && target !== null && typeof VideoDecoder === 'function'
  useEffect(() => {
    setResult(null)
    if (!enabled) return
    const canvas = ref.current!
    let request: AbortController
    function load() {
      request?.abort()
      setResult(null)
      if (document.hidden) return
      request = new AbortController()
      const { signal } = request
      decodeFrame(packets!, target!, canvas, width, height, signal).catch(() => false).then(ready => {
        if (!signal.aborted) setResult({ index: target!, ready })
      })
    }
    load()
    document.addEventListener('visibilitychange', load)
    return () => {
      request?.abort()
      document.removeEventListener('visibilitychange', load)
      canvas.width = canvas.height = 1
    }
  }, [enabled, packets, target, width, height])
  const ready = enabled && result?.index === target && result.ready
  return { ref, ready, busy: enabled && result?.index !== target }
}
