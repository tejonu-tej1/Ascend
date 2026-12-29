export type NavSection =
  | 'home'
  | 'chat'
  | 'agents'
  | 'builder'
  | 'projects'
  | 'tasks'
  | 'research'
  | 'library'
  | 'automations'
  | 'talkback'
  | 'history'
  | 'settings';

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  daily_request_limit: number;
  memory_enabled: number;
  default_model: string;
  created_at: string;
}

export interface ModelDescriptor {
  id: string;
  provider: string;
  model: string;
  label: string;
  description: string;
  configured: boolean;
  source: 'user' | 'env' | 'local' | 'none';
}

export interface Agent {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  system_instructions: string;
  model: string;
  tools: string[];
  capabilities: string[];
  knowledge_doc_ids: string[];
  permissions: Record<string, unknown>;
  constraints: { maxSteps?: number; temperature?: number };
  is_builtin: boolean;
  accent: string;
  created_at: string;
  updated_at: string;
}

export interface ToolDef {
  id: string;
  name: string;
  description: string;
  category: string;
  consequential: boolean;
  requiresApprovalByDefault: boolean;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  instructions: string;
  color: string;
  conversation_count?: number;
  document_count?: number;
  task_count?: number;
  created_at: string;
  updated_at: string;
}

export interface Conversation {
  id: string;
  project_id: string | null;
  agent_id: string;
  title: string;
  model: string;
  agent_name?: string;
  agent_accent?: string;
  project_name?: string;
  message_count?: number;
  updated_at: string;
  created_at: string;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  agent_id?: string;
  model?: string;
  attachments?: Array<{ id: string; original_name: string; ext: string }>;
  metadata?: { inputTokens?: number; outputTokens?: number; docsUsed?: string[] };
  created_at: string;
}

export interface DocumentItem {
  id: string;
  project_id: string | null;
  original_name: string;
  mime_type: string;
  ext: string;
  size_bytes: number;
  page_count: number | null;
  excerpt?: string;
  extracted_text?: string;
  char_count?: number;
  summary: string;
  table_count?: number;
  tables?: Array<{ name: string; headers: string[]; rows: string[][] }>;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface DatasetItem {
  id: string;
  name: string;
  document_id?: string | null;
  columns: string[];
  rows?: Array<Record<string, unknown>>;
  stats: {
    rowCount: number;
    columnCount: number;
    duplicateRowCount: number;
    totalMissingCells: number;
    columns: Array<{
      name: string;
      type: 'numeric' | 'categorical' | 'empty';
      count: number;
      missing: number;
      unique: number;
      mean?: number;
      median?: number;
      stdDev?: number;
      min?: number;
      max?: number;
      q1?: number;
      q3?: number;
      sum?: number;
      topValues?: Array<{ value: string; count: number }>;
      histogram?: Array<{ bin: string; count: number }>;
    }>;
    correlations: Array<{ a: string; b: string; r: number }>;
  };
  cleaned_from_id?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface TaskSummary {
  id: string;
  title: string;
  objective: string;
  status: string;
  model: string;
  step_count?: number;
  completed_steps?: number;
  pending_approvals?: number;
  error?: string | null;
  final_deliverable?: string;
  validation_report?: string;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
}

export interface TaskStep {
  id: string;
  step_index: number;
  title: string;
  description: string;
  agent_id: string;
  agent_name: string;
  tool_name: string | null;
  tool_input_json: string;
  requires_approval: number;
  status: string;
  output: string;
  error?: string | null;
  duration_ms?: number | null;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface TaskApproval {
  id: string;
  task_id: string;
  step_id: string;
  action_type: string;
  summary: string;
  payload_json: string;
  status: string;
  decision_note?: string | null;
  created_at: string;
}

export interface TaskLog {
  id: string;
  step_id?: string | null;
  level: string;
  message: string;
  created_at: string;
}

export interface ResearchSession {
  id: string;
  query: string;
  status: string;
  model: string;
  report_markdown: string;
  error?: string | null;
  source_count?: number;
  created_at: string;
  updated_at: string;
}

export interface ResearchSource {
  id: string;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  extracted_content: string;
  access_status: 'fetched' | 'snippet_only' | 'blocked' | 'failed';
  http_status: number | null;
  search_engine: string;
  fetched_at: string;
}

export interface MemoryItem {
  id: string;
  category: 'preference' | 'fact' | 'workflow' | 'constraint' | 'goal';
  title: string;
  content: string;
  source: string;
  enabled: number;
  created_at: string;
  updated_at: string;
}

export interface AutomationItem {
  id: string;
  name: string;
  description: string;
  trigger_type: 'manual' | 'interval' | 'webhook';
  interval_minutes: number | null;
  action_type: 'agent_prompt' | 'autonomous_task';
  agent_id: string;
  prompt: string;
  model: string;
  enabled: number;
  webhook_secret: string | null;
  last_run_at: string | null;
  next_run_at: string | null;
  run_count?: number;
}

export interface AutomationRun {
  id: string;
  automation_id: string;
  automation_name: string;
  trigger_source: string;
  status: string;
  output: string;
  error?: string | null;
  started_at: string;
  completed_at?: string | null;
}

export interface TalkBackSession {
  id: string;
  title: string;
  active_persona: 'ORION' | 'IRIS';
  language: 'en-IN' | 'te-IN' | 'hi-IN';
  message_count?: number;
  updated_at: string;
}

export interface TalkBackMessage {
  id: string;
  session_id: string;
  role: 'user' | 'assistant';
  persona: 'ORION' | 'IRIS' | null;
  language: 'en-IN' | 'te-IN' | 'hi-IN';
  content: string;
  created_at: string;
}
