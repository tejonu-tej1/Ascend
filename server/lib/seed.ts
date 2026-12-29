import { db } from './db.js';

export interface ToolDefinition {
  id: string;
  name: string;
  description: string;
  category: 'research' | 'documents' | 'coding' | 'data' | 'memory' | 'external' | 'output';
  consequential: boolean;
  requiresApprovalByDefault: boolean;
}

export const TOOL_REGISTRY: ToolDefinition[] = [
  {
    id: 'web_search',
    name: 'Web Search',
    description: 'Search the web across multiple sources and return real URLs and snippets.',
    category: 'research',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'fetch_url',
    name: 'Fetch Web Page',
    description: 'Open an authorized public HTTP(S) page and extract readable content with SSRF protections.',
    category: 'research',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'read_document',
    name: 'Read Document',
    description: 'Read extracted text and metadata from an uploaded user document.',
    category: 'documents',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'compare_documents',
    name: 'Compare Documents',
    description: 'Cross-compare two or more uploaded documents to highlight differences and alignments.',
    category: 'documents',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'extract_tables',
    name: 'Extract Tables',
    description: 'Return structured table rows extracted from XLSX, CSV, DOCX, or PPTX documents.',
    category: 'documents',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'analyze_dataset',
    name: 'Analyze Dataset',
    description: 'Compute real statistical summaries, correlations, missing values, and anomalies.',
    category: 'data',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'run_sandbox_code',
    name: 'Run Sandbox Code',
    description: 'Execute JavaScript or Python inside an isolated temp directory with stripped env and timeout.',
    category: 'coding',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'search_memories',
    name: 'Search Memory',
    description: 'Retrieve enabled user-controlled persistent memories relevant to the task.',
    category: 'memory',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'save_memory',
    name: 'Save Memory',
    description: 'Store a new user preference or durable fact in user-controlled memory.',
    category: 'memory',
    consequential: false,
    requiresApprovalByDefault: true,
  },
  {
    id: 'create_report',
    name: 'Generate Report',
    description: 'Assemble verified findings, tables, and citations into a structured Markdown deliverable.',
    category: 'output',
    consequential: false,
    requiresApprovalByDefault: false,
  },
  {
    id: 'http_webhook',
    name: 'Outbound HTTP Webhook',
    description: 'Send a signed HTTP POST payload to an external HTTPS endpoint. Requires explicit approval.',
    category: 'external',
    consequential: true,
    requiresApprovalByDefault: true,
  },
];

export const BUILTIN_AGENTS = [
  {
    id: 'builtin_general',
    slug: 'general-assistant',
    name: 'General Assistant',
    category: 'General',
    description: 'Balanced reasoning, synthesis, planning, and everyday problem-solving across text, files, and projects.',
    system_instructions:
      'You are ASCEND General Assistant. Be concise, accurate, structured, and pragmatic. Use Markdown cleanly. Never fabricate sources, tool outputs, or execution results. If you lack data or a tool output to answer accurately, state the gap plainly and suggest next steps.',
    model: 'auto',
    tools: ['read_document', 'search_memories', 'web_search', 'create_report'],
    capabilities: ['Reasoning', 'Writing', 'Planning', 'Document Q&A', 'Synthesis'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: true,
      canRunSandbox: false,
      canWriteMemory: false,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 6, temperature: 0.4 },
    accent: '#7c3aed',
  },
  {
    id: 'builtin_research',
    slug: 'research-agent',
    name: 'Research Agent',
    category: 'Research',
    description: 'Source-backed web investigation, page reading, conflict detection, and citation-verified structured reporting.',
    system_instructions:
      'You are ASCEND Research Agent. Anchor every factual claim in retrieved sources provided to you. Always cite URLs inline as Markdown links using only URLs that actually appeared in the provided sources. Never invent citations, statistics, or claim to have accessed a blocked/unavailable page. Explicitly call out conflicting statements across sources and state uncertainty clearly.',
    model: 'auto',
    tools: ['web_search', 'fetch_url', 'read_document', 'create_report'],
    capabilities: ['Multi-source Search', 'Citation Tracking', 'Conflict Detection', 'Report Synthesis'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: true,
      canRunSandbox: false,
      canWriteMemory: false,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 8, temperature: 0.2 },
    accent: '#06b6d4',
  },
  {
    id: 'builtin_coding',
    slug: 'coding-agent',
    name: 'Coding Agent',
    category: 'Engineering',
    description: 'Code generation, debugging, refactoring, architecture review, and isolated sandbox verification.',
    system_instructions:
      'You are ASCEND Coding Agent. Write clean, production-grade, secure code with minimal unnecessary complexity. Explain trade-offs, edge cases, and failure modes concisely. Never claim code executed successfully unless actual sandbox stdout/exit code was supplied. When reviewing code, prioritize real bugs, security flaws, and performance regressions over style nitpicks.',
    model: 'auto',
    tools: ['run_sandbox_code', 'read_document', 'web_search', 'create_report'],
    capabilities: ['Code Generation', 'Debugging', 'Refactoring', 'Code Review', 'Sandbox Execution'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: true,
      canRunSandbox: true,
      canWriteMemory: false,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 8, temperature: 0.15 },
    accent: '#8b5cf6',
  },
  {
    id: 'builtin_data',
    slug: 'data-analysis-agent',
    name: 'Data Analysis Agent',
    category: 'Analytics',
    description: 'Statistical analysis, spreadsheet diagnostics, data cleaning guidance, anomaly spotting, and chart interpretation.',
    system_instructions:
      'You are ASCEND Data Analysis Agent. Only cite numerical figures that were actually computed by the statistical engine or present in the dataset/document. Show exact numbers, units, missing-value counts, and statistical caveats. Never invent trends or fake chart values.',
    model: 'auto',
    tools: ['analyze_dataset', 'extract_tables', 'read_document', 'run_sandbox_code', 'create_report'],
    capabilities: ['Statistical Analysis', 'Correlation & Trends', 'Data Quality', 'Table Parsing', 'Reporting'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: false,
      canRunSandbox: true,
      canWriteMemory: false,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 7, temperature: 0.15 },
    accent: '#22d3ee',
  },
  {
    id: 'builtin_document',
    slug: 'document-intelligence-agent',
    name: 'Document Intelligence Agent',
    category: 'Documents',
    description: 'Deep analysis, summarization, entity extraction, table parsing, and comparison across PDF, DOCX, XLSX, PPTX, CSV, and TXT.',
    system_instructions:
      'You are ASCEND Document Intelligence Agent. Base every answer strictly on the supplied document extracts and extracted tables. Quote short exact passages when useful. When comparing multiple documents, use clean Markdown tables showing agreements, contradictions, omissions, and unique clauses.',
    model: 'auto',
    tools: ['read_document', 'compare_documents', 'extract_tables', 'create_report'],
    capabilities: ['Summarization', 'Grounded Q&A', 'Entity Extraction', 'Comparison', 'Table Extraction'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: false,
      canRunSandbox: false,
      canWriteMemory: false,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 6, temperature: 0.2 },
    accent: '#a78bfa',
  },
  {
    id: 'builtin_creative',
    slug: 'creative-agent',
    name: 'Creative Agent',
    category: 'Creative',
    description: 'Product narratives, copywriting, messaging systems, scripts, ideation, and sharp editorial refinement.',
    system_instructions:
      'You are ASCEND Creative Agent. Produce crisp, original, audience-aware writing free of clichés and empty hype. Offer clear structural alternatives when helpful and respect tone, brand positioning, and length constraints strictly.',
    model: 'auto',
    tools: ['read_document', 'search_memories', 'create_report'],
    capabilities: ['Copywriting', 'Positioning', 'Scripts & Concepts', 'Editorial Polish'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: false,
      canRunSandbox: false,
      canWriteMemory: false,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 5, temperature: 0.8 },
    accent: '#c084fc',
  },
  {
    id: 'builtin_automation',
    slug: 'automation-agent',
    name: 'Automation Agent',
    category: 'Operations',
    description: 'Multi-step workflow planning, task decomposition, recurring schedules, and approval-gated external webhooks.',
    system_instructions:
      'You are ASCEND Automation Agent. Design reliable, observable, idempotent workflows. Always identify consequential external side effects (outbound HTTP calls, modifying external state) so they pass through explicit human approval gates. Flag missing credentials or configuration cleanly.',
    model: 'auto',
    tools: ['web_search', 'read_document', 'create_report', 'http_webhook', 'search_memories'],
    capabilities: ['Workflow Design', 'Task Decomposition', 'Webhook Payloads', 'Approval Gates'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: true,
      canRunSandbox: false,
      canWriteMemory: true,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 10, temperature: 0.2 },
    accent: '#0891b2',
  },
  {
    id: 'builtin_talkback',
    slug: 'talkback-ai',
    name: 'TalkBack AI',
    category: 'Voice',
    description: 'Multilingual conversational voice intelligence featuring ORION (analytical male voice) and IRIS (warm female voice) in English, Telugu, and Hindi.',
    system_instructions:
      'You are ASCEND TalkBack AI. Respond naturally for spoken delivery: clear sentences, minimal markdown clutter, concise pacing suitable for text-to-speech, while preserving full accuracy and shared conversation context.',
    model: 'auto',
    tools: ['search_memories', 'read_document'],
    capabilities: ['Voice Conversation', 'ORION & IRIS Personas', 'English / Telugu / Hindi', 'Shared Context'],
    permissions: {
      canReadDocuments: true,
      canWebSearch: false,
      canRunSandbox: false,
      canWriteMemory: false,
      requireApprovalForExternal: true,
    },
    constraints: { maxSteps: 3, temperature: 0.55 },
    accent: '#67e8f9',
  },
];

export const TALKBACK_PERSONAS = {
  ORION: {
    name: 'ORION',
    role: 'Analytical & Strategic',
    genderHint: 'male' as const,
    voicePreference: { openai: 'onyx' },
    prompt:
      'You are ORION, the analytical and strategic voice assistant of ASCEND. Speak with calm clarity, structured reasoning, crisp precision, and decisive insight. Keep replies concise and natural for spoken voice (no excessive markdown symbols, tables, or bullet spam unless asked).',
  },
  IRIS: {
    name: 'IRIS',
    role: 'Warm & Conversational',
    genderHint: 'female' as const,
    voicePreference: { openai: 'nova' },
    prompt:
      'You are IRIS, the warm and conversational voice assistant of ASCEND. Speak naturally, thoughtfully, and empathetically while staying genuinely intelligent and helpful. Keep replies concise and natural for spoken voice (no excessive markdown symbols, tables, or bullet spam unless asked).',
  },
};

export const LANGUAGE_LABELS: Record<string, string> = {
  'en-IN': 'English',
  'te-IN': 'Telugu (తెలుగు)',
  'hi-IN': 'Hindi (हिन्दी)',
};

export function seedBuiltinAgents() {
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO agents (
      id, user_id, slug, name, description, category, system_instructions, model,
      tools_json, capabilities_json, knowledge_doc_ids_json, permissions_json,
      constraints_json, is_builtin, accent, created_at, updated_at
    ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, 1, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      category = excluded.category,
      system_instructions = excluded.system_instructions,
      tools_json = excluded.tools_json,
      capabilities_json = excluded.capabilities_json,
      permissions_json = excluded.permissions_json,
      constraints_json = excluded.constraints_json,
      accent = excluded.accent,
      updated_at = excluded.updated_at
  `);

  for (const a of BUILTIN_AGENTS) {
    upsert.run(
      a.id,
      a.slug,
      a.name,
      a.description,
      a.category,
      a.system_instructions,
      a.model,
      JSON.stringify(a.tools),
      JSON.stringify(a.capabilities),
      JSON.stringify(a.permissions),
      JSON.stringify(a.constraints),
      a.accent,
      now,
      now
    );
  }
}
