import React, { useMemo, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { deleteProofImage } from '../services/ledgerApi';
import {
  DepositChannel,
  DepositEntry,
  DepositMode,
  ExpenseEntry,
  KarachiShipment,
  KarachiShipmentLineItem,
  KarachiTransportMode,
  LedgerState,
  Party,
  PartyPayment,
  PartyType,
  PaymentMethod,
  ProofAttachment,
  PurchaseLineItem,
  PurchaseRecord,
  SaleLineItem,
  SaleRecord,
  WastageAction,
  WastageCategory,
  WastageEntry,
  WastageStage,
} from '../types/ledger';
import {
  computePartyBalances,
  computeStockReconciliation,
  formatNumber,
  formatPKR,
  getSuggestedWastageUnitCost,
  WASTAGE_ACTIONS,
  WASTAGE_CATEGORIES,
  WASTAGE_COLOR_SUGGESTIONS,
  WASTAGE_STAGES,
} from '../utils/ledgerEngine';
import { SYNC_SUMMARY_VARIETY_ID, isKarachiParty } from '../utils/cashLedgerSync';
import { ProofPickerField } from './ProofAttachmentControls';

const inputClass =
  'mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 transition focus:border-emerald-500 focus:outline-none';
const selectClass =
  'mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 transition focus:border-emerald-500 focus:outline-none';

/* ==================== NEW / EDIT SALE MODAL ==================== */
interface NewSaleModalProps {
  state: LedgerState;
  defaultDate: string;
  initialSale?: SaleRecord;
  onClose: () => void;
  onSave: (sale: SaleRecord) => void;
}

export const NewSaleModal: React.FC<NewSaleModalProps> = ({
  state,
  defaultDate,
  initialSale,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialSale);
  const nextSuggestedBill = useMemo(() => {
    const nums = state.sales
      .flatMap((s) => s.billNo.split(/[^\d]+/))
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 3000 && n < 99999);
    return nums.length > 0 ? String(Math.max(...nums) + 1) : '3502';
  }, [state.sales]);

  const [date, setDate] = useState(initialSale?.date || defaultDate);
  const [mode, setMode] = useState<PartyType>(initialSale?.mode || 'cash');
  const creditParties = useMemo(
    () =>
      state.parties
        .filter((p) => p.type === 'credit' && !isKarachiParty(p))
        .slice()
        .sort((a, b) => a.srNo - b.srNo),
    [state.parties]
  );
  const [partyId, setPartyId] = useState<string>(
    initialSale && initialSale.mode === 'credit'
      ? initialSale.partyId
      : creditParties[0]?.id || 'p_101'
  );
  const [billNo, setBillNo] = useState(initialSale?.billNo || nextSuggestedBill);
  const [lines, setLines] = useState<SaleLineItem[]>(
    initialSale && initialSale.lines.length > 0
      ? initialSale.lines.map((l) => ({ ...l }))
      : [{ varietyId: 'rose_imp', units: 50, rate: 240 }]
  );
  const [discount, setDiscount] = useState<number>(initialSale?.discount ?? 0);
  const grossTotal = lines.reduce((sum, l) => sum + l.units * l.rate, 0);
  const [paidCash, setPaidCash] = useState<string>(
    initialSale ? String(initialSale.paidCash) : ''
  );
  const [notes, setNotes] = useState(initialSale?.notes || '');
  const [proof, setProof] = useState<ProofAttachment | undefined>(initialSale?.proof);
  const [proofBusy, setProofBusy] = useState(false);

  const handleCancel = () => {
    if (proof && proof.id !== initialSale?.proof?.id) {
      void deleteProofImage(proof.id).catch(() => {});
    }
    onClose();
  };

  const stockMap = useMemo(() => {
    const map = new Map(
      computeStockReconciliation(state).map((r) => [r.variety.id, r.closingBalance])
    );
    if (initialSale) {
      for (const l of initialSale.lines) {
        map.set(l.varietyId, (map.get(l.varietyId) ?? 0) + l.units);
      }
    }
    return map;
  }, [state, initialSale]);

  const handleModeChange = (nextMode: PartyType) => {
    setMode(nextMode);
    if (nextMode === 'credit') {
      if (!creditParties.some((p) => p.id === partyId) && creditParties[0]) {
        setPartyId(creditParties[0].id);
      }
      setPaidCash('0');
    } else {
      setPaidCash('');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = lines.filter((l) => l.units > 0 && l.rate >= 0);
    if (validLines.length === 0) return;
    if (mode === 'credit' && !partyId) return;
    const netTotal = Math.max(0, grossTotal - discount);
    const resolvedPaid =
      paidCash.trim() === ''
        ? mode === 'cash'
          ? netTotal
          : 0
        : Math.max(0, Number(paidCash) || 0);

    onSave({
      id: initialSale ? initialSale.id : `sale_${Date.now()}`,
      date,
      billNo: billNo.trim() || nextSuggestedBill,
      partyId: mode === 'cash' ? 'cash_sale' : partyId,
      mode,
      lines: validLines,
      paidCash: resolvedPaid,
      discount: Math.max(0, discount),
      notes: notes.trim() || undefined,
      proof,
    });
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {isEditing ? `Edit Sale Bill #${initialSale?.billNo}` : 'Record New Sale Bill'}
            </h3>
            <p className="text-xs text-slate-400">
              Updates Daily Sales, Flower Stock Reconciliation, Cash Ledger &amp; Party Balance
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Bill Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300">Sale Mode</label>
            <div className="mt-1 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleModeChange('cash')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  mode === 'cash'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:bg-slate-800'
                }`}
              >
                Cash Buyer
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('credit')}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  mode === 'credit'
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:bg-slate-800'
                }`}
              >
                Credit / Debit Party
              </button>
            </div>
          </div>

          {mode === 'credit' && (
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Debit / Credit Party
              </label>
              <select
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                className={selectClass}
              >
                {!creditParties.some((p) => p.id === partyId) && partyId && (
                  <option value={partyId}>{partyId} (Current Party)</option>
                )}
                {creditParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    Sr {p.srNo} — {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={mode === 'cash' ? 'sm:col-span-2' : ''}>
            <label className="block text-xs font-semibold text-slate-300">Bill / Invoice #</label>
            <input
              type="text"
              required
              value={billNo}
              onChange={(e) => setBillNo(e.target.value)}
              placeholder="Enter bill number (e.g. 3502)"
              className={`${inputClass} font-mono`}
            />
          </div>
        </div>

        {/* Itemized Lines */}
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Flower Line Items</span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [...prev, { varietyId: 'gypso_imp', units: 25, rate: 240 }])
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
            >
              <Plus className="h-3.5 w-3.5" /> Add Variety
            </button>
          </div>

          <div className="space-y-2">
            {lines.map((line, index) => {
              const avail = stockMap.get(line.varietyId) ?? 0;
              return (
                <div
                  key={index}
                  className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
                >
                  <div className="col-span-12 sm:col-span-5">
                    <select
                      value={line.varietyId}
                      onChange={(e) => {
                        const v = state.varieties.find((item) => item.id === e.target.value);
                        setLines((prev) =>
                          prev.map((row, idx) =>
                            idx === index
                              ? {
                                  ...row,
                                  varietyId: e.target.value,
                                  rate: v ? v.defaultRate : row.rate,
                                }
                              : row
                          )
                        );
                      }}
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      {state.varieties
                        .filter(
                          (v) => v.id !== SYNC_SUMMARY_VARIETY_ID || line.varietyId === v.id
                        )
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}{' '}
                            {v.isService
                              ? '(Fee)'
                              : `(Avail: ${formatNumber(stockMap.get(v.id) ?? 0)})`}
                          </option>
                        ))}
                      {!state.varieties.some((v) => v.id === line.varietyId) && (
                        <option value={line.varietyId}>{line.varietyId}</option>
                      )}
                    </select>
                    <p className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
                      Chiller avail: {formatNumber(avail)} stems
                    </p>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <span className="mb-0.5 block text-[10px] font-medium text-slate-400 sm:hidden">Qty</span>
                    <input
                      type="number"
                      min={1}
                      required
                      value={line.units}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, idx) =>
                            idx === index ? { ...row, units: Number(e.target.value) || 0 } : row
                          )
                        )
                      }
                      placeholder="Units"
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <span className="mb-0.5 block text-[10px] font-medium text-slate-400 sm:hidden">Rate</span>
                    <input
                      type="number"
                      min={0}
                      required
                      value={line.rate}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, idx) =>
                            idx === index ? { ...row, rate: Number(e.target.value) || 0 } : row
                          )
                        )
                      }
                      placeholder="Rate"
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-3 pt-3.5 text-right font-mono text-xs font-semibold text-white tabular-nums sm:col-span-2 sm:pt-0">
                    {formatPKR(line.units * line.rate)}
                  </div>
                  <div className="col-span-1 pt-3.5 text-right sm:pt-0">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== index))}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Settlement Totals */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-800 pt-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Discount (PKR)</label>
            <input
              type="number"
              min={0}
              value={discount}
              onChange={(e) => setDiscount(Number(e.target.value) || 0)}
              className={`${inputClass} text-right font-mono tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Paid Cash Now ({mode === 'cash' ? 'Auto full' : 'Optional'})
            </label>
            <input
              type="number"
              min={0}
              value={paidCash}
              placeholder={mode === 'cash' ? String(Math.max(0, grossTotal - discount)) : '0'}
              onChange={(e) => setPaidCash(e.target.value)}
              className={`${inputClass} text-right font-mono tabular-nums`}
            />
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-right">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Net Bill Total
            </span>
            <p className="font-display text-lg font-bold text-white tabular-nums">
              PKR {formatPKR(Math.max(0, grossTotal - discount))}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Notes (Optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Delivery note or reference..."
              className={inputClass}
            />
          </div>
          <ProofPickerField
            label="Payment / Bill Proof (Photo or PDF, Optional)"
            proof={proof}
            preserveProofId={initialSale?.proof?.id}
            onChange={setProof}
            onBusyChange={setProofBusy}
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={proofBusy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {proofBusy ? 'Uploading...' : isEditing ? 'Save Changes' : 'Save Sale Bill'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ==================== RECEIVE / EDIT PAYMENT MODAL ==================== */
interface ReceivePaymentModalProps {
  state: LedgerState;
  defaultDate: string;
  initialPartyId?: string;
  initialPayment?: PartyPayment;
  onClose: () => void;
  onSave: (payment: PartyPayment) => void;
}

export const ReceivePaymentModal: React.FC<ReceivePaymentModalProps> = ({
  state,
  defaultDate,
  initialPartyId,
  initialPayment,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialPayment);
  const creditParties = state.parties
    .filter((p) => p.type === 'credit' && !isKarachiParty(p))
    .slice()
    .sort((a, b) => a.srNo - b.srNo);

  const balanceMap = useMemo(() => {
    const map = new Map(computePartyBalances(state).map((b) => [b.party.id, b.closingBalance]));
    if (initialPayment && map.has(initialPayment.partyId)) {
      map.set(
        initialPayment.partyId,
        (map.get(initialPayment.partyId) ?? 0) + initialPayment.amount + initialPayment.discount
      );
    }
    return map;
  }, [state, initialPayment]);

  const [date, setDate] = useState(initialPayment?.date || defaultDate);
  const [partyId, setPartyId] = useState(
    initialPayment?.partyId || initialPartyId || creditParties[0]?.id || 'p_101'
  );
  const [amount, setAmount] = useState<number>(initialPayment?.amount ?? 0);
  const [discount, setDiscount] = useState<number>(initialPayment?.discount ?? 0);
  const [method, setMethod] = useState<PaymentMethod>(initialPayment?.method || 'Cash');
  const [reference, setReference] = useState(initialPayment?.reference || '');
  const [notes, setNotes] = useState(
    initialPayment ? initialPayment.notes || '' : 'Received Cash'
  );
  const [proof, setProof] = useState<ProofAttachment | undefined>(initialPayment?.proof);
  const [proofBusy, setProofBusy] = useState(false);

  const handleCancel = () => {
    if (proof && proof.id !== initialPayment?.proof?.id) {
      void deleteProofImage(proof.id).catch(() => {});
    }
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0 && discount <= 0) return;
    onSave({
      id: initialPayment ? initialPayment.id : `pay_${Date.now()}`,
      date,
      partyId,
      amount: Math.max(0, amount),
      discount: Math.max(0, discount),
      method,
      reference: reference.trim() || undefined,
      notes: notes.trim() || undefined,
      proof,
    });
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {isEditing ? 'Edit Debtor Receipt' : 'Receive Debtor Payment'}
            </h3>
            <p className="text-xs text-slate-400">
              Credits Party Balance and adds cash recovery to Daily Cash Ledger
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Debit Party</label>
            <select
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              className={selectClass}
            >
              {!creditParties.some((p) => p.id === partyId) && partyId && (
                <option value={partyId}>
                  {partyId === 'unallocated_sync' ? 'Unallocated Debtor Receipt' : partyId}
                </option>
              )}
              {creditParties.map((p) => (
                <option key={p.id} value={p.id}>
                  Sr {p.srNo} — {p.name} (Bal: PKR {formatPKR(balanceMap.get(p.id) ?? 0)})
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
              Current balance:{' '}
              <span className="font-mono font-semibold text-slate-200">
                PKR {formatPKR(balanceMap.get(partyId) ?? 0)}
              </span>
              {amount + discount > 0 && (
                <>
                  {' '}· After receipt:{' '}
                  <span className="font-mono font-semibold text-emerald-400">
                    PKR {formatPKR((balanceMap.get(partyId) ?? 0) - amount - discount)}
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Received Amount (PKR)
              </label>
              <input
                type="number"
                min={0}
                required
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value) || 0)}
                className={`${inputClass} text-right font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Discount Allowed
              </label>
              <input
                type="number"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                className={`${inputClass} text-right font-mono tabular-nums`}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className={selectClass}
              >
                <option value="Cash">Cash</option>
                <option value="JazzCash">JazzCash</option>
                <option value="BAH">Bank Al Habib (BAH)</option>
                <option value="MBL">Meezan Bank (MBL)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Reference #</label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="TID / Slip #"
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClass}
            />
          </div>
          <ProofPickerField
            label="Payment Proof (Photo / Screenshot / PDF, Optional)"
            proof={proof}
            preserveProofId={initialPayment?.proof?.id}
            onChange={setProof}
            onBusyChange={setProofBusy}
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={proofBusy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {proofBusy ? 'Uploading...' : isEditing ? 'Save Changes' : 'Save Receipt'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ==================== LOG / EDIT DEPOSIT MODAL ==================== */
interface NewDepositModalProps {
  defaultDate: string;
  initialDeposit?: DepositEntry;
  onClose: () => void;
  onSave: (deposit: DepositEntry) => void;
}

export const NewDepositModal: React.FC<NewDepositModalProps> = ({
  defaultDate,
  initialDeposit,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialDeposit);
  const [date, setDate] = useState(initialDeposit?.date || defaultDate);
  const [channel, setChannel] = useState<DepositChannel>(initialDeposit?.channel || 'MBL');
  const [mode, setMode] = useState<DepositMode>(initialDeposit?.mode || 'Cash Deposit');
  const [reference, setReference] = useState(initialDeposit?.reference || '');
  const [partyNote, setPartyNote] = useState(initialDeposit?.partyNote || '');
  const [amount, setAmount] = useState<number>(initialDeposit?.amount ?? 0);
  const [proof, setProof] = useState<ProofAttachment | undefined>(initialDeposit?.proof);
  const [proofBusy, setProofBusy] = useState(false);

  const handleCancel = () => {
    if (proof && proof.id !== initialDeposit?.proof?.id) {
      void deleteProofImage(proof.id).catch(() => {});
    }
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) return;
    onSave({
      id: initialDeposit ? initialDeposit.id : `dep_${Date.now()}`,
      date,
      channel,
      mode,
      reference: reference.trim() || `${channel}-${date.slice(5).replace('-', '')}`,
      partyNote: partyNote.trim() || `${channel} ${mode}`,
      amount,
      proof,
    });
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {isEditing ? 'Edit Bank Deposit / Transfer' : 'Log Bank Deposit / Transfer'}
            </h3>
            <p className="text-xs text-slate-400">
              Deducts from Cash In Hand and appears in Daily Report
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">Channel</label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as DepositChannel)}
                className={selectClass}
              >
                <option value="MBL">Meezan Bank (MBL)</option>
                <option value="BAH">Bank Al Habib (BAH)</option>
                <option value="JazzCash">JazzCash</option>
                <option value="Counter Cash">Counter Cash</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as DepositMode)}
                className={selectClass}
              >
                <option value="Cash Deposit">Cash Deposit</option>
                <option value="Online Transfer">Online Transfer</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Amount (PKR)</label>
            <input
              type="number"
              min={1}
              required
              value={amount || ''}
              onChange={(e) => setAmount(Number(e.target.value) || 0)}
              className={`${inputClass} text-right font-mono tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Slip / Reference #
            </label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. MB-DEP-402 or JC-TID-7741"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Party / Note</label>
            <input
              type="text"
              value={partyNote}
              onChange={(e) => setPartyNote(e.target.value)}
              placeholder="Counter cash deposit or party settlement note"
              className={inputClass}
            />
          </div>
          <ProofPickerField
            label="Deposit Slip / Transfer Proof (Photo or PDF, Optional)"
            proof={proof}
            preserveProofId={initialDeposit?.proof?.id}
            onChange={setProof}
            onBusyChange={setProofBusy}
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={proofBusy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {proofBusy ? 'Uploading...' : isEditing ? 'Save Changes' : 'Save Deposit'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ==================== ADD / EDIT EXPENSE MODAL ==================== */
interface NewExpenseModalProps {
  categories: string[];
  defaultDate: string;
  initialExpense?: ExpenseEntry;
  onClose: () => void;
  onSave: (expense: ExpenseEntry) => void;
}

export const NewExpenseModal: React.FC<NewExpenseModalProps> = ({
  categories,
  defaultDate,
  initialExpense,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialExpense);
  const initialIsCustom = Boolean(
    initialExpense && !categories.includes(initialExpense.category)
  );
  const [date, setDate] = useState(initialExpense?.date || defaultDate);
  const [category, setCategory] = useState(
    initialExpense
      ? initialIsCustom
        ? '__CUSTOM__'
        : initialExpense.category
      : categories[4] || categories[0] || 'Paid to Boss'
  );
  const [customCategory, setCustomCategory] = useState(
    initialIsCustom && initialExpense ? initialExpense.category : ''
  );
  const [description, setDescription] = useState(initialExpense?.description || '');
  const [amount, setAmount] = useState<number>(initialExpense?.amount ?? 0);
  const [proof, setProof] = useState<ProofAttachment | undefined>(initialExpense?.proof);
  const [proofBusy, setProofBusy] = useState(false);

  const handleCancel = () => {
    if (proof && proof.id !== initialExpense?.proof?.id) {
      void deleteProofImage(proof.id).catch(() => {});
    }
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (amount <= 0) return;
    const finalCat = category === '__CUSTOM__' ? customCategory.trim() || 'Misc Expense' : category;
    onSave({
      id: initialExpense ? initialExpense.id : `exp_${Date.now()}`,
      date,
      category: finalCat,
      description: description.trim() || finalCat,
      amount,
      proof,
    });
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {isEditing ? 'Edit Expense Voucher' : 'Record Expense'}
            </h3>
            <p className="text-xs text-slate-400">Auto-deducts from Daily Cash Ledger</p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Expense Head</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={selectClass}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value="__CUSTOM__">+ Custom Expense Category</option>
            </select>
          </div>
          {category === '__CUSTOM__' && (
            <div>
              <label className="block text-xs font-semibold text-slate-300">Custom Category</label>
              <input
                type="text"
                required
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                className={inputClass}
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-300">Amount (PKR)</label>
            <input
              type="number"
              min={1}
              required
              value={amount || ''}
              onChange={(e) => setAmount(Number(e.target.value) || 0)}
              className={`${inputClass} text-right font-mono tabular-nums`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Voucher details or recipient..."
              className={inputClass}
            />
          </div>
          <ProofPickerField
            label="Receipt / Voucher Proof (Photo or PDF, Optional)"
            proof={proof}
            preserveProofId={initialExpense?.proof?.id}
            onChange={setProof}
            onBusyChange={setProofBusy}
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={proofBusy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
          >
            {proofBusy ? 'Uploading...' : isEditing ? 'Save Changes' : 'Save Expense'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ==================== NEW / EDIT PURCHASE (AWB) MODAL ==================== */
interface NewPurchaseModalProps {
  state: LedgerState;
  defaultDate: string;
  initialPurchase?: PurchaseRecord;
  onClose: () => void;
  onSave: (purchase: PurchaseRecord) => void;
}

export const NewPurchaseModal: React.FC<NewPurchaseModalProps> = ({
  state,
  defaultDate,
  initialPurchase,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialPurchase);
  const [date, setDate] = useState(initialPurchase?.date || defaultDate);
  const [supplier, setSupplier] = useState(
    initialPurchase?.supplier || state.config.suppliers[0] || 'Malaysia'
  );
  const [awbNo, setAwbNo] = useState(initialPurchase?.awbNo || '');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'Credit'>(
    initialPurchase?.paymentMode || 'Credit'
  );
  const [lines, setLines] = useState<PurchaseLineItem[]>(
    initialPurchase && initialPurchase.lines.length > 0
      ? initialPurchase.lines.map((l) => ({ ...l }))
      : [{ varietyId: 'rose_imp', units: 500, costPerUnit: 180 }]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const valid = lines.filter((l) => l.units > 0);
    if (valid.length === 0) return;
    onSave({
      id: initialPurchase ? initialPurchase.id : `pur_${Date.now()}`,
      date,
      supplier,
      awbNo: awbNo.trim() || `AWB-${Date.now().toString().slice(-5)}`,
      paymentMode,
      lines: valid,
      notes: initialPurchase?.notes,
    });
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {isEditing
                ? `Edit AWB Purchase #${initialPurchase?.awbNo || ''}`
                : 'Log Incoming Stock (AWB Purchase)'}
            </h3>
            <p className="text-xs text-slate-400">
              Adds stems to Flower Stock Reconciliation immediately
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Arrival Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Supplier</label>
            <select
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              className={selectClass}
            >
              {(() => {
                const seen = new Set<string>();
                const options: string[] = [];
                const pushUnique = (name: string) => {
                  const trimmed = name.trim();
                  if (!trimmed) return;
                  const key = trimmed.toLowerCase();
                  if (seen.has(key)) return;
                  seen.add(key);
                  options.push(trimmed);
                };
                state.config.suppliers.forEach(pushUnique);
                pushUnique('Kenya');
                if (supplier) pushUnique(supplier);
                return options.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ));
              })()}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">AWB / Shipment #</label>
            <input
              type="text"
              required
              value={awbNo}
              onChange={(e) => setAwbNo(e.target.value)}
              placeholder="e.g. 232-99142811"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Payment Basis</label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value as 'Cash' | 'Credit')}
              className={selectClass}
            >
              <option value="Credit">Supplier Credit (Pay Later)</option>
              <option value="Cash">Cash Purchase (Deduct Cash)</option>
            </select>
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Flower Stems Received</span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [...prev, { varietyId: 'gypso_imp', units: 500, costPerUnit: 180 }])
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400"
            >
              <Plus className="h-3.5 w-3.5" /> Add Variety
            </button>
          </div>

          <div className="space-y-2">
            {lines.map((line, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2"
              >
                <div className="col-span-12 sm:col-span-5">
                  <select
                    value={line.varietyId}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, varietyId: e.target.value } : r))
                      )
                    }
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-100 focus:outline-none"
                  >
                    {state.varieties
                      .filter((v) => !v.isService)
                      .map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="col-span-5 sm:col-span-3">
                  <span className="mb-0.5 block text-[10px] font-medium text-slate-400 sm:hidden">Stems</span>
                  <input
                    type="number"
                    min={1}
                    value={line.units}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, units: Number(e.target.value) || 0 } : r
                        )
                      )
                    }
                    placeholder="Stems"
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:outline-none"
                  />
                </div>
                <div className="col-span-5 sm:col-span-3">
                  <span className="mb-0.5 block text-[10px] font-medium text-slate-400 sm:hidden">Cost/stem</span>
                  <input
                    type="number"
                    min={0}
                    value={line.costPerUnit}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, costPerUnit: Number(e.target.value) || 0 } : r
                        )
                      )
                    }
                    placeholder="Cost/stem"
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:outline-none"
                  />
                </div>
                <div className="col-span-2 pt-3.5 text-right sm:col-span-1 sm:pt-0">
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            {isEditing ? 'Save Changes' : 'Save AWB Purchase'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ==================== LOG / EDIT WASTAGE MODAL ==================== */
interface NewWastageModalProps {
  state: LedgerState;
  defaultDate: string;
  initialEntry?: WastageEntry;
  onClose: () => void;
  onSave: (entry: WastageEntry) => void;
}

export const NewWastageModal: React.FC<NewWastageModalProps> = ({
  state,
  defaultDate,
  initialEntry,
  onClose,
  onSave,
}) => {
  const isEditing = Boolean(initialEntry);
  const flowerVarieties = useMemo(
    () => state.varieties.filter((v) => !v.isService),
    [state.varieties]
  );
  const defaultVarietyId =
    initialEntry?.varietyId ||
    (flowerVarieties.some((v) => v.id === 'rose_imp')
      ? 'rose_imp'
      : flowerVarieties[0]?.id || 'rose_imp');

  const [date, setDate] = useState(initialEntry?.date || defaultDate);
  const [varietyId, setVarietyId] = useState(defaultVarietyId);
  const [color, setColor] = useState(initialEntry?.color || '');
  const [units, setUnits] = useState<number>(initialEntry?.units ?? 10);
  const [unitCostInput, setUnitCostInput] = useState<string>(() => {
    if (typeof initialEntry?.unitCost === 'number') return String(initialEntry.unitCost);
    const suggested = getSuggestedWastageUnitCost(state, defaultVarietyId);
    return suggested > 0 ? String(suggested) : '';
  });
  const [costTouched, setCostTouched] = useState<boolean>(
    typeof initialEntry?.unitCost === 'number'
  );
  const [category, setCategory] = useState<WastageCategory>(
    initialEntry?.category || 'Transit Damage'
  );
  const [stage, setStage] = useState<WastageStage>(initialEntry?.stage || 'Chiller Storage');
  const [supplierOrAwb, setSupplierOrAwb] = useState(initialEntry?.supplierOrAwb || '');
  const [actionTaken, setActionTaken] = useState<WastageAction>(
    initialEntry?.actionTaken || 'Discarded'
  );
  const [reportedBy, setReportedBy] = useState(initialEntry?.reportedBy || '');
  const [reason, setReason] = useState(
    initialEntry?.reason ?? 'Damaged stems in transit / chiller'
  );
  const [notes, setNotes] = useState(initialEntry?.notes || '');
  const [proof, setProof] = useState<ProofAttachment | undefined>(initialEntry?.proof);
  const [uploadingProof, setUploadingProof] = useState(false);

  const stockBalanceMap = useMemo(() => {
    const rows = computeStockReconciliation(state);
    return new Map(rows.map((r) => [r.variety.id, r.closingBalance]));
  }, [state]);

  const supplierSuggestions = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (val: string) => {
      const trimmed = val.trim();
      if (!trimmed || seen.has(trimmed.toLowerCase())) return;
      seen.add(trimmed.toLowerCase());
      list.push(trimmed);
    };
    state.purchases
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 25)
      .forEach((p) => {
        if (p.awbNo?.trim()) {
          add(`${p.supplier} · AWB ${p.awbNo.trim()}`);
        }
        add(p.supplier);
      });
    state.config.suppliers.forEach((s) => add(s));
    return list;
  }, [state.purchases, state.config.suppliers]);

  const availableStems = useMemo(() => {
    const base = stockBalanceMap.get(varietyId) ?? 0;
    if (initialEntry && initialEntry.varietyId === varietyId) {
      return base + initialEntry.units;
    }
    return base;
  }, [stockBalanceMap, varietyId, initialEntry]);

  const parsedUnitCost = useMemo(() => {
    const trimmed = unitCostInput.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  }, [unitCostInput]);

  const fallbackRate = useMemo(
    () => state.varieties.find((v) => v.id === varietyId)?.defaultRate ?? 0,
    [state.varieties, varietyId]
  );

  const effectiveRate = parsedUnitCost ?? fallbackRate;
  const estimatedLoss = Math.max(0, (units || 0) * effectiveRate);
  const exceedsStock = units > 0 && units > availableStems;

  const handleVarietyChange = (nextId: string) => {
    setVarietyId(nextId);
    if (!costTouched) {
      const suggested = getSuggestedWastageUnitCost(state, nextId);
      setUnitCostInput(suggested > 0 ? String(suggested) : '');
    }
  };

  const handleCancel = () => {
    if (proof && proof.id !== initialEntry?.proof?.id) {
      void deleteProofImage(proof.id).catch(() => {
        // Non-fatal orphan cleanup
      });
    }
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingProof || units <= 0) return;

    const entry: WastageEntry = {
      id: initialEntry?.id || `waste_${Date.now()}`,
      date,
      varietyId,
      units: Math.round(units),
      reason: reason.trim() || category || 'Wastage',
      category,
      stage,
      actionTaken,
    };

    const trimmedColor = color.trim().slice(0, 80);
    if (trimmedColor) entry.color = trimmedColor;

    const trimmedSupplier = supplierOrAwb.trim().slice(0, 120);
    if (trimmedSupplier) entry.supplierOrAwb = trimmedSupplier;

    if (parsedUnitCost !== undefined) {
      entry.unitCost = Math.round(parsedUnitCost * 100) / 100;
    }

    const trimmedReporter = reportedBy.trim().slice(0, 80);
    if (trimmedReporter) entry.reportedBy = trimmedReporter;

    const trimmedNotes = notes.trim().slice(0, 1000);
    if (trimmedNotes) entry.notes = trimmedNotes;

    if (proof) entry.proof = proof;

    onSave(entry);
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              {isEditing ? 'Edit Wastage Entry' : 'Log Flower Wastage'}
            </h3>
            <p className="text-xs text-slate-400">
              {isEditing
                ? 'Update damage details, valuation, or claim status · Stock adjusts automatically'
                : 'Deducts damaged stems from active chiller inventory & tracks loss value'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300">Date</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Flower Variety</label>
              <select
                value={varietyId}
                onChange={(e) => handleVarietyChange(e.target.value)}
                className={selectClass}
              >
                {flowerVarieties.map((v) => {
                  const baseBal = stockBalanceMap.get(v.id) ?? 0;
                  const avail =
                    initialEntry && initialEntry.varietyId === v.id
                      ? baseBal + initialEntry.units
                      : baseBal;
                  return (
                    <option key={v.id} value={v.id}>
                      {v.name} (Avail: {formatNumber(avail)})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Color / Grade <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <input
                type="text"
                maxLength={80}
                list="wastage-color-suggestions"
                placeholder="e.g. Red, White, 50cm"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className={inputClass}
              />
              <datalist id="wastage-color-suggestions">
                {WASTAGE_COLOR_SUGGESTIONS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Wasted Stems</label>
              <input
                type="number"
                min={1}
                step={1}
                required
                value={units || ''}
                onChange={(e) => setUnits(Math.max(0, Number(e.target.value) || 0))}
                className={`${inputClass} text-right font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Cost / Stem (PKR)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                placeholder={fallbackRate > 0 ? `Est. ${fallbackRate}` : '0'}
                value={unitCostInput}
                onChange={(e) => {
                  setCostTouched(true);
                  setUnitCostInput(e.target.value);
                }}
                className={`${inputClass} text-right font-mono tabular-nums`}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
            <span className="text-slate-400">
              Chiller available:{' '}
              <span className="font-mono font-semibold text-slate-200 tabular-nums">
                {formatNumber(availableStems)} stems
              </span>
            </span>
            <span className="text-slate-400">
              {parsedUnitCost === undefined ? 'Est. Loss' : 'Loss Value'}:{' '}
              <span className="font-mono font-semibold text-rose-400 tabular-nums">
                PKR {formatPKR(estimatedLoss)}
              </span>
            </span>
          </div>

          {exceedsStock && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              Heads up: {formatNumber(units)} stems exceeds current chiller balance (
              {formatNumber(availableStems)}). Saving will set this variety&apos;s balance to{' '}
              <span className="font-mono font-semibold">
                {formatNumber(availableStems - units)}
              </span>{' '}
              stems.
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300">Damage Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as WastageCategory)}
                className={selectClass}
              >
                {WASTAGE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Stage / Location</label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as WastageStage)}
                className={selectClass}
              >
                {WASTAGE_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Supplier / AWB # <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <input
                type="text"
                maxLength={120}
                list="wastage-supplier-suggestions"
                placeholder="e.g. Kap Lok · AWB 176-4829"
                value={supplierOrAwb}
                onChange={(e) => setSupplierOrAwb(e.target.value)}
                className={inputClass}
              />
              <datalist id="wastage-supplier-suggestions">
                {supplierSuggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Action / Disposal
              </label>
              <select
                value={actionTaken}
                onChange={(e) => setActionTaken(e.target.value as WastageAction)}
                className={selectClass}
              >
                {WASTAGE_ACTIONS.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300">Reason Summary</label>
              <input
                type="text"
                maxLength={500}
                placeholder="e.g. Bent necks & bruised petals on arrival"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Reported / Checked By{' '}
                <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <input
                type="text"
                maxLength={80}
                placeholder="Staff name"
                value={reportedBy}
                onChange={(e) => setReportedBy(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Detailed Notes / Claim Remarks{' '}
              <span className="font-normal text-slate-500">(optional)</span>
            </label>
            <textarea
              rows={2}
              maxLength={1000}
              placeholder="Box condition, temperature readings, supplier claim ref, or partial salvage details..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`${inputClass} resize-y`}
            />
          </div>

          <ProofPickerField
            label="Damage Proof (Photo or PDF, Optional)"
            helperText="Photo or PDF for supplier claims · Max 10 MB"
            proof={proof}
            preserveProofId={initialEntry?.proof?.id}
            onChange={setProof}
            onBusyChange={setUploadingProof}
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={handleCancel}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={uploadingProof || units <= 0}
            className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
          >
            {uploadingProof
              ? 'Uploading Proof...'
              : isEditing
                ? 'Save Changes'
                : 'Record Wastage'}
          </button>
        </div>
      </form>
    </div>
  );
};

/* ==================== ADD PARTY MODAL ==================== */
interface AddPartyModalProps {
  nextSrNo: number;
  onClose: () => void;
  onSave: (party: Party) => void;
}

export const AddPartyModal: React.FC<AddPartyModalProps> = ({ nextSrNo, onClose, onSave }) => {
  const [name, setName] = useState('');
  const [openingBalance, setOpeningBalance] = useState<number>(0);
  const [city, setCity] = useState('Lahore');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      id: `p_${Date.now()}`,
      srNo: nextSrNo,
      name: name.trim(),
      type: 'credit',
      openingBalance: Math.max(0, openingBalance),
      city: city.trim() || undefined,
    });
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Add Credit Party (Sr #{nextSrNo})
            </h3>
            <p className="text-xs text-slate-400">
              Create a new debit / credit customer ledger account
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Party Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Royal Florist # 117"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Opening Balance (PKR)
              </label>
              <input
                type="number"
                min={0}
                value={openingBalance}
                onChange={(e) => setOpeningBalance(Number(e.target.value) || 0)}
                className={`${inputClass} text-right font-mono tabular-nums`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Create Party
          </button>
        </div>
      </form>
    </div>
  );
};



/* ==================== INLINE CONFIRMATION DIALOG ==================== */
interface ConfirmActionModalProps {
  title: string;
  message: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  title,
  message,
  confirmLabel,
  onCancel,
  onConfirm,
}) => {
  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="animate-dialog w-full max-w-sm rounded-xl border border-slate-800 bg-slate-900 p-6">
        <h3 className="font-display text-base font-bold text-white">{title}</h3>
        <p className="mt-2 text-xs text-slate-400">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg border border-slate-700 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ==================== NEW KARACHI SHIPMENT MODAL ==================== */
interface NewKarachiShipmentModalProps {
  state: LedgerState;
  defaultDate: string;
  initialVarietyId?: string;
  onClose: () => void;
  onSave: (shipment: KarachiShipment, logFreightAsExpense: boolean) => void;
}

export const NewKarachiShipmentModal: React.FC<NewKarachiShipmentModalProps> = ({
  state,
  defaultDate,
  initialVarietyId,
  onClose,
  onSave,
}) => {
  const flowerVarieties = useMemo(
    () => state.varieties.filter((v) => !v.isService),
    [state.varieties]
  );

  const stockMap = useMemo(
    () =>
      new Map(computeStockReconciliation(state).map((r) => [r.variety.id, r.closingBalance])),
    [state]
  );

  const nextRefNo = useMemo(() => {
    const nums = (state.karachiShipments || [])
      .map((s) => {
        const m = s.referenceNo.match(/(\d+)$/);
        return m ? Number(m[1]) : 0;
      })
      .filter((n) => Number.isFinite(n) && n > 0);
    const next = nums.length > 0 ? Math.max(...nums) + 1 : 101;
    return `KHI-${next}`;
  }, [state.karachiShipments]);

  const defaultVariety = useMemo(() => {
    if (initialVarietyId && flowerVarieties.some((v) => v.id === initialVarietyId)) {
      return flowerVarieties.find((v) => v.id === initialVarietyId)!;
    }
    return (
      flowerVarieties.find((v) => (stockMap.get(v.id) ?? 0) > 0) ||
      flowerVarieties[0] || { id: 'rose_imp', defaultRate: 240 }
    );
  }, [flowerVarieties, initialVarietyId, stockMap]);

  const [date, setDate] = useState(defaultDate);
  const [referenceNo, setReferenceNo] = useState(nextRefNo);
  const [transportMode, setTransportMode] = useState<KarachiTransportMode>('Cargo / Air');
  const [vehicleOrFlight, setVehicleOrFlight] = useState('');
  const [receiverName, setReceiverName] = useState('Karachi Branch');
  const [boxes, setBoxes] = useState<string>('');
  const [freightCost, setFreightCost] = useState<number>(0);
  const [logFreightAsExpense, setLogFreightAsExpense] = useState(false);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<KarachiShipmentLineItem[]>([
    { varietyId: defaultVariety.id, units: 100, rate: defaultVariety.defaultRate },
  ]);

  // Cumulative requested per variety across rows so duplicate variety lines warn accurately
  const requestedByVariety = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of lines) {
      map.set(l.varietyId, (map.get(l.varietyId) ?? 0) + (l.units || 0));
    }
    return map;
  }, [lines]);

  const totalStems = lines.reduce((sum, l) => sum + (l.units || 0), 0);
  const estValue = lines.reduce((sum, l) => sum + (l.units || 0) * (l.rate || 0), 0);

  const hasOverStockWarning = Array.from(requestedByVariety.entries()).some(
    ([vid, qty]) => qty > (stockMap.get(vid) ?? 0)
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validLines = lines.filter((l) => l.units > 0);
    if (validLines.length === 0) return;

    const cleanFreight = Math.max(0, Number(freightCost) || 0);
    const shouldLogExp = logFreightAsExpense && cleanFreight > 0;
    const shipmentId = `khi_${Date.now()}`;
    const linkedExpenseId = shouldLogExp ? `exp_khi_${Date.now()}` : undefined;

    onSave(
      {
        id: shipmentId,
        date,
        referenceNo: referenceNo.trim() || nextRefNo,
        transportMode,
        vehicleOrFlight: vehicleOrFlight.trim() || undefined,
        receiverName: receiverName.trim() || 'Karachi Branch',
        boxes: Number(boxes) > 0 ? Math.round(Number(boxes)) : undefined,
        freightCost: cleanFreight > 0 ? cleanFreight : undefined,
        linkedExpenseId,
        lines: validLines.map((l) => ({
          varietyId: l.varietyId,
          units: Math.round(l.units),
          rate: l.rate && l.rate > 0 ? l.rate : undefined,
        })),
        notes: notes.trim() || undefined,
      },
      shouldLogExp
    );
    onClose();
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 p-0 sm:items-center sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="animate-modal max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-800 bg-slate-900 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-xl sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Send Flower Shipment to Karachi
            </h3>
            <p className="text-xs text-slate-400">
              Automatically deducts dispatched stems from your Lahore chiller flower stock
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-300">Dispatch Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Challan / Bilty #
            </label>
            <input
              type="text"
              required
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="e.g. KHI-101"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Transport Mode</label>
            <select
              value={transportMode}
              onChange={(e) => setTransportMode(e.target.value as KarachiTransportMode)}
              className={selectClass}
            >
              <option value="Cargo / Air">Cargo / Air</option>
              <option value="Bus / Coach">Bus / Coach</option>
              <option value="Truck / Chiller">Truck / Chiller</option>
              <option value="Courier">Courier</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Flight / Vehicle / AWB #
            </label>
            <input
              type="text"
              value={vehicleOrFlight}
              onChange={(e) => setVehicleOrFlight(e.target.value)}
              placeholder="Optional e.g. PK-305 / Bus #12"
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Receiver / Branch</label>
            <input
              type="text"
              value={receiverName}
              onChange={(e) => setReceiverName(e.target.value)}
              placeholder="Karachi Branch"
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300">Boxes / Cartons</label>
            <input
              type="number"
              min={0}
              value={boxes}
              onChange={(e) => setBoxes(e.target.value)}
              placeholder="Optional"
              className={`${inputClass} text-right font-mono tabular-nums`}
            />
          </div>
        </div>

        {/* Flower Line Items */}
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">
              Flower Varieties to Dispatch
            </span>
            <button
              type="button"
              onClick={() => {
                const usedIds = new Set(lines.map((l) => l.varietyId));
                const nextVar =
                  flowerVarieties.find(
                    (v) => !usedIds.has(v.id) && (stockMap.get(v.id) ?? 0) > 0
                  ) ||
                  flowerVarieties.find((v) => !usedIds.has(v.id)) ||
                  flowerVarieties[0];
                if (nextVar) {
                  setLines((prev) => [
                    ...prev,
                    { varietyId: nextVar.id, units: 50, rate: nextVar.defaultRate },
                  ]);
                }
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
            >
              <Plus className="h-3.5 w-3.5" /> Add Variety
            </button>
          </div>

          <div className="space-y-2">
            {lines.map((line, index) => {
              const avail = stockMap.get(line.varietyId) ?? 0;
              const totalReqForVar = requestedByVariety.get(line.varietyId) ?? 0;
              const remaining = avail - totalReqForVar;
              const isOver = remaining < 0;
              return (
                <div
                  key={index}
                  className={`grid grid-cols-12 items-center gap-2 rounded-lg border p-2.5 ${
                    isOver
                      ? 'border-amber-500/40 bg-amber-500/5'
                      : 'border-slate-800 bg-slate-950/60'
                  }`}
                >
                  <div className="col-span-12 sm:col-span-5">
                    <select
                      value={line.varietyId}
                      onChange={(e) => {
                        const v = flowerVarieties.find((item) => item.id === e.target.value);
                        setLines((prev) =>
                          prev.map((row, idx) =>
                            idx === index
                              ? {
                                  ...row,
                                  varietyId: e.target.value,
                                  rate: v ? v.defaultRate : row.rate,
                                }
                              : row
                          )
                        );
                      }}
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
                    >
                      {flowerVarieties.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name} (Avail: {formatNumber(stockMap.get(v.id) ?? 0)})
                        </option>
                      ))}
                    </select>
                    <p
                      className={`mt-0.5 text-[10px] tabular-nums ${
                        isOver ? 'text-amber-300 font-medium' : 'text-slate-400'
                      }`}
                    >
                      In chiller: {formatNumber(avail)} · After dispatch:{' '}
                      {formatNumber(remaining)} stems
                    </p>
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <span className="mb-0.5 block text-[10px] font-medium text-slate-400 sm:hidden">Stems</span>
                    <input
                      type="number"
                      min={1}
                      required
                      value={line.units}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, idx) =>
                            idx === index ? { ...row, units: Number(e.target.value) || 0 } : row
                          )
                        )
                      }
                      placeholder="Stems"
                      title="Stems sent to Karachi"
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <span className="mb-0.5 block text-[10px] font-medium text-slate-400 sm:hidden">Rate</span>
                    <input
                      type="number"
                      min={0}
                      value={line.rate ?? 0}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((row, idx) =>
                            idx === index ? { ...row, rate: Number(e.target.value) || 0 } : row
                          )
                        )
                      }
                      placeholder="Rate"
                      title="Estimated rate per stem (PKR)"
                      className="w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-right font-mono text-xs text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div className="col-span-3 pt-3.5 text-right font-mono text-xs font-semibold text-white tabular-nums sm:col-span-2 sm:pt-0">
                    {formatPKR((line.units || 0) * (line.rate || 0))}
                  </div>
                  <div className="col-span-1 pt-3.5 text-right sm:pt-0">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== index))}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {hasOverStockWarning && (
            <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              Note: One or more varieties exceed the current recorded Lahore chiller stock. Saving will deduct them and show a negative balance until incoming AWB stock is logged.
            </p>
          )}
        </div>

        {/* Freight & Totals */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-800 pt-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Cargo / Freight Charges (PKR, Optional)
            </label>
            <input
              type="number"
              min={0}
              value={freightCost || ''}
              onChange={(e) => setFreightCost(Number(e.target.value) || 0)}
              placeholder="0"
              className={`${inputClass} text-right font-mono tabular-nums`}
            />
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={logFreightAsExpense}
                onChange={(e) => setLogFreightAsExpense(e.target.checked)}
                disabled={freightCost <= 0}
                className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-emerald-500 disabled:opacity-40"
              />
              <span className={freightCost <= 0 ? 'text-slate-500' : 'text-slate-300'}>
                Also deduct freight from Cash Ledger as Cargo Bill expense
              </span>
            </label>
          </div>
          <div className="flex flex-col justify-center rounded-lg border border-slate-800 bg-slate-950 px-4 py-3 text-right">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Total Dispatch Summary
            </span>
            <p className="mt-1 font-mono text-lg font-bold text-sky-300 tabular-nums">
              {formatNumber(totalStems)} stems
            </p>
            <p className="font-mono text-xs text-slate-400 tabular-nums">
              Est. Value: PKR {formatPKR(estValue)}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <label className="block text-xs font-semibold text-slate-300">Notes (Optional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Packing notes, driver contact, or instructions..."
            className={inputClass}
          />
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Save &amp; Deduct Stock
          </button>
        </div>
      </form>
    </div>
  );
};
