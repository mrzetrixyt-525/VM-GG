import { useEffect, useState } from 'react';
import { Box, Download, Package, Play, RefreshCw, RotateCw, Search, Square } from 'lucide-react';
import { api } from '../services/api';
import type { AptSearchItem, DockerStatus, DpkgPackage } from '../types/vps';

export function PackagesDockerView() {
  const [tab, setTab] = useState<'apt' | 'docker'>('apt');

  // APT state
  const [installedQuery, setInstalledQuery] = useState('');
  const [installed, setInstalled] = useState<DpkgPackage[]>([]);
  const [totalInstalled, setTotalInstalled] = useState(0);
  const [aptSearchQuery, setAptSearchQuery] = useState('');
  const [aptResults, setAptResults] = useState<AptSearchItem[]>([]);
  const [installingPkg, setInstallingPkg] = useState<string | null>(null);
  const [aptOutput, setAptOutput] = useState<string | null>(null);

  // Docker state
  const [dockerStatus, setDockerStatus] = useState<DockerStatus | null>(null);
  const [loading, setLoading] = useState(false);

  const loadInstalled = async (q = installedQuery) => {
    setLoading(true);
    try {
      const res = await api.getInstalledPackages(q);
      setInstalled(res.packages);
      setTotalInstalled(res.totalCount);
    } finally {
      setLoading(false);
    }
  };

  const loadDocker = async () => {
    setLoading(true);
    try {
      setDockerStatus(await api.getDockerStatus());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInstalled('');
    loadDocker();
  }, []);

  const handleAptSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aptSearchQuery.trim()) return;
    setLoading(true);
    try {
      const res = await api.searchAptPackages(aptSearchQuery.trim());
      setAptResults(res.results);
    } finally {
      setLoading(false);
    }
  };

  const handleInstall = async (name: string) => {
    setInstallingPkg(name);
    setAptOutput(null);
    try {
      const res = await api.installAptPackage(name);
      setAptOutput(res.output);
      await loadInstalled(installedQuery);
    } catch (err) {
      setAptOutput(err instanceof Error ? err.message : 'APT install error');
    } finally {
      setInstallingPkg(null);
    }
  };

  const handleDockerAction = async (id: string, action: 'start' | 'stop' | 'restart' | 'rm') => {
    await api.controlDockerContainer(id, action);
    await loadDocker();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-[#0E0E13] border border-zinc-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('apt')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'apt' ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Debian 12 APT ({totalInstalled})
          </button>
          <button
            type="button"
            onClick={() => setTab('docker')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
              tab === 'docker' ? 'bg-amber-400 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Docker Engine
          </button>
        </div>

        <button
          type="button"
          onClick={() => (tab === 'apt' ? loadInstalled() : loadDocker())}
          aria-label="Refresh packages or containers"
          className="p-2 bg-[#0E0E13] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {tab === 'apt' ? (
        <div className="space-y-5">
          {/* APT Repository Search & Install */}
          <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Install Real Debian 12 Packages</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Runs apt-cache search and apt-get install directly on this Debian 12 host.
              </p>
            </div>

            <form onSubmit={handleAptSearch} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={aptSearchQuery}
                  onChange={(e) => setAptSearchQuery(e.target.value)}
                  placeholder="Search APT (e.g. htop, neofetch, nginx, jq)"
                  className="w-full bg-[#060609] border border-zinc-800 rounded-lg pl-9 pr-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
              >
                Search APT
              </button>
            </form>

            {aptResults.length > 0 && (
              <div className="border border-zinc-800 rounded-lg divide-y divide-zinc-800/70 max-h-60 overflow-y-auto bg-[#060609]">
                {aptResults.map((pkg) => (
                  <div key={pkg.name} className="px-3.5 py-2.5 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-medium text-zinc-100">{pkg.name}</div>
                      <div className="text-zinc-400 truncate">{pkg.summary}</div>
                    </div>
                    <button
                      type="button"
                      disabled={installingPkg === pkg.name}
                      onClick={() => handleInstall(pkg.name)}
                      className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 font-semibold rounded-md inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Download className="w-3 h-3" />
                      <span>{installingPkg === pkg.name ? 'Installing...' : 'Install'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {aptOutput && (
              <pre className="bg-[#060609] border border-zinc-800 rounded-lg p-3 text-[11px] font-mono text-zinc-300 max-h-48 overflow-y-auto whitespace-pre-wrap">
                {aptOutput}
              </pre>
            )}
          </section>

          {/* Installed dpkg list */}
          <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <Package className="w-4 h-4 text-amber-400" />
                <span>Installed Packages (dpkg-query)</span>
              </div>
              <input
                type="text"
                value={installedQuery}
                onChange={(e) => {
                  setInstalledQuery(e.target.value);
                  loadInstalled(e.target.value);
                }}
                placeholder="Filter installed..."
                className="bg-[#060609] border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 w-52 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800/80 bg-[#09090D] text-zinc-400">
                    <th className="py-2.5 px-4 font-medium">Package</th>
                    <th className="py-2.5 px-4 font-medium">Version</th>
                    <th className="py-2.5 px-4 font-medium text-right">Size</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {loading && installed.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-8 text-center text-zinc-500">
                        Querying dpkg database...
                      </td>
                    </tr>
                  ) : (
                    installed.map((pkg) => (
                      <tr key={pkg.name} className="hover:bg-zinc-800/30">
                        <td className="py-2 px-4 font-mono text-zinc-200">{pkg.name}</td>
                        <td className="py-2 px-4 font-mono text-zinc-400">{pkg.version}</td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-zinc-400">
                          {pkg.sizeKb} KB
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Box className="w-4 h-4 text-amber-400" />
            <span>Docker Containers &amp; Images</span>
          </div>

          {!dockerStatus?.available ? (
            <div className="bg-[#060609] border border-zinc-800 rounded-lg p-4 space-y-2">
              <div className="text-xs font-medium text-amber-300">Docker Daemon Unavailable in Current Runtime</div>
              <p className="text-xs text-zinc-400 leading-relaxed">{dockerStatus?.reason}</p>
              <div className="text-[11px] font-mono text-zinc-300 bg-[#0E0E13] border border-zinc-800 rounded p-2.5">
                curl -fsSL https://get.docker.com | sh &amp;&amp; systemctl enable --now docker
              </div>
            </div>
          ) : dockerStatus.containers.length === 0 ? (
            <div className="text-xs text-zinc-400 py-6 text-center">
              Docker daemon connected. No containers found on this host yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 bg-[#09090D] text-zinc-400">
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3">Image</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {dockerStatus.containers.map((c) => (
                    <tr key={c.ID}>
                      <td className="py-2.5 px-3 font-mono text-zinc-100">{c.Names}</td>
                      <td className="py-2.5 px-3 font-mono text-zinc-400">{c.Image}</td>
                      <td className="py-2.5 px-3 text-zinc-300">{c.Status}</td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDockerAction(c.ID, 'start')}
                            className="p-1.5 hover:bg-zinc-800 text-emerald-400 rounded cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDockerAction(c.ID, 'restart')}
                            className="p-1.5 hover:bg-zinc-800 text-amber-400 rounded cursor-pointer"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDockerAction(c.ID, 'stop')}
                            className="p-1.5 hover:bg-zinc-800 text-orange-400 rounded cursor-pointer"
                          >
                            <Square className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
