import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Calculator,
  Check,
  Copy,
  FileText,
  Info,
  PackagePlus,
  Pencil,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  KarachiShipment,
  LedgerState,
  PurchaseRecord,
  WastageAction,
  WastageEntry,
} from '../types/ledger';
import {
  computeStockReconciliation,
  filterWastageEntries,
  formatDisplayDate,
  formatNumber,
  formatPKR,
  getAllActiveDates,
  getPurchaseTotalCost,
  getPurchaseTotalUnits,
  getWastageLossValue,
  getWastageUnitCostInfo,
  isWastageClaimAction,
  WASTAGE_ACTIONS,
  WASTAGE_CATEGORIES,
  WASTAGE_STAGES,
} from '../utils/ledgerEngine';
import { SYNC_SUMMARY_VARIETY_ID } from '../utils/cashLedgerSync';
import {
  buildStockPurchasesReportHtml,
  buildWastageLogReportHtml,
  buildWastageVoucherHtml,
  PrintDocument,
} from '../utils/printHelper';
import { ProofRowButton } from './ProofAttachmentControls';
import { StockCalculatorView } from './StockCalculatorView';
import { KarachiShipmentsView } from './KarachiShipmentsView';

export type StockPurchasesSubTab = 'STOCK' | 'PURCHASES' | 'WASTAGE' | 'CALCULATOR' | 'KARACHI';

interface StockPurchasesViewProps {
  state: LedgerState;
  workingDate: string;
  subTab?: StockPurchasesSubTab;
  onChangeSubTab?: (tab: StockPurchasesSubTab) => void;
  onOpenNewPurchase: () => void;
  onOpenLogWastage: () => void;
  onOpenSendKarachi: (preselectVarietyId?: string) => void;
  onEditPurchase: (purchase: PurchaseRecord) => void;
  onDeletePurchase: (id: string) => void;
  onEditWastage: (entry: WastageEntry) => void;
  onDeleteWastage: (id: string) => void;
  onDeleteKarachiShipment: (shipment: KarachiShipment) => void;
  onAttachWastageProof: (entry: WastageEntry, file: File) => Promise<void> | void;
  onViewWastageProof: (entry: WastageEntry) => void;
  onUpdateOpeningStock: (varietyId: string, openingStock: number) => void;
  onPrintReport: (doc: PrintDocument) => void;
  registerPrintHandler: (handler: () => void) => void;
  onNotify?: (message: string) => void;
}

function getActionBadgeClass(action?: WastageAction): string {
  switch (action) {
    case 'Supplier Claim':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
    case 'Pending Inspection':
      return 'border-sky-500/30 bg-sky-500/10 text-sky-300';
    case 'Re-trimmed (Partial)':
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    case 'Composted / Donated':
      return 'border-teal-500/30 bg-teal-500/10 text-teal-300';
    default:
      return 'border-slate-700 bg-slate-800/80 text-slate-300';
  }
}

export const StockPurchasesView: React.FC<StockPurchasesViewProps> = ({
  state,
  workingDate,
  subTab: controlledSubTab,
  onChangeSubTab,
  onOpenNewPurchase,
  onOpenLogWastage,
  onOpenSendKarachi,
  onEditPurchase,
  onDeletePurchase,
  onEditWastage,
  onDeleteWastage,
  onDeleteKarachiShipment,
  onAttachWastageProof,
  onViewWastageProof,
  onUpdateOpeningStock,
  onPrintReport,
  registerPrintHandler,
  onNotify,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<StockPurchasesSubTab>('STOCK');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (next: StockPurchasesSubTab) => {
    setInternalSubTab(next);
    onChangeSubTab?.(next);
  };
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [editingOpeningId, setEditingOpeningId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState<string>('0');

  // Detailed Wastage Log filters
  const [wastageDateFilter, setWastageDateFilter] = useState<string>('ALL');
  const [wastageVarietyFilter, setWastageVarietyFilter] = useState<string>('ALL');
  const [wastageCategoryFilter, setWastageCategoryFilter] = useState<string>('ALL');
  const [wastageStageFilter, setWastageStageFilter] = useState<string>('ALL');
  const [wastageActionFilter, setWastageActionFilter] = useState<string>('ALL');
  const [wastageSearch, setWastageSearch] = useState<string>('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  const varietyMap = useMemo(
    () => new Map(state.varieties.map((v) => [v.id, v])),
    [state.varieties]
  );
  const serviceIds = useMemo(
    () => new Set(state.varieties.filter((v) => v.isService).map((v) => v.id)),
    [state.varieties]
  );

  const wastageFilters = useMemo(
    () => ({
      dateFilter: wastageDateFilter,
      varietyFilter: wastageVarietyFilter,
      categoryFilter: wastageCategoryFilter,
      stageFilter: wastageStageFilter,
      actionFilter: wastageActionFilter,
      searchQuery: wastageSearch,
    }),
    [
      wastageDateFilter,
      wastageVarietyFilter,
      wastageCategoryFilter,
      wastageStageFilter,
      wastageActionFilter,
      wastageSearch,
    ]
  );

  const hasActiveWastageFilters =
    wastageDateFilter !== 'ALL' ||
    wastageVarietyFilter !== 'ALL' ||
    wastageCategoryFilter !== 'ALL' ||
    wastageStageFilter !== 'ALL' ||
    wastageActionFilter !== 'ALL' ||
    wastageSearch.trim().length > 0;

  const resetWastageFilters = () => {
    setWastageDateFilter('ALL');
    setWastageVarietyFilter('ALL');
    setWastageCategoryFilter('ALL');
    setWastageStageFilter('ALL');
    setWastageActionFilter('ALL');
    setWastageSearch('');
  };

  const handlePrintStock = useCallback(() => {
    const html = buildStockPurchasesReportHtml(state, { dateFilter });
    const suffix = dateFilter === 'ALL' ? 'cumulative' : dateFilter;
    onPrintReport({
      title: 'Stock Reconciliation & Purchases Report',
      subtitle: `White-paper printable format · ${state.config.companyName}`,
      filename: `gulf-stock-purchases-${suffix}.html`,
      html,
    });
  }, [state, dateFilter, onPrintReport]);

  const handlePrintWastage = useCallback(() => {
    const html = buildWastageLogReportHtml(state, wastageFilters);
    const suffix = wastageDateFilter === 'ALL' ? 'all-dates' : wastageDateFilter;
    onPrintReport({
      title: 'Wastage & Damage Log Report',
      subtitle: `White-paper printable format · ${state.config.companyName}`,
      filename: `gulf-wastage-log-${suffix}.html`,
      html,
    });
  }, [state, wastageFilters, wastageDateFilter, onPrintReport]);

  const handlePrintWastageVoucher = useCallback(
    (entry: WastageEntry) => {
      const varietyName = varietyMap.get(entry.varietyId)?.name || entry.varietyId;
      const html = buildWastageVoucherHtml(state, entry);
      const shortId = entry.id.slice(-5).toUpperCase();
      onPrintReport({
        title: `Wastage Voucher · ${varietyName}`,
        subtitle: `${formatDisplayDate(entry.date)} · ${formatNumber(entry.units)} stems`,
        filename: `gulf-wastage-voucher-${entry.date}-${shortId}.html`,
        html,
      });
    },
    [state, varietyMap, onPrintReport]
  );

  const handleHeaderPrint = useCallback(() => {
    if (subTab === 'WASTAGE') {
      handlePrintWastage();
    } else {
      handlePrintStock();
    }
  }, [subTab, handlePrintWastage, handlePrintStock]);

  useEffect(() => {
    if (subTab === 'CALCULATOR' || subTab === 'KARACHI') return;
    registerPrintHandler(handleHeaderPrint);
  }, [subTab, registerPrintHandler, handleHeaderPrint]);

  const dates = getAllActiveDates(state);
  const stockRows = computeStockReconciliation(
    state,
    dateFilter === 'ALL' ? undefined : dateFilter
  );

  const unitemizedSyncSales = state.sales.filter(
    (s) =>
      (dateFilter === 'ALL' ? true : s.date === dateFilter) &&
      s.lines.some((l) => l.varietyId === SYNC_SUMMARY_VARIETY_ID)
  );
  const unitemizedSyncTotal = unitemizedSyncSales.reduce(
    (sum, s) =>
      sum +
      s.lines
        .filter((l) => l.varietyId === SYNC_SUMMARY_VARIETY_ID)
        .reduce((ls, l) => ls + l.units * l.rate, 0),
    0
  );
  const unitemizedSyncDates = Array.from(new Set(unitemizedSyncSales.map((s) => s.date)))
    .sort()
    .map(formatDisplayDate);

  const totals = stockRows.reduce(
    (acc, r) => ({
      opening: acc.opening + r.opening,
      purchased: acc.purchased + r.purchased,
      totalAvailable: acc.totalAvailable + r.totalAvailable,
      sold: acc.sold + r.sold,
      sentToKarachi: acc.sentToKarachi + r.sentToKarachi,
      afterSold: acc.afterSold + r.afterSold,
      wastage: acc.wastage + r.wastage,
      closingBalance: acc.closingBalance + r.closingBalance,
      salesRevenue: acc.salesRevenue + r.salesRevenue,
    }),
    {
      opening: 0,
      purchased: 0,
      totalAvailable: 0,
      sold: 0,
      sentToKarachi: 0,
      afterSold: 0,
      wastage: 0,
      closingBalance: 0,
      salesRevenue: 0,
    }
  );

  // Wastage calculations & breakdowns
  const wastageDates = useMemo(
    () => Array.from(new Set(state.wastage.map((w) => w.date))).sort((a, b) => b.localeCompare(a)),
    [state.wastage]
  );

  const filteredWastage = useMemo(
    () => filterWastageEntries(state.wastage, varietyMap, wastageFilters),
    [state.wastage, varietyMap, wastageFilters]
  );

  const wastageMetrics = useMemo(() => {
    const scopedStockRows = computeStockReconciliation(
      state,
      wastageDateFilter === 'ALL' ? undefined : wastageDateFilter
    );
    const totalAvail = scopedStockRows.reduce((acc, r) => acc + Math.max(0, r.totalAvailable), 0);

    let totalStems = 0;
    let totalLoss = 0;
    let claimStems = 0;
    let claimLoss = 0;
    let claimCount = 0;
    const byVarietyMap = new Map<
      string,
      { id: string; label: string; count: number; stems: number; loss: number }
    >();
    const byCategoryMap = new Map<
      string,
      { label: string; count: number; stems: number; loss: number }
    >();

    for (const w of filteredWastage) {
      const loss = getWastageLossValue(w, varietyMap);
      totalStems += w.units;
      totalLoss += loss;
      if (isWastageClaimAction(w.actionTaken)) {
        claimStems += w.units;
        claimLoss += loss;
        claimCount += 1;
      }

      const vName = varietyMap.get(w.varietyId)?.name || w.varietyId;
      const pv = byVarietyMap.get(w.varietyId) || {
        id: w.varietyId,
        label: vName,
        count: 0,
        stems: 0,
        loss: 0,
      };
      pv.count += 1;
      pv.stems += w.units;
      pv.loss += loss;
      byVarietyMap.set(w.varietyId, pv);

      const cat = w.category || 'Other';
      const pc = byCategoryMap.get(cat) || { label: cat, count: 0, stems: 0, loss: 0 };
      pc.count += 1;
      pc.stems += w.units;
      pc.loss += loss;
      byCategoryMap.set(cat, pc);
    }

    const byVariety = Array.from(byVarietyMap.values()).sort((a, b) => b.stems - a.stems);
    const byCategory = Array.from(byCategoryMap.values()).sort((a, b) => b.stems - a.stems);
    const pctOfStock = totalAvail > 0 ? (totalStems / totalAvail) * 100 : 0;

    return {
      totalAvail,
      totalStems,
      totalLoss,
      claimStems,
      claimLoss,
      claimCount,
      pctOfStock,
      byVariety,
      byCategory,
      topCategory: byCategory[0] || null,
    };
  }, [state, wastageDateFilter, filteredWastage, varietyMap]);

  const handleCopyWastageSummary = async () => {
    const scopeText =
      wastageDateFilter === 'ALL' ? 'All Dates' : formatDisplayDate(wastageDateFilter);
    const lines: string[] = [
      `*${state.config.companyName} — Wastage & Damage Log*`,
      `Scope: ${scopeText}`,
      `Total Lost: ${formatNumber(wastageMetrics.totalStems)} stems (${filteredWastage.length} ${
        filteredWastage.length === 1 ? 'entry' : 'entries'
      })`,
      `Est. Loss Value: PKR ${formatPKR(wastageMetrics.totalLoss)}`,
    ];
    if (wastageMetrics.claimCount > 0) {
      lines.push(
        `Supplier Claims / Pending: ${formatNumber(wastageMetrics.claimStems)} stems (PKR ${formatPKR(
          wastageMetrics.claimLoss
        )})`
      );
    }
    if (wastageMetrics.byVariety.length > 0) {
      lines.push('', '*By Variety:*');
      for (const v of wastageMetrics.byVariety) {
        lines.push(`• ${v.label}: ${formatNumber(v.stems)} stems (PKR ${formatPKR(v.loss)})`);
      }
    }
    if (filteredWastage.length > 0) {
      lines.push('', '*Entries:*');
      for (const w of filteredWastage) {
        const vName = varietyMap.get(w.varietyId)?.name || w.varietyId;
        const colorPart = w.color ? ` (${w.color})` : '';
        const catPart = w.category ? ` · ${w.category}` : '';
        const awbPart = w.supplierOrAwb ? ` · ${w.supplierOrAwb}` : '';
        const actPart = w.actionTaken ? ` [${w.actionTaken}]` : '';
        const lossVal = getWastageLossValue(w, varietyMap);
        lines.push(
          `• ${formatDisplayDate(w.date)} — ${vName}${colorPart}: ${formatNumber(
            w.units
          )} stems (PKR ${formatPKR(lossVal)})${catPart}${awbPart}${actPart} — ${w.reason}`
        );
      }
    }
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSummary(true);
      onNotify?.('Wastage summary copied for WhatsApp');
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      onNotify?.('Could not copy summary to clipboard');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Stock and purchases sections"
          className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'STOCK'}
            onClick={() => setSubTab('STOCK')}
            className={`relative rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'STOCK'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'STOCK' && (
              <motion.span
                layoutId="stock-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <span className="relative z-10">Stock Reconciliation</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'PURCHASES'}
            onClick={() => setSubTab('PURCHASES')}
            className={`relative rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'PURCHASES'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'PURCHASES' && (
              <motion.span
                layoutId="stock-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <span className="relative z-10">AWB Purchases ({state.purchases.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'WASTAGE'}
            onClick={() => setSubTab('WASTAGE')}
            className={`relative rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'WASTAGE'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'WASTAGE' && (
              <motion.span
                layoutId="stock-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <span className="relative z-10">Wastage Log ({state.wastage.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'CALCULATOR'}
            onClick={() => setSubTab('CALCULATOR')}
            className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'CALCULATOR'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'CALCULATOR' && (
              <motion.span
                layoutId="stock-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <Calculator className="relative z-10 h-3.5 w-3.5" />
            <span className="relative z-10">Stock Calculator</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'KARACHI'}
            onClick={() => setSubTab('KARACHI')}
            className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'KARACHI'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'KARACHI' && (
              <motion.span
                layoutId="stock-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <Truck className="relative z-10 h-3.5 w-3.5" />
            <span className="relative z-10">
              Shipments to Karachi ({(state.karachiShipments || []).length})
            </span>
          </button>
        </div>

        {subTab !== 'CALCULATOR' && subTab !== 'KARACHI' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleHeaderPrint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              {subTab === 'WASTAGE' ? 'Print Wastage Log' : 'Print Report'}
            </button>
            <button
              onClick={() => onOpenSendKarachi()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Truck className="h-3.5 w-3.5 text-sky-400" />
              Send to Karachi
            </button>
            <button
              onClick={onOpenLogWastage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
              Log Wastage
            </button>
            <button
              onClick={onOpenNewPurchase}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              <PackagePlus className="h-3.5 w-3.5" />
              Log AWB Purchase
            </button>
          </div>
        )}
      </div>

      <div key={subTab} className="animate-view-enter">
      {subTab === 'STOCK' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Flower Stock Reconciliation
              </h2>
              <p className="text-xs text-slate-400">
                Opening + Purchases − Sold − Sent to Karachi − Wastage = Remaining Balance ({formatNumber(totals.closingBalance)} stems in chiller)
              </p>
            </div>
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">Cumulative Period (All Dates)</option>
              {dates.map((d) => (
                <option key={d} value={d}>
                  Single Day: {formatDisplayDate(d)}
                </option>
              ))}
            </select>
          </div>

          {unitemizedSyncSales.length > 0 && unitemizedSyncTotal > 0 && (
            <div className="flex items-start gap-2.5 border-b border-slate-800 bg-amber-500/5 px-5 py-2.5 text-xs text-amber-200/90">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <p>
                <span className="font-mono font-semibold text-amber-200">
                  PKR {formatPKR(unitemizedSyncTotal)}
                </span>{' '}
                in cash sales ({unitemizedSyncDates.join(', ')}) was imported from a Cash Ledger
                summary without flower stem quantities. Enter itemized cash bills in{' '}
                <span className="font-semibold text-white">Sales &amp; Billing</span> (or adjust
                opening stock above) to reflect exact stem deductions.
              </p>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                  <th className="px-4 py-3 font-semibold">Variety</th>
                  <th className="px-4 py-3 text-right font-semibold">Opening</th>
                  <th className="px-4 py-3 text-right font-semibold">+ Purchased</th>
                  <th className="px-4 py-3 text-right font-semibold">Total Stock</th>
                  <th className="px-4 py-3 text-right font-semibold">- Sold</th>
                  <th className="px-4 py-3 text-right font-semibold">- Sent KHI</th>
                  <th className="px-4 py-3 text-right font-semibold">After Out</th>
                  <th className="px-4 py-3 text-right font-semibold">- Wastage</th>
                  <th className="px-4 py-3 text-right font-semibold">Closing Bal</th>
                  <th className="px-4 py-3 text-right font-semibold">Sales Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {stockRows.map((row) => {
                  const isEditing = editingOpeningId === row.variety.id;
                  return (
                    <tr key={row.variety.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-100">{row.variety.name}</div>
                        <div className="text-[11px] text-slate-400">{row.variety.shortLabel}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {dateFilter === 'ALL' && isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              value={editingValue}
                              onChange={(e) => setEditingValue(e.target.value)}
                              className="w-20 rounded border border-emerald-500 bg-slate-950 px-1.5 py-0.5 text-right font-mono text-xs text-slate-100 focus:outline-none"
                            />
                            <button
                              onClick={() => {
                                onUpdateOpeningStock(
                                  row.variety.id,
                                  Math.max(0, Number(editingValue) || 0)
                                );
                                setEditingOpeningId(null);
                              }}
                              className="text-[11px] font-semibold text-emerald-400 hover:underline"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => {
                              if (dateFilter !== 'ALL') return;
                              setEditingOpeningId(row.variety.id);
                              setEditingValue(String(row.variety.openingStock));
                            }}
                            disabled={dateFilter !== 'ALL'}
                            className={
                              dateFilter === 'ALL'
                                ? 'hover:text-emerald-400 hover:underline'
                                : 'cursor-default'
                            }
                            title={
                              dateFilter === 'ALL'
                                ? 'Click to edit Dec 1 opening stock'
                                : 'Switch to Cumulative Period to edit base opening stock'
                            }
                          >
                            {formatNumber(row.opening)}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-emerald-400 tabular-nums">
                        {row.purchased > 0 ? formatNumber(row.purchased) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-200 tabular-nums">
                        {formatNumber(row.totalAvailable)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {row.sold > 0 ? formatNumber(row.sold) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-sky-300 tabular-nums">
                        {row.sentToKarachi > 0 ? formatNumber(row.sentToKarachi) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {formatNumber(row.afterSold)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-rose-400 tabular-nums">
                        {row.wastage > 0 ? formatNumber(row.wastage) : '—'}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${
                          row.closingBalance < 0 ? 'text-rose-400' : 'text-white'
                        }`}
                      >
                        {formatNumber(row.closingBalance)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                        {row.salesRevenue > 0 ? formatPKR(row.salesRevenue) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-800 bg-slate-950/60 font-semibold text-white">
                  <td className="px-4 py-3">Total Stems</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatNumber(totals.opening)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                    {formatNumber(totals.purchased)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatNumber(totals.totalAvailable)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatNumber(totals.sold)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-sky-300 tabular-nums">
                    {formatNumber(totals.sentToKarachi)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatNumber(totals.afterSold)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                    {formatNumber(totals.wastage)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                    {formatNumber(totals.closingBalance)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatPKR(totals.salesRevenue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {subTab === 'PURCHASES' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900">
          <div className="border-b border-slate-800 px-5 py-4">
            <h2 className="font-display text-base font-semibold text-white">
              Incoming Stock &amp; AWB Purchases
            </h2>
            <p className="text-xs text-slate-400">
              Malaysia, Kap Lok, Fresh Ex, and local shipments · Cash purchases auto-deduct from Cash Ledger
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Supplier</th>
                  <th className="px-4 py-3 font-semibold">AWB #</th>
                  <th className="px-4 py-3 font-semibold">Payment</th>
                  <th className="px-4 py-3 font-semibold">Varieties Received</th>
                  <th className="px-4 py-3 text-right font-semibold">Total Stems</th>
                  <th className="px-4 py-3 text-right font-semibold">Total Cost</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {state.purchases
                  .slice()
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .map((p) => (
                    <tr key={p.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {formatDisplayDate(p.date)}
                      </td>
                      <td className="px-4 py-3 font-semibold text-white">{p.supplier}</td>
                      <td className="px-4 py-3 font-mono text-slate-300">{p.awbNo || '—'}</td>
                      <td className="px-4 py-3 text-slate-300">{p.paymentMode}</td>
                      <td className="px-4 py-3 text-slate-400">
                        {p.lines
                          .map(
                            (l) =>
                              `${varietyMap.get(l.varietyId)?.name || l.varietyId} (${formatNumber(l.units)})`
                          )
                          .join(' · ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-100 tabular-nums">
                        {formatNumber(getPurchaseTotalUnits(p, serviceIds))}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-white tabular-nums">
                        {formatPKR(getPurchaseTotalCost(p))}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => onEditPurchase(p)}
                          className="mr-1 rounded p-1 text-slate-400 hover:bg-amber-500/10 hover:text-amber-300"
                          title="Edit AWB purchase"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeletePurchase(p.id)}
                          className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                          title="Delete AWB purchase"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                {state.purchases.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      No incoming AWB purchases recorded yet for December 2026. Click &quot;Log AWB Purchase&quot; to add a shipment.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'WASTAGE' && (
        <div className="space-y-4">
          {/* 4 KPI Summary Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Total Stems Lost
              </div>
              <div className="mt-1.5 font-mono text-xl font-bold text-rose-400 tabular-nums">
                {formatNumber(wastageMetrics.totalStems)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                {wastageMetrics.pctOfStock.toFixed(2)}% of{' '}
                {formatNumber(wastageMetrics.totalAvail)} total stock
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Estimated Loss Value
              </div>
              <div className="mt-1.5 font-mono text-xl font-bold text-white tabular-nums">
                PKR {formatPKR(wastageMetrics.totalLoss)}
              </div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                {formatNumber(filteredWastage.length)}{' '}
                {filteredWastage.length === 1 ? 'entry' : 'entries'}
                {hasActiveWastageFilters ? ` of ${state.wastage.length}` : ''}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Top Damage Cause
              </div>
              <div className="mt-1.5 truncate text-base font-bold text-slate-100">
                {wastageMetrics.topCategory ? wastageMetrics.topCategory.label : '—'}
              </div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                {wastageMetrics.topCategory
                  ? `${formatNumber(wastageMetrics.topCategory.stems)} stems · PKR ${formatPKR(
                      wastageMetrics.topCategory.loss
                    )}`
                  : 'No recorded causes yet'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Supplier Claims
              </div>
              <div className="mt-1.5 font-mono text-xl font-bold text-amber-300 tabular-nums">
                {formatNumber(wastageMetrics.claimStems)} stems
              </div>
              <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                PKR {formatPKR(wastageMetrics.claimLoss)} · {wastageMetrics.claimCount} claim /
                pending
              </div>
            </div>
          </div>

          {/* Breakdown Row */}
          {filteredWastage.length > 0 && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                    Breakdown by Variety
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {wastageMetrics.byVariety.length}{' '}
                    {wastageMetrics.byVariety.length === 1 ? 'variety' : 'varieties'}
                  </span>
                </div>
                <div className="divide-y divide-slate-800/70 text-xs">
                  {wastageMetrics.byVariety.slice(0, 6).map((row) => {
                    const share =
                      wastageMetrics.totalStems > 0
                        ? ((row.stems / wastageMetrics.totalStems) * 100).toFixed(1)
                        : '0.0';
                    return (
                      <div key={row.id} className="flex items-center justify-between gap-2 py-1.5">
                        <span className="truncate font-medium text-slate-200">{row.label}</span>
                        <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums">
                          <span className="text-rose-400">{formatNumber(row.stems)} stems</span>
                          <span className="w-11 text-right text-slate-400">{share}%</span>
                          <span className="w-24 text-right text-slate-200">
                            PKR {formatPKR(row.loss)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                    Breakdown by Damage Category
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {wastageMetrics.byCategory.length}{' '}
                    {wastageMetrics.byCategory.length === 1 ? 'cause' : 'causes'}
                  </span>
                </div>
                <div className="divide-y divide-slate-800/70 text-xs">
                  {wastageMetrics.byCategory.slice(0, 6).map((row) => {
                    const share =
                      wastageMetrics.totalStems > 0
                        ? ((row.stems / wastageMetrics.totalStems) * 100).toFixed(1)
                        : '0.0';
                    return (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-2 py-1.5"
                      >
                        <span className="truncate font-medium text-slate-200">{row.label}</span>
                        <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums">
                          <span className="text-amber-300">{formatNumber(row.stems)} stems</span>
                          <span className="w-11 text-right text-slate-400">{share}%</span>
                          <span className="w-24 text-right text-slate-200">
                            PKR {formatPKR(row.loss)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Register Card */}
          <div className="rounded-xl border border-slate-800 bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Damaged &amp; Wastage Stems Log
                </h2>
                <p className="text-xs text-slate-400">
                  {hasActiveWastageFilters
                    ? `Showing ${filteredWastage.length} of ${state.wastage.length} entries · Filtered view prints exactly as shown`
                    : `${state.wastage.length} ${
                        state.wastage.length === 1 ? 'entry' : 'entries'
                      } · Wastage stems deduct directly from chiller stock reconciliation`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyWastageSummary()}
                  disabled={filteredWastage.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 text-slate-400" />
                      Copy Summary
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handlePrintWastage}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Wastage Log
                </button>
                <button
                  type="button"
                  onClick={onOpenLogWastage}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 whitespace-nowrap"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Log Wastage
                </button>
              </div>
            </div>

            {/* Filter Strip */}
            <div className="grid grid-cols-1 gap-2 border-b border-slate-800 bg-slate-950/40 px-5 py-3 sm:grid-cols-2 lg:grid-cols-6">
              <select
                aria-label="Filter by date"
                value={wastageDateFilter}
                onChange={(e) => setWastageDateFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">All Dates</option>
                {wastageDates.map((d) => (
                  <option key={d} value={d}>
                    {formatDisplayDate(d)}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by variety"
                value={wastageVarietyFilter}
                onChange={(e) => setWastageVarietyFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">All Varieties</option>
                {state.varieties
                  .filter((v) => !v.isService)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>

              <select
                aria-label="Filter by damage category"
                value={wastageCategoryFilter}
                onChange={(e) => setWastageCategoryFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">All Categories</option>
                {WASTAGE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by stage"
                value={wastageStageFilter}
                onChange={(e) => setWastageStageFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">All Stages</option>
                {WASTAGE_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by action"
                value={wastageActionFilter}
                onChange={(e) => setWastageActionFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">All Actions</option>
                {WASTAGE_ACTIONS.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    placeholder="AWB, color, reason, staff..."
                    value={wastageSearch}
                    onChange={(e) => setWastageSearch(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                {hasActiveWastageFilters && (
                  <button
                    type="button"
                    onClick={resetWastageFilters}
                    title="Reset filters"
                    className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Date</th>
                    <th className="px-4 py-3 font-semibold">Variety &amp; Color</th>
                    <th className="px-4 py-3 font-semibold">Category &amp; Stage</th>
                    <th className="px-4 py-3 font-semibold">Supplier / AWB</th>
                    <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                      Stems Lost
                    </th>
                    <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                      Est. Loss (PKR)
                    </th>
                    <th className="px-4 py-3 font-semibold">Action &amp; By</th>
                    <th className="px-4 py-3 font-semibold">Reason &amp; Notes</th>
                    <th className="px-4 py-3 font-semibold">Photo</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {filteredWastage.map((w) => {
                    const varietyName = varietyMap.get(w.varietyId)?.name || w.varietyId;
                    const { rate, isEstimated } = getWastageUnitCostInfo(w, varietyMap);
                    const lossValue = getWastageLossValue(w, varietyMap);
                    return (
                      <tr key={w.id} className="align-top hover:bg-slate-800/40">
                        <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                          {formatDisplayDate(w.date)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-white">{varietyName}</div>
                          {w.color && (
                            <div className="mt-0.5 text-[11px] text-slate-400">{w.color}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-200">
                            {w.category || 'Other'}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {w.stage || 'Chiller Storage'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-300">
                          {w.supplierOrAwb || <span className="text-slate-600">—</span>}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-rose-400 tabular-nums whitespace-nowrap">
                          {formatNumber(w.units)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-100">
                            {formatPKR(lossValue)}
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-500">
                            {isEstimated ? 'est. ' : ''}@{formatPKR(rate)}/stem
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded border px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${getActionBadgeClass(
                              w.actionTaken
                            )}`}
                          >
                            {w.actionTaken || 'Discarded'}
                          </span>
                          {w.reportedBy && (
                            <div className="mt-1 text-[11px] text-slate-400">
                              By: {w.reportedBy}
                            </div>
                          )}
                        </td>
                        <td className="max-w-xs px-4 py-3">
                          <div className="text-slate-200">{w.reason}</div>
                          {w.notes && (
                            <div className="mt-0.5 text-[11px] leading-snug text-slate-400">
                              {w.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <ProofRowButton
                            proof={w.proof}
                            onView={() => onViewWastageProof(w)}
                            onQuickAttach={(file) => onAttachWastageProof(w, file)}
                            compact
                          />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handlePrintWastageVoucher(w)}
                            className="mr-1 rounded p-1 text-slate-400 hover:bg-emerald-500/10 hover:text-emerald-300"
                            title="Print single damage / claim voucher"
                          >
                            <FileText className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditWastage(w)}
                            className="mr-1 rounded p-1 text-slate-400 hover:bg-amber-500/10 hover:text-amber-300"
                            title="Edit wastage entry"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteWastage(w.id)}
                            className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                            title="Remove wastage entry"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredWastage.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                        {state.wastage.length === 0 ? (
                          'No flower wastage recorded yet. Click "Log Wastage" to record damaged stems with category, cost, supplier/AWB, and photo proof.'
                        ) : (
                          <div className="space-y-2">
                            <p>No wastage entries match the active filters.</p>
                            <button
                              type="button"
                              onClick={resetWastageFilters}
                              className="text-xs font-semibold text-emerald-400 hover:underline"
                            >
                              Reset all filters
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
                {filteredWastage.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-800 bg-slate-950/60 font-semibold text-white">
                      <td colSpan={4} className="px-4 py-3">
                        Filtered Total ({filteredWastage.length}{' '}
                        {filteredWastage.length === 1 ? 'entry' : 'entries'})
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums whitespace-nowrap">
                        {formatNumber(wastageMetrics.totalStems)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-white tabular-nums whitespace-nowrap">
                        PKR {formatPKR(wastageMetrics.totalLoss)}
                      </td>
                      <td colSpan={4} className="px-4 py-3" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'CALCULATOR' && (
        <StockCalculatorView
          state={state}
          workingDate={workingDate}
          onNotify={(msg) => onNotify?.(msg)}
          onPrintReport={onPrintReport}
          registerPrintHandler={registerPrintHandler}
        />
      )}

      {subTab === 'KARACHI' && (
        <KarachiShipmentsView
          state={state}
          onOpenNewShipment={(varietyId) => onOpenSendKarachi(varietyId)}
          onDeleteShipment={onDeleteKarachiShipment}
          onPrintReport={onPrintReport}
          registerPrintHandler={registerPrintHandler}
        />
      )}
      </div>
    </div>
  );
};
