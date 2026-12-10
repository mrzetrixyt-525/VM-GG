import type {
  AptSearchItem,
  AuthStatus,
  CloudflareStatus,
  CronEntry,
  DockerStatus,
  DpkgPackage,
  FileEntry,
  FirewallStatus,
  HostProcess,
  ListeningSocket,
  ManagedUnit,
  Pm2Status,
  ProotStatus,
  SshServerStatus,
  SshxStatus,
  VpsOverview,
} from '../types/vps';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as { error?: string };
      if (data.error) errMsg = data.error;
    } else {
      const txt = await res.text();
      if (txt) errMsg = txt;
    }
    throw new Error(errMsg);
  }
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export const api = {
  getAuthStatus: () => apiFetch<AuthStatus>('/api/auth/status'),

  claimRoot: (username: string, password: string) =>
    apiFetch<{ ok: boolean; username: string; token: string }>('/api/auth/claim', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  login: (username: string, password: string) =>
    apiFetch<{ ok: boolean; username: string; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  getOverview: () => apiFetch<VpsOverview>('/api/vps/overview'),

  bootVps: () => apiFetch<{ ok: boolean; steps: string[] }>('/api/vps/boot', { method: 'POST' }),

  refreshLocation: () =>
    apiFetch<{ ok: boolean; location: VpsOverview['location'] }>('/api/vps/location/refresh', { method: 'POST' }),

  getDiagnostics: () => apiFetch<Record<string, unknown>>('/api/vps/diagnostics'),

  getProotStatus: () => apiFetch<ProotStatus>('/api/proot/status'),

  installProot: () => apiFetch<ProotStatus>('/api/proot/install', { method: 'POST' }),

  bootProot: () => apiFetch<ProotStatus>('/api/proot/boot', { method: 'POST' }),

  stopProot: () => apiFetch<ProotStatus>('/api/proot/stop', { method: 'POST' }),

  setProotAutoBoot: (enabled: boolean) =>
    apiFetch<ProotStatus>('/api/proot/autoboot', {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  repairApt: () => apiFetch<{ ok: boolean; output: string }>('/api/proot/repair-apt', { method: 'POST' }),

  listFiles: (relPath = '') =>
    apiFetch<{ rootDir: string; currentPath: string; items: FileEntry[] }>(
      `/api/files/list?path=${encodeURIComponent(relPath)}`,
    ),

  readFile: (relPath: string) =>
    apiFetch<{ path: string; content: string; size: number }>(
      `/api/files/read?path=${encodeURIComponent(relPath)}`,
    ),

  writeFile: (relPath: string, content: string) =>
    apiFetch<{ ok: boolean; path: string }>('/api/files/write', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, content }),
    }),

  mkdir: (relPath: string) =>
    apiFetch<{ ok: boolean; path: string }>('/api/files/mkdir', {
      method: 'POST',
      body: JSON.stringify({ path: relPath }),
    }),

  uploadFiles: (relPath: string, files: FileList | File[]) => {
    const form = new FormData();
    Array.from(files).forEach((f) => form.append('files', f));
    return apiFetch<{ ok: boolean; count: number }>(`/api/files/upload?path=${encodeURIComponent(relPath)}`, {
      method: 'POST',
      body: form,
    });
  },

  extractArchive: (relPath: string, destination?: string) =>
    apiFetch<{ ok: boolean; destination: string }>('/api/files/extract', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, destination }),
    }),

  compressToZip: (relPath: string) =>
    apiFetch<{ ok: boolean; archivePath: string }>('/api/files/compress', {
      method: 'POST',
      body: JSON.stringify({ path: relPath }),
    }),

  chmodFile: (relPath: string, mode: string) =>
    apiFetch<{ ok: boolean }>('/api/files/chmod', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, mode }),
    }),

  renameFile: (from: string, to: string) =>
    apiFetch<{ ok: boolean }>('/api/files/rename', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    }),

  deleteFile: (relPath: string) =>
    apiFetch<{ ok: boolean }>(`/api/files/delete?path=${encodeURIComponent(relPath)}`, {
      method: 'DELETE',
    }),

  downloadFileBlob: async (relPath: string) => {
    const headers = new Headers();
    if (memoryAuthToken) headers.set('Authorization', `Bearer ${memoryAuthToken}`);
    const res = await fetch(`/api/files/download?path=${encodeURIComponent(relPath)}`, { headers });
    if (!res.ok) throw new Error('Download failed');
    return res.blob();
  },

  listServices: () => apiFetch<{ systemdNative: boolean; units: ManagedUnit[] }>('/api/services'),

  createService: (payload: { name: string; description: string; execStart: string; workingDirectory?: string }) =>
    apiFetch<{ ok: boolean; unit: ManagedUnit }>('/api/services/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  controlService: (name: string, action: 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'delete') =>
    apiFetch<{ ok: boolean; output: string }>(`/api/services/${encodeURIComponent(name)}/${action}`, {
      method: 'POST',
    }),

  getServiceLogs: (unit?: string, lines = 100) => {
    const qs = new URLSearchParams({ lines: String(lines) });
    if (unit) qs.set('unit', unit);
    return apiFetch<{ logs: string[] }>(`/api/services/logs?${qs.toString()}`);
  },

  getProcesses: (q = '') =>
    apiFetch<{ processes: HostProcess[] }>(`/api/monitor/processes?q=${encodeURIComponent(q)}`),

  signalProcess: (pid: number, signal: 'SIGTERM' | 'SIGKILL') =>
    apiFetch<{ ok: boolean; pid: number; signal: string }>(`/api/monitor/processes/${pid}/signal`, {
      method: 'POST',
      body: JSON.stringify({ signal }),
    }),

  getSockets: () => apiFetch<{ sockets: ListeningSocket[] }>('/api/monitor/sockets'),

  getPm2Status: () => apiFetch<Pm2Status>('/api/pm2/status'),

  installPm2: () => apiFetch<{ ok: boolean; output: string }>('/api/pm2/install', { method: 'POST' }),

  controlPm2: (target: string, action: 'start' | 'stop' | 'restart' | 'delete') =>
    apiFetch<{ ok: boolean; output: string }>(`/api/pm2/${encodeURIComponent(target)}/${action}`, {
      method: 'POST',
    }),

  listCron: () => apiFetch<{ nativeCrontab: boolean; entries: CronEntry[] }>('/api/ops/cron'),

  addCron: (schedule: string, command: string) =>
    apiFetch<{ ok: boolean; entries: CronEntry[] }>('/api/ops/cron', {
      method: 'POST',
      body: JSON.stringify({ schedule, command }),
    }),

  removeCron: (index: number) =>
    apiFetch<{ ok: boolean; entries: CronEntry[] }>(`/api/ops/cron/${index}`, { method: 'DELETE' }),

  getFirewall: () => apiFetch<FirewallStatus>('/api/ops/firewall'),

  controlFirewall: (action: 'allow' | 'deny' | 'delete' | 'enable' | 'disable', target?: string) =>
    apiFetch<{ ok: boolean; output: string }>('/api/ops/firewall', {
      method: 'POST',
      body: JSON.stringify({ action, target }),
    }),

  getInstalledPackages: (q = '') =>
    apiFetch<{ totalCount: number; packages: DpkgPackage[] }>(
      `/api/packages/installed?q=${encodeURIComponent(q)}`,
    ),

  searchAptPackages: (q: string) =>
    apiFetch<{ results: AptSearchItem[] }>(`/api/packages/search?q=${encodeURIComponent(q)}`),

  installAptPackage: (name: string) =>
    apiFetch<{ ok: boolean; output: string }>('/api/packages/install', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  getDockerStatus: () => apiFetch<DockerStatus>('/api/docker/status'),

  controlDockerContainer: (id: string, action: 'start' | 'stop' | 'restart' | 'rm') =>
    apiFetch<{ ok: boolean; output: string }>(`/api/docker/${encodeURIComponent(id)}/${action}`, {
      method: 'POST',
    }),

  getSshxStatus: () => apiFetch<SshxStatus>('/api/sshx/status'),

  startExternalSshx: () => apiFetch<SshxStatus>('/api/sshx/external/start', { method: 'POST' }),

  stopExternalSshx: () => apiFetch<SshxStatus>('/api/sshx/external/stop', { method: 'POST' }),

  createNativeSshx: (label?: string) =>
    apiFetch<{ ok: boolean; session: SshxStatus['nativeSessions'][number] }>('/api/sshx/native/create', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  getCloudflareStatus: () => apiFetch<CloudflareStatus>('/api/cloudflare/status'),

  installCloudflared: () => apiFetch<CloudflareStatus>('/api/cloudflare/install', { method: 'POST' }),

  startCloudflareQuick: (targetPort: number, protocol: 'auto' | 'http2' | 'quic' = 'http2') =>
    apiFetch<CloudflareStatus>('/api/cloudflare/quick-start', {
      method: 'POST',
      body: JSON.stringify({ targetPort, protocol }),
    }),

  startCloudflareToken: (payload: {
    token?: string;
    customHostname?: string;
    autoStart?: boolean;
    protocol?: 'auto' | 'http2' | 'quic';
  }) =>
    apiFetch<CloudflareStatus>('/api/cloudflare/token-start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  stopCloudflareTunnel: () => apiFetch<CloudflareStatus>('/api/cloudflare/stop', { method: 'POST' }),

  clearCloudflareToken: () => apiFetch<CloudflareStatus>('/api/cloudflare/token', { method: 'DELETE' }),

  getSshStatus: () => apiFetch<SshServerStatus>('/api/ssh/status'),

  createSsh: (payload: {
    port?: number;
    rootPassword?: string;
    publicKey?: string;
    passwordAuth?: boolean;
    autoStart?: boolean;
  }) =>
    apiFetch<SshServerStatus>('/api/ssh/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  stopSsh: () => apiFetch<SshServerStatus>('/api/ssh/stop', { method: 'POST' }),

  generateSshKey: (label?: string) =>
    apiFetch<{ publicKey: string; privateKey: string; status: SshServerStatus }>('/api/ssh/keygen', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  removeSshKey: (index: number) =>
    apiFetch<SshServerStatus>(`/api/ssh/keys/${index}`, {
      method: 'DELETE',
    }),

  getInstallScript: () => apiFetch<string>('/api/vps/install-script'),
};
