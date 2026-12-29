import { Router } from 'express';
import { z } from 'zod';
import { db } from '../lib/db.js';
import { newId } from '../lib/crypto.js';
import { requireAuth, buildUserContextBlocks, logUsage } from '../lib/auth.js';
import { streamChatCompletion, resolveProviderCredential, ProviderNotConfiguredError } from '../lib/llm.js';
import { TALKBACK_PERSONAS, LANGUAGE_LABELS } from '../lib/seed.js';

export const talkbackRouter = Router();
talkbackRouter.use(requireAuth);

talkbackRouter.get('/sessions', (req, res) => {
  const sessions = db
    .prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM talkback_messages m WHERE m.session_id = s.id) as message_count
      FROM talkback_sessions s WHERE s.user_id = ? ORDER BY s.updated_at DESC LIMIT 50
    `)
    .all(req.user!.id);
  res.json({ sessions, personas: TALKBACK_PERSONAS, languages: LANGUAGE_LABELS });
});

talkbackRouter.post('/sessions', (req, res) => {
  const { title, persona = 'ORION', language = 'en-IN' } = req.body as {
    title?: string;
    persona?: 'ORION' | 'IRIS';
    language?: string;
  };
  const now = new Date().toISOString();
  const id = newId('tbk');
  db.prepare(`
    INSERT INTO talkback_sessions (id, user_id, title, active_persona, language, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, title || 'TalkBack Session', persona === 'IRIS' ? 'IRIS' : 'ORION', language, now, now);
  res.status(201).json({ session: db.prepare('SELECT * FROM talkback_sessions WHERE id = ?').get(id) });
});

talkbackRouter.get('/sessions/:id', (req, res) => {
  const session = db.prepare('SELECT * FROM talkback_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user!.id);
  if (!session) {
    res.status(404).json({ error: 'TalkBack session not found.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM talkback_messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC')
    .all(req.params.id, req.user!.id);
  res.json({ session, messages });
});

talkbackRouter.delete('/sessions/:id', (req, res) => {
  db.prepare('DELETE FROM talkback_sessions WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
  res.json({ ok: true });
});

const chatSchema = z.object({
  sessionId: z.string().optional(),
  persona: z.enum(['ORION', 'IRIS']).default('ORION'),
  language: z.enum(['en-IN', 'te-IN', 'hi-IN']).default('en-IN'),
  message: z.string().min(1).max(8000),
  model: z.string().default('auto'),
});

talkbackRouter.post('/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid TalkBack request.' });
    return;
  }
  const { persona, language, message, model } = parsed.data;
  const user = req.user!;
  const now = new Date().toISOString();
  let sessionId = parsed.data.sessionId;

  if (sessionId) {
    const exists = db.prepare('SELECT id FROM talkback_sessions WHERE id = ? AND user_id = ?').get(sessionId, user.id);
    if (!exists) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    db.prepare('UPDATE talkback_sessions SET active_persona = ?, language = ?, updated_at = ? WHERE id = ?').run(
      persona,
      language,
      now,
      sessionId
    );
  } else {
    sessionId = newId('tbk');
    db.prepare(`
      INSERT INTO talkback_sessions (id, user_id, title, active_persona, language, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(sessionId, user.id, message.replace(/\s+/g, ' ').slice(0, 56) || 'TalkBack Session', persona, language, now, now);
  }

  db.prepare(`
    INSERT INTO talkback_messages (id, session_id, user_id, role, persona, language, content, created_at)
    VALUES (?, ?, ?, 'user', ?, ?, ?, ?)
  `).run(newId('tbm'), sessionId, user.id, persona, language, message, now);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  sendEvent('meta', { sessionId, persona, language });

  const abortCtrl = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortCtrl.abort();
  });

  const personaConfig = TALKBACK_PERSONAS[persona];
  const langLabel = LANGUAGE_LABELS[language] || 'English';
  const ctx = buildUserContextBlocks({
    userId: user.id,
    memoryEnabled: Boolean(user.memory_enabled),
  });

  // Shared authorized context: include messages from BOTH Orion and Iris tagged with who spoke
  const history = db
    .prepare('SELECT role, persona, content FROM talkback_messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC LIMIT 24')
    .all(sessionId, user.id) as Array<{ role: 'user' | 'assistant'; persona: string | null; content: string }>;

  const formattedHistory = history.map((m) => ({
    role: m.role,
    content: m.role === 'assistant' && m.persona ? `[${m.persona} previously said]: ${m.content}` : m.content,
  }));

  const systemPrompt = [
    personaConfig.prompt,
    `Respond in ${langLabel}. Use natural native script for Telugu (తెలుగు) or Hindi (हिन्दी) when that language is selected so text-to-speech pronounces it clearly.`,
    `You share authorized conversation context with the other ASCEND voice assistant (${persona === 'ORION' ? 'IRIS' : 'ORION'}), so you can seamlessly build on what they previously discussed while staying distinctly in your own persona (${persona}).`,
    ctx.memoryContext ? `User-controlled persistent memory:\n${ctx.memoryContext}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  let fullReply = '';
  let usedProvider = '';
  let usedModel = model;
  let inputTokens = 0;
  let outputTokens = 0;

  try {
    for await (const chunk of streamChatCompletion({
      userId: user.id,
      modelId: model,
      messages: [{ role: 'system', content: systemPrompt }, ...formattedHistory],
      temperature: persona === 'ORION' ? 0.35 : 0.65,
      maxTokens: 1024,
      signal: abortCtrl.signal,
    })) {
      usedProvider = chunk.provider;
      usedModel = `${chunk.provider}:${chunk.model}`;
      inputTokens = chunk.inputTokens;
      outputTokens = chunk.outputTokens;
      if (chunk.delta) {
        fullReply += chunk.delta;
        sendEvent('delta', { text: chunk.delta });
      }
    }

    const doneAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO talkback_messages (id, session_id, user_id, role, persona, language, content, created_at)
      VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?)
    `).run(newId('tbm'), sessionId, user.id, persona, language, fullReply, doneAt);
    db.prepare('UPDATE talkback_sessions SET updated_at = ? WHERE id = ?').run(doneAt, sessionId);

    logUsage({
      userId: user.id,
      provider: usedProvider,
      model: usedModel,
      operation: `talkback_${persona.toLowerCase()}`,
      inputTokens,
      outputTokens,
      status: 'ok',
    });

    sendEvent('done', { sessionId, persona, language, content: fullReply });
  } catch (err) {
    if (abortCtrl.signal.aborted) {
      res.end();
      return;
    }
    const isMissing = err instanceof ProviderNotConfiguredError;
    const msg = err instanceof Error ? err.message : String(err);
    sendEvent('error', { code: isMissing ? 'PROVIDER_NOT_CONFIGURED' : 'MODEL_ERROR', message: msg });
  } finally {
    res.end();
  }
});

// Optional high-naturalness Cloud TTS via OpenAI if configured
talkbackRouter.post('/tts', async (req, res) => {
  const { text, persona = 'ORION' } = req.body as { text?: string; persona?: 'ORION' | 'IRIS' };
  if (!text?.trim()) {
    res.status(400).json({ error: 'Text is required for TTS.' });
    return;
  }
  const openai = resolveProviderCredential(req.user!.id, 'openai');
  if (!openai.key) {
    res.status(503).json({
      error: 'OpenAI API key not configured for cloud voice synthesis; browser SpeechSynthesis will be used.',
      code: 'TTS_FALLBACK',
    });
    return;
  }
  try {
    const voice = persona === 'IRIS' ? 'nova' : 'onyx';
    const upstream = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openai.key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: 'tts-1', input: text.slice(0, 2000), voice }),
      signal: AbortSignal.timeout(15000),
    });
    if (!upstream.ok) {
      res.status(502).json({ error: `Cloud TTS failed (HTTP ${upstream.status}).`, code: 'TTS_FALLBACK' });
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'audio/mpeg');
    res.send(buf);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : String(err), code: 'TTS_FALLBACK' });
  }
});
