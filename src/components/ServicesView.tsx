import { useCallback, useEffect, useState } from 'react';
import { Play, Plus, RefreshCw, RotateCw, Square, Terminal, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { ManagedUnit } from '../types/vps';

export function ServicesView() {
  const [systemdNative, setSystemdNative] = useState(false);
  const [units, setUnits] = useState<ManagedUnit[]>([]);
  const [logs, setLogs] = useState<string[]>([]);
  const [selectedUnit, setSelectedUnit] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newExec, setNewExec] = useState('');

  const loadAll = useCallback(async (unitFilter = selectedUnit) => {
    setLoading(true);
    try {
      const [svcRes, logRes] = await Promise.all([
        api.listServices(),
        api.getServiceLogs(unitFilter || undefined, 100),
      ]);
      setSystemdNative(svcRes.systemdNative);
      setUnits(svcRes.units);
      setLogs(logRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load services');
    } finally {
      setLoading(false);
    }
  }, [selectedUnit]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleAction = async (name: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'delete') => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.controlService(name, action);
      setNotice(res.output);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.createService({ name: newName, description: newDesc, execStart: newExec });
      setNewName('');
      setNewDesc('');
      setNewExec('');
      setCreateOpen(false);
      setNotice('Service created and started.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create service failed');
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-zinc-100">Systemd &amp; Journalctl Control</h2>
          <p className="text-xs text-zinc-400 mt-1">
            {systemdNative
              ? 'Native PID 1 systemd daemon active.'
              : 'RGNODES Process Supervisor active (compatible with systemctl & journalctl CLI in terminal).'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setCreateOpen((v) => !v)}
            className="px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Unit</span>
          </button>
          <button
            type="button"
            onClick={() => loadAll()}
            aria-label="Refresh services"
            className="p-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {createOpen && (
        <form
          onSubmit={handleCreate}
          className="bg-[#0E0E13] border border-zinc-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="my-app.service"
            required
            className="bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
          />
          <input
            type="text"
            value={newExec}
            onChange={(e) => setNewExec(e.target.value)}
            placeholder="python3 -m http.server 8080"
            required
            className="bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Description (optional)"
              className="flex-1 bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              Start Unit
            </button>
          </div>
        </form>
      )}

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

      {/* Units Table */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-800/80 bg-[#09090D] text-zinc-400">
                <th className="py-3 px-4 font-medium">Unit</th>
                <th className="py-3 px-4 font-medium">State</th>
                <th className="py-3 px-4 font-medium">PID</th>
                <th className="py-3 px-4 font-medium">Description</th>
                <th className="py-3 px-4 font-medium text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-zinc-500">
                    Loading units...
                  </td>
                </tr>
              ) : (
                units.map((u) => (
                  <tr key={u.name} className="hover:bg-zinc-800/30">
                    <td className="py-2.5 px-4 font-mono text-zinc-100">{u.name}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={
                          u.activeState === 'active'
                            ? 'text-emerald-400 font-medium'
                            : 'text-zinc-400'
                        }
                      >
                        {u.activeState} ({u.subState})
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-zinc-400">
                      {u.pid || '—'}
                    </td>
                    <td className="py-2.5 px-4 text-zinc-300 max-w-xs truncate">{u.description}</td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1 justify-end">
                        <button
                          type="button"
                          onClick={() => handleAction(u.name, 'start')}
                          aria-label={`Start ${u.name}`}
                          className="p-1.5 rounded hover:bg-zinc-800 text-emerald-400 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAction(u.name, 'restart')}
                          aria-label={`Restart ${u.name}`}
                          className="p-1.5 rounded hover:bg-zinc-800 text-amber-400 cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAction(u.name, 'stop')}
                          aria-label={`Stop ${u.name}`}
                          className="p-1.5 rounded hover:bg-zinc-800 text-orange-400 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedUnit(u.name);
                            loadAll(u.name);
                          }}
                          className="px-2 py-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 cursor-pointer"
                        >
                          Logs
                        </button>
                        {!u.systemCore && (
                          <button
                            type="button"
                            onClick={() => handleAction(u.name, 'delete')}
                            aria-label={`Remove ${u.name}`}
                            className="p-1.5 rounded hover:bg-red-950/60 text-zinc-400 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Journalctl Viewer */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Terminal className="w-4 h-4 text-amber-400" />
            <span>journalctl {selectedUnit ? `-u ${selectedUnit}` : '(all units)'}</span>
          </div>
          {selectedUnit && (
            <button
              type="button"
              onClick={() => {
                setSelectedUnit('');
                loadAll('');
              }}
              className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              Show All Logs
            </button>
          )}
        </div>

        <div className="bg-[#060609] border border-zinc-800/80 rounded-lg p-3.5 font-mono text-xs text-zinc-300 max-h-64 overflow-y-auto space-y-1">
          {logs.length === 0 ? (
            <div className="text-zinc-500">-- No journal entries --</div>
          ) : (
            logs.map((line, i) => (
              <div key={`${i}-${line.slice(0, 16)}`} className="break-all">
                {line}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
