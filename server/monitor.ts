import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface HostProcess {
  pid: number;
  ppid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  rssKb: number;
  stat: string;
  command: string;
}

export interface ListeningSocket {
  proto: string;
  state: string;
  localAddress: string;
  port: string;
  processInfo: string;
}

export interface Pm2ProcessItem {
  pm_id: number;
  name: string;
  pid: number;
  status: string;
  cpu: number;
  memory: number;
  restarts: number;
  uptimeMs: number;
}

export async function getLiveProcesses(query = ''): Promise<HostProcess[]> {
  const { stdout } = await execFileAsync('ps', [
    '-eo',
    'pid,ppid,user,%cpu,%mem,rss,stat,comm',
    '--sort=-%cpu',
  ]);
  const lines = stdout.trim().split('\n').slice(1);
  const q = query.trim().toLowerCase();

  const list: HostProcess[] = [];
  for (const line of lines) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 8) continue;
    const pid = Number.parseInt(parts[0], 10);
    const ppid = Number.parseInt(parts[1], 10);
    const user = parts[2];
    const cpuPercent = Number.parseFloat(parts[3]) || 0;
    const memPercent = Number.parseFloat(parts[4]) || 0;
    const rssKb = Number.parseInt(parts[5], 10) || 0;
    const stat = parts[6];
    const command = parts.slice(7).join(' ');

    if (!Number.isFinite(pid)) continue;
    if (q && !command.toLowerCase().includes(q) && !String(pid).includes(q) && !user.toLowerCase().includes(q)) {
      continue;
    }
    list.push({ pid, ppid, user, cpuPercent, memPercent, rssKb, stat, command });
    if (list.length >= 100) break;
  }
  return list;
}

export function signalHostProcess(pid: number, signal: 'SIGTERM' | 'SIGKILL') {
  if (!Number.isInteger(pid) || pid <= 1) {
    throw new Error('Refusing to signal PID <= 1');
  }
  if (pid === process.pid || pid === process.ppid) {
    throw new Error('Cannot terminate active RGNODES control plane process');
  }
  process.kill(pid, signal);
  return { ok: true, pid, signal };
}

export async function getListeningSockets(): Promise<ListeningSocket[]> {
  try {
    const { stdout } = await execFileAsync('ss', ['-tulnH']);
    const lines = stdout.trim().split('\n').filter(Boolean);
    return lines.map((line) => {
      const cols = line.trim().split(/\s+/);
      const proto = cols[0] || '';
      const state = cols[1] || '';
      const local = cols[4] || '';
      const lastColon = local.lastIndexOf(':');
      const localAddress = lastColon >= 0 ? local.slice(0, lastColon) : local;
      const port = lastColon >= 0 ? local.slice(lastColon + 1) : '';
      const processInfo = cols.slice(6).join(' ') || '—';
      return { proto, state, localAddress, port, processInfo };
    });
  } catch {
    return [];
  }
}

export async function getPm2Status(): Promise<{
  installed: boolean;
  processes: Pm2ProcessItem[];
  error?: string;
}> {
  try {
    await execFileAsync('which', ['pm2']);
  } catch {
    return { installed: false, processes: [] };
  }

  try {
    const { stdout } = await execFileAsync('pm2', ['jlist'], { timeout: 5000 });
    const raw = JSON.parse(stdout || '[]') as Array<{
      pm_id?: number;
      name?: string;
      pid?: number;
      pm2_env?: { status?: string; restart_time?: number; pm_uptime?: number };
      monit?: { cpu?: number; memory?: number };
    }>;

    const processes: Pm2ProcessItem[] = raw.map((item) => ({
      pm_id: item.pm_id ?? 0,
      name: item.name || 'app',
      pid: item.pid ?? 0,
      status: item.pm2_env?.status || 'unknown',
      cpu: item.monit?.cpu ?? 0,
      memory: item.monit?.memory ?? 0,
      restarts: item.pm2_env?.restart_time ?? 0,
      uptimeMs: item.pm2_env?.pm_uptime ? Math.max(0, Date.now() - item.pm2_env.pm_uptime) : 0,
    }));

    return { installed: true, processes };
  } catch (err) {
    return {
      installed: true,
      processes: [],
      error: err instanceof Error ? err.message : 'Unable to query PM2 daemon',
    };
  }
}

export async function controlPm2Process(target: string, action: 'start' | 'stop' | 'restart' | 'delete') {
  if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(target)) {
    throw new Error('Invalid PM2 process identifier');
  }
  const { stdout, stderr } = await execFileAsync('pm2', [action, target], { timeout: 10000 });
  return { ok: true, output: (stdout + '\n' + stderr).trim() || `pm2 ${action} ${target} completed` };
}

export async function installPm2Global() {
  const { stdout, stderr } = await execFileAsync('npm', ['install', '-g', 'pm2'], { timeout: 120000 });
  return { ok: true, output: (stdout + '\n' + stderr).trim() };
}
