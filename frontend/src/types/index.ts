// API Response Types
export interface ApiResponse<T = any> {
  data?: T
  message?: string
  error?: string
}

// Document Types
export interface DocumentIndexStatus {
  embedding_key: string
  status: 'pending' | 'processing' | 'ready' | 'failed' | 'stale' | string
  chunk_count: number
  error?: string | null
}

export interface Document {
  id: number
  filename: string
  original_filename: string
  file_size: number
  file_type: string
  mime_type?: string
  is_processed: boolean
  processing_status: ProcessingStatus
  error_message?: string
  content_preview?: string
  chunk_count: number
  word_count: number
  vector_store_id?: string
  embedding_model: string
  created_at: string
  updated_at?: string
  processed_at?: string
  indexes?: DocumentIndexStatus[]
}

export enum ProcessingStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed'
}

export interface DocumentUploadResponse {
  message: string
  document: Document
  upload_id: string
}

export interface DocumentListResponse {
  documents: Document[]
  total: number
  page: number
  size: number
  has_next: boolean
  has_prev: boolean
}

// Chat Types
export interface Message {
  id: number
  conversation_id: number
  content: string
  role: MessageRole
  message_type: MessageType
  sources_used?: SourceDocument[]
  context_chunks?: string[]
  relevance_score?: string
  tokens_used?: number
  processing_time?: string
  model_used?: string
  embedding_model?: string
  latency?: Latency
  created_at: string
}

export interface Latency {
  retrieval_ms: number
  generation_ms: number
  total_ms: number
}

export enum MessageRole {
  USER = 'user',
  ASSISTANT = 'assistant',
  SYSTEM = 'system'
}

export enum MessageType {
  TEXT = 'text',
  FILE = 'file',
  ERROR = 'error'
}

export interface SourceDocument {
  n?: number
  document_id: number
  filename: string
  chunk_id: string
  chunk_index?: number
  score?: number
  snippet?: string
  page?: number
  paragraph_start?: number
  paragraph_end?: number
  // Legacy fields (messages created before RAG Studio)
  relevance_score?: number
  content_snippet?: string
}

export interface Conversation {
  id: number
  session_id: string
  title?: string
  total_messages: number
  is_active: boolean
  created_at: string
  updated_at?: string
  last_message_at?: string
}

export interface ChatRequest {
  message: string
  conversation_id?: number
  session_id?: string
  use_rag?: boolean
  max_tokens?: number
  temperature?: number
  embedding_model?: string
  llm_model?: string
  top_k?: number
  document_ids?: number[]
}

export interface ModelInfo {
  key: string
  model_id: string
  dimension?: number
  runtime?: string
  label: string
  configured: boolean
}

export interface ModelsResponse {
  embeddings: ModelInfo[]
  llms: ModelInfo[]
  defaults: {
    embedding: string
    llm: string
    top_k: number
    chunk_size: number
    chunk_overlap: number
  }
}

export interface ChatResponse {
  message: Message
  conversation: Conversation
  processing_info: {
    tokens_used: number
    processing_time: string
    sources_count: number
    relevance_score: string
  }
}

export interface ConversationListResponse {
  conversations: Conversation[]
  total: number
  page: number
  size: number
  has_next: boolean
  has_prev: boolean
}

export interface ChatHistoryResponse {
  conversation: Conversation
  messages: Message[]
  total_messages: number
}

// WebSocket Types
export interface WebSocketMessage {
  type: 'chat_message' | 'chat_response' | 'typing' | 'error'
  message?: string | Message
  conversation?: Conversation
  processing_info?: any
  status?: string
  error?: string
}

// UI State Types
export interface ChatState {
  messages: Message[]
  conversations: Conversation[]
  currentConversation?: Conversation
  isLoading: boolean
  isTyping: boolean
  error?: string
  sessionId: string
}

export interface DocumentState {
  documents: Document[]
  isUploading: boolean
  uploadProgress: number
  error?: string
  selectedDocuments: number[]
}

export type AppView = 'chat' | 'documents' | 'settings' | 'evaluation'

export interface AppState {
  sidebarOpen: boolean
  darkMode: boolean
  currentView: AppView
}

// Component Props Types
export interface MessageBubbleProps {
  message: Message
  isUser: boolean
  showSources?: boolean
}

export interface DocumentItemProps {
  document: Document
  onDelete?: (id: number) => void
  onSelect?: (id: number) => void
  selected?: boolean
}

export interface FileUploadProps {
  onUpload: (files: File[]) => void
  accept?: string
  multiple?: boolean
  maxSize?: number
}

// Search and Filter Types
export interface SearchFilters {
  query?: string
  document_ids?: number[]
  status_filter?: ProcessingStatus
  date_from?: string
  date_to?: string
}

export interface SearchResult {
  document_id: number
  filename: string
  chunk_id: string
  content: string
  relevance_score: number
  chunk_index: number
}

export interface SearchResponse {
  results: SearchResult[]
  total_results: number
  query: string
}

// Evaluation
export type EvaluationStatus = 'queued' | 'running' | 'completed' | 'failed' | 'interrupted'

export interface EvaluationDataset {
  name: string
  path: string
  items: number
  sha256: string
}

export interface EvaluationSummaryRow {
  run_id: string
  combo: string | null
  embedding: string
  llm: string
  category: 'in_scope' | 'out_of_scope' | null
  n_total: number
  n_valid: number
  n_errors: number
  faithfulness: number | null
  answer_relevancy: number | null
  context_precision: number | null
  context_recall: number | null
  mean_retrieval_ms: number | null
  mean_generation_ms: number | null
  mean_total_ms: number | null
  refusal_rate: number | null
}

export interface EvaluationRunInfo {
  id: string
  status: EvaluationStatus
  progress_done: number
  progress_total: number
  error: string | null
  config: Record<string, any>
  dataset?: string
  embeddings?: string[]
  llms?: string[]
  created_at: string | null
  started_at?: string | null
  finished_at: string | null
  summary?: EvaluationSummaryRow[]
}

export interface EvaluationRunRequest {
  dataset: string
  embeddings: string[]
  llms: string[]
  limit?: number
  top_k?: number
}

export interface EvaluationResultRow {
  run_id: string
  combo: string | null
  embedding: string
  llm: string
  question_id: string
  user_input?: string
  reference?: string | null
  category: 'in_scope' | 'out_of_scope' | null
  answer: string | null
  contexts?: string[]
  citations?: SourceDocument[]
  retrieval_ms?: number | null
  generation_ms?: number | null
  total_ms?: number | null
  faithfulness: number | null
  answer_relevancy: number | null
  context_precision: number | null
  context_recall: number | null
  status: string
  error: string | null
  attempts?: number
}
