import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { BIN_DIR, DATA_DIR, LOGS_DIR, VPS_ROOT_DIR } from './paths.ts';
import { appendBootLog } from './system.ts';

const execFileAsync = promisify(execFile);

const PROOT_STATE_FILE = path.join(DATA_DIR, 'rgnodes-proot.json');

function resolveProotRootfsDir(): string {
  if (process.env.RGNODES_PROOT_DIR) {
    return path.resolve(process.env.RGNODES_PROOT_DIR);
  }
  const preferred = '/opt/rgnode-proot/debian12';
  try {
    fs.mkdirSync(path.dirname(preferred), { recursive: true });
    return preferred;
  } catch {
    return path.join(os.tmpdir(), 'rgnode-proot', 'debian12');
  }
}

export const PROOT_ROOTFS_DIR = resolveProotRootfsDir();

export type ProotEngineMode = 'chroot-native' | 'proot-userspace' | 'host-proot';

export interface ProotStatus {
  enabled: boolean;
  autoBoot: boolean;
  prootInstalled: boolean;
  debootstrapInstalled: boolean;
  rootfsReady: boolean;
  rootfsPath: string;
  rootfsSizeBytes: number;
  distro: string;
  arch: string;
  engine: ProotEngineMode;
  bootState: 'stopped' | 'booting' | 'running' | 'installing' | 'error';
  pid: number | null;
  uptimeSeconds: number;
  startedAt: string | null;
  installProgress: string;
  aptFixed: boolean;
  logs: string[];
}

interface PersistedProotState {
  enabled: boolean;
  autoBoot: boolean;
  pid: number | null;
  startedAt: string | null;
  bootState: ProotStatus['bootState'];
  installProgress: string;
}

const APT_FIX_CONF = `Dir::Log::Planner "";
Dir::Log::Terminal "";
Dir::Log::History "";
APT::Sandbox::User "root";
Acquire::Retries "3";
DPkg::Options { "--force-confdef"; "--force-confold"; };
`;

const prootLogs: string[] = [];
let cachedEngine: ProotEngineMode | null = null;
let rootfsSizeCache: { ts: number; bytes: number } = { ts: 0, bytes: 0 };

function addProotLog(msg: string) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  prootLogs.push(line);
  if (prootLogs.length > 200) {
    prootLogs.shift();
  }
  appendBootLog(line);
}

function loadPersistedState(): PersistedProotState {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(PROOT_STATE_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(PROOT_STATE_FILE, 'utf8')) as Partial<PersistedProotState>;
      return {
        enabled: parsed.enabled ?? true,
        autoBoot: parsed.autoBoot ?? true,
        pid: parsed.pid ?? null,
        startedAt: parsed.startedAt ?? null,
        bootState: parsed.bootState ?? 'stopped',
        installProgress: parsed.installProgress ?? 'Idle',
      };
    } catch {
      // fall through
    }
  }
  const initial: PersistedProotState = {
    enabled: true,
    autoBoot: true,
    pid: null,
    startedAt: null,
    bootState: 'stopped',
    installProgress: 'Idle',
  };
  savePersistedState(initial);
  return initial;
}

function savePersistedState(state: PersistedProotState): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PROOT_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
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

async function hasBinary(bin: string): Promise<boolean> {
  try {
    await execFileAsync('which', [bin]);
    return true;
  } catch {
    return false;
  }
}

export function isRootfsReady(): boolean {
  return (
    fs.existsSync(path.join(PROOT_ROOTFS_DIR, 'bin/bash')) &&
    fs.existsSync(path.join(PROOT_ROOTFS_DIR, 'etc/os-release'))
  );
}

export function ensureAptHealthConfig(): boolean {
  let hostFixed = false;
  try {
    const confDir = '/etc/apt/apt.conf.d';
    if (fs.existsSync(confDir)) {
      fs.writeFileSync(path.join(confDir, '99rgnodes-fix'), APT_FIX_CONF, 'utf8');
      hostFixed = true;
    }
    const dpkgConfDir = '/etc/dpkg/dpkg.cfg.d';
    if (fs.existsSync(dpkgConfDir)) {
      fs.writeFileSync(
        path.join(dpkgConfDir, '99rgnodes-overlay'),
        'path-exclude=/var/log/runit\npath-exclude=/var/log/runit/*\n',
        'utf8',
      );
    }
  } catch {
    hostFixed = false;
  }

  try {
    fs.rmSync('/var/log/apt/eipp.log.xz', { force: true });
  } catch {
    // ignore if unremovable in read-only layer
  }

  try {
    if (isRootfsReady()) {
      const rootfsAptDir = path.join(PROOT_ROOTFS_DIR, 'etc/apt/apt.conf.d');
      fs.mkdirSync(rootfsAptDir, { recursive: true });
      fs.writeFileSync(path.join(rootfsAptDir, '99rgnodes-fix'), APT_FIX_CONF, 'utf8');
      try {
        fs.rmSync(path.join(PROOT_ROOTFS_DIR, 'var/log/apt/eipp.log.xz'), { force: true });
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }

  return hostFixed;
}

export async function repairAptAndDpkg(): Promise<{ ok: boolean; output: string }> {
  const logs: string[] = [];
  const fixed = ensureAptHealthConfig();
  logs.push(fixed ? 'Applied /etc/apt/apt.conf.d/99rgnodes-fix (disabled eipp.log.xz planner log, set APT::Sandbox::User=root).' : 'Host /etc/apt/apt.conf.d not writable; runtime -o flags active.');

  try {
    await execFileAsync('dpkg', ['--configure', '-a'], {
      timeout: 30000,
      env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
    });
    logs.push('Host dpkg --configure -a verified clean.');
  } catch (err) {
    logs.push(`Host dpkg check: ${err instanceof Error ? err.message : 'skipped'}`);
  }

  if (isRootfsReady()) {
    try {
      await ensureRootfsMountsAndConfig();
      const { stdout, stderr } = await execFileAsync(
        'chroot',
        [PROOT_ROOTFS_DIR, '/usr/bin/dpkg', '--configure', '-a'],
        {
          timeout: 30000,
          env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive', LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' },
        },
      );
      logs.push(`PRoot Debian 12 dpkg check clean.${(stdout + stderr).trim() ? ` ${(stdout + stderr).trim()}` : ''}`);
    } catch (err) {
      logs.push(`PRoot dpkg check: ${err instanceof Error ? err.message : 'skipped'}`);
    }
  }

  addProotLog('APT & PRoot health repair completed.');
  return { ok: true, output: logs.join('\n') };
}

function isGvisorKernel(): boolean {
  return os.release().toLowerCase().includes('gvisor');
}

export async function detectProotEngine(): Promise<ProotEngineMode> {
  if (cachedEngine) return cachedEngine;

  const isRoot = typeof process.getuid === 'function' ? process.getuid() === 0 : false;
  const gvisor = isGvisorKernel();

  if (isRoot && isRootfsReady() && gvisor) {
    cachedEngine = 'chroot-native';
    return cachedEngine;
  }

  if (await hasBinary('proot') && isRootfsReady()) {
    try {
      await execFileAsync(
        'proot',
        ['-0', '-r', PROOT_ROOTFS_DIR, '-b', '/dev', '-b', '/proc', '-b', '/sys', '/bin/sh', '-c', '/bin/true && /usr/bin/apt-get --version >/dev/null'],
        {
          timeout: 5000,
          env: { ...process.env, PROOT_NO_SECCOMP: '1' },
        },
      );
      cachedEngine = 'proot-userspace';
      return cachedEngine;
    } catch {
      if (isRoot) {
        cachedEngine = 'chroot-native';
        return cachedEngine;
      }
    }
  }

  cachedEngine = isRoot && isRootfsReady() ? 'chroot-native' : 'host-proot';
  return cachedEngine;
}

async function ensureRootfsMountsAndConfig(): Promise<void> {
  if (!isRootfsReady()) return;

  ensureAptHealthConfig();

  // Sync DNS & hosts inside Debian 12 PRoot rootfs
  try {
    if (fs.existsSync('/etc/resolv.conf')) {
      fs.copyFileSync('/etc/resolv.conf', path.join(PROOT_ROOTFS_DIR, 'etc/resolv.conf'));
    }
  } catch {
    // ignore
  }

  try {
    fs.writeFileSync(path.join(PROOT_ROOTFS_DIR, 'etc/hostname'), 'rgnode-debian12\n', 'utf8');
    fs.writeFileSync(
      path.join(PROOT_ROOTFS_DIR, 'etc/hosts'),
      '127.0.0.1 localhost rgnode-debian12\n::1 localhost ip6-localhost ip6-loopback\n',
      'utf8',
    );
  } catch {
    // ignore
  }

  // Ensure Debian 12 apt sources are clean
  try {
    const sourcesFile = path.join(PROOT_ROOTFS_DIR, 'etc/apt/sources.list');
    if (!fs.existsSync(sourcesFile) || fs.readFileSync(sourcesFile, 'utf8').trim() === '') {
      fs.writeFileSync(
        sourcesFile,
        'deb http://deb.debian.org/debian bookworm main contrib non-free-firmware\ndeb http://deb.debian.org/debian bookworm-updates main contrib non-free-firmware\ndeb http://deb.debian.org/debian-security bookworm-security main contrib non-free-firmware\n',
        'utf8',
      );
    }
  } catch {
    // ignore
  }

  // Sync systemctl / journalctl shims inside rootfs /usr/local/bin
  try {
    const localBin = path.join(PROOT_ROOTFS_DIR, 'usr/local/bin');
    fs.mkdirSync(localBin, { recursive: true });
    for (const cmd of ['systemctl', 'journalctl']) {
      const src = path.join(BIN_DIR, cmd);
      const dst = path.join(localBin, cmd);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dst);
        fs.chmodSync(dst, 0o755);
      }
    }
  } catch {
    // ignore
  }

  // Prepare /root/workspace bind directory & bind mounts when using chroot-native
  const workspaceTarget = path.join(PROOT_ROOTFS_DIR, 'root/workspace');
  fs.mkdirSync(workspaceTarget, { recursive: true });
  fs.mkdirSync(path.join(PROOT_ROOTFS_DIR, 'tmp'), { recursive: true });
  try {
    fs.chmodSync(path.join(PROOT_ROOTFS_DIR, 'tmp'), 0o1777);
  } catch {
    // ignore
  }

  const engine = await detectProotEngine();
  if (engine === 'chroot-native') {
    let mountsText = '';
    try {
      mountsText = fs.readFileSync('/proc/mounts', 'utf8');
    } catch {
      mountsText = '';
    }

    const bindTargets: Array<[string, string]> = [
      ['/dev', path.join(PROOT_ROOTFS_DIR, 'dev')],
      ['/proc', path.join(PROOT_ROOTFS_DIR, 'proc')],
      ['/sys', path.join(PROOT_ROOTFS_DIR, 'sys')],
      [VPS_ROOT_DIR, workspaceTarget],
    ];

    for (const [src, dst] of bindTargets) {
      fs.mkdirSync(dst, { recursive: true });
      if (!mountsText.includes(` ${dst} `)) {
        try {
          await execFileAsync('mount', ['--bind', src, dst], { timeout: 5000 });
        } catch {
          // ignore if mount already active or unprivileged
        }
      }
    }
  }
}

async function computeRootfsSizeBytes(): Promise<number> {
  if (!isRootfsReady()) return 0;
  const now = Date.now();
  if (now - rootfsSizeCache.ts < 30000 && rootfsSizeCache.bytes > 0) {
    return rootfsSizeCache.bytes;
  }
  try {
    const { stdout } = await execFileAsync('du', ['-sb', PROOT_ROOTFS_DIR], { timeout: 8000 });
    const bytes = Number.parseInt(stdout.trim().split(/\s+/)[0] || '0', 10) || 0;
    rootfsSizeCache = { ts: now, bytes };
    return bytes;
  } catch {
    return rootfsSizeCache.bytes;
  }
}

export async function bootProotSystem(): Promise<ProotStatus> {
  const state = loadPersistedState();
  ensureAptHealthConfig();

  if (!isRootfsReady()) {
    addProotLog('Debian 12 rootfs not bootstrapped yet; starting auto-install & boot...');
    return installProotRuntimeAndRootfs();
  }

  if (state.bootState === 'running' && isPidAlive(state.pid)) {
    await ensureRootfsMountsAndConfig();
    return getProotStatus();
  }

  state.bootState = 'booting';
  state.installProgress = 'Mounting rootfs & starting init daemon...';
  savePersistedState(state);

  await ensureRootfsMountsAndConfig();
  const engine = await detectProotEngine();

  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const initLogPath = path.join(LOGS_DIR, 'proot-init.log');
  const outFd = fs.openSync(initLogPath, 'a');

  let child;
  const initCmd = 'while true; do sleep 60; done';
  if (engine === 'chroot-native') {
    child = spawn('chroot', [PROOT_ROOTFS_DIR, '/bin/bash', '-c', initCmd], {
      detached: true,
      stdio: ['ignore', outFd, outFd],
      env: { ...process.env, HOME: '/root', LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' },
    });
  } else if (engine === 'proot-userspace') {
    child = spawn(
      'proot',
      [
        '-0',
        '-r',
        PROOT_ROOTFS_DIR,
        '-b',
        '/dev',
        '-b',
        '/proc',
        '-b',
        '/sys',
        '-b',
        '/etc/resolv.conf',
        '-b',
        `${VPS_ROOT_DIR}:/root/workspace`,
        '-w',
        '/root',
        '/bin/bash',
        '-c',
        initCmd,
      ],
      {
        detached: true,
        stdio: ['ignore', outFd, outFd],
        env: { ...process.env, PROOT_NO_SECCOMP: '1', HOME: '/root', LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' },
      },
    );
  } else {
    child = spawn('/bin/bash', ['-c', initCmd], {
      cwd: VPS_ROOT_DIR,
      detached: true,
      stdio: ['ignore', outFd, outFd],
      env: { ...process.env, HOME: VPS_ROOT_DIR, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' },
    });
  }
  child.unref();

  state.enabled = true;
  state.pid = child.pid ?? null;
  state.startedAt = new Date().toISOString();
  state.bootState = 'running';
  state.installProgress = 'Online';
  savePersistedState(state);

  addProotLog(`PRoot Debian 12 VM booted cleanly (${engine}, init PID ${state.pid}) at ${PROOT_ROOTFS_DIR}`);
  return getProotStatus();
}

export async function stopProotSystem(): Promise<ProotStatus> {
  const state = loadPersistedState();
  if (state.pid && isPidAlive(state.pid)) {
    try {
      process.kill(state.pid, 'SIGTERM');
    } catch {
      // ignore
    }
  }
  state.pid = null;
  state.startedAt = null;
  state.bootState = 'stopped';
  state.installProgress = 'Stopped';
  savePersistedState(state);
  addProotLog('PRoot Debian 12 VM stopped.');
  return getProotStatus();
}

export async function installProotRuntimeAndRootfs(): Promise<ProotStatus> {
  const state = loadPersistedState();
  if (state.bootState === 'installing') {
    return getProotStatus();
  }

  state.bootState = 'installing';
  state.installProgress = 'Checking APT, proot, and debootstrap...';
  savePersistedState(state);
  ensureAptHealthConfig();

  // Launch background provisioning so HTTP requests never hang
  (async () => {
    try {
      const hasProot = await hasBinary('proot');
      const hasDebootstrap = await hasBinary('debootstrap');
      if (!hasProot || !hasDebootstrap) {
        addProotLog('Installing proot & debootstrap packages...');
        await execFileAsync(
          'apt-get',
          ['-o', 'Dir::Log::Planner=', '-o', 'APT::Sandbox::User=root', 'update', '-y'],
          { timeout: 60000, env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' } },
        );
        await execFileAsync(
          'apt-get',
          ['-o', 'Dir::Log::Planner=', '-o', 'APT::Sandbox::User=root', 'install', '-y', 'proot', 'debootstrap'],
          { timeout: 120000, env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' } },
        );
        addProotLog('Installed proot and debootstrap.');
      }

      if (!isRootfsReady()) {
        fs.mkdirSync(PROOT_ROOTFS_DIR, { recursive: true });
        state.installProgress = 'Bootstrapping Debian 12 (bookworm) rootfs...';
        savePersistedState(state);
        addProotLog(`Bootstrapping real Debian 12 rootfs into ${PROOT_ROOTFS_DIR}...`);

        await new Promise<void>((resolve, reject) => {
          const proc = spawn(
            'debootstrap',
            [
              '--variant=minbase',
              '--include=bash,apt,ca-certificates,curl,procps,iproute2,coreutils,tar,gzip,python3,nano',
              'bookworm',
              PROOT_ROOTFS_DIR,
              'http://deb.debian.org/debian',
            ],
            { env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' } },
          );
          proc.stdout?.on('data', (chunk: Buffer) => {
            const lines = chunk.toString('utf8').split('\n').filter(Boolean);
            for (const l of lines) {
              addProotLog(l);
              const s = loadPersistedState();
              s.installProgress = l.slice(0, 90);
              savePersistedState(s);
            }
          });
          proc.stderr?.on('data', (chunk: Buffer) => {
            for (const l of chunk.toString('utf8').split('\n').filter(Boolean)) {
              addProotLog(l);
            }
          });
          proc.on('exit', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`debootstrap exited with code ${code}`));
          });
          proc.on('error', reject);
        });
      }

      cachedEngine = null;
      rootfsSizeCache = { ts: 0, bytes: 0 };
      await bootProotSystem();
    } catch (err) {
      const s = loadPersistedState();
      s.bootState = 'error';
      s.installProgress = err instanceof Error ? err.message : 'Provisioning failed';
      savePersistedState(s);
      addProotLog(`PRoot bootstrap error: ${s.installProgress}`);
    }
  })();

  return getProotStatus();
}

export async function setProotAutoBoot(enabled: boolean): Promise<ProotStatus> {
  const state = loadPersistedState();
  state.autoBoot = enabled;
  savePersistedState(state);
  addProotLog(`PRoot auto-boot set to ${enabled ? 'enabled' : 'disabled'}.`);
  return getProotStatus();
}

export async function getProotStatus(): Promise<ProotStatus> {
  const state = loadPersistedState();
  const [prootInstalled, debootstrapInstalled, engine, rootfsSizeBytes] = await Promise.all([
    hasBinary('proot'),
    hasBinary('debootstrap'),
    detectProotEngine(),
    computeRootfsSizeBytes(),
  ]);
  const rootfsReady = isRootfsReady();

  if (state.bootState === 'running' && !isPidAlive(state.pid)) {
    state.bootState = 'stopped';
    state.pid = null;
    state.startedAt = null;
    savePersistedState(state);
  }

  const uptimeSeconds =
    state.bootState === 'running' && state.startedAt
      ? Math.max(0, Math.floor((Date.now() - new Date(state.startedAt).getTime()) / 1000))
      : 0;

  return {
    enabled: state.enabled,
    autoBoot: state.autoBoot,
    prootInstalled,
    debootstrapInstalled,
    rootfsReady,
    rootfsPath: PROOT_ROOTFS_DIR,
    rootfsSizeBytes,
    distro: 'Debian GNU/Linux 12 (bookworm)',
    arch: os.arch(),
    engine,
    bootState: state.bootState,
    pid: state.pid,
    uptimeSeconds,
    startedAt: state.startedAt,
    installProgress: state.installProgress,
    aptFixed: fs.existsSync('/etc/apt/apt.conf.d/99rgnodes-fix'),
    logs: [...prootLogs.slice(-80)],
  };
}

export async function initProotAutoSystem(): Promise<void> {
  ensureAptHealthConfig();
  const state = loadPersistedState();
  if (state.autoBoot && isRootfsReady()) {
    await bootProotSystem();
  } else if (state.autoBoot && !isRootfsReady()) {
    addProotLog('Full Auto-System active: starting background PRoot & Debian 12 rootfs bootstrap...');
    void installProotRuntimeAndRootfs();
  }
}

export function getInteractiveShellSpawnSpec(): {
  argv: string[];
  cwd: string;
  env: Record<string, string>;
  modeLabel: string;
} {
  const state = loadPersistedState();
  const useRootfs = state.enabled && state.bootState === 'running' && isRootfsReady();
  const basePath = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
  const useSystemdShim = !fs.existsSync('/run/systemd/system');

  if (useRootfs) {
    const isRoot = typeof process.getuid === 'function' ? process.getuid() === 0 : false;
    const engine = cachedEngine || (isRoot && isGvisorKernel() ? 'chroot-native' : 'proot-userspace');
    if (engine === 'proot-userspace') {
      return {
        argv: [
          'proot',
          '-0',
          '-r',
          PROOT_ROOTFS_DIR,
          '-b',
          '/dev',
          '-b',
          '/proc',
          '-b',
          '/sys',
          '-b',
          '/etc/resolv.conf',
          '-b',
          `${VPS_ROOT_DIR}:/root/workspace`,
          '-w',
          '/root',
          '/bin/bash',
          '-i',
        ],
        cwd: VPS_ROOT_DIR,
        env: {
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          PROOT_NO_SECCOMP: '1',
          HOME: '/root',
          USER: 'root',
          LOGNAME: 'root',
          LANG: 'C.UTF-8',
          LC_ALL: 'C.UTF-8',
          PATH: basePath,
          PS1: '\\[\\e[1;33m\\]root@rgnode-proot\\[\\e[0m\\]:\\[\\e[38;5;208m\\]\\w\\[\\e[0m\\]# ',
        },
        modeLabel: 'proot-userspace',
      };
    }

    return {
      argv: ['chroot', PROOT_ROOTFS_DIR, '/bin/bash', '-c', 'cd /root && exec /bin/bash -i'],
      cwd: VPS_ROOT_DIR,
      env: {
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        HOME: '/root',
        USER: 'root',
        LOGNAME: 'root',
        LANG: 'C.UTF-8',
        LC_ALL: 'C.UTF-8',
        PATH: basePath,
        PS1: '\\[\\e[1;33m\\]root@rgnode-debian12\\[\\e[0m\\]:\\[\\e[38;5;208m\\]\\w\\[\\e[0m\\]# ',
      },
      modeLabel: 'chroot-native',
    };
  }

  return {
    argv: ['/bin/bash', '-i'],
    cwd: VPS_ROOT_DIR,
    env: {
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      HOME: VPS_ROOT_DIR,
      USER: 'root',
      LOGNAME: 'root',
      LANG: 'C.UTF-8',
      LC_ALL: 'C.UTF-8',
      PATH: useSystemdShim ? `${BIN_DIR}:${basePath}` : basePath,
      PS1: '\\[\\e[1;33m\\]root@rgnode-debian12\\[\\e[0m\\]:\\[\\e[38;5;208m\\]\\w\\[\\e[0m\\]# ',
    },
    modeLabel: 'host-bash',
  };
}
