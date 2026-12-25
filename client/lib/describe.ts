import { ENV_PRESETS, type Scene } from '@shared/scene'

export type SceneBBox = {
  min: [number, number, number]
  max: [number, number, number]
  center: [number, number, number]
  radius: number
}

/**
 * A text "screenshot description" of the current render, sent with critique
 * requests. It describes what is actually in the live canvas, not a regenerated
 * version of it.
 */
export function describeScene(scene: Scene): string {
  const counts = new Map<string, number>()
  for (const o of scene.objects) counts.set(o.primitive, (counts.get(o.primitive) ?? 0) + 1)
  const primitives = [...counts.entries()].map(([k, v]) => `${v} ${k}`).join(', ')
  const names = scene.objects.map((o) => o.name).join(', ')
  const preset = ENV_PRESETS[scene.meta.environment]
  const lit = scene.lights
    .map((l) => `${l.type} ${l.color} @${l.intensity}${l.position ? ` [${l.position.join(',')}]` : ''}`)
    .join('; ')
  const bbox = approximateBounds(scene)
  return [
    `Canvas: perspective, fov ${scene.camera.fov}°, camera at [${scene.camera.position.join(', ')}] looking at [${scene.camera.target.join(', ')}].`,
    `Environment: ${scene.meta.environment}. Palette: ${scene.meta.palette.join(' ')}. Fog: ${
      scene.fog ? `${scene.fog.color} ${scene.fog.near}–${scene.fog.far}` : 'none'
    }. Background gradient top to bottom: ${preset.sky.join(' → ')}.`,
    `Lighting: ${lit || 'none'}.`,
    `Object count: ${scene.objects.length}. Shapes: ${primitives || 'none'}.`,
    `Occupied volume: center [${bbox.center.map((n) => n.toFixed(1)).join(', ')}], radius ${bbox.radius.toFixed(1)} units.`,
    `Named objects in scene order: ${names || 'none'}.`,
    `Read of the frame: ${readout(scene)}`,
  ].join('\n')
}

function readout(scene: Scene): string {
  if (!scene.objects.length) return 'the scene is empty; the grid is the only thing visible.'
  const primitives = new Set(scene.objects.map((o) => o.primitive))
  const parts: string[] = []
  if (scene.objects.length < 4) parts.push('sparse — the frame reads mostly as empty ground')
  if (scene.objects.length > 30) parts.push('dense — silhouettes compete for attention')
  if (!scene.objects.some((o) => o.material.emissive)) parts.push('no emissive accents, so nothing glows')
  if (primitives.size < 3) parts.push('only a few shape families, which flattens variety')
  if (scene.objects.every((o) => o.material.metalness === 0)) parts.push('all materials are matte')
  if (!parts.length) parts.push('a readable low-poly composition with a clear silhouette')
  return parts.join('; ') + '.'
}

/** Approximate world bounds using parent offsets (translation only). */
export function approximateBounds(scene: Scene): SceneBBox {
  if (!scene.objects.length) {
    return { min: [-1, 0, -1], max: [1, 1, 1], center: [0, 0.5, 0], radius: 4 }
  }
  const byId = new Map(scene.objects.map((o) => [o.id, o]))
  const world = new Map<string, [number, number, number]>()
  const resolve = (id: string, seen = new Set<string>()): [number, number, number] => {
    if (world.has(id)) return world.get(id)!
    const o = byId.get(id)!
    let base: [number, number, number] = [0, 0, 0]
    if (o.parent && byId.has(o.parent) && !seen.has(o.parent)) {
      seen.add(id)
      base = resolve(o.parent, seen)
    }
    const w: [number, number, number] = [base[0] + o.position[0], base[1] + o.position[1], base[2] + o.position[2]]
    world.set(id, w)
    return w
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  for (const o of scene.objects) {
    const p = resolve(o.id)
    const hx = (o.scale[0] / 2) * (o.primitive === 'plane' ? 2 : 1)
    const hy = (o.scale[1] / 2) * (o.primitive === 'plane' ? 0.02 : o.primitive === 'capsule' ? 1.1 : 1)
    const hz = (o.scale[2] / 2) * (o.primitive === 'plane' ? 2 : 1)
    min[0] = Math.min(min[0], p[0] - hx)
    min[1] = Math.min(min[1], p[1] - hy)
    min[2] = Math.min(min[2], p[2] - hz)
    max[0] = Math.max(max[0], p[0] + hx)
    max[1] = Math.max(max[1], p[1] + hy)
    max[2] = Math.max(max[2], p[2] + hz)
  }
  const center: [number, number, number] = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]
  const radius =
    Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 2) * 0.62
  return { min, max, center, radius }
}
