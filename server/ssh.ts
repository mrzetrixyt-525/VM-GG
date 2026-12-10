import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { isValidPortNumber, isValidSshPublicKey } from '../src/utils/vpsLogic.ts';
import { DATA_DIR } from './paths.ts';
import { ensureAptHealthConfig } from './proot.ts';
import { appendBootLog, detectRealPublicIpv4, getLocalIpv4 } from './system.ts';

const execFileAsync = promisify(execFile);
const SSH_CONFIG_DROPIN = '/etc/ssh/sshd_config.d/99-rgnodes.conf';
const AUTHORIZED_KEYS_FILE = '/root/.ssh/authorized_keys';
const SSH_STATE_FILE = path.join(DATA_DIR, 'rgnodes-ssh.json');

interface PersistedSshState {
  port: number;
  passwordAuth: boolean;
  autoStart: boolean;
}

export interface SshAuthorizedKeyInfo {
  index: number;
  type: string;
  fingerprint: string;
  comment: string;
  raw: string;
}

export interface SshServerStatus {
  installed: boolean;
  running: boolean;
  pid: number | null;
  port: number;
  passwordAuth: boolean;
  permitRootLogin: boolean;
  autoStart: boolean;
  publicIpv4: string | null;
  localIpv4: string | null;
  sshCommand: string;
  authorizedKeys: SshAuthorizedKeyInfo[];
  lastError: string | null;
}

function loadSshState(): PersistedSshState {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(SSH_STATE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SSH_STATE_FILE, 'utf8')) as Partial<PersistedSshState>;
      return {
        port: parsed.port && isValidPortNumber(parsed.port) ? parsed.port : 22,
        passwordAuth: parsed.passwordAuth ?? true,
        autoStart: parsed.autoStart ?? true,
      };
    } catch {
      // fall through
    }
  }
  return { port: 22, passwordAuth: true, autoStart: true };
}

function saveSshState(state: PersistedSshState): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SSH_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

async function findSshdBinary(): Promise<string | null> {
  for (const p of ['/usr/sbin/sshd', '/sbin/sshd']) {
    if (fs.existsSync(p)) return p;
  }
  try {
    const { stdout } = await execFileAsync('which', ['sshd']);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function getRunningSshdPid(): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync('pgrep', ['-xo', 'sshd']);
    const pid = Number.parseInt(stdout.trim(), 10);
    return Number.isFinite(pid) ? pid : null;
  } catch {
    try {
      const { stdout } = await execFileAsync('pgrep', ['-x', 'sshd']);
      const first = Number.parseInt(stdout.trim().split('\n')[0] || '', 10);
      return Number.isFinite(first) ? first : null;
    } catch {
      return null;
    }
  }
}

function readConfiguredPort(defaultPort: number): number {
  for (const file of [SSH_CONFIG_DROPIN, '/etc/ssh/sshd_config']) {
    try {
      if (!fs.existsSync(file)) continue;
      const content = fs.readFileSync(file, 'utf8');
      const m = /^\s*Port\s+(\d{1,5})\b/m.exec(content);
      if (m) {
        const p = Number.parseInt(m[1], 10);
        if (isValidPortNumber(p)) return p;
      }
    } catch {
      // ignore
    }
  }
  return defaultPort;
}

function readAuthorizedKeys(): SshAuthorizedKeyInfo[] {
  try {
    if (!fs.existsSync(AUTHORIZED_KEYS_FILE)) return [];
    const lines = fs
      .readFileSync(AUTHORIZED_KEYS_FILE, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));

    return lines.map((raw, index) => {
      const parts = raw.split(/\s+/);
      const type = parts[0] || 'ssh-key';
      const body = parts[1] || '';
      const comment = parts.slice(2).join(' ') || `key-${index + 1}`;
      const fingerprint = body.length > 16 ? `${body.slice(0, 8)}...${body.slice(-8)}` : body;
      return { index, type, fingerprint, comment, raw };
    });
  } catch {
    return [];
  }
}

function writeSshDropinConfig(port: number, passwordAuth: boolean): void {
  fs.mkdirSync(path.dirname(SSH_CONFIG_DROPIN), { recursive: true });
  const conf = [
    '# Managed by RGNODES™ Control Plane',
    `Port ${port}`,
    'AddressFamily any',
    'ListenAddress 0.0.0.0',
    'PermitRootLogin yes',
    `PasswordAuthentication ${passwordAuth ? 'yes' : 'no'}`,
    'PubkeyAuthentication yes',
    'X11Forwarding no',
    'ClientAliveInterval 60',
    'ClientAliveCountMax 3',
    '',
  ].join('\n');
  fs.writeFileSync(SSH_CONFIG_DROPIN, conf, 'utf8');
}

async function setLinuxRootPassword(password: string): Promise<void> {
  if (password.length < 6 || /[\r\n\0]/.test(password)) {
    throw new Error('Root SSH password must be at least 6 characters without newlines');
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn('chpasswd', [], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `chpasswd failed (${code})`));
    });
    child.stdin.write(`root:${password}\n`);
    child.stdin.end();
  });
}

export async function getSshServerStatus(lastError: string | null = null): Promise<SshServerStatus> {
  const [sshdBin, pid, publicIpv4] = await Promise.all([
    findSshdBinary(),
    getRunningSshdPid(),
    detectRealPublicIpv4(),
  ]);
  const state = loadSshState();
  const port = readConfiguredPort(state.port);
  const localIpv4 = getLocalIpv4();
  const hostTarget = publicIpv4 || localIpv4 || '127.0.0.1';
  const sshCommand = port === 22 ? `ssh root@${hostTarget}` : `ssh root@${hostTarget} -p ${port}`;

  return {
    installed: Boolean(sshdBin),
    running: Boolean(pid),
    pid,
    port,
    passwordAuth: state.passwordAuth,
    permitRootLogin: true,
    autoStart: state.autoStart,
    publicIpv4,
    localIpv4,
    sshCommand,
    authorizedKeys: readAuthorizedKeys(),
    lastError,
  };
}

export async function createOrConfigureSsh(options: {
  port?: number;
  rootPassword?: string;
  publicKey?: string;
  passwordAuth?: boolean;
  autoStart?: boolean;
}): Promise<SshServerStatus> {
  const state = loadSshState();
  const port = options.port !== undefined ? Number(options.port) : state.port;
  if (!isValidPortNumber(port)) {
    throw new Error('SSH port must be between 1 and 65535');
  }
  const passwordAuth = options.passwordAuth ?? state.passwordAuth;
  const autoStart = options.autoStart ?? state.autoStart;

  ensureAptHealthConfig();
  let sshdBin = await findSshdBinary();
  if (!sshdBin) {
    await execFileAsync('apt-get', ['update', '-y'], {
      timeout: 60000,
      env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
    });
    await execFileAsync('apt-get', ['install', '-y', 'openssh-server'], {
      timeout: 120000,
      env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
    });
    sshdBin = await findSshdBinary();
  }
  if (!sshdBin) {
    throw new Error('openssh-server binary not found after installation');
  }

  fs.mkdirSync('/run/sshd', { recursive: true, mode: 0o755 });
  await execFileAsync('ssh-keygen', ['-A'], { timeout: 15000 });
  writeSshDropinConfig(port, passwordAuth);

  if (options.rootPassword && options.rootPassword.trim().length > 0) {
    await setLinuxRootPassword(options.rootPassword.trim());
  }

  if (options.publicKey && options.publicKey.trim().length > 0) {
    const cleanKey = options.publicKey.trim();
    if (!isValidSshPublicKey(cleanKey)) {
      throw new Error('Invalid OpenSSH public key format (expected ssh-ed25519 or ssh-rsa ...)');
    }
    fs.mkdirSync('/root/.ssh', { recursive: true, mode: 0o700 });
    const existing = fs.existsSync(AUTHORIZED_KEYS_FILE) ? fs.readFileSync(AUTHORIZED_KEYS_FILE, 'utf8') : '';
    if (!existing.includes(cleanKey)) {
      const next = existing.trim() ? `${existing.trim()}\n${cleanKey}\n` : `${cleanKey}\n`;
      fs.writeFileSync(AUTHORIZED_KEYS_FILE, next, { encoding: 'utf8', mode: 0o600 });
    }
  }

  // Validate sshd configuration before restarting
  await execFileAsync(sshdBin, ['-t'], { timeout: 5000 });

  saveSshState({ port, passwordAuth, autoStart });

  if (fs.existsSync('/run/systemd/system')) {
    try {
      await execFileAsync('systemctl', ['enable', '--now', 'ssh'], { timeout: 10000 });
      await execFileAsync('systemctl', ['restart', 'ssh'], { timeout: 10000 });
      appendBootLog(`[${new Date().toISOString()}] OpenSSH server active on port ${port} via systemd`);
      return getSshServerStatus();
    } catch {
      // Fallback to direct sshd launch below
    }
  }

  // Stop existing sshd listener cleanly before starting on new config/port
  const existingPid = await getRunningSshdPid();
  if (existingPid) {
    try {
      process.kill(existingPid, 'SIGTERM');
      await new Promise((r) => setTimeout(r, 350));
    } catch {
      // ignore
    }
  }

  await execFileAsync(sshdBin, ['-p', String(port)], { timeout: 8000 });
  appendBootLog(`[${new Date().toISOString()}] OpenSSH server (sshd) started cleanly on port ${port}`);
  return getSshServerStatus();
}

export async function stopSshServer(): Promise<SshServerStatus> {
  if (fs.existsSync('/run/systemd/system')) {
    try {
      await execFileAsync('systemctl', ['stop', 'ssh'], { timeout: 8000 });
    } catch {
      // ignore
    }
  }
  const pid = await getRunningSshdPid();
  if (pid) {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // ignore
    }
  }
  return getSshServerStatus();
}

export async function generateSshKeypair(label?: string): Promise<{
  publicKey: string;
  privateKey: string;
  status: SshServerStatus;
}> {
  const cleanLabel = (label || 'rgnodes-root').replace(/[^a-zA-Z0-9._@-]/g, '').slice(0, 40) || 'rgnodes-root';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rgnode-sshgen-'));
  const keyPath = path.join(tmpDir, 'id_ed25519');
  try {
    await execFileAsync('ssh-keygen', ['-t', 'ed25519', '-N', '', '-C', `${cleanLabel}@rgnode`, '-f', keyPath], {
      timeout: 10000,
    });
    const publicKey = fs.readFileSync(`${keyPath}.pub`, 'utf8').trim();
    const privateKey = fs.readFileSync(keyPath, 'utf8');

    fs.mkdirSync('/root/.ssh', { recursive: true, mode: 0o700 });
    const existing = fs.existsSync(AUTHORIZED_KEYS_FILE) ? fs.readFileSync(AUTHORIZED_KEYS_FILE, 'utf8') : '';
    const next = existing.trim() ? `${existing.trim()}\n${publicKey}\n` : `${publicKey}\n`;
    fs.writeFileSync(AUTHORIZED_KEYS_FILE, next, { encoding: 'utf8', mode: 0o600 });

    const status = await getSshServerStatus();
    return { publicKey, privateKey, status };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function removeAuthorizedKey(index: number): Promise<SshServerStatus> {
  if (!fs.existsSync(AUTHORIZED_KEYS_FILE)) {
    return getSshServerStatus();
  }
  const lines = fs
    .readFileSync(AUTHORIZED_KEYS_FILE, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  if (index < 0 || index >= lines.length) {
    throw new Error('Authorized key index out of range');
  }
  lines.splice(index, 1);
  fs.writeFileSync(AUTHORIZED_KEYS_FILE, lines.length > 0 ? `${lines.join('\n')}\n` : '', {
    encoding: 'utf8',
    mode: 0o600,
  });
  return getSshServerStatus();
}

export async function initSshAutoStart(): Promise<void> {
  const state = loadSshState();
  if (!state.autoStart) return;
  const sshdBin = await findSshdBinary();
  if (!sshdBin) return;
  const pid = await getRunningSshdPid();
  if (pid) return;
  try {
    await createOrConfigureSsh({ port: state.port, passwordAuth: state.passwordAuth, autoStart: true });
  } catch {
    // Non-fatal if container limits port bind on auto-init
  }
}
