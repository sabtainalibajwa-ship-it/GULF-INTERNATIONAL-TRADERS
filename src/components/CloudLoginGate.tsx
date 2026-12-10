import React from 'react';
import { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Cloud,
  FileSpreadsheet,
  Flower2,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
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

const HIGHLIGHTS = [
  {
    icon: FileSpreadsheet,
    title: 'Cash & Party Accounts',
    detail: 'Daily cash in hand, credit invoices, and bank slips reconciled automatically.',
  },
  {
    icon: Flower2,
    title: 'Chiller Stock & Karachi Dispatch',
    detail: 'Track AWB flower arrivals, wastage, and dispatches stem-for-stem.',
  },
  {
    icon: Cloud,
    title: 'Verified Cloud Ledger',
    detail: 'Real-time backup with attached photo and PDF proof archives.',
  },
];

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

  const authViewKey = isVerifiedAwaitingSync
    ? syncing
      ? 'syncing'
      : 'retry'
    : isBlockedAccount
      ? 'blocked'
      : 'signin';

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-slate-950 px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
      {/* Subtle atmospheric emerald aurora & architectural grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_65%_55%_at_18%_15%,rgba(16,185,129,0.13),transparent_65%),radial-gradient(ellipse_55%_50%_at_85%_85%,rgba(16,185,129,0.08),transparent_65%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            'linear-gradient(to right, currentColor 1px, transparent 1px), linear-gradient(to bottom, currentColor 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="relative grid w-full max-w-4xl overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-2xl lg:grid-cols-12"
      >
        {/* Left Editorial Brand Column */}
        <div className="relative flex flex-col justify-between overflow-hidden border-b border-slate-800 bg-slate-950/60 p-7 sm:p-10 lg:col-span-6 lg:border-b-0 lg:border-r">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -bottom-10 text-emerald-500/[0.06]"
          >
            <BrandMark className="h-56 w-56" />
          </div>

          <div className="relative">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 shadow-xs">
                <BrandMark className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="truncate font-display text-base font-bold tracking-[-0.015em] text-white">
                  Gulf International Traders
                </p>
                <p className="truncate text-xs font-medium text-slate-400">
                  Lahore Ledger &amp; Flower Operations
                </p>
              </div>
            </div>

            <h2 className="mt-8 max-w-sm font-display text-2xl font-bold leading-[1.2] tracking-[-0.025em] text-white text-balance sm:text-[28px]">
              Precision control for daily cash, stock, and credit ledgers.
            </h2>
            <p className="mt-3 max-w-sm text-xs leading-relaxed text-slate-400">
              Built for daily floral wholesale operations — keeping invoices, debtor balances, bank deposits, and Karachi dispatches aligned in one place.
            </p>
          </div>

          <div className="relative mt-8 hidden divide-y divide-slate-800/80 border-t border-slate-800/80 pt-2 sm:block">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3 py-3 first:pt-3 last:pb-0">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-emerald-400">
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-100">{item.title}</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Sign-In Column */}
        <div className="flex flex-col justify-between p-7 sm:p-10 lg:col-span-6">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={authViewKey}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="flex flex-1 flex-col justify-center"
            >
              <div className="flex items-center gap-3">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                    isBlockedAccount
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                      : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
                  }`}
                >
                  {isVerifiedAwaitingSync && syncing ? (
                    <Loader2 className="h-4.5 w-4.5 animate-spin" />
                  ) : isBlockedAccount ? (
                    <ShieldAlert className="h-4.5 w-4.5" />
                  ) : (
                    <ShieldCheck className="h-4.5 w-4.5" />
                  )}
                </div>
                <div>
                  <p
                    className={`text-xs font-semibold ${
                      isBlockedAccount ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {isVerifiedAwaitingSync && syncing
                      ? 'Cloud Sync'
                      : isBlockedAccount
                        ? 'Access Restricted'
                        : 'Authorized Workspace'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {user?.email || 'Google Account Verification'}
                  </p>
                </div>
              </div>

              <h1 className="mt-6 font-display text-2xl font-bold tracking-[-0.025em] text-white text-balance sm:text-[26px]">
                {isVerifiedAwaitingSync && syncing
                  ? 'Restoring your ledger...'
                  : unauthorized
                    ? 'Account not authorized'
                    : isUnverified
                      ? 'Verified email required'
                      : isVerifiedAwaitingSync
                        ? 'Cloud sync paused'
                        : 'Sign in to continue'}
              </h1>

              <p className="mt-2.5 text-xs leading-relaxed text-slate-400 sm:text-[13px]">
                {isVerifiedAwaitingSync && syncing
                  ? `Signed in as ${user?.email || 'your Google account'}. Loading your saved bills, party balances, stock sheets, and proof attachments.`
                  : unauthorized
                    ? `${user?.email || 'This Google account'} does not have access to this ledger. Switch to your authorized business Google account to continue.`
                    : isUnverified
                      ? 'This Google account email is not verified. Sign out and sign in with your verified business Google account.'
                      : isVerifiedAwaitingSync
                        ? 'We could not finish restoring your cloud ledger automatically. Retry the sync below or switch accounts.'
                        : 'Use your authorized Google account to unlock the business ledger with automatic cloud backup across devices.'}
              </p>

              <AnimatePresence>
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="mt-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-300"
                  >
                    {error}
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="mt-7 space-y-3">
                {!user && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onSignIn()}
                    className="group flex w-full items-center justify-between rounded-2xl bg-emerald-600 px-4 py-3.5 text-sm font-semibold text-white shadow-lg shadow-emerald-950/30 transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 active:translate-y-0 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-white shadow-xs">
                      {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin text-emerald-600" />
                      ) : (
                        <GoogleMark />
                      )}
                    </span>
                    <span>{busy ? 'Signing in with Google...' : 'Continue with Google'}</span>
                    <ArrowRight className="h-4 w-4 text-emerald-100 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </button>
                )}

                {isBlockedAccount && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onSignOutCloud()}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3.5 text-sm font-semibold text-white shadow-lg shadow-emerald-950/30 transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <LogOut className="h-4 w-4" />
                    )}
                    <span>Switch Google Account</span>
                  </button>
                )}

                {isVerifiedAwaitingSync && !syncing && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRetryRestore()}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3.5 text-sm font-semibold text-white shadow-lg shadow-emerald-950/30 transition duration-200 hover:-translate-y-0.5 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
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

                {isVerifiedAwaitingSync && syncing && (
                  <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-300">
                      <span>Syncing ledger records</span>
                      <span className="text-emerald-400">Encrypted</span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <motion.div
                        initial={{ x: '-65%' }}
                        animate={{ x: '110%' }}
                        transition={{
                          repeat: Infinity,
                          duration: 1.35,
                          ease: [0.4, 0, 0.2, 1],
                        }}
                        className="h-full w-1/2 rounded-full bg-emerald-500"
                      />
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </AnimatePresence>

          <div className="mt-8 border-t border-slate-800/80 pt-5 text-[11px] text-slate-500">
            Protected by Google authentication · Automatic session &amp; cloud backup
          </div>
        </div>
      </motion.div>
    </div>
  );
};
