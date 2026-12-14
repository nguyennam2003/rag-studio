/**
 * Message bubble component with markdown rendering, copy feedback, and interactive citation preview dialog
 */
import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { motion } from 'framer-motion'
import {
  Copy,
  Check,
  ExternalLink,
  FileText,
  ChevronDown,
  ChevronRight,
  Bot,
  User,
  Clock,
  Files
} from 'lucide-react'
import { Message, MessageRole, MessageType, SourceDocument } from '@/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useAppStore } from '@/stores/appStore'
import { toast } from '@/stores/toastStore'
import { cn, formatDate } from '@/lib/utils'
import { formatCitation } from '@/lib/citations'

interface MessageBubbleProps {
  message: Message
  showSources?: boolean
  onCopy?: (content: string) => void
}

const REFUSAL_TEXT = 'Không tìm thấy thông tin này trong tài liệu.'

export function MessageBubble({ message, showSources = true, onCopy }: MessageBubbleProps) {
  const isUser = message.role === MessageRole.USER
  const isAssistant = message.role === MessageRole.ASSISTANT
  const isError = message.message_type === MessageType.ERROR
  const [isSourcesExpanded, setIsSourcesExpanded] = useState(false)
  const [copied, setCopied] = useState(false)
  const [selectedSource, setSelectedSource] = useState<{ source: SourceDocument; index: number } | null>(null)
  const { setCurrentView } = useAppStore()

  const handleCopy = () => {
    if (onCopy) {
      onCopy(message.content)
    } else {
      void navigator.clipboard.writeText(message.content)
      toast.success('Đã sao chép tin nhắn')
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const renderSources = () => {
    if (isAssistant && message.content.trim() === REFUSAL_TEXT) return null
    if (!showSources || !message.sources_used || message.sources_used.length === 0) {
      return null
    }

    return (
      <div className="mt-3 pt-2.5 border-t border-border/60">
        <button
          type="button"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
          onClick={() => setIsSourcesExpanded(!isSourcesExpanded)}
          aria-expanded={isSourcesExpanded}
        >
          {isSourcesExpanded ? (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <FileText className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
          <span>Nguồn trích dẫn ({message.sources_used.length})</span>
          {message.relevance_score && message.relevance_score !== 'None' && (
            <span
              className={cn(
                'px-1.5 py-0.5 rounded text-[11px] font-medium',
                message.relevance_score === 'High' &&
                  'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
                message.relevance_score === 'Medium' &&
                  'bg-amber-500/12 text-amber-700 dark:text-amber-300',
                message.relevance_score === 'Low' && 'bg-destructive/12 text-destructive'
              )}
            >
              {message.relevance_score}
            </span>
          )}
        </button>

        {isSourcesExpanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
            className="space-y-2 mt-2"
          >
            {message.sources_used.map((source: SourceDocument, i: number) => {
              const citeNum = source.n ?? i + 1
              const score = source.score ?? source.relevance_score
              const snippet = source.snippet ?? source.content_snippet

              return (
                <div
                  key={`${source.document_id}-${source.chunk_id}-${i}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedSource({ source, index: citeNum })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setSelectedSource({ source, index: citeNum })
                    }
                  }}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg border border-border/70 bg-background/70 hover:border-primary/40 hover:bg-accent/40 text-xs cursor-pointer transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-primary/12 text-primary font-mono font-semibold text-[11px] shrink-0 mt-0.5">
                    [{citeNum}]
                  </span>

                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-foreground truncate">
                      {formatCitation(source)}
                    </div>
                    {snippet && (
                      <p className="text-muted-foreground line-clamp-2 mt-1 leading-relaxed">
                        {snippet}
                      </p>
                    )}
                    {score != null && (
                      <div className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
                        Độ tương đồng: <strong className="text-foreground">{score.toFixed(3)}</strong>
                      </div>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0 text-muted-foreground hover:text-primary"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSelectedSource({ source, index: citeNum })
                    }}
                    aria-label={`Xem chi tiết nguồn [${citeNum}]`}
                    title="Xem đoạn trích dẫn"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </div>
              )
            })}
          </motion.div>
        )}
      </div>
    )
  }

  const renderProcessingInfo = () => {
    if (!isAssistant || isError) return null
    const hasPair = message.model_used || message.embedding_model || message.latency
    if (!message.processing_time && !hasPair) return null

    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
        {hasPair && (
          <span className="inline-flex items-center gap-1">
            {[
              message.model_used,
              message.embedding_model,
              message.latency ? `${Math.round(message.latency.total_ms)} ms` : undefined
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        )}
        {!message.latency && message.processing_time && (
          <span>{message.processing_time}</span>
        )}
        {message.tokens_used != null && message.tokens_used > 0 && (
          <span>• {message.tokens_used} tokens</span>
        )}
      </div>
    )
  }

  return (
    <>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className={cn(
          'flex gap-3 max-w-4xl',
          isUser ? 'ml-auto flex-row-reverse' : 'mr-auto'
        )}
      >
        {/* Avatar */}
        <div
          className={cn(
            'shrink-0 w-8 h-8 rounded-full flex items-center justify-center border',
            isUser
              ? 'bg-primary text-primary-foreground border-primary'
              : isError
                ? 'bg-destructive/12 text-destructive border-destructive/30'
                : 'bg-primary/12 text-primary border-primary/20'
          )}
          aria-hidden="true"
        >
          {isUser ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
        </div>

        {/* Message content */}
        <div className={cn('flex-1 min-w-0', isUser ? 'text-right' : 'text-left')}>
          <div
            className={cn(
              'inline-block max-w-full px-4 py-3 rounded-2xl relative group text-left shadow-xs',
              isUser
                ? 'bg-primary text-primary-foreground rounded-tr-sm'
                : isError
                  ? 'bg-destructive/10 text-destructive border border-destructive/30 rounded-tl-sm'
                  : 'bg-card border text-card-foreground rounded-tl-sm'
            )}
          >
            <div className="pr-7">
              {isUser ? (
                <p className="m-0 text-sm leading-relaxed whitespace-pre-wrap break-words">
                  {message.content}
                </p>
              ) : (
                <ReactMarkdown
                  className="markdown-content"
                  components={{
                    p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                    code: ({ inline, children, ...props }: any) =>
                      inline ? (
                        <code
                          className="bg-muted px-1.5 py-0.5 rounded text-xs font-mono"
                          {...props}
                        >
                          {children}
                        </code>
                      ) : (
                        <pre className="bg-muted/80 border p-3 rounded-lg overflow-x-auto my-2">
                          <code className="text-xs font-mono" {...props}>
                            {children}
                          </code>
                        </pre>
                      )
                  }}
                >
                  {message.content}
                </ReactMarkdown>
              )}
            </div>

            {/* Copy button */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                'absolute top-2 right-2 h-7 w-7 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity',
                isUser
                  ? 'text-primary-foreground/80 hover:text-primary-foreground hover:bg-white/15'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              onClick={handleCopy}
              aria-label="Sao chép nội dung tin nhắn"
              title={copied ? 'Đã sao chép' : 'Sao chép'}
            >
              {copied ? (
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </Button>

            {/* Sources inside assistant card for cleaner visual grouping */}
            {renderSources()}
          </div>

          {/* Timestamp & Processing telemetry */}
          <div
            className={cn(
              'mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground',
              isUser ? 'justify-end' : 'justify-start'
            )}
          >
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 opacity-70" aria-hidden="true" />
              {formatDate(message.created_at)}
            </span>
            {renderProcessingInfo()}
          </div>
        </div>
      </motion.div>

      {/* Source Citation Preview Dialog */}
      <Dialog
        open={selectedSource !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedSource(null)
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-primary/12 text-primary font-mono text-xs">
                [{selectedSource?.index}]
              </span>
              <span className="truncate">
                {selectedSource ? formatCitation(selectedSource.source) : ''}
              </span>
            </DialogTitle>
            <DialogDescription>
              Đoạn ngữ cảnh được hệ thống truy xuất từ kho tài liệu
            </DialogDescription>
          </DialogHeader>

          {selectedSource && (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-2 text-xs">
                {selectedSource.source.chunk_id && (
                  <span className="px-2 py-1 rounded-md bg-muted font-mono">
                    chunk: {selectedSource.source.chunk_id}
                  </span>
                )}
                {(selectedSource.source.score ?? selectedSource.source.relevance_score) != null && (
                  <span className="px-2 py-1 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 font-medium tabular-nums">
                    Similarity:{' '}
                    {(selectedSource.source.score ?? selectedSource.source.relevance_score)!.toFixed(4)}
                  </span>
                )}
              </div>

              <div className="rounded-xl border bg-muted/50 p-4 text-sm leading-relaxed max-h-72 overflow-y-auto whitespace-pre-wrap">
                {selectedSource.source.snippet ??
                  selectedSource.source.content_snippet ??
                  'Không có nội dung trích đoạn.'}
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSelectedSource(null)
                setCurrentView('documents')
              }}
            >
              <Files className="w-4 h-4" aria-hidden="true" />
              Mở kho tài liệu
            </Button>
            <Button type="button" onClick={() => setSelectedSource(null)}>
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
