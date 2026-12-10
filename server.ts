import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import {
  changeAdminPassword,
  claimInitialAdmin,
  getAuthStatus,
  issueSessionToken,
  requireAuth,
  verifyCredentials,
  type SessionPayload,
} from './server/auth.ts';
import { createFilesRouter } from './server/files.ts';
import {
  controlPm2Process,
  getListeningSockets,
  getLiveProcesses,
  getPm2Status,
  installPm2Global,
  signalHostProcess,
} from './server/monitor.ts';
import {
  addCronJob,
  controlFirewall,
  getFirewallStatus,
  listCronJobs,
  removeCronJob,
} from './server/ops.ts';
import { ensureRuntimeDirectories, VPS_ROOT_DIR } from './server/paths.ts';
import {
  bootProotSystem,
  getProotStatus,
  initProotAutoSystem,
  installProotRuntimeAndRootfs,
  repairAptAndDpkg,
  setProotAutoBoot,
  stopProotSystem,
} from './server/proot.ts';
import {
  controlDockerContainer,
  controlService,
  createManagedService,
  ensureSystemdCliShims,
  getDockerStatus,
  getInstalledPackages,
  getJournalLogs,
  installAptPackage,
  listServices,
  searchAptPackages,
} from './server/services.ts';
import {
  createNativeSshxSession,
  getSshxStatus,
  installAndStartExternalSshx,
  stopExternalSshx,
} from './server/sshx.ts';
import {
  getHardwareAndKvmInfo,
  getRealCpuUsagePercent,
  getRealDiskInfo,
  getRealLocation,
  getRealMemoryInfo,
  getRealNetworkStats,
  loadOrInitVpsState,
  readBootLogs,
  recordTelemetrySample,
  runRealBootSequence,
} from './server/system.ts';
import {
  clearCloudflareToken,
  getCloudflareStatus,
  initCloudflareAutoStart,
  installCloudflaredBinary,
  startQuickTunnel,
  startTokenTunnel,
  stopCloudflareTunnel,
} from './server/cloudflare.ts';
import {
  createOrConfigureSsh,
  generateSshKeypair,
  getSshServerStatus,
  initSshAutoStart,
  removeAuthorizedKey,
  stopSshServer,
} from './server/ssh.ts';
import { setupTerminalWebSocket } from './server/terminal.ts';

dotenv.config();

async function startServer() {
  ensureRuntimeDirectories();
  ensureSystemdCliShims();
  loadOrInitVpsState();
  await initProotAutoSystem();
  await initSshAutoStart();
  await initCloudflareAutoStart();

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '4mb' }));

  // Auth endpoints
  app.get('/api/auth/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json(getAuthStatus());
  });

  app.post('/api/auth/claim', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    const result = claimInitialAdmin(username || 'root', password || '');
    if (!result.ok || !result.username) {
      res.status(result.alreadyConfigured ? 409 : 400).json({
        error: result.error || 'Unable to claim root credentials',
        alreadyConfigured: Boolean(result.alreadyConfigured),
      });
      return;
    }
    const token = issueSessionToken(result.username);
    res.json({ ok: true, username: result.username, token });
  });

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      res.status(400).json({ error: 'Username and password are required' });
      return;
    }
    const check = verifyCredentials(username, password);
    if (!check.ok || !check.username) {
      res.status(401).json({ error: 'Invalid root credentials' });
      return;
    }
    const token = issueSessionToken(check.username);
    res.json({ ok: true, username: check.username, token });
  });

  app.post('/api/auth/change-password', requireAuth, (req, res) => {
    const session = (req as express.Request & { rgSession?: SessionPayload }).rgSession;
    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    const result = changeAdminPassword(session?.username || 'root', currentPassword || '', newPassword || '');
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Unable to update password' });
      return;
    }
    res.json({ ok: true });
  });

  // Protected VPS telemetry & overview
  app.get('/api/vps/overview', requireAuth, async (_req, res) => {
    try {
      const [hardware, disk, location, proot] = await Promise.all([
        getHardwareAndKvmInfo(),
        getRealDiskInfo(),
        getRealLocation(),
        getProotStatus(),
      ]);
      const memory = getRealMemoryInfo();
      const cpuUsagePercent = getRealCpuUsagePercent();
      const network = getRealNetworkStats();
      const history = recordTelemetrySample(cpuUsagePercent, memory.usedPercent);
      const vpsState = loadOrInitVpsState();
      const bootLogs = readBootLogs(80);

      res.json({
        vps: vpsState,
        cpu: {
          usagePercent: cpuUsagePercent,
          cores: hardware.cpuCores,
          vendorId: hardware.vendorId,
          modelName: hardware.modelName,
          mhz: hardware.mhz,
          loadavg: os.loadavg(),
        },
        memory,
        disk,
        network,
        history,
        hardware,
        location,
        proot,
        uptimeSeconds: Math.floor(os.uptime()),
        processUptimeSeconds: Math.floor(process.uptime()),
        vpsRootDir: VPS_ROOT_DIR,
        bootLogs,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Telemetry error' });
    }
  });

  app.post('/api/vps/boot', requireAuth, async (_req, res) => {
    try {
      const result = await runRealBootSequence();
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Boot sequence failed' });
    }
  });

  app.post('/api/vps/location/refresh', requireAuth, async (_req, res) => {
    const location = await getRealLocation(true);
    res.json({ ok: true, location });
  });

  app.get('/api/vps/diagnostics', requireAuth, async (_req, res) => {
    try {
      const [hardware, disk, location, services, processes, sockets] = await Promise.all([
        getHardwareAndKvmInfo(),
        getRealDiskInfo(),
        getRealLocation(),
        listServices(),
        getLiveProcesses(''),
        getListeningSockets(),
      ]);
      res.json({
        generatedAt: new Date().toISOString(),
        vps: loadOrInitVpsState(),
        hardware,
        location,
        memory: getRealMemoryInfo(),
        disk,
        network: getRealNetworkStats(),
        services: services.units,
        topProcesses: processes.slice(0, 25),
        listeningSockets: sockets,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Diagnostic export failed' });
    }
  });

  // PRoot Debian 12 Subsystem
  app.get('/api/proot/status', requireAuth, async (_req, res) => {
    res.json(await getProotStatus());
  });

  app.post('/api/proot/install', requireAuth, async (_req, res) => {
    try {
      res.json(await installProotRuntimeAndRootfs());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PRoot install failed' });
    }
  });

  app.post('/api/proot/boot', requireAuth, async (_req, res) => {
    try {
      res.json(await bootProotSystem());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PRoot boot failed' });
    }
  });

  app.post('/api/proot/stop', requireAuth, async (_req, res) => {
    try {
      res.json(await stopProotSystem());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PRoot stop failed' });
    }
  });

  app.post('/api/proot/autoboot', requireAuth, async (req, res) => {
    const { enabled } = req.body as { enabled?: boolean };
    res.json(await setProotAutoBoot(Boolean(enabled)));
  });

  app.post('/api/proot/repair-apt', requireAuth, async (_req, res) => {
    try {
      res.json(await repairAptAndDpkg());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'APT repair failed' });
    }
  });

  // File Manager
  app.use('/api/files', requireAuth, createFilesRouter());

  // Systemd & Journalctl
  app.get('/api/services', requireAuth, async (_req, res) => {
    try {
      const data = await listServices();
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list services' });
    }
  });

  app.post('/api/services/create', requireAuth, async (req, res) => {
    try {
      const { name, description, execStart, workingDirectory } = req.body as {
        name?: string;
        description?: string;
        execStart?: string;
        workingDirectory?: string;
      };
      const unit = await createManagedService(name || '', description || '', execStart || '', workingDirectory);
      res.json({ ok: true, unit });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create service' });
    }
  });

  app.post('/api/services/:name/:action', requireAuth, async (req, res) => {
    try {
      const name = String(req.params.name);
      const action = String(req.params.action) as 'start' | 'stop' | 'restart' | 'enable' | 'disable' | 'delete';
      if (!['start', 'stop', 'restart', 'enable', 'disable', 'delete'].includes(action)) {
        res.status(400).json({ error: 'Invalid service action' });
        return;
      }
      const result = await controlService(name, action);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Service action failed' });
    }
  });

  app.get('/api/services/logs', requireAuth, async (req, res) => {
    try {
      const unit = typeof req.query.unit === 'string' ? req.query.unit : undefined;
      const lines = Number.parseInt(typeof req.query.lines === 'string' ? req.query.lines : '80', 10) || 80;
      const logs = await getJournalLogs(unit, Math.min(500, Math.max(10, lines)));
      res.json({ logs });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to load logs' });
    }
  });

  // Live Processes, Listening Ports & PM2
  app.get('/api/monitor/processes', requireAuth, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const processes = await getLiveProcesses(q);
      res.json({ processes });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to read processes' });
    }
  });

  app.post('/api/monitor/processes/:pid/signal', requireAuth, (req, res) => {
    try {
      const pid = Number.parseInt(String(req.params.pid), 10);
      const { signal } = req.body as { signal?: 'SIGTERM' | 'SIGKILL' };
      const sig = signal === 'SIGKILL' ? 'SIGKILL' : 'SIGTERM';
      res.json(signalHostProcess(pid, sig));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Signal failed' });
    }
  });

  app.get('/api/monitor/sockets', requireAuth, async (_req, res) => {
    const sockets = await getListeningSockets();
    res.json({ sockets });
  });

  app.get('/api/pm2/status', requireAuth, async (_req, res) => {
    res.json(await getPm2Status());
  });

  app.post('/api/pm2/install', requireAuth, async (_req, res) => {
    try {
      res.json(await installPm2Global());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'PM2 install failed' });
    }
  });

  app.post('/api/pm2/:target/:action', requireAuth, async (req, res) => {
    try {
      const target = String(req.params.target);
      const action = String(req.params.action) as 'start' | 'stop' | 'restart' | 'delete';
      if (!['start', 'stop', 'restart', 'delete'].includes(action)) {
        res.status(400).json({ error: 'Invalid PM2 action' });
        return;
      }
      res.json(await controlPm2Process(target, action));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'PM2 action failed' });
    }
  });

  // Cron & Firewall
  app.get('/api/ops/cron', requireAuth, async (_req, res) => {
    res.json(await listCronJobs());
  });

  app.post('/api/ops/cron', requireAuth, async (req, res) => {
    try {
      const { schedule, command } = req.body as { schedule?: string; command?: string };
      const entries = await addCronJob(schedule || '', command || '');
      res.json({ ok: true, entries });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save cron job' });
    }
  });

  app.delete('/api/ops/cron/:index', requireAuth, async (req, res) => {
    try {
      const idx = Number.parseInt(String(req.params.index), 10);
      const entries = await removeCronJob(idx);
      res.json({ ok: true, entries });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove cron job' });
    }
  });

  app.get('/api/ops/firewall', requireAuth, async (_req, res) => {
    res.json(await getFirewallStatus());
  });

  app.post('/api/ops/firewall', requireAuth, async (req, res) => {
    try {
      const { action, target } = req.body as {
        action?: 'allow' | 'deny' | 'delete' | 'enable' | 'disable';
        target?: string;
      };
      if (!action || !['allow', 'deny', 'delete', 'enable', 'disable'].includes(action)) {
        res.status(400).json({ error: 'Invalid firewall action' });
        return;
      }
      res.json(await controlFirewall(action, target));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Firewall update failed' });
    }
  });

  // APT Packages
  app.get('/api/packages/installed', requireAuth, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const data = await getInstalledPackages(q);
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to query dpkg' });
    }
  });

  app.get('/api/packages/search', requireAuth, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const results = await searchAptPackages(q);
      res.json({ results });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'APT search failed' });
    }
  });

  app.post('/api/packages/install', requireAuth, async (req, res) => {
    try {
      const { name } = req.body as { name?: string };
      const result = await installAptPackage(name || '');
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'APT install failed' });
    }
  });

  // Docker
  app.get('/api/docker/status', requireAuth, async (_req, res) => {
    const status = await getDockerStatus();
    res.json(status);
  });

  app.post('/api/docker/:id/:action', requireAuth, async (req, res) => {
    try {
      const id = String(req.params.id);
      const action = String(req.params.action) as 'start' | 'stop' | 'restart' | 'rm';
      if (!['start', 'stop', 'restart', 'rm'].includes(action)) {
        res.status(400).json({ error: 'Invalid Docker action' });
        return;
      }
      const result = await controlDockerContainer(id, action);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Docker action failed' });
    }
  });

  // SSHX
  app.get('/api/sshx/status', requireAuth, async (_req, res) => {
    res.json(await getSshxStatus());
  });

  app.post('/api/sshx/external/start', requireAuth, async (_req, res) => {
    try {
      const status = await installAndStartExternalSshx();
      res.json(status);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start sshx' });
    }
  });

  app.post('/api/sshx/external/stop', requireAuth, async (_req, res) => {
    res.json(await stopExternalSshx());
  });

  app.post('/api/sshx/native/create', requireAuth, (req, res) => {
    const { label } = req.body as { label?: string };
    const session = createNativeSshxSession(label);
    res.json({ ok: true, session });
  });

  // Cloudflare Tunnel (cloudflared)
  app.get('/api/cloudflare/status', requireAuth, async (_req, res) => {
    res.json(await getCloudflareStatus());
  });

  app.post('/api/cloudflare/install', requireAuth, async (_req, res) => {
    try {
      res.json(await installCloudflaredBinary());
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'cloudflared install failed' });
    }
  });

  app.post('/api/cloudflare/quick-start', requireAuth, async (req, res) => {
    try {
      const { targetPort, protocol } = req.body as { targetPort?: number; protocol?: 'auto' | 'http2' | 'quic' };
      res.json(await startQuickTunnel(targetPort, protocol));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start Cloudflare Quick Tunnel' });
    }
  });

  app.post('/api/cloudflare/token-start', requireAuth, async (req, res) => {
    try {
      const { token, customHostname, autoStart, protocol } = req.body as {
        token?: string;
        customHostname?: string;
        autoStart?: boolean;
        protocol?: 'auto' | 'http2' | 'quic';
      };
      res.json(await startTokenTunnel({ token, customHostname, autoStart, protocol }));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to start Cloudflare Named Tunnel' });
    }
  });

  app.post('/api/cloudflare/stop', requireAuth, async (_req, res) => {
    res.json(await stopCloudflareTunnel());
  });

  app.delete('/api/cloudflare/token', requireAuth, async (_req, res) => {
    res.json(await clearCloudflareToken());
  });

  // OpenSSH Server & Public IPv4 Access
  app.get('/api/ssh/status', requireAuth, async (_req, res) => {
    res.json(await getSshServerStatus());
  });

  app.post('/api/ssh/create', requireAuth, async (req, res) => {
    try {
      const { port, rootPassword, publicKey, passwordAuth, autoStart } = req.body as {
        port?: number;
        rootPassword?: string;
        publicKey?: string;
        passwordAuth?: boolean;
        autoStart?: boolean;
      };
      res.json(await createOrConfigureSsh({ port, rootPassword, publicKey, passwordAuth, autoStart }));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to configure SSH server' });
    }
  });

  app.post('/api/ssh/stop', requireAuth, async (_req, res) => {
    res.json(await stopSshServer());
  });

  app.post('/api/ssh/keygen', requireAuth, async (req, res) => {
    try {
      const { label } = req.body as { label?: string };
      res.json(await generateSshKeypair(label));
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'SSH keygen failed' });
    }
  });

  app.delete('/api/ssh/keys/:index', requireAuth, async (req, res) => {
    try {
      const idx = Number.parseInt(String(req.params.index), 10);
      res.json(await removeAuthorizedKey(idx));
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove SSH key' });
    }
  });

  // Serve real setupvm.sh from project root
  app.get('/api/vps/install-script', requireAuth, (_req, res) => {
    const setupPath = path.resolve(process.cwd(), 'setupvm.sh');
    if (fs.existsSync(setupPath)) {
      res.type('text/plain').send(fs.readFileSync(setupPath, 'utf8'));
      return;
    }
    res.status(404).type('text/plain').send('# setupvm.sh not found');
  });

  // Vite dev middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const server = http.createServer(app);
  setupTerminalWebSocket(server);

  server.listen(port, '0.0.0.0', () => {
    console.log(`RGNODES™ control plane listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
