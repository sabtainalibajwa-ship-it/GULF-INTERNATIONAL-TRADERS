import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { FileText, Flower2, Package, Plus, Printer, Trash2, Truck } from 'lucide-react';
import { KarachiShipment, LedgerState } from '../types/ledger';
import {
  computeStockReconciliation,
  formatDisplayDate,
  formatNumber,
  formatPKR,
  getAllActiveDates,
  getKarachiShipmentEstimatedValue,
  getKarachiShipmentTotalUnits,
} from '../utils/ledgerEngine';
import {
  buildKarachiChallanHtml,
  buildKarachiShipmentsReportHtml,
  PrintDocument,
} from '../utils/printHelper';

interface KarachiShipmentsViewProps {
  state: LedgerState;
  onOpenNewShipment: (preselectVarietyId?: string) => void;
  onDeleteShipment: (shipment: KarachiShipment) => void;
  onPrintReport: (doc: PrintDocument) => void;
  registerPrintHandler: (handler: () => void) => void;
}

export const KarachiShipmentsView: React.FC<KarachiShipmentsViewProps> = ({
  state,
  onOpenNewShipment,
  onDeleteShipment,
  onPrintReport,
  registerPrintHandler,
}) => {
  const [subTab, setSubTab] = useState<'REGISTER' | 'STOCK_IMPACT'>('REGISTER');
  const [dateFilter, setDateFilter] = useState<string>('ALL');

  const shipments = state.karachiShipments || [];
  const dates = useMemo(() => getAllActiveDates(state), [state]);
  const varietyMap = useMemo(
    () => new Map(state.varieties.map((v) => [v.id, v])),
    [state.varieties]
  );
  const varietyRateMap = useMemo(
    () => new Map(state.varieties.map((v) => [v.id, v.defaultRate])),
    [state.varieties]
  );
  const serviceIds = useMemo(
    () => new Set(state.varieties.filter((v) => v.isService).map((v) => v.id)),
    [state.varieties]
  );

  const handlePrint = useCallback(() => {
    const html = buildKarachiShipmentsReportHtml(state, { dateFilter });
    const suffix = dateFilter === 'ALL' ? 'all-dates' : dateFilter;
    onPrintReport({
      title: 'Shipments Sent to Karachi Report',
      subtitle: `White-paper printable format · ${state.config.companyName}`,
      filename: `gulf-karachi-shipments-${suffix}.html`,
      html,
    });
  }, [state, dateFilter, onPrintReport]);

  useEffect(() => {
    registerPrintHandler(handlePrint);
  }, [registerPrintHandler, handlePrint]);

  const handlePrintChallan = (shipment: KarachiShipment) => {
    const html = buildKarachiChallanHtml(state, shipment);
    const safeRef = shipment.referenceNo.replace(/[^a-zA-Z0-9_-]/g, '-');
    onPrintReport({
      title: `Karachi Dispatch Challan — ${shipment.referenceNo}`,
      subtitle: `Lahore Branch → Karachi · ${formatDisplayDate(shipment.date)}`,
      filename: `gulf-karachi-challan-${safeRef}.html`,
      html,
    });
  };

  const filteredShipments = useMemo(
    () =>
      shipments
        .filter((s) => (dateFilter === 'ALL' ? true : s.date === dateFilter))
        .slice()
        .sort((a, b) =>
          a.date === b.date
            ? b.referenceNo.localeCompare(a.referenceNo)
            : b.date.localeCompare(a.date)
        ),
    [shipments, dateFilter]
  );

  const stockRows = useMemo(
    () => computeStockReconciliation(state, dateFilter === 'ALL' ? undefined : dateFilter),
    [state, dateFilter]
  );

  const liveClosingStockTotal = useMemo(
    () => computeStockReconciliation(state).reduce((acc, r) => acc + r.closingBalance, 0),
    [state]
  );

  const totals = useMemo(() => {
    return filteredShipments.reduce(
      (acc, s) => ({
        stems: acc.stems + getKarachiShipmentTotalUnits(s, serviceIds),
        boxes: acc.boxes + (s.boxes || 0),
        freight: acc.freight + (s.freightCost || 0),
        value: acc.value + getKarachiShipmentEstimatedValue(s, varietyRateMap),
      }),
      { stems: 0, boxes: 0, freight: 0, value: 0 }
    );
  }, [filteredShipments, serviceIds, varietyRateMap]);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Shipments Sent
            </span>
            <Truck className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-white tabular-nums">
            {formatNumber(filteredShipments.length)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
            {totals.boxes > 0 ? `${formatNumber(totals.boxes)} cartons / boxes` : 'Lahore → Karachi'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Stems Dispatched
            </span>
            <Package className="h-4 w-4 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-sky-300 tabular-nums">
            {formatNumber(totals.stems)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            Auto-deducted from Lahore flower stock
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Remaining Lahore Stock
            </span>
            <Flower2 className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-emerald-400 tabular-nums">
            {formatNumber(liveClosingStockTotal)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Live stems available in chiller</p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[11px] font-semibold uppercase tracking-wider">
              Est. Dispatch Value
            </span>
            <FileText className="h-4 w-4 text-slate-400" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-white tabular-nums">
            PKR {formatPKR(totals.value)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
            Freight logged: PKR {formatPKR(totals.freight)}
          </p>
        </div>
      </div>

      {/* Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Karachi shipment views"
          className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'REGISTER'}
            onClick={() => setSubTab('REGISTER')}
            className={`relative rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              subTab === 'REGISTER'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'REGISTER' && (
              <motion.span
                layoutId="karachi-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-md bg-emerald-600 shadow-xs"
              />
            )}
            <span className="relative z-10">
              Dispatch Register ({filteredShipments.length})
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'STOCK_IMPACT'}
            onClick={() => setSubTab('STOCK_IMPACT')}
            className={`relative rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
              subTab === 'STOCK_IMPACT'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'STOCK_IMPACT' && (
              <motion.span
                layoutId="karachi-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-md bg-emerald-600 shadow-xs"
              />
            )}
            <span className="relative z-10">Stock Impact by Variety</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-emerald-500 focus:outline-none"
          >
            <option value="ALL">All Dates (Cumulative)</option>
            {dates.map((d) => (
              <option key={d} value={d}>
                {formatDisplayDate(d)}
              </option>
            ))}
          </select>
          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </button>
          <button
            onClick={() => onOpenNewShipment()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Send to Karachi
          </button>
        </div>
      </div>

      <div key={subTab} className="animate-view-enter">
      {/* Sub-tab 1: Dispatch Register */}
      {subTab === 'REGISTER' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900">
          <div className="border-b border-slate-800 px-5 py-4">
            <h2 className="font-display text-base font-semibold text-white">
              Shipments Sent to Karachi
            </h2>
            <p className="text-xs text-slate-400">
              Every dispatch automatically deducts stems from your Lahore Flower Stock Reconciliation. Deleting a dispatch restores those stems immediately.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Ref / Bilty #</th>
                  <th className="px-4 py-3 font-semibold">Transport</th>
                  <th className="px-4 py-3 font-semibold">Receiver</th>
                  <th className="px-4 py-3 font-semibold">Flower Varieties Sent</th>
                  <th className="px-4 py-3 text-right font-semibold">Boxes</th>
                  <th className="px-4 py-3 text-right font-semibold">Stems</th>
                  <th className="px-4 py-3 text-right font-semibold">Est. Value</th>
                  <th className="px-4 py-3 text-right font-semibold">Freight</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredShipments.map((s) => {
                  const stems = getKarachiShipmentTotalUnits(s, serviceIds);
                  const val = getKarachiShipmentEstimatedValue(s, varietyRateMap);
                  return (
                    <tr key={s.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {formatDisplayDate(s.date)}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-white whitespace-nowrap">
                        {s.referenceNo}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        <div>{s.transportMode}</div>
                        {s.vehicleOrFlight && (
                          <div className="font-mono text-[11px] text-slate-400">
                            {s.vehicleOrFlight}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {s.receiverName || 'Karachi Branch'}
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {s.lines
                          .map(
                            (l) =>
                              `${varietyMap.get(l.varietyId)?.name || l.varietyId} (${formatNumber(l.units)})`
                          )
                          .join(' · ')}
                        {s.notes && (
                          <div className="mt-0.5 text-[11px] text-slate-500">{s.notes}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                        {s.boxes ? formatNumber(s.boxes) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-sky-300 tabular-nums">
                        {formatNumber(stems)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-200 tabular-nums">
                        {val > 0 ? formatPKR(val) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                        {s.freightCost && s.freightCost > 0 ? (
                          <span>
                            {formatPKR(s.freightCost)}
                            {s.linkedExpenseId && (
                              <span className="block text-[10px] text-rose-400">In Cash Exp.</span>
                            )}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            onClick={() => handlePrintChallan(s)}
                            title="Print Dispatch Challan"
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-emerald-300"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => onDeleteShipment(s)}
                            title="Delete shipment and restore stock"
                            className="rounded p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredShipments.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center">
                      <p className="text-sm font-medium text-slate-300">
                        No shipments sent to Karachi recorded yet
                        {dateFilter !== 'ALL' ? ` on ${formatDisplayDate(dateFilter)}` : ''}.
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Log a dispatch to automatically deduct flower stems from your Lahore chiller inventory.
                      </p>
                      <button
                        onClick={() => onOpenNewShipment()}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Log First Karachi Shipment
                      </button>
                    </td>
                  </tr>
                )}
              </tbody>
              {filteredShipments.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-800 bg-slate-950/60 font-semibold text-white">
                    <td colSpan={5} className="px-4 py-3">
                      TOTAL ({filteredShipments.length} dispatches)
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {totals.boxes > 0 ? formatNumber(totals.boxes) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sky-300 tabular-nums">
                      {formatNumber(totals.stems)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatPKR(totals.value)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatPKR(totals.freight)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Live Flower Stock Impact */}
      {subTab === 'STOCK_IMPACT' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900">
          <div className="border-b border-slate-800 px-5 py-4">
            <h2 className="font-display text-base font-semibold text-white">
              Live Flower Stock Connection (Lahore vs Karachi)
            </h2>
            <p className="text-xs text-slate-400">
              Shows how each flower variety&apos;s Lahore chiller balance updates after local sales, Karachi dispatches, and wastage
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                  <th className="px-4 py-3 font-semibold">Variety</th>
                  <th className="px-4 py-3 text-right font-semibold">Total Avail.</th>
                  <th className="px-4 py-3 text-right font-semibold">− Sold (LHR)</th>
                  <th className="px-4 py-3 text-right font-semibold">− Sent to KHI</th>
                  <th className="px-4 py-3 text-right font-semibold">− Wastage</th>
                  <th className="px-4 py-3 text-right font-semibold">Closing Stock</th>
                  <th className="px-4 py-3 text-right font-semibold">Dispatch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {stockRows.map((row) => (
                  <tr key={row.variety.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-100">{row.variety.name}</div>
                      <div className="text-[11px] text-slate-400">{row.variety.shortLabel}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {formatNumber(row.totalAvailable)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">
                      {row.sold > 0 ? formatNumber(row.sold) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-sky-300 tabular-nums">
                      {row.sentToKarachi > 0 ? formatNumber(row.sentToKarachi) : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-rose-400 tabular-nums">
                      {row.wastage > 0 ? formatNumber(row.wastage) : '—'}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-mono font-bold tabular-nums ${
                        row.closingBalance < 0
                          ? 'text-rose-400'
                          : row.closingBalance > 0
                            ? 'text-emerald-400'
                            : 'text-slate-500'
                      }`}
                    >
                      {formatNumber(row.closingBalance)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => onOpenNewShipment(row.variety.id)}
                        className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/15 hover:border-sky-500/40"
                      >
                        Send
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-800 bg-slate-950/60 font-semibold text-white">
                  <td className="px-4 py-3">Total Stems</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatNumber(stockRows.reduce((a, r) => a + r.totalAvailable, 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatNumber(stockRows.reduce((a, r) => a + r.sold, 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-sky-300 tabular-nums">
                    {formatNumber(stockRows.reduce((a, r) => a + r.sentToKarachi, 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-rose-400 tabular-nums">
                    {formatNumber(stockRows.reduce((a, r) => a + r.wastage, 0))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                    {formatNumber(stockRows.reduce((a, r) => a + r.closingBalance, 0))}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
