import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  HardDrive,
  Layers,
  Power,
  RefreshCw,
  Square,
  Terminal,
  Wrench,
} from 'lucide-react';
import { api } from '../services/api';
import type { NavSection, ProotStatus } from '../types/vps';
import { formatBytes, formatUptime } from '../utils/vpsLogic';

interface ProotViewProps {
  onNavigate: (section: NavSection) => void;
}

export function ProotView({ onNavigate }: ProotViewProps) {
  const [status, setStatus] = useState<ProotStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const s = await api.getProotStatus();
      setStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load PRoot status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    const intervalMs =
      status?.bootState === 'installing' || status?.bootState === 'booting' ? 2000 : 5000;
    const t = setInterval(loadStatus, intervalMs);
    return () => clearInterval(t);
  }, [loadStatus, status?.bootState]);

  const handleBoot = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.bootProot();
      setStatus(res);
      setNotice(
        res.bootState === 'installing'
          ? 'Bootstrapping real Debian 12 rootfs via debootstrap...'
          : `PRoot Debian 12 booted (${res.engine}, PID ${res.pid ?? '-'}).`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to boot PRoot VM');
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.stopProot();
      setStatus(res);
      setNotice('PRoot Debian 12 VM stopped.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop PRoot VM');
    } finally {
      setBusy(false);
    }
  };

  const handleInstall = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.installProot();
      setStatus(res);
      setNotice('PRoot rootfs verification/installation triggered.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bootstrap trigger failed');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAutoBoot = async () => {
    if (!status) return;
    setError(null);
    try {
      const res = await api.setProotAutoBoot(!status.autoBoot);
      setStatus(res);
      setNotice(`Full Auto-System boot ${res.autoBoot ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update auto-boot');
    }
  };

  const handleRepairApt = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.repairApt();
      setNotice(res.output.split('\n')[0] || 'APT & dpkg health verified.');
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'APT repair failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !status) {
    return (
      <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-6 text-xs text-zinc-400">
        Inspecting PRoot Debian 12 subsystem...
      </div>
    );
  }

  const engineLabel =
    status?.engine === 'chroot-native'
      ? 'Native Rootfs Isolation (Zero-Overhead)'
      : status?.engine === 'proot-userspace'
        ? 'PRoot Userspace Emulator (PROOT_NO_SECCOMP=1)'
        : 'Host PRoot Fallback';

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 mb-1.5">
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  status?.bootState === 'running'
                    ? 'text-emerald-400'
                    : status?.bootState === 'installing' || status?.bootState === 'booting'
                      ? 'text-yellow-400'
                      : 'text-amber-400'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    status?.bootState === 'running'
                      ? 'bg-emerald-400'
                      : status?.bootState === 'installing' || status?.bootState === 'booting'
                        ? 'bg-yellow-400'
                        : 'bg-amber-400'
                  }`}
                  aria-hidden="true"
                />
                {status?.bootState === 'running'
                  ? 'PRoot Debian 12 Running'
                  : status?.bootState === 'installing'
                    ? 'Bootstrapping Rootfs'
                    : status?.bootState === 'booting'
                      ? 'Booting Rootfs'
                      : 'Stopped'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{status?.distro}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{status?.arch}</span>
            </div>

            <h2 className="text-xl font-bold text-zinc-100">
              PRoot System &amp; Debian 12 Rootfs
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Isolated real Debian 12 filesystem with auto-boot, workspace mount (<span className="font-mono text-zinc-300">/root/workspace</span>), and APT <span className="font-mono text-zinc-300">eipp.log.xz</span> protection.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {status?.bootState !== 'running' ? (
              <button
                type="button"
                onClick={handleBoot}
                disabled={busy || status?.bootState === 'installing'}
                className="px-4 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Power className="w-3.5 h-3.5" />
                <span>{status?.rootfsReady ? 'Boot PRoot VM' : 'Install & Boot PRoot'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('terminal')}
                  className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Open PRoot Shell</span>
                </button>
                <button
                  type="button"
                  onClick={handleStop}
                  disabled={busy}
                  className="px-3.5 py-2 bg-[#16151C] hover:bg-red-950/50 border border-zinc-700 hover:border-red-800/60 text-red-300 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop VM</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleRepairApt}
              disabled={busy}
              className="px-3.5 py-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-amber-300 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Repair APT</span>
            </button>

            <button
              type="button"
              onClick={loadStatus}
              aria-label="Refresh PRoot status"
              className="p-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {notice && (
          <div className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-800/50 rounded-lg px-3.5 py-2">
            {notice}
          </div>
        )}
        {error && (
          <div className="text-xs text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg px-3.5 py-2">
            {error}
          </div>
        )}
      </section>

      {/* Metrics Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
            <span>Isolation Engine</span>
            <Layers className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-sm font-semibold text-zinc-100">{engineLabel}</div>
          <div className="mt-1.5 text-xs text-zinc-400 font-mono">
            proot: {status?.prootInstalled ? 'ready' : 'missing'} · debootstrap: {status?.debootstrapInstalled ? 'ready' : 'missing'}
          </div>
        </div>

        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
            <span>Rootfs Footprint</span>
            <HardDrive className="w-4 h-4 text-yellow-400" />
          </div>
          <div className="text-2xl font-bold text-zinc-100 tabular-nums">
            {status?.rootfsSizeBytes ? formatBytes(status.rootfsSizeBytes) : 'Not built'}
          </div>
          <div className="mt-1 text-xs text-zinc-400 font-mono truncate">
            {status?.rootfsPath}
          </div>
        </div>

        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
            <span>Init PID &amp; Uptime</span>
            <Cpu className="w-4 h-4 text-orange-400" />
          </div>
          <div className="text-2xl font-bold text-zinc-100 tabular-nums">
            {status?.pid ? `PID ${status.pid}` : 'Offline'}
          </div>
          <div className="mt-1 text-xs text-zinc-400 tabular-nums">
            Uptime: {formatUptime(status?.uptimeSeconds || 0)}
          </div>
        </div>

        <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
              <span>Full Auto-System</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-sm font-semibold text-zinc-100">
              {status?.autoBoot ? 'Auto-Boot Enabled (24/7)' : 'Manual Boot Mode'}
            </div>
            <div className="mt-1 text-xs text-zinc-400">
              APT Guard: {status?.aptFixed ? 'Active (eipp fix)' : 'Runtime flags'}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleAutoBoot}
              className="px-3 py-1.5 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 rounded-md cursor-pointer whitespace-nowrap"
            >
              {status?.autoBoot ? 'Disable Auto-Boot' : 'Enable Auto-Boot'}
            </button>
            {!status?.rootfsReady && status?.bootState !== 'installing' && (
              <button
                type="button"
                onClick={handleInstall}
                disabled={busy}
                className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-xs font-semibold text-zinc-950 rounded-md cursor-pointer whitespace-nowrap"
              >
                Provision Rootfs
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Live PRoot & Debootstrap Console */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">PRoot Boot &amp; Rootfs Console</h3>
          <span className="text-xs font-mono text-amber-400/80">{status?.installProgress}</span>
        </div>
        <div className="bg-[#060609] border border-zinc-800/80 rounded-lg p-3.5 font-mono text-xs text-zinc-300 overflow-y-auto max-h-72 space-y-1">
          {!status?.logs.length ? (
            <div className="text-zinc-500">No PRoot events logged yet. Click Boot PRoot VM to start.</div>
          ) : (
            status.logs.map((line, i) => (
              <div key={`${i}-${line.slice(0, 18)}`} className="leading-relaxed break-all">
                {line}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
