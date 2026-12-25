import { useEffect, useState } from 'react'
import { DEFAULT_LLM, PRESETS, type LlmConfig } from '@shared/protocol'
import { testConnection } from '../lib/api'
import { Icon } from './Icon'

type TestResult = Awaited<ReturnType<typeof testConnection>> | null

export function SettingsPanel({
  open,
  config,
  onClose,
  onSave,
}: {
  open: boolean
  config: LlmConfig
  onClose: () => void
  onSave: (config: LlmConfig) => void
}) {
  const [draft, setDraft] = useState<LlmConfig>(config)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<TestResult>(null)

  useEffect(() => {
    if (open) {
      setDraft(config)
      setTestResult(null)
      setShowKey(false)
    }
  }, [open, config])

  if (!open) return null

  const set = <K extends keyof LlmConfig>(key: K, value: LlmConfig[K]) =>
    setDraft((d) => ({ ...d, [key]: value }))

  const runTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const result = await testConnection(draft)
      setTestResult(result)
    } catch (error) {
      setTestResult({ ok: false, error: error instanceof Error ? error.message : String(error), ms: 0 })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel settings-panel" role="dialog" aria-label="Model settings">
        <div className="panel-head">
          <div>
            <span className="panel-kicker">CONFIGURATION</span>
            <h2>Model access</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close settings">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="panel-body">
          <div className="field">
            <label>Provider presets</label>
            <div className="preset-row">
              {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((key) => {
                const preset = PRESETS[key]
                const active = draft.baseUrl === preset.baseUrl
                return (
                  <button
                    key={key}
                    className={`preset ${active ? 'active' : ''}`}
                    onClick={() => {
                      set('baseUrl', preset.baseUrl)
                      set('model', preset.model)
                    }}
                    type="button"
                  >
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="field">
            <label htmlFor="baseUrl">Base URL</label>
            <input
              id="baseUrl"
              className="input"
              value={draft.baseUrl}
              onChange={(e) => set('baseUrl', e.target.value)}
              spellCheck={false}
              placeholder="https://api.particle.ai/v1"
            />
            <span className="field-hint">OpenAI-compatible /chat/completions endpoint.</span>
          </div>

          <div className="field">
            <label htmlFor="apiKey">API key</label>
            <div className="input-row">
              <input
                id="apiKey"
                className="input"
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => set('apiKey', e.target.value)}
                spellCheck={false}
                placeholder="sk-… (leave empty for local runtimes)"
              />
              <button className="mini-btn" type="button" onClick={() => setShowKey((s) => !s)}>
                {showKey ? 'Hide' : 'Show'}
              </button>
            </div>
            <span className="field-hint">
              Stored in localStorage. Sent per request in the <code>x-llm-config</code> header. Never written to the repo.
            </span>
          </div>

          <div className="field">
            <label htmlFor="model">Model</label>
            <input
              id="model"
              className="input"
              value={draft.model}
              onChange={(e) => set('model', e.target.value)}
              spellCheck={false}
              placeholder={DEFAULT_LLM.model}
            />
          </div>

          <div className="field">
            <label htmlFor="temp">
              Temperature <span className="value-pill">{draft.temperature.toFixed(2)}</span>
            </label>
            <input
              id="temp"
              className="slider"
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={draft.temperature}
              onChange={(e) => set('temperature', Number(e.target.value))}
            />
            <div className="slider-scale">
              <span>precise</span>
              <span>loose</span>
            </div>
          </div>

          <div className="test-block">
            <button className="secondary-btn" onClick={runTest} disabled={testing}>
              {testing ? <span className="spinner dark" /> : <Icon name="spark" size={15} />}
              {testing ? 'Calling the model…' : 'Test connection'}
            </button>
            {testResult && (
              <div className={`test-result ${testResult.ok ? 'ok' : 'bad'}`}>
                <div className="test-result-head">
                  <Icon name={testResult.ok ? 'check' : 'close'} size={14} />
                  <span>
                    {testResult.ok ? 'connected' : 'failed'}
                    {testResult.status ? ` · HTTP ${testResult.status}` : ''} · {testResult.ms}ms
                  </span>
                </div>
                <p>
                  {testResult.ok
                    ? `${testResult.model ?? draft.model} replied "${testResult.reply ?? ''}"`
                    : testResult.error}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="panel-foot">
          <button className="ghost-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="solid-btn" onClick={() => onSave(draft)}>
            Save settings
          </button>
        </div>
      </div>
    </div>
  )
}

export function ShareModal({
  open,
  url,
  sceneTitle,
  objectCount,
  shared,
  onClose,
  onRemix,
}: {
  open: boolean
  url: string
  sceneTitle: string
  objectCount: number
  shared: boolean
  onClose: () => void
  onRemix: () => void
}) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!open) setCopied(false)
  }, [open])
  if (!open) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel share-panel" role="dialog" aria-label="Share scene">
        <div className="panel-head">
          <div>
            <span className="panel-kicker">SCENE URL</span>
            <h2>Share “{sceneTitle}”</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close share dialog">
            <Icon name="close" size={18} />
          </button>
        </div>
        <div className="panel-body">
          <p className="share-copy">
            The whole scene graph — camera, lights, fog and every object — compressed with LZ-string into the URL. No
            server render, no model call.
          </p>
          <div className="share-url-box">
            <textarea className="share-url" data-testid="share-url" readOnly value={url} rows={4} onFocus={(e) => e.currentTarget.select()} />
            <button className={`solid-btn copy-btn ${copied ? 'copied' : ''}`} onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={15} />
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <div className="share-stats">
            <span>
              <b>{objectCount}</b> objects
            </span>
            <span>
              <b>{url.length}</b> chars
            </span>
            <span>
              <b>{encodeURIComponent(url).length > 8000 ? 'long' : 'short'}</b> URL
            </span>
          </div>
          <div className="share-actions">
            {shared ? (
              <button className="secondary-btn" onClick={onRemix}>
                <Icon name="spark" size={15} />
                Remix with a fresh agent
              </button>
            ) : (
              <span className="field-hint">Opening this URL renders the identical scene. Anyone can remix it.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
