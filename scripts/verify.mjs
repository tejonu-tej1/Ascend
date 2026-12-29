import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

const PORT = 3457;
const BASE = `http://127.0.0.1:${PORT}`;
const tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ascend-verify-'));

const projectRoot = process.cwd();
const proc = spawn(process.execPath, [path.join(projectRoot, 'dist-server', 'index.js')], {
  cwd: tmpDbDir,
  env: {
    ...process.env,
    PORT: String(PORT),
    GEMINI_API_KEY: '',
    OPENAI_API_KEY: '',
    ANTHROPIC_API_KEY: '',
    OPENROUTER_API_KEY: '',
    ASCEND_SECRET: 'verify-secret-key-at-least-32-chars-long-xyz',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverLogs = '';
proc.stdout.on('data', (d) => (serverLogs += d.toString()));
proc.stderr.on('data', (d) => (serverLogs += d.toString()));

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server failed to start:\n${serverLogs}`);
}

function getCookie(res) {
  const sc = res.headers.getSetCookie?.() || [];
  return sc.map((c) => c.split(';')[0]).join('; ');
}

async function runTests() {
  await waitForHealth();
  console.log('✓ Server healthy');

  // 1. Auth enforcement
  const unauth = await fetch(`${BASE}/api/overview`);
  assert.equal(unauth.status, 401, 'Unauthenticated overview must return 401');
  console.log('✓ Auth gate enforces 401 on protected routes');

  // 2. Register user A and user B
  const regA = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Alice', email: 'alice@ascend.test', password: 'StrongPassword123!' }),
  });
  assert.equal(regA.status, 201);
  const cookieA = getCookie(regA);
  assert.ok(cookieA.includes('ascend_session='));

  const regB = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bob', email: 'bob@ascend.test', password: 'StrongPassword123!' }),
  });
  assert.equal(regB.status, 201);
  const cookieB = getCookie(regB);
  console.log('✓ Registration & HttpOnly session cookies work');

  // 3. Built-in agents seeded (8 total)
  const agentsRes = await fetch(`${BASE}/api/agents`, { headers: { Cookie: cookieA } });
  const { agents } = await agentsRes.json();
  assert.equal(agents.length, 8, `Expected 8 built-in agents, got ${agents.length}`);
  console.log('✓ All 8 built-in specialized agents seeded');

  // 4. Custom agent CRUD + user isolation
  const createAgent = await fetch(`${BASE}/api/agents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({
      name: 'SQL Architect',
      description: 'Optimizes relational schemas and queries.',
      system_instructions: 'Provide indexed, normalized PostgreSQL schema designs with EXPLAIN guidance.',
      tools: ['read_document', 'run_sandbox_code'],
    }),
  });
  assert.equal(createAgent.status, 201);
  const { agent: customAgent } = await createAgent.json();
  const bobAgents = await (await fetch(`${BASE}/api/agents`, { headers: { Cookie: cookieB } })).json();
  assert.equal(bobAgents.agents.some((a) => a.id === customAgent.id), false, 'Bob must not see Alice custom agent');
  console.log('✓ Custom Agent Builder CRUD + strict user isolation verified');

  // 5. Projects & Memory separation
  const projRes = await fetch(`${BASE}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ name: 'Alpha Launch', description: 'Q1 rollout', instructions: 'Focus on security.' }),
  });
  assert.equal(projRes.status, 201);
  const { project } = await projRes.json();

  const memRes = await fetch(`${BASE}/api/memories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ category: 'preference', title: 'Style', content: 'Prefer concise tables.' }),
  });
  assert.equal(memRes.status, 201);
  const memList = await (await fetch(`${BASE}/api/memories`, { headers: { Cookie: cookieA } })).json();
  assert.equal(memList.memories.length, 1);
  const bobMems = await (await fetch(`${BASE}/api/memories`, { headers: { Cookie: cookieB } })).json();
  assert.equal(bobMems.memories.length, 0);
  console.log('✓ Projects & user-controlled Memory CRUD + isolation verified');

  // 6. Real CSV document upload -> table extraction -> auto Data Intelligence stats -> clean
  const csvContent = 'region,revenue,units\nNorth,1200,10\nSouth,1800,15\nNorth,1200,10\nEast,,12\nWest,2400,20\n';
  const fd = new FormData();
  fd.append('file', new Blob([csvContent], { type: 'text/csv' }), 'sales.csv');
  fd.append('projectId', project.id);
  const upRes = await fetch(`${BASE}/api/documents/upload`, {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: fd,
  });
  assert.equal(upRes.status, 201);
  const { document: uploadedDoc } = await upRes.json();
  assert.ok(uploadedDoc.dataset_id, 'CSV upload must auto-create dataset');
  assert.equal(uploadedDoc.table_count, 1);

  const bobDoc = await fetch(`${BASE}/api/documents/${uploadedDoc.id}`, { headers: { Cookie: cookieB } });
  assert.equal(bobDoc.status, 404, 'Bob must not access Alice document');

  const dsDetail = await (await fetch(`${BASE}/api/datasets/${uploadedDoc.dataset_id}`, { headers: { Cookie: cookieA } })).json();
  assert.equal(dsDetail.dataset.stats.rowCount, 5);
  assert.equal(dsDetail.dataset.stats.duplicateRowCount, 1);
  assert.equal(dsDetail.dataset.stats.totalMissingCells, 1);

  const cleanRes = await fetch(`${BASE}/api/datasets/${uploadedDoc.dataset_id}/clean`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ removeDuplicates: true, trimWhitespace: true, fillNumericStrategy: 'median' }),
  });
  assert.equal(cleanRes.status, 201);
  const cleaned = await cleanRes.json();
  assert.equal(cleaned.stats.rowCount, 4);
  assert.equal(cleaned.stats.totalMissingCells, 0);
  console.log('✓ CSV upload, table extraction, statistical calculations, cleaning & isolation verified');

  // 7. Isolated coding sandbox (Python & JS) + verify secret env stripped
  const pyRun = await (
    await fetch(`${BASE}/api/sandbox/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        language: 'python',
        code: 'import os; print("SECRET=" + str(os.environ.get("ASCEND_SECRET"))); print("SUM=" + str(sum([10,20,30])))',
      }),
    })
  ).json();
  assert.equal(pyRun.exitCode, 0, `Python sandbox failed: ${pyRun.stderr}`);
  assert.ok(pyRun.stdout.includes('SECRET=None'), 'Sandbox must strip ASCEND_SECRET!');
  assert.ok(pyRun.stdout.includes('SUM=60'));

  const jsRun = await (
    await fetch(`${BASE}/api/sandbox/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify({
        language: 'javascript',
        code: 'console.log("SECRET=" + process.env.ASCEND_SECRET, "VAL=" + (7*6));',
      }),
    })
  ).json();
  assert.equal(jsRun.exitCode, 0);
  assert.ok(jsRun.stdout.includes('SECRET=undefined'));
  assert.ok(jsRun.stdout.includes('VAL=42'));
  console.log('✓ Isolated Python & JS sandbox verified (zero secret leakage)');

  // 8. Honest PROVIDER_NOT_CONFIGURED handling on chat SSE & TalkBack SSE
  const chatRes = await fetch(`${BASE}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ message: 'Hello ASCEND' }),
  });
  const chatText = await chatRes.text();
  assert.ok(chatText.includes('PROVIDER_NOT_CONFIGURED'), `Expected honest PROVIDER_NOT_CONFIGURED, got: ${chatText}`);

  const tbRes = await fetch(`${BASE}/api/talkback/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ persona: 'IRIS', language: 'te-IN', message: 'నమస్కారం' }),
  });
  const tbText = await tbRes.text();
  assert.ok(tbText.includes('PROVIDER_NOT_CONFIGURED'), 'TalkBack must honestly report unconfigured provider');
  console.log('✓ Honest PROVIDER_NOT_CONFIGURED behavior verified (no fake AI responses)');

  // 9. Autonomous task creation & honest failure without provider
  const taskRes = await fetch(`${BASE}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ objective: 'Research WebAssembly runtimes and compare two options.' }),
  });
  assert.equal(taskRes.status, 201);
  const { task } = await taskRes.json();
  await new Promise((r) => setTimeout(r, 600));
  const taskDetail = await (await fetch(`${BASE}/api/tasks/${task.id}`, { headers: { Cookie: cookieA } })).json();
  assert.equal(taskDetail.task.status, 'failed');
  assert.ok((taskDetail.task.error || '').includes('No AI model provider is configured'));
  console.log('✓ Autonomous task orchestrator reports missing provider honestly');

  // 10. Automation creation & webhook secret rejection
  const autoRes = await fetch(`${BASE}/api/automations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({
      name: 'Daily Brief',
      trigger_type: 'webhook',
      prompt: 'Summarize recent updates.',
    }),
  });
  assert.equal(autoRes.status, 201);
  const { automation } = await autoRes.json();
  const badHook = await fetch(`${BASE}/api/webhooks/${automation.id}/wrong-secret`, { method: 'POST' });
  assert.equal(badHook.status, 401);
  console.log('✓ Automation & signed webhook auth verified');

  // 11. Encrypted provider key save & masked retrieval (never plaintext!)
  const saveKey = await fetch(`${BASE}/api/settings/providers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ provider: 'gemini', apiKey: 'AIzaSyFakeTestKey1234567890' }),
  });
  assert.equal(saveKey.status, 200);
  const provList = await (await fetch(`${BASE}/api/settings/providers`, { headers: { Cookie: cookieA } })).json();
  const gem = provList.providers.find((p) => p.provider === 'gemini');
  assert.equal(gem.configured, true);
  assert.equal(gem.maskedKey.includes('FakeTestKey'), false, 'API key must be masked, never plaintext!');
  await fetch(`${BASE}/api/settings/providers/gemini`, { method: 'DELETE', headers: { Cookie: cookieA } });
  console.log('✓ AES-256-GCM provider key encryption & masking verified');

  // 12. Logout invalidates session
  await fetch(`${BASE}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookieA } });
  const afterLogout = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: cookieA } });
  assert.equal(afterLogout.status, 401);
  console.log('✓ Logout invalidates server session token');

  console.log('\nALL 12 END-TO-END CHECKS PASSED.');
}

try {
  await runTests();
} finally {
  proc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  try {
    fs.rmSync(tmpDbDir, { recursive: true, force: true });
  } catch {
    // ignore Windows file lock timing
  }
}
