/**
 * Zustand store for the evaluation dashboard (datasets, runs, polling of the selected run)
 */
import { create } from 'zustand'
import { apiService } from '@/services/api'
import { EvaluationDataset, EvaluationRunInfo, EvaluationRunRequest } from '@/types'

const POLL_MS = 2000
const FINAL = ['completed', 'failed', 'interrupted']

export const isFinalStatus = (s?: string) => !!s && FINAL.includes(s)

let timer: ReturnType<typeof setInterval> | undefined

interface EvaluationStore {
  datasets: EvaluationDataset[]
  runs: EvaluationRunInfo[]
  selectedRunId?: string
  selectedRun?: EvaluationRunInfo
  error?: string
  starting: boolean
  load: () => Promise<void>
  startRun: (req: EvaluationRunRequest) => Promise<void>
  selectRun: (id: string) => Promise<void>
  refreshSelected: () => Promise<void>
  stopPolling: () => void
}

export const useEvaluationStore = create<EvaluationStore>((set, get) => {
  const startPolling = () => {
    if (timer) clearInterval(timer)
    timer = setInterval(() => { void get().refreshSelected() }, POLL_MS)
  }

  return {
    datasets: [],
    runs: [],
    selectedRunId: undefined,
    selectedRun: undefined,
    error: undefined,
    starting: false,

    load: async () => {
      try {
        const [datasets, runs] = await Promise.all([
          apiService.getEvaluationDatasets(), apiService.getEvaluationRuns()
        ])
        set({ datasets, runs, error: undefined })
        // Resume: show the active (or latest) run
        if (!get().selectedRunId && runs.length > 0) {
          const active = runs.find(r => !isFinalStatus(r.status)) ?? runs[0]
          await get().selectRun(active.id)
        }
      } catch (e) {
        set({ error: apiService.handleApiError(e) })
      }
    },

    startRun: async (req) => {
      set({ starting: true, error: undefined })
      try {
        const { run_id } = await apiService.startEvaluation(req)
        set({ runs: await apiService.getEvaluationRuns() })
        await get().selectRun(run_id)
      } catch (e: any) {
        const msg = apiService.handleApiError(e)
        set({ error: e?.response?.status === 409 ? `Đang có lần chạy khác: ${msg}` : msg })
      } finally {
        set({ starting: false })
      }
    },

    selectRun: async (id) => {
      set({ selectedRunId: id, selectedRun: undefined })
      await get().refreshSelected()
    },

    refreshSelected: async () => {
      const id = get().selectedRunId
      if (!id) return
      try {
        const run = await apiService.getEvaluationRun(id)
        if (get().selectedRunId !== id) return
        set({ selectedRun: run })
        if (isFinalStatus(run.status)) {
          get().stopPolling()
          set({ runs: await apiService.getEvaluationRuns() })
        } else if (!timer) {
          startPolling()
        }
      } catch (e) {
        set({ error: apiService.handleApiError(e) })
      }
    },

    stopPolling: () => {
      if (timer) clearInterval(timer)
      timer = undefined
    }
  }
})
