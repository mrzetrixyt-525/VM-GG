import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Globe,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import { api } from '../services/api';
import type { SshServerStatus } from '../types/vps';

export function SshServerPanel() {
  const [status, setStatus] = useState<SshServerStatus | null>(null);
  const [port, setPort] = useState('22');
  const [rootPassword, setRootPassword] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [passwordAuth, setPasswordAuth] = useState(true);
  const [autoStart, setAutoStart] = useState(true);
  const [generatedPrivateKey, setGeneratedPrivateKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const s = await api.getSshStatus();
      setStatus(s);
      setPort((prev) => (prev === '22' && s.port ? String(s.port) : prev));
      setPasswordAuth(s.passwordAuth);
      setAutoStart(s.autoStart);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load OpenSSH server state');
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const copyText = (field: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handleCreateOrConfigure = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('create');
    setError(null);
    setNotice(null);
    try {
      const numericPort = Number.parseInt(port, 10) || 22;
      const next = await api.createSsh({
        port: numericPort,
        rootPassword: rootPassword.trim() || undefined,
        publicKey: publicKey.trim() || undefined,
        passwordAuth,
        autoStart,
      });
      setStatus(next);
      setRootPassword('');
      setPublicKey('');
      setNotice(`OpenSSH daemon configured & active on port ${next.port} (${next.sshCommand}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to configure SSH server');
    } finally {
      setBusyAction(null);
    }
  };

  const handleStop = async () => {
    setBusyAction('stop');
    setError(null);
    setNotice(null);
    try {
      const next = await api.stopSsh();
      setStatus(next);
      setNotice('OpenSSH server stopped.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop OpenSSH server');
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateKeypair = async () => {
    setBusyAction('keygen');
    setError(null);
    setNotice(null);
    try {
      const res = await api.generateSshKey('rgnodes-root');
      setStatus(res.status);
      setGeneratedPrivateKey(res.privateKey);
      setNotice('Generated Ed25519 SSH keypair & added public key to /root/.ssh/authorized_keys.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate Ed25519 keypair');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteKey = async (index: number) => {
    setBusyAction(`del-${index}`);
    setError(null);
    try {
      const next = await api.removeSshKey(index);
      setStatus(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove SSH key');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPrivateKey = () => {
    if (!generatedPrivateKey) return;
    const blob = new Blob([generatedPrivateKey], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rgnodes_id_ed25519';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/12 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-zinc-100">OpenSSH Server &amp; Public IPv4 Access</h2>
            <p className="text-xs text-zinc-400 mt-1">
              Auto-detect real host Public IPv4, configure root SSH access, generate Ed25519 keys, and keep sshd online 24/7.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {status?.running && (
            <button
              type="button"
              onClick={handleStop}
              disabled={busyAction !== null}
              className="px-3.5 py-2 bg-red-950/50 hover:bg-red-900/50 border border-red-800/60 text-red-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop sshd</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadStatus}
            aria-label="Refresh OpenSSH status"
            className="p-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Real Public IPv4 + SSH Connect Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
        <div className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
          <div className="text-zinc-500 flex items-center gap-1.5">
            <Globe className="w-3.5 h-3.5 text-amber-400" />
            <span>Public IPv4 (Auto)</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="font-mono font-semibold text-amber-300 truncate">
              {status?.publicIpv4 || 'Detecting...'}
            </span>
            {status?.publicIpv4 && (
              <button
                type="button"
                onClick={() => copyText('pubip', status.publicIpv4!)}
                aria-label="Copy Public IPv4"
                className="text-zinc-400 hover:text-amber-300 cursor-pointer shrink-0"
              >
                {copiedField === 'pubip' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>

        <div className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
          <div className="text-zinc-500">Local Interface IPv4</div>
          <div className="mt-1 font-mono text-zinc-200 truncate">
            {status?.localIpv4 || '127.0.0.1'}
          </div>
        </div>

        <div className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
          <div className="text-zinc-500">OpenSSH Status</div>
          <div className={`mt-1 font-semibold ${status?.running ? 'text-emerald-400' : 'text-zinc-400'}`}>
            {status?.running
              ? `Running (PID ${status.pid} · :${status.port})`
              : status?.installed
                ? 'Installed (Stopped)'
                : 'Not Installed'}
          </div>
        </div>

        <div className="bg-[#060609] border border-zinc-800/80 rounded-lg px-3.5 py-2.5">
          <div className="text-zinc-500">Direct SSH Command</div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="font-mono text-yellow-300 truncate">
              {status?.sshCommand || 'ssh root@...'}
            </span>
            {status?.sshCommand && (
              <button
                type="button"
                onClick={() => copyText('sshcmd', status.sshCommand)}
                aria-label="Copy SSH command"
                className="text-zinc-400 hover:text-amber-300 cursor-pointer shrink-0"
              >
                {copiedField === 'sshcmd' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <div className="text-xs text-emerald-300 bg-emerald-950/35 border border-emerald-800/50 rounded-lg px-3.5 py-2">
          {notice}
        </div>
      )}

      {error && (
        <div className="text-xs text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg px-3.5 py-2">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Configure & Create SSH */}
        <form onSubmit={handleCreateOrConfigure} className="bg-[#09090D] border border-zinc-800/80 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-zinc-100">Create / Configure Root SSH</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ssh-port-input" className="block text-[11px] text-zinc-400 mb-1">
                SSH Port
              </label>
              <input
                id="ssh-port-input"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="w-full bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label htmlFor="ssh-root-pass" className="block text-[11px] text-zinc-400 mb-1">
                Root SSH Password (optional)
              </label>
              <input
                id="ssh-root-pass"
                type="password"
                value={rootPassword}
                onChange={(e) => setRootPassword(e.target.value)}
                placeholder="Min 6 chars to set root pass"
                className="w-full bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ssh-pubkey-input" className="block text-[11px] text-zinc-400 mb-1">
              Add Authorized SSH Public Key (optional)
            </label>
            <input
              id="ssh-pubkey-input"
              type="text"
              value={publicKey}
              onChange={(e) => setPublicKey(e.target.value)}
              placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI... user@host"
              className="w-full bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-zinc-300 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={passwordAuth}
                onChange={(e) => setPasswordAuth(e.target.checked)}
                className="accent-amber-400"
              />
              <span>Allow Password Login</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoStart}
                onChange={(e) => setAutoStart(e.target.checked)}
                className="accent-amber-400"
              />
              <span>Auto-start 24/7 on boot</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={busyAction !== null}
              className="px-4 py-2 bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:from-yellow-300 hover:to-orange-400 disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{busyAction === 'create' ? 'Configuring SSH...' : 'Create / Start SSH'}</span>
            </button>

            <button
              type="button"
              onClick={handleGenerateKeypair}
              disabled={busyAction !== null}
              className="px-3.5 py-2 bg-[#16151C] hover:bg-zinc-800 border border-amber-500/40 disabled:opacity-50 text-amber-300 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{busyAction === 'keygen' ? 'Generating...' : 'Generate Ed25519 Keypair'}</span>
            </button>
          </div>
        </form>

        {/* Authorized Keys + Generated Private Key One-Time Box */}
        <div className="bg-[#09090D] border border-zinc-800/80 rounded-xl p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">
                Authorized Keys (/root/.ssh/authorized_keys)
              </h3>
              <span className="text-xs font-mono text-zinc-500">
                {status?.authorizedKeys.length ?? 0} keys
              </span>
            </div>

            {generatedPrivateKey && (
              <div className="bg-[#060609] border border-amber-500/50 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-amber-300">
                    New Private Key (Save now — shown once)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText('privkey', generatedPrivateKey)}
                      className="px-2 py-1 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-[11px] text-zinc-200 rounded inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedField === 'privkey' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>Copy</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPrivateKey}
                      className="px-2 py-1 bg-amber-400 hover:bg-amber-300 text-zinc-950 font-semibold text-[11px] rounded inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download .pem</span>
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  rows={4}
                  value={generatedPrivateKey}
                  aria-label="Generated Ed25519 private key"
                  className="w-full bg-black/60 border border-zinc-800 rounded p-2 font-mono text-[10px] text-zinc-300 focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-2 max-h-48 overflow-y-auto">
              {!status?.authorizedKeys.length ? (
                <div className="text-xs text-zinc-500 py-3">
                  No authorized SSH keys yet. Paste a public key or click Generate Ed25519 Keypair.
                </div>
              ) : (
                status.authorizedKeys.map((k) => (
                  <div
                    key={`${k.index}-${k.fingerprint}`}
                    className="flex items-center justify-between gap-2 bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-amber-300 truncate">{k.comment}</div>
                      <div className="text-[11px] font-mono text-zinc-500 truncate">
                        {k.type} · {k.fingerprint}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteKey(k.index)}
                      aria-label={`Remove SSH key ${k.comment}`}
                      disabled={busyAction !== null}
                      className="p-1.5 text-zinc-400 hover:text-red-300 rounded cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="text-[11px] text-zinc-500 pt-2 border-t border-zinc-800/70">
            Note: In sandboxed cloud containers without direct inbound TCP 22 forwarding, pair OpenSSH with Cloudflare Tunnel (<span className="font-mono text-amber-400">ssh://127.0.0.1:{status?.port || 22}</span>) or <span className="font-mono text-amber-400">sshx.io</span> below.
          </div>
        </div>
      </div>
    </section>
  );
}
