import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { BIN_DIR, LOGS_DIR, VPS_ROOT_DIR } from './paths.ts';

const execFileAsync = promisify(execFile);

interface ExternalSshxState {
  running: boolean;
  pid: number | null;
  url: string | null;
  startedAt: string | null;
  logs: string[];
  proc: ChildProcess | null;
}

export interface NativeSshxSession {
  id: string;
  label: string;
  createdAt: string;
  panes: number;
}

const externalSshx: ExternalSshxState = {
  running: false,
  pid: null,
  url: null,
  startedAt: null,
  logs: [],
  proc: null,
};

const nativeSessions: NativeSshxSession[] = [
  {
    id: `sshx-${crypto.randomBytes(4).toString('hex')}`,
    label: 'Primary Root Workspace',
    createdAt: new Date().toISOString(),
    panes: 1,
  },
];

async function findSshxBinary(): Promise<string | null> {
  const localBin = path.join(BIN_DIR, 'sshx');
  if (fs.existsSync(localBin)) return localBin;
  try {
    const { stdout } = await execFileAsync('which', ['sshx']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

export async function getSshxStatus() {
  const binPath = await findSshxBinary();
  return {
    binaryInstalled: Boolean(binPath),
    binaryPath: binPath,
    external: {
      running: externalSshx.running,
      pid: externalSshx.pid,
      url: externalSshx.url,
      startedAt: externalSshx.startedAt,
      logs: externalSshx.logs.slice(-30),
    },
    nativeSessions,
  };
}

export async function installAndStartExternalSshx() {
  if (externalSshx.running && externalSshx.proc && !externalSshx.proc.killed) {
    return getSshxStatus();
  }

  let binPath = await findSshxBinary();
  if (!binPath) {
    fs.mkdirSync(BIN_DIR, { recursive: true });
    const targetBin = path.join(BIN_DIR, 'sshx');
    const targetArch = os.arch() === 'arm64' ? 'aarch64' : 'x86_64';
    const url = `https://s3.amazonaws.com/sshx/sshx-${targetArch}-unknown-linux-musl.tar.gz`;
    const tmpTgz = path.join(BIN_DIR, 'sshx.tar.gz');

    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Failed to download sshx binary (HTTP ${resp.status})`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    fs.writeFileSync(tmpTgz, buf);
    await execFileAsync('tar', ['-xzf', tmpTgz, '-C', BIN_DIR]);
    fs.rmSync(tmpTgz, { force: true });
    fs.chmodSync(targetBin, 0o755);
    binPath = targetBin;
  }

  externalSshx.logs = [];
  externalSshx.url = null;
  externalSshx.running = true;
  externalSshx.startedAt = new Date().toISOString();

  const child = spawn(binPath, ['--quiet'], {
    cwd: VPS_ROOT_DIR,
    env: { ...process.env, HOME: VPS_ROOT_DIR, SHELL: '/bin/bash' },
  });
  externalSshx.proc = child;
  externalSshx.pid = child.pid ?? null;

  const logFile = path.join(LOGS_DIR, 'sshx.service.log');
  fs.mkdirSync(LOGS_DIR, { recursive: true });

  const handleChunk = (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    for (const line of text.split(/\r?\n/).filter(Boolean)) {
      externalSshx.logs.push(line);
      fs.appendFileSync(logFile, `${new Date().toISOString()} sshx: ${line}\n`, 'utf8');
      const m = /(https:\/\/sshx\.io\/s\/[A-Za-z0-9#_-]+)/.exec(line);
      if (m) externalSshx.url = m[1];
    }
  };

  child.stdout?.on('data', handleChunk);
  child.stderr?.on('data', handleChunk);
  child.on('exit', (code) => {
    externalSshx.running = false;
    externalSshx.pid = null;
    externalSshx.proc = null;
    externalSshx.logs.push(`sshx exited with code ${code ?? 0}`);
  });

  // Wait briefly (up to 3.5s) to capture the generated sshx.io URL immediately
  await new Promise<void>((resolve) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (externalSshx.url || !externalSshx.running || Date.now() - start > 3500) {
        clearInterval(timer);
        resolve();
      }
    }, 150);
  });

  return getSshxStatus();
}

export async function stopExternalSshx() {
  if (externalSshx.proc && !externalSshx.proc.killed) {
    externalSshx.proc.kill('SIGTERM');
  }
  externalSshx.running = false;
  externalSshx.pid = null;
  externalSshx.url = null;
  externalSshx.proc = null;
  return getSshxStatus();
}

export function createNativeSshxSession(label?: string): NativeSshxSession {
  const session: NativeSshxSession = {
    id: `sshx-${crypto.randomBytes(4).toString('hex')}`,
    label: label?.trim() || `Collaborative Session #${nativeSessions.length + 1}`,
    createdAt: new Date().toISOString(),
    panes: 1,
  };
  nativeSessions.push(session);
  return session;
}
