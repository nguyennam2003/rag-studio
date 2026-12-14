/**
 * Main App component with unified workspace shell and consistent header
 */
import { useEffect } from 'react'
import { Menu, MessageSquare, Files, BarChart3, Settings } from 'lucide-react'
import { Sidebar } from '@/components/sidebar/Sidebar'
import { ChatInterface } from '@/components/chat/ChatInterface'
import { DocumentList } from '@/components/sidebar/DocumentList'
import { ModelSettings } from '@/components/settings/ModelSettings'
import { EvaluationDashboard } from '@/components/evaluation/EvaluationDashboard'
import { Button } from '@/components/ui/button'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { Toaster } from '@/components/ui/toaster'
import { useAppStore } from '@/stores/appStore'
import { useDocumentStore } from '@/stores/documentStore'
import { useSettingsStore } from '@/stores/settingsStore'
import { apiService } from '@/services/api'
import { AppView } from '@/types'

const VIEW_META: Record<AppView, { title: string; subtitle: string; icon: typeof MessageSquare }> = {
  chat: {
    title: 'Hỏi đáp tài liệu (RAG)',
    subtitle: 'Đặt câu hỏi dựa trên kho tài liệu nội bộ kèm trích dẫn nguồn',
    icon: MessageSquare
  },
  documents: {
    title: 'Quản lý tài liệu',
    subtitle: 'Tải lên PDF/DOCX/TXT, theo dõi phân tích và trạng thái vector index',
    icon: Files
  },
  evaluation: {
    title: 'Đánh giá mô hình RAG',
    subtitle: 'So sánh ma trận Embedding × LLM với Ragas & xuất báo cáo CSV',
    icon: BarChart3
  },
  settings: {
    title: 'Cài đặt mô hình',
    subtitle: 'Chọn mô hình Embedding, LLM mặc định và tham số truy xuất Top-k',
    icon: Settings
  }
}

function App() {
  const { sidebarOpen, setSidebarOpen, currentView } = useAppStore()
  const { setDocuments } = useDocumentStore()
  const { loadModels } = useSettingsStore()

  // Hydrate documents count & model allowlist once on startup
  useEffect(() => {
    void loadModels()
    apiService
      .getDocuments(1, 100)
      .then((res) => setDocuments(res.documents))
      .catch(() => {
        /* Handled individually by views */
      })
  }, [loadModels, setDocuments])

  const meta = VIEW_META[currentView] || VIEW_META.chat
  const ViewIcon = meta.icon

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      {/* Left Navigation Sidebar */}
      <Sidebar />

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Unified Top Header */}
        <header className="h-14 px-4 border-b bg-card/60 backdrop-blur-sm flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden h-9 w-9 shrink-0"
              onClick={() => setSidebarOpen(!sidebarOpen)}
              aria-label="Mở menu điều hướng"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </Button>

            <div className="flex items-center gap-2.5 min-w-0">
              <div className="hidden sm:flex w-8 h-8 rounded-lg bg-muted text-foreground items-center justify-center shrink-0">
                <ViewIcon className="w-4 h-4 text-primary" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="font-semibold text-sm leading-tight truncate">{meta.title}</h1>
                <p className="text-xs text-muted-foreground truncate hidden sm:block">{meta.subtitle}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
          </div>
        </header>

        {/* Active View Content */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {currentView === 'documents' ? (
            <DocumentList />
          ) : currentView === 'settings' ? (
            <ModelSettings />
          ) : currentView === 'evaluation' ? (
            <EvaluationDashboard />
          ) : (
            <ChatInterface />
          )}
        </main>
      </div>

      <Toaster />
    </div>
  )
}

export default App
