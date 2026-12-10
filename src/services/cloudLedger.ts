import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteField,
  doc,
  FieldValue,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import {
  DepositChannel,
  DepositEntry,
  DepositMode,
  ExpenseEntry,
  FlowerVariety,
  KarachiShipment,
  KarachiTransportMode,
  LedgerConfig,
  LedgerState,
  Party,
  PartyPayment,
  PartyType,
  PaymentMethod,
  ProofAttachment,
  PurchaseRecord,
  SaleRecord,
  WastageAction,
  WastageCategory,
  WastageEntry,
  WastageStage,
} from '../types/ledger';
import { normalizeLedgerState } from './ledgerApi';

// Blueprint constants synchronized verbatim with firebase-blueprint.json & firestore.rules
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const PROOF_ID_PATTERN = /^proof_[a-f0-9]{32}\.(jpg|png|webp|gif|pdf)$/;
const MAX_ID_LEN = 128;
const MAX_LIST_ITEMS = 100;
const QUERY_PAGE_LIMIT = 1000;
const BATCH_OP_LIMIT = 400;

const ALLOWED_PARTY_TYPES: ReadonlySet<PartyType> = new Set(['credit', 'cash']);
const ALLOWED_PAYMENT_METHODS: ReadonlySet<PaymentMethod> = new Set([
  'Cash',
  'JazzCash',
  'BAH',
  'MBL',
  'Discount',
]);
const ALLOWED_DEPOSIT_CHANNELS: ReadonlySet<DepositChannel> = new Set([
  'BAH',
  'MBL',
  'JazzCash',
  'Counter Cash',
]);
const ALLOWED_DEPOSIT_MODES: ReadonlySet<DepositMode> = new Set([
  'Cash Deposit',
  'Online Transfer',
]);
const ALLOWED_KARACHI_MODES: ReadonlySet<KarachiTransportMode> = new Set([
  'Cargo / Air',
  'Bus / Coach',
  'Truck / Chiller',
  'Courier',
]);
const ALLOWED_PROOF_MIMES: ReadonlySet<ProofAttachment['mimeType']> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);
const ALLOWED_WASTAGE_CATEGORIES: ReadonlySet<WastageCategory> = new Set([
  'Transit Damage',
  'Chiller / Cold Burn',
  'Wilted / Expired',
  'Mold / Botrytis',
  'Broken Stems / Heads',
  'Handling / Packing',
  'Customer Return',
  'Shortage / Unusable',
  'Other',
]);
const ALLOWED_WASTAGE_STAGES: ReadonlySet<WastageStage> = new Set([
  'On Arrival (AWB)',
  'Chiller Storage',
  'Sorting / Grading',
  'Sales Counter',
  'Customer Return',
  'Karachi Dispatch',
]);
const ALLOWED_WASTAGE_ACTIONS: ReadonlySet<WastageAction> = new Set([
  'Discarded',
  'Supplier Claim',
  'Composted / Donated',
  'Re-trimmed (Partial)',
  'Pending Inspection',
]);

type SubcollectionKey =
  | 'varieties'
  | 'parties'
  | 'sales'
  | 'payments'
  | 'deposits'
  | 'expenses'
  | 'purchases'
  | 'wastage'
  | 'karachiShipments';

const SUBCOLLECTIONS: readonly SubcollectionKey[] = [
  'varieties',
  'parties',
  'sales',
  'payments',
  'deposits',
  'expenses',
  'purchases',
  'wastage',
  'karachiShipments',
];

export interface LedgerCounts {
  varieties: number;
  parties: number;
  sales: number;
  payments: number;
  deposits: number;
  expenses: number;
  purchases: number;
  wastage: number;
  karachiShipments: number;
}

export interface CloudLedgerMeta {
  ownerId: string;
  version: number;
  savedAtIso: string;
  autoSync: boolean;
  config: LedgerConfig;
  counts: LedgerCounts;
}

export interface CloudSaveResult {
  meta: CloudLedgerMeta;
  operationsWritten: number;
  skippedNoChanges: boolean;
}

interface SyncedCache {
  uid: string;
  headerExists: boolean;
  headerFingerprint: string;
  docs: Record<SubcollectionKey, Map<string, string>>;
}

let syncedCache: SyncedCache | null = null;

export function clearCloudSyncCache(): void {
  syncedCache = null;
}

function createEmptyDocsMap(): Record<SubcollectionKey, Map<string, string>> {
  return {
    varieties: new Map(),
    parties: new Map(),
    sales: new Map(),
    payments: new Map(),
    deposits: new Map(),
    expenses: new Map(),
    purchases: new Map(),
    wastage: new Map(),
    karachiShipments: new Map(),
  };
}

function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const s = typeof value === 'string' ? value : fallback;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function safeNonEmptyStr(value: unknown, maxLen: number, fallback: string): string {
  const trimmed = clampStr(value, maxLen).trim();
  return trimmed.length > 0 ? trimmed : fallback.slice(0, maxLen);
}

function safeNum(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function safeNonNeg(value: unknown, fallback = 0): number {
  const n = safeNum(value, fallback);
  return n < 0 ? 0 : n;
}

function safeId(value: unknown, fallbackPrefix: string, idx: number): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (raw.length >= 1 && raw.length <= MAX_ID_LEN && ID_PATTERN.test(raw)) {
    return raw;
  }
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, MAX_ID_LEN);
  if (cleaned.length >= 1 && ID_PATTERN.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}_${idx + 1}`;
}

function safeDate(value: unknown, fallback = '2026-12-01'): string {
  const s = typeof value === 'string' ? value.trim() : '';
  return DATE_PATTERN.test(s) ? s : fallback;
}

function safeProof(proof: ProofAttachment | undefined): ProofAttachment | undefined {
  if (!proof || typeof proof !== 'object') return undefined;
  const id = typeof proof.id === 'string' ? proof.id.trim() : '';
  if (!PROOF_ID_PATTERN.test(id)) return undefined;
  if (!ALLOWED_PROOF_MIMES.has(proof.mimeType)) return undefined;
  const size = safeNonNeg(proof.size, 0);
  if (size > 10485760) return undefined;
  return {
    id,
    name: safeNonEmptyStr(proof.name, 255, 'receipt.jpg'),
    mimeType: proof.mimeType,
    size,
    uploadedAt: safeNonEmptyStr(proof.uploadedAt, 64, new Date().toISOString()),
  };
}

function sanitizeConfig(cfg: LedgerConfig): LedgerConfig {
  const expenseCategories = (Array.isArray(cfg.expenseCategories) ? cfg.expenseCategories : [])
    .slice(0, MAX_LIST_ITEMS)
    .map((item) => clampStr(item, 120))
    .filter((item) => item.length > 0);

  const suppliers = (Array.isArray(cfg.suppliers) ? cfg.suppliers : [])
    .slice(0, MAX_LIST_ITEMS)
    .map((item) => clampStr(item, 120))
    .filter((item) => item.length > 0);

  const rawManagerName = clampStr(cfg.managerName, 120);

  return {
    companyName: safeNonEmptyStr(cfg.companyName, 160, 'Gulf International Traders'),
    branchName: clampStr(cfg.branchName, 120),
    managerName: rawManagerName.trim().toLowerCase() === 'waheed' ? '' : rawManagerName,
    currency: safeNonEmptyStr(cfg.currency, 16, 'PKR'),
    openingCashBalance: safeNum(cfg.openingCashBalance, 0),
    periodStart: safeDate(cfg.periodStart, '2026-12-01'),
    periodEnd: safeDate(cfg.periodEnd, '2026-12-31'),
    expenseCategories,
    suppliers,
  };
}

function computeCounts(state: LedgerState): LedgerCounts {
  return {
    varieties: state.varieties.length,
    parties: state.parties.length,
    sales: state.sales.length,
    payments: state.payments.length,
    deposits: state.deposits.length,
    expenses: state.expenses.length,
    purchases: state.purchases.length,
    wastage: state.wastage.length,
    karachiShipments: state.karachiShipments.length,
  };
}

type PlainRecord = Record<string, unknown>;

const OPTIONAL_KEYS: Record<SubcollectionKey, readonly string[]> = {
  varieties: ['isService', 'sortOrder'],
  parties: ['partyCode', 'phone', 'city', 'notes'],
  sales: ['notes', 'proof'],
  payments: ['reference', 'notes', 'proof'],
  deposits: ['proof'],
  expenses: ['proof'],
  purchases: ['notes'],
  wastage: [
    'color',
    'category',
    'stage',
    'supplierOrAwb',
    'unitCost',
    'actionTaken',
    'reportedBy',
    'notes',
    'proof',
  ],
  karachiShipments: ['vehicleOrFlight', 'receiverName', 'boxes', 'freightCost', 'linkedExpenseId', 'notes'],
};

function buildSanitizedCollections(
  uid: string,
  state: LedgerState
): Record<SubcollectionKey, Map<string, PlainRecord>> {
  const result: Record<SubcollectionKey, Map<string, PlainRecord>> = {
    varieties: new Map(),
    parties: new Map(),
    sales: new Map(),
    payments: new Map(),
    deposits: new Map(),
    expenses: new Map(),
    purchases: new Map(),
    wastage: new Map(),
    karachiShipments: new Map(),
  };

  state.varieties.forEach((v, idx) => {
    const id = safeId(v.id, 'var', idx);
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      name: safeNonEmptyStr(v.name, 160, id),
      shortLabel: clampStr(v.shortLabel, 80),
      defaultRate: safeNonNeg(v.defaultRate, 0),
      openingStock: safeNonNeg(v.openingStock, 0),
      sortOrder: idx,
    };
    if (typeof v.isService === 'boolean') docData.isService = v.isService;
    result.varieties.set(id, docData);
  });

  state.parties.forEach((p, idx) => {
    const id = safeId(p.id, 'party', idx);
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      srNo: safeNonNeg(p.srNo, idx + 1),
      name: safeNonEmptyStr(p.name, 160, `Party ${idx + 1}`),
      type: ALLOWED_PARTY_TYPES.has(p.type) ? p.type : 'credit',
      openingBalance: safeNum(p.openingBalance, 0),
    };
    if (typeof p.partyCode === 'string' && p.partyCode.length > 0) {
      docData.partyCode = clampStr(p.partyCode, 64);
    }
    if (typeof p.phone === 'string' && p.phone.length > 0) {
      docData.phone = clampStr(p.phone, 40);
    }
    if (typeof p.city === 'string' && p.city.length > 0) {
      docData.city = clampStr(p.city, 80);
    }
    if (typeof p.notes === 'string' && p.notes.length > 0) {
      docData.notes = clampStr(p.notes, 1000);
    }
    result.parties.set(id, docData);
  });

  state.sales.forEach((s, idx) => {
    const id = safeId(s.id, 'sale', idx);
    const lines = (Array.isArray(s.lines) ? s.lines : [])
      .slice(0, MAX_LIST_ITEMS)
      .map((l, lIdx) => ({
        varietyId: safeId(l.varietyId, 'var', lIdx),
        units: safeNonNeg(l.units, 0),
        rate: safeNonNeg(l.rate, 0),
      }));
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      date: safeDate(s.date),
      billNo: safeNonEmptyStr(s.billNo, 64, String(idx + 1)),
      partyId: safeId(s.partyId, 'cash_sale', idx),
      mode: ALLOWED_PARTY_TYPES.has(s.mode) ? s.mode : 'credit',
      lines,
      paidCash: safeNonNeg(s.paidCash, 0),
      discount: safeNonNeg(s.discount, 0),
    };
    if (typeof s.notes === 'string' && s.notes.length > 0) {
      docData.notes = clampStr(s.notes, 1000);
    }
    const proof = safeProof(s.proof);
    if (proof) docData.proof = proof;
    result.sales.set(id, docData);
  });

  state.payments.forEach((p, idx) => {
    const id = safeId(p.id, 'pay', idx);
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      date: safeDate(p.date),
      partyId: safeId(p.partyId, 'unallocated_sync', idx),
      amount: safeNonNeg(p.amount, 0),
      discount: safeNonNeg(p.discount, 0),
      method: ALLOWED_PAYMENT_METHODS.has(p.method) ? p.method : 'Cash',
    };
    if (typeof p.reference === 'string' && p.reference.length > 0) {
      docData.reference = clampStr(p.reference, 160);
    }
    if (typeof p.notes === 'string' && p.notes.length > 0) {
      docData.notes = clampStr(p.notes, 1000);
    }
    const proof = safeProof(p.proof);
    if (proof) docData.proof = proof;
    result.payments.set(id, docData);
  });

  state.deposits.forEach((d, idx) => {
    const id = safeId(d.id, 'dep', idx);
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      date: safeDate(d.date),
      channel: ALLOWED_DEPOSIT_CHANNELS.has(d.channel) ? d.channel : 'Counter Cash',
      mode: ALLOWED_DEPOSIT_MODES.has(d.mode) ? d.mode : 'Cash Deposit',
      reference: clampStr(d.reference, 160),
      partyNote: clampStr(d.partyNote, 500),
      amount: safeNonNeg(d.amount, 0),
    };
    const proof = safeProof(d.proof);
    if (proof) docData.proof = proof;
    result.deposits.set(id, docData);
  });

  state.expenses.forEach((e, idx) => {
    const id = safeId(e.id, 'exp', idx);
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      date: safeDate(e.date),
      category: safeNonEmptyStr(e.category, 120, 'General'),
      description: clampStr(e.description, 1000),
      amount: safeNonNeg(e.amount, 0),
    };
    const proof = safeProof(e.proof);
    if (proof) docData.proof = proof;
    result.expenses.set(id, docData);
  });

  state.purchases.forEach((p, idx) => {
    const id = safeId(p.id, 'pur', idx);
    const lines = (Array.isArray(p.lines) ? p.lines : [])
      .slice(0, MAX_LIST_ITEMS)
      .map((l, lIdx) => ({
        varietyId: safeId(l.varietyId, 'var', lIdx),
        units: safeNonNeg(l.units, 0),
        costPerUnit: safeNonNeg(l.costPerUnit, 0),
      }));
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      date: safeDate(p.date),
      supplier: safeNonEmptyStr(p.supplier, 120, 'Local'),
      awbNo: clampStr(p.awbNo, 120),
      paymentMode: p.paymentMode === 'Cash' ? 'Cash' : 'Credit',
      lines,
    };
    if (typeof p.notes === 'string' && p.notes.length > 0) {
      docData.notes = clampStr(p.notes, 1000);
    }
    result.purchases.set(id, docData);
  });

  state.wastage.forEach((w, idx) => {
    const id = safeId(w.id, 'waste', idx);
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      date: safeDate(w.date),
      varietyId: safeId(w.varietyId, 'var', idx),
      units: safeNonNeg(w.units, 0),
      reason: clampStr(w.reason, 500),
    };
    if (typeof w.color === 'string' && w.color.trim().length > 0) {
      docData.color = clampStr(w.color.trim(), 80);
    }
    if (w.category && ALLOWED_WASTAGE_CATEGORIES.has(w.category)) {
      docData.category = w.category;
    }
    if (w.stage && ALLOWED_WASTAGE_STAGES.has(w.stage)) {
      docData.stage = w.stage;
    }
    if (typeof w.supplierOrAwb === 'string' && w.supplierOrAwb.trim().length > 0) {
      docData.supplierOrAwb = clampStr(w.supplierOrAwb.trim(), 120);
    }
    if (typeof w.unitCost === 'number' && Number.isFinite(w.unitCost) && w.unitCost >= 0) {
      docData.unitCost = w.unitCost;
    }
    if (w.actionTaken && ALLOWED_WASTAGE_ACTIONS.has(w.actionTaken)) {
      docData.actionTaken = w.actionTaken;
    }
    if (typeof w.reportedBy === 'string' && w.reportedBy.trim().length > 0) {
      docData.reportedBy = clampStr(w.reportedBy.trim(), 80);
    }
    if (typeof w.notes === 'string' && w.notes.trim().length > 0) {
      docData.notes = clampStr(w.notes.trim(), 1000);
    }
    const proof = safeProof(w.proof);
    if (proof) docData.proof = proof;
    result.wastage.set(id, docData);
  });

  state.karachiShipments.forEach((k, idx) => {
    const id = safeId(k.id, 'khi', idx);
    const lines = (Array.isArray(k.lines) ? k.lines : [])
      .slice(0, MAX_LIST_ITEMS)
      .map((l, lIdx) => {
        const line: PlainRecord = {
          varietyId: safeId(l.varietyId, 'var', lIdx),
          units: safeNonNeg(l.units, 0),
        };
        if (typeof l.rate === 'number' && Number.isFinite(l.rate) && l.rate >= 0) {
          line.rate = l.rate;
        }
        return line;
      });
    const docData: PlainRecord = {
      id,
      ownerId: uid,
      date: safeDate(k.date),
      referenceNo: safeNonEmptyStr(k.referenceNo, 80, `KHI-${idx + 1}`),
      transportMode: ALLOWED_KARACHI_MODES.has(k.transportMode)
        ? k.transportMode
        : 'Cargo / Air',
      lines,
    };
    if (typeof k.vehicleOrFlight === 'string' && k.vehicleOrFlight.length > 0) {
      docData.vehicleOrFlight = clampStr(k.vehicleOrFlight, 120);
    }
    if (typeof k.receiverName === 'string' && k.receiverName.length > 0) {
      docData.receiverName = clampStr(k.receiverName, 120);
    }
    if (typeof k.boxes === 'number' && Number.isFinite(k.boxes) && k.boxes >= 0) {
      docData.boxes = k.boxes;
    }
    if (typeof k.freightCost === 'number' && Number.isFinite(k.freightCost) && k.freightCost >= 0) {
      docData.freightCost = k.freightCost;
    }
    if (typeof k.linkedExpenseId === 'string' && ID_PATTERN.test(k.linkedExpenseId)) {
      docData.linkedExpenseId = clampStr(k.linkedExpenseId, MAX_ID_LEN);
    }
    if (typeof k.notes === 'string' && k.notes.length > 0) {
      docData.notes = clampStr(k.notes, 1000);
    }
    result.karachiShipments.set(id, docData);
  });

  return result;
}

function stableStringify(val: unknown): string {
  if (val === null || typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(',')}]`;
  const entries = Object.entries(val as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function stripMetaFields(data: PlainRecord): PlainRecord {
  const copy: PlainRecord = { ...data };
  delete copy.createdAt;
  delete copy.updatedAt;
  return copy;
}

export function subscribeCloudAuth(
  callback: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) clearCloudSyncCache();
    callback(user);
  });
}

export async function signInWithGoogleCloud(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  clearCloudSyncCache();
  return credential.user;
}

export async function signOutGoogleCloud(): Promise<void> {
  clearCloudSyncCache();
  await signOut(auth);
}

export async function fetchCloudLedgerMeta(uid: string): Promise<CloudLedgerMeta | null> {
  const headerPath = `ledgers/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'ledgers', uid));
    if (!snap.exists()) return null;
    const raw = snap.data();
    return {
      ownerId: String(raw.ownerId || uid),
      version: safeNum(raw.version, 1),
      savedAtIso: String(raw.savedAtIso || ''),
      autoSync: typeof raw.autoSync === 'boolean' ? raw.autoSync : true,
      config: sanitizeConfig(raw.config as LedgerConfig),
      counts: {
        varieties: safeNonNeg(raw.counts?.varieties, 0),
        parties: safeNonNeg(raw.counts?.parties, 0),
        sales: safeNonNeg(raw.counts?.sales, 0),
        payments: safeNonNeg(raw.counts?.payments, 0),
        deposits: safeNonNeg(raw.counts?.deposits, 0),
        expenses: safeNonNeg(raw.counts?.expenses, 0),
        purchases: safeNonNeg(raw.counts?.purchases, 0),
        wastage: safeNonNeg(raw.counts?.wastage, 0),
        karachiShipments: safeNonNeg(raw.counts?.karachiShipments, 0),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, headerPath);
  }
}

export async function loadCloudLedger(
  uid: string
): Promise<{ state: LedgerState; meta: CloudLedgerMeta } | null> {
  const meta = await fetchCloudLedgerMeta(uid);
  if (!meta) return null;

  const docsCache = createEmptyDocsMap();
  const loaded: Record<SubcollectionKey, PlainRecord[]> = {
    varieties: [],
    parties: [],
    sales: [],
    payments: [],
    deposits: [],
    expenses: [],
    purchases: [],
    wastage: [],
    karachiShipments: [],
  };

  await Promise.all(
    SUBCOLLECTIONS.map(async (sub) => {
      const subPath = `ledgers/${uid}/${sub}`;
      try {
        const q = query(
          collection(db, 'ledgers', uid, sub),
          where('ownerId', '==', uid),
          limit(QUERY_PAGE_LIMIT)
        );
        const snap = await getDocs(q);
        snap.docs.forEach((d) => {
          const clean = stripMetaFields(d.data() as PlainRecord);
          docsCache[sub].set(d.id, stableStringify(clean));
          loaded[sub].push(clean);
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, subPath);
      }
    })
  );

  const varieties: FlowerVariety[] = loaded.varieties
    .slice()
    .sort((a, b) => safeNum(a.sortOrder, 9999) - safeNum(b.sortOrder, 9999))
    .map((v) => {
      const item: FlowerVariety = {
        id: String(v.id),
        name: String(v.name),
        shortLabel: String(v.shortLabel || ''),
        defaultRate: safeNonNeg(v.defaultRate, 0),
        openingStock: safeNonNeg(v.openingStock, 0),
      };
      if (typeof v.isService === 'boolean') item.isService = v.isService;
      return item;
    });

  const parties: Party[] = loaded.parties
    .slice()
    .sort((a, b) => safeNum(a.srNo, 0) - safeNum(b.srNo, 0))
    .map((p) => ({
      id: String(p.id),
      srNo: safeNonNeg(p.srNo, 0),
      name: String(p.name),
      type: p.type === 'cash' ? 'cash' : 'credit',
      openingBalance: safeNum(p.openingBalance, 0),
      ...(typeof p.partyCode === 'string' ? { partyCode: p.partyCode } : {}),
      ...(typeof p.phone === 'string' ? { phone: p.phone } : {}),
      ...(typeof p.city === 'string' ? { city: p.city } : {}),
      ...(typeof p.notes === 'string' ? { notes: p.notes } : {}),
    }));

  const sales: SaleRecord[] = loaded.sales.map((s) => ({
    id: String(s.id),
    date: String(s.date),
    billNo: String(s.billNo),
    partyId: String(s.partyId),
    mode: s.mode === 'cash' ? 'cash' : 'credit',
    lines: Array.isArray(s.lines)
      ? s.lines.map((l) => ({
          varietyId: String((l as PlainRecord).varietyId),
          units: safeNonNeg((l as PlainRecord).units, 0),
          rate: safeNonNeg((l as PlainRecord).rate, 0),
        }))
      : [],
    paidCash: safeNonNeg(s.paidCash, 0),
    discount: safeNonNeg(s.discount, 0),
    ...(typeof s.notes === 'string' ? { notes: s.notes } : {}),
    ...(s.proof ? { proof: s.proof as ProofAttachment } : {}),
  }));

  const payments: PartyPayment[] = loaded.payments.map((p) => ({
    id: String(p.id),
    date: String(p.date),
    partyId: String(p.partyId),
    amount: safeNonNeg(p.amount, 0),
    discount: safeNonNeg(p.discount, 0),
    method: ALLOWED_PAYMENT_METHODS.has(p.method as PaymentMethod)
      ? (p.method as PaymentMethod)
      : 'Cash',
    ...(typeof p.reference === 'string' ? { reference: p.reference } : {}),
    ...(typeof p.notes === 'string' ? { notes: p.notes } : {}),
    ...(p.proof ? { proof: p.proof as ProofAttachment } : {}),
  }));

  const deposits: DepositEntry[] = loaded.deposits.map((d) => ({
    id: String(d.id),
    date: String(d.date),
    channel: ALLOWED_DEPOSIT_CHANNELS.has(d.channel as DepositChannel)
      ? (d.channel as DepositChannel)
      : 'Counter Cash',
    mode: ALLOWED_DEPOSIT_MODES.has(d.mode as DepositMode)
      ? (d.mode as DepositMode)
      : 'Cash Deposit',
    reference: String(d.reference || ''),
    partyNote: String(d.partyNote || ''),
    amount: safeNonNeg(d.amount, 0),
    ...(d.proof ? { proof: d.proof as ProofAttachment } : {}),
  }));

  const expenses: ExpenseEntry[] = loaded.expenses.map((e) => ({
    id: String(e.id),
    date: String(e.date),
    category: String(e.category),
    description: String(e.description || ''),
    amount: safeNonNeg(e.amount, 0),
    ...(e.proof ? { proof: e.proof as ProofAttachment } : {}),
  }));

  const purchases: PurchaseRecord[] = loaded.purchases.map((p) => ({
    id: String(p.id),
    date: String(p.date),
    supplier: String(p.supplier),
    awbNo: String(p.awbNo || ''),
    paymentMode: p.paymentMode === 'Cash' ? 'Cash' : 'Credit',
    lines: Array.isArray(p.lines)
      ? p.lines.map((l) => ({
          varietyId: String((l as PlainRecord).varietyId),
          units: safeNonNeg((l as PlainRecord).units, 0),
          costPerUnit: safeNonNeg((l as PlainRecord).costPerUnit, 0),
        }))
      : [],
    ...(typeof p.notes === 'string' ? { notes: p.notes } : {}),
  }));

  const wastage: WastageEntry[] = loaded.wastage.map((w) => {
    const proof = safeProof(w.proof as ProofAttachment | undefined);
    return {
      id: String(w.id),
      date: String(w.date),
      varietyId: String(w.varietyId),
      units: safeNonNeg(w.units, 0),
      reason: String(w.reason || ''),
      ...(typeof w.color === 'string' && w.color ? { color: w.color } : {}),
      ...(ALLOWED_WASTAGE_CATEGORIES.has(w.category as WastageCategory)
        ? { category: w.category as WastageCategory }
        : {}),
      ...(ALLOWED_WASTAGE_STAGES.has(w.stage as WastageStage)
        ? { stage: w.stage as WastageStage }
        : {}),
      ...(typeof w.supplierOrAwb === 'string' && w.supplierOrAwb
        ? { supplierOrAwb: w.supplierOrAwb }
        : {}),
      ...(typeof w.unitCost === 'number' && Number.isFinite(w.unitCost) && w.unitCost >= 0
        ? { unitCost: w.unitCost }
        : {}),
      ...(ALLOWED_WASTAGE_ACTIONS.has(w.actionTaken as WastageAction)
        ? { actionTaken: w.actionTaken as WastageAction }
        : {}),
      ...(typeof w.reportedBy === 'string' && w.reportedBy
        ? { reportedBy: w.reportedBy }
        : {}),
      ...(typeof w.notes === 'string' && w.notes ? { notes: w.notes } : {}),
      ...(proof ? { proof } : {}),
    };
  });

  const karachiShipments: KarachiShipment[] = loaded.karachiShipments.map((k) => ({
    id: String(k.id),
    date: String(k.date),
    referenceNo: String(k.referenceNo),
    transportMode: ALLOWED_KARACHI_MODES.has(k.transportMode as KarachiTransportMode)
      ? (k.transportMode as KarachiTransportMode)
      : 'Cargo / Air',
    ...(typeof k.vehicleOrFlight === 'string' ? { vehicleOrFlight: k.vehicleOrFlight } : {}),
    ...(typeof k.receiverName === 'string' ? { receiverName: k.receiverName } : {}),
    ...(typeof k.boxes === 'number' ? { boxes: k.boxes } : {}),
    ...(typeof k.freightCost === 'number' ? { freightCost: k.freightCost } : {}),
    ...(typeof k.linkedExpenseId === 'string' ? { linkedExpenseId: k.linkedExpenseId } : {}),
    lines: Array.isArray(k.lines)
      ? k.lines.map((l) => {
          const row = l as PlainRecord;
          return {
            varietyId: String(row.varietyId),
            units: safeNonNeg(row.units, 0),
            ...(typeof row.rate === 'number' ? { rate: safeNonNeg(row.rate, 0) } : {}),
          };
        })
      : [],
    ...(typeof k.notes === 'string' ? { notes: k.notes } : {}),
  }));

  const normalized = normalizeLedgerState({
    version: meta.version,
    updatedAt: meta.savedAtIso || new Date().toISOString(),
    config: meta.config,
    varieties,
    parties,
    sales,
    payments,
    deposits,
    expenses,
    purchases,
    wastage,
    karachiShipments,
  });

  syncedCache = {
    uid,
    headerExists: true,
    headerFingerprint: stableStringify({
      version: meta.version,
      autoSync: meta.autoSync,
      config: meta.config,
      counts: meta.counts,
    }),
    docs: docsCache,
  };

  return { state: normalized, meta };
}

interface PendingOp {
  type: 'set' | 'update' | 'delete';
  sub: SubcollectionKey;
  id: string;
  data?: Record<string, unknown | FieldValue>;
}

async function fetchRemoteSnapshotForDiff(uid: string): Promise<SyncedCache> {
  const existingMeta = await fetchCloudLedgerMeta(uid);
  const docsMap = createEmptyDocsMap();
  if (!existingMeta) {
    return {
      uid,
      headerExists: false,
      headerFingerprint: '',
      docs: docsMap,
    };
  }

  await Promise.all(
    SUBCOLLECTIONS.map(async (sub) => {
      const subPath = `ledgers/${uid}/${sub}`;
      try {
        const q = query(
          collection(db, 'ledgers', uid, sub),
          where('ownerId', '==', uid),
          limit(QUERY_PAGE_LIMIT)
        );
        const snap = await getDocs(q);
        snap.docs.forEach((d) => {
          docsMap[sub].set(d.id, stableStringify(stripMetaFields(d.data() as PlainRecord)));
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, subPath);
      }
    })
  );

  return {
    uid,
    headerExists: true,
    headerFingerprint: stableStringify({
      version: existingMeta.version,
      autoSync: existingMeta.autoSync,
      config: existingMeta.config,
      counts: existingMeta.counts,
    }),
    docs: docsMap,
  };
}

export async function saveCloudLedger(
  uid: string,
  rawState: LedgerState,
  options?: { autoSync?: boolean; forceFull?: boolean }
): Promise<CloudSaveResult> {
  const autoSync = options?.autoSync ?? true;
  const forceFull = options?.forceFull ?? false;
  const normalized = normalizeLedgerState(rawState);
  const config = sanitizeConfig(normalized.config);
  const sanitizedCols = buildSanitizedCollections(uid, normalized);
  const counts = computeCounts({
    ...normalized,
    varieties: Array.from(sanitizedCols.varieties.values()) as unknown as FlowerVariety[],
    parties: Array.from(sanitizedCols.parties.values()) as unknown as Party[],
    sales: Array.from(sanitizedCols.sales.values()) as unknown as SaleRecord[],
    payments: Array.from(sanitizedCols.payments.values()) as unknown as PartyPayment[],
    deposits: Array.from(sanitizedCols.deposits.values()) as unknown as DepositEntry[],
    expenses: Array.from(sanitizedCols.expenses.values()) as unknown as ExpenseEntry[],
    purchases: Array.from(sanitizedCols.purchases.values()) as unknown as PurchaseRecord[],
    wastage: Array.from(sanitizedCols.wastage.values()) as unknown as WastageEntry[],
    karachiShipments: Array.from(
      sanitizedCols.karachiShipments.values()
    ) as unknown as KarachiShipment[],
  });
  const version = Math.max(1, safeNum(normalized.version, 1));
  const savedAtIso = new Date().toISOString();

  // Ensure we know which remote docs already exist so create vs update & deletes are exact
  let baseline = syncedCache && syncedCache.uid === uid && !forceFull ? syncedCache : null;
  if (!baseline) {
    baseline = await fetchRemoteSnapshotForDiff(uid);
  }

  const nextHeaderFingerprint = stableStringify({
    version,
    autoSync,
    config,
    counts,
  });

  const ops: PendingOp[] = [];
  const nextDocsCache = createEmptyDocsMap();

  for (const sub of SUBCOLLECTIONS) {
    const nextMap = sanitizedCols[sub];
    const prevMap = baseline.docs[sub];
    const optKeys = OPTIONAL_KEYS[sub];

    for (const [id, data] of nextMap.entries()) {
      const fp = stableStringify(data);
      nextDocsCache[sub].set(id, fp);

      const prevFp = prevMap.get(id);
      if (prevFp === undefined) {
        ops.push({
          type: 'set',
          sub,
          id,
          data: {
            ...data,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      } else if (prevFp !== fp) {
        const updatePayload: Record<string, unknown | FieldValue> = {
          updatedAt: serverTimestamp(),
        };
        for (const [k, v] of Object.entries(data)) {
          if (k === 'id' || k === 'ownerId') continue;
          updatePayload[k] = v;
        }
        for (const opt of optKeys) {
          if (!(opt in data)) {
            updatePayload[opt] = deleteField();
          }
        }
        ops.push({
          type: 'update',
          sub,
          id,
          data: updatePayload,
        });
      }
    }

    for (const prevId of prevMap.keys()) {
      if (!nextMap.has(prevId)) {
        ops.push({ type: 'delete', sub, id: prevId });
      }
    }
  }

  const headerChanged = !baseline.headerExists || baseline.headerFingerprint !== nextHeaderFingerprint;
  const meta: CloudLedgerMeta = {
    ownerId: uid,
    version,
    savedAtIso,
    autoSync,
    config,
    counts,
  };

  if (ops.length === 0 && !headerChanged && !forceFull) {
    return {
      meta: { ...meta, savedAtIso: normalized.updatedAt || savedAtIso },
      operationsWritten: 0,
      skippedNoChanges: true,
    };
  }

  const headerRef = doc(db, 'ledgers', uid);
  const headerPath = `ledgers/${uid}`;
  let written = 0;

  // Step 1: Create parent doc FIRST when it doesn't exist yet (Master Gate invariant)
  if (!baseline.headerExists) {
    try {
      await setDoc(headerRef, {
        ownerId: uid,
        version,
        savedAtIso,
        autoSync,
        config,
        counts,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      written += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, headerPath);
    }
  }

  // Step 2: Commit subcollection diffs in chunked writeBatches
  for (let i = 0; i < ops.length; i += BATCH_OP_LIMIT) {
    const chunk = ops.slice(i, i + BATCH_OP_LIMIT);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, 'ledgers', uid, op.sub, op.id);
      if (op.type === 'set' && op.data) {
        batch.set(ref, op.data);
      } else if (op.type === 'update' && op.data) {
        batch.update(ref, op.data);
      } else if (op.type === 'delete') {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
      written += chunk.length;
    } catch (error) {
      const sample = chunk[0];
      handleFirestoreError(
        error,
        sample?.type === 'delete'
          ? OperationType.DELETE
          : sample?.type === 'update'
            ? OperationType.UPDATE
            : OperationType.WRITE,
        sample ? `ledgers/${uid}/${sample.sub}/${sample.id}` : headerPath
      );
    }
  }

  // Step 3: Update header timestamp / config / counts when parent already existed
  if (baseline.headerExists) {
    try {
      await updateDoc(headerRef, {
        version,
        savedAtIso,
        autoSync,
        config,
        counts,
        updatedAt: serverTimestamp(),
      });
      written += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, headerPath);
    }
  }

  syncedCache = {
    uid,
    headerExists: true,
    headerFingerprint: nextHeaderFingerprint,
    docs: nextDocsCache,
  };

  return {
    meta,
    operationsWritten: written,
    skippedNoChanges: false,
  };
}

export async function updateCloudAutoSync(uid: string, autoSync: boolean): Promise<void> {
  const headerPath = `ledgers/${uid}`;
  try {
    await updateDoc(doc(db, 'ledgers', uid), {
      autoSync,
      updatedAt: serverTimestamp(),
    });
    if (syncedCache && syncedCache.uid === uid) {
      syncedCache = null; // refresh cleanly on next full check if needed
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, headerPath);
  }
}

export function statesDifferMaterially(a: LedgerState, b: LedgerState): boolean {
  const stripTime = (s: LedgerState) => ({
    config: sanitizeConfig(s.config),
    varieties: s.varieties,
    parties: s.parties,
    sales: s.sales,
    payments: s.payments,
    deposits: s.deposits,
    expenses: s.expenses,
    purchases: s.purchases,
    wastage: s.wastage,
    karachiShipments: s.karachiShipments,
  });
  return stableStringify(stripTime(a)) !== stableStringify(stripTime(b));
}
