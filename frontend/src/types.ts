export type UploadJobStatus =
  | "pending"
  | "parsing"
  | "chunking"
  | "embedding"
  | "indexing"
  | "completed"
  | "failed";

export interface UserInfo {
  id: string;
  username: string;
  email?: string | null;
  is_active: boolean;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
}

export interface KnowledgeBase {
  id: string;
  name: string;
  description?: string | null;
  owner_id: string;
  created_at: string;
  updated_at: string;
  document_count: number;
}

export interface DocumentItem {
  id: string;
  kb_id: string;
  filename: string;
  mime_type: string;
  size: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface Job {
  id: string;
  doc_id: string;
  status: UploadJobStatus;
  progress: number;
  error_code?: string | null;
  error_message?: string | null;
  attempt: number;
  created_at: string;
  updated_at: string;
}

export interface Citation {
  doc_id: string;
  doc_name: string;
  chunk_id: string;
  snippet: string;
  page?: number | null;
  score: number;
}

export interface QaResponse {
  answer: string;
  citations: Citation[];
  conversation_id: string;
  trace_id: string;
  debug_trace?: QaDebugTrace | null;
}

export interface TraceCandidate {
  chunk_id: string;
  doc_id: string;
  doc_name: string;
  snippet: string;
  page?: number | null;
  score: number;
  rank: number;
  source: string;
}

export interface QaDebugTrace {
  normalized_query: string;
  vector_candidates: TraceCandidate[];
  keyword_candidates: TraceCandidate[];
  rrf_candidates: TraceCandidate[];
  rerank_candidates: TraceCandidate[];
}

export interface Conversation {
  id: string;
  kb_id: string;
  user_id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  role: "user" | "assistant";
  content: string;
  citations_json: Citation[];
  created_at: string;
}

export interface ChunkListItem {
  chunk_id: string;
  chunk_index: number;
  token_count: number;
  page?: number | null;
  snippet: string;
}

export interface JobStatusSummary {
  id: string;
  status: UploadJobStatus;
  progress: number;
  attempt: number;
  error_code?: string | null;
  error_message?: string | null;
  updated_at: string;
}

export interface DocumentChunkStatusResponse {
  doc_id: string;
  doc_name: string;
  status: UploadJobStatus | "deleted";
  total_chunks: number;
  offset: number;
  limit: number;
  latest_job?: JobStatusSummary | null;
  items: ChunkListItem[];
}

export interface ChunkSourceItem {
  chunk_id: string;
  chunk_index: number;
  token_count: number;
  page?: number | null;
  content: string;
}

export interface ChunkSourceResponse {
  kb_id: string;
  doc_id: string;
  doc_name: string;
  chunk: ChunkSourceItem;
  prev_chunks: ChunkSourceItem[];
  next_chunks: ChunkSourceItem[];
}

export interface AuditItem {
  id: string;
  user_id?: string | null;
  action: string;
  resource_type: string;
  resource_id: string;
  trace_id: string;
  payload_json: Record<string, unknown>;
  created_at: string;
}
