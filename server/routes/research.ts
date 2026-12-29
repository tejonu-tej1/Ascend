import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { newId } from '../lib/crypto.js';
import { requireAuth, logUsage } from '../lib/auth.js';
import { multiSourceWebSearch, fetchPageSafely } from '../lib/research.js';
import { generateText, ProviderNotConfiguredError } from '../lib/llm.js';

export const researchRouter = Router();
researchRouter.use(requireAuth);

researchRouter.get('/', (req, res) => {
  const sessions = db
    .prepare(`
      SELECT r.*, (SELECT COUNT(*) FROM research_sources s WHERE s.research_id = r.id) as source_count
      FROM research_sessions r
      WHERE r.user_id = ?
      ORDER BY r.created_at DESC
      LIMIT 60
    `)
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    sessions: sessions.map((s) => ({
      ...s,
      conflicts: JSON.parse(String(s.conflicts_json || '[]')),
      key_findings: JSON.parse(String(s.key_findings_json || '[]')),
    })),
  });
});

researchRouter.get('/:id', (req, res) => {
  const session = db.prepare('SELECT * FROM research_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!session) {
    res.status(404).json({ error: 'Research session not found.' });
    return;
  }
  const sources = db
    .prepare('SELECT * FROM research_sources WHERE research_id = ? AND user_id = ? ORDER BY fetched_at ASC')
    .all(req.params.id, req.user!.id);

  res.json({
    session: {
      ...session,
      conflicts: JSON.parse(String(session.conflicts_json || '[]')),
      key_findings: JSON.parse(String(session.key_findings_json || '[]')),
    },
    sources,
  });
});

const runSchema = z.object({
  query: z.string().min(3).max(600),
  maxSources: z.number().int().min(2).max(10).default(6),
  projectId: z.string().nullable().optional(),
  model: z.string().default('auto'),
});

researchRouter.post('/run', async (req, res) => {
  const parsed = runSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid research query.' });
    return;
  }
  const { query, maxSources, projectId, model } = parsed.data;
  const userId = req.user!.id;
  const researchId = newId('res');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO research_sessions (id, user_id, project_id, query, status, model, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'searching', ?, ?, ?)
  `).run(researchId, userId, projectId || null, query, model, now, now);

  try {
    const search = await multiSourceWebSearch(userId, query, maxSources);
    const savedSources: Array<{
      id: string;
      title: string;
      url: string;
      domain: string;
      snippet: string;
      extracted_content: string;
      access_status: string;
      http_status: number | null;
      search_engine: string;
      fetched_at: string;
    }> = [];

    const insertSource = db.prepare(`
      INSERT INTO research_sources (
        id, research_id, user_id, title, url, domain, snippet, extracted_content,
        access_status, http_status, search_engine, fetched_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Fetch up to 5 top URLs in parallel with SSRF safety
    const targets = search.results.slice(0, maxSources);
    const fetchedResults = await Promise.all(targets.map((r) => fetchPageSafely(r.url, 6000)));

    for (let i = 0; i < targets.length; i++) {
      const r = targets[i];
      const f = fetchedResults[i];
      const srcId = newId('src');
      const fetchedAt = new Date().toISOString();
      const accessStatus = f.accessStatus === 'fetched' ? 'fetched' : f.accessStatus === 'blocked' ? 'blocked' : r.snippet ? 'snippet_only' : 'failed';
      const content = f.content || r.snippet || '';
      insertSource.run(
        srcId,
        researchId,
        userId,
        f.title || r.title,
        r.url,
        r.domain,
        r.snippet,
        content,
        accessStatus,
        f.httpStatus,
        r.engine,
        fetchedAt
      );
      savedSources.push({
        id: srcId,
        title: f.title || r.title,
        url: r.url,
        domain: r.domain,
        snippet: r.snippet,
        extracted_content: content,
        access_status: accessStatus,
        http_status: f.httpStatus,
        search_engine: r.engine,
        fetched_at: fetchedAt,
      });
    }

    if (savedSources.length === 0) {
      const msg = `No live sources could be retrieved. ${search.warnings.join(' | ') || 'Configure Tavily or Brave Search API key in Settings -> Providers for reliable web access.'}`;
      db.prepare(`UPDATE research_sessions SET status = 'partial', error = ?, updated_at = ? WHERE id = ?`).run(
        msg,
        new Date().toISOString(),
        researchId
      );
      res.status(200).json({
        session: db.prepare('SELECT * FROM research_sessions WHERE id = ?').get(researchId),
        sources: [],
        warnings: search.warnings,
        enginesUsed: search.enginesUsed,
      });
      return;
    }

    // Build grounded synthesis prompt using ONLY real fetched content/snippets
    const sourceBundle = savedSources
      .map((s, idx) => {
        return `[S${idx + 1}] ${s.title}\nURL: ${s.url}\nAccess Status: ${s.access_status}${s.http_status ? ` (HTTP ${s.http_status})` : ''}\nEngine: ${s.search_engine}\nContent:\n${s.extracted_content.slice(0, 3200) || '(no content extracted)'}`;
      })
      .join('\n\n---\n\n');

    let reportMarkdown = '';
    let errorNote: string | null = null;
    try {
      const synth = await generateText({
        userId,
        modelId: model,
        messages: [
          {
            role: 'system',
            content:
              'You are ASCEND Research Intelligence Agent. Synthesize a rigorous, citation-backed Markdown report using ONLY the numbered sources [S1..Sn] supplied. Every factual claim must cite an inline Markdown link using the exact URL from the source. Never invent URLs, stats, or pretend to have read blocked/failed pages. Include sections: Executive Summary, Detailed Findings, Cross-Source Comparison & Conflicts, Limitations & Unverified Areas, and Sources.',
          },
          {
            role: 'user',
            content: `Research Query: ${query}\n\nRetrieved Sources:\n${sourceBundle}`,
          },
        ],
        temperature: 0.2,
        maxTokens: 3000,
      });
      reportMarkdown = synth.text;
      logUsage({
        userId,
        provider: synth.provider,
        model: synth.model,
        operation: 'research_report',
        inputTokens: synth.inputTokens,
        outputTokens: synth.outputTokens,
        status: 'ok',
      });
    } catch (llmErr) {
      // Keep all real fetched sources even if LLM synthesis isn't configured yet!
      errorNote =
        llmErr instanceof ProviderNotConfiguredError
          ? `Sources retrieved successfully, but AI synthesis requires a configured model provider: ${llmErr.message}`
          : `Sources retrieved successfully, but synthesis failed: ${llmErr instanceof Error ? llmErr.message : String(llmErr)}`;
    }

    const finalStatus = errorNote ? 'sources_only' : 'completed';
    db.prepare(`
      UPDATE research_sessions SET status = ?, report_markdown = ?, error = ?, updated_at = ? WHERE id = ?
    `).run(finalStatus, reportMarkdown, errorNote, new Date().toISOString(), researchId);

    const session = db.prepare('SELECT * FROM research_sessions WHERE id = ?').get(researchId);
    res.json({
      session,
      sources: savedSources,
      warnings: search.warnings,
      enginesUsed: search.enginesUsed,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    db.prepare(`UPDATE research_sessions SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`).run(
      msg,
      new Date().toISOString(),
      researchId
    );
    res.status(500).json({ error: msg });
  }
});

researchRouter.get('/:id/export', (req, res) => {
  const format = req.query.format === 'json' ? 'json' : 'md';
  const session = db.prepare('SELECT * FROM research_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!session) {
    res.status(404).json({ error: 'Research session not found.' });
    return;
  }
  const sources = db
    .prepare('SELECT title, url, domain, access_status, http_status, search_engine, snippet, fetched_at FROM research_sources WHERE research_id = ? AND user_id = ?')
    .all(req.params.id, req.user!.id) as Array<Record<string, unknown>>;

  if (format === 'json') {
    res.setHeader('Content-Disposition', `attachment; filename="ascend-research-${session.id}.json"`);
    res.json({ query: session.query, status: session.status, report: session.report_markdown, sources, exportedAt: new Date().toISOString() });
    return;
  }

  const md = [
    `# Research Report: ${session.query}`,
    `_Generated by ASCEND Research Intelligence · ${session.created_at}_`,
    '',
    String(session.report_markdown || '_No synthesized report generated yet._'),
    '',
    '## Retrieved Sources',
    ...sources.map(
      (s, i) => `${i + 1}. [${s.title}](${s.url}) — \`${s.access_status}\`${s.http_status ? ` (HTTP ${s.http_status})` : ''} via ${s.search_engine}`
    ),
  ].join('\n');
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="ascend-research-${session.id}.md"`);
  res.send(md);
});

researchRouter.delete('/:id', (req, res) => {
  const info = db.prepare('DELETE FROM research_sessions WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Research session not found.' });
    return;
  }
  res.json({ ok: true });
});
