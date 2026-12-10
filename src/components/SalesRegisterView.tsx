import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Banknote, Eye, Pencil, Plus, Printer, Search, Trash2, Truck, X } from 'lucide-react';
import { LedgerState, PartyPayment, PartyType, SaleRecord } from '../types/ledger';
import {
  formatDisplayDate,
  formatNumber,
  formatPKR,
  getAllActiveDates,
  getSaleGrossTotal,
  getSaleStemsTotal,
  getServiceVarietyIds,
  toFiniteNumber,
} from '../utils/ledgerEngine';
import {
  buildInvoiceHtml,
  buildSalesRegisterReportHtml,
  PrintDocument,
} from '../utils/printHelper';
import { ProofRowButton } from './ProofAttachmentControls';

interface SalesRegisterViewProps {
  state: LedgerState;
  onOpenNewSale: () => void;
  onOpenReceivePayment: (partyId?: string) => void;
  onEditSale: (sale: SaleRecord) => void;
  onEditPayment: (payment: PartyPayment) => void;
  onDeleteSale: (id: string) => void;
  onDeletePayment: (payment: PartyPayment) => void;
  onMoveToKarachi: (sale: SaleRecord) => void;
  onViewSaleProof: (sale: SaleRecord) => void;
  onAttachSaleProof: (sale: SaleRecord, file: File) => Promise<void>;
  onViewPaymentProof: (payment: PartyPayment) => void;
  onAttachPaymentProof: (payment: PartyPayment, file: File) => Promise<void>;
  onPrintReport: (doc: PrintDocument) => void;
  registerPrintHandler: (handler: () => void) => void;
}

export const SalesRegisterView: React.FC<SalesRegisterViewProps> = ({
  state,
  onOpenNewSale,
  onOpenReceivePayment,
  onEditSale,
  onEditPayment,
  onDeleteSale,
  onDeletePayment,
  onMoveToKarachi,
  onViewSaleProof,
  onAttachSaleProof,
  onViewPaymentProof,
  onAttachPaymentProof,
  onPrintReport,
  registerPrintHandler,
}) => {
  const dates = getAllActiveDates(state);
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | PartyType>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedSale, setSelectedSale] = useState<SaleRecord | null>(null);

  const handlePrint = useCallback(() => {
    const html = buildSalesRegisterReportHtml(state, { dateFilter, modeFilter, searchQuery });
    const suffix = dateFilter === 'ALL' ? 'all-dates' : dateFilter;
    onPrintReport({
      title: 'Sales & Billing Register Report',
      subtitle: `White-paper printable format · ${state.config.companyName}`,
      filename: `gulf-sales-register-${suffix}.html`,
      html,
    });
  }, [state, dateFilter, modeFilter, searchQuery, onPrintReport]);

  useEffect(() => {
    registerPrintHandler(handlePrint);
  }, [registerPrintHandler, handlePrint]);

  const partyMap = new Map(state.parties.map((p) => [p.id, p]));
  const varietyMap = new Map(state.varieties.map((v) => [v.id, v]));
  const serviceIds = getServiceVarietyIds(state.varieties);

  const filteredSales = state.sales
    .filter((s) => (dateFilter === 'ALL' ? true : s.date === dateFilter))
    .filter((s) => (modeFilter === 'ALL' ? true : s.mode === modeFilter))
    .filter((s) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const party = s.mode === 'credit' ? partyMap.get(s.partyId) : undefined;
      return (
        s.billNo.toLowerCase().includes(q) ||
        (party?.name.toLowerCase().includes(q) ?? false) ||
        String(party?.srNo ?? '').includes(q) ||
        (s.mode === 'cash' && 'cash sale'.includes(q))
      );
    })
    .slice()
    .sort((a, b) =>
      a.date === b.date ? b.billNo.localeCompare(a.billNo) : b.date.localeCompare(a.date)
    );

  const totals = filteredSales.reduce(
    (acc, s) => {
      const gross = getSaleGrossTotal(s);
      const stems = getSaleStemsTotal(s, serviceIds);
      return {
        gross: acc.gross + gross,
        paidCash: acc.paidCash + s.paidCash,
        stems: acc.stems + stems,
      };
    },
    { gross: 0, paidCash: 0, stems: 0 }
  );

  const filteredPayments = state.payments
    .filter((p) => (dateFilter === 'ALL' ? true : p.date === dateFilter))
    .filter((p) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const party = partyMap.get(p.partyId);
      return (
        (party?.name.toLowerCase().includes(q) ?? false) ||
        String(party?.srNo ?? '').includes(q) ||
        (p.partyId === 'unallocated_sync' && 'unallocated'.includes(q)) ||
        (p.reference?.toLowerCase().includes(q) ?? false) ||
        (p.notes?.toLowerCase().includes(q) ?? false) ||
        p.method.toLowerCase().includes(q)
      );
    })
    .slice()
    .sort((a, b) =>
      a.date === b.date ? b.id.localeCompare(a.id) : b.date.localeCompare(a.date)
    );

  const paymentTotals = filteredPayments.reduce(
    (acc, p) => ({
      amount: acc.amount + p.amount,
      discount: acc.discount + p.discount,
    }),
    { amount: 0, discount: 0 }
  );

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Daily Sales &amp; Billing Register
            </h2>
            <p className="text-xs text-slate-400 tabular-nums">
              {filteredSales.length} invoices · {formatNumber(totals.stems)} stems · Gross PKR{' '}
              {formatPKR(totals.gross)}
              {modeFilter !== 'cash' && paymentTotals.amount > 0 && (
                <> · Debtor Cash Received PKR {formatPKR(paymentTotals.amount)}</>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search bill # or party..."
                className="w-48 rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-8.5 pr-3 text-xs text-slate-100 placeholder:text-slate-500 transition focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <select
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Dates</option>
              {dates.map((d) => (
                <option key={d} value={d}>
                  {formatDisplayDate(d)}
                </option>
              ))}
            </select>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as 'ALL' | PartyType)}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Modes</option>
              <option value="credit">Debit / Credit Parties</option>
              <option value="cash">Cash Buyers</option>
            </select>
            <button
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Report
            </button>
            <button
              onClick={() => onOpenReceivePayment()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
            >
              <Banknote className="h-3.5 w-3.5" />
              Cash from Debtor
            </button>
            <button
              onClick={onOpenNewSale}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              New Sale Bill
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Bill #</th>
                <th className="px-4 py-3 font-semibold">Party</th>
                <th className="px-4 py-3 font-semibold">Mode</th>
                <th className="px-4 py-3 font-semibold">Items Breakdown</th>
                <th className="px-4 py-3 text-right font-semibold">Stems</th>
                <th className="px-4 py-3 text-right font-semibold">Bill Total</th>
                <th className="px-4 py-3 text-right font-semibold">Paid Cash</th>
                <th className="px-4 py-3 text-center font-semibold">Proof</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredSales.map((sale) => {
                const party = partyMap.get(sale.partyId);
                const gross = getSaleGrossTotal(sale);
                const stems = getSaleStemsTotal(sale, serviceIds);
                return (
                  <tr key={sale.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                      {formatDisplayDate(sale.date)}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-white whitespace-nowrap">
                      #{sale.billNo}
                    </td>
                    <td className="px-4 py-3">
                      {sale.mode === 'cash' ? (
                        <span className="font-medium text-slate-300">Cash Sale</span>
                      ) : (
                        <>
                          <span className="font-medium text-slate-100">
                            {party ? party.name : sale.partyId}
                          </span>
                          {party && (
                            <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                              · Sr {party.srNo}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-300">
                      {sale.mode === 'credit' ? 'Credit / Debit' : 'Cash Sale'}
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {sale.lines
                        .map(
                          (l) =>
                            `${varietyMap.get(l.varietyId)?.name || l.varietyId} (${l.units} × ${l.rate})`
                        )
                        .join(' · ')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {formatNumber(stems)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-white tabular-nums">
                      {formatPKR(gross)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                      {sale.paidCash > 0 ? formatPKR(sale.paidCash) : '—'}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <ProofRowButton
                        compact
                        proof={sale.proof}
                        onView={() => onViewSaleProof(sale)}
                        onQuickAttach={(file) => onAttachSaleProof(sale, file)}
                      />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        onClick={() => setSelectedSale(sale)}
                        className="mr-1 rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                        title="View / Print Bill"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => onEditSale(sale)}
                        className="mr-1 rounded p-1 text-slate-400 hover:bg-amber-500/10 hover:text-amber-300"
                        title="Edit bill"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {sale.mode === 'credit' && party && (
                        <button
                          onClick={() => onOpenReceivePayment(party.id)}
                          className="mr-1 rounded p-1 text-slate-400 hover:bg-emerald-500/10 hover:text-emerald-400"
                          title={`Receive cash from ${party.name}`}
                        >
                          <Banknote className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {stems > 0 && (
                        <button
                          onClick={() => onMoveToKarachi(sale)}
                          className="mr-1 rounded p-1 text-slate-400 hover:bg-sky-500/10 hover:text-sky-400"
                          title="Move to Karachi Shipments"
                        >
                          <Truck className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => onDeleteSale(sale.id)}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                        title="Delete bill"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredSales.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                    No sale bills match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-800 bg-slate-950/60 font-semibold text-white">
                <td colSpan={5} className="px-4 py-3">
                  Filtered Totals ({filteredSales.length} bills)
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatNumber(totals.stems)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatPKR(totals.gross)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                  {formatPKR(totals.paidCash)}
                </td>
                <td />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Cash Received from Debtors */}
      {modeFilter !== 'cash' && (
        <div className="rounded-xl border border-slate-800 bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Cash Received from Debtors
              </h3>
              <p className="text-xs text-slate-400">
                {filteredPayments.length} receipt{filteredPayments.length === 1 ? '' : 's'} ·
                Total Received PKR {formatPKR(paymentTotals.amount)}
                {paymentTotals.discount > 0 && (
                  <> · Discounts PKR {formatPKR(paymentTotals.discount)}</>
                )}
              </p>
            </div>
            <button
              onClick={() => onOpenReceivePayment()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap shrink-0"
            >
              <Banknote className="h-3.5 w-3.5" />
              Record Receipt
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Debtor / Party</th>
                  <th className="px-4 py-3 font-semibold">Method</th>
                  <th className="px-4 py-3 font-semibold">Reference</th>
                  <th className="px-4 py-3 font-semibold">Notes</th>
                  <th className="px-4 py-3 text-right font-semibold">Discount</th>
                  <th className="px-4 py-3 text-right font-semibold">Received (PKR)</th>
                  <th className="px-4 py-3 text-center font-semibold">Proof</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredPayments.map((pay) => {
                  const party = partyMap.get(pay.partyId);
                  return (
                    <tr key={pay.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {formatDisplayDate(pay.date)}
                      </td>
                      <td className="px-4 py-3">
                        {pay.partyId === 'unallocated_sync' ? (
                          <span className="font-medium text-amber-300">
                            Unallocated Debtor Receipt (CSV Sync)
                          </span>
                        ) : (
                          <>
                            <span className="font-medium text-slate-100">
                              {party ? party.name : pay.partyId}
                            </span>
                            {party && (
                              <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                                · Sr {party.srNo}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-300 whitespace-nowrap">
                        {pay.method}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-400 whitespace-nowrap">
                        {pay.reference || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-400">
                        {pay.notes || '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                        {pay.discount > 0 ? formatPKR(pay.discount) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                        {formatPKR(pay.amount)}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <ProofRowButton
                          proof={pay.proof}
                          onView={() => onViewPaymentProof(pay)}
                          onQuickAttach={(file) => onAttachPaymentProof(pay, file)}
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          onClick={() => onEditPayment(pay)}
                          className="mr-1 rounded p-1 text-slate-400 hover:bg-amber-500/10 hover:text-amber-300"
                          title="Edit receipt"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeletePayment(pay)}
                          className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                          title="Delete receipt"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredPayments.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      No cash received from debtors recorded for the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
              {filteredPayments.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-800 bg-slate-950/60 font-semibold text-white">
                    <td colSpan={5} className="px-4 py-3">
                      Total Debtor Receipts ({filteredPayments.length})
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {paymentTotals.discount > 0 ? formatPKR(paymentTotals.discount) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                      {formatPKR(paymentTotals.amount)}
                    </td>
                    <td />
                    <td />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {/* Invoice Detail / Print Drawer */}
      <AnimatePresence>
        {selectedSale &&
          (() => {
            const liveSale = state.sales.find((s) => s.id === selectedSale.id);
            if (!liveSale) return null;
            return (
              <motion.div
                key={`invoice-${liveSale.id}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                onClick={() => setSelectedSale(null)}
                className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.96, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.97, y: 8 }}
                  transition={{ duration: 0.19, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl"
                >
                <div className="flex items-start justify-between border-b border-slate-800 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                      Gulf International Traders · {state.config.branchName}
                    </p>
                    <h3 className="mt-1 font-display text-lg font-bold text-white">
                      Invoice #{liveSale.billNo}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {formatDisplayDate(liveSale.date)} ·{' '}
                      {liveSale.mode === 'credit'
                        ? `${partyMap.get(liveSale.partyId)?.name || liveSale.partyId} · Credit Bill`
                        : 'Cash Sale'}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedSale(null)}
                    className="no-print rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 font-semibold">Variety</th>
                        <th className="py-2 text-right font-semibold">Units</th>
                        <th className="py-2 text-right font-semibold">Rate</th>
                        <th className="py-2 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {liveSale.lines.map((line, idx) => (
                        <tr key={`${line.varietyId}_${idx}`}>
                          <td className="py-2.5 font-medium text-slate-100">
                            {varietyMap.get(line.varietyId)?.name || line.varietyId}
                          </td>
                          <td className="py-2.5 text-right font-mono text-slate-300 tabular-nums">
                            {formatNumber(line.units)}
                          </td>
                          <td className="py-2.5 text-right font-mono text-slate-300 tabular-nums">
                            {formatPKR(line.rate)}
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold text-white tabular-nums">
                            {formatPKR(line.units * line.rate)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 space-y-1.5 border-t border-slate-800 pt-3 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Gross Invoice Amount</span>
                    <span className="font-mono font-semibold text-white tabular-nums">
                      PKR {formatPKR(getSaleGrossTotal(liveSale))}
                    </span>
                  </div>
                  {liveSale.discount > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Discount</span>
                      <span className="font-mono text-slate-300 tabular-nums">
                        PKR {formatPKR(liveSale.discount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-400">Cash Paid on Invoice</span>
                    <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                      PKR {formatPKR(liveSale.paidCash)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-800 pt-1.5">
                    <span className="font-semibold text-slate-300">Net Posted to Party Balance</span>
                    <span className="font-mono font-bold text-white tabular-nums">
                      PKR{' '}
                      {formatPKR(
                        Math.max(
                          0,
                          getSaleGrossTotal(liveSale) - liveSale.paidCash - liveSale.discount
                        )
                      )}
                    </span>
                  </div>
                </div>

                <div className="no-print mt-5 flex flex-wrap justify-end gap-2">
                  <div className="mr-auto flex flex-wrap items-center gap-2">
                    <ProofRowButton
                      proof={liveSale.proof}
                      onView={() => onViewSaleProof(liveSale)}
                      onQuickAttach={(file) => onAttachSaleProof(liveSale, file)}
                    />
                    {liveSale.mode === 'credit' && partyMap.has(liveSale.partyId) && (
                      <button
                        onClick={() => {
                          const targetPartyId = liveSale.partyId;
                          setSelectedSale(null);
                          onOpenReceivePayment(targetPartyId);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <Banknote className="h-3.5 w-3.5" />
                        Receive Cash
                      </button>
                    )}
                    {liveSale.lines.some(
                      (l) => toFiniteNumber(l.units) > 0 && !serviceIds.has(l.varietyId)
                    ) && (
                      <button
                        onClick={() => {
                          setSelectedSale(null);
                          onMoveToKarachi(liveSale);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
                      >
                        <Truck className="h-3.5 w-3.5" />
                        Move to Karachi
                      </button>
                    )}
                  </div>
                  <button
                    onClick={() => onEditSale(liveSale)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Bill
                  </button>
                  <button
                    onClick={() => {
                      const html = buildInvoiceHtml(state, liveSale);
                      onPrintReport({
                        title: `Invoice #${liveSale.billNo}`,
                        subtitle: `White-paper printable invoice · ${state.config.companyName}`,
                        filename: `gulf-invoice-${liveSale.billNo.replace(/[^a-zA-Z0-9_-]/g, '-')}.html`,
                        html,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Print Invoice
                  </button>
                  <button
                    onClick={() => setSelectedSale(null)}
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    Close
                  </button>
                </div>
              </motion.div>
            </motion.div>
            );
          })()}
      </AnimatePresence>
    </div>
  );
};
