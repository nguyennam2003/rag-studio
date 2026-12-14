/**
 * Main App component
 */
import React from 'react'
import { Menu } from 'lucide-react'
import { Sidebar } from '@/components/sidebar/Sidebar'
import { ChatInterface } from '@/components/chat/ChatInterface'
import { ModelSettings } from '@/components/settings/ModelSettings'
import { EvaluationDashboard } from '@/components/evaluation/EvaluationDashboard'
import { Button } from '@/components/ui/button'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { useAppStore } from '@/stores/appStore'

function App() {
  const { sidebarOpen, setSidebarOpen, currentView } = useAppStore()

  return (
    <div className="flex h-screen bg-background text-foreground">
      {/* Sidebar */}
      <Sidebar />

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Header */}
        <header className="flex items-center justify-between p-4 border-b lg:hidden">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSidebarOpen(!sidebarOpen)}
          >
            <Menu className="w-5 h-5" />
          </Button>
          <h1 className="font-semibold">Chat RAG Assistant</h1>
          <ThemeToggle />
        </header>

        {/* Chat interface */}
        <main className="flex-1 overflow-hidden">
          {currentView === 'settings' ? (
            <ModelSettings />
          ) : currentView === 'evaluation' ? (
            <EvaluationDashboard />
          ) : (
            <ChatInterface />
          )}
        </main>
      </div>
    </div>
  )
}

export default App
