import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'
import { z } from 'zod'
import { sceneSchema } from '../shared/scene'
import type { AgentMode, LlmConfig, StreamEvent } from '../shared/protocol'
import { createSession, getSession } from './store'
import { runAgent } from './agent'
import { ensureRunsDir } from './runs'

const app = new Hono()
app.use('*', cors())

const llmConfigSchema = z.object({
  baseUrl: z.string().url(),
  apiKey: z.string().default(''),
  model: z.string().min(1),
  temperature: z.number().min(0).max(2).default(0.3),
})

const messageSchema = z.object({
  message: z.string().min(1).max(4000),
  mode: z.enum(['build', 'critique']).default('build'),
  critiqueDescription: z.string().max(4000).optional(),
})

const sessionSchema = z.object({
  scene: sceneSchema.optional(),
  title: z.string().min(1).max(80).optional(),
})

function readConfig(c: { req: { header: (name: string) => string | undefined } }): LlmConfig | null {
  const raw = c.req.header('x-llm-config')
  if (!raw) return null
  try {
    const json = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'))
    const parsed = llmConfigSchema.safeParse(json)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

app.get('/api/health', (c) => c.json({ ok: true, ts: Date.now() }))

app.post('/api/sessions', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const parsed = sessionSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ ok: false, error: parsed.error.issues[0]?.message ?? 'invalid body' }, 400)
  }
  const session = createSession(parsed.data)
  return c.json({ ok: true, sessionId: session.id, scene: session.scene })
})

app.get('/api/sessions/:id', (c) => {
  const session = getSession(c.req.param('id'))
  if (!session) return c.json({ ok: false, error: 'session not found' }, 404)
  return c.json({
    ok: true,
    sessionId: session.id,
    scene: session.scene,
    opCount: session.ops.length,
    toolCalls: session.toolCalls,
    initialized: session.messages.length > 0,
  })
})

app.post('/api/test-connection', async (c) => {
  const config = readConfig(c)
  if (!config) return c.json({ ok: false, error: 'missing or invalid x-llm-config header' }, 400)
  const started = Date.now()
  try {
    const res = await fetch(`${config.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
        max_tokens: 8,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(25_000),
    })
    const text = await res.text()
    let parsed: any = null
    try {
      parsed = JSON.parse(text)
    } catch {
      /* keep raw */
    }
    if (!res.ok) {
      return c.json({
        ok: false,
        status: res.status,
        error: parsed?.error?.message ?? parsed?.message ?? text.slice(0, 400),
        baseUrl: config.baseUrl,
        model: config.model,
        ms: Date.now() - started,
      })
    }
    return c.json({
      ok: true,
      status: res.status,
      model: parsed?.model ?? config.model,
      reply: parsed?.choices?.[0]?.message?.content ?? '',
      baseUrl: config.baseUrl,
      ms: Date.now() - started,
    })
  } catch (error) {
    return c.json({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      baseUrl: config.baseUrl,
      model: config.model,
      ms: Date.now() - started,
    })
  }
})

app.post('/api/sessions/:id/message', async (c) => {
  const session = getSession(c.req.param('id'))
  if (!session) return c.json({ ok: false, error: 'session not found' }, 404)
  const config = readConfig(c)
  if (!config) return c.json({ ok: false, error: 'missing or invalid x-llm-config header' }, 400)
  const body = await c.req.json().catch(() => null)
  const parsed = messageSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ ok: false, error: parsed.error.issues[0]?.message ?? 'invalid body' }, 400)
  }

  return streamSSE(c, async (stream) => {
    let closed = false
    const send = async (event: StreamEvent) => {
      if (closed) return
      try {
        await stream.writeSSE({ event: event.type, data: JSON.stringify(event) })
      } catch {
        closed = true
      }
    }
    stream.onAbort(() => {
      closed = true
    })

    await send({ type: 'hello', sessionId: session.id, scene: session.scene, opCount: session.ops.length })
    const started = Date.now()
    const result = await runAgent({
      session,
      config,
      message: parsed.data.message,
      mode: parsed.data.mode as AgentMode,
      critiqueDescription: parsed.data.critiqueDescription,
      sink: send,
    })
    await send({
      type: 'done',
      stopReason: session.finished ? 'finished' : result.stopReason,
      opCount: session.ops.length,
      objectCount: session.scene.objects.length,
      elapsedMs: Date.now() - started,
      finished: session.finished ?? undefined,
    })
  })
})

await ensureRunsDir()

const port = Number(process.env.PORT ?? 8788)
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[blockforge] server on http://localhost:${info.port}`)
})
