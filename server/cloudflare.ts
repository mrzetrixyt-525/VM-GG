import { type ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { extractCloudflareToken, extractTryCloudflareUrl, isValidCloudflareToken } from '../src/utils/vpsLogic.ts';
import { BIN_DIR, DATA_DIR, LOGS_DIR } from './paths.ts';
import { appendBootLog } from './system.ts';

const execFileAsync = promisify(execFile);
const CF_CONFIG_FILE = path.join(DATA_DIR, 'rgnodes-cloudflare.json');

interface PersistedCloudflareConfig {
  mode: 'quick' | 'token';
  token?: string;
  targetPort: number;
  customHostname?: string;
  autoStart: boolean;
}

export interface CloudflareStatus {
  binaryInstalled: boolean;
  binaryPath: string | null;
  version: string | null;
  running: boolean;
  mode: 'quick' | 'token';
  pid: number | null;
  publicUrl: string | null;
  customHostname: string | null;
  targetPort: number;
  protocol: 'auto' | 'http2' | 'quic';
  autoStart: boolean;
  hasStoredToken: boolean;
  maskedToken: string | null;
  startedAt: string | null;
  lastError: string | null;
  logs: string[];
}

let activeProc: ChildProcess | null = null;
let activePid: number | null = null;
let activeMode: 'quick' | 'token' = 'quick';
let activeUrl: string | null = null;
let activeStartedAt: string | null = null;
let activeLastError: string | null = null;
let activeTargetPort = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
let activeProtocol: 'auto' | 'http2' | 'quic' = 'http2';
const cfLogs: string[] = [];

function pushCfLog(line: string) {
  const clean = line.replace(/\r/g, '').trim();
  if (!clean) return;
  cfLogs.push(clean);
  if (cfLogs.length > 140) cfLogs.shift();
}

function loadConfig(): PersistedCloudflareConfig {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const defaultPort = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  if (fs.existsSync(CF_CONFIG_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(CF_CONFIG_FILE, 'utf8')) as Partial<PersistedCloudflareConfig>;
      return {
        mode: parsed.mode === 'token' ? 'token' : 'quick',
        token: parsed.token,
        targetPort: parsed.targetPort && parsed.targetPort >= 1 && parsed.targetPort <= 65535 ? parsed.targetPort : defaultPort,
        customHostname: parsed.customHostname,
        autoStart: Boolean(parsed.autoStart),
      };
    } catch {
      // fall through
    }
  }
  return { mode: 'quick', targetPort: defaultPort, autoStart: false };
}

function saveConfig(cfg: PersistedCloudflareConfig): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CF_CONFIG_FILE, JSON.stringify(cfg, null, 2), { encoding: 'utf8', mode: 0o600 });
}

export async function findCloudflaredBinary(): Promise<string | null> {
  const candidates = ['/usr/local/bin/cloudflared', '/usr/bin/cloudflared', path.join(BIN_DIR, 'cloudflared')];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  try {
    const { stdout } = await execFileAsync('which', ['cloudflared']);
    const p = stdout.trim();
    return p || null;
  } catch {
    return null;
  }
}

async function getCloudflaredVersion(binPath: string | null): Promise<string | null> {
  if (!binPath) return null;
  try {
    const { stdout } = await execFileAsync(binPath, ['--version'], { timeout: 4000 });
    return stdout.trim().split('\n')[0] || null;
  } catch {
    return null;
  }
}

function isPidAlive(pid: number | null): boolean {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function installCloudflaredBinary(): Promise<CloudflareStatus> {
  const existing = await findCloudflaredBinary();
  if (existing) {
    return getCloudflareStatus();
  }

  const arch = os.arch();
  const cfArch = arch === 'arm64' ? 'arm64' : arch === 'arm' ? 'arm' : 'amd64';
  const url = `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${cfArch}`;

  let target = '/usr/local/bin/cloudflared';
  try {
    fs.accessSync('/usr/local/bin', fs.constants.W_OK);
  } catch {
    fs.mkdirSync(BIN_DIR, { recursive: true });
    target = path.join(BIN_DIR, 'cloudflared');
  }

  const tmpPath = `${target}.tmp-${process.pid}`;
  pushCfLog(`Downloading real cloudflared (${cfArch}) from Cloudflare releases...`);
  await execFileAsync('curl', ['-fsSL', '-L', url, '-o', tmpPath], { timeout: 120000 });
  fs.chmodSync(tmpPath, 0o755);
  fs.renameSync(tmpPath, target);
  pushCfLog(`Installed cloudflared at ${target}`);
  appendBootLog(`[${new Date().toISOString()}] Cloudflare Tunnel binary installed at ${target}`);

  return getCloudflareStatus();
}

function attachProcessListeners(proc: ChildProcess) {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const logFile = path.join(LOGS_DIR, 'cloudflared.log');

  const handleChunk = (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    fs.appendFileSync(logFile, text, 'utf8');
    for (const line of text.split('\n')) {
      const clean = line.trim();
      if (!clean) continue;
      pushCfLog(clean);
      const foundUrl = extractTryCloudflareUrl(clean);
      if (foundUrl) {
        activeUrl = foundUrl;
        activeLastError = null;
        appendBootLog(`[${new Date().toISOString()}] Cloudflare Quick Tunnel online: ${foundUrl}`);
      } else if (/failed|error|unauthorized|429/i.test(clean) && !/thank you for trying/i.test(clean)) {
        activeLastError = clean;
      }
    }
  };

  proc.stdout?.on('data', handleChunk);
  proc.stderr?.on('data', handleChunk);
  proc.on('exit', (code, signal) => {
    pushCfLog(`cloudflared exited (code=${code ?? 'null'}, signal=${signal ?? 'none'})`);
    if (code && code !== 0 && !activeLastError) {
      activeLastError = `cloudflared exited with code ${code}`;
    }
    if (activeProc === proc) {
      activeProc = null;
      activePid = null;
      activeStartedAt = null;
      activeUrl = null;
    }
  });
}

export async function stopCloudflareTunnel(): Promise<CloudflareStatus> {
  if (activeProc) {
    try {
      activeProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  } else if (activePid && isPidAlive(activePid)) {
    try {
      process.kill(activePid, 'SIGTERM');
    } catch {
      // ignore
    }
  }
  activeProc = null;
  activePid = null;
  activeStartedAt = null;
  activeUrl = null;
  pushCfLog('Cloudflare Tunnel stopped.');
  return getCloudflareStatus();
}

export async function startQuickTunnel(targetPort?: number, protocol?: 'auto' | 'http2' | 'quic'): Promise<CloudflareStatus> {
  let bin = await findCloudflaredBinary();
  if (!bin) {
    await installCloudflaredBinary();
    bin = await findCloudflaredBinary();
  }
  if (!bin) {
    throw new Error('cloudflared binary could not be found or installed');
  }

  await stopCloudflareTunnel();
  const cfg = loadConfig();
  const port = targetPort && targetPort >= 1 && targetPort <= 65535 ? targetPort : cfg.targetPort;
  const proto = protocol === 'quic' || protocol === 'auto' ? protocol : 'http2';
  activeTargetPort = port;
  activeProtocol = proto;
  activeMode = 'quick';
  activeUrl = null;
  activeLastError = null;
  cfLogs.length = 0;

  saveConfig({ ...cfg, mode: 'quick', targetPort: port });

  const args = ['tunnel', '--url', `http://127.0.0.1:${port}`, '--no-autoupdate', '--metrics', '127.0.0.1:0'];
  if (proto !== 'auto') {
    args.push('--protocol', proto);
  }

  const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: false });

  activeProc = proc;
  activePid = proc.pid ?? null;
  activeStartedAt = new Date().toISOString();
  attachProcessListeners(proc);

  const deadline = Date.now() + 14000;
  while (Date.now() < deadline && !activeUrl && activeProc && isPidAlive(activePid)) {
    await new Promise((r) => setTimeout(r, 400));
  }

  return getCloudflareStatus();
}

export async function startTokenTunnel(payload: {
  token?: string;
  customHostname?: string;
  autoStart?: boolean;
  protocol?: 'auto' | 'http2' | 'quic';
}): Promise<CloudflareStatus> {
  let bin = await findCloudflaredBinary();
  if (!bin) {
    await installCloudflaredBinary();
    bin = await findCloudflaredBinary();
  }
  if (!bin) {
    throw new Error('cloudflared binary could not be found or installed');
  }

  const cfg = loadConfig();
  const rawToken = payload.token?.trim() || cfg.token || '';
  const nextToken = extractCloudflareToken(rawToken);
  if (!isValidCloudflareToken(nextToken)) {
    throw new Error('Invalid Cloudflare Tunnel token. Paste your TUNNEL_TOKEN or the cloudflared service install command.');
  }

  await stopCloudflareTunnel();
  const proto = payload.protocol === 'quic' || payload.protocol === 'http2' ? payload.protocol : 'auto';
  activeProtocol = proto;
  activeMode = 'token';
  activeLastError = null;
  activeUrl = payload.customHostname?.trim()
    ? payload.customHostname.trim().startsWith('http')
      ? payload.customHostname.trim()
      : `https://${payload.customHostname.trim()}`
    : null;
  cfLogs.length = 0;

  saveConfig({
    ...cfg,
    mode: 'token',
    token: nextToken,
    customHostname: payload.customHostname?.trim() || cfg.customHostname || '',
    autoStart: payload.autoStart ?? cfg.autoStart,
  });

  const args = ['tunnel', '--no-autoupdate'];
  if (proto !== 'auto') {
    args.push('--protocol', proto);
  }
  args.push('run', '--token', nextToken);

  const proc = spawn(bin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  activeProc = proc;
  activePid = proc.pid ?? null;
  activeStartedAt = new Date().toISOString();
  attachProcessListeners(proc);
  appendBootLog(`[${new Date().toISOString()}] Started Cloudflare Zero Trust Named Tunnel (PID ${activePid})`);

  await new Promise((r) => setTimeout(r, 2200));
  return getCloudflareStatus();
}

export async function clearCloudflareToken(): Promise<CloudflareStatus> {
  const cfg = loadConfig();
  if (activeMode === 'token') {
    await stopCloudflareTunnel();
  }
  saveConfig({
    mode: 'quick',
    targetPort: cfg.targetPort,
    customHostname: '',
    autoStart: false,
  });
  return getCloudflareStatus();
}

export async function getCloudflareStatus(): Promise<CloudflareStatus> {
  const binPath = await findCloudflaredBinary();
  const version = await getCloudflaredVersion(binPath);
  const cfg = loadConfig();
  const running = Boolean(activeProc && isPidAlive(activePid));

  let maskedToken: string | null = null;
  if (cfg.token) {
    maskedToken = cfg.token.length > 14 ? `${cfg.token.slice(0, 6)}••••••${cfg.token.slice(-6)}` : '••••••••••••';
  }

  return {
    binaryInstalled: Boolean(binPath),
    binaryPath: binPath,
    version,
    running,
    mode: running ? activeMode : cfg.mode,
    pid: running ? activePid : null,
    publicUrl: running ? activeUrl : null,
    customHostname: cfg.customHostname || null,
    targetPort: running ? activeTargetPort : cfg.targetPort,
    protocol: activeProtocol,
    autoStart: cfg.autoStart,
    hasStoredToken: Boolean(cfg.token),
    maskedToken,
    startedAt: running ? activeStartedAt : null,
    lastError: activeLastError,
    logs: [...cfLogs.slice(-60)],
  };
}

export async function initCloudflareAutoStart(): Promise<void> {
  const cfg = loadConfig();
  if (cfg.autoStart && cfg.mode === 'token' && cfg.token && isValidCloudflareToken(cfg.token)) {
    try {
      await startTokenTunnel({ token: cfg.token, customHostname: cfg.customHostname, autoStart: true });
    } catch (err) {
      pushCfLog(`Auto-start failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    }
  }
}
