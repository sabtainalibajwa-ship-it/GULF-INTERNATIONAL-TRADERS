import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Banknote, FileText, Pencil, Plus, Printer, Search, UserPlus, X } from 'lucide-react';
import { LedgerState, PartyComputedBalance, PartyPayment, SaleRecord } from '../types/ledger';
import {
  computePartyBalances,
  formatDisplayDate,
  formatPKR,
  getSaleGrossTotal,
} from '../utils/ledgerEngine';
import {
  buildPartiesReportHtml,
  buildPartyStatementHtml,
  PrintDocument,
} from '../utils/printHelper';
import { ProofRowButton } from './ProofAttachmentControls';

interface PartiesViewProps {
  state: LedgerState;
  onOpenAddParty: () => void;
  onOpenReceivePayment: (partyId?: string) => void;
  onEditSale: (sale: SaleRecord) => void;
  onEditPayment: (payment: PartyPayment) => void;
  onViewPaymentProof: (payment: PartyPayment) => void;
  onAttachPaymentProof: (payment: PartyPayment, file: File) => Promise<void>;
  onViewSaleProof: (sale: SaleRecord) => void;
  onAttachSaleProof: (sale: SaleRecord, file: File) => Promise<void>;
  onPrintReport: (doc: PrintDocument) => void;
  registerPrintHandler: (handler: () => void) => void;
}

export const PartiesView: React.FC<PartiesViewProps> = ({
  state,
  onOpenAddParty,
  onOpenReceivePayment,
  onEditSale,
  onEditPayment,
  onViewPaymentProof,
  onAttachPaymentProof,
  onViewSaleProof,
  onAttachSaleProof,
  onPrintReport,
  registerPrintHandler,
}) => {
  const [filterMode, setFilterMode] = useState<'ALL' | 'WITH_BALANCE'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  const handlePrint = useCallback(() => {
    const html = buildPartiesReportHtml(state, { filterMode, searchQuery });
    onPrintReport({
      title: 'Credit Parties & Debtors Report',
      subtitle: `White-paper printable format · ${state.config.companyName}`,
      filename: `gulf-parties-balances-${filterMode === 'WITH_BALANCE' ? 'outstanding' : 'all'}.html`,
      html,
    });
  }, [state, filterMode, searchQuery, onPrintReport]);

  useEffect(() => {
    registerPrintHandler(handlePrint);
  }, [registerPrintHandler, handlePrint]);

  const computed = computePartyBalances(state);

  const filtered = computed.filter((item) => {
    if (filterMode === 'WITH_BALANCE' && item.closingBalance <= 0) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        item.party.name.toLowerCase().includes(q) ||
        String(item.party.srNo).includes(q) ||
        (item.party.city?.toLowerCase().includes(q) ?? false)
      );
    }
    return true;
  });

  const totals = filtered.reduce(
    (acc, p) => ({
      opening: acc.opening + p.party.openingBalance,
      sales: acc.sales + p.totalSales,
      received: acc.received + p.paidAtSale + p.debtorReceipts,
      discounts: acc.discounts + p.totalDiscounts,
      closing: acc.closing + p.closingBalance,
    }),
    { opening: 0, sales: 0, received: 0, discounts: 0, closing: 0 }
  );

  const selectedPartyObj: PartyComputedBalance | undefined = computed.find(
    (c) => c.party.id === selectedPartyId
  );

  const varietyMap = new Map(state.varieties.map((v) => [v.id, v]));

  const partyStatementRows = selectedPartyObj
    ? (() => {
        const pSales = state.sales
          .filter((s) => s.partyId === selectedPartyObj.party.id)
          .map((s) => ({
            id: s.id,
            date: s.date,
            type: 'BILL' as const,
            ref: `Bill #${s.billNo}`,
            detail: s.lines
              .map((l) => `${varietyMap.get(l.varietyId)?.name || l.varietyId} ×${l.units}`)
              .join(', '),
            debit: getSaleGrossTotal(s),
            credit: s.paidCash + s.discount,
            sale: s,
            payment: undefined as PartyPayment | undefined,
          }));

        const pPays = state.payments
          .filter((p) => p.partyId === selectedPartyObj.party.id)
          .map((p) => ({
            id: p.id,
            date: p.date,
            type: 'RECEIPT' as const,
            ref: p.method + (p.reference ? ` · ${p.reference}` : ''),
            detail: p.notes || 'Debtor receipt',
            debit: 0,
            credit: p.amount + p.discount,
            sale: undefined as SaleRecord | undefined,
            payment: p,
          }));

        const merged = [...pSales, ...pPays].sort((a, b) => a.date.localeCompare(b.date));
        let running = selectedPartyObj.party.openingBalance;
        return merged.map((entry) => {
          running = running + entry.debit - entry.credit;
          return { ...entry, runningBalance: running };
        });
      })()
    : [];

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Credit Parties &amp; Debtors
            </h2>
            <p className="text-xs text-slate-400 tabular-nums">
              {filtered.length} accounts · Total Outstanding PKR {formatPKR(totals.closing)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Sr # or party..."
                className="w-48 rounded-xl border border-slate-700 bg-slate-950 py-1.5 pl-8.5 pr-3 text-xs text-slate-100 placeholder:text-slate-500 transition focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <select
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as 'ALL' | 'WITH_BALANCE')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Credit Parties</option>
              <option value="WITH_BALANCE">Outstanding Balance Only</option>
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <Banknote className="h-3.5 w-3.5 text-emerald-400" />
              Receive Payment
            </button>
            <button
              onClick={onOpenAddParty}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add Party
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
                <th className="px-4 py-3 font-semibold">Sr #</th>
                <th className="px-4 py-3 font-semibold">Party Name</th>
                <th className="px-4 py-3 text-right font-semibold">Opening Bal</th>
                <th className="px-4 py-3 text-right font-semibold">Total Sales</th>
                <th className="px-4 py-3 text-right font-semibold">Received Cash</th>
                <th className="px-4 py-3 text-right font-semibold">Discount</th>
                <th className="px-4 py-3 text-right font-semibold">Closing Bal</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filtered.map((row) => (
                <tr key={row.party.id} className="hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-slate-400 tabular-nums">
                    {row.party.srNo}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-100">{row.party.name}</div>
                    {row.party.city && (
                      <div className="text-[11px] text-slate-400">{row.party.city}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                    {row.party.openingBalance > 0 ? formatPKR(row.party.openingBalance) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                    {row.totalSales > 0 ? formatPKR(row.totalSales) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                    {row.paidAtSale + row.debtorReceipts > 0
                      ? formatPKR(row.paidAtSale + row.debtorReceipts)
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-400 tabular-nums">
                    {row.totalDiscounts > 0 ? formatPKR(row.totalDiscounts) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-white tabular-nums">
                    {formatPKR(row.closingBalance)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      onClick={() => setSelectedPartyId(row.party.id)}
                      className="mr-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Ledger
                    </button>
                    {row.party.type === 'credit' && (
                      <button
                        onClick={() => onOpenReceivePayment(row.party.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Pay
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    No credit parties match the current filter.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-800 bg-slate-950/60 font-semibold text-white">
                <td colSpan={2} className="px-4 py-3">
                  Summary ({filtered.length} accounts)
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatPKR(totals.opening)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatPKR(totals.sales)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-emerald-400 tabular-nums">
                  {formatPKR(totals.received)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatPKR(totals.discounts)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  {formatPKR(totals.closing)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Party Statement Drawer */}
      <AnimatePresence>
        {selectedPartyObj && (
          <motion.div
            key="party-statement-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => setSelectedPartyId(null)}
            className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/75"
          >
            <motion.div
              key={selectedPartyObj.party.id}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-slate-900 shadow-2xl"
            >
            <div className="flex items-start justify-between border-b border-slate-800 px-6 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Party Ledger Statement · Sr #{selectedPartyObj.party.srNo}
                </p>
                <h3 className="mt-0.5 font-display text-lg font-bold text-white">
                  {selectedPartyObj.party.name}
                </h3>
                <p className="text-xs text-slate-400 tabular-nums">
                  Opening PKR {formatPKR(selectedPartyObj.party.openingBalance)} · Current Closing PKR{' '}
                  <strong className="text-white">
                    {formatPKR(selectedPartyObj.closingBalance)}
                  </strong>
                </p>
              </div>
              <button
                onClick={() => setSelectedPartyId(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 font-semibold">Date</th>
                    <th className="py-2 font-semibold">Ref / Mode</th>
                    <th className="py-2 font-semibold">Details</th>
                    <th className="py-2 text-right font-semibold">Debit (+)</th>
                    <th className="py-2 text-right font-semibold">Credit (-)</th>
                    <th className="py-2 text-right font-semibold">Balance</th>
                    <th className="py-2 text-center font-semibold">Proof</th>
                    <th className="py-2 text-right font-semibold">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  <tr className="bg-slate-950/40">
                    <td className="py-2.5 text-slate-300">Dec 1, 2026</td>
                    <td className="py-2.5 font-medium text-slate-200">Opening</td>
                    <td className="py-2.5 text-slate-400">Brought forward from previous month</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">—</td>
                    <td className="py-2.5 text-right font-mono tabular-nums">—</td>
                    <td className="py-2.5 text-right font-mono font-semibold text-white tabular-nums">
                      {formatPKR(selectedPartyObj.party.openingBalance)}
                    </td>
                    <td className="py-2.5 text-center text-slate-600">—</td>
                    <td className="py-2.5 text-right text-slate-600">—</td>
                  </tr>
                  {partyStatementRows.map((entry) => (
                    <tr key={entry.id}>
                      <td className="py-2.5 text-slate-300 whitespace-nowrap">
                        {formatDisplayDate(entry.date)}
                      </td>
                      <td className="py-2.5 font-mono font-medium text-slate-100">{entry.ref}</td>
                      <td className="py-2.5 text-slate-400">{entry.detail}</td>
                      <td className="py-2.5 text-right font-mono text-slate-100 tabular-nums">
                        {entry.debit > 0 ? formatPKR(entry.debit) : '—'}
                      </td>
                      <td className="py-2.5 text-right font-mono text-emerald-400 tabular-nums">
                        {entry.credit > 0 ? formatPKR(entry.credit) : '—'}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-white tabular-nums">
                        {formatPKR(entry.runningBalance)}
                      </td>
                      <td className="py-2.5 text-center whitespace-nowrap">
                        {entry.payment ? (
                          <ProofRowButton
                            compact
                            proof={entry.payment.proof}
                            onView={() => onViewPaymentProof(entry.payment!)}
                            onQuickAttach={(file) => onAttachPaymentProof(entry.payment!, file)}
                          />
                        ) : entry.sale ? (
                          <ProofRowButton
                            compact
                            proof={entry.sale.proof}
                            onView={() => onViewSaleProof(entry.sale!)}
                            onQuickAttach={(file) => onAttachSaleProof(entry.sale!, file)}
                          />
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        {entry.sale ? (
                          <button
                            onClick={() => onEditSale(entry.sale!)}
                            className="rounded p-1 text-slate-400 hover:bg-amber-500/10 hover:text-amber-300"
                            title={`Edit Bill #${entry.sale.billNo}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        ) : entry.payment ? (
                          <button
                            onClick={() => onEditPayment(entry.payment!)}
                            className="rounded p-1 text-slate-400 hover:bg-amber-500/10 hover:text-amber-300"
                            title="Edit receipt"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                  {partyStatementRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-500">
                        No bills or receipts recorded for this party in the current period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-6 py-4">
              <button
                onClick={() => {
                  const id = selectedPartyObj.party.id;
                  setSelectedPartyId(null);
                  onOpenReceivePayment(id);
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Record Payment for {selectedPartyObj.party.name}
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const html = buildPartyStatementHtml(state, selectedPartyObj);
                    const safeName = selectedPartyObj.party.name
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '');
                    onPrintReport({
                      title: `Party Statement — ${selectedPartyObj.party.name}`,
                      subtitle: `Sr #${selectedPartyObj.party.srNo} · ${state.config.companyName}`,
                      filename: `gulf-statement-sr${selectedPartyObj.party.srNo}-${safeName || 'party'}.html`,
                      html,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-slate-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Statement
                </button>
                <button
                  onClick={() => setSelectedPartyId(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Close
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
