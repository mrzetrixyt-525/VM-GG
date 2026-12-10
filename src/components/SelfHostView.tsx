import { useEffect, useState } from 'react';
import { Check, Copy, Download, Rocket, Terminal } from 'lucide-react';
import { api } from '../services/api';

export function SelfHostView() {
  const [script, setScript] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);

  useEffect(() => {
    api.getInstallScript().then(setScript).catch(() => {});
  }, []);

  const handleCopy = () => {
    navigator.clipboard.writeText(script);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const quickInstallCmd = 'chmod +x setupvm.sh && sudo bash setupvm.sh';
  const handleCopyCmd = () => {
    navigator.clipboard.writeText(quickInstallCmd);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([script], { type: 'text/x-shellscript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'setupvm.sh';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/12 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Rocket className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-zinc-100">Self-Host Installer (setupvm.sh)</h2>
              <p className="text-xs text-zinc-400 mt-1">
                One-command installer for any Debian 11/12/13 or Ubuntu 20.04/22.04/24.04 VPS. Configures Node.js 22, PM2, Systemd (`rgnodes.service`), Cloudflare Tunnel (`cloudflared`), PRoot Debian 12, QEMU/KVM, Docker, UFW firewall, and Cron for 24/7 operation.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="px-3.5 py-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy setupvm.sh'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download setupvm.sh</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-[#060609] border border-zinc-800/80 rounded-lg p-3.5">
            <div className="flex items-center justify-between font-medium text-amber-400 mb-1">
              <span className="inline-flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                <span>1. Run on Any VPS</span>
              </span>
              <button
                type="button"
                onClick={handleCopyCmd}
                className="text-[11px] text-zinc-400 hover:text-amber-300 cursor-pointer"
              >
                {copiedCmd ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="font-mono text-zinc-200">{quickInstallCmd}</div>
          </div>
          <div className="bg-[#060609] border border-zinc-800/80 rounded-lg p-3.5">
            <div className="font-medium text-yellow-400 mb-1">2. Verify 24/7 PM2</div>
            <div className="font-mono text-zinc-200">pm2 status &amp;&amp; pm2 logs rgnodes</div>
          </div>
          <div className="bg-[#060609] border border-zinc-800/80 rounded-lg p-3.5">
            <div className="font-medium text-orange-400 mb-1">3. Verify Systemd Unit</div>
            <div className="font-mono text-zinc-200">systemctl status rgnodes</div>
          </div>
        </div>

        <pre className="bg-[#060609] border border-zinc-800/80 rounded-lg p-4 font-mono text-xs text-zinc-300 overflow-x-auto max-h-[420px]">
          {script || 'Loading setupvm.sh...'}
        </pre>
      </section>
    </div>
  );
}
