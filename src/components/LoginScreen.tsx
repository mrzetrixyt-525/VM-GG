import { useEffect, useState } from 'react';
import { ArrowRight, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import type { AuthStatus } from '../types/vps';
import { api, setAuthToken } from '../services/api';
import { RgLogo } from './RgLogo';

interface LoginScreenProps {
  authStatus: AuthStatus;
  onAuthenticated: (username: string) => void;
  onRefreshAuthStatus: () => Promise<AuthStatus | null>;
}

export function LoginScreen({ authStatus, onAuthenticated, onRefreshAuthStatus }: LoginScreenProps) {
  const [forceLoginMode, setForceLoginMode] = useState(authStatus.initialized);
  const isClaimMode = !authStatus.initialized && !forceLoginMode;

  const [username, setUsername] = useState(authStatus.expectedUsername || 'root');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (authStatus.initialized) {
      setForceLoginMode(true);
    }
    if (authStatus.expectedUsername) {
      setUsername(authStatus.expectedUsername);
    }
  }, [authStatus.initialized, authStatus.expectedUsername]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setInfo(null);

    if (isClaimMode && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (isClaimMode) {
        try {
          const res = await api.claimRoot(username, password);
          setAuthToken(res.token);
          onAuthenticated(res.username);
          return;
        } catch (claimErr) {
          const msg = claimErr instanceof Error ? claimErr.message : 'Claim failed';
          if (/already configured/i.test(msg)) {
            try {
              const loginRes = await api.login(username, password);
              setAuthToken(loginRes.token);
              onAuthenticated(loginRes.username);
              return;
            } catch {
              await onRefreshAuthStatus();
              setForceLoginMode(true);
              setConfirmPassword('');
              setInfo('Root credentials are already set. Sign in with your existing password.');
              return;
            }
          }
          throw claimErr;
        }
      } else {
        const res = await api.login(username, password);
        setAuthToken(res.token);
        onAuthenticated(res.username);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050507] text-zinc-100 flex flex-col justify-center items-center px-4 py-12 relative overflow-hidden">
      {/* Subtle fiery ember ambient base matching logo */}
      <div
        className="pointer-events-none absolute -bottom-32 left-1/2 -translate-x-1/2 w-[520px] h-64 rounded-full bg-amber-600/10 blur-3xl"
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md bg-[#0E0E13] border border-zinc-800/90 rounded-2xl p-8 shadow-2xl">
        <div className="flex items-center gap-3.5 mb-6">
          <RgLogo size="lg" />
          <div>
            <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-yellow-300 via-amber-400 to-orange-500 bg-clip-text text-transparent">
              RGNODES™
            </h1>
            <p className="text-xs text-zinc-400">Debian 12 KVM Node Control</p>
          </div>
        </div>

        <div className="mb-6">
          <h2 className="text-lg font-semibold text-zinc-100">
            {isClaimMode ? 'Set Root Access' : 'Sign In to Node'}
          </h2>
          <p className="text-sm text-zinc-400 mt-1">
            {isClaimMode
              ? 'Create your root password once to lock and enter the control panel.'
              : 'Enter your root credentials to access terminal, files, and services.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="rg-username" className="block text-xs font-medium text-zinc-300 mb-1.5">
              Root Username
            </label>
            <div className="relative">
              <ShieldCheck className="w-4 h-4 text-amber-400/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="rg-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoComplete="username"
                className="w-full bg-[#060609] border border-zinc-800 rounded-lg pl-9 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-400"
                placeholder="root"
              />
            </div>
          </div>

          <div>
            <label htmlFor="rg-password" className="block text-xs font-medium text-zinc-300 mb-1.5">
              {isClaimMode ? 'Create Root Password' : 'Password'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-amber-400/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="rg-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={isClaimMode ? 6 : 1}
                autoComplete={isClaimMode ? 'new-password' : 'current-password'}
                className="w-full bg-[#060609] border border-zinc-800 rounded-lg pl-9 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-400"
                placeholder={isClaimMode ? 'Min 6 characters' : 'Enter password'}
              />
            </div>
          </div>

          {isClaimMode && (
            <div>
              <label htmlFor="rg-password-confirm" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-amber-400/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="rg-password-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  className="w-full bg-[#060609] border border-zinc-800 rounded-lg pl-9 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-amber-400"
                  placeholder="Repeat password"
                />
              </div>
            </div>
          )}

          {info && (
            <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-700/50 rounded-lg px-3 py-2">
              {info}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="text-xs text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-yellow-400 via-amber-400 to-orange-500 hover:from-yellow-300 hover:via-amber-300 hover:to-orange-400 disabled:opacity-50 text-zinc-950 font-semibold text-sm py-2.5 px-4 rounded-lg transition-all cursor-pointer whitespace-nowrap"
          >
            <span>{loading ? 'Verifying...' : isClaimMode ? 'Claim & Enter Console' : 'Enter Console'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-zinc-500">
          {isClaimMode ? (
            <button
              type="button"
              onClick={() => {
                setForceLoginMode(true);
                setError(null);
              }}
              className="text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              Already configured? Sign in
            </button>
          ) : !authStatus.initialized ? (
            <button
              type="button"
              onClick={() => {
                setForceLoginMode(false);
                setError(null);
                setInfo(null);
              }}
              className="text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              First-time setup? Claim root access
            </button>
          ) : (
            <span>Credentials locked on host</span>
          )}
          <span>Debian 12 · 24/7</span>
        </div>
      </div>
    </div>
  );
}
