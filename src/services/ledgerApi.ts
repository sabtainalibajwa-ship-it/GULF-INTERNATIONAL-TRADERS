import { DECEMBER_2026_SEED } from '../data/december2026Seed';
import { auth } from '../firebase';
import { LedgerState, ProofAttachment } from '../types/ledger';
import { migrateKarachiBillsInState } from '../utils/cashLedgerSync';

export interface GoogleAuthAccessStatus {
  mode: 'google';
  configured: boolean;
  authenticated: boolean;
  verified?: boolean;
  authorized: boolean;
  email?: string;
}

let onUnauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorized(handler: () => void): void {
  onUnauthorizedHandler = handler;
}

async function getAuthHeaders(
  extra?: Record<string, string>,
  forceRefresh = false
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken(forceRefresh);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Request proceeds without token and server returns 401
    }
  }
  return headers;
}

async function fetchWithGoogleAuth(
  input: string,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {}
): Promise<Response> {
  const headers = await getAuthHeaders(init.headers, false);
  let res = await fetch(input, { ...init, headers });
  if (res.status === 401 && auth.currentUser) {
    const refreshedHeaders = await getAuthHeaders(init.headers, true);
    res = await fetch(input, { ...init, headers: refreshedHeaders });
  }
  return res;
}

const REVERTED_COLOR_VARIETY_IDS = new Set([
  'rose_red',
  'rose_white',
  'rose_baby_pink',
  'rose_hot_pink',
  'rose_peach',
  'rose_orange',
  'rose_yellow',
  'rose_lavender',
  'rose_cream',
  'rose_coral',
  'rose_burgundy',
  'rose_bicolor',
  'rose_blue',
  'rose_black',
  'rose_green',
  'gypso_white',
  'spray_white',
  'spray_baby_pink',
  'spray_hot_pink',
  'spray_peach',
  'spray_orange',
  'spray_yellow',
  'spray_lavender',
  'spray_cream',
  'spray_coral',
  'spray_burgundy',
  'spray_bicolor',
]);

export function normalizeLedgerState(raw: LedgerState): LedgerState {
  const parties = raw.parties.filter((p) => p.type !== 'cash');
  const sales = raw.sales.map((s) =>
    s.mode === 'cash' && s.partyId !== 'cash_sale'
      ? { ...s, partyId: 'cash_sale' }
      : s
  );
  const purchases = Array.isArray(raw.purchases) ? raw.purchases : [];
  const wastage = Array.isArray(raw.wastage) ? raw.wastage : [];
  const karachiShipments = Array.isArray(raw.karachiShipments) ? raw.karachiShipments : [];

  const referencedIds = new Set<string>();
  for (const s of sales) for (const l of s.lines) referencedIds.add(l.varietyId);
  for (const p of purchases) for (const l of p.lines) referencedIds.add(l.varietyId);
  for (const w of wastage) referencedIds.add(w.varietyId);
  for (const k of karachiShipments) for (const l of k.lines) referencedIds.add(l.varietyId);

  const varieties = raw.varieties.filter(
    (v) =>
      !REVERTED_COLOR_VARIETY_IDS.has(v.id) ||
      (typeof v.openingStock === 'number' && v.openingStock !== 0) ||
      referencedIds.has(v.id)
  );

  const base: LedgerState = {
    ...raw,
    version: typeof raw.version === 'number' ? raw.version : 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    config: {
      ...DECEMBER_2026_SEED.config,
      ...raw.config,
      managerName:
        typeof raw.config?.managerName === 'string' &&
        raw.config.managerName.trim().toLowerCase() === 'waheed'
          ? ''
          : (raw.config?.managerName ?? ''),
      expenseCategories: Array.isArray(raw.config?.expenseCategories)
        ? raw.config.expenseCategories
        : DECEMBER_2026_SEED.config.expenseCategories,
      suppliers: (() => {
        const seen = new Set<string>();
        const merged: string[] = [];
        const addSupplier = (value: unknown) => {
          if (typeof value !== 'string') return;
          const trimmed = value.trim();
          if (!trimmed) return;
          const key = trimmed.toLowerCase();
          if (seen.has(key)) return;
          seen.add(key);
          merged.push(trimmed);
        };
        if (Array.isArray(raw.config?.suppliers)) {
          raw.config.suppliers.forEach(addSupplier);
        }
        DECEMBER_2026_SEED.config.suppliers.forEach(addSupplier);
        return merged;
      })(),
    },
    varieties,
    parties,
    sales,
    payments: raw.payments,
    deposits: raw.deposits,
    expenses: raw.expenses,
    purchases,
    wastage,
    karachiShipments,
  };
  return migrateKarachiBillsInState(base).state;
}

export function parseLedgerBackup(jsonText: string): LedgerState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('File is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file must contain a JSON object.');
  }

  const candidate =
    'data' in parsed && (parsed as { data?: unknown }).data && typeof (parsed as { data?: unknown }).data === 'object'
      ? (parsed as { data: Record<string, unknown> }).data
      : (parsed as Record<string, unknown>);

  const requiredArrays = [
    'varieties',
    'parties',
    'sales',
    'payments',
    'deposits',
    'expenses',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(candidate[key])) {
      throw new Error(`Backup is missing required "${key}" list.`);
    }
  }

  const cfg = candidate.config as Record<string, unknown> | undefined;
  if (
    !cfg ||
    typeof cfg !== 'object' ||
    typeof cfg.companyName !== 'string' ||
    typeof cfg.openingCashBalance !== 'number' ||
    !Number.isFinite(cfg.openingCashBalance)
  ) {
    throw new Error('Backup is missing valid ledger config.');
  }

  return normalizeLedgerState(candidate as unknown as LedgerState);
}

export async function verifyServerGoogleAccess(): Promise<GoogleAuthAccessStatus> {
  const res = await fetchWithGoogleAuth('/api/auth/status', {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Unable to verify Google sign-in with server'));
  }
  return (await res.json()) as GoogleAuthAccessStatus;
}

export async function loadLedgerState(): Promise<LedgerState> {
  const res = await fetchWithGoogleAuth('/api/ledger', {
    cache: 'no-store',
  });
  if (res.status === 401) {
    onUnauthorizedHandler?.();
    throw new Error('Authentication required');
  }
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to load ledger from server'));
  }
  const json = (await res.json()) as { data?: LedgerState | null };
  if (json.data && Array.isArray(json.data.parties)) {
    const raw = json.data;
    const hadLegacyCash =
      raw.parties.some((p) => p.type === 'cash') ||
      raw.sales.some((s) => s.mode === 'cash' && s.partyId !== 'cash_sale');
    const normalized = normalizeLedgerState(raw);
    const hadKarachiMigration =
      normalized.parties.length !== raw.parties.filter((p) => p.type !== 'cash').length ||
      normalized.sales.length !== raw.sales.length;
    const hadVarietyCleanup = normalized.varieties.length !== raw.varieties.length;
    if (hadLegacyCash || hadKarachiMigration || hadVarietyCleanup) {
      void saveLedgerState(normalized).catch(() => {
        // Keep normalized in-memory state even if silent migration save fails
      });
    }
    return normalized;
  }

  // First boot: seed server with Gulf International Traders December 2026 data
  void saveLedgerState(DECEMBER_2026_SEED).catch(() => {
    // Allow app to open cleanly even if local server cache write fails
  });
  return DECEMBER_2026_SEED;
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const text = await res.text();
    if (text) {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
    }
  } catch {
    // Ignore non-JSON error responses
  }
  if (res.status === 413) {
    return 'Ledger data exceeds server size limit.';
  }
  return `${fallback} (HTTP ${res.status})`;
}

export async function saveLedgerState(state: LedgerState): Promise<void> {
  const payload: LedgerState = {
    ...normalizeLedgerState(state),
    updatedAt: new Date().toISOString(),
  };
  const body = JSON.stringify(payload);
  const extraHeaders = { 'Content-Type': 'application/json' };

  let res: Response;
  try {
    res = await fetchWithGoogleAuth('/api/ledger', {
      method: 'PUT',
      headers: extraHeaders,
      body,
    });
  } catch {
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    res = await fetchWithGoogleAuth('/api/ledger', {
      method: 'POST',
      headers: extraHeaders,
      body,
    });
  }

  if (res.status === 405 || res.status === 502 || res.status === 503 || res.status === 504) {
    if (res.status !== 405) {
      await new Promise((resolve) => window.setTimeout(resolve, 300));
    }
    res = await fetchWithGoogleAuth('/api/ledger', {
      method: 'POST',
      headers: extraHeaders,
      body,
    });
  }

  if (res.status === 401) {
    onUnauthorizedHandler?.();
    throw new Error('Authentication required');
  }
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to save ledger to server'));
  }
}

export async function resetToDecemberSeed(): Promise<LedgerState> {
  const res = await fetchWithGoogleAuth('/api/ledger', {
    method: 'DELETE',
  });
  if (res.status === 401) {
    onUnauthorizedHandler?.();
    throw new Error('Authentication required');
  }
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Failed to reset ledger on server'));
  }
  await saveLedgerState(DECEMBER_2026_SEED);
  return DECEMBER_2026_SEED;
}

function handleUnauthorizedIfNeeded(res: Response): void {
  if (res.status === 401) {
    onUnauthorizedHandler?.();
    throw new Error('Authentication required');
  }
}

const ALLOWED_PROOF_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);
const MAX_PROOF_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1600;

function isPdfProofFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  return mime === 'application/pdf' || mime === 'application/x-pdf' || /\.pdf$/i.test(file.name);
}

function isAllowedProofFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  return ALLOWED_PROOF_MIME_TYPES.has(mime) || isPdfProofFile(file);
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read proof file.'));
    reader.readAsDataURL(blob);
  });
}

async function compressProofImageIfNeeded(file: File): Promise<{ blob: Blob; fileName: string }> {
  if (file.type === 'image/gif' || file.size <= 1.2 * 1024 * 1024) {
    return { blob: file, fileName: file.name };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = maxSide > MAX_IMAGE_DIMENSION ? MAX_IMAGE_DIMENSION / maxSide : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, fileName: file.name };
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.84)
    );
    if (!compressed || compressed.size >= file.size) {
      return { blob: file, fileName: file.name };
    }
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'receipt';
    return { blob: compressed, fileName: `${baseName}.jpg` };
  } catch {
    return { blob: file, fileName: file.name };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadProofImage(file: File): Promise<ProofAttachment> {
  if (!isAllowedProofFile(file)) {
    throw new Error('Please choose a JPEG, PNG, WebP, GIF picture, or PDF file.');
  }

  const isPdf = isPdfProofFile(file);
  let prepared: { blob: Blob; fileName: string };

  if (isPdf) {
    if (file.size === 0) {
      throw new Error('Selected PDF file is empty.');
    }
    if (file.size > MAX_PROOF_BYTES) {
      throw new Error('PDF file exceeds the 10 MB upload limit. Please use a smaller file.');
    }
    const pdfName = /\.pdf$/i.test(file.name) ? file.name : `${file.name || 'receipt'}.pdf`;
    prepared = { blob: file, fileName: pdfName };
  } else {
    if (file.size > 20 * 1024 * 1024) {
      throw new Error('Original image is too large (max 20 MB before optimization).');
    }
    prepared = await compressProofImageIfNeeded(file);
    if (prepared.blob.size > MAX_PROOF_BYTES) {
      throw new Error('Image exceeds the 10 MB upload limit. Please use a smaller picture.');
    }
  }

  const base64Data = await readBlobAsBase64(prepared.blob);
  const res = await fetchWithGoogleAuth('/api/proofs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: prepared.fileName,
      base64Data,
    }),
  });
  handleUnauthorizedIfNeeded(res);
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Could not upload proof file.'));
  }
  const body = (await res.json()) as { proof?: ProofAttachment; error?: string };
  if (!body.proof) {
    throw new Error(body.error || 'Could not upload proof file.');
  }
  return body.proof;
}

export async function fetchProofBlobUrl(proofId: string): Promise<string> {
  const res = await fetchWithGoogleAuth(`/api/proofs/${encodeURIComponent(proofId)}`, {
    cache: 'no-store',
  });
  handleUnauthorizedIfNeeded(res);
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, 'Could not load proof file.'));
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function deleteProofImage(proofId: string): Promise<void> {
  const res = await fetchWithGoogleAuth(`/api/proofs/${encodeURIComponent(proofId)}`, {
    method: 'DELETE',
  });
  handleUnauthorizedIfNeeded(res);
  if (!res.ok && res.status !== 404) {
    throw new Error(await readErrorMessage(res, 'Could not delete proof file.'));
  }
}


