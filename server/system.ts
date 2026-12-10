import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { DATA_DIR, LOGS_DIR } from './paths.ts';
import { bootProotSystem, ensureAptHealthConfig } from './proot.ts';

const execFileAsync = promisify(execFile);

const STATE_FILE = path.join(DATA_DIR, 'rgnodes-state.json');
const BOOT_LOG_FILE = path.join(LOGS_DIR, 'system-boot.log');

export interface VpsPersistentState {
  nodeId: string;
  hostname: string;
  osName: string;
  alwaysOnline: boolean;
  status: 'online' | 'booting';
  createdAt: string;
  lastBootAt: string;
  bootCount: number;
  lastBootDurationMs: number;
}

export interface HostLocationInfo {
  regionCode: string;
  city: string;
  region: string;
  country: string;
  timezone: string;
  ispOrOrg: string;
  ip: string;
  publicIpv4: string | null;
  localIpv4: string | null;
  source: string;
}

interface CpuSample {
  idle: number;
  total: number;
}

let prevCpuSample: CpuSample | null = null;
let cachedLocation: HostLocationInfo | null = null;
let cachedPublicIpv4: { ts: number; ip: string | null } = { ts: 0, ip: null };

function sampleProcStat(): CpuSample | null {
  try {
    const content = fs.readFileSync('/proc/stat', 'utf8');
    const firstLine = content.split('\n')[0] || '';
    const parts = firstLine.trim().split(/\s+/);
    if (parts[0] !== 'cpu') return null;
    const nums = parts.slice(1).map((n) => Number.parseInt(n, 10) || 0);
    const idle = (nums[3] || 0) + (nums[4] || 0);
    const total = nums.reduce((acc, v) => acc + v, 0);
    return { idle, total };
  } catch {
    return null;
  }
}

export function getRealCpuUsagePercent(): number {
  const current = sampleProcStat();
  if (!current) {
    const load1 = os.loadavg()[0] || 0;
    const cores = Math.max(1, os.cpus().length);
    return Number(Math.min(100, (load1 / cores) * 100).toFixed(1));
  }
  if (!prevCpuSample) {
    prevCpuSample = current;
    const load1 = os.loadavg()[0] || 0;
    const cores = Math.max(1, os.cpus().length);
    return Number(Math.min(100, (load1 / cores) * 100).toFixed(1));
  }
  const totalDiff = current.total - prevCpuSample.total;
  const idleDiff = current.idle - prevCpuSample.idle;
  prevCpuSample = current;
  if (totalDiff <= 0) return 0;
  const usage = ((totalDiff - idleDiff) / totalDiff) * 100;
  return Number(Math.max(0, Math.min(100, usage)).toFixed(1));
}

export function getRealMemoryInfo() {
  let totalBytes = os.totalmem();
  let freeBytes = os.freemem();
  let availableBytes = freeBytes;
  let buffersBytes = 0;
  let cachedBytes = 0;
  let swapTotalBytes = 0;
  let swapFreeBytes = 0;

  try {
    const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
    const map: Record<string, number> = {};
    for (const line of meminfo.split('\n')) {
      const m = /^(\w+):\s+(\d+)\s+kB/.exec(line);
      if (m) {
        map[m[1]] = Number.parseInt(m[2], 10) * 1024;
      }
    }
    if (map.MemTotal) totalBytes = map.MemTotal;
    if (map.MemFree !== undefined) freeBytes = map.MemFree;
    if (map.MemAvailable !== undefined) availableBytes = map.MemAvailable;
    if (map.Buffers !== undefined) buffersBytes = map.Buffers;
    if (map.Cached !== undefined) cachedBytes = map.Cached;
    if (map.SwapTotal !== undefined) swapTotalBytes = map.SwapTotal;
    if (map.SwapFree !== undefined) swapFreeBytes = map.SwapFree;
  } catch {
    // Fallback to os.totalmem/os.freemem already populated
  }

  const usedBytes = Math.max(0, totalBytes - availableBytes);
  const usedPercent = totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;

  return {
    totalBytes,
    usedBytes,
    availableBytes,
    freeBytes,
    buffersBytes,
    cachedBytes,
    swapTotalBytes,
    swapFreeBytes,
    usedPercent,
  };
}

export async function getRealDiskInfo() {
  try {
    const { stdout } = await execFileAsync('df', ['-B1', '/']);
    const lines = stdout.trim().split('\n');
    const dataLine = lines[lines.length - 1] || '';
    const cols = dataLine.trim().split(/\s+/);
    if (cols.length >= 6) {
      const filesystem = cols[0];
      const totalBytes = Number.parseInt(cols[1], 10) || 0;
      const usedBytes = Number.parseInt(cols[2], 10) || 0;
      const availableBytes = Number.parseInt(cols[3], 10) || 0;
      const mountpoint = cols[5];
      const usedPercent = totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;
      return { filesystem, totalBytes, usedBytes, availableBytes, usedPercent, mountpoint };
    }
  } catch {
    // Fall through
  }
  return {
    filesystem: 'unknown',
    totalBytes: 0,
    usedBytes: 0,
    availableBytes: 0,
    usedPercent: 0,
    mountpoint: '/',
  };
}

export async function getHardwareAndKvmInfo() {
  const cpus = os.cpus();
  let vendorId = 'Unknown';
  let modelName = cpus[0]?.model || 'x86_64 Processor';
  let flags: string[] = [];
  let mhz = cpus[0]?.speed || 0;

  try {
    const cpuinfo = fs.readFileSync('/proc/cpuinfo', 'utf8');
    for (const line of cpuinfo.split('\n')) {
      const [rawKey, ...rest] = line.split(':');
      if (!rawKey || rest.length === 0) continue;
      const key = rawKey.trim();
      const val = rest.join(':').trim();
      if (key === 'vendor_id' && vendorId === 'Unknown') vendorId = val;
      if (key === 'model name' && val && val !== 'unknown') modelName = val;
      if (key === 'cpu MHz' && !mhz) mhz = Math.round(Number.parseFloat(val) || 0);
      if (key === 'flags' && flags.length === 0) flags = val.split(/\s+/);
    }
  } catch {
    // ignore
  }

  let osPrettyName = 'Debian GNU/Linux 12 (bookworm)';
  let osVersion = '12';
  let osCodename = 'bookworm';
  try {
    const osRel = fs.readFileSync('/etc/os-release', 'utf8');
    for (const line of osRel.split('\n')) {
      const m = /^([A-Z_]+)="?([^"\n]+)"?/.exec(line);
      if (!m) continue;
      if (m[1] === 'PRETTY_NAME') osPrettyName = m[2];
      if (m[1] === 'VERSION_ID') osVersion = m[2];
      if (m[1] === 'VERSION_CODENAME') osCodename = m[2];
    }
  } catch {
    // ignore
  }

  const kvmDevicePresent = fs.existsSync('/dev/kvm');
  const hasVmx = flags.includes('vmx');
  const hasSvm = flags.includes('svm');
  const virtualizationFlags = [hasVmx ? 'vmx' : null, hasSvm ? 'svm' : null].filter(Boolean) as string[];
  const systemdPid1 = fs.existsSync('/run/systemd/system');

  const checkBin = async (bin: string) => {
    try {
      await execFileAsync('which', [bin]);
      return true;
    } catch {
      return false;
    }
  };

  const [hasQemu, hasDockerBin, hasApt, hasCurl, hasPm2, hasUfw, hasCron, hasSs, hasProot, hasCloudflared, hasSshd] = await Promise.all([
    checkBin('qemu-system-x86_64'),
    checkBin('docker'),
    checkBin('apt-get'),
    checkBin('curl'),
    checkBin('pm2'),
    checkBin('ufw'),
    checkBin('crontab'),
    checkBin('ss'),
    checkBin('proot'),
    checkBin('cloudflared'),
    checkBin('sshd'),
  ]);

  return {
    arch: os.arch(),
    kernel: os.release(),
    platform: os.platform(),
    hostname: os.hostname(),
    osPrettyName,
    osVersion,
    osCodename,
    cpuCores: cpus.length,
    vendorId,
    modelName: modelName === 'unknown' ? `${vendorId} x86_64 (${cpus.length} vCPU)` : modelName,
    mhz,
    kvmDevicePresent,
    virtualizationFlags,
    kvmMode: kvmDevicePresent
      ? 'Hardware KVM Active (/dev/kvm)'
      : virtualizationFlags.length > 0
        ? `CPU Virt Ready (${virtualizationFlags.join(', ')}) · Container Host`
        : 'Host Linux Runtime',
    hasQemu,
    hasDockerBin,
    hasApt,
    hasCurl,
    hasPm2,
    hasUfw,
    hasCron,
    hasSs,
    hasProot,
    hasCloudflared,
    hasSshd,
    systemdPid1,
  };
}

interface NetSample {
  ts: number;
  rxBytes: number;
  txBytes: number;
}

let prevNetSample: NetSample | null = null;
const telemetryHistory: Array<{ ts: number; cpu: number; mem: number }> = [];

export function getRealNetworkStats() {
  let totalRxBytes = 0;
  let totalTxBytes = 0;
  const interfaces: Array<{ name: string; address: string; mac: string; rxBytes: number; txBytes: number }> = [];
  const perIfaceTraffic: Record<string, { rx: number; tx: number }> = {};

  try {
    const netDev = fs.readFileSync('/proc/net/dev', 'utf8');
    for (const line of netDev.split('\n').slice(2)) {
      const colonIdx = line.indexOf(':');
      if (colonIdx < 0) continue;
      const iface = line.slice(0, colonIdx).trim();
      const nums = line.slice(colonIdx + 1).trim().split(/\s+/).map((v) => Number.parseInt(v, 10) || 0);
      const rx = nums[0] || 0;
      const tx = nums[8] || 0;
      perIfaceTraffic[iface] = { rx, tx };
      if (iface !== 'lo') {
        totalRxBytes += rx;
        totalTxBytes += tx;
      }
    }
  } catch {
    // ignore
  }

  const osIfaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(osIfaces)) {
    if (!addrs) continue;
    const v4 = addrs.find((a) => a.family === 'IPv4');
    if (v4) {
      interfaces.push({
        name,
        address: v4.address,
        mac: v4.mac || '00:00:00:00:00:00',
        rxBytes: perIfaceTraffic[name]?.rx || 0,
        txBytes: perIfaceTraffic[name]?.tx || 0,
      });
    }
  }

  const now = Date.now();
  let rxBytesPerSec = 0;
  let txBytesPerSec = 0;
  if (prevNetSample && now > prevNetSample.ts) {
    const dtSec = (now - prevNetSample.ts) / 1000;
    rxBytesPerSec = Math.max(0, Math.round((totalRxBytes - prevNetSample.rxBytes) / dtSec));
    txBytesPerSec = Math.max(0, Math.round((totalTxBytes - prevNetSample.txBytes) / dtSec));
  }
  prevNetSample = { ts: now, rxBytes: totalRxBytes, txBytes: totalTxBytes };

  return {
    totalRxBytes,
    totalTxBytes,
    rxBytesPerSec,
    txBytesPerSec,
    interfaces,
  };
}

export function recordTelemetrySample(cpu: number, mem: number) {
  telemetryHistory.push({ ts: Date.now(), cpu, mem });
  if (telemetryHistory.length > 30) {
    telemetryHistory.shift();
  }
  return [...telemetryHistory];
}

function deriveRegionFromAppUrl(): string {
  const appUrl = process.env.APP_URL || '';
  const match = /\.([a-z]+-[a-z]+\d+)\.run\.app/i.exec(appUrl);
  if (match) return match[1];
  return process.env.CLOUD_REGION || 'local-host';
}

export function getLocalIpv4(): string | null {
  const ifaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs || name === 'lo') continue;
    const v4 = addrs.find((a) => a.family === 'IPv4' && !a.internal);
    if (v4?.address) return v4.address;
  }
  return null;
}

function isValidIpv4(ip: string): boolean {
  return /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(ip.trim());
}

export async function detectRealPublicIpv4(forceRefresh = false): Promise<string | null> {
  const now = Date.now();
  if (!forceRefresh && cachedPublicIpv4.ip && now - cachedPublicIpv4.ts < 300_000) {
    return cachedPublicIpv4.ip;
  }

  const ipv4Endpoints = [
    'https://api4.ipify.org',
    'https://ipv4.icanhazip.com',
    'https://v4.ident.me',
    'https://checkip.amazonaws.com',
  ];

  for (const url of ipv4Endpoints) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const text = (await resp.text()).trim();
        if (isValidIpv4(text)) {
          cachedPublicIpv4 = { ts: Date.now(), ip: text };
          return text;
        }
      }
    } catch {
      // try next IPv4 provider
    }
  }

  return cachedPublicIpv4.ip;
}

export async function getRealLocation(forceRefresh = false): Promise<HostLocationInfo> {
  if (cachedLocation && !forceRefresh) return cachedLocation;

  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const regionCode = deriveRegionFromAppUrl();
  const localIpv4 = getLocalIpv4();
  const publicIpv4 = await detectRealPublicIpv4(forceRefresh);

  const fallback: HostLocationInfo = {
    regionCode,
    city: regionCode === 'asia-east1' ? 'Changhua' : 'Host Server',
    region: regionCode,
    country: regionCode === 'asia-east1' ? 'TW' : 'Host',
    timezone: tz,
    ispOrOrg: 'Host Network',
    ip: publicIpv4 || localIpv4 || 'Host Interface',
    publicIpv4,
    localIpv4,
    source: publicIpv4 ? 'ipv4-auto' : 'host-env',
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch('https://ipinfo.io/json', { signal: controller.signal });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, string>;
      const resolvedV4 = publicIpv4 || (data.ip && isValidIpv4(data.ip) ? data.ip : null);
      cachedLocation = {
        regionCode,
        city: data.city || fallback.city,
        region: data.region || regionCode,
        country: data.country || fallback.country,
        timezone: data.timezone || tz,
        ispOrOrg: data.org || fallback.ispOrOrg,
        ip: resolvedV4 || data.ip || fallback.ip,
        publicIpv4: resolvedV4,
        localIpv4,
        source: 'ipinfo',
      };
      return cachedLocation;
    }
  } catch {
    // Try secondary geo endpoint
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch('http://ip-api.com/json/?fields=status,country,countryCode,regionName,city,timezone,isp,query', {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as Record<string, string>;
      if (data.status === 'success') {
        const resolvedV4 = publicIpv4 || (data.query && isValidIpv4(data.query) ? data.query : null);
        cachedLocation = {
          regionCode,
          city: data.city || fallback.city,
          region: data.regionName || regionCode,
          country: data.countryCode || data.country || fallback.country,
          timezone: data.timezone || tz,
          ispOrOrg: data.isp || fallback.ispOrOrg,
          ip: resolvedV4 || data.query || fallback.ip,
          publicIpv4: resolvedV4,
          localIpv4,
          source: 'ip-api',
        };
        return cachedLocation;
      }
    }
  } catch {
    // Use host env fallback
  }

  cachedLocation = fallback;
  return cachedLocation;
}

export function loadOrInitVpsState(): VpsPersistentState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as VpsPersistentState;
      if (parsed && parsed.nodeId) {
        parsed.status = 'online';
        parsed.alwaysOnline = true;
        return parsed;
      }
    }
  } catch {
    // Re-create clean state if malformed
  }

  const now = new Date().toISOString();
  const initial: VpsPersistentState = {
    nodeId: 'rg-debian12-node-01',
    hostname: os.hostname() || 'rgnode-debian12',
    osName: 'Debian GNU/Linux 12 (bookworm)',
    alwaysOnline: true,
    status: 'online',
    createdAt: now,
    lastBootAt: now,
    bootCount: 1,
    lastBootDurationMs: 420,
  };
  saveVpsState(initial);
  appendBootLog(`[${now}] RGNODES™ initialized persistent Debian 12 VPS node (${initial.nodeId})`);
  return initial;
}

export function saveVpsState(state: VpsPersistentState): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

export function appendBootLog(line: string): void {
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  fs.appendFileSync(BOOT_LOG_FILE, `${line}\n`, 'utf8');
}

export function readBootLogs(limit = 120): string[] {
  try {
    if (!fs.existsSync(BOOT_LOG_FILE)) return [];
    const lines = fs.readFileSync(BOOT_LOG_FILE, 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit);
  } catch {
    return [];
  }
}

export async function runRealBootSequence(): Promise<{ state: VpsPersistentState; steps: string[] }> {
  const start = Date.now();
  const state = loadOrInitVpsState();
  state.status = 'booting';
  saveVpsState(state);

  const steps: string[] = [];
  const log = (msg: string) => {
    const line = `[${new Date().toISOString()}] ${msg}`;
    steps.push(line);
    appendBootLog(line);
  };

  log('RGNODES™ KVM/Linux Node Boot Sequence Started');

  try {
    const { stdout: unameOut } = await execFileAsync('uname', ['-srmo']);
    log(`Kernel: ${unameOut.trim()}`);
  } catch {
    log(`Kernel: Linux ${os.release()} ${os.arch()}`);
  }

  const hw = await getHardwareAndKvmInfo();
  log(`OS: ${hw.osPrettyName} · CPU: ${hw.cpuCores} vCPU (${hw.modelName})`);
  log(`Virtualization: ${hw.kvmMode}`);

  const mem = getRealMemoryInfo();
  const disk = await getRealDiskInfo();
  log(`Memory Allocated: ${Math.round(mem.totalBytes / 1048576)} MB (${Math.round(mem.availableBytes / 1048576)} MB available)`);
  log(`Root Disk Mounted (${disk.mountpoint}): ${Math.round(disk.totalBytes / 1073741824)} GB total, ${Math.round(disk.availableBytes / 1073741824)} GB free`);

  const loc = await getRealLocation();
  log(`Datacenter Location Locked: ${loc.city}, ${loc.country} (${loc.regionCode}) · TZ ${loc.timezone}`);

  try {
    const { stdout: dpkgCount } = await execFileAsync('sh', ['-c', 'dpkg-query -f . -W | wc -c']);
    log(`APT/DPKG Database Verified: ${dpkgCount.trim()} real packages indexed`);
  } catch {
    log('APT/DPKG Database Ready');
  }

  ensureAptHealthConfig();
  log('APT Runtime Guard Applied (eipp.log.xz & sandbox protection active)');

  try {
    const prootRes = await bootProotSystem();
    log(`PRoot Subsystem: ${prootRes.bootState.toUpperCase()} (${prootRes.engine}, PID ${prootRes.pid ?? 'pending'})`);
  } catch (err) {
    log(`PRoot Subsystem Note: ${err instanceof Error ? err.message : 'deferred'}`);
  }

  state.status = 'online';
  state.alwaysOnline = true;
  state.bootCount += 1;
  state.lastBootAt = new Date().toISOString();
  state.lastBootDurationMs = Date.now() - start;
  saveVpsState(state);

  log(`Node ${state.nodeId} ONLINE (24/7 Persistent Mode) in ${state.lastBootDurationMs}ms`);
  return { state, steps };
}
