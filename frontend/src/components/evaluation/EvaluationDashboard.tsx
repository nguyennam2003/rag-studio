/**
 * Minimal evaluation dashboard: choose dataset + models, run, watch progress, read summary, download CSV
 */
import { useEffect, useState } from 'react'
import { Progress } from '@/components/ui/progress'
import { Button } from '@/components/ui/button'
import { useSettingsStore } from '@/stores/settingsStore'
import { isFinalStatus, useEvaluationStore } from '@/stores/evaluationStore'
import { apiService } from '@/services/api'
import { EvaluationSummaryRow } from '@/types'

const inputClass =
  'h-9 px-3 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring'

const STATUS_LABEL: Record<string, string> = {
  queued: 'Đang chờ',
  running: 'Đang chạy',
  completed: 'Hoàn thành',
  failed: 'Thất bại',
  interrupted: 'Bị gián đoạn'
}

const CATEGORY_LABEL: Record<string, string> = {
  in_scope: 'Trong phạm vi',
  out_of_scope: 'Ngoài phạm vi'
}

const fmt = (v: number | null | undefined, digits = 2) => (v == null ? '—' : v.toFixed(digits))
const pct = (v: number | null | undefined) => (v == null ? '—' : `${(v * 100).toFixed(0)}%`)

function SummaryTable({ rows }: { rows: EvaluationSummaryRow[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Chưa có kết quả.</p>
  }
  const head = [
    'E-ID', 'Embedding', 'LLM', 'Nhóm câu hỏi', 'Faithfulness', 'Answer relevancy',
    'Context precision', 'Context recall', 'n hợp lệ / tổng', 'Lỗi', 'Latency TB (ms)', 'Tỷ lệ từ chối'
  ]
  return (
    <div className="overflow-x-auto border rounded-md">
      <table className="w-full text-sm">
        <thead className="bg-muted/50">
          <tr>
            {head.map(h => (
              <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${r.combo}-${r.embedding}-${r.llm}-${r.category}-${i}`} className="border-t">
              <td className="px-3 py-2 font-medium">{r.combo ?? '—'}</td>
              <td className="px-3 py-2">{r.embedding}</td>
              <td className="px-3 py-2">{r.llm}</td>
              <td className="px-3 py-2 whitespace-nowrap">{r.category ? CATEGORY_LABEL[r.category] ?? r.category : '—'}</td>
              <td className="px-3 py-2">{fmt(r.faithfulness)}</td>
              <td className="px-3 py-2">{fmt(r.answer_relevancy)}</td>
              <td className="px-3 py-2">{fmt(r.context_precision)}</td>
              <td className="px-3 py-2">{fmt(r.context_recall)}</td>
              <td className="px-3 py-2">{r.n_valid}/{r.n_total}</td>
              <td className={r.n_errors > 0 ? 'px-3 py-2 text-red-600' : 'px-3 py-2'}>{r.n_errors}</td>
              <td className="px-3 py-2">{r.mean_total_ms == null ? '—' : Math.round(r.mean_total_ms)}</td>
              <td className="px-3 py-2">{pct(r.refusal_rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function EvaluationDashboard() {
  const { models, loadModels } = useSettingsStore()
  const {
    datasets, runs, selectedRunId, selectedRun, error, starting,
    load, startRun, selectRun, stopPolling
  } = useEvaluationStore()

  const [dataset, setDataset] = useState('')
  const [embeddings, setEmbeddings] = useState<string[]>(['ada-002', 'bge-m3', 'phobert'])
  const [llms, setLlms] = useState<string[]>(['llama3', 'mistral', 'gemini'])
  const [limit, setLimit] = useState('')

  useEffect(() => {
    void loadModels()
    void load()
    return () => stopPolling()
  }, [loadModels, load, stopPolling])

  useEffect(() => {
    if (!dataset && datasets.length > 0) setDataset(datasets[0].name)
  }, [datasets, dataset])

  const embeddingItems = models?.embeddings ?? []
  const llmItems = models?.llms ?? []
  const toggle = (list: string[], key: string) =>
    list.includes(key) ? list.filter(k => k !== key) : [...list, key]

  const running = !!selectedRun && !isFinalStatus(selectedRun.status)
  const anyRunning = running || runs.some(r => !isFinalStatus(r.status))
  const limitNum = limit.trim() === '' ? undefined : Number(limit)
  const limitInvalid = limitNum !== undefined && (!Number.isInteger(limitNum) || limitNum < 1)
  const canStart = !starting && !anyRunning && !!dataset && embeddings.length > 0 && llms.length > 0 && !limitInvalid

  const handleStart = () => {
    void startRun({ dataset, embeddings, llms, limit: limitNum })
  }

  const percent = selectedRun && selectedRun.progress_total > 0
    ? (selectedRun.progress_done / selectedRun.progress_total) * 100 : 0

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <h2 className="text-xl font-semibold">Đánh giá mô hình RAG</h2>

        <section className="space-y-4 border rounded-md p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-sm font-medium">Bộ dữ liệu</label>
              <select className={`${inputClass} w-full`} value={dataset} onChange={e => setDataset(e.target.value)}>
                {datasets.length === 0 && <option value="">Không có bộ dữ liệu</option>}
                {datasets.map(d => (
                  <option key={d.name} value={d.name}>{d.name} ({d.items} câu hỏi)</option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-sm font-medium">Giới hạn số câu hỏi (để trống = tất cả)</label>
              <input
                className={`${inputClass} w-full`} type="number" min={1} value={limit}
                onChange={e => setLimit(e.target.value)} placeholder="Tất cả"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">Embedding</legend>
              {embeddingItems.map(m => (
                <label key={m.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox" checked={embeddings.includes(m.key)} disabled={!m.configured}
                    onChange={() => setEmbeddings(toggle(embeddings, m.key))}
                  />
                  {m.label}{m.configured ? '' : ' (chưa cấu hình)'}
                </label>
              ))}
            </fieldset>
            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">LLM</legend>
              {llmItems.map(m => (
                <label key={m.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox" checked={llms.includes(m.key)} disabled={!m.configured}
                    onChange={() => setLlms(toggle(llms, m.key))}
                  />
                  {m.label}{m.configured ? '' : ' (chưa cấu hình)'}
                </label>
              ))}
            </fieldset>
          </div>

          <div className="flex items-center gap-3">
            <Button onClick={handleStart} disabled={!canStart}>
              {starting ? 'Đang gửi...' : anyRunning ? 'Đang có lần chạy' : 'Chạy đánh giá'}
            </Button>
            {limitInvalid && <span className="text-sm text-red-600">Giới hạn phải là số nguyên ≥ 1</span>}
          </div>
          {error && (
            <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md p-2 dark:bg-red-900/20 dark:text-red-200 dark:border-red-800">
              {error}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Các lần chạy</h3>
          {runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có lần chạy nào.</p>
          ) : (
            <ul className="border rounded-md divide-y text-sm">
              {runs.map(r => (
                <li key={r.id}>
                  <button
                    className={`w-full text-left px-3 py-2 hover:bg-muted/50 flex flex-wrap gap-x-4 ${r.id === selectedRunId ? 'bg-muted' : ''}`}
                    onClick={() => void selectRun(r.id)}
                  >
                    <span className="font-mono">{r.id.slice(0, 8)}</span>
                    <span>{STATUS_LABEL[r.status] ?? r.status}</span>
                    <span>{r.progress_done}/{r.progress_total}</span>
                    <span className="text-muted-foreground">{r.dataset}</span>
                    <span className="text-muted-foreground">{r.created_at ? new Date(r.created_at).toLocaleString('vi-VN') : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selectedRun && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-medium">Lần chạy {selectedRun.id.slice(0, 8)}</h3>
              <span className="text-sm">{STATUS_LABEL[selectedRun.status] ?? selectedRun.status}</span>
              <span className="text-sm text-muted-foreground">
                {selectedRun.progress_done}/{selectedRun.progress_total}
              </span>
            </div>
            <Progress value={percent} />
            {selectedRun.error && (
              <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md p-2 dark:bg-red-900/20 dark:text-red-200 dark:border-red-800">
                {selectedRun.error}
              </div>
            )}
            <SummaryTable rows={selectedRun.summary ?? []} />
            <div className="flex gap-3">
              <a
                className="inline-flex items-center h-9 px-3 rounded-md border border-input text-sm hover:bg-muted"
                href={apiService.evaluationExportUrl(selectedRun.id, 'detail')} download
              >
                Tải CSV chi tiết
              </a>
              <a
                className="inline-flex items-center h-9 px-3 rounded-md border border-input text-sm hover:bg-muted"
                href={apiService.evaluationExportUrl(selectedRun.id, 'summary')} download
              >
                Tải CSV tổng hợp
              </a>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
