import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Flower2,
  Landmark,
  Plus,
  Printer,
  ReceiptText,
  ShoppingBag,
  Truck,
  Users,
} from 'lucide-react';
import { LedgerState } from '../types/ledger';
import {
  computeDailyCashLedger,
  computePartyBalances,
  computeStockReconciliation,
  formatDisplayDate,
  formatNumber,
  formatPKR,
  getAllActiveDates,
  getKarachiShipmentTotalUnits,
  getKarachiTodayIso,
  getSaleGrossTotal,
  getServiceVarietyIds,
} from '../utils/ledgerEngine';
import { buildOverviewReportHtml, PrintDocument } from '../utils/printHelper';

interface OverviewViewProps {
  state: LedgerState;
  onNavigate: (tab: 'cash' | 'sales' | 'parties' | 'stock' | 'karachi' | 'expenses' | 'reports') => void;
  onOpenNewSale: () => void;
  onOpenReceivePayment: () => void;
  onOpenNewDeposit: () => void;
  onOpenNewExpense: () => void;
  onOpenNewKarachiShipment: () => void;
  onPrintReport: (doc: PrintDocument) => void;
  registerPrintHandler: (handler: () => void) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  onNavigate,
  onOpenNewSale,
  onOpenReceivePayment,
  onOpenNewDeposit,
  onOpenNewExpense,
  onOpenNewKarachiShipment,
  onPrintReport,
  registerPrintHandler,
}) => {
  const dates = useMemo(() => getAllActiveDates(state), [state]);
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    dates.length > 0 ? dates[dates.length - 1] : getKarachiTodayIso()
  );

  useEffect(() => {
    if (selectedDate !== 'ALL' && dates.length > 0 && !dates.includes(selectedDate)) {
      setSelectedDate(dates[dates.length - 1]);
    }
  }, [dates, selectedDate]);

  const cashRows = useMemo(() => computeDailyCashLedger(state), [state]);

  const handlePrint = useCallback(() => {
    const html = buildOverviewReportHtml(state, selectedDate);
    const suffix = selectedDate === 'ALL' ? 'all-dates' : selectedDate;
    onPrintReport({
      title:
        selectedDate === 'ALL'
          ? 'Overview Daily Cash Report — All Dates'
          : `Overview Daily Cash Report — ${formatDisplayDate(selectedDate)}`,
      subtitle: `White-paper printable format · ${state.config.companyName}`,
      filename: `gulf-overview-report-${suffix}.html`,
      html,
    });
  }, [state, selectedDate, onPrintReport]);

  useEffect(() => {
    registerPrintHandler(handlePrint);
  }, [registerPrintHandler, handlePrint]);

  const periodTotals = useMemo(
    () =>
      cashRows.reduce(
        (acc, r) => ({
          receivedFromDebtors: acc.receivedFromDebtors + r.receivedFromDebtors,
          cashSales: acc.cashSales + r.cashSales,
          cashDepositOnly: acc.cashDepositOnly + r.cashDepositOnly,
          onlineTransfers: acc.onlineTransfers + r.onlineTransfers,
          cashDeposit: acc.cashDeposit + r.cashDeposit,
          expenses: acc.expenses + r.expenses,
          cashPurchases: acc.cashPurchases + r.cashPurchases,
        }),
        {
          receivedFromDebtors: 0,
          cashSales: 0,
          cashDepositOnly: 0,
          onlineTransfers: 0,
          cashDeposit: 0,
          expenses: 0,
          cashPurchases: 0,
        }
      ),
    [cashRows]
  );

  // Compute exact daily breakdown (or full period summary if 'ALL')
  const summary = useMemo(() => {
    if (selectedDate === 'ALL') {
      const openingBalance = state.config.openingCashBalance;
      const totalAvailable =
        openingBalance + periodTotals.receivedFromDebtors + periodTotals.cashSales;
      const totalOutflow =
        periodTotals.cashDepositOnly +
        periodTotals.onlineTransfers +
        periodTotals.expenses +
        periodTotals.cashPurchases;
      const closingBalance =
        cashRows.length > 0 ? cashRows[cashRows.length - 1].closingBalance : openingBalance;
      return {
        label:
          dates.length > 0
            ? `${formatDisplayDate(dates[0])} – ${formatDisplayDate(dates[dates.length - 1])}`
            : 'Full Period',
        openingBalance,
        receivedFromDebtors: periodTotals.receivedFromDebtors,
        cashSales: periodTotals.cashSales,
        totalAvailable,
        cashDepositOnly: periodTotals.cashDepositOnly,
        onlineTransfers: periodTotals.onlineTransfers,
        expenses: periodTotals.expenses,
        cashPurchases: periodTotals.cashPurchases,
        totalOutflow,
        closingBalance,
      };
    }

    const matched = cashRows.find((r) => r.date === selectedDate);
    if (matched) {
      const totalAvailable =
        matched.openingBalance + matched.receivedFromDebtors + matched.cashSales;
      const totalOutflow =
        matched.cashDepositOnly +
        matched.onlineTransfers +
        matched.expenses +
        matched.cashPurchases;
      return {
        label: formatDisplayDate(matched.date),
        openingBalance: matched.openingBalance,
        receivedFromDebtors: matched.receivedFromDebtors,
        cashSales: matched.cashSales,
        totalAvailable,
        cashDepositOnly: matched.cashDepositOnly,
        onlineTransfers: matched.onlineTransfers,
        expenses: matched.expenses,
        cashPurchases: matched.cashPurchases,
        totalOutflow,
        closingBalance: matched.closingBalance,
      };
    }

    // Selected a custom calendar date with no transactions yet: find last prior closing balance
    const priorRows = cashRows.filter((r) => r.date < selectedDate);
    const openingBalance =
      priorRows.length > 0
        ? priorRows[priorRows.length - 1].closingBalance
        : state.config.openingCashBalance;
    return {
      label: formatDisplayDate(selectedDate),
      openingBalance,
      receivedFromDebtors: 0,
      cashSales: 0,
      totalAvailable: openingBalance,
      cashDepositOnly: 0,
      onlineTransfers: 0,
      expenses: 0,
      cashPurchases: 0,
      totalOutflow: 0,
      closingBalance: openingBalance,
    };
  }, [cashRows, dates, periodTotals, selectedDate, state.config.openingCashBalance]);

  const partyMap = useMemo(() => new Map(state.parties.map((p) => [p.id, p])), [state.parties]);

  const scopedPayments = useMemo(
    () =>
      state.payments
        .filter((p) => (selectedDate === 'ALL' ? true : p.date === selectedDate))
        .slice()
        .sort((a, b) => b.amount - a.amount),
    [state.payments, selectedDate]
  );

  const scopedSales = useMemo(
    () => state.sales.filter((s) => (selectedDate === 'ALL' ? true : s.date === selectedDate)),
    [state.sales, selectedDate]
  );

  const cashBillCount = useMemo(
    () => scopedSales.filter((s) => s.mode === 'cash').length,
    [scopedSales]
  );
  const creditSalesTotal = useMemo(
    () =>
      scopedSales
        .filter((s) => s.mode === 'credit')
        .reduce((sum, s) => sum + getSaleGrossTotal(s), 0),
    [scopedSales]
  );
  const creditBillCount = useMemo(
    () => scopedSales.filter((s) => s.mode === 'credit').length,
    [scopedSales]
  );

  const scopedDeposits = useMemo(
    () => state.deposits.filter((d) => (selectedDate === 'ALL' ? true : d.date === selectedDate)),
    [state.deposits, selectedDate]
  );

  const depositBreakdown = useMemo(() => {
    const cashByChannel = { MBL: 0, BAH: 0, JazzCash: 0, 'Counter Cash': 0 };
    const onlineByChannel = { MBL: 0, BAH: 0, JazzCash: 0, 'Counter Cash': 0 };
    let cashCount = 0;
    let onlineCount = 0;

    for (const d of scopedDeposits) {
      if (d.mode === 'Cash Deposit') {
        cashByChannel[d.channel] = (cashByChannel[d.channel] || 0) + d.amount;
        cashCount += 1;
      } else {
        onlineByChannel[d.channel] = (onlineByChannel[d.channel] || 0) + d.amount;
        onlineCount += 1;
      }
    }
    return { cashByChannel, onlineByChannel, cashCount, onlineCount };
  }, [scopedDeposits]);

  const scopedExpenses = useMemo(
    () => state.expenses.filter((e) => (selectedDate === 'ALL' ? true : e.date === selectedDate)),
    [state.expenses, selectedDate]
  );

  const stockTotals = useMemo(() => {
    const rows = computeStockReconciliation(state);
    return rows.reduce(
      (acc, r) => ({
        closing: acc.closing + r.closingBalance,
        sentToKarachi: acc.sentToKarachi + r.sentToKarachi,
      }),
      { closing: 0, sentToKarachi: 0 }
    );
  }, [state]);

  const scopedKarachiStems = useMemo(() => {
    const serviceIds = getServiceVarietyIds(state.varieties);
    return (state.karachiShipments || [])
      .filter((k) => (selectedDate === 'ALL' ? true : k.date === selectedDate))
      .reduce((sum, k) => sum + getKarachiShipmentTotalUnits(k, serviceIds), 0);
  }, [state.karachiShipments, state.varieties, selectedDate]);

  const totalReceivables = useMemo(
    () => computePartyBalances(state).reduce((sum, r) => sum + r.closingBalance, 0),
    [state]
  );

  const formatChannelSummary = (map: Record<string, number>) => {
    const parts = Object.entries(map)
      .filter(([, amt]) => amt > 0)
      .map(([ch, amt]) => `${ch}: ${formatPKR(amt)}`);
    return parts.length > 0 ? parts.join(' · ') : 'No entries';
  };

  const cashInflow = summary.receivedFromDebtors + summary.cashSales;

  return (
    <div className="space-y-6">
      {/* Date Filter & Print Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 px-5 py-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-400">
              Daily Report Date
            </label>
            <input
              type="date"
              value={selectedDate === 'ALL' ? (dates[dates.length - 1] || getKarachiTodayIso()) : selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="mt-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-100 tabular-nums transition focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <span className="block text-xs font-medium text-slate-400">
              Quick Select
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {dates.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={selectedDate === d}
                  onClick={() => setSelectedDate(d)}
                  className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                    selectedDate === d
                      ? 'text-white'
                      : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {selectedDate === d && (
                    <motion.span
                      layoutId="overview-date-pill"
                      transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                      className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{formatDisplayDate(d)}</span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={selectedDate === 'ALL'}
                onClick={() => setSelectedDate('ALL')}
                className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  selectedDate === 'ALL'
                    ? 'text-white'
                    : 'border border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {selectedDate === 'ALL' && (
                  <motion.span
                    layoutId="overview-date-pill"
                    transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                    className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
                  />
                )}
                <span className="relative z-10">All Dates</span>
              </button>
            </div>
          </div>
        </div>

        <button
          onClick={handlePrint}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 transition hover:bg-slate-700 whitespace-nowrap shrink-0"
        >
          <Printer className="h-3.5 w-3.5" />
          Print Report
        </button>
      </div>

      {/* Executive Cash Pulse Strip */}
      <motion.div
        key={`kpi-${selectedDate}`}
        initial={{ opacity: 0.7, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-2xl border border-emerald-500/25 bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-400">Net Closing Cash</p>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-emerald-400 tabular-nums">
            PKR {formatPKR(summary.closingBalance)}
          </p>
          <p className="mt-1.5 truncate text-[11px] text-slate-400">
            {summary.label}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-400">Total Cash Inflow</p>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
            PKR {formatPKR(cashInflow)}
          </p>
          <p className="mt-1.5 truncate text-[11px] text-slate-400 tabular-nums">
            Debtors {formatPKR(summary.receivedFromDebtors)} · Cash Sale {formatPKR(summary.cashSales)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <p className="text-xs font-medium text-slate-400">Outflows &amp; Deposits</p>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-rose-400 tabular-nums">
            PKR {formatPKR(summary.totalOutflow)}
          </p>
          <p className="mt-1.5 truncate text-[11px] text-slate-400 tabular-nums">
            Deposits {formatPKR(summary.cashDepositOnly + summary.onlineTransfers)} · Expenses {formatPKR(summary.expenses)}
          </p>
        </div>

        <button
          onClick={() => onNavigate('sales')}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-left transition hover:-translate-y-0.5 hover:border-slate-700 hover:bg-slate-800/40"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-400">
              {selectedDate === 'ALL' ? 'Total Credit Sales' : 'Credit Sales (Date)'}
            </p>
            <ShoppingBag className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-white tabular-nums">
            PKR {formatPKR(creditSalesTotal)}
          </p>
          <p className="mt-1.5 truncate text-[11px] text-slate-400 tabular-nums">
            {creditBillCount} credit {creditBillCount === 1 ? 'bill' : 'bills'} · {cashBillCount} cash {cashBillCount === 1 ? 'bill' : 'bills'}
          </p>
        </button>
      </motion.div>

      {/* Main Split: Daily Report Cash Formula + Activity Breakdown */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Step-by-Step Daily Cash Report Equation */}
        <div className="xl:col-span-7 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4 sm:px-6">
            <div>
              <p className="text-xs font-semibold text-emerald-400">
                Daily Cash Reconciliation
              </p>
              <h2 className="mt-0.5 font-display text-lg font-bold tracking-[-0.015em] text-white">
                {summary.label}
              </h2>
            </div>
            <div className="text-right">
              <span className="text-xs font-medium text-slate-400">
                Closing Cash in Hand
              </span>
              <p className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
                PKR {formatPKR(summary.closingBalance)}
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-800/80">
            {/* Opening Balance */}
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-6">
              <div>
                <p className="text-sm font-semibold text-slate-100">Opening Balance</p>
                <p className="text-xs text-slate-400">
                  {selectedDate === 'ALL'
                    ? 'Period starting cash balance'
                    : 'Carried forward from previous closing balance'}
                </p>
              </div>
              <p className="font-mono text-base font-semibold text-slate-100 tabular-nums whitespace-nowrap">
                {formatPKR(summary.openingBalance)}
              </p>
            </div>

            {/* + Cash Received from Debtors */}
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-800/30 sm:px-6">
              <div>
                <p className="text-sm font-semibold text-emerald-300">
                  + Cash Received from Debtors
                </p>
                <p className="text-xs text-slate-400">
                  {scopedPayments.length > 0
                    ? `${scopedPayments.length} debtor ${scopedPayments.length === 1 ? 'receipt' : 'receipts'} recorded`
                    : 'No debtor recoveries on this date'}
                </p>
              </div>
              <p className="font-mono text-base font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                + {formatPKR(summary.receivedFromDebtors)}
              </p>
            </div>

            {/* + Cash Sales */}
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-800/30 sm:px-6">
              <div>
                <p className="text-sm font-semibold text-emerald-300">+ Cash Sale</p>
                <p className="text-xs text-slate-400">
                  {cashBillCount} cash {cashBillCount === 1 ? 'bill' : 'bills'}
                  {creditBillCount > 0
                    ? ` · Credit bills: ${creditBillCount} (PKR ${formatPKR(creditSalesTotal)})`
                    : ''}
                </p>
              </div>
              <p className="font-mono text-base font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                + {formatPKR(summary.cashSales)}
              </p>
            </div>

            {/* = Total Cash Available */}
            <div className="flex items-center justify-between gap-4 border-y border-slate-700/80 bg-slate-950/75 px-5 py-3.5 sm:px-6">
              <div>
                <p className="text-xs font-semibold text-slate-200">
                  = Total (Opening + Debtors + Cash Sale)
                </p>
              </div>
              <p className="font-mono text-base font-bold text-white tabular-nums whitespace-nowrap">
                PKR {formatPKR(summary.totalAvailable)}
              </p>
            </div>

            {/* - Cash Deposit */}
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-800/30 sm:px-6">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-rose-300">− Cash Deposit</p>
                <p className="truncate text-xs text-slate-400">
                  {depositBreakdown.cashCount > 0
                    ? `${depositBreakdown.cashCount} slips · ${formatChannelSummary(depositBreakdown.cashByChannel)}`
                    : 'No bank cash deposits'}
                </p>
              </div>
              <p className="font-mono text-base font-semibold text-rose-400 tabular-nums whitespace-nowrap">
                − {formatPKR(summary.cashDepositOnly)}
              </p>
            </div>

            {/* - Online Transfers */}
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-800/30 sm:px-6">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-rose-300">− Online Transfers</p>
                <p className="truncate text-xs text-slate-400">
                  {depositBreakdown.onlineCount > 0
                    ? `${depositBreakdown.onlineCount} transfers · ${formatChannelSummary(depositBreakdown.onlineByChannel)}`
                    : 'No online bank / JazzCash transfers'}
                </p>
              </div>
              <p className="font-mono text-base font-semibold text-rose-400 tabular-nums whitespace-nowrap">
                − {formatPKR(summary.onlineTransfers)}
              </p>
            </div>

            {/* - Expenses */}
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-800/30 sm:px-6">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-rose-300">− Expenses</p>
                <p className="truncate text-xs text-slate-400">
                  {scopedExpenses.length > 0
                    ? scopedExpenses.map((e) => `${e.category} (${formatPKR(e.amount)})`).join(' · ')
                    : 'No expenses recorded'}
                </p>
              </div>
              <p className="font-mono text-base font-semibold text-rose-400 tabular-nums whitespace-nowrap">
                − {formatPKR(summary.expenses)}
              </p>
            </div>

            {/* - Cash Purchases (only shown when > 0) */}
            {summary.cashPurchases > 0 && (
              <div className="flex items-center justify-between gap-4 px-5 py-3.5 transition hover:bg-slate-800/30 sm:px-6">
                <div>
                  <p className="text-sm font-semibold text-rose-300">− Cash Purchases (AWB)</p>
                  <p className="text-xs text-slate-400">Incoming flower shipments paid in cash</p>
                </div>
                <p className="font-mono text-base font-semibold text-rose-400 tabular-nums whitespace-nowrap">
                  − {formatPKR(summary.cashPurchases)}
                </p>
              </div>
            )}

            {/* = Net Closing Balance */}
            <div className="flex items-center justify-between gap-4 border-t border-emerald-500/30 bg-emerald-500/10 px-5 py-4 sm:px-6">
              <div>
                <p className="text-sm font-bold text-emerald-300">
                  = Net Closing Cash Balance
                </p>
                <p className="text-xs text-emerald-200/75 tabular-nums">
                  Total Deductions: PKR {formatPKR(summary.totalOutflow)} (Deposits{' '}
                  {formatPKR(summary.cashDepositOnly + summary.onlineTransfers)} + Expenses{' '}
                  {formatPKR(summary.expenses)}
                  {summary.cashPurchases > 0
                    ? ` + Cash Purch. ${formatPKR(summary.cashPurchases)}`
                    : ''}
                  )
                </p>
              </div>
              <p className="font-mono text-xl font-bold text-emerald-300 tabular-nums whitespace-nowrap">
                PKR {formatPKR(summary.closingBalance)}
              </p>
            </div>
          </div>
        </div>

        {/* Right: Quick Actions + Debtor Receipts & Bank Split */}
        <div className="xl:col-span-5 space-y-6">
          {/* Quick Entry Actions */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <h3 className="font-display text-sm font-semibold text-white">Quick Actions</h3>
            <div className="mt-3.5 grid grid-cols-2 gap-2.5">
              <button
                onClick={onOpenNewSale}
                className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-3.5 py-2.5 text-left text-xs font-semibold text-emerald-300 transition hover:-translate-y-0.5 hover:bg-emerald-500/20"
              >
                <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                <span>New Sale Bill</span>
              </button>
              <button
                onClick={onOpenReceivePayment}
                className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-800"
              >
                <Users className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Debtor Receipt</span>
              </button>
              <button
                onClick={onOpenNewDeposit}
                className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-800"
              >
                <Landmark className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span>Log Deposit</span>
              </button>
              <button
                onClick={onOpenNewExpense}
                className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-200 transition hover:-translate-y-0.5 hover:bg-slate-800"
              >
                <ReceiptText className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>Record Expense</span>
              </button>
              <button
                onClick={onOpenNewKarachiShipment}
                className="col-span-2 flex items-center justify-between rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-left text-xs font-semibold text-sky-300 transition hover:-translate-y-0.5 hover:bg-sky-500/20"
              >
                <span className="inline-flex items-center gap-2">
                  <Truck className="h-3.5 w-3.5 shrink-0" />
                  <span>Send Shipment to Karachi (Deducts Stock)</span>
                </span>
                <Plus className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          </div>

          {/* Itemized Debtor Receipts */}
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <h3 className="font-display text-sm font-semibold text-white">
                Cash Received from Debtors
              </h3>
              <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                PKR {formatPKR(summary.receivedFromDebtors)}
              </span>
            </div>
            <div className="max-h-56 divide-y divide-slate-800/80 overflow-y-auto">
              {scopedPayments.length > 0 ? (
                scopedPayments.map((p) => {
                  const party = partyMap.get(p.partyId);
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs transition hover:bg-slate-800/30"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-100">
                          {party
                            ? party.name
                            : p.partyId === 'unallocated_sync'
                              ? 'Unallocated Debtor Receipt (CSV Sync)'
                              : p.partyId}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {selectedDate === 'ALL' ? `${formatDisplayDate(p.date)} · ` : ''}
                          {p.method}
                          {p.notes ? ` · ${p.notes}` : ''}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-emerald-400 tabular-nums whitespace-nowrap">
                        {formatPKR(p.amount)}
                      </span>
                    </div>
                  );
                })
              ) : (
                <p className="px-5 py-6 text-center text-xs text-slate-500">
                  No debtor receipts for this date.
                </p>
              )}
            </div>
          </div>

          {/* Deposits vs Online Transfers Split */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">
                Deposits &amp; Online Split
              </h3>
              <button
                onClick={() => onNavigate('cash')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 transition hover:text-emerald-300"
              >
                Open Cash Ledger <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-3.5 grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                <p className="text-xs font-medium text-slate-400">Cash Deposit</p>
                <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                  {formatPKR(summary.cashDepositOnly)}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {formatChannelSummary(depositBreakdown.cashByChannel)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
                <p className="text-xs font-medium text-slate-400">Online Transfers</p>
                <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                  {formatPKR(summary.onlineTransfers)}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {formatChannelSummary(depositBreakdown.onlineByChannel)}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Secondary Branch Snapshot Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          onClick={() => onNavigate('stock')}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-left transition hover:-translate-y-0.5 hover:border-slate-700 hover:bg-slate-800/40"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Flower Stock in Chiller</span>
            <Flower2 className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-white tabular-nums">
            {formatNumber(stockTotals.closing)}{' '}
            <span className="text-xs font-normal text-slate-400">stems</span>
          </p>
        </button>

        <button
          onClick={() => onNavigate('karachi')}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-left transition hover:-translate-y-0.5 hover:border-slate-700 hover:bg-slate-800/40"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Sent to Karachi</span>
            <Truck className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-white tabular-nums">
            {formatNumber(selectedDate === 'ALL' ? stockTotals.sentToKarachi : scopedKarachiStems)}{' '}
            <span className="text-xs font-normal text-slate-400">
              stems {selectedDate === 'ALL' ? 'total' : 'on date'}
            </span>
          </p>
        </button>

        <button
          onClick={() => onNavigate('parties')}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-left transition hover:-translate-y-0.5 hover:border-slate-700 hover:bg-slate-800/40"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Party Receivables</span>
            <Users className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-white tabular-nums">
            PKR {formatPKR(totalReceivables)}
          </p>
        </button>

        <button
          onClick={() => onNavigate('reports')}
          className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-left transition hover:-translate-y-0.5 hover:border-slate-700 hover:bg-slate-800/40"
        >
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-xs font-medium">Reports &amp; Exports</span>
            <Printer className="h-4 w-4 text-slate-300" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-white tabular-nums">
            {formatNumber(dates.length)}{' '}
            <span className="text-xs font-normal text-slate-400">
              active {dates.length === 1 ? 'day' : 'days'}
            </span>
          </p>
        </button>
      </div>

      {/* All-Dates Daily Report Comparison Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Daily Report Summary — All Dates
            </h2>
            <p className="text-xs text-slate-400">
              Click any date row to view its itemized breakdown above
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 text-right font-semibold">Opening Bal</th>
                <th className="px-4 py-3 text-right font-semibold">+ Debtors Recv</th>
                <th className="px-4 py-3 text-right font-semibold">+ Cash Sale</th>
                <th className="px-4 py-3 text-right font-semibold">= Total</th>
                <th className="px-4 py-3 text-right font-semibold">− Cash Deposit</th>
                <th className="px-4 py-3 text-right font-semibold">− Online Transfer</th>
                <th className="px-4 py-3 text-right font-semibold">− Expenses</th>
                <th className="px-4 py-3 text-right font-semibold">Closing Bal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {cashRows.map((row) => {
                const rowTotal = row.openingBalance + row.receivedFromDebtors + row.cashSales;
                const isSelected = selectedDate === row.date;
                return (
                  <tr
                    key={row.date}
                    onClick={() => setSelectedDate(row.date)}
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-4 py-3 font-medium text-white whitespace-nowrap">
                      {formatDisplayDate(row.date)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {formatPKR(row.openingBalance)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                      {row.receivedFromDebtors > 0 ? formatPKR(row.receivedFromDebtors) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                      {row.cashSales > 0 ? formatPKR(row.cashSales) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-white tabular-nums">
                      {formatPKR(rowTotal)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                      {row.cashDepositOnly > 0 ? formatPKR(row.cashDepositOnly) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                      {row.onlineTransfers > 0 ? formatPKR(row.onlineTransfers) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                      {row.expenses > 0 ? formatPKR(row.expenses) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-emerald-300 tabular-nums">
                      {formatPKR(row.closingBalance)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-800 bg-slate-950/60 font-semibold text-white">
                <td className="px-4 py-3">Period Totals</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatPKR(state.config.openingCashBalance)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                  {formatPKR(periodTotals.receivedFromDebtors)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                  {formatPKR(periodTotals.cashSales)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatPKR(
                    state.config.openingCashBalance +
                      periodTotals.receivedFromDebtors +
                      periodTotals.cashSales
                  )}
                </td>
                <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                  {formatPKR(periodTotals.cashDepositOnly)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                  {formatPKR(periodTotals.onlineTransfers)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                  {formatPKR(periodTotals.expenses)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                  {formatPKR(
                    cashRows.length > 0
                      ? cashRows[cashRows.length - 1].closingBalance
                      : state.config.openingCashBalance
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
