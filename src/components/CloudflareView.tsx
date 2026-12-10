import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import { api } from '../services/api';
import type { CloudflareStatus } from '../types/vps';

export function CloudflareView() {
  const [status, setStatus] = useState<CloudflareStatus | null>(null);
  const [port, setPort] = useState('3000');
  const [protocol, setProtocol] = useState<'http2' | 'quic' | 'auto'>('http2');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [tokenProtocol, setTokenProtocol] = useState<'auto' | 'http2' | 'quic'>('auto');
  const [customHostname, setCustomHostname] = useState('');
  const [autoStart, setAutoStart] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const s = await api.getCloudflareStatus();
      setStatus(s);
      setPort((prev) => (prev === '3000' && s.targetPort ? String(s.targetPort) : prev));
      if (s.customHostname && !customHostname) {
        setCustomHostname(s.customHostname);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to read Cloudflare Tunnel state');
    }
  }, [customHostname]);

  useEffect(() => {
    loadStatus();
    const timer = setInterval(loadStatus, 4000);
    return () => clearInterval(timer);
  }, [loadStatus]);

  const handleInstall = async () => {
    setBusyAction('install');
    setError(null);
    try {
      const s = await api.installCloudflared();
      setStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to install cloudflared');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartQuick = async () => {
    setBusyAction('quick');
    setError(null);
    try {
      const numericPort = Number.parseInt(port, 10) || 3000;
      const s = await api.startCloudflareQuick(numericPort, protocol);
      setStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start Quick Tunnel');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('token');
    setError(null);
    try {
      const s = await api.startCloudflareToken({
        token: token.trim() || undefined,
        customHostname: customHostname.trim() || undefined,
        autoStart,
        protocol: tokenProtocol,
      });
      setToken('');
      setStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect Zero Trust Tunnel');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStop = async () => {
    setBusyAction('stop');
    setError(null);
    try {
      const s = await api.stopCloudflareTunnel();
      setStatus(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop tunnel');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearToken = async () => {
    setBusyAction('clear');
    setError(null);
    try {
      const s = await api.clearCloudflareToken();
      setStatus(s);
      setCustomHostname('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear token');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyUrl = () => {
    if (!status?.publicUrl) return;
    navigator.clipboard.writeText(status.publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      {/* Header & Binary Status */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-zinc-100">Cloudflare Tunnel (cloudflared)</h2>
              <p className="text-xs text-zinc-400 mt-1">
                Expose RGNODES™ or any local VPS port securely over HTTPS without opening inbound router ports.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!status?.binaryInstalled && (
              <button
                type="button"
                onClick={handleInstall}
                disabled={busyAction !== null}
                className="px-3.5 py-2 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{busyAction === 'install' ? 'Installing...' : 'Install cloudflared'}</span>
              </button>
            )}

            {status?.running && (
              <button
                type="button"
                onClick={handleStop}
                disabled={busyAction !== null}
                className="px-3.5 py-2 bg-red-600/90 hover:bg-red-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Tunnel</span>
              </button>
            )}

            <button
              type="button"
              onClick={loadStatus}
              aria-label="Refresh Cloudflare Tunnel status"
              className="p-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
            <div className="text-zinc-500">Binary &amp; Version</div>
            <div className="mt-1 font-mono text-zinc-200 truncate">
              {status?.binaryInstalled ? status.version || status.binaryPath : 'Not installed'}
            </div>
          </div>
          <div className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
            <div className="text-zinc-500">Tunnel State</div>
            <div className={`mt-1 font-semibold ${status?.running ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {status?.running ? `Connected (${status.mode === 'quick' ? 'Quick HTTPS' : 'Zero Trust Token'})` : 'Offline'}
            </div>
          </div>
          <div className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
            <div className="text-zinc-500">Daemon PID / Target</div>
            <div className="mt-1 font-mono text-zinc-200">
              {status?.pid ? `PID ${status.pid} -> :${status.targetPort}` : `Localhost :${port}`}
            </div>
          </div>
        </div>

        {status?.running && status.publicUrl && (
          <div className="bg-[#060609] border border-amber-500/40 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] uppercase tracking-wider text-amber-400 font-semibold">
                Live Cloudflare Public URL
              </div>
              <a
                href={status.publicUrl}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-mono text-yellow-300 hover:text-yellow-200 inline-flex items-center gap-1.5 mt-0.5 break-all"
              >
                <span>{status.publicUrl}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              </a>
            </div>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="px-3 py-1.5 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>
        )}

        {(error || status?.lastError) && (
          <div className="text-xs text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg px-3.5 py-2 space-y-1">
            <div>{error || status?.lastError}</div>
            {status?.lastError?.includes('429') && (
              <div className="text-amber-300/90">
                Shared datacenter IP hit trycloudflare.com anonymous rate limits — paste a free Cloudflare Zero Trust TUNNEL_TOKEN below for reliable 24/7 connectivity.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Tunnel Modes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Quick Tunnel */}
        <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Instant Quick Tunnel (No Account Required)</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Generates a real temporary <span className="font-mono text-amber-300">*.trycloudflare.com</span> HTTPS URL pointing to any local VPS port.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="cf-quick-port" className="text-xs text-zinc-400">
              Port:
            </label>
            <input
              id="cf-quick-port"
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
              className="w-24 bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
            />
            <select
              aria-label="Tunnel transport protocol"
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as 'http2' | 'quic' | 'auto')}
              className="bg-[#060609] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-amber-400"
            >
              <option value="http2">HTTP/2 (TCP 443)</option>
              <option value="quic">QUIC (UDP 7844)</option>
              <option value="auto">Auto</option>
            </select>
            <button
              type="button"
              onClick={handleStartQuick}
              disabled={busyAction !== null}
              className="px-4 py-2 bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:from-yellow-300 hover:to-orange-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{busyAction === 'quick' ? 'Connecting...' : 'Start Quick Tunnel'}</span>
            </button>
          </div>
        </section>

        {/* Zero Trust Named Tunnel */}
        <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-100 inline-flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-amber-400" />
                <span>Custom Domain Tunnel (Zero Trust Token)</span>
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Paste a raw <span className="font-mono text-amber-300">TUNNEL_TOKEN</span> or full{' '}
                <span className="font-mono text-zinc-300">cloudflared service install &lt;token&gt;</span> command. Route HTTP{' '}
                <span className="font-mono text-zinc-300">:3000</span> or SSH{' '}
                <span className="font-mono text-zinc-300">ssh://127.0.0.1:22</span> in Zero Trust.
              </p>
            </div>
            {status?.hasStoredToken && (
              <button
                type="button"
                onClick={handleClearToken}
                disabled={busyAction !== null}
                aria-label="Clear stored Cloudflare token"
                className="p-1.5 text-zinc-400 hover:text-red-300 rounded cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <form onSubmit={handleStartToken} className="space-y-3">
            <div className="relative">
              <input
                type={showToken ? 'text' : 'password'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                aria-label="Cloudflare Zero Trust tunnel token"
                placeholder={
                  status?.hasStoredToken
                    ? `Stored token: ${status.maskedToken} (leave blank to reuse)`
                    : 'Paste TUNNEL_TOKEN or full cloudflared service install command'
                }
                className="w-full bg-[#060609] border border-zinc-800 rounded-lg pl-3 pr-9 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? 'Hide tunnel token' : 'Show tunnel token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-amber-300 cursor-pointer"
              >
                {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={customHostname}
                onChange={(e) => setCustomHostname(e.target.value)}
                aria-label="Optional custom hostname"
                placeholder="panel.domain.com"
                className="bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
              />
              <select
                aria-label="Zero Trust tunnel protocol"
                value={tokenProtocol}
                onChange={(e) => setTokenProtocol(e.target.value as 'auto' | 'http2' | 'quic')}
                className="bg-[#060609] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-amber-400"
              >
                <option value="auto">Protocol: Auto</option>
                <option value="http2">HTTP/2 (TCP 443)</option>
                <option value="quic">QUIC (UDP 7844)</option>
              </select>
              <label className="flex items-center gap-2 px-3 py-2 bg-[#060609] border border-zinc-800 rounded-lg text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoStart}
                  onChange={(e) => setAutoStart(e.target.checked)}
                  className="accent-amber-400"
                />
                <span className="truncate">Auto-start 24/7</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busyAction !== null || (!token.trim() && !status?.hasStoredToken)}
              className="px-4 py-2 bg-[#16151C] hover:bg-zinc-800 border border-amber-500/40 disabled:opacity-50 text-amber-300 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{busyAction === 'token' ? 'Connecting...' : 'Connect Named Tunnel'}</span>
            </button>
          </form>
        </section>
      </div>

      {/* Live Daemon Output */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-100">cloudflared Tunnel Output</h3>
          <span className="text-xs font-mono text-zinc-500">data/logs/cloudflared.log</span>
        </div>
        <div className="bg-[#060609] border border-zinc-800 rounded-lg p-3.5 font-mono text-xs text-zinc-300 max-h-60 overflow-y-auto space-y-1">
          {!status?.logs?.length ? (
            <div className="text-zinc-500">Start Quick Tunnel or connect a Zero Trust token to stream live Cloudflare tunnel output.</div>
          ) : (
            status.logs.map((line, i) => (
              <div key={`${i}-${line.slice(0, 16)}`} className="break-all leading-relaxed">
                {line}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
