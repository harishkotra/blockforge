import type { AgentMode, LlmConfig, StreamEvent } from '@shared/protocol'
import type { Scene } from '@shared/scene'

function encodeConfig(config: LlmConfig): string {
  const json = JSON.stringify(config)
  return btoa(unescape(encodeURIComponent(json)))
}

export async function createSession(scene: Scene): Promise<{ sessionId: string; scene: Scene }> {
  const res = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scene, title: scene.meta.title }),
  })
  const data = await res.json()
  if (!res.ok || !data.ok) throw new Error(data.error ?? `session create failed (${res.status})`)
  return { sessionId: data.sessionId, scene: data.scene }
}

export async function testConnection(config: LlmConfig): Promise<{
  ok: boolean
  status?: number
  model?: string
  reply?: string
  error?: string
  ms: number
}> {
  const res = await fetch('/api/test-connection', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-llm-config': encodeConfig(config) },
    body: JSON.stringify({}),
  })
  const data = await res.json()
  return data
}

export type StreamHandlers = {
  onEvent: (event: StreamEvent) => void
  signal?: AbortSignal
}

export async function streamMessage(args: {
  sessionId: string
  config: LlmConfig
  message: string
  mode: AgentMode
  critiqueDescription?: string
  handlers: StreamHandlers
}): Promise<void> {
  const res = await fetch(`/api/sessions/${args.sessionId}/message`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-llm-config': encodeConfig(args.config),
    },
    body: JSON.stringify({
      message: args.message,
      mode: args.mode,
      critiqueDescription: args.critiqueDescription,
    }),
    signal: args.handlers.signal,
  })

  if (!res.ok || !res.body) {
    let message = `request failed (${res.status})`
    try {
      const data = await res.json()
      if (data?.error) message = data.error
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let idx = buffer.indexOf('\n\n')
    while (idx !== -1) {
      const frame = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      idx = buffer.indexOf('\n\n')
      const dataLines = frame
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
      if (!dataLines.length) continue
      try {
        const event = JSON.parse(dataLines.join('\n')) as StreamEvent
        args.handlers.onEvent(event)
      } catch {
        /* ignore malformed frame */
      }
    }
  }
}
