export interface LocalStorageInput {
  localTotalBytes: number;
  localUsedBytes: number;
  localFreeBytes: number;
}

export interface ModifierState {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const value = bytes / Math.pow(k, i);
  return `${value.toFixed(i === 0 ? 0 : dm)} ${sizes[i]}`;
}

export function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  return `${formatBytes(bytesPerSec, 1)}/s`;
}

export function formatUptime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0m';
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function normalizePosixSegments(inputPath: string): string {
  const isAbs = inputPath.startsWith('/');
  const parts = inputPath.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop();
      } else if (!isAbs) {
        stack.push('..');
      }
    } else {
      stack.push(part);
    }
  }
  return (isAbs ? '/' : '') + stack.join('/');
}

/**
 * Confines a requested relative or sub-path strictly inside baseDir.
 * Throws an Error if path traversal outside baseDir is attempted.
 */
export function resolveConfinedPath(baseDir: string, requestedPath = ''): string {
  const normalizedBase = normalizePosixSegments(baseDir.replace(/\\/g, '/'));
  const cleaned = requestedPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = cleaned ? normalizePosixSegments(`${normalizedBase}/${cleaned}`) : normalizedBase;

  if (resolved !== normalizedBase && !resolved.startsWith(`${normalizedBase === '/' ? '' : normalizedBase}/`)) {
    throw new Error('Access denied: path escapes confined root directory');
  }
  return resolved;
}

export type SupportedArchiveType = 'zip' | 'tar.gz' | 'tar' | null;

export function detectArchiveType(filename: string): SupportedArchiveType {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.zip')) return 'zip';
  if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) return 'tar.gz';
  if (lower.endsWith('.tar')) return 'tar';
  return null;
}

export function isValidDebianPackageName(name: string): boolean {
  return /^[a-z0-9][a-z0-9+.-]{0,127}$/.test(name.trim());
}

export function isValidServiceName(name: string): boolean {
  return /^[a-zA-Z0-9_.@-]{1,64}$/.test(name.trim());
}

export function isValidOctalMode(mode: string): boolean {
  return /^[0-7]{3,4}$/.test(mode.trim());
}

export function isValidCronSchedule(schedule: string): boolean {
  const clean = schedule.trim();
  if (/^@(reboot|yearly|annually|monthly|weekly|daily|midnight|hourly)$/.test(clean)) {
    return true;
  }
  const fields = clean.split(/\s+/);
  if (fields.length !== 5) return false;
  return fields.every((f) => /^[0-9*,/-]+$/.test(f));
}

export function isValidFirewallPort(spec: string): boolean {
  const m = /^(\d{1,5})(\/(tcp|udp))?$/.exec(spec.trim());
  if (!m) return false;
  const port = Number.parseInt(m[1], 10);
  return port >= 1 && port <= 65535;
}

export function computeLocalStorageMetrics(input: LocalStorageInput) {
  const totalBytes = Math.max(0, input.localTotalBytes);
  const usedBytes = Math.max(0, Math.min(input.localUsedBytes, totalBytes));
  const freeBytes = Math.max(0, input.localFreeBytes);
  const usedPercent = totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;

  return {
    totalBytes,
    usedBytes,
    freeBytes,
    usedPercent,
  };
}

/**
 * Encodes terminal input with active virtual modifier keys (Ctrl, Alt, Shift)
 * or named special keys into real VT100/ANSI control sequences.
 */
export function encodeTerminalKey(key: string, modifiers: ModifierState = { ctrl: false, shift: false, alt: false }): string {
  const specialMap: Record<string, string> = {
    Tab: modifiers.shift ? '\x1b[Z' : '\t',
    Escape: '\x1b',
    Esc: '\x1b',
    Enter: '\r',
    Backspace: '\x7f',
    ArrowUp: '\x1b[A',
    ArrowDown: '\x1b[B',
    ArrowRight: '\x1b[C',
    ArrowLeft: '\x1b[D',
    Home: '\x1b[H',
    End: '\x1b[F',
    Delete: '\x1b[3~',
    'Ctrl+C': '\x03',
    'Ctrl+D': '\x04',
    'Ctrl+L': '\x0c',
    'Ctrl+Z': '\x1a',
    'Ctrl+A': '\x01',
    'Ctrl+E': '\x05',
    'Ctrl+R': '\x12',
    'Ctrl+U': '\x15',
  };

  if (key in specialMap) {
    return specialMap[key];
  }

  let output = key;

  if (modifiers.shift && key.length === 1) {
    output = key.toUpperCase();
  }

  if (modifiers.ctrl && key.length === 1) {
    const upper = key.toUpperCase();
    const code = upper.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      output = String.fromCharCode(code - 64);
    } else if (key === '[') {
      output = '\x1b';
    }
  }

  if (modifiers.alt && output.length > 0) {
    output = `\x1b${output}`;
  }

  return output;
}

export function extractCloudflareToken(rawInput: string): string {
  let trimmed = rawInput.trim();
  if (!trimmed) return '';

  // Strip balanced surrounding quotes only
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed) return '';

  // Handle pasted full commands like:
  // "sudo cloudflared service install <TOKEN>"
  // "cloudflared tunnel run --token <TOKEN>"
  // "TUNNEL_TOKEN=<TOKEN>"
  const tokenFlagMatch = /(?:--token(?:=|\s+)|TUNNEL_TOKEN=|service\s+install\s+)['"]?([A-Za-z0-9+/=_.-]{16,8192})['"]?/i.exec(trimmed);
  if (tokenFlagMatch?.[1]) {
    return tokenFlagMatch[1].trim();
  }

  // Handle single token with accidental whitespace/newlines from copy-paste
  if (!trimmed.includes(' ') && !trimmed.includes('\t')) {
    return trimmed.replace(/[\r\n]/g, '').replace(/^['"]+|['"]+$/g, '');
  }

  // Last fallback: if multi-word command without --token/install, look for a long base64/JWT-like token
  const parts = trimmed.split(/\s+/).map((p) => p.replace(/^['"]+|['"]+$/g, ''));
  const candidate = parts.find((p) => /^[A-Za-z0-9+/=_.-]{32,8192}$/.test(p) && !p.startsWith('http'));
  return candidate || trimmed;
}

export function isValidCloudflareToken(rawInput: string): boolean {
  const clean = extractCloudflareToken(rawInput);
  return /^[A-Za-z0-9+/=_.-]{16,8192}$/.test(clean);
}

export function extractTryCloudflareUrl(text: string): string | null {
  const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(text);
  return m ? m[0] : null;
}

export function isValidSshPublicKey(key: string): boolean {
  const clean = key.trim();
  return /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp256|ecdsa-sha2-nistp384|ecdsa-sha2-nistp521|sk-ssh-ed25519@openssh\.com)\s+[A-Za-z0-9+/=]{20,}(\s+[^\r\n]*)?$/.test(
    clean,
  );
}

export function isValidPortNumber(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}


