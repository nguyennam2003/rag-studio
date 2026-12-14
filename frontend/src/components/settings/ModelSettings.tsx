/**
 * Model settings view: embedding, LLM, top-k
 */
import { useEffect } from 'react'
import { useSettingsStore } from '@/stores/settingsStore'
import { ModelInfo } from '@/types'

const selectClass =
  'w-full h-9 px-3 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring'

function ModelSelect({
  label, value, items, onChange
}: { label: string; value: string; items: ModelInfo[]; onChange: (k: string) => void }) {
  return (
    <div className="space-y-1">
      <label className="text-sm font-medium">{label}</label>
      <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map((m) => (
          <option key={m.key} value={m.key} disabled={!m.configured}>
            {m.label}{m.configured ? '' : ' (chưa cấu hình)'}
          </option>
        ))}
      </select>
      <ul className="text-xs text-muted-foreground space-y-0.5">
        {items.map((m) => (
          <li key={m.key}>
            {m.label} — {m.model_id}{m.dimension ? ` · ${m.dimension} chiều` : ''} ·{' '}
            {m.configured ? 'đã cấu hình' : 'chưa cấu hình'}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ModelSettings() {
  const {
    embeddingModel, llmModel, topK, models, modelsError,
    loadModels, setEmbeddingModel, setLlmModel, setTopK
  } = useSettingsStore()

  useEffect(() => { loadModels() }, [loadModels])

  return (
    <div className="h-full overflow-auto">
      <div className="max-w-2xl mx-auto p-6 space-y-6">
        <h2 className="text-xl font-semibold">Cài đặt mô hình</h2>

        {modelsError && (
          <div className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-md p-3">
            Không tải được danh sách mô hình: {modelsError}
          </div>
        )}
        {!models && !modelsError && (
          <p className="text-sm text-muted-foreground">Đang tải danh sách mô hình...</p>
        )}

        {models && (
          <>
            <ModelSelect label="Mô hình embedding" value={embeddingModel}
              items={models.embeddings} onChange={setEmbeddingModel} />
            <ModelSelect label="Mô hình LLM" value={llmModel}
              items={models.llms} onChange={setLlmModel} />
          </>
        )}

        <div className="space-y-1">
          <label className="text-sm font-medium" htmlFor="top-k">Top-k (số đoạn truy xuất, 1–10)</label>
          <input
            id="top-k" type="number" min={1} max={10} value={topK}
            onChange={(e) => setTopK(Number(e.target.value))}
            className={selectClass}
          />
        </div>

        <p className="text-sm text-muted-foreground">
          Chunk {models?.defaults.chunk_size ?? 500} / overlap {models?.defaults.chunk_overlap ?? 100} (chỉ đọc)
        </p>
      </div>
    </div>
  )
}
