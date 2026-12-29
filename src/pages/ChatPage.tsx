import { useEffect, useRef, useState } from 'react';
import {
  Brain,
  FileText,
  Paperclip,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api, streamSse, formatRelativeTime } from '../lib/api';
import type { Agent, ChatMessage, Conversation, DocumentItem, ModelDescriptor, NavSection, Project } from '../lib/types';
import { Markdown } from '../components/Markdown';
import { ProviderBanner } from '../components/Ui';

export function ChatPage({
  initialConversationId,
  initialAgentId,
  onClearInitial,
  onNavigate,
}: {
  initialConversationId?: string | null;
  initialAgentId?: string | null;
  onClearInitial?: () => void;
  onNavigate: (s: NavSection) => void;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [models, setModels] = useState<ModelDescriptor[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [docs, setDocs] = useState<DocumentItem[]>([]);

  const [agentId, setAgentId] = useState('builtin_general');
  const [modelId, setModelId] = useState('auto');
  const [projectId, setProjectId] = useState<string>('');
  const [attachedDocIds, setAttachedDocIds] = useState<string[]>([]);
  const [useMemory, setUseMemory] = useState(true);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<{ code?: string; message: string } | null>(null);
  const [showDocPicker, setShowDocPicker] = useState(false);
  const [uploading, setUploading] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadMeta = async () => {
    const [cRes, aRes, mRes, pRes, dRes] = await Promise.all([
      api<{ conversations: Conversation[] }>('/api/chat/conversations'),
      api<{ agents: Agent[] }>('/api/agents'),
      api<{ models: ModelDescriptor[] }>('/api/chat/models'),
      api<{ projects: Project[] }>('/api/projects'),
      api<{ documents: DocumentItem[] }>('/api/documents'),
    ]);
    setConversations(cRes.conversations);
    setAgents(aRes.agents);
    setModels(mRes.models);
    setProjects(pRes.projects);
    setDocs(dRes.documents);
  };

  useEffect(() => {
    void loadMeta();
    const draft = sessionStorage.getItem('ascend_draft_prompt');
    if (draft) {
      setInput(draft);
      sessionStorage.removeItem('ascend_draft_prompt');
    }
  }, []);

  useEffect(() => {
    if (initialConversationId) {
      void openConversation(initialConversationId);
      onClearInitial?.();
    } else if (initialAgentId) {
      setAgentId(initialAgentId);
      onClearInitial?.();
    }
  }, [initialConversationId, initialAgentId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  const openConversation = async (id: string) => {
    setStreamError(null);
    const res = await api<{ conversation: Conversation; messages: ChatMessage[] }>(`/api/chat/conversations/${id}`);
    setActiveConvId(res.conversation.id);
    setAgentId(res.conversation.agent_id || 'builtin_general');
    setModelId(res.conversation.model || 'auto');
    setProjectId(res.conversation.project_id || '');
    setMessages(res.messages);
  };

  const startNewChat = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setActiveConvId(null);
    setMessages([]);
    setAttachedDocIds([]);
    setStreamError(null);
  };

  const deleteConv = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await api(`/api/chat/conversations/${id}`, { method: 'DELETE' });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConvId === id) startNewChat();
  };

  const handleUploadFile = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (projectId) fd.append('projectId', projectId);
      const res = await api<{ document: DocumentItem }>('/api/documents/upload', { method: 'POST', body: fd });
      setDocs((prev) => [res.document, ...prev]);
      setAttachedDocIds((prev) => [...new Set([...prev, res.document.id])]);
    } catch (err) {
      setStreamError({ message: err instanceof Error ? err.message : 'File upload failed.' });
    } finally {
      setUploading(false);
    }
  };

  const sendMessage = async () => {
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    setStreamError(null);
    setInput('');
    setStreaming(true);

    const tempUserId = `tmp_u_${Date.now()}`;
    const tempAsstId = `tmp_a_${Date.now()}`;
    const now = new Date().toISOString();

    setMessages((prev) => [
      ...prev,
      {
        id: tempUserId,
        conversation_id: activeConvId || 'pending',
        role: 'user',
        content: trimmed,
        agent_id: agentId,
        attachments: attachedDocIds
          .map((id) => docs.find((d) => d.id === id))
          .filter(Boolean)
          .map((d) => ({ id: d!.id, original_name: d!.original_name, ext: d!.ext })),
        created_at: now,
      },
      {
        id: tempAsstId,
        conversation_id: activeConvId || 'pending',
        role: 'assistant',
        content: '',
        agent_id: agentId,
        created_at: now,
      },
    ]);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      await streamSse(
        '/api/chat/stream',
        {
          conversationId: activeConvId || undefined,
          message: trimmed,
          agentId,
          model: modelId,
          projectId: projectId || null,
          documentIds: attachedDocIds,
          useMemory,
        },
        (event, data) => {
          if (event === 'meta') {
            if (typeof data.conversationId === 'string') setActiveConvId(data.conversationId);
          } else if (event === 'delta') {
            const chunk = String(data.text || '');
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAsstId ? { ...m, content: m.content + chunk } : m))
            );
          } else if (event === 'done') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAsstId
                  ? {
                      ...m,
                      id: String(data.messageId || m.id),
                      model: String(data.model || modelId),
                      metadata: {
                        inputTokens: Number(data.inputTokens || 0),
                        outputTokens: Number(data.outputTokens || 0),
                      },
                    }
                  : m
              )
            );
            setAttachedDocIds([]);
            void api<{ conversations: Conversation[] }>('/api/chat/conversations').then((r) => setConversations(r.conversations));
          } else if (event === 'error') {
            setStreamError({ code: String(data.code || ''), message: String(data.message || 'Model error') });
            setMessages((prev) => prev.filter((m) => !(m.id === tempAsstId && !m.content)));
          }
        },
        ctrl.signal
      );
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setStreamError({ message: err instanceof Error ? err.message : 'Streaming failed.' });
        setMessages((prev) => prev.filter((m) => !(m.id === tempAsstId && !m.content)));
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const activeAgent = agents.find((a) => a.id === agentId);
  const configuredCount = models.filter((m) => m.configured).length;

  return (
    <div className="h-[calc(100vh-3.5rem)] lg:h-screen flex overflow-hidden">
      {/* Conversations list rail */}
      <aside className="hidden md:flex w-64 shrink-0 border-r border-white/[0.06] bg-black/25 flex-col">
        <div className="p-3 border-b border-white/[0.06]">
          <button
            type="button"
            onClick={startNewChat}
            className="w-full py-2 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.08] text-sm font-medium text-zinc-100 flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>New conversation</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.map((c) => (
            <div
              key={c.id}
              onClick={() => void openConversation(c.id)}
              className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer transition-colors ${
                activeConvId === c.id ? 'bg-violet-600/15 border border-violet-500/25 text-zinc-100' : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200 border border-transparent'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-medium truncate">{c.title}</div>
                <div className="text-[10px] text-zinc-500 truncate mt-0.5">{formatRelativeTime(c.updated_at)}</div>
              </div>
              <button
                type="button"
                onClick={(e) => void deleteConv(c.id, e)}
                className="opacity-0 group-hover:opacity-100 p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                title="Delete conversation"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {conversations.length === 0 && (
            <p className="text-xs text-zinc-600 text-center py-8 px-3">Conversations persist automatically in your workspace.</p>
          )}
        </div>
      </aside>

      {/* Main conversation column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top control strip */}
        <div className="px-4 py-2.5 border-b border-white/[0.06] flex flex-wrap items-center gap-2 bg-black/20">
          <select
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            className="ascend-input rounded-lg px-2.5 py-1.5 text-xs font-medium"
            aria-label="Select agent"
          >
            {agents.map((a) => (
              <option key={a.id} value={a.id} className="bg-zinc-900">
                {a.name}
              </option>
            ))}
          </select>

          <select
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            className="ascend-input rounded-lg px-2.5 py-1.5 text-xs"
            aria-label="Select model"
          >
            <option value="auto" className="bg-zinc-900">
              Auto Model {configuredCount > 0 ? `(${configuredCount} ready)` : '(no key)'}
            </option>
            {models.map((m) => (
              <option key={m.id} value={m.id} className="bg-zinc-900">
                {m.label} {m.configured ? '●' : '(unconfigured)'}
              </option>
            ))}
          </select>

          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="ascend-input rounded-lg px-2.5 py-1.5 text-xs"
            aria-label="Select project"
          >
            <option value="" className="bg-zinc-900">
              No project
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-zinc-900">
                {p.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setUseMemory((v) => !v)}
            className={`ml-auto px-2.5 py-1.5 rounded-lg text-xs inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
              useMemory
                ? 'bg-violet-500/12 border-violet-500/30 text-violet-200'
                : 'bg-white/[0.02] border-white/[0.07] text-zinc-500'
            }`}
            title="Toggle persistent user memory for this message"
          >
            <Brain className="w-3.5 h-3.5" />
            <span>Memory {useMemory ? 'On' : 'Off'}</span>
          </button>
        </div>

        {/* Messages stream */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          <div className="max-w-3xl mx-auto space-y-5">
            {messages.length === 0 && (
              <div className="py-16 text-center">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.07] text-xs text-zinc-300 mb-3">
                  <span className="w-2 h-2 rounded-full" style={{ background: activeAgent?.accent || '#7c3aed' }} />
                  <span>{activeAgent?.name || 'General Assistant'}</span>
                </div>
                <h2 className="text-xl font-semibold tracking-tight text-zinc-100">What are we working on?</h2>
                <p className="text-sm text-zinc-500 mt-1.5 max-w-md mx-auto">
                  {activeAgent?.description || 'Ask complex questions, attach PDF/DOCX/XLSX/PPTX/CSV files, or switch agents at any time.'}
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={
                    m.role === 'user'
                      ? 'max-w-[85%] rounded-2xl rounded-br-md px-4 py-3 bg-violet-600/20 border border-violet-500/25 text-zinc-100 text-sm'
                      : 'w-full rounded-2xl glass-subtle px-5 py-4'
                  }
                >
                  {m.role === 'assistant' && (
                    <div className="flex items-center justify-between gap-2 mb-2 text-[11px] text-zinc-500">
                      <span className="font-medium text-zinc-300">
                        {agents.find((a) => a.id === m.agent_id)?.name || 'Assistant'}
                      </span>
                      {m.model && <span className="font-mono text-[10px]">{m.model}</span>}
                    </div>
                  )}
                  {m.role === 'user' ? (
                    <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                  ) : m.content ? (
                    <Markdown content={m.content} />
                  ) : (
                    <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                      <span>Generating response...</span>
                    </div>
                  )}
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-white/[0.08]">
                      {m.attachments.map((att) => (
                        <span key={att.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/30 text-[11px] text-zinc-300">
                          <FileText className="w-3 h-3" />
                          {att.original_name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {streamError && (
              <ProviderBanner
                message={streamError.message}
                onConfigure={() => onNavigate('settings')}
              />
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="px-4 sm:px-8 pb-5 pt-2 border-t border-white/[0.05] bg-black/20">
          <div className="max-w-3xl mx-auto">
            {attachedDocIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-2">
                {attachedDocIds.map((id) => {
                  const doc = docs.find((d) => d.id === id);
                  if (!doc) return null;
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-xs text-cyan-200"
                    >
                      <FileText className="w-3 h-3" />
                      <span className="max-w-[180px] truncate">{doc.original_name}</span>
                      <button
                        type="button"
                        onClick={() => setAttachedDocIds((prev) => prev.filter((x) => x !== id))}
                        className="hover:text-white cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            {showDocPicker && (
              <div className="mb-2 p-3 rounded-xl glass-panel max-h-48 overflow-y-auto space-y-1">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-medium text-zinc-400">Attach library document or upload new</span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs text-cyan-400 hover:text-cyan-300 cursor-pointer"
                  >
                    {uploading ? 'Uploading...' : '+ Upload file'}
                  </button>
                </div>
                {docs.map((d) => {
                  const active = attachedDocIds.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setAttachedDocIds((prev) => (active ? prev.filter((x) => x !== d.id) : [...prev, d.id]))
                      }
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${
                        active ? 'bg-cyan-500/15 text-cyan-200' : 'text-zinc-300 hover:bg-white/[0.04]'
                      }`}
                    >
                      <span className="truncate">{d.original_name}</span>
                      <span className="uppercase text-[10px] text-zinc-500">{d.ext}</span>
                    </button>
                  );
                })}
                {docs.length === 0 && <p className="text-xs text-zinc-500 py-2">No uploaded documents yet.</p>}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadFile(file);
                e.target.value = '';
              }}
            />

            <div className="glass-panel rounded-2xl p-2 flex items-end gap-2">
              <button
                type="button"
                onClick={() => setShowDocPicker((v) => !v)}
                className="p-2 rounded-xl text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] cursor-pointer transition-colors"
                title="Attach or upload document"
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={`Message ${activeAgent?.name || 'ASCEND'}...`}
                className="flex-1 bg-transparent resize-none max-h-40 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  className="p-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 cursor-pointer"
                  title="Stop streaming"
                >
                  <Square className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!input.trim()}
                  onClick={() => void sendMessage()}
                  className="p-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white cursor-pointer transition-colors"
                  title="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
