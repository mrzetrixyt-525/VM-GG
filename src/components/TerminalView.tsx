import { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Eraser,
  RotateCw,
  Terminal as TerminalIcon,
} from 'lucide-react';
import { getAuthToken } from '../services/api';
import { encodeTerminalKey, type ModifierState } from '../utils/vpsLogic';

interface TerminalViewProps {
  compact?: boolean;
  paneTitle?: string;
}

const QUICK_COMMANDS = [
  { label: 'uname', cmd: 'uname -a && cat /etc/os-release | head -n 3\r' },
  { label: 'systemctl', cmd: 'systemctl list-units\r' },
  { label: 'journalctl', cmd: 'journalctl -n 20\r' },
  { label: 'free / df', cmd: 'free -m && df -h /\r' },
  { label: 'apt list', cmd: 'dpkg-query -W | head -n 15\r' },
];

export function TerminalView({ compact = false, paneTitle }: TerminalViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [connected, setConnected] = useState(false);
  const [mods, setMods] = useState<ModifierState>({ ctrl: false, shift: false, alt: false });
  const modsRef = useRef<ModifierState>(mods);
  modsRef.current = mods;

  const [reconnectTick, setReconnectTick] = useState(0);

  const sendRaw = (data: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'input', data }));
    }
    termRef.current?.focus();
  };

  const handleShortcutKey = (keyName: string) => {
    const encoded = encodeTerminalKey(keyName, modsRef.current);
    sendRaw(encoded);
    if (modsRef.current.ctrl || modsRef.current.shift || modsRef.current.alt) {
      setMods({ ctrl: false, shift: false, alt: false });
    }
  };

  useEffect(() => {
    const el = containerRef.current;
    const token = getAuthToken();
    if (!el || !token) return;

    const term = new XTerm({
      cursorBlink: true,
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace",
      fontSize: compact ? 12 : 13,
      lineHeight: 1.35,
      theme: {
        background: '#050507',
        foreground: '#F4F4F5',
        cursor: '#FACC15',
        selectionBackground: 'rgba(250, 204, 21, 0.25)',
        black: '#18181B',
        red: '#EF4444',
        green: '#10B981',
        yellow: '#FACC15',
        blue: '#F59E0B',
        magenta: '#FB923C',
        cyan: '#FBBF24',
        white: '#F4F4F5',
      },
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    fit.fit();

    termRef.current = term;
    fitRef.current = fit;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/terminal?token=${encodeURIComponent(token)}&cols=${term.cols}&rows=${term.rows}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      term.focus();
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as { type: string; data?: string; code?: number };
        if (msg.type === 'output' && typeof msg.data === 'string') {
          term.write(msg.data);
        } else if (msg.type === 'exit') {
          term.writeln(`\r\n[PTY exited with code ${msg.code ?? 0}]`);
          setConnected(false);
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = () => {
      setConnected(false);
    };

    const dataDisposable = term.onData((rawData) => {
      const activeMods = modsRef.current;
      let out = rawData;
      if (activeMods.ctrl || activeMods.shift || activeMods.alt) {
        out = encodeTerminalKey(rawData, activeMods);
        setMods({ ctrl: false, shift: false, alt: false });
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data: out }));
      }
    });

    const resizeObs = new ResizeObserver(() => {
      try {
        fit.fit();
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
        }
      } catch {
        // ignore resize before layout ready
      }
    });
    resizeObs.observe(el);

    return () => {
      resizeObs.disconnect();
      dataDisposable.dispose();
      ws.close();
      term.dispose();
      wsRef.current = null;
      termRef.current = null;
    };
  }, [reconnectTick, compact]);

  return (
    <div className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl overflow-hidden flex flex-col">
      {/* Terminal Header */}
      <div className="px-4 py-2.5 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 bg-[#09090D]">
        <div className="flex items-center gap-2 text-xs">
          <TerminalIcon className="w-4 h-4 text-amber-400" />
          <span className="font-semibold text-zinc-100">
            {paneTitle || 'root@rgnode-debian12'}
          </span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span className={connected ? 'text-emerald-400' : 'text-amber-400'}>
            {connected ? 'Live PTY' : 'Disconnected'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {!compact &&
            QUICK_COMMANDS.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => sendRaw(q.cmd)}
                className="hidden md:inline-flex px-2.5 py-1 text-[11px] font-mono bg-[#141319] hover:bg-zinc-800 border border-zinc-800 hover:border-amber-500/40 text-zinc-300 hover:text-amber-300 rounded-md cursor-pointer whitespace-nowrap shrink-0"
              >
                {q.label}
              </button>
            ))}

          <button
            type="button"
            onClick={() => termRef.current?.clear()}
            aria-label="Clear terminal screen"
            className="px-2.5 py-1 text-xs bg-[#141319] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Eraser className="w-3 h-3" />
            <span>Clear</span>
          </button>

          <button
            type="button"
            onClick={() => setReconnectTick((t) => t + 1)}
            aria-label="Reconnect terminal"
            className="px-2.5 py-1 text-xs bg-[#141319] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Real XTerm PTY Canvas */}
      <div
        ref={containerRef}
        data-testid="terminal-viewport"
        onClick={() => termRef.current?.focus()}
        className={`${compact ? 'h-72' : 'h-[460px]'} w-full bg-[#050507] p-2 cursor-text`}
      />

      {/* Modifier & Virtual Control Key Toolbar (Ctrl, Shift, Alt, Tab, Esc, Ctrl+C, Arrows) */}
      <div className="px-3 py-2 border-t border-zinc-800/80 bg-[#09090D] flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={mods.ctrl}
          onClick={() => {
            setMods((m) => ({ ...m, ctrl: !m.ctrl }));
            termRef.current?.focus();
          }}
          className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            mods.ctrl
              ? 'bg-amber-400 border-yellow-300 text-zinc-950'
              : 'bg-[#141319] border-zinc-800 text-zinc-200 hover:bg-zinc-800 hover:border-amber-500/40'
          }`}
        >
          Ctrl
        </button>

        <button
          type="button"
          aria-pressed={mods.shift}
          onClick={() => {
            setMods((m) => ({ ...m, shift: !m.shift }));
            termRef.current?.focus();
          }}
          className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            mods.shift
              ? 'bg-amber-400 border-yellow-300 text-zinc-950'
              : 'bg-[#141319] border-zinc-800 text-zinc-200 hover:bg-zinc-800 hover:border-amber-500/40'
          }`}
        >
          Shift
        </button>

        <button
          type="button"
          aria-pressed={mods.alt}
          onClick={() => {
            setMods((m) => ({ ...m, alt: !m.alt }));
            termRef.current?.focus();
          }}
          className={`px-3 py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            mods.alt
              ? 'bg-amber-400 border-yellow-300 text-zinc-950'
              : 'bg-[#141319] border-zinc-800 text-zinc-200 hover:bg-zinc-800 hover:border-amber-500/40'
          }`}
        >
          Alt
        </button>

        <span className="h-4 w-px bg-zinc-800 mx-0.5" aria-hidden="true" />

        {(['Tab', 'Esc', 'Ctrl+C', 'Ctrl+D', 'Ctrl+L', 'Ctrl+Z'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => handleShortcutKey(k)}
            className="px-2.5 py-1.5 text-xs font-mono bg-[#141319] hover:bg-zinc-800 border border-zinc-800 hover:border-amber-500/40 text-zinc-200 hover:text-amber-300 rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            {k}
          </button>
        ))}

        <span className="h-4 w-px bg-zinc-800 mx-0.5" aria-hidden="true" />

        <button
          type="button"
          aria-label="Arrow Up"
          onClick={() => handleShortcutKey('ArrowUp')}
          className="p-1.5 bg-[#141319] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 hover:text-amber-300 rounded-md cursor-pointer"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Arrow Down"
          onClick={() => handleShortcutKey('ArrowDown')}
          className="p-1.5 bg-[#141319] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 hover:text-amber-300 rounded-md cursor-pointer"
        >
          <ArrowDown className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Arrow Left"
          onClick={() => handleShortcutKey('ArrowLeft')}
          className="p-1.5 bg-[#141319] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 hover:text-amber-300 rounded-md cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          aria-label="Arrow Right"
          onClick={() => handleShortcutKey('ArrowRight')}
          className="p-1.5 bg-[#141319] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 hover:text-amber-300 rounded-md cursor-pointer"
        >
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
