import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { BIN_DIR, DATA_DIR, LOGS_DIR, VPS_ROOT_DIR } from './paths.ts';
import { ensureAptHealthConfig } from './proot.ts';
import { isValidDebianPackageName, isValidServiceName } from '../src/utils/vpsLogic.ts';

const execFileAsync = promisify(execFile);
const SERVICES_FILE = path.join(DATA_DIR, 'rgnodes-services.json');

export interface ManagedUnit {
  name: string;
  description: string;
  execStart: string;
  workingDirectory: string;
  enabled: boolean;
  activeState: 'active' | 'inactive' | 'failed';
  subState: 'running' | 'dead' | 'exited';
  pid: number | null;
  startedAt: string | null;
  systemCore?: boolean;
}

const activeChildProcesses = new Map<string, number>();

function isRealSystemdActive(): boolean {
  return fs.existsSync('/run/systemd/system');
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

function appendUnitLog(unitName: string, message: string): void {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const safe = unitName.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const logFile = path.join(LOGS_DIR, `${safe}.log`);
  const line = `${new Date().toISOString()} ${unitName}[${process.pid}]: ${message}\n`;
  fs.appendFileSync(logFile, line, 'utf8');
}

function loadManagedUnits(): ManagedUnit[] {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let units: ManagedUnit[] = [];
  if (fs.existsSync(SERVICES_FILE)) {
    try {
      units = JSON.parse(fs.readFileSync(SERVICES_FILE, 'utf8')) as ManagedUnit[];
    } catch {
      units = [];
    }
  }

  if (units.length === 0) {
    units = [
      {
        name: 'rgnodes-panel.service',
        description: 'RGNODES Control Plane & WebSocket PTY Daemon',
        execStart: 'node server.ts',
        workingDirectory: process.cwd(),
        enabled: true,
        activeState: 'active',
        subState: 'running',
        pid: process.pid,
        startedAt: new Date().toISOString(),
        systemCore: true,
      },
      {
        name: 'rgnodes-keepalive.service',
        description: '24/7 Persistent Node Heartbeat & Health Watchdog',
        execStart: 'node -e "setInterval(()=>{}, 30000)"',
        workingDirectory: VPS_ROOT_DIR,
        enabled: true,
        activeState: 'active',
        subState: 'running',
        pid: null,
        startedAt: new Date().toISOString(),
        systemCore: true,
      },
    ];
    saveManagedUnits(units);
    appendUnitLog('rgnodes-panel.service', 'Started RGNODES Control Plane Daemon.');
  }

  // Reconcile PIDs and auto-start enabled services
  let changed = false;
  for (const unit of units) {
    if (unit.name === 'rgnodes-panel.service') {
      unit.pid = process.pid;
      unit.activeState = 'active';
      unit.subState = 'running';
      continue;
    }
    const alive = isPidAlive(unit.pid);
    if (!alive && unit.enabled && unit.activeState === 'active') {
      startManagedUnitInternal(unit);
      changed = true;
    } else if (!alive && unit.activeState === 'active') {
      unit.activeState = 'inactive';
      unit.subState = 'dead';
      unit.pid = null;
      changed = true;
    }
  }
  if (changed) saveManagedUnits(units);
  return units;
}

function saveManagedUnits(units: ManagedUnit[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SERVICES_FILE, JSON.stringify(units, null, 2), 'utf8');
}

function startManagedUnitInternal(unit: ManagedUnit): void {
  if (unit.name === 'rgnodes-panel.service') {
    unit.pid = process.pid;
    unit.activeState = 'active';
    unit.subState = 'running';
    return;
  }

  if (isPidAlive(unit.pid)) {
    unit.activeState = 'active';
    unit.subState = 'running';
    return;
  }

  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const safe = unit.name.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const logPath = path.join(LOGS_DIR, `${safe}.log`);
  const outFd = fs.openSync(logPath, 'a');

  const child = spawn('/bin/sh', ['-c', unit.execStart], {
    cwd: fs.existsSync(unit.workingDirectory) ? unit.workingDirectory : VPS_ROOT_DIR,
    detached: true,
    stdio: ['ignore', outFd, outFd],
    env: { ...process.env, HOME: VPS_ROOT_DIR },
  });
  child.unref();

  unit.pid = child.pid ?? null;
  unit.activeState = 'active';
  unit.subState = 'running';
  unit.startedAt = new Date().toISOString();
  if (unit.pid) activeChildProcesses.set(unit.name, unit.pid);
  appendUnitLog(unit.name, `Started unit (PID ${unit.pid}): ${unit.execStart}`);
}

function stopManagedUnitInternal(unit: ManagedUnit): void {
  if (unit.name === 'rgnodes-panel.service') {
    throw new Error('Cannot stop active control plane service from inside panel');
  }
  if (unit.pid && isPidAlive(unit.pid)) {
    try {
      process.kill(-unit.pid, 'SIGTERM');
    } catch {
      try {
        process.kill(unit.pid, 'SIGTERM');
      } catch {
        // ignore
      }
    }
  }
  unit.pid = null;
  unit.activeState = 'inactive';
  unit.subState = 'dead';
  activeChildProcesses.delete(unit.name);
  appendUnitLog(unit.name, 'Stopped unit via systemctl.');
}

export function ensureSystemdCliShims(): void {
  fs.mkdirSync(BIN_DIR, { recursive: true });
  loadManagedUnits();

  // Only install shims inside .rgnodes/bin (used in terminal PATH when PID 1 is not systemd)
  const systemctlScript = `#!/usr/bin/env python3
import json, os, signal, subprocess, sys

if os.path.exists('/run/systemd/system') and os.path.exists('/bin/systemctl'):
    os.execv('/bin/systemctl', ['/bin/systemctl'] + sys.argv[1:])

SERVICES_FILE = ${JSON.stringify(SERVICES_FILE)}
LOGS_DIR = ${JSON.stringify(LOGS_DIR)}

def load():
    if not os.path.exists(SERVICES_FILE):
        return []
    with open(SERVICES_FILE, 'r') as f:
        return json.load(f)

def save(units):
    with open(SERVICES_FILE, 'w') as f:
        json.dump(units, f, indent=2)

def pid_alive(pid):
    if not pid:
        return False
    try:
        os.kill(int(pid), 0)
        return True
    except OSError:
        return False

args = sys.argv[1:]
if not args or args[0] in ('list-units', '--type=service'):
    units = load()
    print(f"{'UNIT':<32} {'LOAD':<8} {'ACTIVE':<10} {'SUB':<10} {'DESCRIPTION'}")
    for u in units:
        alive = pid_alive(u.get('pid'))
        act = 'active' if alive else u.get('activeState', 'inactive')
        sub = 'running' if alive else u.get('subState', 'dead')
        print(f"{u['name']:<32} {'loaded':<8} {act:<10} {sub:<10} {u.get('description', '')}")
    sys.exit(0)

cmd = args[0]
target = args[1] if len(args) > 1 else ''
if target and not target.endswith('.service'):
    target = target + '.service'

units = load()
unit = next((u for u in units if u['name'] == target), None)

if cmd == 'status':
    if not target:
        for u in units:
            print(f"* {u['name']} - {u.get('description','')} [{u.get('activeState')}]")
        sys.exit(0)
    if not unit:
        print(f"Unit {target} could not be found.", file=sys.stderr)
        sys.exit(4)
    alive = pid_alive(unit.get('pid'))
    print(f"● {unit['name']} - {unit.get('description','')}")
    print(f"   Loaded: loaded ({unit.get('workingDirectory')}; {'enabled' if unit.get('enabled') else 'disabled'})")
    print(f"   Active: {'active (running)' if alive else 'inactive (dead)'} Main PID: {unit.get('pid') or '-'}")
    sys.exit(0)

if not unit:
    print(f"Failed to {cmd} {target}: Unit {target} not found.", file=sys.stderr)
    sys.exit(5)

if cmd in ('start', 'restart'):
    if cmd == 'restart' and unit.get('pid') and pid_alive(unit['pid']) and unit['name'] != 'rgnodes-panel.service':
        try: os.kill(unit['pid'], signal.SIGTERM)
        except OSError: pass
    if not pid_alive(unit.get('pid')):
        os.makedirs(LOGS_DIR, exist_ok=True)
        log_path = os.path.join(LOGS_DIR, unit['name'] + '.log')
        with open(log_path, 'a') as lf:
            p = subprocess.Popen(['/bin/sh', '-c', unit['execStart']], cwd=unit.get('workingDirectory') or '/', stdout=lf, stderr=lf, start_new_session=True)
            unit['pid'] = p.pid
    unit['activeState'] = 'active'
    unit['subState'] = 'running'
    save(units)
    print(f"Started {unit['name']} (PID {unit['pid']})")
elif cmd == 'stop':
    if unit['name'] == 'rgnodes-panel.service':
        print("Cannot stop active panel daemon.", file=sys.stderr)
        sys.exit(1)
    if unit.get('pid') and pid_alive(unit['pid']):
        try: os.kill(unit['pid'], signal.SIGTERM)
        except OSError: pass
    unit['pid'] = None
    unit['activeState'] = 'inactive'
    unit['subState'] = 'dead'
    save(units)
    print(f"Stopped {unit['name']}")
elif cmd == 'enable':
    unit['enabled'] = True
    save(units)
    print(f"Enabled {unit['name']}")
elif cmd == 'disable':
    unit['enabled'] = False
    save(units)
    print(f"Disabled {unit['name']}")
else:
    print(f"Unknown systemctl command: {cmd}", file=sys.stderr)
    sys.exit(1)
`;

  const journalctlScript = `#!/usr/bin/env python3
import os, sys

if os.path.exists('/run/systemd/system') and os.path.exists('/bin/journalctl'):
    os.execv('/bin/journalctl', ['/bin/journalctl'] + sys.argv[1:])

LOGS_DIR = ${JSON.stringify(LOGS_DIR)}
args = sys.argv[1:]
unit = None
lines = 50
i = 0
while i < len(args):
    if args[i] in ('-u', '--unit') and i + 1 < len(args):
        unit = args[i + 1]
        if not unit.endswith('.service'):
            unit += '.service'
        i += 2
    elif args[i] == '-n' and i + 1 < len(args):
        try: lines = int(args[i + 1])
        except ValueError: pass
        i += 2
    else:
        i += 1

files = []
if unit:
    p = os.path.join(LOGS_DIR, unit + '.log')
    if os.path.exists(p): files.append(p)
else:
    if os.path.isdir(LOGS_DIR):
        for fn in sorted(os.listdir(LOGS_DIR)):
            if fn.endswith('.log'):
                files.append(os.path.join(LOGS_DIR, fn))

if not files:
    print("-- No entries --")
    sys.exit(0)

out = []
for fp in files:
    with open(fp, 'r', errors='replace') as f:
        out.extend(f.read().splitlines())

for line in out[-lines:]:
    print(line)
`;

  const scPath = path.join(BIN_DIR, 'systemctl');
  const jcPath = path.join(BIN_DIR, 'journalctl');
  fs.writeFileSync(scPath, systemctlScript, { encoding: 'utf8', mode: 0o755 });
  fs.writeFileSync(jcPath, journalctlScript, { encoding: 'utf8', mode: 0o755 });
}

export async function listServices(): Promise<{ systemdNative: boolean; units: ManagedUnit[] }> {
  if (isRealSystemdActive()) {
    try {
      const { stdout } = await execFileAsync('systemctl', [
        'list-units',
        '--type=service',
        '--all',
        '--no-pager',
        '--no-legend',
        '--plain',
      ]);
      const units: ManagedUnit[] = stdout
        .trim()
        .split('\n')
        .filter(Boolean)
        .slice(0, 80)
        .map((line) => {
          const parts = line.trim().split(/\s+/);
          const name = parts[0] || 'unknown.service';
          const activeState = (parts[2] === 'active' ? 'active' : parts[2] === 'failed' ? 'failed' : 'inactive') as ManagedUnit['activeState'];
          const subState = (parts[3] === 'running' ? 'running' : parts[3] === 'exited' ? 'exited' : 'dead') as ManagedUnit['subState'];
          const description = parts.slice(4).join(' ');
          return {
            name,
            description,
            execStart: 'systemd unit',
            workingDirectory: '/',
            enabled: true,
            activeState,
            subState,
            pid: null,
            startedAt: null,
          };
        });
      return { systemdNative: true, units };
    } catch {
      // Fallback to supervisor if systemctl fails
    }
  }
  return { systemdNative: false, units: loadManagedUnits() };
}

export async function createManagedService(name: string, description: string, execStart: string, workingDirectory?: string) {
  const cleanName = name.endsWith('.service') ? name.trim() : `${name.trim()}.service`;
  if (!isValidServiceName(cleanName)) {
    throw new Error('Invalid service unit name');
  }
  if (!execStart.trim()) {
    throw new Error('ExecStart command is required');
  }
  const units = loadManagedUnits();
  if (units.some((u) => u.name === cleanName)) {
    throw new Error(`Service ${cleanName} already exists`);
  }
  const unit: ManagedUnit = {
    name: cleanName,
    description: description.trim() || `Custom service ${cleanName}`,
    execStart: execStart.trim(),
    workingDirectory: workingDirectory?.trim() || VPS_ROOT_DIR,
    enabled: true,
    activeState: 'inactive',
    subState: 'dead',
    pid: null,
    startedAt: null,
  };
  startManagedUnitInternal(unit);
  units.push(unit);
  saveManagedUnits(units);
  return unit;
}

export async function controlService(name: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'delete') {
  if (!isValidServiceName(name)) {
    throw new Error('Invalid service name');
  }
  if (isRealSystemdActive() && action !== 'delete') {
    const { stdout, stderr } = await execFileAsync('systemctl', [action, name]);
    return { ok: true, output: (stdout + '\n' + stderr).trim() || `systemctl ${action} ${name} succeeded` };
  }

  const units = loadManagedUnits();
  const idx = units.findIndex((u) => u.name === name);
  if (idx === -1) throw new Error(`Unit ${name} not found`);
  const unit = units[idx];

  if (action === 'delete') {
    if (unit.systemCore) throw new Error('Cannot delete core RGNODES unit');
    stopManagedUnitInternal(unit);
    units.splice(idx, 1);
    saveManagedUnits(units);
    return { ok: true, output: `Removed ${name}` };
  }

  if (action === 'start') startManagedUnitInternal(unit);
  else if (action === 'stop') stopManagedUnitInternal(unit);
  else if (action === 'restart') {
    if (unit.name !== 'rgnodes-panel.service') {
      stopManagedUnitInternal(unit);
      startManagedUnitInternal(unit);
    }
  } else if (action === 'enable') unit.enabled = true;
  else if (action === 'disable') unit.enabled = false;

  saveManagedUnits(units);
  return { ok: true, output: `Unit ${name}: ${action} completed` };
}

export async function getJournalLogs(unitName?: string, lines = 80): Promise<string[]> {
  if (unitName && !isValidServiceName(unitName)) {
    throw new Error('Invalid unit name');
  }
  if (isRealSystemdActive()) {
    try {
      const args = ['-n', String(lines), '--no-pager'];
      if (unitName) args.push('-u', unitName);
      const { stdout } = await execFileAsync('journalctl', args);
      return stdout.trim().split('\n').filter(Boolean);
    } catch {
      // Fallback
    }
  }

  fs.mkdirSync(LOGS_DIR, { recursive: true });
  const collected: string[] = [];
  if (unitName) {
    const safe = unitName.replace(/[^a-zA-Z0-9_.-]/g, '_');
    const fp = path.join(LOGS_DIR, `${safe}.log`);
    if (fs.existsSync(fp)) {
      collected.push(...fs.readFileSync(fp, 'utf8').trim().split('\n').filter(Boolean));
    }
  } else {
    for (const file of fs.readdirSync(LOGS_DIR).sort()) {
      if (file.endsWith('.log')) {
        collected.push(...fs.readFileSync(path.join(LOGS_DIR, file), 'utf8').trim().split('\n').filter(Boolean));
      }
    }
  }
  return collected.slice(-lines);
}

export async function getInstalledPackages(query = '') {
  const { stdout } = await execFileAsync('dpkg-query', [
    '-W',
    '-f=${Package}\t${Version}\t${Installed-Size}\t${db:Status-Abbrev}\n',
  ], { maxBuffer: 8 * 1024 * 1024 });

  const q = query.trim().toLowerCase();
  const list = stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [pkg, version, sizeKb, status] = line.split('\t');
      return {
        name: pkg || '',
        version: version || '',
        sizeKb: Number.parseInt(sizeKb || '0', 10) || 0,
        status: (status || '').trim(),
      };
    })
    .filter((p) => (!q ? true : p.name.toLowerCase().includes(q)));

  return {
    totalCount: list.length,
    packages: list.slice(0, 150),
  };
}

export async function searchAptPackages(query: string) {
  const clean = query.trim();
  if (!clean || !/^[a-zA-Z0-9+._-]{1,64}$/.test(clean)) {
    return [];
  }
  try {
    const { stdout } = await execFileAsync('apt-cache', ['search', clean], { maxBuffer: 4 * 1024 * 1024 });
    return stdout
      .trim()
      .split('\n')
      .filter(Boolean)
      .slice(0, 50)
      .map((line) => {
        const idx = line.indexOf(' - ');
        return {
          name: idx >= 0 ? line.slice(0, idx).trim() : line.trim(),
          summary: idx >= 0 ? line.slice(idx + 3).trim() : '',
        };
      });
  } catch {
    return [];
  }
}

export async function installAptPackage(packageName: string): Promise<{ ok: boolean; output: string }> {
  const clean = packageName.trim();
  if (!isValidDebianPackageName(clean)) {
    throw new Error('Invalid Debian package name');
  }
  ensureAptHealthConfig();
  const aptFlags = [
    '-o',
    'Dir::Log::Planner=',
    '-o',
    'APT::Sandbox::User=root',
    '-o',
    'Acquire::Retries=3',
  ];
  try {
    const { stdout: updOut, stderr: updErr } = await execFileAsync('apt-get', [...aptFlags, 'update', '-y'], {
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
    });
    const { stdout: instOut, stderr: instErr } = await execFileAsync(
      'apt-get',
      [...aptFlags, 'install', '-y', clean],
      {
        timeout: 120000,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
      },
    );
    appendUnitLog('apt.service', `Installed package: ${clean}`);
    return { ok: true, output: [updOut, updErr, instOut, instErr].filter(Boolean).join('\n') };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      output: [e.stdout, e.stderr, e.message].filter(Boolean).join('\n'),
    };
  }
}

export async function getDockerStatus() {
  try {
    await execFileAsync('which', ['docker']);
  } catch {
    return {
      available: false,
      binaryInstalled: false,
      reason: 'Docker CLI is not installed in this container runtime. On a KVM VPS, run the RGNODES self-host installer to enable full Docker Engine management.',
      containers: [],
      images: [],
    };
  }

  try {
    await execFileAsync('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 3000 });
    const [{ stdout: psOut }, { stdout: imgOut }] = await Promise.all([
      execFileAsync('docker', ['ps', '-a', '--format', '{{json .}}']),
      execFileAsync('docker', ['images', '--format', '{{json .}}']),
    ]);
    const containers = psOut.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const images = imgOut.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { available: true, binaryInstalled: true, containers, images };
  } catch {
    return {
      available: false,
      binaryInstalled: true,
      reason: 'Docker CLI detected, but Docker daemon socket (/var/run/docker.sock) is not running in this environment.',
      containers: [],
      images: [],
    };
  }
}

export async function controlDockerContainer(id: string, action: 'start' | 'stop' | 'restart' | 'rm') {
  if (!/^[a-zA-Z0-9_.-]{2,64}$/.test(id)) {
    throw new Error('Invalid container ID');
  }
  const { stdout, stderr } = await execFileAsync('docker', [action, id], { timeout: 15000 });
  return { ok: true, output: (stdout + '\n' + stderr).trim() };
}
