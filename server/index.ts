import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { CONFIG, ROOT_DIR } from './lib/config.js';
import { initDatabase } from './lib/db.js';
import { seedBuiltinAgents } from './lib/seed.js';
import { startAutomationScheduler, stopAutomationScheduler } from './lib/scheduler.js';
import { authRouter } from './routes/auth.js';
import { settingsRouter } from './routes/settings.js';
import { agentsRouter } from './routes/agents.js';
import { chatRouter } from './routes/chat.js';
import { documentsRouter } from './routes/documents.js';
import { researchRouter } from './routes/research.js';
import { tasksRouter } from './routes/tasks.js';
import { workspaceRouter } from './routes/workspace.js';
import { talkbackRouter } from './routes/talkback.js';

initDatabase();
seedBuiltinAgents();
startAutomationScheduler();

const app = express();
app.disable('x-powered-by');

// Basic security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cookieParser());
app.use(express.json({ limit: '4mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    product: 'ASCEND',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/agents', agentsRouter);
app.use('/api/chat', chatRouter);
app.use('/api/documents', documentsRouter);
app.use('/api/research', researchRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/talkback', talkbackRouter);
app.use('/api', workspaceRouter);

// Serve built frontend in production
const distDir = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

// Error handler
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[ASCEND server error]', err.message);
  res.status(400).json({ error: err.message || 'Unexpected server error.' });
});

const server = app.listen(CONFIG.port, () => {
  console.log(`ASCEND backend listening on http://localhost:${CONFIG.port}`);
});

function shutdown() {
  stopAutomationScheduler();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
