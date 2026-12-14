/**
 * Main sidebar component: unified navigation + conversation history
 */
import { X, Plus, MessageSquare, Files, Settings, BarChart3, Sparkles } from 'lucide-react'
import { ConversationList } from './ConversationList'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/appStore'
import { useChatStore } from '@/stores/chatStore'
import { useDocumentStore } from '@/stores/documentStore'
import { AppView } from '@/types'
import { cn } from '@/lib/utils'

interface SidebarProps {
  className?: string
}

export function Sidebar({ className }: SidebarProps) {
  const { sidebarOpen, setSidebarOpen, currentView, setCurrentView } = useAppStore()
  const { startNewConversation } = useChatStore()
  const { documents } = useDocumentStore()

  const handleNewChat = () => {
    startNewConversation()
    setCurrentView('chat')
    setSidebarOpen(false)
  }

  const handleNavClick = (view: AppView) => {
    setCurrentView(view)
    setSidebarOpen(false)
  }

  const navItems: Array<{
    id: AppView
    label: string
    icon: typeof MessageSquare
    badge?: number
  }> = [
    { id: 'chat', label: 'Hỏi đáp RAG', icon: MessageSquare },
    { id: 'documents', label: 'Tài liệu', icon: Files, badge: documents.length || undefined },
    { id: 'evaluation', label: 'Đánh giá mô hình', icon: BarChart3 },
    { id: 'settings', label: 'Cài đặt mô hình', icon: Settings }
  ]

  return (
    <>
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-[1px] z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar rail */}
      <aside
        aria-label="Thanh điều hướng chính"
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-72 bg-card border-r flex flex-col transition-transform duration-200 ease-out',
          'lg:static lg:z-auto lg:translate-x-0 shrink-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full',
          className
        )}
      >
        {/* Brand Header */}
        <div className="h-14 px-4 border-b flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => handleNavClick('chat')}
            className="flex items-center gap-2.5 text-left rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div className="w-8 h-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shadow-sm">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <div className="font-semibold text-sm leading-tight tracking-tight">RAG Studio</div>
              <div className="text-[11px] text-muted-foreground leading-tight">Trợ lý tài liệu nội bộ</div>
            </div>
          </button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="lg:hidden h-8 w-8"
            onClick={() => setSidebarOpen(false)}
            aria-label="Đóng menu"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Primary CTA + Navigation */}
        <div className="p-3 border-b space-y-3 shrink-0">
          <Button
            type="button"
            className="w-full justify-center gap-2 font-medium shadow-sm"
            size="sm"
            onClick={handleNewChat}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Cuộc trò chuyện mới
          </Button>

          <nav className="space-y-1" aria-label="Chuyển màn hình">
            {navItems.map((item) => {
              const Icon = item.icon
              const active = currentView === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active
                      ? 'bg-primary/12 text-primary dark:bg-primary/15'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={cn(
                        'text-[11px] px-1.5 py-0.5 rounded-full font-medium tabular-nums',
                        active
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground'
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Conversation History */}
        <div className="flex-1 min-h-0 flex flex-col">
          <ConversationList className="flex-1" />
        </div>
      </aside>
    </>
  )
}
