import type { Scene } from '@shared/scene'
import { Icon } from './Icon'

export type AppState = 'empty' | 'building' | 'editing' | 'exporting' | 'error'

export function TopBar({
  scene,
  objectCount,
  opCount,
  elapsed,
  state,
  model,
  importedCount,
  exporting,
  onExport,
  onImport,
  onShare,
  onSettings,
  onNew,
}: {
  scene: Scene
  objectCount: number
  opCount: number
  elapsed: number
  state: AppState
  model: string
  importedCount: number | null
  exporting: boolean
  onExport: () => void
  onImport: () => void
  onShare: () => void
  onSettings: () => void
  onNew: () => void
}) {
  const label =
    state === 'building'
      ? 'building'
      : state === 'editing'
        ? 'live'
        : state === 'exporting'
          ? 'exporting'
          : state === 'error'
            ? 'error'
            : 'idle'

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark">
          <Icon name="cube" size={18} />
        </span>
        <span className="brand-name">blockforge</span>
        <span className="brand-day">day 356</span>
      </div>

      <div className="topbar-mid">
        <div className="scene-title" title={scene.meta.title}>
          {scene.meta.title}
        </div>
        <div className="stats">
          <span className={`status status-${label}`}>
            <i />
            {label}
          </span>
          <span className="stat" data-stat="objects">
            <b>{importedCount ?? objectCount}</b> {importedCount !== null ? 'glb objects' : 'objects'}
          </span>
          <span className="stat" data-stat="ops">
            <b>{opCount}</b> ops
          </span>
          <span className="stat" data-stat="elapsed">
            <b>{elapsed.toFixed(1)}</b>s
          </span>
          <span className="stat model" title={model}>
            {model}
          </span>
        </div>
      </div>

      <div className="topbar-actions">
        <button className="ghost-btn" onClick={onNew} title="Start a new empty scene">
          <Icon name="plus" size={15} />
          <span>New</span>
        </button>
        <button className="ghost-btn" onClick={onImport} title="Re-import an exported GLB">
          <Icon name="upload" size={15} />
          <span>Import</span>
        </button>
        <button className="ghost-btn" onClick={onExport} disabled={exporting || objectCount === 0 || importedCount !== null} title="Export the live scene as GLB">
          <Icon name="download" size={15} />
          <span>{exporting ? 'Exporting…' : 'Export GLB'}</span>
        </button>
        <button className="solid-btn" onClick={onShare} title="Compress the scene into the URL">
          <Icon name="share" size={15} />
          <span>Share</span>
        </button>
        <button className="icon-btn" onClick={onSettings} title="Model settings">
          <Icon name="gear" size={17} />
        </button>
      </div>
    </header>
  )
}
