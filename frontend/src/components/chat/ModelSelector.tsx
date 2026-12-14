/**
 * Compact embedding / LLM selectors shown above the chat input
 */
import { useEffect } from 'react'
import { useSettingsStore } from '@/stores/settingsStore'

const cls = 'h-7 px-2 rounded-md border border-input bg-background text-xs focus:outline-none focus:ring-2 focus:ring-ring'

export function ModelSelector() {
  const { embeddingModel, llmModel, models, loadModels, setEmbeddingModel, setLlmModel } = useSettingsStore()

  useEffect(() => { if (!models) loadModels() }, [models, loadModels])

  if (!models) return null

  return (
    <div className="max-w-4xl mx-auto mb-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
      <label className="flex items-center gap-1">
        Embedding
        <select className={cls} value={embeddingModel} onChange={(e) => setEmbeddingModel(e.target.value)}>
          {models.embeddings.map((m) => (
            <option key={m.key} value={m.key} disabled={!m.configured}>
              {m.label}{m.configured ? '' : ' (chưa cấu hình)'}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1">
        LLM
        <select className={cls} value={llmModel} onChange={(e) => setLlmModel(e.target.value)}>
          {models.llms.map((m) => (
            <option key={m.key} value={m.key} disabled={!m.configured}>
              {m.label}{m.configured ? '' : ' (chưa cấu hình)'}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
