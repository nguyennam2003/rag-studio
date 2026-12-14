/**
 * Zustand store for global application state
 */
import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'
import { AppState, AppView } from '@/types'

interface AppStore extends AppState {
  setSidebarOpen: (open: boolean) => void
  toggleSidebar: () => void
  setDarkMode: (darkMode: boolean) => void
  toggleDarkMode: () => void
  setCurrentView: (view: AppView) => void
  resetAppState: () => void
}

const initialState: AppState = {
  sidebarOpen: false,
  darkMode: true,
  currentView: 'chat'
}

export const useAppStore = create<AppStore>()(
  devtools(
    persist(
      (set) => ({
        ...initialState,
        setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
        toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
        setDarkMode: (darkMode) => set({ darkMode }),
        toggleDarkMode: () => set((state) => ({ darkMode: !state.darkMode })),
        setCurrentView: (currentView) => set({ currentView }),
        resetAppState: () => set(initialState)
      }),
      {
        name: 'app-store',
        partialize: (state) => ({
          currentView: state.currentView
        })
      }
    ),
    { name: 'AppStore' }
  )
)
