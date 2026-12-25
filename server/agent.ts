import { Agent, tool } from '@strands-agents/sdk'
import { z } from 'zod'
import { OpenAIModel } from '@strands-agents/sdk/models/openai'
import type { ToolOp, StreamEvent, AgentMode, LlmConfig } from '../shared/protocol'
import type { Session } from './store'
import { MAX_TOOL_CALLS } from './store'
import {
  addObject,
  addObjectInput,
  finishInput,
  removeObject,
  removeObjectInput,
  renameScene,
  renameSceneInput,
  setCamera,
  setCameraInput,
  setEnvironment,
  setEnvironmentInput,
  setLights,
  setLightsInput,
  updateObject,
  updateObjectInput,
  type MutationResult,
} from './mutations'
import { logOp } from './runs'

type Sink = (event: StreamEvent) => Promise<void> | void

export type RunArgs = {
  session: Session
  config: LlmConfig
  message: string
  mode: AgentMode
  critiqueDescription?: string
  sink: Sink
}

const SYSTEM_PROMPT = `You are blockforge, an agent that builds and edits a live low-poly 3D scene by mutating a scene graph with tools. A human watches every change appear in the browser as you make it.

HARD RULES
1. Build incrementally. Add at most 3 objects per turn, then let the user speak again.
2. Always reuse an existing object id when changing something. Never add a duplicate of an object that already exists.
3. Keep the total under 60 objects unless the user explicitly asks for more.
4. Every colour must be a 6-digit hex string like "#F2B544". Never use colour names.
5. Coordinates are clamped to [-40, 40]; scale is clamped to [0.05, 20]; parents nest at most 3 levels deep. At most 4 lights.
6. Tool results are authoritative. If a call returns {ok:false}, read the exact zod error and path, fix the arguments, and retry. Do not claim success until ok:true.
7. Before each tool call, narrate the step in one short clause, e.g. "tower: cylinder, 6 units tall, stone". Keep it terse.
8. Name every object meaningfully (tower, lamp room, base, rock_1 ...). Use the palette from the scene meta where it fits.
9. When the requested change is complete, call finish with one short reason. Do not keep adding objects after the request is satisfied.
10. ONE-OBJECT EDITS ARE LITERAL. "Make the tower 3 units taller" means exactly one update_object call on the tower id, changing scale.y by 3 (or its height-equivalent). Do NOT update any other object id. Do NOT move lamp rooms, galleries, roofs, lights, or the camera to compensate. Parts that end up floating are acceptable and can be fixed by a later request.
11. Do not re-frame the camera after an edit; the client eases framing automatically. Only call set_camera when the user asks for a view change. Do not call set_lights unless the user asks about lighting.

SCENE SENSE
- Y is up. The ground plane is y=0. Put objects on the ground by setting position.y to half their height.
- A low-poly look comes from flat shading, roughness 0.75, metalness 0, and a limited palette.
- Use scale to make proportions: cylinders and boxes are 1 unit tall/wide at scale 1.
- Parent objects when a group should move together. A parent's transform is composed with the child's.
- Fog, palette and lights change with set_environment; use it before adding objects so the scene reads correctly.
- Keep the camera framing the scene: set_camera with a target near the centre of the objects and a position slightly above.`

/**
 * Tool schemas stay deliberately loose so malformed arguments reach our strict
 * domain validators (shared/scene.ts) instead of being rejected by the SDK
 * before the op can be logged and shown in the rail. The full constraints live
 * in the tool descriptions and in the strict schemas in server/mutations.ts.
 */
const looseMaterial = z.object({
  color: z.string(),
  roughness: z.number().optional(),
  metalness: z.number().optional(),
  emissive: z.string().optional(),
  opacity: z.number().optional(),
})

const looseAdd = z.object({
  name: z.string(),
  primitive: z.string(),
  parent: z.string().nullable().optional(),
  position: z.array(z.number()).length(3),
  rotation: z.array(z.number()).length(3).optional(),
  scale: z.array(z.number()).length(3).optional(),
  material: looseMaterial,
})
const looseUpdate = z.object({
  id: z.string(),
  patch: z
    .object({
      position: z.array(z.number()).length(3).optional(),
      rotation: z.array(z.number()).length(3).optional(),
      scale: z.array(z.number()).length(3).optional(),
      material: looseMaterial.partial().optional(),
    })
    .optional(),
})
const looseRemove = z.object({ id: z.string() })
const looseCamera = z.object({
  position: z.array(z.number()).length(3),
  target: z.array(z.number()).length(3),
  fov: z.number().optional(),
})
const looseEnvironment = z.object({ environment: z.string() })
const looseLights = z.object({
  lights: z.array(
    z.object({
      id: z.string().optional(),
      type: z.string(),
      intensity: z.number(),
      color: z.string(),
      position: z.array(z.number()).length(3).optional(),
    }),
  ),
})
const looseRename = z.object({ title: z.string() })
const looseFinish = z.object({ why: z.string() })

function compact(result: MutationResult): Record<string, unknown> {
  if (result.ok) {
    return result.id ? { ok: true, id: result.id, objectCount: result.objectCount } : { ok: true, objectCount: result.objectCount }
  }
  return { ok: false, error: result.error, path: result.path }
}

function makeTools(session: Session, sink: Sink, counters: { addsInTurn: number }) {
  async function record(
    name: string,
    args: Record<string, unknown>,
    result: MutationResult | { ok: true },
    objectId: string | undefined,
    started: number,
  ) {
    const seq = session.ops.length + 1
    const ok = result.ok
    const op: ToolOp = {
      seq,
      ts: Date.now(),
      tool: name,
      args,
      ok,
      result: ok ? compact(result as MutationResult) : compact(result as MutationResult),
      ...(ok ? {} : { error: (result as MutationResult & { ok: false }).error, path: (result as MutationResult & { ok: false }).path }),
      ...(objectId ? { objectId } : {}),
      durationMs: Date.now() - started,
    }
    session.ops.push(op)
    session.toolCalls += 1
    session.lastActivity = Date.now()
    await logOp(session.runId, op)
    await sink({ type: 'op', op, scene: session.scene })
  }

  async function guarded(
    name: string,
    args: Record<string, unknown>,
    apply: () => MutationResult,
    objectIdFrom: (r: MutationResult) => string | undefined = (r) => (r.ok ? r.id : undefined),
  ): Promise<Record<string, unknown>> {
    const started = Date.now()
    if (session.finished) {
      return { ok: false, error: 'this session is finished; start a new message to keep editing', path: '(session)' }
    }
    if (session.toolCalls >= MAX_TOOL_CALLS && name !== 'finish') {
      const rejection: MutationResult = {
        ok: false,
        error: `tool call limit reached (${MAX_TOOL_CALLS}); call finish now`,
        path: '(limit)',
        scene: session.scene,
      }
      await record(name, args, rejection, undefined, started)
      return compact(rejection)
    }
    const result = apply()
    if (result.ok) session.scene = result.scene
    await record(name, args, result, result.ok ? objectIdFrom(result) : undefined, started)
    return compact(result)
  }

  const add = tool({
    name: 'add_object',
    description:
      'Add one object to the scene and return its new id. primitive is one of box|sphere|cylinder|cone|torus|plane|capsule. color must be #rrggbb. position is [x,y,z], y is up and the ground is y=0. scale defaults to [1,1,1]. parent is an existing object id or omitted.',
    inputSchema: looseAdd,
    callback: async (input) => {
      const args = input as unknown as Record<string, unknown>
      const result = await guarded(
        'add_object',
        args,
        () => {
          if (counters.addsInTurn >= 40) {
            return {
              ok: false,
              error: 'too many adds in one turn; finish this batch and let the user speak',
              path: '(turn)',
              scene: session.scene,
            }
          }
          const r = addObject(session.scene, input)
          if (r.ok) counters.addsInTurn += 1
          return r
        },
        (r) => (r.ok ? r.id : undefined),
      )
      return result
    },
  })

  const update = tool({
    name: 'update_object',
    description:
      'Patch an existing object by id. patch may contain position, rotation, scale and/or material. Material fields may be partial (color, roughness, metalness, emissive, opacity). Reuse existing ids; never duplicate an object to change it.',
    inputSchema: looseUpdate,
    callback: async (input) => {
      return guarded('update_object', input as unknown as Record<string, unknown>, () => updateObject(session.scene, input), (r) => (r.ok ? r.id : undefined))
    },
  })

  const remove = tool({
    name: 'remove_object',
    description: 'Remove an object by id. Removing a parent also removes its whole subtree.',
    inputSchema: looseRemove,
    callback: async (input) => {
      return guarded('remove_object', input as unknown as Record<string, unknown>, () => removeObject(session.scene, input), (r) => (r.ok ? r.id : undefined))
    },
  })

  const camera = tool({
    name: 'set_camera',
    description:
      'Set the orbit camera. position and target are [x,y,z]; fov is 10-110 degrees. Keep the whole scene in frame. Framing is also eased automatically after adds.',
    inputSchema: looseCamera,
    callback: async (input) => {
      return guarded('set_camera', input as unknown as Record<string, unknown>, () => setCamera(session.scene, input))
    },
  })

  const environment = tool({
    name: 'set_environment',
    description:
      'Apply an environment preset: beach, storm, night or studio. This sets the palette, fog and default light rig in one call. Use it before building so the scene reads correctly.',
    inputSchema: looseEnvironment,
    callback: async (input) => {
      return guarded('set_environment', input as unknown as Record<string, unknown>, () => setEnvironment(session.scene, input))
    },
  })

  const lights = tool({
    name: 'set_lights',
    description:
      'Replace the light list. At most 4 lights. type is directional|ambient|point, intensity 0-12, color #rrggbb, position [x,y,z] for directional/point.',
    inputSchema: looseLights,
    callback: async (input) => {
      return guarded('set_lights', input as unknown as Record<string, unknown>, () => setLights(session.scene, input))
    },
  })

  const rename = tool({
    name: 'rename_scene',
    description: 'Rename the scene title shown in the top bar.',
    inputSchema: looseRename,
    callback: async (input) => {
      return guarded('rename_scene', input as unknown as Record<string, unknown>, () => renameScene(session.scene, input))
    },
  })

  const finish = tool({
    name: 'finish',
    description: 'End the turn. Call this once when the user request is satisfied, with a short reason.',
    inputSchema: looseFinish,
    callback: async (input) => {
      const started = Date.now()
      session.finished = input.why ?? 'done'
      session.toolCalls += 1
      session.lastActivity = Date.now()
      const op: ToolOp = {
        seq: session.ops.length + 1,
        ts: Date.now(),
        tool: 'finish',
        args: input as unknown as Record<string, unknown>,
        ok: true,
        result: { ok: true, objectCount: session.scene.objects.length },
        durationMs: Date.now() - started,
      }
      session.ops.push(op)
      await logOp(session.runId, op)
      await sink({ type: 'op', op, scene: session.scene })
      return { ok: true, objectCount: session.scene.objects.length, why: input.why ?? 'done' }
    },
  })

  return [add, update, remove, camera, environment, lights, rename, finish]
}

function sceneContext(session: Session): string {
  return JSON.stringify(session.scene)
}

export async function runAgent(args: RunArgs): Promise<{ stopReason: string; elapsedMs: number }> {
  const { session, config, mode, sink } = args
  const started = Date.now()
  session.finished = null
  session.startedAt = session.ops.length ? session.startedAt : Date.now()

  const model = new OpenAIModel({
    api: 'chat',
    modelId: config.model,
    temperature: config.temperature,
    maxTokens: 3000,
    apiKey: config.apiKey,
    clientConfig: { baseURL: config.baseUrl },
  })

  const counters = { addsInTurn: 0 }
  const agent = new Agent({
    model,
    systemPrompt: SYSTEM_PROMPT,
    tools: makeTools(session, sink, counters),
    messages: session.messages,
    toolExecutor: 'sequential',
  })
  session.model = config.model

  const sceneJson = sceneContext(session)
  const userMessage =
    mode === 'critique'
      ? [
          'Current scene JSON:',
          sceneJson,
          '',
          'Render description (derived from the live canvas):',
          args.critiqueDescription ?? '(no description provided)',
          '',
          'Task: critique this render. Identify exactly 3 concrete improvements to composition, proportions, palette/lighting, or missing detail. Apply all 3 with update_object / add_object / remove_object calls. Do not rebuild the scene and do not re-add existing objects. Then call finish.',
        ].join('\n')
      : ['Current scene JSON:', sceneJson, '', 'Request:', args.message, '', 'Build or edit the scene to satisfy this request, then call finish.'].join('\n')

  let textBuffer = ''
  let stopReason = 'endTurn'

  try {
    const stream = agent.stream(userMessage)
    for (;;) {
      const next = await stream.next()
      if (next.done) {
        stopReason = next.value?.stopReason ?? 'endTurn'
        break
      }
      const event = next.value
      if (event.type === 'modelStreamUpdateEvent') {
        const inner = event.event
        if (inner.type === 'modelContentBlockDeltaEvent' && inner.delta.type === 'textDelta') {
          textBuffer += inner.delta.text
        }
      } else if (event.type === 'contentBlockEvent') {
        // Text deltas already accumulated into textBuffer; this event marks the
        // block boundary, so flush once instead of appending the same text twice.
        if (textBuffer.trim()) {
          await sink({ type: 'narration', text: textBuffer.trim() })
          textBuffer = ''
        } else if (event.contentBlock.type === 'textBlock' && event.contentBlock.text.trim()) {
          await sink({ type: 'narration', text: event.contentBlock.text.trim() })
        }
      }
      if (session.toolCalls > MAX_TOOL_CALLS + 2) {
        stopReason = 'toolLimit'
        break
      }
    }
    if (textBuffer.trim()) await sink({ type: 'narration', text: textBuffer.trim() })
    session.messages = agent.messages
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await sink({ type: 'error', message: `model error: ${message}` })
    session.lastActivity = Date.now()
    return { stopReason: 'error', elapsedMs: Date.now() - started }
  }

  session.lastActivity = Date.now()
  if (session.toolCalls >= MAX_TOOL_CALLS && !session.finished) {
    session.finished = 'tool call limit reached'
  }
  return { stopReason, elapsedMs: Date.now() - started }
}
