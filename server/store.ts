import { randomUUID } from 'node:crypto'
import type { Message } from '@strands-agents/sdk'
import { emptyScene, sceneSchema, type Scene } from '../shared/scene'
import type { LlmConfig, ToolOp } from '../shared/protocol'

export const MAX_TOOL_CALLS = 70

export type Session = {
  id: string
  runId: string
  scene: Scene
  messages: Message[]
  ops: ToolOp[]
  toolCalls: number
  createdAt: number
  startedAt: number
  lastActivity: number
  finished: string | null
  model: string | null
  logPath: string
}

const sessions = new Map<string, Session>()

export function createSession(input?: { scene?: unknown; title?: string }): Session {
  const now = Date.now()
  let scene = emptyScene(input?.title ?? 'untitled scene')
  if (input?.scene) {
    const parsed = sceneSchema.safeParse(input.scene)
    if (parsed.success) scene = parsed.data
  }
  const id = `s_${randomUUID().slice(0, 8)}`
  const runId = `${new Date(now).toISOString().replace(/[:.]/g, '-')}-${id}`
  const session: Session = {
    id,
    runId,
    scene,
    messages: [],
    ops: [],
    toolCalls: 0,
    createdAt: now,
    startedAt: now,
    lastActivity: now,
    finished: null,
    model: null,
    logPath: `runs/${runId}.jsonl`,
  }
  sessions.set(id, session)
  return session
}

export function getSession(id: string): Session | undefined {
  return sessions.get(id)
}

export function resetSession(session: Session, scene: Scene): void {
  session.scene = scene
  session.messages = []
  session.ops = []
  session.toolCalls = 0
  session.finished = null
  session.startedAt = Date.now()
  session.lastActivity = Date.now()
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${session.id}`
  session.runId = runId
  session.logPath = `runs/${runId}.jsonl`
}

export function idleSweep(maxAgeMs = 1000 * 60 * 60 * 6): void {
  const now = Date.now()
  for (const [id, s] of sessions) {
    if (now - s.lastActivity > maxAgeMs) sessions.delete(id)
  }
}

setInterval(idleSweep, 1000 * 60 * 30).unref?.()

export type { LlmConfig }
