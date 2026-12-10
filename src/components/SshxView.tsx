import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Plus, Share2, Square, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { SshxStatus } from '../types/vps';
import { SshServerPanel } from './SshServerPanel';
import { TerminalView } from './TerminalView';

export function SshxView() {
  const [status, setStatus] = useState<SshxStatus | null>(null);
  const [panes, setPanes] = useState<number[]>([1]);
  const [loadingExt, setLoadingExt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadStatus = async () => {
    try {
      const s = await api.getSshxStatus();
      setStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load SSHX status');
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const handleStartExternal = async () => {
    setError(null);
    setLoadingExt(true);
    try {
      const s = await api.startExternalSshx();
      setStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start external sshx relay');
    } finally {
      setLoadingExt(false);
    }
  };

  const handleStopExternal = async () => {
    setLoadingExt(true);
    try {
      const s = await api.stopExternalSshx();
      setStatus(s);
    } finally {
      setLoadingExt(false);
    }
  };

  const addPane = () => {
    if (panes.length >= 4) return;
    setPanes((p) => [...p, (p[p.length - 1] || 0) + 1]);
  };

  const removePane = (id: number) => {
    if (panes.length <= 1) return;
    setPanes((p) => p.filter((x) => x !== id));
  };

  const copyShareUrl = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <SshServerPanel />

      {/* SSHX Control Header */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-zinc-100">SSHX Collaborative Root Workspace</h2>
            <p className="text-xs text-zinc-400 mt-1">
              Split-pane real Debian 12 root shells plus one-click external sshx.io remote link.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={addPane}
              disabled={panes.length >= 4}
              className="px-3.5 py-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>Split Pane ({panes.length}/4)</span>
            </button>

            {status?.external.running ? (
              <button
                type="button"
                onClick={handleStopExternal}
                disabled={loadingExt}
                className="px-3.5 py-2 bg-red-950/50 hover:bg-red-900/50 border border-red-800/60 text-red-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop sshx.io</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartExternal}
                disabled={loadingExt}
                className="px-4 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{loadingExt ? 'Launching sshx...' : 'Launch sshx.io Link'}</span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-3 text-xs text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        {status?.external.running && (
          <div className="mt-4 p-3.5 rounded-lg bg-[#060609] border border-amber-500/40 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-amber-400">
                External sshx.io Session Active (PID {status.external.pid})
              </div>
              <div className="text-xs font-mono text-zinc-200 mt-1 truncate">
                {status.external.url || 'Waiting for sshx.io session URL...'}
              </div>
            </div>

            {status.external.url && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => copyShareUrl(status.external.url!)}
                  className="px-3 py-1.5 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy URL'}</span>
                </button>
                <a
                  href={status.external.url}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-xs rounded-lg inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open</span>
                </a>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Multi-Pane Real PTY Grid */}
      <div className={`grid gap-4 ${panes.length > 1 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'}`}>
        {panes.map((paneId, idx) => (
          <div key={paneId} className="relative">
            {panes.length > 1 && (
              <button
                type="button"
                onClick={() => removePane(paneId)}
                aria-label={`Close pane ${idx + 1}`}
                className="absolute right-3 top-2.5 z-10 p-1 text-zinc-400 hover:text-red-400 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <TerminalView
              compact={panes.length > 1}
              paneTitle={`sshx-pane-${idx + 1} · root@rgnode-debian12`}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
