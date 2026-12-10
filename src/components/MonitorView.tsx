import { useCallback, useEffect, useState } from 'react';
import { Activity, Download, Network, Play, RefreshCw, RotateCw, Search, Skull, Square, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { HostProcess, ListeningSocket, Pm2Status } from '../types/vps';
import { formatBytes, formatUptime } from '../utils/vpsLogic';

export function MonitorView() {
  const [tab, setTab] = useState<'processes' | 'ports' | 'pm2'>('processes');
  const [query, setQuery] = useState('');
  const [processes, setProcesses] = useState<HostProcess[]>([]);
  const [sockets, setSockets] = useState<ListeningSocket[]>([]);
  const [pm2, setPm2] = useState<Pm2Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [installingPm2, setInstallingPm2] = useState(false);
  const [killTarget, setKillTarget] = useState<HostProcess | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async (q = query) => {
    setLoading(true);
    try {
      const [procRes, sockRes, pm2Res] = await Promise.all([
        api.getProcesses(q),
        api.getSockets(),
        api.getPm2Status(),
      ]);
      setProcesses(procRes.processes);
      setSockets(sockRes.sockets);
      setPm2(pm2Res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read system monitor');
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    loadAll();
    const t = setInterval(() => loadAll(), 5000);
    return () => clearInterval(t);
  }, [loadAll]);

  const handleKillProcess = async (signal: 'SIGTERM' | 'SIGKILL') => {
    if (!killTarget) return;
    setError(null);
    setNotice(null);
    try {
      await api.signalProcess(killTarget.pid, signal);
      setNotice(`Sent ${signal} to PID ${killTarget.pid} (${killTarget.command})`);
      setKillTarget(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to signal process');
      setKillTarget(null);
    }
  };

  const handleInstallPm2 = async () => {
    setInstallingPm2(true);
    setError(null);
    setNotice(null);
    try {
      await api.installPm2();
      setNotice('PM2 installed globally.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PM2 install failed');
    } finally {
      setInstallingPm2(false);
    }
  };

  const handlePm2Action = async (target: string, action: 'start' | 'stop' | 'restart' | 'delete') => {
    setError(null);
    try {
      const res = await api.controlPm2(target, action);
      setNotice(res.output);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PM2 action failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-[#0E0E13] border border-zinc-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('processes')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'processes' ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Processes ({processes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('ports')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'ports' ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Open Ports ({sockets.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('pm2')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'pm2' ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            PM2 Daemon ({pm2?.processes.length ?? 0})
          </button>
        </div>

        <button
          type="button"
          onClick={() => loadAll()}
          aria-label="Refresh monitor"
          className="p-2 bg-[#0E0E13] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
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

      {tab === 'processes' && (
        <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Activity className="w-4 h-4 text-amber-400" />
              <span>Live Host Processes (ps)</span>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  loadAll(e.target.value);
                }}
                placeholder="Filter PID, user, command..."
                className="bg-[#060609] border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-100 w-56 focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div className="overflow-x-auto max-h-[500px]">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#09090D] text-zinc-400">
                  <th className="py-2.5 px-4 font-medium">PID</th>
                  <th className="py-2.5 px-4 font-medium">User</th>
                  <th className="py-2.5 px-4 font-medium">Command</th>
                  <th className="py-2.5 px-4 font-medium text-right">CPU %</th>
                  <th className="py-2.5 px-4 font-medium text-right">Mem %</th>
                  <th className="py-2.5 px-4 font-medium text-right">RSS</th>
                  <th className="py-2.5 px-4 font-medium text-right">Signal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {loading && processes.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-zinc-500">
                      Scanning host processes...
                    </td>
                  </tr>
                ) : (
                  processes.map((p) => (
                    <tr key={p.pid} className="hover:bg-zinc-800/30">
                      <td className="py-2 px-4 font-mono tabular-nums text-amber-300">{p.pid}</td>
                      <td className="py-2 px-4 text-zinc-300">{p.user}</td>
                      <td className="py-2 px-4 font-mono text-zinc-100 max-w-xs truncate">{p.command}</td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-zinc-200">
                        {p.cpuPercent.toFixed(1)}%
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-zinc-300">
                        {p.memPercent.toFixed(1)}%
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-zinc-400">
                        {formatBytes(p.rssKb * 1024)}
                      </td>
                      <td className="py-2 px-4 text-right">
                        {p.pid > 1 && (
                          <button
                            type="button"
                            onClick={() => setKillTarget(p)}
                            aria-label={`Signal PID ${p.pid}`}
                            className="p-1.5 rounded hover:bg-red-950/60 text-zinc-400 hover:text-red-300 cursor-pointer"
                          >
                            <Skull className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'ports' && (
        <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Network className="w-4 h-4 text-amber-400" />
            <span>Listening TCP/UDP Sockets (ss -tuln)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#09090D] text-zinc-400">
                  <th className="py-2.5 px-4 font-medium">Proto</th>
                  <th className="py-2.5 px-4 font-medium">State</th>
                  <th className="py-2.5 px-4 font-medium">Bind Address</th>
                  <th className="py-2.5 px-4 font-medium text-right">Port</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {sockets.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-zinc-500">
                      No listening sockets returned.
                    </td>
                  </tr>
                ) : (
                  sockets.map((s, idx) => (
                    <tr key={`${s.proto}-${s.localAddress}-${s.port}-${idx}`} className="hover:bg-zinc-800/30">
                      <td className="py-2.5 px-4 font-mono uppercase text-amber-300">{s.proto}</td>
                      <td className="py-2.5 px-4 text-emerald-400">{s.state}</td>
                      <td className="py-2.5 px-4 font-mono text-zinc-200">{s.localAddress}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-100">{s.port}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'pm2' && (
        <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">PM2 24/7 Process Manager</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                {pm2?.installed
                  ? 'PM2 binary detected on host. Manage persistent Node/worker processes.'
                  : 'PM2 is not installed in this container yet. Install PM2 or run setupvm.sh on a KVM VPS.'}
              </p>
            </div>
            {!pm2?.installed && (
              <button
                type="button"
                onClick={handleInstallPm2}
                disabled={installingPm2}
                className="px-3.5 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{installingPm2 ? 'Installing PM2...' : 'Install PM2 Now'}</span>
              </button>
            )}
          </div>

          {pm2?.installed && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 bg-[#09090D] text-zinc-400">
                    <th className="py-2.5 px-3">ID</th>
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">CPU</th>
                    <th className="py-2.5 px-3 text-right">Memory</th>
                    <th className="py-2.5 px-3 text-right">Uptime</th>
                    <th className="py-2.5 px-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {pm2.processes.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-zinc-500">
                        PM2 daemon active with 0 managed apps. Run setupvm.sh or pm2 start to register apps.
                      </td>
                    </tr>
                  ) : (
                    pm2.processes.map((proc) => (
                      <tr key={`${proc.pm_id}-${proc.name}`}>
                        <td className="py-2 px-3 font-mono tabular-nums text-zinc-400">{proc.pm_id}</td>
                        <td className="py-2 px-3 font-mono text-zinc-100">{proc.name}</td>
                        <td className="py-2 px-3 text-emerald-400">{proc.status}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{proc.cpu}%</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{formatBytes(proc.memory)}</td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {formatUptime(Math.floor(proc.uptimeMs / 1000))}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handlePm2Action(proc.name, 'start')}
                              className="p-1.5 hover:bg-zinc-800 text-emerald-400 rounded cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePm2Action(proc.name, 'restart')}
                              className="p-1.5 hover:bg-zinc-800 text-amber-400 rounded cursor-pointer"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePm2Action(proc.name, 'stop')}
                              className="p-1.5 hover:bg-zinc-800 text-orange-400 rounded cursor-pointer"
                            >
                              <Square className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePm2Action(proc.name, 'delete')}
                              className="p-1.5 hover:bg-red-950/60 text-zinc-400 hover:text-red-300 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {killTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#0E0E13] border border-zinc-700 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-zinc-100">Terminate Process?</h3>
            <p className="text-xs text-zinc-300">
              Send signal to PID <span className="font-mono text-white">{killTarget.pid}</span> ({killTarget.command})?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKillTarget(null)}
                className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleKillProcess('SIGTERM')}
                className="px-3 py-1.5 text-xs bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold rounded-lg cursor-pointer"
              >
                SIGTERM
              </button>
              <button
                type="button"
                onClick={() => handleKillProcess('SIGKILL')}
                className="px-3 py-1.5 text-xs bg-red-600 hover:bg-red-500 text-white rounded-lg cursor-pointer"
              >
                SIGKILL
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
