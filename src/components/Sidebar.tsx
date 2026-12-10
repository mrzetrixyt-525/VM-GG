import { useState, useRef, useEffect } from 'react';
import {
  Activity,
  Box,
  Cloud,
  Cpu,
  FolderOpen,
  Layers,
  LogOut,
  MoreVertical,
  Power,
  Rocket,
  Server,
  Share2,
  Shield,
  Terminal,
  X,
} from 'lucide-react';
import type { NavSection, VpsOverview } from '../types/vps';
import { RgLogo } from './RgLogo';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  onRebootVps: () => void;
  onLogout: () => void;
  overview: VpsOverview | null;
  username: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; shortDesc: string; icon: typeof Server }> = [
  { id: 'overview', label: 'Node Overview', shortDesc: 'Auto-Detect · Specs', icon: Cpu },
  { id: 'proot', label: 'PRoot System', shortDesc: 'Debian 12 · AutoBoot', icon: Layers },
  { id: 'terminal', label: 'Root Terminal', shortDesc: 'Debian 12 PTY', icon: Terminal },
  { id: 'sshx', label: 'SSH & SSHX', shortDesc: 'OpenSSH · sshx.io', icon: Share2 },
  { id: 'cloudflare', label: 'Cloudflare Tunnel', shortDesc: 'cloudflared · HTTPS', icon: Cloud },
  { id: 'files', label: 'File Manager', shortDesc: 'Upload · Zip · chmod', icon: FolderOpen },
  { id: 'services', label: 'Systemd & Logs', shortDesc: 'systemctl · journal', icon: Server },
  { id: 'monitor', label: 'Processes & PM2', shortDesc: 'ps · Ports · PM2', icon: Activity },
  { id: 'packages', label: 'APT & Docker', shortDesc: 'dpkg · Containers', icon: Box },
  { id: 'security', label: 'Firewall & Cron', shortDesc: 'UFW · Cron · Auth', icon: Shield },
  { id: 'deploy', label: 'Self-Host VPS', shortDesc: 'setupvm.sh · 24/7', icon: Rocket },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  onRebootVps,
  onLogout,
  overview,
  username,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [dotMenuOpen, setDotMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setDotMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleSelect = (sec: NavSection) => {
    onSelectSection(sec);
    setDotMenuOpen(false);
    onCloseMobile();
  };

  const sidebarBody = (
    <div className="flex flex-col h-full bg-[#09090D] border-r border-zinc-800/80 w-64 select-none">
      {/* Brand + 3-Dot Quick Action Menu */}
      <div className="px-4 py-4 border-b border-zinc-800/80 flex items-center justify-between gap-2 relative" ref={menuRef}>
        <div className="flex items-center gap-2.5 min-w-0">
          <RgLogo size="sm" />
          <span className="text-base font-bold tracking-tight bg-gradient-to-r from-yellow-300 via-amber-400 to-orange-500 bg-clip-text text-transparent whitespace-nowrap truncate">
            RGNODES™
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setDotMenuOpen((v) => !v)}
            aria-label="Open quick actions menu"
            aria-expanded={dotMenuOpen}
            className="w-9 h-9 rounded-lg border border-zinc-800 bg-[#0E0E13] hover:bg-zinc-800/80 text-zinc-300 hover:text-amber-300 flex items-center justify-center transition-colors cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation drawer"
            className="lg:hidden w-9 h-9 rounded-lg border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {dotMenuOpen && (
          <div
            role="menu"
            aria-label="Node quick options"
            className="absolute left-3 right-3 top-14 z-50 bg-[#121116] border border-amber-500/30 rounded-xl p-1.5 shadow-2xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('proot')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>PRoot System</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('files')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-yellow-400" />
              <span>File Manager</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('sshx')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>SSH &amp; SSHX</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('cloudflare')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5 text-amber-400" />
              <span>Cloudflare Tunnel</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('terminal')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5 text-amber-400" />
              <span>Root Terminal</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('services')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Server className="w-3.5 h-3.5 text-orange-400" />
              <span>Systemd &amp; Journalctl</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('monitor')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Processes &amp; PM2</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('security')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              <span>Firewall &amp; Cron</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleSelect('deploy')}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-amber-500/10 rounded-lg text-left cursor-pointer"
            >
              <Rocket className="w-3.5 h-3.5 text-orange-400" />
              <span>Run setupvm.sh Installer</span>
            </button>
            <div className="my-1 border-t border-zinc-800" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setDotMenuOpen(false);
                onRebootVps();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-amber-950/40 rounded-lg text-left cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" />
              <span>Reboot Debian 12 VPS</span>
            </button>
          </div>
        )}
      </div>

      {/* Single VPS Node Summary */}
      <div className="px-4 py-3 border-b border-zinc-800/80">
        <div className="text-xs font-medium text-zinc-200 truncate">
          {overview?.vps.nodeId || 'rg-debian12-node-01'}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
          <span>Online 24/7</span>
          <span aria-hidden="true">·</span>
          <span>Debian {overview?.hardware.osVersion || '12'}</span>
        </div>
        {overview?.location && (
          <div className="mt-1 text-xs text-zinc-500 truncate">
            {overview.location.city}, {overview.location.country} · {overview.location.regionCode}
          </div>
        )}
      </div>

      {/* Main Navigation */}
      <nav aria-label="Primary VPS Navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-amber-500/12 text-amber-300 border border-amber-500/35'
                  : 'text-zinc-300 hover:bg-zinc-800/60 hover:text-zinc-100 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : 'text-zinc-400'}`} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium leading-tight whitespace-nowrap truncate">
                  {item.label}
                </div>
                <div className="text-[11px] text-zinc-500 leading-tight mt-0.5 whitespace-nowrap truncate">
                  {item.shortDesc}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="px-4 py-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-zinc-200 truncate">{username}@rgnode</div>
          <div className="text-[11px] text-amber-400/75">Root Session</div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          aria-label="Sign out"
          className="px-2.5 py-1.5 rounded-lg border border-zinc-800 hover:border-amber-500/40 text-xs text-zinc-300 hover:text-amber-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Exit</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">{sidebarBody}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full">{sidebarBody}</aside>
        </div>
      )}
    </>
  );
}
