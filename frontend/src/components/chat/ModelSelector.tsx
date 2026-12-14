/**
 * Compact embedding / LLM / Top-k / Document scope bar shown above the chat input
 */
import { useEffect, useRef, useState } from 'react'
import { Cpu, Database, SlidersHorizontal, Files, CheckSquare, Square, Search, X } from 'lucide-react'
import { useSettingsStore } from '@/stores/settingsStore'
import { useDocumentStore } from '@/stores/documentStore'
import { useChatStore } from '@/stores/chatStore'
import { ProcessingStatus } from '@/types'
import { cn } from '@/lib/utils'

const selectClass =
  'h-7 px-2 rounded-md border border-input bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring'

export function ModelSelector() {
  const { embeddingModel, llmModel, topK, models, loadModels, setEmbeddingModel, setLlmModel } =
    useSettingsStore()
  const { documents } = useDocumentStore()
  const { scopedDocumentIds, toggleScopedDocument, setScopedDocumentIds, clearScopedDocuments } =
    useChatStore()

  const [openScope, setOpenScope] = useState(false)
  const [search, setSearch] = useState('')
  const popoverRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!models) void loadModels()
  }, [models, loadModels])

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpenScope(false)
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenScope(false)
    }
    if (openScope) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleEscape)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [openScope])

  const readyDocs = documents.filter((d) => d.processing_status === ProcessingStatus.COMPLETED)
  const activeScopedDocs = readyDocs.filter((d) => scopedDocumentIds.includes(d.id))
  const filteredDocs = readyDocs.filter((d) =>
    !search.trim() ? true : d.original_filename.toLowerCase().includes(search.trim().toLowerCase())
  )

  return (
    <div className="max-w-4xl mx-auto mb-2.5 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {models && (
          <>
            <label className="inline-flex items-center gap-1.5 bg-muted/50 px-2 py-1 rounded-lg border border-border/60">
              <Database className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="font-medium text-foreground/80">Embedding</span>
              <select
                aria-label="Chọn mô hình Embedding"
                className={selectClass}
                value={embeddingModel}
                onChange={(e) => setEmbeddingModel(e.target.value)}
              >
                {models.embeddings.map((m) => (
                  <option key={m.key} value={m.key} disabled={!m.configured}>
                    {m.label}
                    {m.configured ? '' : ' (chưa cấu hình)'}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 bg-muted/50 px-2 py-1 rounded-lg border border-border/60">
              <Cpu className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="font-medium text-foreground/80">LLM</span>
              <select
                aria-label="Chọn mô hình LLM"
                className={selectClass}
                value={llmModel}
                onChange={(e) => setLlmModel(e.target.value)}
              >
                {models.llms.map((m) => (
                  <option key={m.key} value={m.key} disabled={!m.configured}>
                    {m.label}
                    {m.configured ? '' : ' (chưa cấu hình)'}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        <span className="inline-flex items-center gap-1 bg-muted/50 px-2.5 py-1.5 rounded-lg border border-border/60 text-foreground/80">
          <SlidersHorizontal className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
          Top-k: <strong className="font-mono text-foreground">{topK}</strong>
        </span>

        {/* Document Scope Selector Popover */}
        <div className="relative" ref={popoverRef}>
          <button
            type="button"
            onClick={() => setOpenScope(!openScope)}
            aria-expanded={openScope}
            aria-label="Chọn phạm vi tài liệu để hỏi"
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              activeScopedDocs.length > 0
                ? 'bg-primary/12 text-primary border-primary/40 hover:bg-primary/18'
                : 'bg-muted/50 text-foreground/80 border-border/60 hover:bg-accent'
            )}
          >
            <Files className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {activeScopedDocs.length > 0
                ? `Phạm vi: ${activeScopedDocs.length} tài liệu`
                : 'Phạm vi: Tất cả tài liệu'}
            </span>
          </button>

          {openScope && (
            <div className="absolute left-0 bottom-full mb-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border bg-popover text-popover-foreground shadow-lg z-40 overflow-hidden">
              <div className="p-3 border-b space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Phạm vi tài liệu truy xuất</span>
                  <div className="flex items-center gap-2 text-[11px]">
                    {readyDocs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (activeScopedDocs.length === readyDocs.length) {
                            clearScopedDocuments()
                          } else {
                            setScopedDocumentIds(readyDocs.map((d) => d.id))
                          }
                        }}
                        className="text-primary hover:underline font-medium"
                      >
                        {activeScopedDocs.length === readyDocs.length ? 'Bỏ lọc' : 'Chọn tất cả'}
                      </button>
                    )}
                    {activeScopedDocs.length > 0 && (
                      <button
                        type="button"
                        onClick={clearScopedDocuments}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        Mặc định
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <Search
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Tìm tên tài liệu..."
                    aria-label="Tìm tên tài liệu trong phạm vi"
                    className="w-full h-8 pl-8 pr-7 text-xs rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      aria-label="Xóa tìm kiếm"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto p-1.5 space-y-0.5">
                {readyDocs.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6 px-3">
                    Chưa có tài liệu nào đã xử lý xong.
                  </p>
                ) : filteredDocs.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-6 px-3">
                    Không tìm thấy tài liệu phù hợp.
                  </p>
                ) : (
                  filteredDocs.map((doc) => {
                    const checked = scopedDocumentIds.includes(doc.id)
                    const embIdx = doc.indexes?.find((i) => i.embedding_key === embeddingModel)
                    const notReadyForEmb = embIdx && embIdx.status !== 'ready'

                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => toggleScopedDocument(doc.id)}
                        className={cn(
                          'w-full flex items-start gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors',
                          checked ? 'bg-primary/10 text-foreground' : 'hover:bg-accent text-foreground/90'
                        )}
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate">{doc.original_filename}</div>
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                            <span>{doc.chunk_count} chunk</span>
                            {notReadyForEmb && (
                              <span className="text-amber-600 dark:text-amber-400">
                                • {embeddingModel}: {embIdx.status}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    )
                  })
                )}
              </div>

              <div className="px-3 py-2 border-t bg-muted/40 text-[11px] text-muted-foreground">
                {activeScopedDocs.length === 0
                  ? 'Không chọn mục nào = tìm trên toàn bộ tài liệu.'
                  : `Chỉ truy xuất trong ${activeScopedDocs.length} tài liệu đã chọn.`}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Active Document Scope Chips */}
      {activeScopedDocs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-muted-foreground">Đang hỏi trên:</span>
          {activeScopedDocs.map((doc) => (
            <span
              key={doc.id}
              className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25 font-medium max-w-[200px]"
            >
              <span className="truncate">{doc.original_filename}</span>
              <button
                type="button"
                onClick={() => toggleScopedDocument(doc.id)}
                className="p-0.5 rounded-full hover:bg-primary/20"
                aria-label={`Bỏ chọn ${doc.original_filename}`}
              >
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={clearScopedDocuments}
            className="text-muted-foreground hover:text-foreground underline ml-1"
          >
            Hỏi tất cả
          </button>
        </div>
      )}
    </div>
  )
}
