import React from 'react';
import { User } from 'firebase/auth';
import {
  Cloud,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { BrandMark } from './BrandMark';

interface CloudLoginGateProps {
  user: User | null;
  busy: boolean;
  syncing: boolean;
  unauthorized: boolean;
  error: string | null;
  onSignIn: () => Promise<void>;
  onRetryRestore: () => Promise<void>;
  onSignOutCloud: () => Promise<void>;
}

const GoogleMark: React.FC = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0">
    <path
      fill="#EA4335"
      d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z"
    />
    <path
      fill="#34A853"
      d="M3.3 7.3l3.2 2.3C7.4 7.7 9.5 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.1 14.6 2.2 12 2.2c-3.8 0-7.1 2.2-8.7 5.1z"
    />
    <path
      fill="#FBBC05"
      d="M12 21.8c2.5 0 4.6-.8 6.2-2.3l-2.9-2.4c-.8.5-1.8.9-3.3.9-3.9 0-5.1-2.4-5.4-3.6l-3.2 2.5c1.6 3 4.9 4.9 8.6 4.9z"
    />
    <path
      fill="#4285F4"
      d="M21.4 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.3-1.1 2.4-2.1 3.1l2.9 2.4c1.8-1.6 3.2-4.1 3.2-7.8z"
    />
  </svg>
);

export const CloudLoginGate: React.FC<CloudLoginGateProps> = ({
  user,
  busy,
  syncing,
  unauthorized,
  error,
  onSignIn,
  onRetryRestore,
  onSignOutCloud,
}) => {
  const isUnverified = Boolean(user && !user.emailVerified);
  const isBlockedAccount = Boolean(user && (isUnverified || unauthorized));
  const isVerifiedAwaitingSync = Boolean(user && user.emailVerified && !unauthorized);

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-slate-950 px-4 py-8 text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-emerald-500/10 via-emerald-500/[0.03] to-transparent"
      />
      <div className="animate-dialog relative w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-7 shadow-2xl sm:p-9">
        <div className="flex items-center gap-3.5 border-b border-slate-800 pb-6">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
              isBlockedAccount
                ? 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
            }`}
          >
            {isVerifiedAwaitingSync && syncing ? (
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            ) : isBlockedAccount ? (
              <ShieldAlert className="h-5 w-5" />
            ) : (
              <BrandMark className="h-6 w-6" />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate font-display text-base font-bold tracking-[-0.015em] text-white">
              Gulf International Traders
            </p>
            <p className="truncate text-xs font-medium text-slate-400">Multi-Branch Ledger System</p>
          </div>
        </div>

        <div className="mt-6">
          <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-white">
            {isVerifiedAwaitingSync && syncing
              ? 'Loading Your Ledger...'
              : unauthorized
                ? 'Account Not Authorized'
                : isUnverified
                  ? 'Verified Account Required'
                  : 'Sign In to Business Ledger'}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            {isVerifiedAwaitingSync && syncing
              ? `Signed in as ${user?.email || 'your Google account'}. Restoring your bills, balances, and cloud sync.`
              : unauthorized
                ? `${user?.email || 'This Google account'} does not have permission to open this ledger. Please sign in with the authorized business Google account.`
                : isUnverified
                  ? 'This Google account email is not verified. Sign out and sign in with your verified business Google account.'
                  : 'Use your authorized Google account to unlock the ledger and sync bills, parties, stock, and receipts automatically.'}
          </p>
        </div>

        {!user && (
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3.5 text-xs leading-relaxed text-slate-300">
            <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <p className="text-[11px] leading-relaxed text-slate-400">
              Sign in once per browser—your device stays signed in and keeps your ledger saved in
              the cloud automatically.
            </p>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-7 space-y-2.5">
          {!user && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSignIn()}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white shadow-xs">
                  <GoogleMark />
                </span>
              )}
              <span>{busy ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
          )}

          {isBlockedAccount && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onSignOutCloud()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
              <span>Switch Google Account</span>
            </button>
          )}

          {isVerifiedAwaitingSync && !syncing && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onRetryRestore()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span>Retry Cloud Sync</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSignOutCloud()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:bg-slate-700 disabled:opacity-60"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="truncate">Sign Out ({user?.email})</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
