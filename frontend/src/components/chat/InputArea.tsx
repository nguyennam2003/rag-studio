/**
 * Chat input area with working quick file upload, quick RAG settings popover, and send action
 */
import React, { useState, useRef, useEffect } from 'react'
import { Send, Paperclip, Settings, Loader2, Minus, Plus, ArrowUpRight, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ModelSelector } from './ModelSelector'
import { useAppStore } from '@/stores/appStore'
import { useDocumentStore } from '@/stores/documentStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { toast } from '@/stores/toastStore'
import { apiService } from '@/services/api'
import { cn } from '@/lib/utils'

interface InputAreaProps {
  onSendMessage: (message: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}

const MAX_LENGTH = 2000
const ACCEPTED_EXTS = ['.pdf', '.docx', '.txt']

export function InputArea({
  onSendMessage,
  disabled = false,
  placeholder = 'Nhập câu hỏi về tài liệu của bạn...',
  className
}: InputAreaProps) {
  const [message, setMessage] = useState('')
  const [showQuickSettings, setShowQuickSettings] = useState(false)
  const [uploadingName, setUploadingName] = useState<string | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const { setCurrentView } = useAppStore()
  const { addDocument } = useDocumentStore()
  const { topK, setTopK, models } = useSettingsStore()

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setShowQuickSettings(false)
      }
    }
    if (showQuickSettings) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [showQuickSettings])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = message.trim()
    if (!trimmed || disabled || message.length > MAX_LENGTH) return
    onSendMessage(trimmed)
    setMessage('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit(e)
    }
  }

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      const scrollHeight = textareaRef.current.scrollHeight
      textareaRef.current.style.height = `${Math.min(scrollHeight, 140)}px`
    }
  }, [message])

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return

    for (const file of files) {
      const lower = file.name.toLowerCase()
      const validType = ACCEPTED_EXTS.some((ext) => lower.endsWith(ext))
      if (!validType) {
        toast.error(`Không hỗ trợ "${file.name}"`, 'Chỉ chấp nhận tệp PDF, DOCX, TXT.')
        continue
      }
      if (file.size > 20 * 1024 * 1024) {
        toast.error(`Tệp "${file.name}" quá lớn`, 'Dung lượng tối đa là 20 MB.')
        continue
      }

      try {
        setUploadingName(file.name)
        const res = await apiService.uploadDocumentWithProgress(file)
        addDocument(res.document)
        toast.success('Đã tải tài liệu lên', `${file.name} đang được lập chỉ mục.`)
      } catch (err) {
        toast.error(`Tải lên thất bại: ${file.name}`, apiService.handleApiError(err))
      } finally {
        setUploadingName(null)
      }
    }
  }

  const overLimit = message.length > MAX_LENGTH

  return (
    <div className={cn('border-t bg-card/50 backdrop-blur-sm px-4 py-3', className)}>
      <ModelSelector />

      <form onSubmit={handleSubmit} className="max-w-4xl mx-auto relative">
        {/* Quick Settings Popover */}
        {showQuickSettings && (
          <div
            ref={popoverRef}
            className="absolute right-0 bottom-full mb-2 w-72 rounded-xl border bg-popover text-popover-foreground p-3.5 shadow-lg z-30 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Tham số truy xuất nhanh</span>
              <button
                type="button"
                onClick={() => setShowQuickSettings(false)}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Đóng cài đặt nhanh"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Số đoạn truy xuất (Top-k)</span>
                <span className="font-mono font-semibold">{topK}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-7 w-7"
                  disabled={topK <= 1}
                  onClick={() => setTopK(topK - 1)}
                  aria-label="Giảm Top-k"
                >
                  <Minus className="w-3 h-3" aria-hidden="true" />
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
                  className="h-7 w-7"
                  disabled={topK >= 10}
                  onClick={() => setTopK(topK + 1)}
                  aria-label="Tăng Top-k"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div className="text-[11px] text-muted-foreground border-t pt-2 flex items-center justify-between">
              <span>
                Chunk: {models?.defaults.chunk_size ?? 500} / {models?.defaults.chunk_overlap ?? 100}
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowQuickSettings(false)
                  setCurrentView('settings')
                }}
                className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
              >
                Cài đặt đầy đủ
                <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Hidden file input for quick upload */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.txt"
          multiple
          className="hidden"
          onChange={(e) => void handleFileChange(e)}
        />

        {uploadingName && (
          <div className="mb-2 inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-medium">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            Đang tải lên {uploadingName}...
          </div>
        )}

        {/* Integrated Composer Box */}
        <div className="flex items-end gap-2 rounded-2xl border border-input bg-background p-2 shadow-xs focus-within:ring-2 focus-within:ring-ring focus-within:border-transparent transition-shadow">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground hover:text-foreground"
            disabled={disabled || uploadingName !== null}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Tải tài liệu lên kho kiến thức"
            title="Tải tài liệu lên (PDF, DOCX, TXT)"
          >
            {uploadingName ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Paperclip className="w-4 h-4" aria-hidden="true" />
            )}
          </Button>

          <textarea
            ref={textareaRef}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            disabled={disabled}
            rows={1}
            aria-label="Nội dung câu hỏi"
            className={cn(
              'flex-1 min-h-[38px] max-h-[140px] py-2 px-1 bg-transparent text-sm resize-none focus:outline-none',
              'placeholder:text-muted-foreground disabled:opacity-50 scrollbar-thin'
            )}
          />

          <div className="flex items-center gap-1 shrink-0">
            <Button
              type="button"
              variant={showQuickSettings ? 'secondary' : 'ghost'}
              size="icon"
              className="h-9 w-9 rounded-xl text-muted-foreground hover:text-foreground"
              onClick={() => setShowQuickSettings(!showQuickSettings)}
              aria-label="Cài đặt truy xuất nhanh"
              aria-expanded={showQuickSettings}
              title="Cài đặt truy xuất nhanh (Top-k)"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </Button>

            <Button
              type="submit"
              size="icon"
              className="h-9 w-9 rounded-xl"
              disabled={disabled || !message.trim() || overLimit}
              aria-label="Gửi câu hỏi"
              title="Gửi (Enter)"
            >
              {disabled ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-4 h-4" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between mt-1.5 px-1 text-[11px] text-muted-foreground">
          <span>Enter để gửi • Shift + Enter để xuống dòng</span>
          {message.length > 0 && (
            <span className={cn('tabular-nums', overLimit && 'text-destructive font-medium')}>
              {message.length}/{MAX_LENGTH}
            </span>
          )}
        </div>
      </form>
    </div>
  )
}
