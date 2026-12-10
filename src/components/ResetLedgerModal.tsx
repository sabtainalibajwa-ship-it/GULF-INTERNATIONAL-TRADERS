import React, { useState } from 'react';
import { AlertTriangle, Download, RotateCcw, Trash2, X } from 'lucide-react';
import { useActiveBranchId } from '../contexts/BranchContext';
import { LedgerState } from '../types/ledger';
import { formatDisplayDate, formatNumber, formatPKR } from '../utils/ledgerEngine';

export type ResetTabId =
  | 'overview'
  | 'cash'
  | 'sales'
  | 'parties'
  | 'stock'
  | 'stock_calculator'
  | 'karachi'
  | 'expenses'
  | 'reports'
  | 'monthly'
  | 'print';

export type ResetAction =
  | { scope: 'page-cash'; resetOpeningCash: boolean }
  | { scope: 'page-sales'; clearBills: boolean; clearReceipts: boolean }
  | { scope: 'page-parties'; removeParties: boolean }
  | { scope: 'page-stock'; resetOpeningStock: boolean }
  | { scope: 'page-karachi' }
  | { scope: 'page-expenses' }
  | { scope: 'page-day'; date: string }
  | { scope: 'all-zero'; removeParties: boolean }
  | { scope: 'restore-seed' };

interface ResetLedgerModalProps {
  activeTab: ResetTabId;
  activeTabLabel: string;
  state: LedgerState;
  defaultDate: string;
  onExportBackup: () => void;
  onClose: () => void;
  onExecute: (action: ResetAction) => void;
}

type OptionKey = 'page' | 'all' | 'seed';

export const ResetLedgerModal: React.FC<ResetLedgerModalProps> = ({
  activeTab,
  activeTabLabel,
  state,
  defaultDate,
  onExportBackup,
  onClose,
  onExecute,
}) => {
  const branchId = useActiveBranchId();
  const branchLabel = branchId === 'karachi' ? 'Karachi' : 'Lahore';
  const hasPageOption =
    activeTab !== 'overview' &&
    activeTab !== 'stock_calculator' &&
    activeTab !== 'monthly' &&
    activeTab !== 'print';
  const [selected, setSelected] = useState<OptionKey>(hasPageOption ? 'page' : 'all');

  // Sub-options
  const [resetOpeningCash, setResetOpeningCash] = useState(true);
  const [clearBills, setClearBills] = useState(true);
  const [clearReceipts, setClearReceipts] = useState(true);
  const [removePartiesPage, setRemovePartiesPage] = useState(false);
  const [resetOpeningStock, setResetOpeningStock] = useState(true);
  const [dayDate, setDayDate] = useState(defaultDate);
  const [removePartiesAll, setRemovePartiesAll] = useState(false);

  const karachiCount = (state.karachiShipments || []).length;
  const totalEntries =
    state.sales.length +
    state.payments.length +
    state.deposits.length +
    state.expenses.length +
    state.purchases.length +
    state.wastage.length +
    karachiCount;

  const dayEntryCount =
    state.sales.filter((s) => s.date === dayDate).length +
    state.payments.filter((p) => p.date === dayDate).length +
    state.deposits.filter((d) => d.date === dayDate).length +
    state.expenses.filter((e) => e.date === dayDate).length +
    state.purchases.filter((p) => p.date === dayDate).length +
    state.wastage.filter((w) => w.date === dayDate).length +
    (state.karachiShipments || []).filter((k) => k.date === dayDate).length;

  const getPageSummary = (): { title: string; description: string } => {
    switch (activeTab) {
      case 'cash':
        return {
          title: 'Reset Cash Ledger & Deposits',
          description: `Delete all ${formatNumber(state.deposits.length)} bank deposits & online transfers (and attached slip photos).`,
        };
      case 'sales':
        return {
          title: 'Reset Sales & Billing',
          description: `Clear ${formatNumber(state.sales.length)} sale bills and ${formatNumber(state.payments.length)} debtor receipts (and attached proof photos).`,
        };
      case 'parties':
        return {
          title: 'Reset Parties & Debtors',
          description: `Reset opening balances for all ${formatNumber(state.parties.length)} parties to PKR 0.`,
        };
      case 'stock':
        return {
          title: 'Reset Stock & Purchases',
          description: `Delete ${formatNumber(state.purchases.length)} AWB purchases and ${formatNumber(state.wastage.length)} wastage entries.`,
        };
      case 'karachi':
        return {
          title: 'Reset Shipments to Karachi',
          description: `Delete all ${formatNumber(karachiCount)} Karachi shipments and restore their flower stems to ${branchLabel} chiller stock.`,
        };
      case 'expenses':
        return {
          title: 'Reset Expenses',
          description: `Delete all ${formatNumber(state.expenses.length)} expense vouchers (and attached receipt photos).`,
        };
      case 'reports':
        return {
          title: `Clear Single Day (${formatDisplayDate(dayDate)})`,
          description: `Remove ${formatNumber(dayEntryCount)} entries recorded on ${formatDisplayDate(dayDate)} across all ledgers.`,
        };
      default:
        return { title: `Reset ${activeTabLabel}`, description: '' };
    }
  };

  const pageDisabled =
    selected === 'page' &&
    ((activeTab === 'sales' && !clearBills && !clearReceipts) ||
      (activeTab === 'reports' && !dayDate));

  const handleConfirm = () => {
    if (selected === 'all') {
      onExecute({ scope: 'all-zero', removeParties: removePartiesAll });
      return;
    }
    if (selected === 'seed') {
      onExecute({ scope: 'restore-seed' });
      return;
    }
    switch (activeTab) {
      case 'cash':
        onExecute({ scope: 'page-cash', resetOpeningCash });
        break;
      case 'sales':
        onExecute({ scope: 'page-sales', clearBills, clearReceipts });
        break;
      case 'parties':
        onExecute({ scope: 'page-parties', removeParties: removePartiesPage });
        break;
      case 'stock':
        onExecute({ scope: 'page-stock', resetOpeningStock });
        break;
      case 'karachi':
        onExecute({ scope: 'page-karachi' });
        break;
      case 'expenses':
        onExecute({ scope: 'page-expenses' });
        break;
      case 'reports':
        onExecute({ scope: 'page-day', date: dayDate });
        break;
      default:
        onExecute({ scope: 'all-zero', removeParties: removePartiesAll });
    }
  };

  const pageSummary = getPageSummary();

  const confirmLabel =
    selected === 'all'
      ? 'Reset All Pages to Zero'
      : selected === 'seed'
        ? branchId === 'karachi'
          ? 'Restore Empty Karachi Baseline'
          : 'Restore Dec 2026 Baseline'
        : activeTab === 'reports'
          ? `Clear ${formatDisplayDate(dayDate)}`
          : `Reset ${activeTabLabel}`;

  return (
    <div
      className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-modal flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-800 bg-slate-900 pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-xl sm:pb-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-rose-400">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-white">Reset Data</h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Current page: <span className="font-semibold text-slate-200">{activeTabLabel}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto px-5 py-4">
          {/* Backup helper banner */}
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3.5 py-2.5">
            <p className="text-[11px] text-slate-400">
              Resetting updates the saved server ledger immediately. Save a backup first if needed.
            </p>
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
            >
              <Download className="h-3 w-3" />
              Export JSON
            </button>
          </div>

          {/* 1. Current Page Option */}
          {hasPageOption && (
            <label
              className={`block cursor-pointer rounded-xl border p-3.5 transition ${
                selected === 'page'
                  ? 'border-rose-500/50 bg-rose-500/10'
                  : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
              }`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="radio"
                  name="reset-scope"
                  checked={selected === 'page'}
                  onChange={() => setSelected('page')}
                  className="mt-1 h-3.5 w-3.5 accent-rose-500"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white">{pageSummary.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{pageSummary.description}</p>

                  {selected === 'page' && activeTab === 'cash' && (
                    <label className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-200">
                      <input
                        type="checkbox"
                        checked={resetOpeningCash}
                        onChange={(e) => setResetOpeningCash(e.target.checked)}
                        className="h-3.5 w-3.5 accent-rose-500"
                      />
                      <span>
                        Also reset opening cash balance (currently PKR{' '}
                        {formatPKR(state.config.openingCashBalance)}) to 0
                      </span>
                    </label>
                  )}

                  {selected === 'page' && activeTab === 'sales' && (
                    <div className="mt-2.5 space-y-1.5 text-[11px] text-slate-200">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={clearBills}
                          onChange={(e) => setClearBills(e.target.checked)}
                          className="h-3.5 w-3.5 accent-rose-500"
                        />
                        <span>Clear sale bills ({formatNumber(state.sales.length)})</span>
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={clearReceipts}
                          onChange={(e) => setClearReceipts(e.target.checked)}
                          className="h-3.5 w-3.5 accent-rose-500"
                        />
                        <span>
                          Clear cash received from debtors ({formatNumber(state.payments.length)})
                        </span>
                      </label>
                    </div>
                  )}

                  {selected === 'page' && activeTab === 'parties' && (
                    <label className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-200">
                      <input
                        type="checkbox"
                        checked={removePartiesPage}
                        onChange={(e) => setRemovePartiesPage(e.target.checked)}
                        className="h-3.5 w-3.5 accent-rose-500"
                      />
                      <span>Also delete all party profiles (leave unchecked to keep names)</span>
                    </label>
                  )}

                  {selected === 'page' && activeTab === 'stock' && (
                    <label className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-200">
                      <input
                        type="checkbox"
                        checked={resetOpeningStock}
                        onChange={(e) => setResetOpeningStock(e.target.checked)}
                        className="h-3.5 w-3.5 accent-rose-500"
                      />
                      <span>Also reset all flower opening stock counts to 0</span>
                    </label>
                  )}

                  {selected === 'page' && activeTab === 'reports' && (
                    <div className="mt-2.5 flex items-center gap-2">
                      <span className="text-[11px] text-slate-300">Date to clear:</span>
                      <input
                        type="date"
                        value={dayDate}
                        onChange={(e) => setDayDate(e.target.value)}
                        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 focus:border-rose-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>
            </label>
          )}

          {/* 2. Reset All Pages to Zero */}
          <label
            className={`block cursor-pointer rounded-xl border p-3.5 transition ${
              selected === 'all'
                ? 'border-rose-500/50 bg-rose-500/10'
                : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name="reset-scope"
                checked={selected === 'all'}
                onChange={() => setSelected('all')}
                className="mt-1 h-3.5 w-3.5 accent-rose-500"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white">Reset All Pages to Zero</p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Clears all {formatNumber(totalEntries)} recorded entries across every page
                  (deposits, sales, debtor receipts, expenses, purchases, wastage, Karachi
                  shipments, and attached proof photos) and resets opening cash, opening stock, and
                  party balances to 0.
                </p>

                {selected === 'all' && (
                  <label className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-200">
                    <input
                      type="checkbox"
                      checked={removePartiesAll}
                      onChange={(e) => setRemovePartiesAll(e.target.checked)}
                      className="h-3.5 w-3.5 accent-rose-500"
                    />
                    <span>
                      Also remove all saved parties (keep unchecked to preserve names at PKR 0)
                    </span>
                  </label>
                )}
              </div>
            </div>
          </label>

          {/* 3. Restore December 2026 Baseline */}
          <label
            className={`block cursor-pointer rounded-xl border p-3.5 transition ${
              selected === 'seed'
                ? 'border-amber-500/50 bg-amber-500/10'
                : 'border-slate-800 bg-slate-950/50 hover:border-slate-700'
            }`}
          >
            <div className="flex items-start gap-3">
              <input
                type="radio"
                name="reset-scope"
                checked={selected === 'seed'}
                onChange={() => setSelected('seed')}
                className="mt-1 h-3.5 w-3.5 accent-amber-500"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-white">
                  {branchId === 'karachi'
                    ? 'Restore Empty Karachi Baseline'
                    : 'Restore December 2026 Baseline'}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {branchId === 'karachi'
                    ? 'Clears Karachi Ledger back to a clean PKR 0 opening baseline while keeping standard flower varieties.'
                    : 'Replaces the current Lahore ledger with the original December 1–3, 2026 branch baseline figures.'}
                </p>
              </div>
            </div>
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-slate-900 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={pageDisabled}
            onClick={handleConfirm}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
              selected === 'seed'
                ? 'bg-amber-600 hover:bg-amber-500'
                : 'bg-rose-600 hover:bg-rose-500'
            }`}
          >
            {selected === 'seed' ? (
              <RotateCcw className="h-3.5 w-3.5" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
