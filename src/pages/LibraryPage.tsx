import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileText,
  GitCompare,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, formatBytes, formatRelativeTime } from '../lib/api';
import type { DocumentItem, NavSection, Project } from '../lib/types';
import { Markdown } from '../components/Markdown';
import { PageHeader, ProviderBanner } from '../components/Ui';

export function LibraryPage({ onNavigate }: { onNavigate: (s: NavSection) => void }) {
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProject, setSelectedProject] = useState('');
  const [activeDoc, setActiveDoc] = useState<DocumentItem | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [question, setQuestion] = useState('');
  const [analysisResult, setAnalysisResult] = useState('');
  const [analysisErr, setAnalysisErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [viewMode, setViewMode] = useState<'text' | 'tables'>('text');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = async () => {
    const q = selectedProject ? `?projectId=${encodeURIComponent(selectedProject)}` : '';
    const [dRes, pRes] = await Promise.all([
      api<{ documents: DocumentItem[] }>(`/api/documents${q}`),
      api<{ projects: Project[] }>('/api/projects'),
    ]);
    setDocs(dRes.documents);
    setProjects(pRes.projects);
  };

  useEffect(() => {
    void load();
  }, [selectedProject]);

  const openDoc = async (id: string) => {
    setAnalysisResult('');
    setAnalysisErr('');
    const res = await api<{ document: DocumentItem }>(`/api/documents/${id}`);
    setActiveDoc(res.document);
    setViewMode(res.document.tables && res.document.tables.length > 0 ? 'tables' : 'text');
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    setAnalysisErr('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (selectedProject) fd.append('projectId', selectedProject);
      const res = await api<{ document: DocumentItem }>('/api/documents/upload', { method: 'POST', body: fd });
      await load();
      await openDoc(res.document.id);
    } catch (err) {
      setAnalysisErr(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const runAction = async (action: 'summary' | 'extract' | 'qa' | 'report') => {
    if (!activeDoc) return;
    setBusy(true);
    setAnalysisErr('');
    setAnalysisResult('');
    try {
      const res = await api<{ result: string }>(`/api/documents/${activeDoc.id}/analyze`, {
        method: 'POST',
        body: JSON.stringify({ action, question }),
      });
      setAnalysisResult(res.result);
      if (action === 'summary') setActiveDoc({ ...activeDoc, summary: res.result });
    } catch (err) {
      setAnalysisErr(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setBusy(false);
    }
  };

  const runCompare = async () => {
    if (compareIds.length < 2) return;
    setBusy(true);
    setAnalysisErr('');
    setAnalysisResult('');
    try {
      const res = await api<{ result: string }>('/api/documents/compare', {
        method: 'POST',
        body: JSON.stringify({ documentIds: compareIds }),
      });
      setAnalysisResult(res.result);
    } catch (err) {
      setAnalysisErr(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setBusy(false);
    }
  };

  const assignProject = async (docId: string, projectId: string) => {
    await api(`/api/documents/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify({ projectId: projectId || null }),
    });
    await load();
  };

  const remove = async (id: string) => {
    await api(`/api/documents/${id}`, { method: 'DELETE' });
    setCompareIds((prev) => prev.filter((x) => x !== id));
    if (activeDoc?.id === id) setActiveDoc(null);
    await load();
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-8">
      <PageHeader
        title="Library"
        subtitle="Document Intelligence for PDF, DOCX, XLSX, PPTX, CSV, and TXT — parsing, table extraction, comparison, Q&A, and project organization."
        action={
          <div className="flex items-center gap-2">
            <select
              value={selectedProject}
              onChange={(e) => setSelectedProject(e.target.value)}
              className="ascend-input rounded-xl px-3 py-2 text-xs"
            >
              <option value="" className="bg-zinc-900">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id} className="bg-zinc-900">{p.name}</option>
              ))}
            </select>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUpload(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{uploading ? 'Parsing...' : 'Upload Document'}</span>
            </button>
          </div>
        }
      />

      {compareIds.length >= 2 && (
        <div className="mb-4 p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-between gap-3">
          <span className="text-xs text-cyan-200">{compareIds.length} documents selected for comparison</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void runCompare()}
              className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <GitCompare className="w-3.5 h-3.5" /> Compare Selected
            </button>
          </div>
        </div>
      )}

      {analysisErr && (
        <div className="mb-4">
          <ProviderBanner message={analysisErr} onConfigure={() => onNavigate('settings')} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 space-y-2">
          {docs.map((d) => {
            const isChecked = compareIds.includes(d.id);
            return (
              <div
                key={d.id}
                onClick={() => void openDoc(d.id)}
                className={`p-3.5 rounded-xl border cursor-pointer transition-colors ${
                  activeDoc?.id === d.id ? 'bg-violet-600/12 border-violet-500/35' : 'glass-subtle hover:border-white/15'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() =>
                      setCompareIds((prev) => (isChecked ? prev.filter((x) => x !== d.id) : [...prev, d.id]))
                    }
                    className="mt-1 accent-cyan-500 cursor-pointer"
                    title="Select for comparison"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-100 truncate">{d.original_name}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void remove(d.id);
                        }}
                        className="text-zinc-600 hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-zinc-500 mt-1">
                      <span className="uppercase px-1.5 py-0.5 rounded bg-white/[0.05] text-zinc-300">{d.ext}</span>
                      <span>{formatBytes(d.size_bytes)}</span>
                      {d.table_count ? <span>{d.table_count} tables</span> : null}
                      <span>{formatRelativeTime(d.created_at)}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {docs.length === 0 && (
            <div className="glass-subtle rounded-2xl p-8 text-center">
              <FileText className="w-6 h-6 text-zinc-500 mx-auto mb-2" />
              <p className="text-xs text-zinc-400">No documents uploaded yet.</p>
              <p className="text-[11px] text-zinc-500 mt-1">CSV & XLSX files automatically sync with Data Intelligence.</p>
            </div>
          )}
        </div>

        <div className="lg:col-span-8 space-y-4">
          {analysisResult && (
            <div className="glass-panel rounded-2xl p-5 border border-violet-500/25">
              <h3 className="text-xs font-medium uppercase tracking-wider text-violet-300 mb-3">Intelligence Output</h3>
              <Markdown content={analysisResult} />
            </div>
          )}

          {activeDoc ? (
            <div className="glass-panel rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.06]">
                <div>
                  <h2 className="text-base font-semibold text-zinc-100">{activeDoc.original_name}</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {activeDoc.ext.toUpperCase()} · {formatBytes(activeDoc.size_bytes)}
                    {activeDoc.page_count ? ` · ${activeDoc.page_count} pages/slides/sheets` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={activeDoc.project_id || ''}
                    onChange={(e) => void assignProject(activeDoc.id, e.target.value)}
                    className="ascend-input rounded-lg px-2 py-1 text-xs"
                  >
                    <option value="" className="bg-zinc-900">Unassigned</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id} className="bg-zinc-900">{p.name}</option>
                    ))}
                  </select>
                  <a
                    href={`/api/documents/${activeDoc.id}/download`}
                    className="px-2.5 py-1.5 rounded-lg glass-subtle text-xs text-zinc-200 inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Download
                  </a>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction('summary')}
                  className="px-3 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/30 text-violet-200 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Summarize
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction('extract')}
                  className="px-3 py-1.5 rounded-lg glass-subtle hover:border-white/20 text-zinc-200 text-xs cursor-pointer"
                >
                  Extract Key Info
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction('report')}
                  className="px-3 py-1.5 rounded-lg glass-subtle hover:border-white/20 text-zinc-200 text-xs cursor-pointer"
                >
                  Structured Report
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction('qa');
                }}
                className="flex gap-2"
              >
                <input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask a grounded question about this document..."
                  className="ascend-input flex-1 rounded-xl px-3 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy || !question.trim()}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 text-xs text-zinc-100 cursor-pointer"
                >
                  Ask
                </button>
              </form>

              <div className="flex items-center gap-2 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setViewMode('text')}
                  className={`px-2.5 py-1 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer ${
                    viewMode === 'text' ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-500'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" /> Extracted Text
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('tables')}
                  className={`px-2.5 py-1 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer ${
                    viewMode === 'tables' ? 'bg-white/[0.1] text-zinc-100' : 'text-zinc-500'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" /> Tables ({activeDoc.tables?.length || 0})
                </button>
              </div>

              {viewMode === 'text' ? (
                <pre className="max-h-96 overflow-auto p-4 rounded-xl bg-black/40 border border-white/[0.06] text-xs font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed">
                  {activeDoc.extracted_text || 'No text extracted from this file.'}
                </pre>
              ) : (
                <div className="space-y-4 max-h-96 overflow-auto">
                  {activeDoc.tables?.length ? (
                    activeDoc.tables.map((tbl, idx) => (
                      <div key={idx} className="rounded-xl border border-white/[0.07] overflow-hidden">
                        <div className="px-3 py-2 bg-white/[0.03] text-xs font-medium text-zinc-300 border-b border-white/[0.06]">
                          {tbl.name} ({tbl.rows.length} rows)
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-[11px]">
                            <thead>
                              <tr className="border-b border-white/[0.05] text-zinc-400">
                                {tbl.headers.map((h, hi) => (
                                  <th key={hi} className="text-left p-2 font-medium whitespace-nowrap">{h}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/[0.04]">
                              {tbl.rows.slice(0, 50).map((r, ri) => (
                                <tr key={ri} className="text-zinc-300">
                                  {r.map((cell, ci) => (
                                    <td key={ci} className="p-2 whitespace-nowrap">{cell}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-zinc-500 py-4 text-center">No structured tables detected in this document.</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="glass-subtle rounded-2xl p-10 text-center text-xs text-zinc-500">
              Select or upload a document to inspect extracted text, tables, summaries, and Q&A.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
