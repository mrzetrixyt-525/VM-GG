export type NavSection =
  | 'overview'
  | 'proot'
  | 'terminal'
  | 'sshx'
  | 'cloudflare'
  | 'files'
  | 'services'
  | 'monitor'
  | 'packages'
  | 'security'
  | 'deploy';

export interface ProotStatus {
  enabled: boolean;
  autoBoot: boolean;
  prootInstalled: boolean;
  debootstrapInstalled: boolean;
  rootfsReady: boolean;
  rootfsPath: string;
  rootfsSizeBytes: number;
  distro: string;
  arch: string;
  engine: 'chroot-native' | 'proot-userspace' | 'host-proot';
  bootState: 'stopped' | 'booting' | 'running' | 'installing' | 'error';
  pid: number | null;
  uptimeSeconds: number;
  startedAt: string | null;
  installProgress: string;
  aptFixed: boolean;
  logs: string[];
}

export interface AuthStatus {
  envConfigured: boolean;
  claimed: boolean;
  initialized: boolean;
  expectedUsername: string;
}

export interface NetworkInterfaceStat {
  name: string;
  address: string;
  mac: string;
  rxBytes: number;
  txBytes: number;
}

export interface VpsOverview {
  vps: {
    nodeId: string;
    hostname: string;
    osName: string;
    alwaysOnline: boolean;
    status: 'online' | 'booting';
    createdAt: string;
    lastBootAt: string;
    bootCount: number;
    lastBootDurationMs: number;
  };
  cpu: {
    usagePercent: number;
    cores: number;
    vendorId: string;
    modelName: string;
    mhz: number;
    loadavg: number[];
  };
  memory: {
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    freeBytes: number;
    buffersBytes: number;
    cachedBytes: number;
    swapTotalBytes: number;
    swapFreeBytes: number;
    usedPercent: number;
  };
  disk: {
    filesystem: string;
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    usedPercent: number;
    mountpoint: string;
  };
  network: {
    totalRxBytes: number;
    totalTxBytes: number;
    rxBytesPerSec: number;
    txBytesPerSec: number;
    interfaces: NetworkInterfaceStat[];
  };
  history: Array<{ ts: number; cpu: number; mem: number }>;
  hardware: {
    arch: string;
    kernel: string;
    platform: string;
    hostname: string;
    osPrettyName: string;
    osVersion: string;
    osCodename: string;
    cpuCores: number;
    vendorId: string;
    modelName: string;
    mhz: number;
    kvmDevicePresent: boolean;
    virtualizationFlags: string[];
    kvmMode: string;
    hasQemu: boolean;
    hasDockerBin: boolean;
    hasApt: boolean;
    hasCurl: boolean;
    hasPm2: boolean;
    hasUfw: boolean;
    hasCron: boolean;
    hasSs: boolean;
    hasProot?: boolean;
    hasCloudflared?: boolean;
    hasSshd?: boolean;
    systemdPid1: boolean;
  };
  location: {
    regionCode: string;
    city: string;
    region: string;
    country: string;
    timezone: string;
    ispOrOrg: string;
    ip: string;
    publicIpv4?: string | null;
    localIpv4?: string | null;
    source: string;
  };
  proot?: ProotStatus;
  uptimeSeconds: number;
  processUptimeSeconds: number;
  vpsRootDir: string;
  bootLogs: string[];
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: string;
  mode: string;
  archiveType: 'zip' | 'tar.gz' | 'tar' | null;
}

export interface ManagedUnit {
  name: string;
  description: string;
  execStart: string;
  workingDirectory: string;
  enabled: boolean;
  activeState: 'active' | 'inactive' | 'failed';
  subState: 'running' | 'dead' | 'exited';
  pid: number | null;
  startedAt: string | null;
  systemCore?: boolean;
}

export interface DpkgPackage {
  name: string;
  version: string;
  sizeKb: number;
  status: string;
}

export interface AptSearchItem {
  name: string;
  summary: string;
}

export interface DockerContainer {
  ID: string;
  Names: string;
  Image: string;
  State: string;
  Status: string;
  Ports: string;
}

export interface DockerStatus {
  available: boolean;
  binaryInstalled: boolean;
  reason?: string;
  containers: DockerContainer[];
  images: Array<{ Repository: string; Tag: string; ID: string; Size: string }>;
}

export interface SshxStatus {
  binaryInstalled: boolean;
  binaryPath: string | null;
  external: {
    running: boolean;
    pid: number | null;
    url: string | null;
    startedAt: string | null;
    logs: string[];
  };
  nativeSessions: Array<{
    id: string;
    label: string;
    createdAt: string;
    panes: number;
  }>;
}

export interface HostProcess {
  pid: number;
  ppid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  rssKb: number;
  stat: string;
  command: string;
}

export interface ListeningSocket {
  proto: string;
  state: string;
  localAddress: string;
  port: string;
  processInfo: string;
}

export interface Pm2Status {
  installed: boolean;
  error?: string;
  processes: Array<{
    pm_id: number;
    name: string;
    pid: number;
    status: string;
    cpu: number;
    memory: number;
    restarts: number;
    uptimeMs: number;
  }>;
}

export interface CronEntry {
  id: string;
  schedule: string;
  command: string;
  raw: string;
}

export interface FirewallStatus {
  installed: boolean;
  active: boolean;
  rawOutput: string;
  rules: Array<{ number: string; to: string; action: string; from: string }>;
}

export interface CloudflareStatus {
  binaryInstalled: boolean;
  binaryPath: string | null;
  version: string | null;
  running: boolean;
  mode: 'quick' | 'token';
  pid: number | null;
  publicUrl: string | null;
  customHostname: string | null;
  targetPort: number;
  protocol?: 'auto' | 'http2' | 'quic';
  autoStart: boolean;
  hasStoredToken: boolean;
  maskedToken: string | null;
  startedAt: string | null;
  lastError?: string | null;
  logs: string[];
}

export interface SshAuthorizedKeyInfo {
  index: number;
  type: string;
  fingerprint: string;
  comment: string;
  raw: string;
}

export interface SshServerStatus {
  installed: boolean;
  running: boolean;
  pid: number | null;
  port: number;
  passwordAuth: boolean;
  permitRootLogin: boolean;
  autoStart: boolean;
  publicIpv4: string | null;
  localIpv4: string | null;
  sshCommand: string;
  authorizedKeys: SshAuthorizedKeyInfo[];
  lastError: string | null;
}
