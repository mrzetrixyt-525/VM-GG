import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const LOGS_DIR = path.join(DATA_DIR, 'logs');
export const BIN_DIR = path.resolve(process.cwd(), '.rgnodes', 'bin');
export const VPS_ROOT_DIR = process.env.RGNODES_ROOT_DIR
  ? path.resolve(process.env.RGNODES_ROOT_DIR)
  : path.resolve(process.cwd(), 'vps-root');

export function ensureRuntimeDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(LOGS_DIR, { recursive: true });
  fs.mkdirSync(BIN_DIR, { recursive: true });

  const isFirstRunVpsRoot = !fs.existsSync(VPS_ROOT_DIR);
  fs.mkdirSync(VPS_ROOT_DIR, { recursive: true });

  if (isFirstRunVpsRoot) {
    fs.mkdirSync(path.join(VPS_ROOT_DIR, 'projects'), { recursive: true });
    fs.mkdirSync(path.join(VPS_ROOT_DIR, 'backups'), { recursive: true });
    fs.mkdirSync(path.join(VPS_ROOT_DIR, 'scripts'), { recursive: true });

    const welcomePath = path.join(VPS_ROOT_DIR, 'README.txt');
    if (!fs.existsSync(welcomePath)) {
      fs.writeFileSync(
        welcomePath,
        [
          'RGNODES™ Debian 12 (Bookworm) Persistent Root Workspace',
          '=======================================================',
          'All files stored in this directory persist across reboots and restarts.',
          'Use the File Manager or Root Terminal to manage files, archives, and services.',
          '',
        ].join('\n'),
        'utf8',
      );
    }
  }
}
