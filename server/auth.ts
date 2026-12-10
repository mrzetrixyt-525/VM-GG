import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import { DATA_DIR } from './paths.ts';

const AUTH_FILE = path.join(DATA_DIR, 'rgnodes-auth.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

interface StoredAdminAuth {
  username: string;
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface SessionPayload {
  username: string;
  role: 'root';
  exp: number;
}

function getSessionSecret(): string {
  return process.env.RGNODES_SESSION_SECRET || EPHEMERAL_SECRET;
}

function readStoredAuth(): StoredAdminAuth | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredAdminAuth;
    if (parsed && parsed.username && parsed.salt && parsed.hash) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAuthStatus() {
  const envPass = (process.env.RGNODES_ADMIN_PASSWORD || '').trim();
  const envUser = (process.env.RGNODES_ADMIN_USER || 'root').trim() || 'root';
  const stored = readStoredAuth();

  return {
    envConfigured: envPass.length > 0,
    claimed: Boolean(stored),
    initialized: envPass.length > 0 || Boolean(stored),
    expectedUsername: envPass.length > 0 ? envUser : stored?.username || 'root',
  };
}

export function claimInitialAdmin(
  username: string,
  password: string,
): { ok: boolean; error?: string; alreadyConfigured?: boolean; username?: string } {
  const status = getAuthStatus();
  if (status.envConfigured || status.claimed) {
    return {
      ok: false,
      alreadyConfigured: true,
      error: 'Root node credentials are already configured.',
    };
  }

  const cleanUser = username.trim() || 'root';
  if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(cleanUser)) {
    return { ok: false, error: 'Username must be 2-32 alphanumeric characters.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(password, salt);
  const record: StoredAdminAuth = {
    username: cleanUser,
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
  return { ok: true, username: cleanUser };
}

export function verifyCredentials(username: string, password: string): { ok: boolean; username?: string } {
  const cleanUser = username.trim();
  const envPass = (process.env.RGNODES_ADMIN_PASSWORD || '').trim();
  const envUser = (process.env.RGNODES_ADMIN_USER || 'root').trim() || 'root';

  if (envPass.length > 0) {
    const expectedHash = crypto.createHash('sha256').update(envPass).digest('hex');
    const actualHash = crypto.createHash('sha256').update(password).digest('hex');
    if (cleanUser === envUser && safeEqualHex(actualHash, expectedHash)) {
      return { ok: true, username: envUser };
    }
    return { ok: false };
  }

  const stored = readStoredAuth();
  if (!stored) return { ok: false };

  const attemptHash = hashPassword(password, stored.salt);
  if (cleanUser === stored.username && safeEqualHex(attemptHash, stored.hash)) {
    return { ok: true, username: stored.username };
  }
  return { ok: false };
}

export function issueSessionToken(username: string): string {
  const payload: SessionPayload = {
    username,
    role: 'root',
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  if (!safeEqualHex(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  (req as Request & { rgSession?: SessionPayload }).rgSession = session;
  next();
}

export function changeAdminPassword(
  currentUsername: string,
  currentPassword: string,
  newPassword: string,
): { ok: boolean; error?: string } {
  const envPass = (process.env.RGNODES_ADMIN_PASSWORD || '').trim();
  if (envPass.length > 0) {
    return {
      ok: false,
      error: 'Credentials are managed via RGNODES_ADMIN_PASSWORD environment secret.',
    };
  }
  const verify = verifyCredentials(currentUsername, currentPassword);
  if (!verify.ok) {
    return { ok: false, error: 'Current password is incorrect.' };
  }
  if (newPassword.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPassword(newPassword, salt);
  const record: StoredAdminAuth = {
    username: currentUsername,
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(AUTH_FILE, JSON.stringify(record, null, 2), { encoding: 'utf8', mode: 0o600 });
  return { ok: true };
}
