import { useCallback, useEffect, useState } from 'react';
import { Menu, Power, Terminal } from 'lucide-react';
import { CloudflareView } from './components/CloudflareView';
import { FileManagerView } from './components/FileManagerView';
import { LoginScreen } from './components/LoginScreen';
import { MonitorView } from './components/MonitorView';
import { OverviewView } from './components/OverviewView';
import { PackagesDockerView } from './components/PackagesDockerView';
import { ProotView } from './components/ProotView';
import { SecurityCronView } from './components/SecurityCronView';
import { SelfHostView } from './components/SelfHostView';
import { ServicesView } from './components/ServicesView';
import { Sidebar } from './components/Sidebar';
import { SshxView } from './components/SshxView';
import { TerminalView } from './components/TerminalView';
import { api, setAuthToken } from './services/api';
import type { AuthStatus, NavSection, VpsOverview } from './types/vps';

const SECTION_LABELS: Record<NavSection, string> = {
  overview: 'Node Overview',
  proot: 'PRoot Debian 12 System',
  terminal: 'Root Terminal',
  sshx: 'SSH & SSHX',
  cloudflare: 'Cloudflare Tunnel',
  files: 'File Manager',
  services: 'Systemd & Journalctl',
  monitor: 'Processes, Ports & PM2',
  packages: 'APT & Docker',
  security: 'Firewall, Cron & Auth',
  deploy: 'Self-Host & setupvm.sh',
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authenticatedUser, setAuthenticatedUser] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [overview, setOverview] = useState<VpsOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [booting, setBooting] = useState(false);
  const [bootMessage, setBootMessage] = useState<string | null>(null);

  const refreshAuthStatus = useCallback(async () => {
    try {
      const s = await api.getAuthStatus();
      setAuthStatus(s);
      return s;
    } catch {
      const fallback: AuthStatus = {
        envConfigured: false,
        claimed: false,
        initialized: false,
        expectedUsername: 'root',
      };
      setAuthStatus(fallback);
      return fallback;
    }
  }, []);

  useEffect(() => {
    refreshAuthStatus();
  }, [refreshAuthStatus]);

  const loadOverview = useCallback(async (showLoader = false) => {
    if (!authenticatedUser) return;
    if (showLoader) setOverviewLoading(true);
    try {
      const data = await api.getOverview();
      setOverview(data);
    } catch {
      // Keep last known telemetry if transient
    } finally {
      setOverviewLoading(false);
    }
  }, [authenticatedUser]);

  useEffect(() => {
    if (!authenticatedUser) return;
    loadOverview(true);
    const intervalMs = activeSection === 'overview' ? 2500 : 10000;
    const timer = setInterval(() => {
      loadOverview(false);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [authenticatedUser, activeSection, loadOverview]);

  const handleBootVps = async () => {
    setBooting(true);
    setBootMessage(null);
    setActiveSection('overview');
    try {
      const res = await api.bootVps();
      setBootMessage(`Debian 12 node booted cleanly (${res.steps.length} checks verified).`);
      await loadOverview(false);
    } catch (err) {
      setBootMessage(err instanceof Error ? err.message : 'Boot sequence failed');
    } finally {
      setBooting(false);
    }
  };

  const handleRefreshLocation = async () => {
    try {
      await api.refreshLocation();
      await loadOverview(false);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    setAuthToken(null);
    setAuthenticatedUser(null);
    setOverview(null);
    await refreshAuthStatus();
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#050507] text-zinc-400 flex items-center justify-center text-sm">
        Connecting to RGNODES™...
      </div>
    );
  }

  if (!authenticatedUser) {
    return (
      <LoginScreen
        authStatus={authStatus}
        onAuthenticated={(user) => setAuthenticatedUser(user)}
        onRefreshAuthStatus={refreshAuthStatus}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#050507] text-zinc-100 flex">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        onRebootVps={handleBootVps}
        onLogout={handleLogout}
        overview={overview}
        username={authenticatedUser}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Header Bar */}
        <header className="h-14 px-4 lg:px-6 border-b border-zinc-800/80 bg-[#09090D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-zinc-800 bg-[#0E0E13] text-zinc-300 hover:text-amber-300 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-amber-400/90 font-semibold whitespace-nowrap">RGNODES™</span>
              <span className="hidden sm:inline text-zinc-600" aria-hidden="true">/</span>
              <h1 className="font-semibold text-zinc-100 truncate">{SECTION_LABELS[activeSection]}</h1>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSection !== 'terminal' && activeSection !== 'overview' && (
              <button
                type="button"
                onClick={() => setActiveSection('terminal')}
                aria-label="Open Root Terminal"
                className="px-2.5 sm:px-3 py-1.5 bg-[#141319] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Terminal</span>
              </button>
            )}
            {activeSection !== 'overview' && (
              <button
                type="button"
                onClick={handleBootVps}
                disabled={booting}
                className="px-3 py-1.5 bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <Power className="w-3.5 h-3.5" />
                <span>{booting ? 'Booting...' : 'Boot Node'}</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1400px] w-full mx-auto">
          {activeSection === 'overview' && (
            <OverviewView
              overview={overview}
              loading={overviewLoading}
              booting={booting}
              bootMessage={bootMessage}
              onBootVps={handleBootVps}
              onRefresh={() => loadOverview(true)}
              onRefreshLocation={handleRefreshLocation}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'proot' && <ProotView onNavigate={setActiveSection} />}
          {activeSection === 'terminal' && <TerminalView />}
          {activeSection === 'sshx' && <SshxView />}
          {activeSection === 'cloudflare' && <CloudflareView />}
          {activeSection === 'files' && <FileManagerView />}
          {activeSection === 'services' && <ServicesView />}
          {activeSection === 'monitor' && <MonitorView />}
          {activeSection === 'packages' && <PackagesDockerView />}
          {activeSection === 'security' && <SecurityCronView />}
          {activeSection === 'deploy' && <SelfHostView />}
        </main>
      </div>
    </div>
  );
}
