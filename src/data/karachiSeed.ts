import { LedgerState } from '../types/ledger';
import { DECEMBER_2026_SEED } from './december2026Seed';

function getTodayPktDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '12';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function createEmptyKarachiSeed(): LedgerState {
  const today = getTodayPktDate();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [yr, mo] = today.split('-').map(Number);
  const lastDay = new Date(yr || 2026, mo || 12, 0).getDate();
  const monthEnd = `${today.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    config: {
      companyName: 'Gulf International Traders',
      branchName: 'Karachi Branch',
      managerName: '',
      currency: 'PKR',
      openingCashBalance: 0,
      periodStart: monthStart,
      periodEnd: monthEnd,
      expenseCategories: [...DECEMBER_2026_SEED.config.expenseCategories],
      suppliers: [...DECEMBER_2026_SEED.config.suppliers],
    },
    varieties: DECEMBER_2026_SEED.varieties.map((v) => ({
      ...v,
      openingStock: 0,
    })),
    parties: [],
    sales: [],
    payments: [],
    deposits: [],
    expenses: [],
    purchases: [],
    wastage: [],
    karachiShipments: [],
  };
}
