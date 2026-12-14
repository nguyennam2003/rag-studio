/**
 * Model settings view: interactive embedding, LLM, and retrieval configuration
 */
import { useEffect, useState } from 'react'
import {
  Cpu,
  Database,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Minus,
  Plus,
  Info
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useSettingsStore } from '@/stores/settingsStore'
import { toast } from '@/stores/toastStore'
import { ModelInfo } from '@/types'
import { cn } from '@/lib/utils'

interface ModelCardGroupProps {
  title: string
  description: string
  icon: typeof Database
  value: string
  items: ModelInfo[]
  onChange: (key: string, label: string) => void
}

function ModelCardGroup({
  title,
  description,
  icon: Icon,
  value,
  items,
  onChange
}: ModelCardGroupProps) {
  return (
    <section className="rounded-xl border bg-card p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-primary/12 text-primary flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label={title}>
        {items.map((m) => {
          const isSelected = value === m.key
          const disabled = !m.configured

          return (
            <button
              key={m.key}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onChange(m.key, m.label)}
              className={cn(
                'flex flex-col justify-between p-3.5 rounded-xl border text-left transition-all',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                disabled
                  ? 'opacity-55 cursor-not-allowed bg-muted/30 border-border/60'
                  : isSelected
                    ? 'border-primary bg-primary/8 ring-1 ring-primary/30 shadow-xs'
                    : 'bg-background/60 hover:bg-accent/60 hover:border-primary/40'
              )}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-foreground">{m.label}</span>
                  {isSelected && (
                    <CheckCircle2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  )}
                </div>
                <div className="text-[11px] font-mono text-muted-foreground break-all">
                  {m.model_id}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 mt-3 pt-2.5 border-t border-border/60">
                {m.dimension && (
                  <span className="px-1.5 py-0.5 rounded bg-muted text-[11px] font-mono text-muted-foreground">
                    {m.dimension}d
                  </span>
                )}
                {m.runtime && (
                  <span className="px-1.5 py-0.5 rounded bg-muted text-[11px] text-muted-foreground">
                    {m.runtime === 'api' ? 'API' : m.runtime}
                  </span>
                )}
                <span
                  className={cn(
                    'ml-auto px-1.5 py-0.5 rounded-full text-[11px] font-medium',
                    m.configured
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'bg-destructive/12 text-destructive'
                  )}
                >
                  {m.configured ? 'Sẵn sàng' : 'Chưa cấu hình'}
                </span>
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}

export function ModelSettings() {
  const {
    embeddingModel,
    llmModel,
    topK,
    models,
    modelsError,
    loadModels,
    setEmbeddingModel,
    setLlmModel,
    setTopK
  } = useSettingsStore()

  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    void loadModels()
  }, [loadModels])

  const handleRefresh = async () => {
    setRefreshing(true)
    await loadModels()
    setRefreshing(false)
    toast.info('Đã cập nhật trạng thái mô hình')
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Cấu hình mô hình &amp; truy xuất</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Lựa chọn được lưu tự động và áp dụng ngay cho các câu hỏi tiếp theo trong màn Hỏi đáp.
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={() => void handleRefresh()} disabled={refreshing}>
            <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} aria-hidden="true" />
            Kiểm tra lại
          </Button>
        </div>

        {modelsError && (
          <div className="flex items-start gap-2.5 text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-xl p-3.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>Không tải được danh sách mô hình: {modelsError}</span>
          </div>
        )}

        {!models && !modelsError && (
          <div className="rounded-xl border bg-card p-8 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Đang tải danh sách mô hình...</span>
          </div>
        )}

        {models && (
          <>
            <ModelCardGroup
              title="Mô hình Embedding"
              description="Chuyển đổi văn bản và câu hỏi thành vector. Mỗi mô hình sử dụng một index ChromaDB riêng biệt."
              icon={Database}
              value={embeddingModel}
              items={models.embeddings}
              onChange={(key, label) => {
                setEmbeddingModel(key)
                toast.success(`Đã chọn Embedding: ${label}`)
              }}
            />

            <ModelCardGroup
              title="Mô hình Ngôn ngữ (LLM)"
              description="Tổng hợp câu trả lời tiếng Việt kèm trích dẫn dựa trên các đoạn ngữ cảnh truy xuất được."
              icon={Cpu}
              value={llmModel}
              items={models.llms}
              onChange={(key, label) => {
                setLlmModel(key)
                toast.success(`Đã chọn LLM: ${label}`)
              }}
            />
          </>
        )}

        {/* Retrieval Parameters */}
        <section className="rounded-xl border bg-card p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/12 text-primary flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Tham số truy xuất &amp; phân đoạn</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Điều chỉnh số đoạn ngữ cảnh (Top-k) truyền vào prompt cho mỗi câu hỏi.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 items-center">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium" htmlFor="top-k-input">
                  Top-k (số đoạn truy xuất)
                </label>
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted">1 – 10</span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  disabled={topK <= 1}
                  onClick={() => setTopK(topK - 1)}
                  aria-label="Giảm Top-k"
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </Button>
                <input
                  type="range"
                  min={1}
                  max={10}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  aria-label="Thanh trượt Top-k"
                  className="flex-1 accent-primary"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 shrink-0"
                  disabled={topK >= 10}
                  onClick={() => setTopK(topK + 1)}
                  aria-label="Tăng Top-k"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </Button>
                <input
                  id="top-k-input"
                  type="number"
                  min={1}
                  max={10}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="w-16 h-9 px-2 text-center rounded-lg border border-input bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>

            <div className="rounded-xl border bg-muted/40 p-3.5 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-medium text-foreground">
                <Info className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                Cấu hình Chunking cố định (chỉ đọc)
              </div>
              <div className="grid grid-cols-2 gap-2 text-muted-foreground">
                <div>
                  Chunk size:{' '}
                  <strong className="text-foreground font-mono">
                    {models?.defaults.chunk_size ?? 500}
                  </strong>{' '}
                  ký tự
                </div>
                <div>
                  Overlap:{' '}
                  <strong className="text-foreground font-mono">
                    {models?.defaults.chunk_overlap ?? 100}
                  </strong>{' '}
                  ký tự
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
