/**
 * Zustand store for chat state management
 */
import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'
import { Message, Conversation, ChatState } from '@/types'
import { generateSessionId } from '@/lib/utils'

interface ChatStore extends ChatState {
  scopedDocumentIds: number[]
  toggleScopedDocument: (documentId: number) => void
  setScopedDocumentIds: (documentIds: number[]) => void
  clearScopedDocuments: () => void

  setMessages: (messages: Message[]) => void
  addMessage: (message: Message) => void
  updateMessage: (messageId: number, updates: Partial<Message>) => void
  removeMessage: (messageId: number) => void
  clearMessages: () => void
  assignPendingMessagesToConversation: (conversationId: number) => void

  setConversations: (conversations: Conversation[]) => void
  addConversation: (conversation: Conversation) => void
  updateConversation: (conversationId: number, updates: Partial<Conversation>) => void
  removeConversation: (conversationId: number) => void
  setCurrentConversation: (conversation: Conversation | undefined) => void

  setLoading: (loading: boolean) => void
  setTyping: (typing: boolean) => void
  setError: (error: string | undefined) => void

  getCurrentMessages: () => Message[]
  getConversationById: (id: number) => Conversation | undefined
  getMessagesByConversation: (conversationId: number) => Message[]

  startNewConversation: () => void
  resetState: () => void
}

const initialState: ChatState & { scopedDocumentIds: number[] } = {
  messages: [],
  conversations: [],
  currentConversation: undefined,
  isLoading: false,
  isTyping: false,
  error: undefined,
  sessionId: generateSessionId(),
  scopedDocumentIds: []
}

export const useChatStore = create<ChatStore>()(
  devtools(
    persist(
      (set, get) => ({
        ...initialState,

        toggleScopedDocument: (documentId) =>
          set((state) => {
            const exists = state.scopedDocumentIds.includes(documentId)
            return {
              scopedDocumentIds: exists
                ? state.scopedDocumentIds.filter((id) => id !== documentId)
                : [...state.scopedDocumentIds, documentId]
            }
          }),

        setScopedDocumentIds: (scopedDocumentIds) => set({ scopedDocumentIds }),

        clearScopedDocuments: () => set({ scopedDocumentIds: [] }),

        setMessages: (messages) => set({ messages }),

        addMessage: (message) =>
          set((state) => ({
            messages: [...state.messages, message]
          })),

        updateMessage: (messageId, updates) =>
          set((state) => ({
            messages: state.messages.map((msg) =>
              msg.id === messageId ? { ...msg, ...updates } : msg
            )
          })),

        removeMessage: (messageId) =>
          set((state) => ({
            messages: state.messages.filter((msg) => msg.id !== messageId)
          })),

        clearMessages: () => set({ messages: [] }),

        assignPendingMessagesToConversation: (conversationId) =>
          set((state) => ({
            messages: state.messages.map((msg) =>
              msg.conversation_id === 0 ? { ...msg, conversation_id: conversationId } : msg
            )
          })),

        setConversations: (conversations) => set({ conversations }),

        addConversation: (conversation) =>
          set((state) => ({
            conversations: state.conversations.some((c) => c.id === conversation.id)
              ? state.conversations.map((c) => (c.id === conversation.id ? conversation : c))
              : [conversation, ...state.conversations]
          })),

        updateConversation: (conversationId, updates) =>
          set((state) => {
            const exists = state.conversations.some((c) => c.id === conversationId)
            const conversations = exists
              ? state.conversations.map((conv) =>
                  conv.id === conversationId ? { ...conv, ...updates } : conv
                )
              : [{ ...(updates as Conversation), id: conversationId }, ...state.conversations]
            return {
              conversations,
              currentConversation:
                state.currentConversation?.id === conversationId
                  ? { ...state.currentConversation, ...updates }
                  : state.currentConversation
            }
          }),

        removeConversation: (conversationId) =>
          set((state) => ({
            conversations: state.conversations.filter((conv) => conv.id !== conversationId),
            currentConversation:
              state.currentConversation?.id === conversationId ? undefined : state.currentConversation,
            messages:
              state.currentConversation?.id === conversationId ? [] : state.messages
          })),

        setCurrentConversation: (conversation) =>
          set((state) => ({
            currentConversation: conversation,
            messages:
              conversation && state.currentConversation?.id === conversation.id
                ? state.messages
                : []
          })),

        setLoading: (isLoading) => set({ isLoading }),
        setTyping: (isTyping) => set({ isTyping }),
        setError: (error) => set({ error }),

        getCurrentMessages: () => {
          const state = get()
          if (!state.currentConversation) {
            return state.messages.filter((msg) => msg.conversation_id === 0)
          }
          return state.messages.filter(
            (msg) => msg.conversation_id === state.currentConversation!.id || msg.conversation_id === 0
          )
        },

        getConversationById: (id) => {
          return get().conversations.find((conv) => conv.id === id)
        },

        getMessagesByConversation: (conversationId) => {
          return get().messages.filter((msg) => msg.conversation_id === conversationId)
        },

        startNewConversation: () =>
          set({
            currentConversation: undefined,
            messages: [],
            error: undefined,
            isLoading: false,
            isTyping: false,
            sessionId: generateSessionId()
          }),

        resetState: () =>
          set({
            ...initialState,
            sessionId: generateSessionId()
          })
      }),
      {
        name: 'chat-store',
        partialize: (state) => ({
          conversations: state.conversations,
          currentConversation: state.currentConversation,
          sessionId: state.sessionId
        })
      }
    ),
    { name: 'ChatStore' }
  )
)
