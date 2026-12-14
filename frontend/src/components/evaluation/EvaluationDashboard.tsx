/**
 * Evaluation Dashboard: dataset selection, model matrix, benchmark ingest, progress, KPIs, visual chart, summary table, per-question inspector, CSV export
 */
import { useEffect, useState, useMemo } from 'react'
import {
  Play,
  Database,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Clock,
  BarChart3,
  Table2,
  ListChecks,
  ChevronDown,
  ChevronRight
} from 'lucide-react'
import { Progress } from '@/components/ui/progress'
import { Button } from '@/components/ui/button'
import { useSettingsStore } from '@/stores/settingsStore'
import { isFinalStatus, useEvaluationStore } from '@/stores/evaluationStore'
import { toast } from '@/stores/toastStore'
import { apiService } from '@/services/api'
import { EvaluationResultRow, EvaluationSummaryRow } from '@/types'
import { cn, formatDate } from '@/lib/utils'

const inputClass =
  'h-9 px-3 rounded-lg border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring'

const STATUS_META: Record<string, { label: string; className: string }> = {
  queued: {
    label: 'Đang chờ',
    className: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
  },
  running: {
    label: 'Đang chạy',
    className: 'bg-blue-500/12 text-blue-700 dark:text-blue-300 border-blue-500/25'
  },
  completed: {
    label: 'Hoàn thành',
    className: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
  },
  failed: {
    label: 'Thất bại',
    className: 'bg-destructive/12 text-destructive border-destructive/25'
  },
  interrupted: {
    label: 'Gián đoạn',
    className: 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/25'
  }
}

const CATEGORY_LABEL: Record<string, string> = {
  in_scope: 'Trong phạm vi',
  out_of_scope: 'Ngoài phạm vi'
}

const fmt = (v: number | null | undefined, digits = 2) => (v == null ? '—' : v.toFixed(digits))
const pct = (v: number | null | undefined) => (v == null ? '—' : `${(v * 100).toFixed(0)}%`)

function ScoreBadge({ value }: { value: number | null | undefined }) {
  if (value == null) return <span className="text-muted-foreground">—</span>
  const color =
    value >= 0.75
      ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12'
      : value >= 0.5
        ? 'text-amber-700 dark:text-amber-300 bg-amber-500/12'
        : 'text-destructive bg-destructive/12'
  return (
    <span className={cn('inline-block px-2 py-0.5 rounded font-mono text-xs font-medium tabular-nums', color)}>
      {value.toFixed(2)}
    </span>
  )
}

function SummaryTable({ rows }: { rows: EvaluationSummaryRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Chưa có kết quả tổng hợp cho lần chạy này.
      </div>
    )
  }

  const head = [
    'Tổ hợp',
    'Embedding',
    'LLM',
    'Nhóm',
    'Faith.',
    'Ans. Rel.',
    'Ctx Prec.',
    'Ctx Rec.',
    'Hợp lệ',
    'Lỗi',
    'Latency',
    'Từ chối'
  ]

  return (
    <div className="overflow-x-auto border rounded-xl bg-card">
      <table className="w-full text-xs">
        <thead className="bg-muted/50 border-b">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-2.5 py-2.5 text-left font-semibold text-xs whitespace-nowrap text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r, i) => (
            <tr
              key={`${r.combo}-${r.embedding}-${r.llm}-${r.category}-${i}`}
              className="hover:bg-muted/30 transition-colors"
            >
              <td className="px-2.5 py-2 font-mono font-semibold">{r.combo ?? '—'}</td>
              <td className="px-2.5 py-2 font-mono">{r.embedding}</td>
              <td className="px-2.5 py-2 font-mono">{r.llm}</td>
              <td className="px-2.5 py-2 whitespace-nowrap">
                {r.category ? CATEGORY_LABEL[r.category] ?? r.category : '—'}
              </td>
              <td className="px-2.5 py-2"><ScoreBadge value={r.faithfulness} /></td>
              <td className="px-2.5 py-2"><ScoreBadge value={r.answer_relevancy} /></td>
              <td className="px-2.5 py-2"><ScoreBadge value={r.context_precision} /></td>
              <td className="px-2.5 py-2"><ScoreBadge value={r.context_recall} /></td>
              <td className="px-2.5 py-2 tabular-nums whitespace-nowrap">
                {r.n_valid}/{r.n_total}
              </td>
              <td className={cn('px-2.5 py-2 tabular-nums', r.n_errors > 0 && 'text-destructive font-semibold')}>
                {r.n_errors}
              </td>
              <td className="px-2.5 py-2 tabular-nums whitespace-nowrap">
                {r.mean_total_ms == null ? '—' : `${Math.round(r.mean_total_ms)} ms`}
              </td>
              <td className="px-2.5 py-2 tabular-nums">{pct(r.refusal_rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ComparisonChart({ rows }: { rows: EvaluationSummaryRow[] }) {
  const inScopeRows = rows.filter((r) => r.category === 'in_scope' || r.category === null)
  const displayRows = inScopeRows.length > 0 ? inScopeRows : rows

  if (displayRows.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Chưa có dữ liệu biểu đồ.
      </div>
    )
  }

  const maxLatency = Math.max(
    ...displayRows.map((r) => r.mean_total_ms ?? 0),
    1
  )

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* 4 Ragas Metrics Chart */}
      <div className="rounded-xl border bg-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">Điểm Ragas theo tổ hợp (Trong phạm vi)</h4>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-blue-500" />Faithfulness</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />Relevancy</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-violet-500" />Precision</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-amber-500" />Recall</span>
          </div>
        </div>

        <div className="space-y-3">
          {displayRows.map((r, idx) => (
            <div key={`${r.combo}-${idx}`} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-medium">
                  {r.combo ?? `${r.embedding} × ${r.llm}`}{' '}
                  <span className="text-muted-foreground font-sans">({r.embedding} × {r.llm})</span>
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { val: r.faithfulness, color: 'bg-blue-500', label: 'F' },
                  { val: r.answer_relevancy, color: 'bg-emerald-500', label: 'AR' },
                  { val: r.context_precision, color: 'bg-violet-500', label: 'CP' },
                  { val: r.context_recall, color: 'bg-amber-500', label: 'CR' }
                ].map((m) => {
                  const widthPct = m.val != null ? Math.max(4, Math.min(100, m.val * 100)) : 0
                  return (
                    <div key={m.label} className="space-y-0.5">
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div className={cn('h-full rounded-full transition-all', m.color)} style={{ width: `${widthPct}%` }} />
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground tabular-nums">
                        {m.label}: {fmt(m.val)}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Latency Comparison */}
      <div className="rounded-xl border bg-card p-4 space-y-4">
        <h4 className="text-sm font-semibold">Độ trễ trung bình QA (ms)</h4>
        <div className="space-y-3">
          {displayRows.map((r, idx) => {
            const total = r.mean_total_ms ?? 0
            const pctWidth = Math.max(4, Math.round((total / maxLatency) * 100))
            return (
              <div key={`lat-${r.combo}-${idx}`} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-medium">
                    {r.combo ?? `${r.embedding} × ${r.llm}`}
                  </span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {r.mean_total_ms != null ? `${Math.round(r.mean_total_ms)} ms` : '—'}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: r.mean_total_ms != null ? `${pctWidth}%` : '0%' }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function EvaluationDashboard() {
  const { models, loadModels } = useSettingsStore()
  const {
    datasets,
    runs,
    selectedRunId,
    selectedRun,
    error,
    starting,
    load,
    startRun,
    selectRun,
    stopPolling
  } = useEvaluationStore()

  const [dataset, setDataset] = useState('')
  const [embeddings, setEmbeddings] = useState<string[]>([])
  const [llms, setLlms] = useState<string[]>([])
  const [modelsInitialized, setModelsInitialized] = useState(false)
  const [limit, setLimit] = useState('')
  const [ingesting, setIngesting] = useState(false)
  const [activeTab, setActiveTab] = useState<'summary' | 'chart' | 'details'>('summary')

  // Detailed per-question inspector state
  const [detailRows, setDetailRows] = useState<EvaluationResultRow[]>([])
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [filterEmb, setFilterEmb] = useState('')
  const [filterLlm, setFilterLlm] = useState('')
  const [expandedRowKey, setExpandedRowKey] = useState<string | null>(null)

  useEffect(() => {
    void loadModels()
    void load()
    return () => stopPolling()
  }, [loadModels, load, stopPolling])

  useEffect(() => {
    if (!dataset && datasets.length > 0) {
      setDataset(datasets[0].name)
    }
  }, [datasets, dataset])

  // Auto-select configured embeddings and LLMs once models load
  useEffect(() => {
    if (models && !modelsInitialized) {
      setEmbeddings(models.embeddings.filter((m) => m.configured).map((m) => m.key))
      setLlms(models.llms.filter((m) => m.configured).map((m) => m.key))
      setModelsInitialized(true)
    }
  }, [models, modelsInitialized])

  // Load detailed results when switching to details tab or changing filters
  useEffect(() => {
    if (activeTab !== 'details' || !selectedRunId) return
    let cancelled = false
    setDetailsLoading(true)
    apiService
      .getEvaluationResults(selectedRunId, filterEmb || undefined, filterLlm || undefined)
      .then((rows) => {
        if (!cancelled) setDetailRows(rows)
      })
      .catch((err) => {
        if (!cancelled) toast.error('Không tải được chi tiết câu hỏi', apiService.handleApiError(err))
      })
      .finally(() => {
        if (!cancelled) setDetailsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeTab, selectedRunId, filterEmb, filterLlm])

  const embeddingItems = models?.embeddings ?? []
  const llmItems = models?.llms ?? []
  const toggle = (list: string[], key: string) =>
    list.includes(key) ? list.filter((k) => k !== key) : [...list, key]

  const running = !!selectedRun && !isFinalStatus(selectedRun.status)
  const anyRunning = running || runs.some((r) => !isFinalStatus(r.status))
  const limitNum = limit.trim() === '' ? undefined : Number(limit)
  const limitInvalid = limitNum !== undefined && (!Number.isInteger(limitNum) || limitNum < 1)
  const canStart =
    !starting &&
    !anyRunning &&
    !!dataset &&
    embeddings.length > 0 &&
    llms.length > 0 &&
    !limitInvalid

  const handleStart = () => {
    void startRun({ dataset, embeddings, llms, limit: limitNum })
  }

  const handleIngestBenchmark = async () => {
    try {
      setIngesting(true)
      const res = await apiService.ingestBenchmarkCorpus()
      toast.success(
        res.status === 'already_running'
          ? 'Đang nạp corpus benchmark...'
          : 'Đã bắt đầu nạp corpus benchmark',
        `Embedding: ${res.embeddings.join(', ')}`
      )
    } catch (err) {
      toast.error('Nạp corpus thất bại', apiService.handleApiError(err))
    } finally {
      setIngesting(false)
    }
  }

  const percent =
    selectedRun && selectedRun.progress_total > 0
      ? (selectedRun.progress_done / selectedRun.progress_total) * 100
      : 0

  const kpis = useMemo(() => {
    const rows = (selectedRun?.summary ?? []).filter(
      (r) => r.category === 'in_scope' || r.category === null
    )
    if (rows.length === 0) return null
    const avg = (vals: Array<number | null | undefined>) => {
      const valid = vals.filter((v): v is number => v != null)
      return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null
    }
    return {
      combos: rows.length,
      faithfulness: avg(rows.map((r) => r.faithfulness)),
      relevancy: avg(rows.map((r) => r.answer_relevancy)),
      latency: avg(rows.map((r) => r.mean_total_ms))
    }
  }, [selectedRun])

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Run Configuration Card */}
        <section className="rounded-xl border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Cấu hình lượt đánh giá mới</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Chọn bộ câu hỏi chuẩn và các mô hình để chạy đánh giá tự động bằng Ragas trên corpus benchmark.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleIngestBenchmark()}
              disabled={ingesting}
            >
              <Database className={cn('w-3.5 h-3.5', ingesting && 'animate-pulse')} aria-hidden="true" />
              {ingesting ? 'Đang nạp...' : 'Nạp Corpus Benchmark'}
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="eval-dataset">
                Bộ dữ liệu câu hỏi
              </label>
              <select
                id="eval-dataset"
                className={cn(inputClass, 'w-full')}
                value={dataset}
                onChange={(e) => setDataset(e.target.value)}
              >
                {datasets.length === 0 && <option value="">Không có bộ dữ liệu</option>}
                {datasets.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name} ({d.items} câu hỏi)
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="eval-limit">
                Giới hạn số câu hỏi (để trống = chạy toàn bộ)
              </label>
              <input
                id="eval-limit"
                className={cn(inputClass, 'w-full')}
                type="number"
                min={1}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                placeholder="Tất cả câu hỏi"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="rounded-lg border bg-background/50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <legend className="text-xs font-semibold">Embedding ({embeddings.length})</legend>
                <button
                  type="button"
                  className="text-[11px] text-primary hover:underline"
                  onClick={() => {
                    const avail = embeddingItems.filter((m) => m.configured).map((m) => m.key)
                    setEmbeddings(embeddings.length === avail.length ? [] : avail)
                  }}
                >
                  {embeddings.length === embeddingItems.filter((m) => m.configured).length
                    ? 'Bỏ chọn tất cả'
                    : 'Chọn tất cả khả dụng'}
                </button>
              </div>
              <div className="space-y-1.5">
                {embeddingItems.map((m) => (
                  <label
                    key={m.key}
                    className={cn(
                      'flex items-center gap-2 text-sm cursor-pointer',
                      !m.configured && 'opacity-50 cursor-not-allowed'
                    )}
                  >
                    <input
                      type="checkbox"
                      className="rounded accent-primary"
                      checked={embeddings.includes(m.key)}
                      disabled={!m.configured}
                      onChange={() => setEmbeddings(toggle(embeddings, m.key))}
                    />
                    <span>{m.label}</span>
                    {!m.configured && (
                      <span className="text-[11px] text-muted-foreground">(chưa cấu hình)</span>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="rounded-lg border bg-background/50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <legend className="text-xs font-semibold">LLM ({llms.length})</legend>
                <button
                  type="button"
                  className="text-[11px] text-primary hover:underline"
                  onClick={() => {
                    const avail = llmItems.filter((m) => m.configured).map((m) => m.key)
                    setLlms(llms.length === avail.length ? [] : avail)
                  }}
                >
                  {llms.length === llmItems.filter((m) => m.configured).length
                    ? 'Bỏ chọn tất cả'
                    : 'Chọn tất cả khả dụng'}
                </button>
              </div>
              <div className="space-y-1.5">
                {llmItems.map((m) => (
                  <label
                    key={m.key}
                    className={cn(
                      'flex items-center gap-2 text-sm cursor-pointer',
                      !m.configured && 'opacity-50 cursor-not-allowed'
                    )}
                  >
                    <input
                      type="checkbox"
                      className="rounded accent-primary"
                      checked={llms.includes(m.key)}
                      disabled={!m.configured}
                      onChange={() => setLlms(toggle(llms, m.key))}
                    />
                    <span>{m.label}</span>
                    {!m.configured && (
                      <span className="text-[11px] text-muted-foreground">(chưa cấu hình)</span>
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="button" onClick={handleStart} disabled={!canStart}>
              {starting || anyRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-4 h-4" aria-hidden="true" />
              )}
              {starting ? 'Đang khởi tạo...' : anyRunning ? 'Đang có lượt chạy...' : 'Chạy đánh giá'}
            </Button>

            <span className="text-xs text-muted-foreground">
              Tổng số tổ hợp: <strong className="text-foreground">{embeddings.length * llms.length}</strong>
            </span>

            {limitInvalid && (
              <span className="text-xs text-destructive font-medium">
                Giới hạn phải là số nguyên ≥ 1
              </span>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs sm:text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg p-3">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Run History List */}
        <section className="rounded-xl border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Lịch sử các lần chạy ({runs.length})</h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => void load()}>
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Làm mới
            </Button>
          </div>

          {runs.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
              Chưa có lượt đánh giá nào. Hãy cấu hình ở trên và nhấn &ldquo;Chạy đánh giá&rdquo;.
            </div>
          ) : (
            <div className="border rounded-xl divide-y max-h-60 overflow-y-auto">
              {runs.map((r) => {
                const st = STATUS_META[r.status] ?? {
                  label: r.status,
                  className: 'bg-muted text-muted-foreground border-border'
                }
                const isSelected = r.id === selectedRunId
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void selectRun(r.id)}
                    className={cn(
                      'w-full text-left px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors text-xs sm:text-sm',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isSelected ? 'bg-primary/10' : 'hover:bg-muted/50'
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono font-semibold text-xs">{r.id.slice(0, 8)}</span>
                      <span className={cn('px-2 py-0.5 rounded-full text-[11px] font-medium border', st.className)}>
                        {st.label}
                      </span>
                      <span className="text-xs text-foreground">{r.dataset}</span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground tabular-nums">
                      <span>
                        {r.progress_done}/{r.progress_total}
                      </span>
                      {r.created_at && <span>{formatDate(r.created_at)}</span>}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>

        {/* Selected Run Results */}
        {selectedRun && (
          <section className="space-y-4">
            <div className="rounded-xl border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-base font-semibold">
                    Kết quả lượt chạy <span className="font-mono">{selectedRun.id.slice(0, 8)}</span>
                  </h3>
                  <span
                    className={cn(
                      'px-2.5 py-0.5 rounded-full text-xs font-medium border',
                      (STATUS_META[selectedRun.status] ?? { className: 'bg-muted' }).className
                    )}
                  >
                    {(STATUS_META[selectedRun.status] ?? { label: selectedRun.status }).label}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {selectedRun.progress_done}/{selectedRun.progress_total} mẫu
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <a
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-background text-xs font-medium hover:bg-accent transition-colors"
                    href={apiService.evaluationExportUrl(selectedRun.id, 'detail')}
                    download
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    CSV chi tiết
                  </a>
                  <a
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-input bg-background text-xs font-medium hover:bg-accent transition-colors"
                    href={apiService.evaluationExportUrl(selectedRun.id, 'summary')}
                    download
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    CSV tổng hợp
                  </a>
                </div>
              </div>

              <Progress value={percent} className="h-2" />

              {selectedRun.error && (
                <div className="flex items-start gap-2 text-xs sm:text-sm text-destructive bg-destructive/10 border border-destructive/30 rounded-lg p-3">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{selectedRun.error}</span>
                </div>
              )}

              {/* KPI Strip */}
              {kpis && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                  <div className="rounded-lg border bg-background/60 p-3">
                    <div className="text-[11px] text-muted-foreground">Số tổ hợp</div>
                    <div className="text-lg font-semibold tabular-nums mt-0.5">{kpis.combos}</div>
                  </div>
                  <div className="rounded-lg border bg-background/60 p-3">
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-blue-500" aria-hidden="true" />
                      Faithfulness TB
                    </div>
                    <div className="text-lg font-semibold tabular-nums mt-0.5">{fmt(kpis.faithfulness)}</div>
                  </div>
                  <div className="rounded-lg border bg-background/60 p-3">
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                      Answer Relevancy TB
                    </div>
                    <div className="text-lg font-semibold tabular-nums mt-0.5">{fmt(kpis.relevancy)}</div>
                  </div>
                  <div className="rounded-lg border bg-background/60 p-3">
                    <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3 text-primary" aria-hidden="true" />
                      Latency QA TB
                    </div>
                    <div className="text-lg font-semibold tabular-nums mt-0.5">
                      {kpis.latency != null ? `${Math.round(kpis.latency)} ms` : '—'}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Sub-view tabs */}
            <div className="flex items-center gap-1.5 border-b pb-2">
              {[
                { id: 'summary' as const, label: 'Bảng tổng hợp', icon: Table2 },
                { id: 'chart' as const, label: 'Biểu đồ so sánh', icon: BarChart3 },
                { id: 'details' as const, label: 'Chi tiết từng câu hỏi', icon: ListChecks }
              ].map((tab) => {
                const Icon = tab.icon
                const active = activeTab === tab.id
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                    )}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    {tab.label}
                  </button>
                )
              })}
            </div>

            {activeTab === 'summary' && <SummaryTable rows={selectedRun.summary ?? []} />}

            {activeTab === 'chart' && <ComparisonChart rows={selectedRun.summary ?? []} />}

            {activeTab === 'details' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Lọc theo Embedding"
                    className={inputClass}
                    value={filterEmb}
                    onChange={(e) => setFilterEmb(e.target.value)}
                  >
                    <option value="">Tất cả Embedding</option>
                    {embeddingItems.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Lọc theo LLM"
                    className={inputClass}
                    value={filterLlm}
                    onChange={(e) => setFilterLlm(e.target.value)}
                  >
                    <option value="">Tất cả LLM</option>
                    {llmItems.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </select>

                  <span className="text-xs text-muted-foreground ml-auto tabular-nums">
                    {detailRows.length} bản ghi
                  </span>
                </div>

                {detailsLoading ? (
                  <div className="rounded-xl border bg-card p-8 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Đang tải chi tiết từng câu hỏi...
                  </div>
                ) : detailRows.length === 0 ? (
                  <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                    Không có bản ghi nào khớp bộ lọc.
                  </div>
                ) : (
                  <div className="border rounded-xl bg-card divide-y">
                    {detailRows.map((row, idx) => {
                      const rowKey = `${row.question_id}-${row.embedding}-${row.llm}-${idx}`
                      const isExpanded = expandedRowKey === rowKey
                      return (
                        <div key={rowKey} className="text-xs sm:text-sm">
                          <button
                            type="button"
                            onClick={() => setExpandedRowKey(isExpanded ? null : rowKey)}
                            className="w-full text-left px-4 py-3 hover:bg-muted/30 flex flex-wrap items-center justify-between gap-2 transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {isExpanded ? (
                                <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                              )}
                              <span className="font-mono font-semibold text-xs">{row.question_id}</span>
                              <span className="px-1.5 py-0.5 rounded bg-muted font-mono text-[11px]">
                                {row.embedding} × {row.llm}
                              </span>
                              <span className={cn(
                                'px-1.5 py-0.5 rounded text-[11px] font-medium',
                                row.status === 'ok'
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-destructive/12 text-destructive'
                              )}>
                                {row.status}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span>F: {fmt(row.faithfulness)}</span>
                              <span>AR: {fmt(row.answer_relevancy)}</span>
                              <span>CP: {fmt(row.context_precision)}</span>
                              <span>CR: {fmt(row.context_recall)}</span>
                              {row.total_ms != null && (
                                <span className="text-muted-foreground tabular-nums">
                                  {Math.round(row.total_ms)} ms
                                </span>
                              )}
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-4 pb-4 pt-2 bg-muted/20 border-t space-y-3 text-xs">
                              {row.user_input && (
                                <div>
                                  <div className="font-semibold text-muted-foreground mb-1">Câu hỏi:</div>
                                  <div className="p-2.5 rounded-lg bg-background border">{row.user_input}</div>
                                </div>
                              )}
                              {row.reference && (
                                <div>
                                  <div className="font-semibold text-muted-foreground mb-1">Đáp án chuẩn:</div>
                                  <div className="p-2.5 rounded-lg bg-background border whitespace-pre-wrap leading-relaxed">
                                    {row.reference}
                                  </div>
                                </div>
                              )}
                              <div>
                                <div className="font-semibold text-muted-foreground mb-1">Câu trả lời của hệ thống:</div>
                                <div className="p-2.5 rounded-lg bg-background border whitespace-pre-wrap leading-relaxed">
                                  {row.answer || '—'}
                                </div>
                              </div>
                              {row.error && (
                                <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive">
                                  Lỗi: {row.error}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
