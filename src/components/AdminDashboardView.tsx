import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Coins,
  FileSpreadsheet,
  Filter,
  Landmark,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  Store,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  Wallet,
} from 'lucide-react';
import {
  BranchId,
  EmployeeAccessRecord,
  LedgerState,
} from '../types/ledger';
import {
  computeDailyCashLedger,
  computePartyBalances,
  computeStockReconciliation,
  formatDisplayDate,
  formatKarachiDateTime,
  formatNumber,
  formatPKR,
  getKarachiShipmentTotalUnits,
  getKarachiTodayIso,
  getPurchaseTotalCost,
  getSaleGrossTotal,
  getServiceVarietyIds,
} from '../utils/ledgerEngine';

interface BranchDashboardSnapshot {
  branchId: BranchId;
  title: string;
  city: string;
  ledgerId: string;
  state: LedgerState | null;
  loading: boolean;
  lastUpdatedIso: string | null;
}

interface AdminDashboardViewProps {
  lahore: BranchDashboardSnapshot;
  karachi: BranchDashboardSnapshot;
  employees: EmployeeAccessRecord[];
  employeesLoading: boolean;
  employeesError: string | null;
  onOpenBranch: (branchId: BranchId) => void;
  onRefreshData: () => void;
  onUpsertEmployee: (input: {
    email: string;
    displayName?: string;
    branchId: BranchId;
    status: 'active' | 'disabled';
  }) => Promise<void>;
  onDeleteEmployee: (employee: EmployeeAccessRecord) => Promise<void>;
}

interface BranchMetrics {
  closingCash: number;
  totalSales: number;
  cashSales: number;
  creditSales: number;
  totalDeposits: number;
  totalDebtorReceipts: number;
  outstandingReceivables: number;
  closingStockStems: number;
  totalExpenses: number;
  totalPurchases: number;
  partyCount: number;
  billCount: number;
}

type ActivityType =
  | 'all'
  | 'sale'
  | 'payment'
  | 'deposit'
  | 'expense'
  | 'purchase'
  | 'wastage'
  | 'karachiShipment';

interface UnifiedActivityRow {
  id: string;
  branchId: BranchId;
  branchLabel: string;
  date: string;
  type: Exclude<ActivityType, 'all'>;
  typeLabel: string;
  refLabel: string;
  detail: string;
  amount: number;
  amountKind: 'pkr' | 'stems';
}

function computeBranchMetrics(state: LedgerState | null): BranchMetrics {
  if (!state) {
    return {
      closingCash: 0,
      totalSales: 0,
      cashSales: 0,
      creditSales: 0,
      totalDeposits: 0,
      totalDebtorReceipts: 0,
      outstandingReceivables: 0,
      closingStockStems: 0,
      totalExpenses: 0,
      totalPurchases: 0,
      partyCount: 0,
      billCount: 0,
    };
  }
  const cashRows = computeDailyCashLedger(state);
  const closingCash =
    cashRows.length > 0
      ? cashRows[cashRows.length - 1].closingBalance
      : state.config.openingCashBalance;

  let totalSales = 0;
  let cashSales = 0;
  let creditSales = 0;
  for (const s of state.sales) {
    const net = Math.max(0, getSaleGrossTotal(s) - s.discount);
    totalSales += net;
    if (s.mode === 'cash') cashSales += net;
    else creditSales += net;
  }

  const totalDeposits = state.deposits.reduce((sum, d) => sum + d.amount, 0);
  const totalDebtorReceipts = state.payments.reduce((sum, p) => sum + p.amount, 0);
  const totalExpenses = state.expenses.reduce((sum, e) => sum + e.amount, 0);
  const totalPurchases = state.purchases.reduce((sum, p) => sum + getPurchaseTotalCost(p), 0);

  const partyBalances = computePartyBalances(state);
  const outstandingReceivables = partyBalances.reduce(
    (sum, r) => sum + Math.max(0, r.closingBalance),
    0
  );

  const stockRows = computeStockReconciliation(state);
  const closingStockStems = stockRows.reduce((sum, r) => sum + r.closingBalance, 0);

  return {
    closingCash,
    totalSales,
    cashSales,
    creditSales,
    totalDeposits,
    totalDebtorReceipts,
    outstandingReceivables,
    closingStockStems,
    totalExpenses,
    totalPurchases,
    partyCount: state.parties.length,
    billCount: state.sales.length,
  };
}

function buildBranchActivityRows(
  branchId: BranchId,
  branchLabel: string,
  state: LedgerState | null
): UnifiedActivityRow[] {
  if (!state) return [];
  const partyMap = new Map(state.parties.map((p) => [p.id, p.name]));
  const varietyMap = new Map(state.varieties.map((v) => [v.id, v.name]));
  const serviceIds = getServiceVarietyIds(state.varieties);
  const rows: UnifiedActivityRow[] = [];

  for (const s of state.sales) {
    const net = Math.max(0, getSaleGrossTotal(s) - s.discount);
    const partyName = s.mode === 'cash' ? 'Cash Counter' : partyMap.get(s.partyId) || 'Credit Party';
    rows.push({
      id: `${branchId}_sale_${s.id}`,
      branchId,
      branchLabel,
      date: s.date,
      type: 'sale',
      typeLabel: s.mode === 'cash' ? 'Cash Sale' : 'Credit Sale',
      refLabel: `Bill #${s.billNo} · ${partyName}`,
      detail: `${s.lines.length} item line${s.lines.length === 1 ? '' : 's'}${s.paidCash > 0 && s.mode === 'credit' ? ` · Paid PKR ${formatPKR(s.paidCash)}` : ''}`,
      amount: net,
      amountKind: 'pkr',
    });
  }

  for (const p of state.payments) {
    const partyName = partyMap.get(p.partyId) || 'Party';
    rows.push({
      id: `${branchId}_pay_${p.id}`,
      branchId,
      branchLabel,
      date: p.date,
      type: 'payment',
      typeLabel: 'Debtor Receipt',
      refLabel: `${partyName} (${p.method})`,
      detail: p.reference || p.notes || 'Payment received from party',
      amount: p.amount,
      amountKind: 'pkr',
    });
  }

  for (const d of state.deposits) {
    rows.push({
      id: `${branchId}_dep_${d.id}`,
      branchId,
      branchLabel,
      date: d.date,
      type: 'deposit',
      typeLabel: `${d.channel} Deposit`,
      refLabel: `${d.mode}${d.reference ? ` · ${d.reference}` : ''}`,
      detail: d.partyNote || `${d.channel} transfer`,
      amount: d.amount,
      amountKind: 'pkr',
    });
  }

  for (const e of state.expenses) {
    rows.push({
      id: `${branchId}_exp_${e.id}`,
      branchId,
      branchLabel,
      date: e.date,
      type: 'expense',
      typeLabel: 'Expense',
      refLabel: e.category,
      detail: e.description || e.category,
      amount: e.amount,
      amountKind: 'pkr',
    });
  }

  for (const pur of state.purchases) {
    const cost = getPurchaseTotalCost(pur);
    rows.push({
      id: `${branchId}_pur_${pur.id}`,
      branchId,
      branchLabel,
      date: pur.date,
      type: 'purchase',
      typeLabel: 'AWB Purchase',
      refLabel: `${pur.supplier}${pur.awbNo ? ` · ${pur.awbNo}` : ''}`,
      detail: `${pur.paymentMode} · ${pur.lines.length} varieties`,
      amount: cost,
      amountKind: 'pkr',
    });
  }

  for (const w of state.wastage) {
    rows.push({
      id: `${branchId}_waste_${w.id}`,
      branchId,
      branchLabel,
      date: w.date,
      type: 'wastage',
      typeLabel: 'Wastage',
      refLabel: varietyMap.get(w.varietyId) || w.varietyId,
      detail: w.reason || w.category || 'Damaged stems',
      amount: w.units,
      amountKind: 'stems',
    });
  }

  for (const k of state.karachiShipments || []) {
    const stems = getKarachiShipmentTotalUnits(k, serviceIds);
    rows.push({
      id: `${branchId}_khi_${k.id}`,
      branchId,
      branchLabel,
      date: k.date,
      type: 'karachiShipment',
      typeLabel: 'KHI Dispatch',
      refLabel: `${k.referenceNo} (${k.transportMode})`,
      detail: k.receiverName || k.vehicleOrFlight || `${k.lines.length} varieties`,
      amount: stems,
      amountKind: 'stems',
    });
  }

  return rows;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  lahore,
  karachi,
  employees,
  employeesLoading,
  employeesError,
  onOpenBranch,
  onRefreshData,
  onUpsertEmployee,
  onDeleteEmployee,
}) => {
  const lahoreMetrics = useMemo(() => computeBranchMetrics(lahore.state), [lahore.state]);
  const karachiMetrics = useMemo(() => computeBranchMetrics(karachi.state), [karachi.state]);

  const combined = useMemo(
    () => ({
      closingCash: lahoreMetrics.closingCash + karachiMetrics.closingCash,
      totalSales: lahoreMetrics.totalSales + karachiMetrics.totalSales,
      totalDeposits: lahoreMetrics.totalDeposits + karachiMetrics.totalDeposits,
      totalDebtorReceipts:
        lahoreMetrics.totalDebtorReceipts + karachiMetrics.totalDebtorReceipts,
      outstandingReceivables:
        lahoreMetrics.outstandingReceivables + karachiMetrics.outstandingReceivables,
      closingStockStems: lahoreMetrics.closingStockStems + karachiMetrics.closingStockStems,
      totalExpenses: lahoreMetrics.totalExpenses + karachiMetrics.totalExpenses,
    }),
    [lahoreMetrics, karachiMetrics]
  );

  const todayIso = useMemo(() => getKarachiTodayIso(), []);
  const [branchFilter, setBranchFilter] = useState<'all' | BranchId>('all');
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'today' | 'custom'>('all');
  const [customDate, setCustomDate] = useState<string>(todayIso);
  const [typeFilter, setTypeFilter] = useState<ActivityType>('all');

  const allActivities = useMemo(() => {
    const lhr = buildBranchActivityRows('lahore', 'Lahore', lahore.state);
    const khi = buildBranchActivityRows('karachi', 'Karachi', karachi.state);
    return [...lhr, ...khi].sort((a, b) => b.date.localeCompare(a.date));
  }, [lahore.state, karachi.state]);

  const activeTargetDate =
    dateFilterMode === 'today' ? todayIso : dateFilterMode === 'custom' ? customDate : '';

  const filteredActivities = useMemo(() => {
    return allActivities.filter((row) => {
      if (branchFilter !== 'all' && row.branchId !== branchFilter) return false;
      if (activeTargetDate && row.date !== activeTargetDate) return false;
      if (typeFilter !== 'all' && row.type !== typeFilter) return false;
      return true;
    });
  }, [allActivities, branchFilter, activeTargetDate, typeFilter]);

  const activityTotals = useMemo(() => {
    let sales = 0;
    let receipts = 0;
    let deposits = 0;
    let expenses = 0;
    for (const r of filteredActivities) {
      if (r.type === 'sale') sales += r.amount;
      else if (r.type === 'payment') receipts += r.amount;
      else if (r.type === 'deposit') deposits += r.amount;
      else if (r.type === 'expense') expenses += r.amount;
    }
    return { sales, receipts, deposits, expenses };
  }, [filteredActivities]);

  // Employee assignment form state
  const [empEmail, setEmpEmail] = useState('');
  const [empName, setEmpName] = useState('');
  const [empBranch, setEmpBranch] = useState<BranchId>('karachi');
  const [empSubmitting, setEmpSubmitting] = useState(false);
  const [empBusyId, setEmpBusyId] = useState<string | null>(null);
  const [empFeedback, setEmpFeedback] = useState<{
    kind: 'ok' | 'err';
    message: string;
  } | null>(null);

  const handleAddEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmpFeedback(null);
    const trimmed = empEmail.trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@')) {
      setEmpFeedback({ kind: 'err', message: 'Enter a valid Gmail address.' });
      return;
    }
    setEmpSubmitting(true);
    try {
      await onUpsertEmployee({
        email: trimmed,
        displayName: empName.trim() || undefined,
        branchId: empBranch,
        status: 'active',
      });
      setEmpEmail('');
      setEmpName('');
      setEmpFeedback({
        kind: 'ok',
        message: `${trimmed} assigned to ${empBranch === 'lahore' ? 'Lahore' : 'Karachi'} branch.`,
      });
    } catch (err) {
      setEmpFeedback({
        kind: 'err',
        message: err instanceof Error ? err.message : 'Unable to save employee.',
      });
    } finally {
      setEmpSubmitting(false);
    }
  };

  const handleQuickUpdateEmployee = async (
    emp: EmployeeAccessRecord,
    patch: { branchId?: BranchId; status?: 'active' | 'disabled' }
  ) => {
    setEmpFeedback(null);
    setEmpBusyId(emp.id);
    try {
      await onUpsertEmployee({
        email: emp.email,
        displayName: emp.displayName,
        branchId: patch.branchId ?? emp.branchId,
        status: patch.status ?? emp.status,
      });
    } catch (err) {
      setEmpFeedback({
        kind: 'err',
        message: err instanceof Error ? err.message : 'Unable to update employee.',
      });
    } finally {
      setEmpBusyId(null);
    }
  };

  const handleRemoveEmployee = async (emp: EmployeeAccessRecord) => {
    setEmpFeedback(null);
    setEmpBusyId(emp.id);
    try {
      await onDeleteEmployee(emp);
      setEmpFeedback({ kind: 'ok', message: `Removed access for ${emp.email}.` });
    } catch (err) {
      setEmpFeedback({
        kind: 'err',
        message: err instanceof Error ? err.message : 'Unable to remove employee.',
      });
    } finally {
      setEmpBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              Administrator Command Center
            </span>
          </div>
          <h2 className="mt-2 font-display text-xl font-bold tracking-tight text-white">
            Combined Multi-Branch Overview
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Real-time financial, stock, and transaction telemetry across Lahore & Karachi ledgers
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefreshData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Live Sync
          </button>
          <button
            type="button"
            onClick={() => onOpenBranch('lahore')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
          >
            <span>Open Lahore</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenBranch('karachi')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
          >
            <span>Open Karachi</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Combined Totals KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>Combined Cash</span>
            <Wallet className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-2 font-display text-lg font-bold text-white tabular-nums">
            PKR {formatPKR(combined.closingCash)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">Closing cash across branches</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>Combined Sales</span>
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-2 font-display text-lg font-bold text-emerald-400 tabular-nums">
            PKR {formatPKR(combined.totalSales)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">Cash & credit invoices</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>Bank Deposits</span>
            <Landmark className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <p className="mt-2 font-display text-lg font-bold text-sky-400 tabular-nums">
            PKR {formatPKR(combined.totalDeposits)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">BAH, MBL, JazzCash & counter</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>Debtor Receipts</span>
            <Coins className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <p className="mt-2 font-display text-lg font-bold text-amber-300 tabular-nums">
            PKR {formatPKR(combined.totalDebtorReceipts)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">Recovered from parties</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>Receivables Due</span>
            <Users className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <p className="mt-2 font-display text-lg font-bold text-rose-400 tabular-nums">
            PKR {formatPKR(combined.outstandingReceivables)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">Outstanding party balances</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>Chiller Stock</span>
            <Package className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-2 font-display text-lg font-bold text-white tabular-nums">
            {formatNumber(combined.closingStockStems)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">Total stems available</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>Total Expenses</span>
            <Store className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <p className="mt-2 font-display text-lg font-bold text-slate-200 tabular-nums">
            PKR {formatPKR(combined.totalExpenses)}
          </p>
          <p className="mt-0.5 text-[10px] text-slate-500">Combined branch expenses</p>
        </div>
      </div>

      {/* Individual Branch Comparison Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[
          { snapshot: lahore, metrics: lahoreMetrics, accent: 'emerald' as const },
          { snapshot: karachi, metrics: karachiMetrics, accent: 'sky' as const },
        ].map(({ snapshot, metrics, accent }) => (
          <div
            key={snapshot.branchId}
            className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900 p-5"
          >
            <div>
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border ${
                      accent === 'emerald'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-sky-500/30 bg-sky-500/10 text-sky-400'
                    }`}
                  >
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display text-base font-bold text-white">
                        {snapshot.title}
                      </h3>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                          snapshot.loading
                            ? 'bg-amber-500/10 text-amber-300'
                            : 'bg-emerald-500/10 text-emerald-400'
                        }`}
                      >
                        {snapshot.loading ? 'Syncing...' : 'Live'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {snapshot.city} · {metrics.partyCount} parties · {metrics.billCount} bills
                      {snapshot.lastUpdatedIso
                        ? ` · Synced ${formatKarachiDateTime(snapshot.lastUpdatedIso)}`
                        : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenBranch(snapshot.branchId)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition ${
                    accent === 'emerald'
                      ? 'bg-emerald-600 hover:bg-emerald-500'
                      : 'bg-sky-600 hover:bg-sky-500'
                  }`}
                >
                  <span>Open Ledger</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Closing Cash</p>
                  <p className="mt-1 text-sm font-bold text-white tabular-nums">
                    PKR {formatPKR(metrics.closingCash)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Total Sales</p>
                  <p className="mt-1 text-sm font-bold text-emerald-400 tabular-nums">
                    PKR {formatPKR(metrics.totalSales)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Bank Deposits</p>
                  <p className="mt-1 text-sm font-bold text-sky-400 tabular-nums">
                    PKR {formatPKR(metrics.totalDeposits)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Debtor Receipts</p>
                  <p className="mt-1 text-sm font-bold text-amber-300 tabular-nums">
                    PKR {formatPKR(metrics.totalDebtorReceipts)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Outstanding Due</p>
                  <p className="mt-1 text-sm font-bold text-rose-400 tabular-nums">
                    PKR {formatPKR(metrics.outstandingReceivables)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
                  <p className="text-[11px] text-slate-400">Chiller Stock</p>
                  <p className="mt-1 text-sm font-bold text-slate-100 tabular-nums">
                    {formatNumber(metrics.closingStockStems)} stems
                  </p>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Daily Transaction Activity */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Branch Transaction Activity Feed
            </h3>
            <p className="text-xs text-slate-400">
              Live sales, debtor receipts, deposits, expenses, AWB purchases, wastage & dispatches
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 p-1">
              {(['all', 'lahore', 'karachi'] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBranchFilter(b)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    branchFilter === b
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {b === 'all' ? 'All Branches' : b === 'lahore' ? 'Lahore' : 'Karachi'}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setDateFilterMode('all')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  dateFilterMode === 'all'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                All Dates
              </button>
              <button
                type="button"
                onClick={() => setDateFilterMode('today')}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  dateFilterMode === 'today'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Today PKT
              </button>
              <button
                type="button"
                onClick={() => setDateFilterMode('custom')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  dateFilterMode === 'custom'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Calendar className="h-3 w-3" />
                Pick Date
              </button>
            </div>

            {dateFilterMode === 'custom' && (
              <input
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
            )}

            <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as ActivityType)}
                className="bg-transparent text-xs font-medium text-white focus:outline-none"
              >
                <option value="all" className="bg-slate-900">
                  All Transaction Types
                </option>
                <option value="sale" className="bg-slate-900">
                  Sale Bills
                </option>
                <option value="payment" className="bg-slate-900">
                  Debtor Receipts
                </option>
                <option value="deposit" className="bg-slate-900">
                  Bank Deposits
                </option>
                <option value="expense" className="bg-slate-900">
                  Expenses
                </option>
                <option value="purchase" className="bg-slate-900">
                  AWB Purchases
                </option>
                <option value="wastage" className="bg-slate-900">
                  Wastage
                </option>
                <option value="karachiShipment" className="bg-slate-900">
                  Karachi Dispatches
                </option>
              </select>
            </div>
          </div>
        </div>

        {/* Filtered Period Totals */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Entries</p>
            <p className="mt-0.5 text-sm font-bold text-white tabular-nums">
              {formatNumber(filteredActivities.length)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Sales</p>
            <p className="mt-0.5 text-sm font-bold text-emerald-400 tabular-nums">
              PKR {formatPKR(activityTotals.sales)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Receipts</p>
            <p className="mt-0.5 text-sm font-bold text-amber-300 tabular-nums">
              PKR {formatPKR(activityTotals.receipts)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Deposits</p>
            <p className="mt-0.5 text-sm font-bold text-sky-400 tabular-nums">
              PKR {formatPKR(activityTotals.deposits)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">Expenses</p>
            <p className="mt-0.5 text-sm font-bold text-rose-400 tabular-nums">
              PKR {formatPKR(activityTotals.expenses)}
            </p>
          </div>
        </div>

        {/* Activity Table */}
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-[11px] font-semibold text-slate-400">
              <tr>
                <th className="px-3.5 py-2.5">Date</th>
                <th className="px-3.5 py-2.5">Branch</th>
                <th className="px-3.5 py-2.5">Type</th>
                <th className="px-3.5 py-2.5">Reference / Party</th>
                <th className="px-3.5 py-2.5">Details</th>
                <th className="px-3.5 py-2.5 text-right">Amount / Qty</th>
                <th className="px-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredActivities.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-slate-500">
                    No transactions match the selected branch, date, or type filters.
                  </td>
                </tr>
              ) : (
                filteredActivities.slice(0, 120).map((row) => (
                  <tr key={row.id} className="hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-medium text-slate-200 tabular-nums">
                      {formatDisplayDate(row.date)}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-[10px] font-semibold ${
                          row.branchId === 'lahore'
                            ? 'bg-emerald-500/10 text-emerald-400'
                            : 'bg-sky-500/10 text-sky-400'
                        }`}
                      >
                        {row.branchLabel}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 font-medium text-slate-300">
                      {row.typeLabel}
                    </td>
                    <td className="max-w-[200px] truncate px-3.5 py-2.5 text-white">
                      {row.refLabel}
                    </td>
                    <td className="max-w-[240px] truncate px-3.5 py-2.5 text-slate-400">
                      {row.detail}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold text-white tabular-nums">
                      {row.amountKind === 'pkr'
                        ? `PKR ${formatPKR(row.amount)}`
                        : `${formatNumber(row.amount)} stems`}
                    </td>
                    <td className="whitespace-nowrap px-3.5 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenBranch(row.branchId)}
                        className="rounded-md border border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {filteredActivities.length > 120 && (
            <div className="border-t border-slate-800 bg-slate-950/60 px-3.5 py-2 text-[11px] text-slate-400">
              Showing latest 120 of {formatNumber(filteredActivities.length)} matching entries. Filter by date or branch to inspect older records.
            </div>
          )}
        </div>
      </div>

      {/* Employee Branch Access Management */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-col gap-2 border-b border-slate-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Authorized Branch Employees
            </h3>
            <p className="text-xs text-slate-400">
              Assign employee Gmail accounts to Lahore or Karachi. Branch records stay permanently owned by the branch even if staff accounts are changed or disabled.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-slate-300">
            <Users className="h-3.5 w-3.5 text-emerald-400" />
            {employees.filter((e) => e.status === 'active').length} Active · {employees.length} Total
          </span>
        </div>

        {/* Add Employee Form */}
        <form
          onSubmit={(e) => void handleAddEmployee(e)}
          className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-12"
        >
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-semibold text-slate-300">
              Employee Gmail Address *
            </label>
            <input
              type="email"
              required
              value={empEmail}
              onChange={(e) => setEmpEmail(e.target.value)}
              placeholder="staff.name@gmail.com"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-300">
              Staff Name (Optional)
            </label>
            <input
              type="text"
              value={empName}
              onChange={(e) => setEmpName(e.target.value)}
              placeholder="e.g. Karachi Cashier"
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-semibold text-slate-300">
              Assigned Branch
            </label>
            <select
              value={empBranch}
              onChange={(e) => setEmpBranch(e.target.value as BranchId)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
            >
              <option value="lahore">Lahore Branch Ledger</option>
              <option value="karachi">Karachi Branch Ledger</option>
            </select>
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={empSubmitting}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {empSubmitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UserPlus className="h-3.5 w-3.5" />
              )}
              <span>Assign Access</span>
            </button>
          </div>
        </form>

        {empFeedback && (
          <div
            className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium ${
              empFeedback.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{empFeedback.message}</span>
          </div>
        )}

        {employeesError && (
          <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {employeesError}
          </div>
        )}

        {/* Employees List */}
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950 text-[11px] font-semibold text-slate-400">
              <tr>
                <th className="px-3.5 py-2.5">Employee Gmail</th>
                <th className="px-3.5 py-2.5">Name</th>
                <th className="px-3.5 py-2.5">Assigned Branch</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {employeesLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                      Loading authorized employees...
                    </span>
                  </td>
                </tr>
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                    No employee Gmail accounts assigned yet. Add a Lahore or Karachi employee above.
                  </td>
                </tr>
              ) : (
                employees.map((emp) => {
                  const busy = empBusyId === emp.id;
                  return (
                    <tr key={emp.id} className="hover:bg-slate-800/40">
                      <td className="px-3.5 py-2.5 font-medium text-white">{emp.email}</td>
                      <td className="px-3.5 py-2.5 text-slate-300">
                        {emp.displayName || '—'}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <select
                          disabled={busy}
                          value={emp.branchId}
                          onChange={(e) =>
                            void handleQuickUpdateEmployee(emp, {
                              branchId: e.target.value as BranchId,
                            })
                          }
                          className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs font-medium text-white focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                        >
                          <option value="lahore">Lahore Branch</option>
                          <option value="karachi">Karachi Branch</option>
                        </select>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${
                            emp.status === 'active'
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {emp.status === 'active' ? (
                            <UserCheck className="h-3 w-3" />
                          ) : (
                            <UserX className="h-3 w-3" />
                          )}
                          {emp.status === 'active' ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleQuickUpdateEmployee(emp, {
                                status: emp.status === 'active' ? 'disabled' : 'active',
                              })
                            }
                            className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50"
                          >
                            {emp.status === 'active' ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRemoveEmployee(emp)}
                            title="Revoke and remove employee"
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
