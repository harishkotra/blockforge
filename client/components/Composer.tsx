import { useEffect, useRef, useState } from 'react'
import { EXAMPLE_PROMPTS } from '@shared/protocol'
import { Icon } from './Icon'

export function Landing({
  onExample,
  disabled,
}: {
  onExample: (prompt: string) => void
  disabled: boolean
}) {
  return (
    <div className="landing">
      <div className="landing-kicker">AGENT-BUILT 3D · LIVE SCENE GRAPH</div>
      <h1>
        Say it.
        <br />
        Watch it build.
      </h1>
      <p className="landing-sub">
        One object at a time, validated and streamed into a live scene.
        <br />
        Then keep talking — every edit animates in place.
      </p>
      <div className="examples">
        {EXAMPLE_PROMPTS.map((prompt, i) => (
          <button key={prompt} className="example" onClick={() => onExample(prompt)} disabled={disabled}>
            <span className="example-key">{String.fromCharCode(97 + i)}</span>
            <span>{prompt}</span>
            <Icon name="send" size={13} />
          </button>
        ))}
      </div>
    </div>
  )
}

export function Composer({
  value,
  onChange,
  onSend,
  streaming,
  shared,
  onRemix,
  canCritique,
  onCritique,
  critiqueBusy,
}: {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  streaming: boolean
  shared: boolean
  onRemix: () => void
  canCritique: boolean
  onCritique: () => void
  critiqueBusy: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.min(el.scrollHeight, 104)}px`
  }, [value])

  return (
    <div className={`composer ${focused ? 'is-focused' : ''} ${shared ? 'is-shared' : ''}`}>
      {shared ? (
        <div className="shared-cta">
          <div>
            <span className="shared-tag">SHARED SCENE</span>
            <p>This link renders the scene with no model call. Remix to attach a fresh agent.</p>
          </div>
          <button className="solid-btn remix" onClick={onRemix}>
            <Icon name="spark" size={15} />
            Remix this scene
          </button>
        </div>
      ) : (
        <>
          <textarea
            ref={ref}
            className="composer-input"
            rows={1}
            placeholder={streaming ? 'Building…' : 'Make the tower taller. Add fog. Warmer light.'}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                onSend()
              }
            }}
            disabled={streaming}
          />
          <div className="composer-actions">
            <div className="composer-left">
              <button
                className="critique-btn"
                onClick={onCritique}
                disabled={!canCritique || streaming || critiqueBusy}
                title="Send the scene and a render description to the model for 3 concrete improvements"
              >
                <Icon name="spark" size={14} />
                {critiqueBusy ? 'Critiquing…' : 'Critique'}
              </button>
              <span className="composer-hint">
                {streaming ? 'agent working' : 'build mode · ⏎ to send'}
              </span>
            </div>
            <button className="send-btn" onClick={onSend} disabled={streaming || !value.trim()} aria-label="Send">
              {streaming ? <span className="spinner" /> : <Icon name="send" size={17} />}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
