/**
 * Zustand store for model settings (embedding / LLM / top-k)
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { ModelsResponse } from '@/types'
import { apiService } from '@/services/api'

interface SettingsStore {
  embeddingModel: string
  llmModel: string
  topK: number
  models?: ModelsResponse
  modelsError?: string
  loadModels: () => Promise<void>
  setEmbeddingModel: (key: string) => void
  setLlmModel: (key: string) => void
  setTopK: (k: number) => void
}

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set, get) => ({
      embeddingModel: 'bge-m3',
      llmModel: 'gemini',
      topK: 5,
      models: undefined,
      modelsError: undefined,

      loadModels: async () => {
        try {
          const models = await apiService.getModels()
          const s = get()
          // Fall back to backend defaults if a persisted key no longer exists
          const embeddingModel = models.embeddings.some(m => m.key === s.embeddingModel)
            ? s.embeddingModel : models.defaults.embedding
          const llmModel = models.llms.some(m => m.key === s.llmModel)
            ? s.llmModel : models.defaults.llm
          set({ models, modelsError: undefined, embeddingModel, llmModel })
        } catch (error) {
          set({ modelsError: apiService.handleApiError(error) })
        }
      },

      setEmbeddingModel: (embeddingModel) => set({ embeddingModel }),
      setLlmModel: (llmModel) => set({ llmModel }),
      setTopK: (k) => set({ topK: Math.min(10, Math.max(1, Math.round(k) || 5)) })
    }),
    {
      name: 'rag-settings',
      partialize: (s) => ({
        embeddingModel: s.embeddingModel,
        llmModel: s.llmModel,
        topK: s.topK
      })
    }
  )
)
