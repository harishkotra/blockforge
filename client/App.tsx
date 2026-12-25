import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { ENV_PRESETS, emptyScene, type Scene } from '@shared/scene'
import type { LlmConfig, StreamEvent, ToolOp } from '@shared/protocol'
import { SceneCanvas } from './scene/SceneCanvas'
import { TopBar, type AppState } from './components/TopBar'
import { OpRail } from './components/OpRail'
import { Composer, Landing } from './components/Composer'
import { SettingsPanel, ShareModal } from './components/Panels'
import { Icon } from './components/Icon'
import { loadSettings, saveSettings } from './lib/settings'
import { createSession, streamMessage } from './lib/api'
import { buildShareUrl, sceneFromHash } from './lib/share'
import { describeScene } from './lib/describe'

function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'blockforge-scene'
}

type Imported = { group: THREE.Group; count: number; name: string }

export default function App() {
  const hashScene = useMemo(() => sceneFromHash(window.location.hash), [])
  const [scene, setScene] = useState<Scene>(() => hashScene ?? emptyScene())
  const [shared, setShared] = useState(!!hashScene)
  const [ops, setOps] = useState<ToolOp[]>([])
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [critiqueBusy, setCritiqueBusy] = useState(false)
  const [narration, setNarration] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [settings, setSettings] = useState<LlmConfig>(loadSettings)
  const [settingsOpen, setSettingsOpen] = useState(
    () => !loadSettings().apiKey && !window.location.hash.startsWith('#s='),
  )
  const [shareOpen, setShareOpen] = useState(false)
  const [shareUrl, setShareUrl] = useState('')
  const [topDown, setTopDown] = useState(false)
  const [wireframe, setWireframe] = useState(false)
  const [lastTool, setLastTool] = useState<string | undefined>(undefined)
  const [frameNonce, setFrameNonce] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [imported, setImported] = useState<Imported | null>(null)
  const [importedVersion, setImportedVersion] = useState(0)
  const [toast, setToast] = useState<string | null>(null)

  const worldRef = useRef<THREE.Group | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const startedAtRef = useRef<number | null>(null)
  const sessionRef = useRef<string | null>(null)

  useEffect(() => {
    sessionRef.current = sessionId
  }, [sessionId])

  useEffect(() => {
    // Read-only hook used by the verification scripts in scripts/.
    ;(window as unknown as { __blockforge?: unknown }).__blockforge = {
      scene,
      ops,
      sessionId,
      shared,
      streaming,
      importedCount: imported?.count ?? null,
      elapsed,
    }
  }, [scene, ops, sessionId, shared, streaming, imported, elapsed])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(null), 4200)
    return () => window.clearTimeout(id)
  }, [toast])

  useEffect(() => {
    if (startedAt === null) return
    const tick = () => setElapsed((Date.now() - startedAt) / 1000)
    tick()
    if (!streaming) return
    const id = window.setInterval(tick, 200)
    return () => window.clearInterval(id)
  }, [startedAt, streaming])

  const appState: AppState = error
    ? 'error'
    : exporting
      ? 'exporting'
      : streaming
        ? 'building'
        : ops.length
          ? 'editing'
          : 'empty'

  const preset = ENV_PRESETS[scene.meta.environment] ?? ENV_PRESETS.studio

  const handleEvent = useCallback((event: StreamEvent) => {
    switch (event.type) {
      case 'hello':
        setScene(event.scene)
        break
      case 'op':
        setOps((prev) => [...prev, event.op])
        setScene(event.scene)
        setLastTool(event.op.tool)
        break
      case 'narration':
        setNarration(event.text)
        break
      case 'error':
        setError(event.message)
        break
      case 'done':
        setStreaming(false)
        setCritiqueBusy(false)
        if (startedAtRef.current) setElapsed((Date.now() - startedAtRef.current) / 1000)
        break
    }
  }, [])

  const runRequest = useCallback(
    async (text: string, mode: 'build' | 'critique', retried = false): Promise<void> => {
      setError(null)
      setNarration('')
      setStreaming(true)

      let sid = sessionRef.current
      if (!sid) {
        try {
          const created = await createSession(scene)
          sid = created.sessionId
          sessionRef.current = sid
          setSessionId(sid)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
          setStreaming(false)
          setCritiqueBusy(false)
          return
        }
      }

      try {
        await streamMessage({
          sessionId: sid,
          config: settings,
          message: text,
          mode,
          critiqueDescription: mode === 'critique' ? describeScene(scene) : undefined,
          handlers: { onEvent: handleEvent },
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (!retried && /session not found/i.test(message)) {
          sessionRef.current = null
          setSessionId(null)
          return runRequest(text, mode, true)
        }
        setError(message)
        setStreaming(false)
        setCritiqueBusy(false)
        return
      }
      setStreaming(false)
      setCritiqueBusy(false)
    },
    [handleEvent, scene, settings],
  )

  const startRun = useCallback(
    (text: string, mode: 'build' | 'critique' = 'build') => {
      if (shared) {
        setToast('Remix this shared scene first to attach an agent.')
        return
      }
      if (startedAtRef.current === null) {
        const now = Date.now()
        startedAtRef.current = now
        setStartedAt(now)
      }
      if (mode === 'critique') setCritiqueBusy(true)
      void runRequest(text, mode)
    },
    [runRequest, shared],
  )

  const send = useCallback(() => {
    const text = input.trim()
    if (!text || streaming) return
    setInput('')
    startRun(text, 'build')
  }, [input, streaming, startRun])

  const critique = useCallback(() => {
    if (streaming || shared) return
    startRun('Critique this scene and apply three concrete improvements.', 'critique')
  }, [streaming, shared, startRun])

  const sendExample = useCallback(
    (prompt: string) => {
      if (streaming || shared) return
      setInput('')
      startRun(prompt, 'build')
    },
    [streaming, shared, startRun],
  )

  const newScene = useCallback(() => {
    if (streaming) return
    setScene(emptyScene())
    setOps([])
    setSessionId(null)
    sessionRef.current = null
    setShared(false)
    setNarration('')
    setError(null)
    setStartedAt(null)
    startedAtRef.current = null
    setElapsed(0)
    setLastTool(undefined)
    setImported(null)
    setTopDown(false)
    setWireframe(false)
    window.history.replaceState(null, '', window.location.pathname)
  }, [streaming])

  const openShare = useCallback(() => {
    const url = buildShareUrl(scene)
    setShareUrl(url)
    setShareOpen(true)
    window.history.replaceState(null, '', url)
  }, [scene])

  const remix = useCallback(async () => {
    try {
      const created = await createSession(scene)
      sessionRef.current = created.sessionId
      setSessionId(created.sessionId)
      setShared(false)
      setShareOpen(false)
      setOps([])
      setStartedAt(null)
      startedAtRef.current = null
      setElapsed(0)
      setLastTool(undefined)
      window.history.replaceState(null, '', window.location.pathname)
      setToast(`Agent session attached — ${scene.objects.length} objects loaded from the shared link.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [scene])

  const exportGlb = useCallback(async () => {
    if (exporting || !worldRef.current) return
    setExporting(true)
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    try {
      const exporter = new GLTFExporter()
      const result = await exporter.parseAsync(worldRef.current, { binary: true })
      const buffer = result as ArrayBuffer
      const blob = new Blob([buffer], { type: 'model/gltf-binary' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${slugify(scene.meta.title)}.glb`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
      setToast(`Exported ${scene.objects.length} objects · ${(blob.size / 1024).toFixed(1)} KB · ${a.download}`)
    } catch (err) {
      setError(`GLB export failed: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setExporting(false)
    }
  }, [exporting, scene.meta.title, scene.objects.length])

  const handleFile = useCallback(
    async (file: File) => {
      const buffer = await file.arrayBuffer()
      const loader = new GLTFLoader()
      loader.parse(
        buffer,
        '',
        (gltf) => {
          let count = 0
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) count += 1
          })
          setImported({ group: gltf.scene, count, name: file.name })
          setImportedVersion((v) => v + 1)
          setToast(`Re-imported ${file.name}: ${count} meshes (live scene has ${scene.objects.length} objects).`)
        },
        (err) => {
          setError(`GLB import failed: ${err instanceof Error ? err.message : String(err)}`)
        },
      )
    },
    [scene.objects.length],
  )

  const dismissError = useCallback(() => setError(null), [])

  const resetView = useCallback(() => {
    setTopDown(false)
    setFrameNonce((n) => n + 1)
  }, [])

  return (
    <div className="app">
      <input
        ref={fileRef}
        type="file"
        accept=".glb,model/gltf-binary"
        className="hidden-input"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void handleFile(file)
        }}
      />
      <TopBar
        scene={scene}
        objectCount={scene.objects.length}
        opCount={ops.length}
        elapsed={elapsed}
        state={appState}
        model={settings.model}
        importedCount={imported?.count ?? null}
        exporting={exporting}
        onExport={exportGlb}
        onImport={() => fileRef.current?.click()}
        onShare={openShare}
        onSettings={() => setSettingsOpen(true)}
        onNew={newScene}
      />

      <div className="body">
        <OpRail
          ops={ops}
          scene={scene}
          streaming={streaming}
          narration={narration}
          error={error}
          state={appState}
          onDismissError={dismissError}
        />

        <main
          className="stage"
          style={{
            background: `radial-gradient(130% 95% at 50% 2%, ${preset.sky[2]} 0%, ${preset.sky[1]} 48%, ${preset.sky[0]} 100%)`,
          }}
        >
          <div className="stage-canvas">
            <SceneCanvas
              scene={scene}
              worldRef={worldRef}
              wireframe={wireframe}
              topDown={topDown}
              lastTool={lastTool}
              frameNonce={frameNonce}
              importedGroup={imported?.group ?? null}
              importedVersion={importedVersion}
            />
          </div>
          <div className="vignette" />

          {imported && (
            <div className="import-banner">
              <span className="import-tag">GLB RE-IMPORT</span>
              <span className="import-name">{imported.name}</span>
              <span className="import-count">{imported.count} meshes</span>
              <button
                className="mini-btn"
                onClick={() => {
                  setImported(null)
                  setFrameNonce((n) => n + 1)
                }}
              >
                Back to live scene
              </button>
            </div>
          )}

          {!imported && !shared && ops.length === 0 && !streaming && (
            <Landing onExample={sendExample} disabled={streaming} />
          )}

          <div className="view-controls">
            <button
              className={`view-btn ${topDown ? 'active' : ''}`}
              onClick={() => setTopDown((v) => !v)}
              title="Top-down view"
            >
              <Icon name="top" size={16} />
              <span>Top</span>
            </button>
            <button
              className={`view-btn ${wireframe ? 'active' : ''}`}
              onClick={() => setWireframe((v) => !v)}
              title="Wireframe — proves the geometry is real"
            >
              <Icon name="wire" size={16} />
              <span>Wire</span>
            </button>
            <button className="view-btn" onClick={resetView} title="Re-frame the whole scene">
              <Icon name="reset" size={16} />
              <span>Frame</span>
            </button>
          </div>

          <div className="stage-meta">
            <span className="stage-env">{scene.meta.environment}</span>
            <span>{scene.meta.palette.map((c) => (
              <i key={c} className="swatch" style={{ background: c }} />
            ))}</span>
          </div>

          <Composer
            value={input}
            onChange={setInput}
            onSend={send}
            streaming={streaming}
            shared={shared}
            onRemix={remix}
            canCritique={scene.objects.length > 0}
            onCritique={critique}
            critiqueBusy={critiqueBusy}
          />
        </main>
      </div>

      <SettingsPanel
        open={settingsOpen}
        config={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          setSettings(next)
          saveSettings(next)
          setSettingsOpen(false)
          setToast(`Saved ${next.model} @ ${next.baseUrl}`)
        }}
      />

      <ShareModal
        open={shareOpen}
        url={shareUrl}
        sceneTitle={scene.meta.title}
        objectCount={scene.objects.length}
        shared={shared}
        onClose={() => setShareOpen(false)}
        onRemix={remix}
      />

      {toast && (
        <div className="toast" role="status">
          <Icon name="check" size={14} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  )
}
