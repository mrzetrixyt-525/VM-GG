import { useState } from 'react';
import {
  Activity,
  ArrowDownUp,
  Check,
  Copy,
  Cpu,
  Globe,
  HardDrive,
  MemoryStick,
  Power,
  RefreshCw,
  Share2,
  Shield,
  Terminal,
} from 'lucide-react';
import type { NavSection, VpsOverview } from '../types/vps';
import { computeLocalStorageMetrics, formatBytes, formatRate, formatUptime } from '../utils/vpsLogic';

interface OverviewViewProps {
  overview: VpsOverview | null;
  loading: boolean;
  booting: boolean;
  bootMessage: string | null;
  onBootVps: () => void;
  onRefresh: () => void;
  onRefreshLocation: () => void;
  onNavigate: (section: NavSection) => void;
}

function TelemetrySparkline({
  values,
  stroke,
  label,
}: {
  values: number[];
  stroke: string;
  label: string;
}) {
  const safeValues = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const width = 180;
  const height = 36;
  const pts = safeValues
    .map((val, idx) => {
      const x = (idx / (safeValues.length - 1)) * width;
      const clamped = Math.max(0, Math.min(100, val));
      const y = height - 4 - (clamped / 100) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-9 overflow-visible"
      role="img"
      aria-label={label}
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={pts}
      />
    </svg>
  );
}

export function OverviewView({
  overview,
  loading,
  booting,
  bootMessage,
  onBootVps,
  onRefresh,
  onRefreshLocation,
  onNavigate,
}: OverviewViewProps) {
  const [copiedIp, setCopiedIp] = useState(false);

  if (loading && !overview) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-32 bg-[#0E0E13] border border-zinc-800/80 rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
          <div className="h-28 bg-[#0E0E13] border border-zinc-800/80 rounded-xl" />
          <div className="h-28 bg-[#0E0E13] border border-zinc-800/80 rounded-xl" />
          <div className="h-28 bg-[#0E0E13] border border-zinc-800/80 rounded-xl" />
          <div className="h-28 bg-[#0E0E13] border border-zinc-800/80 rounded-xl" />
          <div className="h-28 bg-[#0E0E13] border border-zinc-800/80 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="bg-[#0E0E13] border border-zinc-800 rounded-xl p-6 text-sm text-zinc-300">
        Unable to load VPS hardware telemetry. Click Refresh to retry.
      </div>
    );
  }

  const diskStats = computeLocalStorageMetrics({
    localTotalBytes: overview.disk.totalBytes,
    localUsedBytes: overview.disk.usedBytes,
    localFreeBytes: overview.disk.availableBytes,
  });

  const swapUsedBytes = Math.max(0, overview.memory.swapTotalBytes - overview.memory.swapFreeBytes);
  const cpuSeries = overview.history.map((h) => h.cpu);
  const memSeries = overview.history.map((h) => h.mem);

  const capabilities = [
    { name: 'KVM (/dev/kvm)', active: overview.hardware.kvmDevicePresent, detail: overview.hardware.kvmMode },
    { name: 'QEMU Hypervisor', active: overview.hardware.hasQemu, detail: overview.hardware.hasQemu ? 'qemu-system-x86_64' : 'Not Installed' },
    {
      name: 'PRoot Debian 12',
      active: overview.proot?.bootState === 'running' || Boolean(overview.hardware.hasProot),
      detail:
        overview.proot?.bootState === 'running'
          ? `Running (${overview.proot.engine})`
          : overview.proot?.rootfsReady
            ? 'Rootfs Ready'
            : overview.hardware.hasProot
              ? 'PRoot Ready'
              : 'Not Installed',
    },
    { name: 'Cloudflare Tunnel', active: Boolean(overview.hardware.hasCloudflared), detail: overview.hardware.hasCloudflared ? 'cloudflared Ready' : 'Not Installed' },
    { name: 'OpenSSH (sshd)', active: Boolean(overview.hardware.hasSshd), detail: overview.hardware.hasSshd ? 'sshd Ready (:22)' : 'Not Installed' },
    { name: 'Systemd PID 1', active: overview.hardware.systemdPid1, detail: overview.hardware.systemdPid1 ? 'Native' : 'Supervisor' },
    { name: 'PM2 Daemon', active: overview.hardware.hasPm2, detail: overview.hardware.hasPm2 ? 'Installed' : 'Not Installed' },
    { name: 'Docker Engine', active: overview.hardware.hasDockerBin, detail: overview.hardware.hasDockerBin ? 'CLI Ready' : 'Not Installed' },
    { name: 'APT / dpkg', active: overview.hardware.hasApt, detail: overview.proot?.aptFixed ? 'Active · eipp fixed' : overview.hardware.hasApt ? 'Active' : 'Unavailable' },
    { name: 'UFW Firewall', active: overview.hardware.hasUfw, detail: overview.hardware.hasUfw ? 'Available' : 'Not Installed' },
    { name: 'Cron Scheduler', active: overview.hardware.hasCron, detail: overview.hardware.hasCron ? 'System Cron' : 'Registry Mode' },
    { name: 'Curl / TLS', active: overview.hardware.hasCurl, detail: overview.hardware.hasCurl ? 'HTTPS Ready' : 'Missing' },
  ];

  return (
    <div className="space-y-6">
      {/* Primary Single Debian 12 VPS Control Header */}
      <section className="bg-[#0E0E13] border border-zinc-800/90 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mb-1.5">
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                {booting ? 'Booting Node' : 'Online · 24/7 Active'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{overview.hardware.osPrettyName}</span>
              <span aria-hidden="true">·</span>
              <span>{overview.hardware.arch}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-amber-400">Auto-Detect Live</span>
            </div>

            <h2 className="text-2xl font-bold text-zinc-100 tracking-tight">
              {overview.vps.nodeId}
            </h2>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-amber-400" />
                {overview.location.city}, {overview.location.country} ({overview.location.regionCode}) · {overview.location.timezone}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-orange-400" />
                {overview.hardware.kvmMode}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('terminal')}
              className="px-4 py-2 bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:from-yellow-300 hover:to-orange-400 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Root Terminal</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('sshx')}
              className="px-4 py-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-medium rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5 text-amber-400" />
              <span>SSH &amp; SSHX</span>
            </button>

            <button
              type="button"
              onClick={onBootVps}
              disabled={booting}
              className="px-4 py-2 bg-[#16151C] hover:bg-amber-950/50 border border-zinc-700 hover:border-amber-500/50 text-amber-300 text-xs font-medium rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Power className="w-3.5 h-3.5" />
              <span>{booting ? 'Booting...' : 'Boot / Reboot'}</span>
            </button>

            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh telemetry"
              className="p-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {bootMessage && (
          <div className="mt-4 px-3.5 py-2.5 rounded-lg bg-emerald-950/30 border border-emerald-800/50 text-xs text-emerald-300">
            {bootMessage}
          </div>
        )}
      </section>

      {/* Real Host Resource Metrics (Auto-Detected Maximum Host CPU / RAM / Disk / Network / Uptime) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {/* CPU */}
        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
              <span>Processor Load</span>
              <Cpu className="w-4 h-4 text-yellow-400" />
            </div>
            <div className="text-2xl font-bold text-zinc-100 tabular-nums">
              {overview.cpu.usagePercent.toFixed(1)}%
            </div>
            <div className="mt-1 text-xs text-zinc-400 truncate">
              {overview.cpu.cores} vCPU · {overview.cpu.mhz} MHz
            </div>
          </div>
          <div className="mt-3 space-y-2">
            <TelemetrySparkline values={cpuSeries} stroke="#facc15" label="CPU usage sparkline" />
            <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-yellow-400 to-orange-500 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, overview.cpu.usagePercent))}%` }}
              />
            </div>
          </div>
        </div>

        {/* RAM + Swap */}
        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
              <span>Memory (Max Host)</span>
              <MemoryStick className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-bold text-zinc-100 tabular-nums">
              {formatBytes(overview.memory.usedBytes)}
            </div>
            <div className="mt-1 text-xs text-zinc-400 tabular-nums">
              of {formatBytes(overview.memory.totalBytes)} ({overview.memory.usedPercent}%)
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
              Swap: {overview.memory.swapTotalBytes > 0 ? `${formatBytes(swapUsedBytes)} / ${formatBytes(overview.memory.swapTotalBytes)}` : 'None'}
            </div>
          </div>
          <div className="mt-2 space-y-2">
            <TelemetrySparkline values={memSeries} stroke="#fb923c" label="Memory usage sparkline" />
            <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, overview.memory.usedPercent))}%` }}
              />
            </div>
          </div>
        </div>

        {/* Disk */}
        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
              <span>Local Disk</span>
              <HardDrive className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-bold text-zinc-100 tabular-nums">
              {formatBytes(diskStats.freeBytes)} free
            </div>
            <div className="mt-1 text-xs text-zinc-400 tabular-nums">
              {formatBytes(diskStats.usedBytes)} / {formatBytes(diskStats.totalBytes)}
            </div>
            <div className="mt-1 text-[11px] text-zinc-500 font-mono truncate">
              {overview.disk.filesystem} ({overview.disk.mountpoint})
            </div>
          </div>
          <div className="mt-4 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(2, diskStats.usedPercent))}%` }}
            />
          </div>
        </div>

        {/* Network I/O */}
        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
              <span>Network I/O</span>
              <ArrowDownUp className="w-4 h-4 text-yellow-400" />
            </div>
            <div className="text-lg font-bold text-zinc-100 tabular-nums">
              ↓ {formatRate(overview.network.rxBytesPerSec)}
            </div>
            <div className="text-sm font-semibold text-amber-400 tabular-nums mt-0.5">
              ↑ {formatRate(overview.network.txBytesPerSec)}
            </div>
          </div>
          <div className="mt-3 text-[11px] text-zinc-400 tabular-nums space-y-0.5">
            <div>Total RX: {formatBytes(overview.network.totalRxBytes)}</div>
            <div>Total TX: {formatBytes(overview.network.totalTxBytes)}</div>
          </div>
        </div>

        {/* Uptime & Kernel */}
        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
              <span>24/7 Uptime</span>
              <Activity className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold text-zinc-100 tabular-nums">
              {formatUptime(overview.uptimeSeconds)}
            </div>
            <div className="mt-1 text-xs text-zinc-400 tabular-nums">
              Load {overview.cpu.loadavg.map((n) => n.toFixed(2)).join(' · ')}
            </div>
          </div>
          <div className="mt-3 text-xs text-zinc-500 tabular-nums truncate">
            Boots: {overview.vps.bootCount} · Kernel {overview.hardware.kernel}
          </div>
        </div>
      </section>

      {/* Auto-Detected Host Capability Matrix */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-zinc-100">Auto-Detected VPS Capabilities</h3>
          <span className="text-xs text-zinc-500 font-mono">
            Flags: {overview.hardware.virtualizationFlags.length > 0 ? overview.hardware.virtualizationFlags.join(', ') : 'none'}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {capabilities.map((cap) => (
            <div
              key={cap.name}
              className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3 py-2.5"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200 truncate">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    cap.active ? 'bg-amber-400' : 'bg-zinc-600'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{cap.name}</span>
              </div>
              <div className={`mt-1 text-[11px] truncate ${cap.active ? 'text-amber-400' : 'text-zinc-500'}`}>
                {cap.detail}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Hardware, KVM & Location Details + Real Boot Console */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-zinc-100">Host Hardware &amp; Location</h3>
              <button
                type="button"
                onClick={onRefreshLocation}
                className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
              >
                Re-detect IP/Geo
              </button>
            </div>

            <dl className="divide-y divide-zinc-800/70 text-xs">
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-zinc-400">Processor</dt>
                <dd className="text-zinc-200 text-right font-mono truncate max-w-[240px]">
                  {overview.hardware.modelName}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-zinc-400">Virtualization</dt>
                <dd className="text-zinc-200 text-right">{overview.hardware.kvmMode}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-zinc-400">Operating System</dt>
                <dd className="text-zinc-200 text-right">{overview.hardware.osPrettyName}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-zinc-400">Server Location</dt>
                <dd className="text-zinc-200 text-right">
                  {overview.location.city}, {overview.location.country} ({overview.location.regionCode})
                </dd>
              </div>
              <div className="py-2.5 flex justify-between items-center gap-4">
                <dt className="text-zinc-400">Public IPv4</dt>
                <dd className="text-amber-300 text-right font-mono inline-flex items-center gap-1.5">
                  <span>{overview.location.publicIpv4 || overview.location.ip}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(overview.location.publicIpv4 || overview.location.ip);
                      setCopiedIp(true);
                      setTimeout(() => setCopiedIp(false), 1800);
                    }}
                    aria-label="Copy Public IPv4"
                    className="text-zinc-400 hover:text-amber-300 cursor-pointer"
                  >
                    {copiedIp ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                </dd>
              </div>
              {overview.location.localIpv4 && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-zinc-400">Local IPv4</dt>
                  <dd className="text-zinc-300 text-right font-mono">{overview.location.localIpv4}</dd>
                </div>
              )}
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-zinc-400">Direct SSH</dt>
                <dd className="text-right">
                  <button
                    type="button"
                    onClick={() => onNavigate('sshx')}
                    className="font-mono text-yellow-300 hover:text-yellow-200 underline decoration-amber-500/40 cursor-pointer"
                  >
                    ssh root@{overview.location.publicIpv4 || overview.location.localIpv4 || overview.location.ip}
                  </button>
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-zinc-400">Workspace Root</dt>
                <dd className="text-zinc-200 text-right font-mono truncate max-w-[240px]">
                  {overview.vpsRootDir}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-zinc-100">Real Boot &amp; Kernel Log</h3>
            <span className="text-xs text-zinc-500 font-mono">
              data/logs/system-boot.log
            </span>
          </div>
          <div className="flex-1 bg-[#060609] border border-zinc-800/80 rounded-lg p-3.5 font-mono text-xs text-zinc-300 overflow-y-auto max-h-64 space-y-1">
            {overview.bootLogs.length === 0 ? (
              <div className="text-zinc-500">No boot entries yet.</div>
            ) : (
              overview.bootLogs.map((line, i) => (
                <div key={`${i}-${line.slice(0, 20)}`} className="leading-relaxed break-all">
                  {line}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Live Network Interfaces Table */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-800/80 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">Network Interfaces (/proc/net/dev)</h3>
          <span className="text-xs text-zinc-500 tabular-nums">{overview.network.interfaces.length} active</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-800/80 bg-[#09090D] text-zinc-400">
                <th className="py-2.5 px-4 font-medium">Interface</th>
                <th className="py-2.5 px-4 font-medium">IPv4 Address</th>
                <th className="py-2.5 px-4 font-medium">MAC</th>
                <th className="py-2.5 px-4 font-medium text-right">RX Total</th>
                <th className="py-2.5 px-4 font-medium text-right">TX Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {overview.network.interfaces.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-zinc-500">
                    No network interfaces detected.
                  </td>
                </tr>
              ) : (
                overview.network.interfaces.map((iface) => (
                  <tr key={iface.name} className="hover:bg-zinc-800/30">
                    <td className="py-2.5 px-4 font-mono text-amber-300">{iface.name}</td>
                    <td className="py-2.5 px-4 font-mono text-zinc-200">{iface.address || '—'}</td>
                    <td className="py-2.5 px-4 font-mono text-zinc-400">{iface.mac || '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-200">
                      {formatBytes(iface.rxBytes)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-200">
                      {formatBytes(iface.txBytes)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
