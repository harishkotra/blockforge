import type { Scene } from './scene'

export type LlmConfig = {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
}

export const DEFAULT_LLM: LlmConfig = {
  baseUrl: 'https://api.particle.ai/v1',
  apiKey: '',
  model: 'deepseek-v4.1-flash',
  temperature: 0.3,
}

export type AgentMode = 'build' | 'critique'

export type ToolOp = {
  seq: number
  ts: number
  tool: string
  args: Record<string, unknown>
  ok: boolean
  result: unknown
  error?: string
  path?: string
  objectId?: string
  durationMs: number
  narration?: string
}

export type StreamEvent =
  | { type: 'hello'; sessionId: string; scene: Scene; opCount: number }
  | { type: 'op'; op: ToolOp; scene: Scene }
  | { type: 'narration'; text: string }
  | { type: 'done'; stopReason: string; opCount: number; objectCount: number; elapsedMs: number; finished?: string }
  | { type: 'error'; message: string; detail?: string }

export const EXAMPLE_PROMPTS = [
  'A low-poly lighthouse on a cliff, stormy evening',
  'An isometric desk setup: monitor, keyboard, mug, plant',
  'A board game table with 4 chairs, warm room light',
  'A tiny island with a tree, 5 rocks and a boat',
]

export const PRESETS = {
  particle: { label: 'Particle', baseUrl: 'https://api.particle.ai/v1', model: 'deepseek-v4.1-flash' },
  lmstudio: { label: 'LM Studio', baseUrl: 'http://localhost:1234/v1', model: 'local-model' },
  ollama: { label: 'Ollama', baseUrl: 'http://localhost:11434/v1', model: 'llama3.2' },
  gemini: {
    label: 'Gemini (OpenAI-compatible)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
  },
} as const
