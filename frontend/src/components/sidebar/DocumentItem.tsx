/**
 * Individual document item card with status badges, re-index, details modal, and delete confirmation
 */
import { useState } from 'react'
import { motion } from 'framer-motion'
import {
  File,
  FileText,
  Trash2,
  Eye,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  CheckSquare,
  Square
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Document, ProcessingStatus } from '@/types'
import { cn, formatFileSize, formatDate } from '@/lib/utils'

interface DocumentItemProps {
  document: Document
  onDelete?: (id: number) => void
  onReindex?: (id: number, embedding?: string) => Promise<void> | void
  onSelect?: (id: number) => void
  selectionMode?: boolean
  selected?: boolean
}

const INDEX_STATUS_CLASS: Record<string, string> = {
  ready: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/30 dark:text-emerald-300',
  processing: 'bg-blue-500/12 text-blue-700 border-blue-500/30 dark:text-blue-300',
  pending: 'bg-amber-500/12 text-amber-700 border-amber-500/30 dark:text-amber-300',
  stale: 'bg-orange-500/12 text-orange-700 border-orange-500/30 dark:text-orange-300',
  failed: 'bg-destructive/12 text-destructive border-destructive/30'
}

const INDEX_STATUS_LABEL: Record<string, string> = {
  ready: 'Sẵn sàng',
  processing: 'Đang index',
  pending: 'Chờ',
  stale: 'Cũ (stale)',
  failed: 'Lỗi'
}

export function DocumentItem({
  document,
  onDelete,
  onReindex,
  onSelect,
  selectionMode = false,
  selected = false
}: DocumentItemProps) {
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showDetailsDialog, setShowDetailsDialog] = useState(false)
  const [reindexingKey, setReindexingKey] = useState<string | null>(null)

  const getStatusBadge = () => {
    switch (document.processing_status) {
      case ProcessingStatus.COMPLETED:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
            <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
            Đã xử lý
          </span>
        )
      case ProcessingStatus.PROCESSING:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-blue-500/25">
            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            Đang xử lý
          </span>
        )
      case ProcessingStatus.FAILED:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-destructive/12 text-destructive border border-destructive/25">
            <AlertCircle className="w-3 h-3" aria-hidden="true" />
            Lỗi
          </span>
        )
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25">
            <Clock className="w-3 h-3" aria-hidden="true" />
            Đang chờ
          </span>
        )
    }
  }

  const getFileIcon = () => {
    const extension = document.file_type.toLowerCase()
    if (extension === '.pdf') {
      return (
        <div className="w-9 h-9 rounded-lg bg-red-500/12 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" aria-hidden="true" />
        </div>
      )
    }
    if (['.doc', '.docx'].includes(extension)) {
      return (
        <div className="w-9 h-9 rounded-lg bg-blue-500/12 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" aria-hidden="true" />
        </div>
      )
    }
    if (['.txt', '.md'].includes(extension)) {
      return (
        <div className="w-9 h-9 rounded-lg bg-slate-500/12 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" aria-hidden="true" />
        </div>
      )
    }
    return (
      <div className="w-9 h-9 rounded-lg bg-muted text-muted-foreground flex items-center justify-center shrink-0">
        <File className="w-4 h-4" aria-hidden="true" />
      </div>
    )
  }

  const handleCardClick = () => {
    if (selectionMode && onSelect) {
      onSelect(document.id)
    } else {
      setShowDetailsDialog(true)
    }
  }

  const handleDelete = () => {
    onDelete?.(document.id)
    setShowDeleteDialog(false)
  }

  const handleTriggerReindex = async (embedding?: string) => {
    if (!onReindex) return
    const key = embedding || '__all__'
    setReindexingKey(key)
    try {
      await onReindex(document.id, embedding)
    } finally {
      setReindexingKey(null)
    }
  }

  return (
    <>
      <motion.div
        layout
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.15 }}
        role="button"
        tabIndex={0}
        onClick={handleCardClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleCardClick()
          }
        }}
        className={cn(
          'group border rounded-xl p-4 bg-card cursor-pointer transition-all hover:border-primary/40 hover:shadow-sm',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          selected && 'border-primary bg-primary/5 ring-1 ring-primary/30',
          document.processing_status === ProcessingStatus.FAILED &&
            'border-destructive/40 bg-destructive/5'
        )}
      >
        <div className="flex items-start gap-3">
          {selectionMode && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onSelect?.(document.id)
              }}
              className="mt-2 text-primary shrink-0"
              aria-label={selected ? 'Bỏ chọn tài liệu' : 'Chọn tài liệu'}
            >
              {selected ? (
                <CheckSquare className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Square className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              )}
            </button>
          )}

          {getFileIcon()}

          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm font-medium truncate text-foreground" title={document.original_filename}>
                  {document.original_filename}
                </h4>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-muted-foreground">
                  {getStatusBadge()}
                  <span>{formatFileSize(document.file_size)}</span>
                  {document.processing_status === ProcessingStatus.COMPLETED && (
                    <>
                      <span>•</span>
                      <span>{document.chunk_count} chunk</span>
                      <span>•</span>
                      <span>{document.word_count.toLocaleString('vi-VN')} từ</span>
                    </>
                  )}
                  <span>•</span>
                  <span>{formatDate(document.created_at)}</span>
                </div>
              </div>

              {/* Action buttons: always reachable */}
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowDetailsDialog(true)
                  }}
                  aria-label="Xem chi tiết tài liệu"
                  title="Xem chi tiết"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                </Button>
                {onReindex && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-primary"
                    disabled={reindexingKey !== null}
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleTriggerReindex()
                    }}
                    aria-label="Lập chỉ mục lại tài liệu"
                    title="Lập chỉ mục lại"
                  >
                    <RefreshCw
                      className={cn('w-4 h-4', reindexingKey === '__all__' && 'animate-spin')}
                      aria-hidden="true"
                    />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowDeleteDialog(true)
                  }}
                  aria-label="Xóa tài liệu"
                  title="Xóa tài liệu"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            {document.processing_status === ProcessingStatus.PROCESSING && (
              <Progress value={55} className="h-1.5 mt-2.5" />
            )}

            {document.processing_status === ProcessingStatus.FAILED && document.error_message && (
              <p className="text-xs text-destructive mt-2 bg-destructive/10 px-2.5 py-1.5 rounded-md">
                {document.error_message}
              </p>
            )}

            {/* Per-embedding index badges */}
            {document.indexes && document.indexes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                {document.indexes.map((idx) => (
                  <span
                    key={idx.embedding_key}
                    title={idx.error || `${idx.embedding_key}: ${idx.chunk_count} chunks`}
                    className={cn(
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium',
                      INDEX_STATUS_CLASS[idx.status] ?? 'bg-muted text-muted-foreground border-border'
                    )}
                  >
                    <span className="font-mono">{idx.embedding_key}</span>
                    <span>·</span>
                    <span>{INDEX_STATUS_LABEL[idx.status] ?? idx.status}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </motion.div>

      {/* Delete confirmation dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Xác nhận xóa tài liệu</DialogTitle>
            <DialogDescription>
              Bạn có chắc muốn xóa &ldquo;{document.original_filename}&rdquo;? Thao tác này sẽ xóa tệp và toàn bộ vector đã lập chỉ mục trong mọi collection.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowDeleteDialog(false)}>
              Hủy
            </Button>
            <Button type="button" variant="destructive" onClick={handleDelete}>
              Xóa tài liệu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Details dialog */}
      <Dialog open={showDetailsDialog} onOpenChange={setShowDetailsDialog}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2.5 pr-6">
              {getFileIcon()}
              <span className="truncate">{document.original_filename}</span>
            </DialogTitle>
            <DialogDescription>
              Thông tin chi tiết và trạng thái lập chỉ mục theo từng mô hình embedding
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 overflow-y-auto pr-1 text-sm">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-muted/50 border">
              <div>
                <div className="text-xs text-muted-foreground">Dung lượng</div>
                <div className="font-medium mt-0.5">{formatFileSize(document.file_size)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Định dạng</div>
                <div className="font-medium uppercase mt-0.5">{document.file_type.replace('.', '')}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Số chunk</div>
                <div className="font-medium mt-0.5 tabular-nums">{document.chunk_count}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Số từ</div>
                <div className="font-medium mt-0.5 tabular-nums">{document.word_count.toLocaleString('vi-VN')}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <span>Trạng thái phân tích:</span>
                {getStatusBadge()}
              </div>
              <span>Tải lên lúc: {formatDate(document.created_at)}</span>
            </div>

            {/* Per-embedding index status + re-index action */}
            {document.indexes && document.indexes.length > 0 && (
              <div className="border-t pt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-medium">Trạng thái chỉ mục (ChromaDB)</h4>
                  {onReindex && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={reindexingKey !== null}
                      onClick={() => void handleTriggerReindex()}
                    >
                      <RefreshCw
                        className={cn('w-3.5 h-3.5', reindexingKey === '__all__' && 'animate-spin')}
                        aria-hidden="true"
                      />
                      Lập chỉ mục lại tất cả
                    </Button>
                  )}
                </div>
                <div className="divide-y border rounded-lg">
                  {document.indexes.map((idx) => (
                    <div key={idx.embedding_key} className="p-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-medium">{idx.embedding_key}</span>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[11px] font-medium border',
                              INDEX_STATUS_CLASS[idx.status] ?? 'bg-muted text-muted-foreground border-border'
                            )}
                          >
                            {INDEX_STATUS_LABEL[idx.status] ?? idx.status}
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {idx.chunk_count} chunks
                          </span>
                        </div>
                        {idx.error && (
                          <p className="text-xs text-destructive mt-1 break-words">{idx.error}</p>
                        )}
                      </div>
                      {onReindex && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={reindexingKey !== null}
                          onClick={() => void handleTriggerReindex(idx.embedding_key)}
                        >
                          <RefreshCw
                            className={cn('w-3.5 h-3.5', reindexingKey === idx.embedding_key && 'animate-spin')}
                            aria-hidden="true"
                          />
                          Index lại
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {document.content_preview && (
              <div className="border-t pt-4">
                <h4 className="font-medium mb-2">Xem trước nội dung</h4>
                <div className="bg-muted/60 border p-3 rounded-lg text-xs leading-relaxed max-h-48 overflow-y-auto whitespace-pre-wrap">
                  {document.content_preview}
                </div>
              </div>
            )}

            {document.processing_status === ProcessingStatus.FAILED && document.error_message && (
              <div className="border-t pt-4">
                <h4 className="font-medium mb-2 text-destructive">Chi tiết lỗi</h4>
                <div className="bg-destructive/10 border border-destructive/30 p-3 rounded-lg text-xs text-destructive">
                  {document.error_message}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowDetailsDialog(false)}>
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
