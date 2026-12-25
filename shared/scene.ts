import { z } from 'zod'

/**
 * The scene graph is the contract. This file is imported by the agent tools,
 * the server store, and the renderer. Nothing reaches the renderer without
 * passing through sceneSchema.
 */

export const LIMITS = {
  maxObjects: 120,
  maxDepth: 3,
  maxLights: 4,
  coordMin: -40,
  coordMax: 40,
  scaleMin: 0.05,
  scaleMax: 20,
} as const

export const ENVIRONMENTS = ['beach', 'storm', 'night', 'studio'] as const
export const PRIMITIVES = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'capsule'] as const
export const LIGHT_TYPES = ['directional', 'ambient', 'point'] as const

const coord = z
  .number()
  .min(LIMITS.coordMin, `coordinate must be >= ${LIMITS.coordMin}`)
  .max(LIMITS.coordMax, `coordinate must be <= ${LIMITS.coordMax}`)

const scal = z
  .number()
  .min(LIMITS.scaleMin, `scale must be >= ${LIMITS.scaleMin}`)
  .max(LIMITS.scaleMax, `scale must be <= ${LIMITS.scaleMax}`)

export const vec3 = z.tuple([coord, coord, coord])
export const scaleVec3 = z.tuple([scal, scal, scal])
export const rotationVec3 = z.tuple([z.number(), z.number(), z.number()])
export const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'color must be a 6-digit hex string like "#F2B544"')

export const materialSchema = z.object({
  color: hexColor,
  roughness: z.number().min(0).max(1),
  metalness: z.number().min(0).max(1),
  emissive: hexColor.optional(),
  opacity: z.number().min(0.05).max(1).optional(),
})

export const objectSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(64),
  parent: z.string().min(1).max(64).nullable(),
  primitive: z.enum(PRIMITIVES),
  position: vec3,
  rotation: rotationVec3,
  scale: scaleVec3,
  material: materialSchema,
})

export const lightSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(LIGHT_TYPES),
  intensity: z.number().min(0).max(12),
  color: hexColor,
  position: vec3.optional(),
})

export const cameraSchema = z.object({
  position: vec3,
  target: vec3,
  fov: z.number().min(10).max(110),
})

export const fogSchema = z.object({
  color: hexColor,
  near: z.number().min(0).max(200),
  far: z.number().min(0).max(400),
})

export const metaSchema = z.object({
  title: z.string().min(1).max(80),
  palette: z.array(hexColor).min(1).max(8),
  environment: z.enum(ENVIRONMENTS),
})

export const sceneSchema = z
  .object({
    meta: metaSchema,
    camera: cameraSchema,
    lights: z.array(lightSchema).max(LIMITS.maxLights, `at most ${LIMITS.maxLights} lights`),
    objects: z.array(objectSchema).max(LIMITS.maxObjects, `at most ${LIMITS.maxObjects} objects`),
    fog: fogSchema.nullable(),
  })
  .superRefine((scene, ctx) => {
    const byId = new Map(scene.objects.map((o) => [o.id, o]))
    const ids = new Set<string>()
    for (let i = 0; i < scene.objects.length; i++) {
      const o = scene.objects[i]
      if (ids.has(o.id)) {
        ctx.addIssue({ code: 'custom', path: ['objects', i, 'id'], message: `duplicate object id "${o.id}"` })
      }
      ids.add(o.id)
      if (o.parent !== null && !byId.has(o.parent)) {
        ctx.addIssue({
          code: 'custom',
          path: ['objects', i, 'parent'],
          message: `parent "${o.parent}" does not exist`,
        })
      }
    }
    // depth: roots are 0, a root's child is 1, max allowed depth is 3
    for (let i = 0; i < scene.objects.length; i++) {
      let d = 0
      let cur = scene.objects[i]
      const seen = new Set<string>([cur.id])
      while (cur.parent !== null) {
        const parent = byId.get(cur.parent)
        if (!parent) break
        if (seen.has(parent.id)) {
          ctx.addIssue({ code: 'custom', path: ['objects', i, 'parent'], message: 'parent chain contains a cycle' })
          break
        }
        seen.add(parent.id)
        d++
        if (d > LIMITS.maxDepth) {
          ctx.addIssue({
            code: 'custom',
            path: ['objects', i, 'parent'],
            message: `object depth exceeds max depth ${LIMITS.maxDepth}`,
          })
          break
        }
        cur = parent
      }
    }
  })

export type Scene = z.infer<typeof sceneSchema>
export type SceneObject = z.infer<typeof objectSchema>
export type Material = z.infer<typeof materialSchema>
export type SceneLight = z.infer<typeof lightSchema>
export type Environment = (typeof ENVIRONMENTS)[number]
export type Primitive = (typeof PRIMITIVES)[number]

export function emptyScene(title = 'untitled scene'): Scene {
  return {
    meta: { title, palette: ENV_PRESETS.studio.palette, environment: 'studio' },
    camera: { position: [12, 8, 14], target: [0, 1.5, 0], fov: 42 },
    lights: ENV_PRESETS.studio.lights,
    objects: [],
    fog: null,
  }
}

/** Format a zod issue the way the agent needs it: path + message, verbatim. */
export function zodIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({
    path: issue.path.length ? issue.path.join('.') : '(root)',
    message: issue.message,
  }))
}

type EnvPreset = {
  label: string
  palette: string[]
  fog: Scene['fog']
  lights: SceneLight[]
  sky: [string, string, string]
  ground: string
}

export const ENV_PRESETS: Record<Environment, EnvPreset> = {
  beach: {
    label: 'beach',
    palette: ['#2E86AB', '#F2D5A3', '#E8B04B', '#6FA8A0', '#3D5A5B'],
    fog: { color: '#C9D9CC', near: 18, far: 95 },
    sky: ['#141B22', '#24333C', '#3F5560'],
    ground: '#20282A',
    lights: [
      { id: 'key', type: 'directional', intensity: 2.1, color: '#FFE7B8', position: [9, 14, 7] },
      { id: 'rim', type: 'directional', intensity: 0.8, color: '#8FD3D0', position: [-8, 6, -9] },
      { id: 'fill', type: 'ambient', intensity: 0.35, color: '#A9C4CE' },
    ],
  },
  storm: {
    label: 'storm',
    palette: ['#4B5A66', '#8896A0', '#C7B08A', '#E0B44C', '#2B3540'],
    fog: { color: '#4A5866', near: 10, far: 62 },
    sky: ['#070A0E', '#111A24', '#26323D'],
    ground: '#151C22',
    lights: [
      { id: 'key', type: 'directional', intensity: 1.35, color: '#B9CBD8', position: [7, 16, 5] },
      { id: 'rim', type: 'directional', intensity: 0.9, color: '#6FB6D8', position: [-10, 7, -8] },
      { id: 'fill', type: 'ambient', intensity: 0.22, color: '#7A8B9A' },
    ],
  },
  night: {
    label: 'night',
    palette: ['#1B2A45', '#2E4A6B', '#F2B544', '#E8E3D3', '#0E1520'],
    fog: { color: '#101A28', near: 14, far: 80 },
    sky: ['#05070B', '#0B111C', '#1A2434'],
    ground: '#10151C',
    lights: [
      { id: 'key', type: 'directional', intensity: 0.65, color: '#7FA8D8', position: [6, 14, -6] },
      { id: 'rim', type: 'point', intensity: 3.2, color: '#F2B544', position: [-3, 5, 4] },
      { id: 'fill', type: 'ambient', intensity: 0.16, color: '#4C6B94' },
    ],
  },
  studio: {
    label: 'studio',
    palette: ['#D8DEE6', '#9AA6B2', '#F2B544', '#5B6B7C', '#2A3340'],
    fog: null,
    sky: ['#0A0D11', '#12171D', '#1B222A'],
    ground: '#171C22',
    lights: [
      { id: 'key', type: 'directional', intensity: 2.4, color: '#FFF2DC', position: [8, 15, 8] },
      { id: 'rim', type: 'directional', intensity: 1.1, color: '#9BC3E8', position: [-9, 7, -8] },
      { id: 'fill', type: 'ambient', intensity: 0.4, color: '#C9D2DC' },
    ],
  },
}

/** Approximate unit half-extents per primitive, used for bounding boxes. */
export const PRIMITIVE_HALF: Record<Primitive, [number, number, number]> = {
  box: [0.5, 0.5, 0.5],
  sphere: [0.5, 0.5, 0.5],
  cylinder: [0.5, 0.5, 0.5],
  cone: [0.5, 0.5, 0.5],
  torus: [0.6, 0.6, 0.25],
  plane: [1, 0.02, 1],
  capsule: [0.35, 0.5, 0.35],
}
