/**
 * Unified Documents Workspace: upload, KPI summary, search, status filter, bulk actions, auto-polling
 */
import { useState, useEffect, useCallback } from 'react'
import { AnimatePresence } from 'framer-motion'
import {
  Search,
  RefreshCw,
  Trash2,
  CheckSquare,
  Square,
  X,
  Files,
  CheckCircle2,
  Loader2,
  AlertCircle
} from 'lucide-react'
import { DocumentUploader } from './DocumentUploader'
import { DocumentItem } from './DocumentItem'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useDocumentStore } from '@/stores/documentStore'
import { toast } from '@/stores/toastStore'
import { apiService } from '@/services/api'
import { ProcessingStatus } from '@/types'
import { cn } from '@/lib/utils'

interface DocumentListProps {
  className?: string
}

export function DocumentList({ className }: DocumentListProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<ProcessingStatus | 'all'>('all')
  const [isLoading, setIsLoading] = useState(false)
  const [isReindexingAll, setIsReindexingAll] = useState(false)
  const [selectionMode, setSelectionMode] = useState(false)
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false)

  const {
    documents,
    selectedDocuments,
    error,
    setDocuments,
    removeDocument,
    setError,
    setSelectedDocuments,
    toggleDocumentSelection,
    clearSelection,
    getDocumentStats
  } = useDocumentStore()

  const loadDocuments = useCallback(async (silent = false) => {
    try {
      if (!silent) setIsLoading(true)
      setError(undefined)
      const response = await apiService.getDocuments(1, 100)
      setDocuments(response.documents)
    } catch (err) {
      if (!silent) {
        setError(apiService.handleApiError(err))
      }
    } finally {
      if (!silent) setIsLoading(false)
    }
  }, [setDocuments, setError])

  useEffect(() => {
    void loadDocuments()
  }, [loadDocuments])

  // Auto-poll while any document or embedding index is pending/processing
  const hasActiveJobs = documents.some(
    (doc) =>
      doc.processing_status === ProcessingStatus.PENDING ||
      doc.processing_status === ProcessingStatus.PROCESSING ||
      doc.indexes?.some((idx) => idx.status === 'pending' || idx.status === 'processing')
  )

  useEffect(() => {
    if (!hasActiveJobs) return
    const timer = setInterval(() => {
      void loadDocuments(true)
    }, 3000)
    return () => clearInterval(timer)
  }, [hasActiveJobs, loadDocuments])

  const handleDelete = async (documentId: number) => {
    try {
      await apiService.deleteDocument(documentId)
      removeDocument(documentId)
      toast.success('Đã xóa tài liệu')
    } catch (err) {
      const msg = apiService.handleApiError(err)
      setError(msg)
      toast.error('Xóa tài liệu thất bại', msg)
    }
  }

  const handleBulkDelete = async () => {
    if (selectedDocuments.length === 0) return
    try {
      setIsLoading(true)
      const count = selectedDocuments.length
      await apiService.deleteMultipleDocuments(selectedDocuments)
      selectedDocuments.forEach((id) => removeDocument(id))
      clearSelection()
      setSelectionMode(false)
      setShowBulkDeleteDialog(false)
      toast.success(`Đã xóa ${count} tài liệu`)
    } catch (err) {
      const msg = apiService.handleApiError(err)
      setError(msg)
      toast.error('Xóa hàng loạt thất bại', msg)
    } finally {
      setIsLoading(false)
    }
  }

  const handleReindexOne = async (documentId: number, embedding?: string) => {
    try {
      await apiService.indexDocument(documentId, embedding)
      toast.info(
        'Đã bắt đầu lập chỉ mục lại',
        embedding ? `Mô hình: ${embedding}` : 'Tất cả mô hình embedding đã cấu hình'
      )
      await loadDocuments(true)
    } catch (err) {
      toast.error('Lập chỉ mục lại thất bại', apiService.handleApiError(err))
    }
  }

  const handleReindexAll = async () => {
    try {
      setIsReindexingAll(true)
      const ids = selectionMode && selectedDocuments.length > 0 ? selectedDocuments : undefined
      const res = await apiService.reindexDocuments(ids)
      toast.info('Đang lập chỉ mục lại', res?.message || 'Đã đưa vào hàng đợi xử lý nền')
      await loadDocuments(true)
    } catch (err) {
      toast.error('Không thể lập chỉ mục lại', apiService.handleApiError(err))
    } finally {
      setIsReindexingAll(false)
    }
  }

  const filteredDocuments = documents.filter((doc) => {
    const q = searchQuery.trim().toLowerCase()
    const matchesSearch =
      !q ||
      doc.original_filename.toLowerCase().includes(q) ||
      doc.content_preview?.toLowerCase().includes(q)

    const matchesStatus = statusFilter === 'all' || doc.processing_status === statusFilter
    return matchesSearch && matchesStatus
  })

  const stats = getDocumentStats()
  const allFilteredSelected =
    filteredDocuments.length > 0 &&
    filteredDocuments.every((d) => selectedDocuments.includes(d.id))

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      clearSelection()
    } else {
      setSelectedDocuments(filteredDocuments.map((d) => d.id))
    }
  }

  return (
    <div className={cn('h-full overflow-y-auto', className)}>
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Top KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border bg-card p-3.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-primary/12 text-primary flex items-center justify-center">
              <Files className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Tổng tài liệu</div>
              <div className="text-lg font-semibold tabular-nums">{stats.total}</div>
            </div>
          </div>

          <div className="rounded-xl border bg-card p-3.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Đã sẵn sàng</div>
              <div className="text-lg font-semibold tabular-nums">{stats.processed}</div>
            </div>
          </div>

          <div className="rounded-xl border bg-card p-3.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-500/12 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Loader2 className={cn('w-4 h-4', stats.processing + stats.pending > 0 && 'animate-spin')} aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Đang xử lý</div>
              <div className="text-lg font-semibold tabular-nums">{stats.processing + stats.pending}</div>
            </div>
          </div>

          <div className="rounded-xl border bg-card p-3.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-destructive/12 text-destructive flex items-center justify-center">
              <AlertCircle className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xs text-muted-foreground">Gặp lỗi</div>
              <div className="text-lg font-semibold tabular-nums">{stats.failed}</div>
            </div>
          </div>
        </div>

        {/* Upload Dropzone */}
        <section className="rounded-xl border bg-card p-4 sm:p-5 space-y-3">
          <div>
            <h2 className="text-sm font-semibold">Tải lên tài liệu mới</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Tài liệu sẽ được phân tích và lập chỉ mục tự động vào các mô hình embedding đã cấu hình.
            </p>
          </div>
          <DocumentUploader onUploadComplete={() => void loadDocuments(true)} />
        </section>

        {/* Toolbar: Search, Filters, Actions */}
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm theo tên tệp hoặc nội dung..."
                aria-label="Tìm kiếm tài liệu"
                className="w-full h-9 pl-9 pr-8 text-sm border border-input rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-ring"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Xóa từ khóa tìm kiếm"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadDocuments()}
                disabled={isLoading}
              >
                <RefreshCw className={cn('w-3.5 h-3.5', isLoading && 'animate-spin')} aria-hidden="true" />
                Làm mới
              </Button>

              {documents.length > 0 && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleReindexAll()}
                    disabled={isReindexingAll || stats.processed === 0}
                  >
                    <RefreshCw className={cn('w-3.5 h-3.5', isReindexingAll && 'animate-spin')} aria-hidden="true" />
                    {selectionMode && selectedDocuments.length > 0
                      ? `Index lại (${selectedDocuments.length})`
                      : 'Index lại tất cả'}
                  </Button>

                  <Button
                    type="button"
                    variant={selectionMode ? 'secondary' : 'outline'}
                    size="sm"
                    onClick={() => {
                      setSelectionMode(!selectionMode)
                      if (selectionMode) clearSelection()
                    }}
                  >
                    {selectionMode ? (
                      <CheckSquare className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {selectionMode ? 'Xong' : 'Chọn nhiều'}
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Status Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {[
              { value: 'all', label: `Tất cả (${stats.total})` },
              { value: ProcessingStatus.COMPLETED, label: `Đã xử lý (${stats.processed})` },
              { value: ProcessingStatus.PROCESSING, label: `Đang xử lý (${stats.processing})` },
              { value: ProcessingStatus.PENDING, label: `Đang chờ (${stats.pending})` },
              { value: ProcessingStatus.FAILED, label: `Lỗi (${stats.failed})` }
            ].map((filter) => (
              <button
                key={filter.value}
                type="button"
                onClick={() => setStatusFilter(filter.value as ProcessingStatus | 'all')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors border',
                  'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  statusFilter === filter.value
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-muted-foreground border-border hover:text-foreground hover:bg-accent'
                )}
              >
                {filter.label}
              </button>
            ))}
          </div>

          {/* Bulk action bar */}
          {selectionMode && filteredDocuments.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-muted/60 border">
              <div className="flex items-center gap-3">
                <Button type="button" variant="ghost" size="sm" onClick={toggleSelectAllFiltered}>
                  {allFilteredSelected ? 'Bỏ chọn tất cả' : 'Chọn tất cả đang hiển thị'}
                </Button>
                <span className="text-xs text-muted-foreground">
                  Đã chọn <strong className="text-foreground">{selectedDocuments.length}</strong> tài liệu
                </span>
              </div>
              {selectedDocuments.length > 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={() => setShowBulkDeleteDialog(true)}
                  disabled={isLoading}
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Xóa ({selectedDocuments.length})
                </Button>
              )}
            </div>
          )}

          {/* Error alert */}
          {error && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-sm text-destructive">
              <span>{error}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setError(undefined)}>
                Đóng
              </Button>
            </div>
          )}

          {/* Document Cards */}
          {isLoading && documents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-muted-foreground gap-2">
              <RefreshCw className="w-6 h-6 animate-spin" aria-hidden="true" />
              <span className="text-sm">Đang tải danh sách tài liệu...</span>
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="rounded-xl border border-dashed bg-card/40 py-12 px-4 text-center text-muted-foreground">
              <Files className="w-8 h-8 mx-auto mb-2 opacity-40" aria-hidden="true" />
              <p className="text-sm font-medium text-foreground">
                {documents.length === 0 ? 'Chưa có tài liệu nào' : 'Không tìm thấy tài liệu phù hợp'}
              </p>
              <p className="text-xs mt-1">
                {documents.length === 0
                  ? 'Hãy tải lên tệp PDF, DOCX hoặc TXT ở phía trên để bắt đầu hỏi đáp RAG.'
                  : 'Thử thay đổi từ khóa tìm kiếm hoặc bộ lọc trạng thái.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <AnimatePresence>
                {filteredDocuments.map((document) => (
                  <DocumentItem
                    key={document.id}
                    document={document}
                    onDelete={handleDelete}
                    onReindex={handleReindexOne}
                    onSelect={selectionMode ? toggleDocumentSelection : undefined}
                    selectionMode={selectionMode}
                    selected={selectedDocuments.includes(document.id)}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}
        </section>
      </div>

      {/* Bulk delete dialog */}
      <Dialog open={showBulkDeleteDialog} onOpenChange={setShowBulkDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Xóa {selectedDocuments.length} tài liệu đã chọn?</DialogTitle>
            <DialogDescription>
              Thao tác này không thể hoàn tác. Toàn bộ tệp và vector đã lập chỉ mục của các tài liệu này sẽ bị xóa.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setShowBulkDeleteDialog(false)}>
              Hủy
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleBulkDelete()}>
              Xóa {selectedDocuments.length} tài liệu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
