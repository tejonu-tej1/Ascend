import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CONFIG } from './config.js';

export interface SandboxResult {
  language: 'javascript' | 'python';
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  sandboxNotice: string;
}

const MAX_OUTPUT_BYTES = 64 * 1024;

export async function runInSandbox(params: {
  language: 'javascript' | 'python';
  code: string;
  timeoutMs?: number;
}): Promise<SandboxResult> {
  const timeoutMs = Math.min(Math.max(500, params.timeoutMs || CONFIG.sandboxTimeoutMs), 20000);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ascend-sbx-'));
  const start = Date.now();

  const fileName = params.language === 'python' ? 'main.py' : 'main.mjs';
  const filePath = path.join(workDir, fileName);
  fs.writeFileSync(filePath, params.code, 'utf8');

  // Minimal stripped environment: zero API keys, zero tokens, zero user secrets
  const cleanEnv: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    SYSTEMROOT: process.env.SYSTEMROOT,
    TEMP: workDir,
    TMP: workDir,
    HOME: workDir,
    USERPROFILE: workDir,
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONIOENCODING: 'utf-8',
  };

  let cmd: string;
  let args: string[];
  if (params.language === 'python') {
    cmd = 'python';
    args = ['-I', '-B', filePath]; // -I: isolated mode (no user site-packages, no script dir on sys.path)
  } else {
    cmd = process.execPath;
    args = ['--max-old-space-size=128', filePath];
  }

  return new Promise<SandboxResult>((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const child = spawn(cmd, args, {
      cwd: workDir,
      env: cleanEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT_BYTES) {
        stdout += chunk.toString('utf8').slice(0, MAX_OUTPUT_BYTES - stdout.length);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT_BYTES) {
        stderr += chunk.toString('utf8').slice(0, MAX_OUTPUT_BYTES - stderr.length);
      }
    });

    const cleanup = () => {
      clearTimeout(timer);
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup errors on Windows if file handle is closing
      }
    };

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        language: params.language,
        stdout,
        stderr: `${stderr}\nFailed to launch runtime: ${err.message}`.trim(),
        exitCode: -1,
        timedOut: false,
        durationMs: Date.now() - start,
        sandboxNotice: `Isolated temp dir, stripped env (no secrets), ${timeoutMs}ms timeout, 64KB output cap.`,
      });
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        language: params.language,
        stdout: stdout.trimEnd(),
        stderr: timedOut ? `${stderr}\nExecution terminated after ${timeoutMs}ms timeout.`.trim() : stderr.trimEnd(),
        exitCode: code,
        timedOut,
        durationMs: Date.now() - start,
        sandboxNotice: `Isolated temp dir, stripped env (no secrets), ${timeoutMs}ms timeout, 64KB output cap. For untrusted multi-tenant production, pair with Docker/gVisor container isolation.`,
      });
    });
  });
}
