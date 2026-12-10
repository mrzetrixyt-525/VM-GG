import { useCallback, useEffect, useState } from 'react';
import { Clock, Download, KeyRound, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { CronEntry, FirewallStatus } from '../types/vps';

export function SecurityCronView() {
  const [firewall, setFirewall] = useState<FirewallStatus | null>(null);
  const [portSpec, setPortSpec] = useState('3000/tcp');

  const [nativeCrontab, setNativeCrontab] = useState(false);
  const [crons, setCrons] = useState<CronEntry[]>([]);
  const [cronSchedule, setCronSchedule] = useState('*/15 * * * *');
  const [cronCmd, setCronCmd] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [fw, cr] = await Promise.all([api.getFirewall(), api.listCron()]);
      setFirewall(fw);
      setNativeCrontab(cr.nativeCrontab);
      setCrons(cr.entries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ops status');
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleFirewallAction = async (action: 'allow' | 'deny' | 'delete' | 'enable' | 'disable', target?: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.controlFirewall(action, target);
      setNotice(res.output || `Firewall ${action} applied.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Firewall update failed');
    }
  };

  const handleAddCron = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await api.addCron(cronSchedule, cronCmd);
      setCrons(res.entries);
      setCronCmd('');
      setNotice('Scheduled task saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add cron job');
    }
  };

  const handleRemoveCron = async (idx: number) => {
    setError(null);
    try {
      const res = await api.removeCron(idx);
      setCrons(res.entries);
      setNotice('Scheduled task removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove cron job');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Root password rotated successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password rotation failed');
    }
  };

  const handleExportDiagnostics = async () => {
    try {
      const data = await api.getDiagnostics();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rgnodes-diagnostics-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostic export failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-zinc-100">Firewall, Cron &amp; Security</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            Manage UFW ports, scheduled tasks, root password rotation, and live system diagnostics.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportDiagnostics}
            className="px-3.5 py-2 bg-[#0E0E13] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>Export Diagnostics JSON</span>
          </button>
          <button
            type="button"
            onClick={loadAll}
            aria-label="Refresh security view"
            className="p-2 bg-[#0E0E13] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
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

      {/* UFW Firewall */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Shield className="w-4 h-4 text-amber-400" />
            <span>UFW Host Firewall</span>
            <span className={`text-xs font-normal ${firewall?.active ? 'text-emerald-400' : 'text-zinc-400'}`}>
              ({firewall?.installed ? (firewall.active ? 'Active' : 'Inactive') : 'Not Installed'})
            </span>
          </div>

          {firewall?.installed && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleFirewallAction(firewall.active ? 'disable' : 'enable')}
                className="px-3 py-1.5 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 rounded-lg cursor-pointer"
              >
                {firewall.active ? 'Disable UFW' : 'Enable UFW'}
              </button>
            </div>
          )}
        </div>

        {!firewall?.installed ? (
          <div className="bg-[#060609] border border-zinc-800 rounded-lg p-3.5 text-xs text-zinc-400">
            {firewall?.rawOutput}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={portSpec}
                onChange={(e) => setPortSpec(e.target.value)}
                placeholder="3000/tcp or 443"
                className="bg-[#060609] border border-zinc-800 rounded-lg px-3 py-1.5 text-xs font-mono text-zinc-100 w-44 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={() => handleFirewallAction('allow', portSpec)}
                className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-xs rounded-lg cursor-pointer"
              >
                Allow Port
              </button>
              <button
                type="button"
                onClick={() => handleFirewallAction('deny', portSpec)}
                className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white text-xs rounded-lg cursor-pointer"
              >
                Deny Port
              </button>
            </div>

            {firewall.rawOutput && /error|permission|iptables|nf_tables/i.test(firewall.rawOutput) && (
              <div className="bg-[#060609] border border-amber-500/30 rounded-lg p-3 text-xs font-mono text-amber-300/90">
                {firewall.rawOutput} (UFW binary is ready; full netfilter enforcement activates on a KVM VPS.)
              </div>
            )}

            {firewall.rules.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400">
                      <th className="py-2 px-3">#</th>
                      <th className="py-2 px-3">To</th>
                      <th className="py-2 px-3">Action</th>
                      <th className="py-2 px-3">From</th>
                      <th className="py-2 px-3 text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {firewall.rules.map((r) => (
                      <tr key={r.number}>
                        <td className="py-2 px-3 font-mono text-zinc-400">{r.number}</td>
                        <td className="py-2 px-3 font-mono text-zinc-100">{r.to}</td>
                        <td className="py-2 px-3 text-emerald-400">{r.action}</td>
                        <td className="py-2 px-3 text-zinc-300">{r.from}</td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleFirewallAction('delete', r.number)}
                            className="p-1 text-zinc-400 hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      {/* Scheduled Cron Jobs */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Clock className="w-4 h-4 text-amber-400" />
            <span>Scheduled Tasks ({nativeCrontab ? 'crontab' : 'RGNODES Cron Registry'})</span>
          </div>
        </div>

        <form onSubmit={handleAddCron} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={cronSchedule}
            onChange={(e) => setCronSchedule(e.target.value)}
            placeholder="*/15 * * * * or @daily"
            required
            className="md:col-span-3 bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
          />
          <input
            type="text"
            value={cronCmd}
            onChange={(e) => setCronCmd(e.target.value)}
            placeholder="/usr/bin/df -h >> /var/log/rgnode-disk.log"
            required
            className="md:col-span-7 bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            className="md:col-span-2 px-3 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Job</span>
          </button>
        </form>

        <div className="space-y-2">
          {crons.length === 0 ? (
            <div className="text-xs text-zinc-500">No cron jobs configured yet.</div>
          ) : (
            crons.map((c, idx) => (
              <div
                key={c.id}
                className="bg-[#060609] border border-zinc-800 rounded-lg px-3.5 py-2 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0 font-mono">
                  <span className="text-amber-400 mr-3">{c.schedule}</span>
                  <span className="text-zinc-200 break-all">{c.command}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveCron(idx)}
                  aria-label={`Remove cron job ${idx + 1}`}
                  className="p-1 text-zinc-400 hover:text-red-300 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Root Password Rotation */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <KeyRound className="w-4 h-4 text-amber-400" />
          <span>Root Panel Password Rotation</span>
        </div>

        <form onSubmit={handleChangePassword} className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            required
            className="bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
          />
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 6 chars)"
            required
            minLength={6}
            className="bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            className="px-4 py-2 bg-[#16151C] hover:bg-zinc-800 border border-amber-500/30 text-amber-300 text-xs font-medium rounded-lg cursor-pointer"
          >
            Update Root Password
          </button>
        </form>
      </section>
    </div>
  );
}
