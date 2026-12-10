import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR } from './paths.ts';
import { isValidCronSchedule, isValidFirewallPort } from '../src/utils/vpsLogic.ts';

const execFileAsync = promisify(execFile);
const LOCAL_CRON_FILE = path.join(DATA_DIR, 'rgnodes-cron.json');

export interface CronEntry {
  id: string;
  schedule: string;
  command: string;
  raw: string;
}

async function hasBinary(bin: string): Promise<boolean> {
  try {
    await execFileAsync('which', [bin]);
    return true;
  } catch {
    return false;
  }
}

export async function listCronJobs(): Promise<{ nativeCrontab: boolean; entries: CronEntry[] }> {
  const native = await hasBinary('crontab');
  if (native) {
    try {
      const { stdout } = await execFileAsync('crontab', ['-l']);
      const entries = stdout
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((raw, idx) => {
          const parts = raw.startsWith('@')
            ? [raw.split(/\s+/)[0], raw.split(/\s+/).slice(1).join(' ')]
            : [raw.split(/\s+/).slice(0, 5).join(' '), raw.split(/\s+/).slice(5).join(' ')];
          return {
            id: `cron-${idx}`,
            schedule: parts[0] || '',
            command: parts[1] || '',
            raw,
          };
        });
      return { nativeCrontab: true, entries };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('no crontab')) {
        return { nativeCrontab: true, entries: [] };
      }
    }
  }

  try {
    if (fs.existsSync(LOCAL_CRON_FILE)) {
      const entries = JSON.parse(fs.readFileSync(LOCAL_CRON_FILE, 'utf8')) as CronEntry[];
      return { nativeCrontab: false, entries };
    }
  } catch {
    // ignore
  }
  return { nativeCrontab: false, entries: [] };
}

async function writeNativeCrontab(lines: string[]): Promise<void> {
  const payload = lines.length > 0 ? `${lines.join('\n')}\n` : '';
  await new Promise<void>((resolve, reject) => {
    const child = spawn('crontab', ['-'], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `crontab exited with ${code}`));
    });
    child.stdin.write(payload);
    child.stdin.end();
  });
}

export async function addCronJob(schedule: string, command: string): Promise<CronEntry[]> {
  if (!isValidCronSchedule(schedule)) {
    throw new Error('Invalid cron schedule expression (expected 5 fields or @daily/@hourly/@reboot)');
  }
  const cleanCmd = command.replace(/[\r\n]/g, '').trim();
  if (!cleanCmd) {
    throw new Error('Cron command is required');
  }

  const current = await listCronJobs();
  const raw = `${schedule.trim()} ${cleanCmd}`;

  if (current.nativeCrontab) {
    const nextLines = [...current.entries.map((e) => e.raw), raw];
    await writeNativeCrontab(nextLines);
    return (await listCronJobs()).entries;
  }

  const nextEntries: CronEntry[] = [
    ...current.entries,
    { id: `cron-${Date.now()}`, schedule: schedule.trim(), command: cleanCmd, raw },
  ];
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOCAL_CRON_FILE, JSON.stringify(nextEntries, null, 2), 'utf8');
  return nextEntries;
}

export async function removeCronJob(index: number): Promise<CronEntry[]> {
  const current = await listCronJobs();
  if (index < 0 || index >= current.entries.length) {
    throw new Error('Cron entry index out of range');
  }
  const next = current.entries.filter((_, i) => i !== index);
  if (current.nativeCrontab) {
    await writeNativeCrontab(next.map((e) => e.raw));
    return (await listCronJobs()).entries;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(LOCAL_CRON_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export async function getFirewallStatus(): Promise<{
  installed: boolean;
  active: boolean;
  rawOutput: string;
  rules: Array<{ number: string; to: string; action: string; from: string }>;
}> {
  const installed = await hasBinary('ufw');
  if (!installed) {
    return {
      installed: false,
      active: false,
      rawOutput: 'UFW firewall is not installed in this container. Run setupvm.sh on a KVM VPS to install and manage UFW.',
      rules: [],
    };
  }

  try {
    const { stdout } = await execFileAsync('ufw', ['status', 'numbered'], { timeout: 5000 });
    const active = /Status:\s+active/i.test(stdout);
    const rules: Array<{ number: string; to: string; action: string; from: string }> = [];
    for (const line of stdout.split('\n')) {
      const m = /^\[\s*(\d+)\]\s+(.+?)\s{2,}(ALLOW IN|DENY IN|REJECT IN|LIMIT IN|ALLOW|DENY)\s+(.+)$/.exec(line.trim());
      if (m) {
        rules.push({ number: m[1], to: m[2].trim(), action: m[3].trim(), from: m[4].trim() });
      }
    }
    return { installed: true, active, rawOutput: stdout.trim(), rules };
  } catch (err) {
    return {
      installed: true,
      active: false,
      rawOutput: err instanceof Error ? err.message : 'Unable to read UFW status',
      rules: [],
    };
  }
}

export async function controlFirewall(action: 'allow' | 'deny' | 'delete' | 'enable' | 'disable', target?: string) {
  const installed = await hasBinary('ufw');
  if (!installed) {
    throw new Error('UFW is not installed on this host');
  }

  if (action === 'enable' || action === 'disable') {
    const { stdout, stderr } = await execFileAsync('ufw', ['--force', action], { timeout: 8000 });
    return { ok: true, output: (stdout + '\n' + stderr).trim() };
  }

  if (action === 'delete') {
    if (!target || !/^\d{1,4}$/.test(target.trim())) {
      throw new Error('Invalid UFW rule number');
    }
    const { stdout, stderr } = await execFileAsync('ufw', ['--force', 'delete', target.trim()], { timeout: 8000 });
    return { ok: true, output: (stdout + '\n' + stderr).trim() };
  }

  if (!target || !isValidFirewallPort(target)) {
    throw new Error('Invalid port specification (expected e.g. 3000/tcp or 443)');
  }
  const { stdout, stderr } = await execFileAsync('ufw', [action, target.trim()], { timeout: 8000 });
  return { ok: true, output: (stdout + '\n' + stderr).trim() };
}
