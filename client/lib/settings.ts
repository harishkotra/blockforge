import { DEFAULT_LLM, type LlmConfig } from '@shared/protocol'

const KEY = 'blockforge.llm.v1'

export function loadSettings(): LlmConfig {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_LLM }
    const parsed = JSON.parse(raw) as Partial<LlmConfig>
    return {
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : DEFAULT_LLM.baseUrl,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: typeof parsed.model === 'string' ? parsed.model : DEFAULT_LLM.model,
      temperature:
        typeof parsed.temperature === 'number' && parsed.temperature >= 0 && parsed.temperature <= 2
          ? parsed.temperature
          : DEFAULT_LLM.temperature,
    }
  } catch {
    return { ...DEFAULT_LLM }
  }
}

export function saveSettings(config: LlmConfig): void {
  localStorage.setItem(KEY, JSON.stringify(config))
}

export function clearApiKey(): void {
  const current = loadSettings()
  saveSettings({ ...current, apiKey: '' })
}
