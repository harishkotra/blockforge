import { useEffect, useMemo, useRef } from 'react'
import type { Scene } from '@shared/scene'
import type { ToolOp } from '@shared/protocol'

function accentFor(op: ToolOp): 'add' | 'edit' | 'reject' | 'meta' {
  if (!op.ok) return 'reject'
  if (op.tool === 'add_object') return 'add'
  if (op.tool === 'update_object' || op.tool === 'remove_object') return 'edit'
  return 'meta'
}

function summarize(op: ToolOp, scene: Scene): string {
  const args = op.args as Record<string, any>
  const nameOf = (id?: string) => {
    if (!id) return '?'
    return scene.objects.find((o) => o.id === id)?.name ?? id
  }
  switch (op.tool) {
    case 'add_object': {
      const scale = args.scale ?? [1, 1, 1]
      return `add ${args.name} · ${args.primitive} · ${scale[1]}u tall`
    }
    case 'update_object': {
      const keys = Object.keys(args.patch ?? {}).join('+')
      return `update ${nameOf(args.id)} · ${keys || 'no-op'}`
    }
    case 'remove_object':
      return `remove ${nameOf(args.id)}`
    case 'set_environment':
      return `environment → ${args.environment}`
    case 'set_camera':
      return `camera · fov ${args.fov ?? scene.camera.fov}°`
    case 'set_lights':
      return `lights → ${args.lights?.length ?? 0}`
    case 'rename_scene':
      return `title → "${args.title}"`
    case 'finish':
      return `finish · ${args.why}`
    default:
      return op.tool
  }
}

export function OpRail({
  ops,
  scene,
  streaming,
  narration,
  error,
  state,
  onDismissError,
}: {
  ops: ToolOp[]
  scene: Scene
  streaming: boolean
  narration: string
  error: string | null
  state: string
  onDismissError: () => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [ops.length, narration])

  const rejected = useMemo(() => ops.filter((o) => !o.ok).length, [ops])
  const lastNarration = narration.trim()

  return (
    <aside className="rail">
      <div className="rail-head">
        <div>
          <span className="rail-kicker">OP LOG</span>
          <span className="rail-count">{ops.length}</span>
        </div>
        <div className="rail-sub">
          {rejected > 0 && <span className="reject-badge">{rejected} rejected</span>}
          {streaming && <span className="streaming-dot">streaming</span>}
        </div>
      </div>

      <div className="rail-list" ref={listRef}>
        {ops.length === 0 && (
          <div className="rail-empty">
            <div className="rail-empty-mark">
              <span />
              <span />
              <span />
            </div>
            <p>No ops yet.</p>
            <p className="dim">
              {state === 'empty'
                ? 'Send a prompt. Every validated scene mutation lands here, one card at a time.'
                : 'Waiting for the next edit.'}
            </p>
          </div>
        )}

        {ops.map((op) => {
          const accent = accentFor(op)
          return (
            <div key={op.seq} className={`op-card accent-${accent}`}>
              <div className="op-top">
                <span className="op-seq">{String(op.seq).padStart(2, '0')}</span>
                <span className="op-tool">{op.tool}</span>
                <span className="op-ms">{op.durationMs}ms</span>
              </div>
              <div className="op-summary">{summarize(op, scene)}</div>
              {!op.ok && (
                <div className="op-error">
                  <span className="op-error-path">{op.path}</span>
                  <span>{op.error}</span>
                </div>
              )}
            </div>
          )
        })}

        {streaming && (
          <div className="op-pending">
            <i />
            <span>listening to the model…</span>
          </div>
        )}
      </div>

      <div className="rail-foot">
        {error ? (
          <div className="rail-error">
            <div className="rail-error-head">
              <span>AGENT ERROR</span>
              <button onClick={onDismissError} aria-label="Dismiss error">
                ×
              </button>
            </div>
            <p>{error}</p>
          </div>
        ) : (
          <div className={`narration ${lastNarration ? 'has-text' : ''}`}>
            <span className="narration-kicker">AGENT</span>
            <p>{lastNarration || (streaming ? 'thinking…' : 'narrates each step as it builds.')}</p>
          </div>
        )}
        <div className="rail-hint">
          <span>{scene.meta.environment}</span>
          <span>{scene.meta.palette.length} palette</span>
          <span>{scene.lights.length} lights</span>
          <span>{scene.fog ? 'fog on' : 'no fog'}</span>
        </div>
      </div>
    </aside>
  )
}
