import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import cors from 'cors';
import { getLLMProvider, LLMMessage, SupportedLanguage } from './llm/index.js';
import {
  getSarvamConfig,
  synthesizeWithSarvam,
  transcribeWithSarvam,
} from './voice/sarvam.js';
import {
  getDataStore,
  initDataStore,
  InterviewQAPair,
  MemoryCategory,
  StudentProfileRecord,
} from './db/index.js';
import {
  evaluateInterviewTranscript,
  generateInterviewQuestion,
} from './interview/service.js';
import interviewRoutes from './interview/routes.js';
import { SKILL_CATALOG } from './skills/catalog.js';
import {
  computeDashboard,
  gradeMCQDeterministic,
  gradeOpenAnswerRubric,
} from './skills/service.js';
import {
  attachOptionalAuth,
  AuthedRequest,
  clearSessionCookie,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
} from './auth/security.js';
import { createRateLimiter } from './middleware/rateLimit.js';

const aiRateLimit = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'ai' });
const voiceRateLimit = createRateLimiter({ windowMs: 60_000, max: 40, keyPrefix: 'voice' });
const interviewRateLimit = createRateLimiter({ windowMs: 60_000, max: 30, keyPrefix: 'interview' });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load root .env first, then server/.env if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
const PORT = Number(process.env.PORT || 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';

// Wrap all Express async route handlers so rejected promises go to the error middleware
// instead of crashing the server (Express 4 does not catch async rejections automatically).
for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
  const original = app[method].bind(app);
  app[method] = ((pathOrHandler: unknown, ...handlers: unknown[]) => {
    const wrapped = handlers.map((h) => {
      if (typeof h !== 'function' || h.length === 4) return h;
      return (req: express.Request, res: express.Response, next: express.NextFunction) => {
        try {
          const result = (h as (...args: unknown[]) => unknown)(req, res, next);
          if (result && typeof (result as Promise<unknown>).catch === 'function') {
            (result as Promise<unknown>).catch(next);
          }
        } catch (err) {
          next(err);
        }
      };
    });
    return (original as (...args: unknown[]) => unknown)(pathOrHandler, ...wrapped);
  }) as typeof app[typeof method];
}

app.use(
  cors({
    origin: CLIENT_ORIGIN,
    credentials: true,
  })
);
app.use(express.json({ limit: '4mb' }));

// Ensure the database store is initialized before handling API requests (required on serverless cold starts)
app.use('/api', async (_req, res, next) => {
  try {
    await initDataStore();
    next();
  } catch (err) {
    console.error('[ASCEND db] Initialization error:', err instanceof Error ? err.message : err);
    res.status(503).json({
      error: 'Database is currently unavailable. Please try again in a moment.',
    });
  }
});

app.use(attachOptionalAuth);

const VALID_MEMORY_CATEGORIES: MemoryCategory[] = [
  'goal',
  'skill',
  'preference',
  'conversation',
  'result',
];

function buildMentorSystemPrompt(
  language: SupportedLanguage,
  contextBlock?: string
): string {
  const langRule =
    language === 'te'
      ? 'Respond naturally in Telugu (తెలుగు), keeping common technical/career terms in English when that sounds more natural.'
      : language === 'hi'
        ? 'Respond naturally in Hindi (हिन्दी), keeping common technical/career terms in English when that sounds more natural.'
        : language === 'mixed'
          ? 'Mirror the student’s language naturally — if they mix English with Telugu or Hindi (Tenglish/Hinglish), respond naturally in the same comfortable mix.'
          : 'Respond in clear, warm, natural English.';

  const parts = [
    'You are ASCEND, a voice-first AI career mentor for students.',
    'Tagline: "From career confusion to career clarity."',
    '',
    'Personality & Guardrails:',
    '- Warm, honest, concise, and practical (ideal for spoken voice replies: usually 2–4 short sentences).',
    '- Understand the student before recommending a career path.',
    '- Ask only ONE thoughtful follow-up question at a time.',
    '- Admit uncertainty honestly. Never invent job openings, salaries, placement stats, or exam results.',
    '- Never judge confidence or personality from voice.',
    '- Avoid markdown bullet lists or emojis during normal voice-first replies so text-to-speech reads smoothly.',
    '- When the user asks for a program, code, script, query, algorithm, or implementation, ALWAYS provide complete, runnable code inside a fenced markdown code block with its language tag (for example ```python ... ```), followed by a short 1–3 sentence explanation outside the code block. Never merely describe code in words when asked to write it.',
    '',
    `Language instruction: ${langRule}`,
  ];

  if (contextBlock) {
    parts.push('', 'Known student context (from editable onboarding & memory):', contextBlock);
  }

  return parts.join('\n');
}

app.get('/api/health', (_req, res) => {
  const provider = getLLMProvider();
  const sarvam = getSarvamConfig();
  const store = getDataStore();
  res.json({
    ok: true,
    db: {
      mode: store.mode,
    },
    llm: {
      provider: provider.name,
      model: provider.model,
      configured: provider.isConfigured(),
      availableProviders: ['gemini', 'anthropic'],
    },
    voice: {
      provider: sarvam.configured ? 'sarvam' : 'browser',
      sarvamConfigured: sarvam.configured,
      sttModel: sarvam.sttModel,
      ttsModel: sarvam.ttsModel,
      ttsSpeaker: sarvam.ttsSpeaker,
    },
  });
});

// ============================================================================
// Auth routes (scrypt password hashing + HMAC-signed HttpOnly session cookies)
// ============================================================================
app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body as {
    name?: string;
    email?: string;
    password?: string;
  };

  if (!name?.trim() || !email?.trim() || !password || password.length < 6) {
    res.status(400).json({
      error: 'Please enter your name, a valid email, and a password of at least 6 characters.',
    });
    return;
  }

  const store = getDataStore();
  const existing = await store.findUserByEmail(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const user = await store.createUser({
    id: crypto.randomUUID(),
    name: name.trim(),
    email: email.trim().toLowerCase(),
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  });

  const token = signSessionToken(user.id, user.email);
  setSessionCookie(res, token);

  res.status(201).json({
    user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
  });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email?.trim() || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const store = getDataStore();
  const user = await store.findUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const token = signSessionToken(user.id, user.email);
  setSessionCookie(res, token);

  res.json({
    user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
  });
});

app.post('/api/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', async (req: AuthedRequest, res) => {
  if (!req.userId) {
    res.json({ user: null });
    return;
  }
  const store = getDataStore();
  const user = await store.findUserById(req.userId);
  if (!user) {
    clearSessionCookie(res);
    res.json({ user: null });
    return;
  }
  res.json({
    user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
  });
});

// ============================================================================
// Onboarding Profile routes
// ============================================================================
app.get('/api/profile', requireAuth, async (req: AuthedRequest, res) => {
  const store = getDataStore();
  const profile = await store.getProfile(req.userId!);
  res.json({ profile });
});

app.put('/api/profile', requireAuth, async (req: AuthedRequest, res) => {
  const body = req.body as Partial<StudentProfileRecord>;
  const store = getDataStore();

  const normalizeList = (val: unknown): string[] => {
    if (Array.isArray(val)) {
      return val.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof val === 'string') {
      return val
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
    return [];
  };

  const course = String(body.course ?? '').trim();
  const year = String(body.year ?? '').trim();
  const interests = normalizeList(body.interests);
  const skills = normalizeList(body.skills);
  const goal = String(body.goal ?? '').trim();
  const onboardingComplete = Boolean(course || year || goal);

  const saved = await store.saveProfile({
    userId: req.userId!,
    course,
    year,
    interests,
    skills,
    goal,
    onboardingComplete,
    updatedAt: new Date().toISOString(),
  });

  res.json({ profile: saved });
});

// ============================================================================
// Memory CRUD routes (student can view, edit, and delete everything)
// ============================================================================
app.get('/api/memories', requireAuth, async (req: AuthedRequest, res) => {
  const store = getDataStore();
  const memories = await store.listMemories(req.userId!);
  res.json({ memories });
});

app.post('/api/memories', requireAuth, async (req: AuthedRequest, res) => {
  const { category = 'goal', content, source = 'manual' } = req.body as {
    category?: MemoryCategory;
    content?: string;
    source?: string;
  };

  if (!content?.trim()) {
    res.status(400).json({ error: 'Memory content cannot be empty.' });
    return;
  }

  const safeCategory: MemoryCategory = VALID_MEMORY_CATEGORIES.includes(category)
    ? category
    : 'goal';

  const now = new Date().toISOString();
  const store = getDataStore();
  const created = await store.createMemory({
    id: crypto.randomUUID(),
    userId: req.userId!,
    category: safeCategory,
    content: content.trim(),
    source: String(source || 'manual'),
    createdAt: now,
    updatedAt: now,
  });

  res.status(201).json({ memory: created });
});

app.put('/api/memories/:id', requireAuth, async (req: AuthedRequest, res) => {
  const { category, content } = req.body as {
    category?: MemoryCategory;
    content?: string;
  };

  if (content !== undefined && !content.trim()) {
    res.status(400).json({ error: 'Memory content cannot be empty.' });
    return;
  }

  const safeCategory =
    category && VALID_MEMORY_CATEGORIES.includes(category) ? category : undefined;

  const store = getDataStore();
  const updated = await store.updateMemory(req.userId!, String(req.params.id), {
    category: safeCategory,
    content: content?.trim(),
  });

  if (!updated) {
    res.status(404).json({ error: 'Memory item not found.' });
    return;
  }

  res.json({ memory: updated });
});

app.delete('/api/memories/:id', requireAuth, async (req: AuthedRequest, res) => {
  const store = getDataStore();
  const removed = await store.deleteMemory(req.userId!, String(req.params.id));
  if (!removed) {
    res.status(404).json({ error: 'Memory item not found.' });
    return;
  }
  res.json({ ok: true });
});

app.delete('/api/memories', requireAuth, async (req: AuthedRequest, res) => {
  const store = getDataStore();
  const count = await store.clearMemories(req.userId!);
  res.json({ ok: true, deletedCount: count });
});

// ============================================================================
// Sarvam AI Voice routes
// ============================================================================
app.post(
  '/api/voice/stt',
  voiceRateLimit,
  express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '4mb' }),
  async (req, res) => {
    const sarvam = getSarvamConfig();
    if (!sarvam.configured) {
      res.status(503).json({
        error: 'SARVAM_API_KEY is not configured. Add it to .env to enable Sarvam STT.',
      });
      return;
    }

    const audioBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (audioBuffer.length < 100) {
      res.status(400).json({ error: 'Audio recording is empty or too short.' });
      return;
    }

    const rawLang = String(req.headers['x-language'] || 'en').toLowerCase();
    const language: SupportedLanguage =
      rawLang === 'te' || rawLang === 'hi' || rawLang === 'mixed' ? rawLang : 'en';
    const mimeType = String(req.headers['content-type'] || 'audio/webm');

    try {
      const result = await transcribeWithSarvam(audioBuffer, mimeType, language);
      res.json(result);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('[voice/stt] Sarvam STT failed:', detail);
      const isTooLong = /30\s*sec|duration|too long/i.test(detail);
      res.status(isTooLong ? 400 : 502).json({
        error: isTooLong
          ? 'Recording is too long (max 30 seconds). Please try a shorter message.'
          : 'Could not transcribe audio. Please try again.',
      });
    }
  }
);

app.post('/api/voice/tts', voiceRateLimit, async (req, res) => {
  const sarvam = getSarvamConfig();
  if (!sarvam.configured) {
    res.status(503).json({
      error: 'SARVAM_API_KEY is not configured. Add it to .env to enable Sarvam TTS.',
    });
    return;
  }

  const { text, language = 'en', speaker, pace } = req.body as {
    text?: string;
    language?: SupportedLanguage;
    speaker?: string;
    pace?: number;
  };

  if (!text || !text.trim()) {
    res.status(400).json({ error: 'text is required.' });
    return;
  }

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const wav = await synthesizeWithSarvam(text.trim(), language, abortController.signal, {
      speaker,
      pace,
    });
    if (abortController.signal.aborted) return;
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'no-store');
    res.send(wav);
  } catch (err) {
    if (abortController.signal.aborted) return;
    const detail = err instanceof Error ? err.message : String(err);
    console.error('[voice/tts] Sarvam TTS failed:', detail);
    res.status(502).json({ error: 'Could not generate speech. Please try again.' });
  }
});

// ============================================================================
// Memory-aware Mentor Chat (SSE streaming) & Recent Chat History
// ============================================================================
function deriveChatTitle(messages: Array<{ role: string; content: string }>): string {
  const firstUser = messages.find((m) => m.role === 'user' && m.content.trim());
  if (!firstUser) return 'New chat';
  const clean = firstUser.content.replace(/\s+/g, ' ').trim();
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean;
}

app.get('/api/chats', requireAuth, async (req: AuthedRequest, res) => {
  const chats = await getDataStore().listConversations(req.userId!);
  res.json({ chats });
});

app.get('/api/chats/:id', requireAuth, async (req: AuthedRequest, res) => {
  const chat = await getDataStore().getConversation(req.userId!, String(req.params.id));
  if (!chat) {
    res.status(404).json({ error: 'Chat not found.' });
    return;
  }
  res.json({ chat });
});

app.put('/api/chats/:id', requireAuth, async (req: AuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  if (!id || id.length > 100) {
    res.status(400).json({ error: 'Invalid chat ID.' });
    return;
  }

  const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
  // Store text-only messages (never audio or photos)
  const messages = rawMessages
    .filter(
      (m: { role?: unknown; content?: unknown }) =>
        (m?.role === 'user' || m?.role === 'assistant') &&
        typeof m?.content === 'string' &&
        m.content.trim().length > 0
    )
    .slice(-100)
    .map(
      (m: {
        id?: unknown;
        role: 'user' | 'assistant';
        content: string;
        language?: unknown;
        timestamp?: unknown;
        createdAt?: unknown;
      }) => {
        const ts =
          typeof m.createdAt === 'string'
            ? m.createdAt
            : typeof m.timestamp === 'number' && Number.isFinite(m.timestamp)
              ? new Date(m.timestamp).toISOString()
              : new Date().toISOString();
        return {
          id:
            typeof m.id === 'string' && m.id.trim()
              ? m.id.trim().slice(0, 100)
              : crypto.randomUUID(),
          role: m.role,
          content: m.content.slice(0, 8000),
          language: typeof m.language === 'string' ? m.language.slice(0, 16) : undefined,
          createdAt: ts,
        };
      }
    );

  if (messages.length === 0) {
    res.status(400).json({ error: 'At least one message is required.' });
    return;
  }

  const store = getDataStore();
  try {
    const existing = await store.getConversation(req.userId!, id);
    const now = new Date().toISOString();
    const title = deriveChatTitle(messages);

    const saved = await store.saveConversation({
      id,
      userId: req.userId!,
      title,
      messages,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    res.json({
      chat: {
        id: saved.id,
        userId: saved.userId,
        title: saved.title,
        messageCount: saved.messages.length,
        createdAt: saved.createdAt,
        updatedAt: saved.updatedAt,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'Forbidden conversation access') {
      res.status(403).json({ error: 'You do not have access to this chat.' });
      return;
    }
    console.error('[chats] saveConversation failed:', err);
    res.status(500).json({ error: 'Could not save chat. Please try again.' });
  }
});

app.delete('/api/chats/:id', requireAuth, async (req: AuthedRequest, res) => {
  const deleted = await getDataStore().deleteConversation(req.userId!, String(req.params.id));
  if (!deleted) {
    res.status(404).json({ error: 'Chat not found.' });
    return;
  }
  res.json({ ok: true });
});

app.delete('/api/chats', requireAuth, async (req: AuthedRequest, res) => {
  const removed = await getDataStore().clearConversations(req.userId!);
  res.json({ ok: true, removed });
});

app.post('/api/chat', aiRateLimit, async (req: AuthedRequest, res) => {
  const { messages, language = 'en', image } = req.body as {
    image?: string;
    messages?: LLMMessage[];
    language?: SupportedLanguage;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: 'messages array is required.' });
    return;
  }

  const provider = getLLMProvider();
  if (!provider.isConfigured()) {
    res.status(503).json({
      error: `${provider.name.toUpperCase()} API key is not configured yet. Add ${provider.name === 'gemini' ? 'GEMINI_API_KEY (or Gemini_API)' : 'ANTHROPIC_API_KEY'
        } to your .env file and restart the server.`,
      provider: provider.name,
    });
    return;
  }

  // Inject student profile & memories when signed in
  let contextBlock = '';
  if (req.userId) {
    const store = getDataStore();
    const [profile, memories] = await Promise.all([
      store.getProfile(req.userId),
      store.listMemories(req.userId),
    ]);
    const lines: string[] = [];
    if (profile.course) lines.push(`Course: ${profile.course}`);
    if (profile.year) lines.push(`Year: ${profile.year}`);
    if (profile.interests.length) lines.push(`Interests: ${profile.interests.join(', ')}`);
    if (profile.skills.length) lines.push(`Current skills: ${profile.skills.join(', ')}`);
    if (profile.goal) lines.push(`Career goal: ${profile.goal}`);
    if (memories.length) {
      lines.push('Saved memories:');
      for (const m of memories.slice(0, 15)) {
        lines.push(`- [${m.category}] ${m.content}`);
      }
    }
    contextBlock = lines.join('\n');
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const latestUserText =
      [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    const wantsCode =
      /\b(code|program|script|function|class|snippet|algorithm|query|sql|html|css|python|java|javascript|typescript|c\+\+|react|node|api|write|implement|example|debug|fix)\b/i.test(
        latestUserText
      );
    const stream = provider.streamChat({
      systemPrompt: buildMentorSystemPrompt(language, contextBlock || undefined),
      messages: messages.slice(-20),
      image,
      maxOutputTokens: wantsCode ? 2048 : 512,
      signal: abortController.signal,
    });

    let emitted = 0;
    for await (const chunk of stream) {
      if (abortController.signal.aborted) break;
      emitted += 1;
      res.write(`data: ${JSON.stringify({ token: chunk, provider: provider.name })}\n\n`);
    }
    if (!abortController.signal.aborted) {
      if (emitted === 0) {
        res.write(
          `data: ${JSON.stringify({
            error: `${provider.name.toUpperCase()} returned an empty response (model: ${provider.model}).`,
            provider: provider.name,
          })}\n\n`
        );
      } else {
        res.write(`data: ${JSON.stringify({ done: true, provider: provider.name })}\n\n`);
      }
    }
    res.end();
  } catch (err) {
    if (abortController.signal.aborted) {
      res.end();
      return;
    }
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    res.write(`data: ${JSON.stringify({ error: message, provider: provider.name })}\n\n`);
    res.end();
  }
});

// ============================================================================
// Mock Interview & Rubric Report routes (Stage 4)
// ============================================================================
app.use('/api/interview', interviewRateLimit, interviewRoutes);
app.post('/api/interview/question', interviewRateLimit, async (req, res) => {
  const provider = getLLMProvider();
  if (!provider.isConfigured()) {
    res.status(503).json({
      error: `${provider.name.toUpperCase()} API key is not configured. Add it to .env to start mock interviews.`,
    });
    return;
  }

  const {
    course = '',
    targetRole = '',
    difficulty = 'intermediate',
    questionIndex = 0,
    totalQuestions = 4,
    history = [],
    language = 'en',
  } = req.body as {
    course?: string;
    targetRole?: string;
    difficulty?: 'beginner' | 'intermediate' | 'advanced';
    questionIndex?: number;
    totalQuestions?: number;
    history?: InterviewQAPair[];
    language?: SupportedLanguage;
  };

  if (!targetRole.trim()) {
    res.status(400).json({ error: 'targetRole is required.' });
    return;
  }

  try {
    const question = await generateInterviewQuestion({
      course: course.trim(),
      targetRole: targetRole.trim(),
      difficulty,
      questionIndex,
      totalQuestions,
      history,
      language,
    });
    res.json({ question });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate question.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/interview/report', interviewRateLimit, async (req: AuthedRequest, res) => {
  const provider = getLLMProvider();
  if (!provider.isConfigured()) {
    res.status(503).json({
      error: `${provider.name.toUpperCase()} API key is not configured. Add it to .env to generate interview reports.`,
    });
    return;
  }

  const { course = '', targetRole = '', transcript = [] } = req.body as {
    course?: string;
    targetRole?: string;
    transcript?: InterviewQAPair[];
  };

  if (!targetRole.trim() || !Array.isArray(transcript) || transcript.length === 0) {
    res.status(400).json({ error: 'targetRole and transcript are required.' });
    return;
  }

  try {
    const evaluated = await evaluateInterviewTranscript({
      course: course.trim(),
      targetRole: targetRole.trim(),
      transcript,
    });

    const report = {
      id: crypto.randomUUID(),
      userId: req.userId || 'guest',
      course: course.trim(),
      targetRole: targetRole.trim(),
      overallScore: evaluated.overallScore,
      summary: evaluated.summary,
      criteria: evaluated.criteria,
      practiseNext: evaluated.practiseNext,
      transcript,
      createdAt: new Date().toISOString(),
    };

    if (req.userId) {
      const store = getDataStore();
      await store.saveInterviewReport(report);
      // Record a concise result memory so the mentor remembers this session
      await store.createMemory({
        id: crypto.randomUUID(),
        userId: req.userId,
        category: 'result',
        content: `Mock interview (${targetRole.trim()}): scored ${evaluated.overallScore}/100. Focus next: ${evaluated.practiseNext[0] || 'structured examples'}.`,
        source: 'mock-interview',
        createdAt: report.createdAt,
        updatedAt: report.createdAt,
      });
    }

    res.json({ report, saved: Boolean(req.userId) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to evaluate interview.';
    res.status(502).json({ error: message });
  }
});

app.get('/api/reports/interviews', requireAuth, async (req: AuthedRequest, res) => {
  const store = getDataStore();
  const reports = await store.listInterviewReports(req.userId!);
  res.json({ reports });
});

// ============================================================================
// Skill Quest, Roadmap & Dashboard routes (Stage 5)
// ============================================================================
app.get('/api/skills/catalog', (_req, res) => {
  // Never leak correctIndex to the browser!
  const safeCatalog = SKILL_CATALOG.map((track) => ({
    id: track.id,
    name: track.name,
    description: track.description,
    levels: track.levels.map((l) => ({
      level: l.level,
      title: l.title,
      lessonSummary: l.lessonSummary,
      keyPoints: l.keyPoints,
      practicePrompt: l.practicePrompt,
      openRubricQuestion: l.openRubricQuestion,
      projectIdea: l.projectIdea,
      resourceLabel: l.resourceLabel,
      resourceUrl: l.resourceUrl,
      questions: l.questions.map((q) => ({
        id: q.id,
        topic: q.topic,
        question: q.question,
        options: q.options,
      })),
    })),
  }));
  res.json({ tracks: safeCatalog });
});

app.post('/api/skills/exam/submit', async (req: AuthedRequest, res) => {
  const { skillId, level, answers = {}, openAnswer = '' } = req.body as {
    skillId?: string;
    level?: number;
    answers?: Record<string, number>;
    openAnswer?: string;
  };

  if (!skillId || typeof level !== 'number') {
    res.status(400).json({ error: 'skillId and level are required.' });
    return;
  }

  try {
    // 1. Deterministic code-based MCQ grading (never LLM-graded)
    const mcqResult = gradeMCQDeterministic(skillId, level, answers);

    // 2. Optional open-answer grading against fixed rubric
    const openGrade = await gradeOpenAnswerRubric(skillId, level, openAnswer);

    // 3. Real XP earned strictly from real attempt results
    const xpAwarded = mcqResult.passed
      ? 60 + Math.round((mcqResult.scorePercent - 70) / 3)
      : 15;

    if (req.userId) {
      const store = getDataStore();
      const attempt = {
        id: crypto.randomUUID(),
        userId: req.userId,
        skillId,
        level,
        scorePercent: mcqResult.scorePercent,
        passed: mcqResult.passed,
        weakTopics: mcqResult.weakTopics,
        xpAwarded,
        openAnswerScore: openGrade?.score,
        createdAt: new Date().toISOString(),
      };
      await store.saveExamAttempt(attempt);
      await store.createMemory({
        id: crypto.randomUUID(),
        userId: req.userId,
        category: 'result',
        content: mcqResult.passed
          ? `Passed ${skillId.toUpperCase()} Level ${level} with ${mcqResult.scorePercent}% (+${xpAwarded} XP).`
          : `${skillId.toUpperCase()} Level ${level} attempt: ${mcqResult.scorePercent}% (below 70%). Weak topics: ${mcqResult.weakTopics.join(', ')}.`,
        source: 'skill-quest',
        createdAt: attempt.createdAt,
        updatedAt: attempt.createdAt,
      });
    }

    res.json({
      result: {
        ...mcqResult,
        openAnswerScore: openGrade?.score,
        openAnswerFeedback: openGrade?.feedback,
        xpAwarded,
      },
      saved: Boolean(req.userId),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Exam grading failed.';
    res.status(400).json({ error: message });
  }
});

app.get('/api/dashboard', async (req: AuthedRequest, res) => {
  if (!req.userId) {
    res.json({ dashboard: computeDashboard([], []) });
    return;
  }
  const store = getDataStore();
  const [attempts, interviews] = await Promise.all([
    store.listExamAttempts(req.userId),
    store.listInterviewReports(req.userId),
  ]);
  res.json({ dashboard: computeDashboard(attempts, interviews) });
});

app.get('/api/roadmap', async (req: AuthedRequest, res) => {
  const store = getDataStore();
  const [attempts, interviews] = req.userId
    ? await Promise.all([
      store.listExamAttempts(req.userId),
      store.listInterviewReports(req.userId),
    ])
    : [[], []];

  const dashboard = computeDashboard(attempts, interviews);
  const milestones = SKILL_CATALOG.flatMap((track) => {
    const skillState = dashboard.skills.find((s) => s.skillId === track.id);
    return track.levels.map((lvl) => {
      const passed = attempts.some(
        (a) => a.skillId === track.id && a.level === lvl.level && a.passed
      );
      const status = passed
        ? 'completed'
        : skillState && lvl.level === skillState.unlockedLevel
          ? 'active'
          : 'locked';
      return {
        id: `${track.id}-${lvl.level}`,
        skillId: track.id,
        skillName: track.name,
        level: lvl.level,
        title: lvl.title,
        status,
        projectIdea: lvl.projectIdea,
        resourceLabel: lvl.resourceLabel,
        resourceUrl: lvl.resourceUrl,
        weakTopics:
          status === 'active' && skillState ? skillState.weakTopics : [],
      };
    });
  });

  res.json({
    nextBestStep: dashboard.nextBestStep,
    hasRealData: dashboard.hasRealData,
    milestones,
  });
});

// Global Express error handler — logs real error and returns JSON instead of crashing
app.use(
  (err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(`[ASCEND api] ${req.method} ${req.originalUrl} failed:`, err);
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
  }
);

process.on('unhandledRejection', (reason) => {
  console.error('[ASCEND server] Unhandled promise rejection:', reason);
});

export { app };
export default app;

if (!process.env.VERCEL) {
  initDataStore()
    .then((store) => {
      app.listen(PORT, () => {
        const provider = getLLMProvider();
        const sarvam = getSarvamConfig();
        console.log(
          `[ASCEND server] http://localhost:${PORT} | DB: ${store.mode} | LLM: ${provider.name} (${provider.model}, configured=${provider.isConfigured()}) | Voice: ${sarvam.configured ? `sarvam (${sarvam.sttModel} / ${sarvam.ttsModel})` : 'browser fallback'
          }`
        );
      });
    })
    .catch((err) => {
      console.error('[ASCEND server] Startup failed:', err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
