import LZString from 'lz-string'
import { sceneSchema, type Scene } from '@shared/scene'

export const SHARE_PREFIX = '#s='

export function encodeScene(scene: Scene): string {
  return LZString.compressToEncodedURIComponent(JSON.stringify(scene))
}

export function sceneFromHash(hash: string): Scene | null {
  if (!hash.startsWith('#s=')) return null
  try {
    const json = LZString.decompressFromEncodedURIComponent(hash.slice(3))
    if (!json) return null
    const parsed = sceneSchema.safeParse(JSON.parse(json))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function buildShareUrl(scene: Scene, base = window.location.href.split('#')[0]): string {
  return `${base}${SHARE_PREFIX}${encodeScene(scene)}`
}
