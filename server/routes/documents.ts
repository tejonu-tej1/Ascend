import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { db } from '../lib/db.js';
import { newId } from '../lib/crypto.js';
import { CONFIG, UPLOADS_DIR } from '../lib/config.js';
import { requireAuth, logUsage } from '../lib/auth.js';
import { isSupportedExtension, parseUploadedDocument } from '../lib/documents.js';
import { computeDatasetStats } from '../lib/data.js';
import { generateText } from '../lib/llm.js';

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const userDir = path.join(UPLOADS_DIR, req.user!.id);
    fs.mkdirSync(userDir, { recursive: true });
    cb(null, userDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    cb(null, `${newId('file')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: CONFIG.maxUploadMb * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/^\./, '');
    if (isSupportedExtension(ext)) cb(null, true);
    else cb(new Error(`Unsupported file type ".${ext}". Supported: PDF, DOCX, XLSX, PPTX, CSV, TSV, TXT, MD, JSON, code files.`));
  },
});

documentsRouter.get('/', (req, res) => {
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined;
  let sql = `
    SELECT id, user_id, project_id, original_name, mime_type, ext, size_bytes, page_count,
           substr(extracted_text, 1, 320) as excerpt, length(extracted_text) as char_count,
           summary, tables_json, metadata_json, created_at
    FROM documents WHERE user_id = ?
  `;
  const params: string[] = [req.user!.id];
  if (projectId) {
    sql += ' AND project_id = ?';
    params.push(projectId);
  }
  sql += ' ORDER BY created_at DESC LIMIT 200';
  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  res.json({
    documents: rows.map((r) => {
      let tableCount = 0;
      try {
        tableCount = (JSON.parse(String(r.tables_json || '[]')) as unknown[]).length;
      } catch {
        tableCount = 0;
      }
      return {
        id: r.id,
        project_id: r.project_id,
        original_name: r.original_name,
        mime_type: r.mime_type,
        ext: r.ext,
        size_bytes: r.size_bytes,
        page_count: r.page_count,
        excerpt: r.excerpt,
        char_count: r.char_count,
        summary: r.summary,
        table_count: tableCount,
        metadata: JSON.parse(String(r.metadata_json || '{}')),
        created_at: r.created_at,
      };
    }),
  });
});

documentsRouter.post('/upload', upload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file provided.' });
    return;
  }
  const userId = req.user!.id;
  const projectId = typeof req.body?.projectId === 'string' && req.body.projectId.trim() ? req.body.projectId.trim() : null;
  const ext = path.extname(req.file.originalname).toLowerCase().replace(/^\./, '');

  try {
    const parsed = await parseUploadedDocument(req.file.path, ext);
    const id = newId('doc');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO documents (
        id, user_id, project_id, original_name, stored_name, mime_type, ext, size_bytes,
        page_count, extracted_text, tables_json, summary, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)
    `).run(
      id,
      userId,
      projectId,
      req.file.originalname.slice(0, 200),
      req.file.filename,
      req.file.mimetype || 'application/octet-stream',
      ext,
      req.file.size,
      parsed.pageCount,
      parsed.extractedText,
      JSON.stringify(parsed.tables),
      JSON.stringify(parsed.metadata),
      now
    );

    // If CSV/TSV/XLSX contains a structured table, auto-register it in Data Intelligence datasets
    let datasetId: string | null = null;
    if ((ext === 'csv' || ext === 'tsv' || ext === 'xlsx' || ext === 'xls') && parsed.tables.length > 0) {
      const firstTable = parsed.tables[0];
      if (firstTable.headers.length > 0 && firstTable.rows.length > 0) {
        const headers = firstTable.headers.map((h, i) => (h && h.trim() ? h.trim() : `Column_${i + 1}`));
        const rowObjects = firstTable.rows.slice(0, 3000).map((r) => {
          const obj: Record<string, unknown> = {};
          headers.forEach((h, i) => {
            obj[h] = r[i] ?? '';
          });
          return obj;
        });
        const stats = computeDatasetStats(headers, rowObjects);
        datasetId = newId('ds');
        db.prepare(`
          INSERT INTO datasets (id, user_id, document_id, project_id, name, columns_json, rows_json, stats_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          datasetId,
          userId,
          id,
          projectId,
          req.file.originalname,
          JSON.stringify(headers),
          JSON.stringify(rowObjects),
          JSON.stringify(stats),
          now,
          now
        );
      }
    }

    res.status(201).json({
      document: {
        id,
        project_id: projectId,
        original_name: req.file.originalname,
        ext,
        size_bytes: req.file.size,
        page_count: parsed.pageCount,
        char_count: parsed.extractedText.length,
        table_count: parsed.tables.length,
        dataset_id: datasetId,
        created_at: now,
      },
    });
  } catch (err) {
    try {
      fs.unlinkSync(req.file.path);
    } catch {
      // ignore
    }
    res.status(422).json({ error: `Failed to process document: ${err instanceof Error ? err.message : String(err)}` });
  }
});

documentsRouter.get('/:id', (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id) as
    | Record<string, unknown>
    | undefined;
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({
    document: {
      id: doc.id,
      project_id: doc.project_id,
      original_name: doc.original_name,
      mime_type: doc.mime_type,
      ext: doc.ext,
      size_bytes: doc.size_bytes,
      page_count: doc.page_count,
      extracted_text: doc.extracted_text,
      tables: JSON.parse(String(doc.tables_json || '[]')),
      summary: doc.summary,
      metadata: JSON.parse(String(doc.metadata_json || '{}')),
      created_at: doc.created_at,
    },
  });
});

documentsRouter.get('/:id/download', (req, res) => {
  const doc = db
    .prepare('SELECT stored_name, original_name FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as { stored_name: string; original_name: string } | undefined;
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const safeName = path.basename(doc.stored_name);
  const fullPath = path.join(UPLOADS_DIR, req.user!.id, safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).json({ error: 'File missing on disk.' });
    return;
  }
  res.download(fullPath, doc.original_name);
});

documentsRouter.patch('/:id', (req, res) => {
  const { projectId } = req.body as { projectId?: string | null };
  const info = db
    .prepare('UPDATE documents SET project_id = ? WHERE id = ? AND user_id = ?')
    .run(projectId || null, req.params.id, req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  res.json({ ok: true });
});

documentsRouter.post('/:id/analyze', async (req, res) => {
  const { action = 'summary', question = '', model = 'auto' } = req.body as {
    action?: 'summary' | 'extract' | 'qa' | 'report';
    question?: string;
    model?: string;
  };
  const doc = db
    .prepare('SELECT id, original_name, ext, extracted_text, tables_json FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as
    | { id: string; original_name: string; ext: string; extracted_text: string; tables_json: string }
    | undefined;
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }

  let prompt = '';
  if (action === 'summary') {
    prompt = `Provide a clear executive summary, key takeaways, and notable details strictly from "${doc.original_name}".`;
  } else if (action === 'extract') {
    prompt = `Extract structured key information (entities, dates, metrics, obligations, definitions, action items) from "${doc.original_name}" using Markdown tables and bullet lists. Only include items explicitly present in the document.`;
  } else if (action === 'report') {
    prompt = `Generate a thorough, structured Markdown intelligence report analyzing "${doc.original_name}" with Executive Summary, Main Findings, Supporting Details, Data/Tables, Gaps/Limitations, and Recommendations.`;
  } else {
    if (!question.trim()) {
      res.status(400).json({ error: 'Please provide a question to answer about this document.' });
      return;
    }
    prompt = `Answer this question using ONLY the content of "${doc.original_name}". Quote brief supporting excerpts where helpful. If the answer is not in the document, say so clearly.\n\nQuestion: ${question}`;
  }

  try {
    const out = await generateText({
      userId: req.user!.id,
      modelId: model,
      messages: [
        {
          role: 'system',
          content: 'You are ASCEND Document Intelligence Agent. Never invent information outside the supplied document extract.',
        },
        {
          role: 'user',
          content: `${prompt}\n\n---\nDocument (${doc.ext.toUpperCase()}):\n${doc.extracted_text.slice(0, 26000)}`,
        },
      ],
      temperature: 0.2,
      maxTokens: 2500,
    });
    if (action === 'summary') {
      db.prepare('UPDATE documents SET summary = ? WHERE id = ?').run(out.text, doc.id);
    }
    logUsage({
      userId: req.user!.id,
      provider: out.provider,
      model: out.model,
      operation: `document_${action}`,
      inputTokens: out.inputTokens,
      outputTokens: out.outputTokens,
      status: 'ok',
    });
    res.json({ result: out.text, model: `${out.provider}:${out.model}` });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : String(err),
      code: (err as { code?: string }).code || 'MODEL_ERROR',
    });
  }
});

documentsRouter.post('/compare', async (req, res) => {
  const { documentIds = [], focus = '', model = 'auto' } = req.body as {
    documentIds?: string[];
    focus?: string;
    model?: string;
  };
  if (!Array.isArray(documentIds) || documentIds.length < 2) {
    res.status(400).json({ error: 'Select at least 2 documents to compare.' });
    return;
  }
  const ids = [...new Set(documentIds)].slice(0, 5);
  const placeholders = ids.map(() => '?').join(',');
  const docs = db
    .prepare(`SELECT id, original_name, ext, extracted_text FROM documents WHERE user_id = ? AND id IN (${placeholders})`)
    .all(req.user!.id, ...ids) as Array<{ id: string; original_name: string; ext: string; extracted_text: string }>;
  if (docs.length < 2) {
    res.status(404).json({ error: 'Could not locate at least 2 authorized documents.' });
    return;
  }

  const budget = Math.floor(24000 / docs.length);
  const combined = docs.map((d) => `### ${d.original_name} (${d.ext.toUpperCase()})\n${d.extracted_text.slice(0, budget)}`).join('\n\n---\n\n');

  try {
    const out = await generateText({
      userId: req.user!.id,
      modelId: model,
      messages: [
        {
          role: 'system',
          content: 'You are ASCEND Document Intelligence Agent. Compare documents accurately using Markdown tables. Highlight agreements, contradictions, omissions, and unique points.',
        },
        {
          role: 'user',
          content: `Compare these documents thoroughly.${focus ? ` Focus specifically on: ${focus}` : ''}\n\n${combined}`,
        },
      ],
      temperature: 0.2,
      maxTokens: 2800,
    });
    logUsage({
      userId: req.user!.id,
      provider: out.provider,
      model: out.model,
      operation: 'document_compare',
      inputTokens: out.inputTokens,
      outputTokens: out.outputTokens,
      status: 'ok',
    });
    res.json({ result: out.text, comparedDocs: docs.map((d) => d.original_name) });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : String(err),
      code: (err as { code?: string }).code || 'MODEL_ERROR',
    });
  }
});

documentsRouter.delete('/:id', (req, res) => {
  const doc = db
    .prepare('SELECT id, stored_name FROM documents WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user!.id) as { id: string; stored_name: string } | undefined;
  if (!doc) {
    res.status(404).json({ error: 'Document not found.' });
    return;
  }
  const fullPath = path.join(UPLOADS_DIR, req.user!.id, path.basename(doc.stored_name));
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore
  }
  db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(doc.id, req.user!.id);
  res.json({ ok: true });
});
