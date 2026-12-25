import { z } from 'zod'
import {
  ENV_PRESETS,
  LIMITS,
  cameraSchema,
  materialSchema,
  objectSchema,
  rotationVec3,
  scaleVec3,
  sceneSchema,
  vec3,
  zodIssues,
  type Environment,
  type Scene,
  type SceneLight,
  type SceneObject,
} from '../shared/scene'

export type MutationResult =
  | { ok: true; id?: string; objectCount: number; scene: Scene }
  | { ok: false; error: string; path: string; issues?: { path: string; message: string }[]; scene: Scene }

const materialInput = z.object({
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'color must be a 6-digit hex string like "#F2B544"'),
  roughness: z.number().min(0).max(1).optional().default(0.75),
  metalness: z.number().min(0).max(1).optional().default(0),
  emissive: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'emissive must be a 6-digit hex string like "#F2B544"')
    .optional(),
  opacity: z.number().min(0.05).max(1).optional(),
})

export const addObjectInput = z.object({
  name: z.string().min(1).max(64),
  primitive: z.enum(['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'capsule']),
  parent: z.string().min(1).max(64).nullable().optional(),
  position: vec3,
  rotation: rotationVec3.optional(),
  scale: scaleVec3.optional(),
  material: materialInput,
})

export const updateObjectInput = z.object({
  id: z.string().min(1),
  patch: z
    .object({
      position: vec3.optional(),
      rotation: rotationVec3.optional(),
      scale: scaleVec3.optional(),
      material: materialInput.partial().optional(),
    })
    .refine(
      (p) => Object.values(p).some((v) => v !== undefined),
      'patch must contain at least one of position, rotation, scale, material',
    ),
})

export const removeObjectInput = z.object({ id: z.string().min(1) })

export const setCameraInput = z.object({
  position: vec3,
  target: vec3,
  fov: z.number().min(10).max(110).optional(),
})

export const setEnvironmentInput = z.object({ environment: z.enum(['beach', 'storm', 'night', 'studio']) })

export const setLightsInput = z.object({
  lights: z
    .array(
      z.object({
        id: z.string().min(1).max(64).optional(),
        type: z.enum(['directional', 'ambient', 'point']),
        intensity: z.number().min(0).max(12),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be a 6-digit hex string like "#F2B544"'),
        position: vec3.optional(),
      }),
    )
    .max(LIMITS.maxLights, `at most ${LIMITS.maxLights} lights`),
})

export const renameSceneInput = z.object({ title: z.string().min(1).max(80) })

export const finishInput = z.object({ why: z.string().min(1).max(280) })

let idCounter = 0
function newId(scene: Scene): string {
  idCounter++
  const base = Math.random().toString(36).slice(2, 6)
  let id = `o_${base}${idCounter.toString(36)}`
  while (scene.objects.some((o) => o.id === id)) id = `o_${Math.random().toString(36).slice(2, 8)}`
  return id
}

function fail(scene: Scene, error: string, path: string, issues?: { path: string; message: string }[]): MutationResult {
  return { ok: false, error, path, issues, scene }
}

/** Validate the whole candidate scene before committing it. */
function commit(scene: Scene, candidate: Scene, id?: string): MutationResult {
  const parsed = sceneSchema.safeParse(candidate)
  if (!parsed.success) {
    const issues = zodIssues(parsed.error)
    const first = issues[0]
    return fail(scene, first?.message ?? 'schema validation failed', first?.path ?? '(root)', issues)
  }
  return { ok: true, id, objectCount: parsed.data.objects.length, scene: parsed.data }
}

function parseInput<T extends z.ZodType>(
  scene: Scene,
  schema: T,
  input: unknown,
): { ok: true; data: z.infer<T> } | { ok: false; result: MutationResult } {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    const issues = zodIssues(parsed.error)
    const first = issues[0]
    return {
      ok: false,
      result: fail(scene, first?.message ?? 'invalid input', first?.path ?? '(root)', issues),
    }
  }
  return { ok: true, data: parsed.data }
}

export function addObject(scene: Scene, raw: unknown): MutationResult {
  const parsed = parseInput(scene, addObjectInput, raw)
  if (!parsed.ok) return parsed.result
  const input = parsed.data
  if (scene.objects.length >= LIMITS.maxObjects) {
    return fail(scene, `at most ${LIMITS.maxObjects} objects`, 'objects')
  }
  if (input.parent && !scene.objects.some((o) => o.id === input.parent)) {
    return fail(scene, `parent "${input.parent}" does not exist`, 'parent')
  }
  const obj: SceneObject = {
    id: newId(scene),
    name: input.name,
    parent: input.parent ?? null,
    primitive: input.primitive,
    position: input.position,
    rotation: input.rotation ?? [0, 0, 0],
    scale: input.scale ?? [1, 1, 1],
    material: {
      color: input.material.color,
      roughness: input.material.roughness,
      metalness: input.material.metalness,
      ...(input.material.emissive ? { emissive: input.material.emissive } : {}),
      ...(input.material.opacity !== undefined ? { opacity: input.material.opacity } : {}),
    },
  }
  return commit(scene, { ...scene, objects: [...scene.objects, obj] }, obj.id)
}

export function updateObject(scene: Scene, raw: unknown): MutationResult {
  const parsed = parseInput(scene, updateObjectInput, raw)
  if (!parsed.ok) return parsed.result
  const { id, patch } = parsed.data
  const existing = scene.objects.find((o) => o.id === id)
  if (!existing) return fail(scene, `object "${id}" does not exist`, 'id')
  const next: SceneObject = {
    ...existing,
    ...(patch.position ? { position: patch.position } : {}),
    ...(patch.rotation ? { rotation: patch.rotation } : {}),
    ...(patch.scale ? { scale: patch.scale } : {}),
    ...(patch.material
      ? {
          material: {
            ...existing.material,
            ...Object.fromEntries(Object.entries(patch.material).filter(([, v]) => v !== undefined)),
          },
        }
      : {}),
  }
  if (next.material.opacity === undefined) delete next.material.opacity
  return commit(
    scene,
    { ...scene, objects: scene.objects.map((o) => (o.id === id ? next : o)) },
    id,
  )
}

export function removeObject(scene: Scene, raw: unknown): MutationResult {
  const parsed = parseInput(scene, removeObjectInput, raw)
  if (!parsed.ok) return parsed.result
  const { id } = parsed.data
  if (!scene.objects.some((o) => o.id === id)) return fail(scene, `object "${id}" does not exist`, 'id')
  const doomed = new Set([id])
  let changed = true
  while (changed) {
    changed = false
    for (const o of scene.objects) {
      if (o.parent && doomed.has(o.parent) && !doomed.has(o.id)) {
        doomed.add(o.id)
        changed = true
      }
    }
  }
  const objects = scene.objects.filter((o) => !doomed.has(o.id))
  return commit(scene, { ...scene, objects }, id)
}

export function setCamera(scene: Scene, raw: unknown): MutationResult {
  const parsed = parseInput(scene, setCameraInput, raw)
  if (!parsed.ok) return parsed.result
  const input = parsed.data
  const camera = { position: input.position, target: input.target, fov: input.fov ?? scene.camera.fov }
  const camParsed = cameraSchema.safeParse(camera)
  if (!camParsed.success) {
    const issues = zodIssues(camParsed.error)
    return fail(scene, issues[0]?.message ?? 'invalid camera', `camera.${issues[0]?.path ?? ''}`, issues)
  }
  return commit(scene, { ...scene, camera: camParsed.data })
}

export function setEnvironment(scene: Scene, raw: unknown): MutationResult {
  const parsed = parseInput(scene, setEnvironmentInput, raw)
  if (!parsed.ok) return parsed.result
  const env = parsed.data.environment as Environment
  const preset = ENV_PRESETS[env]
  return commit(scene, {
    ...scene,
    meta: { ...scene.meta, environment: env, palette: [...preset.palette] },
    fog: preset.fog ? { ...preset.fog } : null,
    lights: preset.lights.map((l) => ({ ...l })),
  })
}

export function setLights(scene: Scene, raw: unknown): MutationResult {
  const parsed = parseInput(scene, setLightsInput, raw)
  if (!parsed.ok) return parsed.result
  const lights: SceneLight[] = parsed.data.lights.map((l, i) => ({
    id: l.id ?? `light_${i + 1}`,
    type: l.type,
    intensity: l.intensity,
    color: l.color,
    ...(l.position ? { position: l.position } : {}),
  }))
  return commit(scene, { ...scene, lights })
}

export function renameScene(scene: Scene, raw: unknown): MutationResult {
  const parsed = parseInput(scene, renameSceneInput, raw)
  if (!parsed.ok) return parsed.result
  return commit(scene, { ...scene, meta: { ...scene.meta, title: parsed.data.title } })
}

export { materialSchema }
