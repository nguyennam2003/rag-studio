/**
 * Component to display list of conversations/chat history
 */
import React, { useEffect, useState } from 'react'
import { MessageSquare, Trash2, Edit2, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useChatStore } from '@/stores/chatStore'
import { useAppStore } from '@/stores/appStore'
import { toast } from '@/stores/toastStore'
import { cn, formatRelativeDate } from '@/lib/utils'
import { apiService } from '@/services/api'
import { Conversation } from '@/types'

interface ConversationListProps {
  className?: string
}

export function ConversationList({ className }: ConversationListProps) {
  const {
    conversations,
    currentConversation,
    setConversations,
    setCurrentConversation,
    removeConversation,
    updateConversation,
    setMessages
  } = useChatStore()
  const { setCurrentView, setSidebarOpen } = useAppStore()

  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [loadingId, setLoadingId] = useState<number | null>(null)

  useEffect(() => {
    void loadConversations()
  }, [])

  const loadConversations = async () => {
    try {
      const response = await apiService.getConversations(1, 50)
      setConversations(response.conversations || [])
    } catch (error) {
      console.error('Failed to load conversations:', error)
    }
  }

  const handleSelectConversation = async (conversation: Conversation) => {
    if (editingId === conversation.id) return
    try {
      setLoadingId(conversation.id)
      setCurrentConversation(conversation)
      const response = await apiService.getConversationHistory(conversation.id)
      setMessages(response.messages || [])
      setCurrentView('chat')
      setSidebarOpen(false)
    } catch (error) {
      toast.error('Không thể tải lịch sử trò chuyện', apiService.handleApiError(error))
    } finally {
      setLoadingId(null)
    }
  }

  const handleDeleteConversation = async (conversationId: number, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await apiService.deleteConversation(conversationId)
      removeConversation(conversationId)
      toast.success('Đã xóa cuộc trò chuyện')
    } catch (error) {
      toast.error('Xóa cuộc trò chuyện thất bại', apiService.handleApiError(error))
    }
  }

  const handleStartEdit = (conversation: Conversation, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditingId(conversation.id)
    setEditingTitle(conversation.title || 'Cuộc trò chuyện chưa đặt tên')
  }

  const handleSaveEdit = async (conversationId: number, e?: React.MouseEvent | React.KeyboardEvent) => {
    e?.stopPropagation()
    const trimmed = editingTitle.trim()
    if (!trimmed) {
      toast.error('Tiêu đề không được để trống')
      return
    }
    try {
      await apiService.updateConversationTitle(conversationId, trimmed)
      updateConversation(conversationId, { title: trimmed })
      setEditingId(null)
      setEditingTitle('')
      toast.success('Đã đổi tên cuộc trò chuyện')
    } catch (error) {
      toast.error('Đổi tên thất bại', apiService.handleApiError(error))
    }
  }

  const handleCancelEdit = (e?: React.MouseEvent | React.KeyboardEvent) => {
    e?.stopPropagation()
    setEditingId(null)
    setEditingTitle('')
  }

  return (
    <div className={cn('flex flex-col h-full min-h-0', className)}>
      <div className="px-4 pt-3 pb-2 flex items-center justify-between shrink-0">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Lịch sử trò chuyện
        </span>
        {conversations.length > 0 && (
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {conversations.length}
          </span>
        )}
      </div>

      {conversations.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-4 py-8 text-center text-muted-foreground">
          <MessageSquare className="w-7 h-7 mb-2 opacity-40" aria-hidden="true" />
          <p className="text-xs font-medium">Chưa có cuộc trò chuyện nào</p>
          <p className="text-[11px] mt-1 opacity-80">Nhập câu hỏi để bắt đầu</p>
        </div>
      ) : (
        <ScrollArea className="flex-1 px-2 pb-3">
          <div className="space-y-1">
            {conversations.map((conversation) => {
              const isSelected = currentConversation?.id === conversation.id
              const isEditing = editingId === conversation.id
              const isLoadingItem = loadingId === conversation.id

              return (
                <div
                  key={conversation.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectConversation(conversation)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !isEditing) {
                      e.preventDefault()
                      void handleSelectConversation(conversation)
                    }
                  }}
                  className={cn(
                    'group flex items-center gap-2 px-2.5 py-2 rounded-lg border border-transparent cursor-pointer transition-colors',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected
                      ? 'bg-accent text-accent-foreground border-border/60'
                      : 'hover:bg-accent/60 text-foreground/90',
                    isLoadingItem && 'opacity-60'
                  )}
                >
                  <MessageSquare
                    className={cn(
                      'w-3.5 h-3.5 shrink-0',
                      isSelected ? 'text-primary' : 'text-muted-foreground'
                    )}
                    aria-hidden="true"
                  />

                  <div className="flex-1 min-w-0">
                    {isEditing ? (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              void handleSaveEdit(conversation.id, e)
                            } else if (e.key === 'Escape') {
                              e.preventDefault()
                              handleCancelEdit(e)
                            }
                          }}
                          className="w-full min-w-0 px-2 py-1 text-xs rounded border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                          aria-label="Tên cuộc trò chuyện"
                          autoFocus
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 shrink-0 text-emerald-500 hover:text-emerald-600"
                          onClick={(e) => void handleSaveEdit(conversation.id, e)}
                          aria-label="Lưu tên"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6 shrink-0"
                          onClick={(e) => handleCancelEdit(e)}
                          aria-label="Hủy đổi tên"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="text-xs font-medium truncate">
                          {conversation.title || 'Cuộc trò chuyện mới'}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-muted-foreground">
                          <span>{formatRelativeDate(conversation.last_message_at || conversation.created_at)}</span>
                          <span>•</span>
                          <span>{conversation.total_messages || 0} tin</span>
                        </div>
                      </>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex items-center gap-0.5 shrink-0 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={(e) => handleStartEdit(conversation, e)}
                        aria-label="Đổi tên cuộc trò chuyện"
                        title="Đổi tên"
                      >
                        <Edit2 className="w-3 h-3" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-muted-foreground hover:text-destructive"
                        onClick={(e) => void handleDeleteConversation(conversation.id, e)}
                        aria-label="Xóa cuộc trò chuyện"
                        title="Xóa"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </ScrollArea>
      )}
    </div>
  )
}
