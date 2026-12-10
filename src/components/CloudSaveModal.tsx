import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  Loader2,
  LogOut,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { CloudLedgerMeta } from '../services/cloudLedger';
import { LedgerState } from '../types/ledger';
import { formatPKR } from '../utils/ledgerEngine';

export interface CloudConflictInfo {
  cloudMeta: CloudLedgerMeta;
  localState: LedgerState;
}

interface CloudSaveModalProps {
  user: User | null;
  cloudMeta: CloudLedgerMeta | null;
  localState: LedgerState;
  autoSync: boolean;
  isBusy: boolean;
  conflict?: CloudConflictInfo | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveToCloud: () => Promise<void>;
  onRestoreFromCloud: () => Promise<void>;
  onToggleAutoSync: (next: boolean) => Promise<void>;
  onExportBackup: () => void;
  onTriggerImportBackup: () => void;
  onClose: () => void;
}

function formatSavedTime(iso?: string): string {
  if (!iso) return 'Not saved to cloud yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })} PKT`;
}

export const CloudSaveModal: React.FC<CloudSaveModalProps> = ({
  user,
  cloudMeta,
  localState,
  autoSync,
  isBusy,
  conflict,
  onSignIn,
  onSignOut,
  onSaveToCloud,
  onRestoreFromCloud,
  onToggleAutoSync,
  onExportBackup,
  onTriggerImportBackup,
  onClose,
}) => {
  const [confirmRestore, setConfirmRestore] = useState(false);

  const localCounts = {
    parties: localState.parties.length,
    sales: localState.sales.length,
    payments: localState.payments.length,
    deposits: localState.deposits.length,
    expenses: localState.expenses.length,
    purchases: localState.purchases.length,
    karachiShipments: localState.karachiShipments.length,
    wastage: localState.wastage.length,
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 sm:items-center sm:p-4">
      <div className="animate-modal max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-xl sm:pb-0">
        <div className="flex items-start justify-between border-b border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Cloud className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-white">
                {conflict ? 'Choose Which Ledger Data to Keep' : 'Permanent Cloud Save'}
              </h3>
              <p className="text-xs text-slate-400">
                Keep all bills, cash, stock &amp; parties safe across AI Studio edits and rebuilds
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5 text-xs">
          {conflict ? (
            <>
              <p className="text-slate-300">
                Your Google account already has a saved ledger in Firebase Cloud, and this session
                also has different local data. Choose which copy to keep:
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3.5">
                  <p className="font-semibold text-emerald-300">Saved in Cloud</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {formatSavedTime(conflict.cloudMeta.savedAtIso)}
                  </p>
                  <ul className="mt-2.5 space-y-1 text-[11px] text-slate-200 tabular-nums">
                    <li>Opening Cash: PKR {formatPKR(conflict.cloudMeta.config.openingCashBalance)}</li>
                    <li>Sale Bills: {conflict.cloudMeta.counts.sales}</li>
                    <li>Deposits: {conflict.cloudMeta.counts.deposits}</li>
                    <li>Debtor Receipts: {conflict.cloudMeta.counts.payments}</li>
                    <li>Parties: {conflict.cloudMeta.counts.parties}</li>
                    <li>Expenses: {conflict.cloudMeta.counts.expenses}</li>
                    <li>AWB Purchases: {conflict.cloudMeta.counts.purchases}</li>
                    <li>Karachi Shipments: {conflict.cloudMeta.counts.karachiShipments}</li>
                  </ul>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-950/60 p-3.5">
                  <p className="font-semibold text-white">Current Local Session</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {formatSavedTime(conflict.localState.updatedAt)}
                  </p>
                  <ul className="mt-2.5 space-y-1 text-[11px] text-slate-300 tabular-nums">
                    <li>Opening Cash: PKR {formatPKR(conflict.localState.config.openingCashBalance)}</li>
                    <li>Sale Bills: {localCounts.sales}</li>
                    <li>Deposits: {localCounts.deposits}</li>
                    <li>Debtor Receipts: {localCounts.payments}</li>
                    <li>Parties: {localCounts.parties}</li>
                    <li>Expenses: {localCounts.expenses}</li>
                    <li>AWB Purchases: {localCounts.purchases}</li>
                    <li>Karachi Shipments: {localCounts.karachiShipments}</li>
                  </ul>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onRestoreFromCloud()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudDownload className="h-3.5 w-3.5" />
                  )}
                  Restore Cloud Data
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onSaveToCloud()}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-60"
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5" />
                  )}
                  Keep Local &amp; Save to Cloud
                </button>
              </div>
            </>
          ) : !user ? (
            <>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4">
                <p className="font-semibold text-white">Why connect Cloud Save?</p>
                <p className="mt-1 leading-relaxed text-slate-400">
                  Local server files inside AI Studio can reset whenever you update or rebuild the
                  app. Connecting your Google account saves your entire ledger to your private
                  Firebase Cloud database and restores it automatically every time you open the app.
                </p>
                <div className="mt-3 flex items-center gap-2 text-[11px] text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>Private to your verified Google account — no other user can read or write it.</span>
                </div>
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => void onSignIn()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
              >
                {isBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Cloud className="h-4 w-4" />
                )}
                <span>{isBusy ? 'Connecting...' : 'Sign In with Google to Enable Cloud Save'}</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">
                    {user.displayName || 'Google Account'}
                  </p>
                  <p className="truncate text-[11px] text-slate-400">{user.email}</p>
                  <p className="mt-1 text-[11px] text-emerald-300">
                    Last saved: {formatSavedTime(cloudMeta?.savedAtIso)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void onSignOut()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-50"
                >
                  <LogOut className="h-3 w-3" />
                  Sign Out
                </button>
              </div>

              {/* Saved Cloud Summary */}
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">
                    {cloudMeta ? 'Stored in Cloud Database' : 'No Cloud Copy Saved Yet'}
                  </span>
                  {cloudMeta && (
                    <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                      Opening PKR {formatPKR(cloudMeta.config.openingCashBalance)}
                    </span>
                  )}
                </div>
                {cloudMeta ? (
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                    {[
                      { label: 'Bills', value: cloudMeta.counts.sales },
                      { label: 'Deposits', value: cloudMeta.counts.deposits },
                      { label: 'Receipts', value: cloudMeta.counts.payments },
                      { label: 'Parties', value: cloudMeta.counts.parties },
                      { label: 'Expenses', value: cloudMeta.counts.expenses },
                      { label: 'Purchases', value: cloudMeta.counts.purchases },
                      { label: 'Karachi', value: cloudMeta.counts.karachiShipments },
                      { label: 'Wastage', value: cloudMeta.counts.wastage },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-md border border-slate-800 bg-slate-900/80 px-2 py-1.5"
                      >
                        <div className="font-mono text-sm font-bold text-white tabular-nums">
                          {stat.value}
                        </div>
                        <div className="text-[10px] text-slate-400">{stat.label}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Click &ldquo;Save Current Data to Cloud&rdquo; below to upload your current{' '}
                    {localCounts.sales} bills, {localCounts.deposits} deposits, and{' '}
                    {localCounts.parties} parties.
                  </p>
                )}
              </div>

              {/* Auto-Save Toggle */}
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3">
                <div>
                  <span className="block font-semibold text-slate-100">
                    Auto-save every edit to Cloud
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Automatically updates changed bills, deposits, stock &amp; balances in Firebase
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoSync}
                  disabled={isBusy}
                  onClick={() => void onToggleAutoSync(!autoSync)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
                    autoSync ? 'bg-emerald-600' : 'bg-slate-700'
                  } disabled:opacity-50`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
                      autoSync ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </label>

              {/* Primary Actions */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setConfirmRestore(false);
                    void onSaveToCloud();
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  {isBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5" />
                  )}
                  Save Current Data to Cloud
                </button>

                {!confirmRestore ? (
                  <button
                    type="button"
                    disabled={isBusy || !cloudMeta}
                    onClick={() => setConfirmRestore(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <CloudDownload className="h-3.5 w-3.5" />
                    Restore from Cloud
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setConfirmRestore(false);
                      void onRestoreFromCloud();
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-60"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Confirm Restore Cloud Copy
                  </button>
                )}
              </div>

              <p className="text-[11px] leading-relaxed text-slate-500">
                All ledger entries, opening balances, stock, and receipt reference records are
                permanently saved in Firebase Firestore. Uploaded receipt image files remain on the
                local server disk.
              </p>
            </>
          )}

          {/* Offline JSON Safety Net */}
          <div className="border-t border-slate-800 pt-3">
            <p className="mb-2 text-[11px] font-medium text-slate-400">
              Offline Backup File (Extra Safety Net)
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON Backup
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onTriggerImportBackup();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <Upload className="h-3.5 w-3.5" />
                Import JSON Backup
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
