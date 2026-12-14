/**
 * Main chat interface component
 */
import { useEffect, useRef, useState, useCallback } from 'react'
import { AnimatePresence } from 'framer-motion'
import { AlertCircle, RefreshCw, Sparkles, Files, Wifi, WifiOff, ArrowRight } from 'lucide-react'
import { MessageBubble } from './MessageBubble'
import { TypingIndicator } from './TypingIndicator'
import { InputArea } from './InputArea'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/stores/chatStore'
import { useDocumentStore } from '@/stores/documentStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { useAppStore } from '@/stores/appStore'
import { toast } from '@/stores/toastStore'
import { webSocketService } from '@/services/websocket'
import { apiService } from '@/services/api'
import { Message, MessageRole, MessageType } from '@/types'
import { cn } from '@/lib/utils'

interface ChatInterfaceProps {
  className?: string
}

const SAMPLE_PROMPTS = [
  'Tóm tắt những quy định chính trong các tài liệu đã tải lên.',
  'Điều kiện xét miễn giảm học phí gồm những trường hợp nào?',
  'Quy chế đánh giá kết quả rèn luyện sinh viên quy định ra sao?',
  'Sinh viên cần đạt điều kiện gì để tốt nghiệp đại học?'
]

export function ChatInterface({ className }: ChatInterfaceProps) {
  const scrollAreaRef = useRef<HTMLDivElement>(null)
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'connecting' | 'disconnected'>('connecting')

  const {
    messages,
    currentConversation,
    isLoading,
    isTyping,
    error,
    sessionId,
    addMessage,
    updateConversation,
    setCurrentConversation,
    assignPendingMessagesToConversation,
    setLoading,
    setTyping,
    setError,
    getCurrentMessages
  } = useChatStore()

  const { getDocumentStats } = useDocumentStore()
  const { setCurrentView } = useAppStore()
  const docStats = getDocumentStats()

  const scrollToBottom = () => {
    if (scrollAreaRef.current) {
      const scrollElement = scrollAreaRef.current.querySelector('[data-radix-scroll-area-viewport]')
      if (scrollElement) {
        scrollElement.scrollTop = scrollElement.scrollHeight
      }
    }
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, isTyping])

  const connectWebSocket = useCallback(() => {
    setConnectionStatus('connecting')
    webSocketService.connect(sessionId, {
      onConnect: () => {
        setConnectionStatus('connected')
        setError(undefined)
      },
      onDisconnect: () => {
        setConnectionStatus('disconnected')
      },
      onMessage: (message: Message) => {
        const st = useChatStore.getState()
        const conversationId = st.currentConversation?.id || message.conversation_id || 0
        if (conversationId && !st.currentConversation) {
          assignPendingMessagesToConversation(conversationId)
        }
        addMessage({
          ...message,
          conversation_id: conversationId
        })
        setTyping(false)
        setLoading(false)
      },
      onTypingStart: () => {
        setTyping(true)
      },
      onTypingStop: () => {
        setTyping(false)
      },
      onError: (errMsg: string) => {
        const st = useChatStore.getState()
        if (st.isLoading) {
          addMessage({
            id: Date.now() + 1,
            conversation_id: st.currentConversation?.id || 0,
            content: errMsg,
            role: MessageRole.ASSISTANT,
            message_type: MessageType.ERROR,
            created_at: new Date().toISOString()
          })
        }
        setError(errMsg)
        setTyping(false)
        setLoading(false)
      },
      onConversationUpdate: (conversation) => {
        const st = useChatStore.getState()
        assignPendingMessagesToConversation(conversation.id)
        updateConversation(conversation.id, conversation)
        if (!st.currentConversation) {
          setCurrentConversation(conversation)
        }
      }
    })
  }, [
    sessionId,
    addMessage,
    assignPendingMessagesToConversation,
    setCurrentConversation,
    setError,
    setLoading,
    setTyping,
    updateConversation
  ])

  useEffect(() => {
    connectWebSocket()
    return () => {
      webSocketService.disconnect()
    }
  }, [connectWebSocket])

  const handleSendMessage = async (messageContent: string) => {
    if (!messageContent.trim() || isLoading) return

    try {
      setLoading(true)
      setError(undefined)
      const { embeddingModel, llmModel, topK } = useSettingsStore.getState()
      const { scopedDocumentIds } = useChatStore.getState()
      const { documents } = useDocumentStore.getState()
      const validIds = new Set(documents.map((d) => d.id))
      const documentIds = scopedDocumentIds.filter((id) => validIds.has(id))
      const convId = currentConversation?.id

      const userMessage: Message = {
        id: Date.now(),
        conversation_id: convId || 0,
        content: messageContent,
        role: MessageRole.USER,
        message_type: MessageType.TEXT,
        created_at: new Date().toISOString()
      }

      addMessage(userMessage)

      if (webSocketService.isConnected()) {
        webSocketService.sendMessage(messageContent, convId, {
          useRag: true,
          embeddingModel,
          llmModel,
          topK,
          documentIds: documentIds.length > 0 ? documentIds : undefined
        })
      } else {
        const response = await apiService.sendMessage({
          message: messageContent,
          conversation_id: convId,
          session_id: sessionId,
          use_rag: true,
          embedding_model: embeddingModel,
          llm_model: llmModel,
          top_k: topK,
          document_ids: documentIds.length > 0 ? documentIds : undefined
        })

        if (response.conversation) {
          assignPendingMessagesToConversation(response.conversation.id)
          updateConversation(response.conversation.id, response.conversation)
          if (!currentConversation) {
            setCurrentConversation(response.conversation)
          }
        }
        addMessage(response.message)
        setLoading(false)
      }
    } catch (err) {
      const msg = apiService.handleApiError(err)
      setError(msg)
      setLoading(false)
    }
  }

  const handleCopyMessage = (content: string) => {
    void navigator.clipboard.writeText(content)
    toast.success('Đã sao chép nội dung')
  }

  const currentMessages = getCurrentMessages()
  const hasMessages = currentMessages.length > 0

  return (
    <div className={cn('flex flex-col h-full bg-background', className)}>
      {/* Status strip */}
      <div className="px-4 py-1.5 border-b bg-muted/30 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 text-muted-foreground min-w-0">
          {currentConversation ? (
            <span className="truncate font-medium text-foreground/80">
              {currentConversation.title || 'Cuộc trò chuyện đang mở'}
            </span>
          ) : (
            <span>Cuộc trò chuyện mới</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {connectionStatus === 'connected' ? (
            <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Realtime</span>
            </span>
          ) : (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{connectionStatus === 'connecting' ? 'Đang kết nối...' : 'Chế độ REST dự phòng'}</span>
              </span>
              {connectionStatus === 'disconnected' && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={connectWebSocket}
                  className="h-6 px-2 text-[11px]"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  Kết nối lại
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="bg-destructive/10 border-b border-destructive/30 px-4 py-2">
          <div className="flex items-center gap-2 max-w-4xl mx-auto text-xs sm:text-sm text-destructive">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{error}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setError(undefined)}
              className="h-7 px-2 text-xs"
            >
              Đóng
            </Button>
          </div>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <ScrollArea ref={scrollAreaRef} className="h-full">
          <div className="max-w-4xl mx-auto px-4 py-6">
            {!hasMessages ? (
              <div className="flex flex-col items-center justify-center min-h-[380px] text-center space-y-6">
                <div className="space-y-3 max-w-lg">
                  <div className="w-12 h-12 rounded-2xl bg-primary/12 text-primary border border-primary/20 flex items-center justify-center mx-auto">
                    <Sparkles className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <h2 className="text-xl font-semibold tracking-tight">
                    Trợ lý Hỏi đáp Tài liệu RAG Studio
                  </h2>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    Đặt câu hỏi bằng tiếng Việt dựa trên kho tài liệu nội bộ. Hệ thống sẽ truy xuất các đoạn liên quan và trả lời kèm trích dẫn nguồn chính xác.
                  </p>
                </div>

                {/* Readiness prompt when no documents are processed */}
                {docStats.processed === 0 && (
                  <div className="w-full max-w-lg rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
                    <div className="flex items-start gap-2.5">
                      <Files className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="text-xs">
                        <div className="font-medium text-foreground">Chưa có tài liệu nào được lập chỉ mục</div>
                        <p className="text-muted-foreground mt-0.5">
                          Tải lên tệp PDF, DOCX hoặc TXT để trợ lý có dữ liệu trả lời chính xác.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0"
                      onClick={() => setCurrentView('documents')}
                    >
                      Quản lý tài liệu
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                )}

                {/* Sample Prompts */}
                <div className="w-full max-w-2xl space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">Gợi ý câu hỏi nhanh</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                    {SAMPLE_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={isLoading}
                        onClick={() => void handleSendMessage(prompt)}
                        className="p-3 rounded-xl border bg-card hover:bg-accent hover:border-primary/40 text-xs leading-relaxed text-foreground/90 transition-colors text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5 pb-4">
                <AnimatePresence>
                  {currentMessages.map((message) => (
                    <MessageBubble
                      key={message.id}
                      message={message}
                      onCopy={handleCopyMessage}
                    />
                  ))}
                </AnimatePresence>

                {isTyping && <TypingIndicator />}
              </div>
            )}
          </div>
        </ScrollArea>
      </div>

      {/* Composer */}
      <InputArea
        onSendMessage={(msg) => void handleSendMessage(msg)}
        disabled={isLoading}
        placeholder={
          currentConversation
            ? 'Nhập câu hỏi tiếp theo...'
            : 'Nhập câu hỏi về tài liệu của bạn...'
        }
      />
    </div>
  )
}
