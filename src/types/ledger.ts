export type PartyType = 'credit' | 'cash';

export type DepositChannel = 'BAH' | 'MBL' | 'JazzCash' | 'Counter Cash';

export type DepositMode = 'Cash Deposit' | 'Online Transfer';

export type PaymentMethod = 'Cash' | 'JazzCash' | 'BAH' | 'MBL' | 'Discount';

export type PurchaseSupplier = 'Malaysia' | 'Kap Lok' | 'Fresh Ex' | 'Kenya' | string;

export interface ProofAttachment {
  id: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf';
  size: number;
  uploadedAt: string;
}

export interface FlowerVariety {
  id: string;
  name: string;
  shortLabel: string;
  defaultRate: number;
  openingStock: number;
  isService?: boolean;
}

export interface Party {
  id: string;
  srNo: number;
  name: string;
  partyCode?: string;
  type: PartyType;
  openingBalance: number;
  phone?: string;
  city?: string;
  notes?: string;
}

export interface SaleLineItem {
  varietyId: string;
  units: number;
  rate: number;
}

export interface SaleRecord {
  id: string;
  date: string; // YYYY-MM-DD
  billNo: string;
  partyId: string;
  mode: PartyType; // 'credit' (Debit Buyer) or 'cash' (Cash Buyer)
  lines: SaleLineItem[];
  paidCash: number;
  discount: number;
  notes?: string;
  proof?: ProofAttachment;
}

export interface PartyPayment {
  id: string;
  date: string; // YYYY-MM-DD
  partyId: string;
  amount: number;
  discount: number;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
  proof?: ProofAttachment;
}

export interface DepositEntry {
  id: string;
  date: string; // YYYY-MM-DD
  channel: DepositChannel;
  mode: DepositMode;
  reference: string;
  partyNote: string;
  amount: number;
  proof?: ProofAttachment;
}

export interface ExpenseEntry {
  id: string;
  date: string; // YYYY-MM-DD
  category: string;
  description: string;
  amount: number;
  proof?: ProofAttachment;
}

export interface PurchaseLineItem {
  varietyId: string;
  units: number;
  costPerUnit: number;
}

export interface PurchaseRecord {
  id: string;
  date: string; // YYYY-MM-DD
  supplier: PurchaseSupplier;
  awbNo: string;
  paymentMode: 'Cash' | 'Credit';
  lines: PurchaseLineItem[];
  notes?: string;
}

export type WastageCategory =
  | 'Transit Damage'
  | 'Chiller / Cold Burn'
  | 'Wilted / Expired'
  | 'Mold / Botrytis'
  | 'Broken Stems / Heads'
  | 'Handling / Packing'
  | 'Customer Return'
  | 'Shortage / Unusable'
  | 'Other';

export type WastageStage =
  | 'On Arrival (AWB)'
  | 'Chiller Storage'
  | 'Sorting / Grading'
  | 'Sales Counter'
  | 'Customer Return'
  | 'Karachi Dispatch';

export type WastageAction =
  | 'Discarded'
  | 'Supplier Claim'
  | 'Composted / Donated'
  | 'Re-trimmed (Partial)'
  | 'Pending Inspection';

export interface WastageEntry {
  id: string;
  date: string; // YYYY-MM-DD
  varietyId: string;
  units: number;
  reason: string;
  color?: string;
  category?: WastageCategory;
  stage?: WastageStage;
  supplierOrAwb?: string;
  unitCost?: number;
  actionTaken?: WastageAction;
  reportedBy?: string;
  notes?: string;
  proof?: ProofAttachment;
}

export type KarachiTransportMode = 'Cargo / Air' | 'Bus / Coach' | 'Truck / Chiller' | 'Courier';

export interface KarachiShipmentLineItem {
  varietyId: string;
  units: number;
  rate?: number;
}

export interface KarachiShipment {
  id: string;
  date: string; // YYYY-MM-DD
  referenceNo: string;
  transportMode: KarachiTransportMode;
  vehicleOrFlight?: string;
  receiverName?: string;
  boxes?: number;
  freightCost?: number;
  linkedExpenseId?: string;
  lines: KarachiShipmentLineItem[];
  notes?: string;
}

export interface LedgerConfig {
  companyName: string;
  branchName: string;
  managerName: string;
  currency: string;
  openingCashBalance: number;
  periodStart: string;
  periodEnd: string;
  expenseCategories: string[];
  suppliers: string[];
}

export interface LedgerState {
  version: number;
  updatedAt: string;
  config: LedgerConfig;
  varieties: FlowerVariety[];
  parties: Party[];
  sales: SaleRecord[];
  payments: PartyPayment[];
  deposits: DepositEntry[];
  expenses: ExpenseEntry[];
  purchases: PurchaseRecord[];
  wastage: WastageEntry[];
  karachiShipments: KarachiShipment[];
}

export interface DailyCashRow {
  date: string;
  openingBalance: number;
  cashSales: number;
  expenses: number;
  receivedFromDebtors: number;
  cashDeposit: number;
  cashDepositOnly: number;
  onlineTransfers: number;
  bahDeposit: number;
  mblDeposit: number;
  jazzCashDeposit: number;
  counterDeposit: number;
  cashPurchases: number;
  closingBalance: number;
}

export interface PartyComputedBalance {
  party: Party;
  totalSales: number;
  paidAtSale: number;
  debtorReceipts: number;
  totalDiscounts: number;
  closingBalance: number;
  billCount: number;
  lastActivityDate: string | null;
}

export interface StockRow {
  variety: FlowerVariety;
  opening: number;
  purchased: number;
  totalAvailable: number;
  sold: number;
  sentToKarachi: number;
  afterSold: number;
  wastage: number;
  closingBalance: number;
  salesRevenue: number;
}
