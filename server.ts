import 'dotenv/config';
import { v2 as cloudinary } from 'cloudinary';
import type { UploadApiResponse } from 'cloudinary';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getFirebaseAdminAuth } from 'firebase-admin/auth';
import type { DecodedIdToken } from 'firebase-admin/auth';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import type { LedgerState } from './src/types/ledger.ts';
import { migrateKarachiBillsInState } from './src/utils/cashLedgerSync.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRIMARY_DATA_DIR = path.resolve(__dirname, 'data');
const FALLBACK_DATA_DIR = path.join(os.tmpdir(), 'gulf-ledger-data');
const LEDGER_FILENAME = 'gulf-ledger.json';
let activeDataDir = PRIMARY_DATA_DIR;
let dataDirResolved = false;
let memoryLedgerCache: Record<string, unknown> | null = null;
let ledgerClearedInMemory = false;
const MAX_PROOF_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_PROOF_DOWNLOAD_BYTES = 15 * 1024 * 1024; // 15 MB upstream guard
const MAX_PROOF_BASE64_CHARS = Math.ceil((MAX_PROOF_BYTES * 4) / 3) + 128;
const PROOF_ID_PATTERN = /^proof_[a-f0-9]{32}\.(jpg|png|webp|gif|pdf)$/;
const CLOUDINARY_PROOF_PREFIX = 'gulf-ledger/proofs';
const CLOUDINARY_CLOUD_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,99}$/i;
const CLOUDINARY_DOWNLOAD_TTL_SECONDS = 60;
const CLOUDINARY_UPLOAD_TIMEOUT_MS = 30000;
const CLOUDINARY_DOWNLOAD_TIMEOUT_MS = 20000;
const MAX_CLOUDINARY_REDIRECTS = 2;

type ProofExt = 'jpg' | 'png' | 'webp' | 'gif' | 'pdf';
type ProofMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif'
  | 'application/pdf';

const PROOF_MIME_BY_EXT: Record<ProofExt, ProofMime> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};

interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

interface ParsedProofId {
  id: string;
  stem: string;
  ext: ProofExt;
  mimeType: ProofMime;
  publicId: string;
  resourceType: 'image' | 'raw';
}

let configuredCloudinaryFingerprint = '';
let warnedInvalidCloudName = false;
const inFlightLegacyMigrations = new Set<string>();

const DEFAULT_ALLOWED_GOOGLE_EMAIL = 'sabtainalibajwa@gmail.com';

function loadFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { projectId?: unknown };
    const projectId = typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
    if (!projectId || projectId === 'remixed-project-id') return null;
    return projectId;
  } catch {
    return null;
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const firebaseAdminAuth = FIREBASE_PROJECT_ID
  ? getFirebaseAdminAuth(
      getApps().length ? getApp() : initializeApp({ projectId: FIREBASE_PROJECT_ID })
    )
  : null;

function getAllowedGoogleEmails(): Set<string> {
  const raw = process.env.ALLOWED_GOOGLE_EMAILS?.trim();
  if (!raw) {
    return new Set([DEFAULT_ALLOWED_GOOGLE_EMAIL]);
  }
  const emails = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.includes('@') && entry.length <= 254);
  return new Set(emails.length > 0 ? emails : [DEFAULT_ALLOWED_GOOGLE_EMAIL]);
}

function canWriteDirectory(dir: string): boolean {
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const probe = path.join(
      dir,
      `.write-probe.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
    );
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function getWritableDataDir(): string {
  if (!dataDirResolved) {
    if (canWriteDirectory(PRIMARY_DATA_DIR)) {
      activeDataDir = PRIMARY_DATA_DIR;
    } else {
      activeDataDir = FALLBACK_DATA_DIR;
      if (!fs.existsSync(FALLBACK_DATA_DIR)) {
        try {
          fs.mkdirSync(FALLBACK_DATA_DIR, { recursive: true });
        } catch {
          // Handled per-write via in-memory fallback
        }
      }
      console.warn(
        `Primary data directory (${PRIMARY_DATA_DIR}) is not writable; using fallback directory (${FALLBACK_DATA_DIR}).`
      );
    }
    dataDirResolved = true;
  }
  return activeDataDir;
}

function writeFileAtomic(targetFile: string, content: string | Buffer): void {
  const dir = path.dirname(targetFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tempFile = `${targetFile}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    if (typeof content === 'string') {
      fs.writeFileSync(tempFile, content, 'utf-8');
    } else {
      fs.writeFileSync(tempFile, content);
    }
    try {
      fs.renameSync(tempFile, targetFile);
    } catch (renameErr) {
      // Some container overlays disallow renaming across layers; fall back to direct write
      if (typeof content === 'string') {
        fs.writeFileSync(targetFile, content, 'utf-8');
      } else {
        fs.writeFileSync(targetFile, content);
      }
      try {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      } catch {
        // Ignore temp cleanup errors
      }
      void renameErr;
    }
  } catch (err) {
    try {
      if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
    } catch {
      // Ignore temp cleanup errors
    }
    throw err;
  }
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : undefined;
}

async function verifyGoogleBearerToken(token: string | undefined): Promise<DecodedIdToken | null> {
  if (!token || !firebaseAdminAuth) return null;
  try {
    // Public-key signature & claim check only (checkRevoked=false requires no IAM / keys)
    return await firebaseAdminAuth.verifyIdToken(token);
  } catch {
    return null;
  }
}

function isAuthorizedGoogleUser(decoded: DecodedIdToken): {
  verified: boolean;
  allowed: boolean;
  email: string;
} {
  const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
  const verified = decoded.email_verified === true && email.length > 0;
  const allowed = verified && getAllowedGoogleEmails().has(email);
  return { verified, allowed, email };
}

async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!firebaseAdminAuth) {
    res.status(503).json({ error: 'Google authentication is not configured on this server.' });
    return;
  }
  const token = extractBearer(req);
  const decoded = await verifyGoogleBearerToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const check = isAuthorizedGoogleUser(decoded);
  if (!check.verified) {
    res.status(403).json({
      error: 'A verified Google account is required to access this ledger.',
      code: 'EMAIL_NOT_VERIFIED',
    });
    return;
  }
  if (!check.allowed) {
    res.status(403).json({
      error: 'This Google account is not authorized to access this ledger.',
      code: 'EMAIL_NOT_ALLOWED',
    });
    return;
  }
  next();
}

function readLedgerFile(): Record<string, unknown> | null {
  if (ledgerClearedInMemory) {
    return null;
  }
  const dir = getWritableDataDir();
  const candidates =
    dir === FALLBACK_DATA_DIR
      ? [path.join(FALLBACK_DATA_DIR, LEDGER_FILENAME), path.join(PRIMARY_DATA_DIR, LEDGER_FILENAME)]
      : [path.join(PRIMARY_DATA_DIR, LEDGER_FILENAME), path.join(FALLBACK_DATA_DIR, LEDGER_FILENAME)];

  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, 'utf-8');
      if (!raw.trim()) continue;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      memoryLedgerCache = parsed;
      return parsed;
    } catch (err) {
      console.error(`Failed to read ledger file (${filePath}):`, err);
    }
  }
  return memoryLedgerCache;
}

function writeLedgerFile(payload: Record<string, unknown>): 'disk' | 'tmp' | 'memory' {
  ledgerClearedInMemory = false;
  memoryLedgerCache = payload;
  const serialized = JSON.stringify(payload, null, 2);
  const dir = getWritableDataDir();
  try {
    writeFileAtomic(path.join(dir, LEDGER_FILENAME), serialized);
    return dir === PRIMARY_DATA_DIR ? 'disk' : 'tmp';
  } catch (primaryErr) {
    console.error(`Failed to save ledger in ${dir}:`, primaryErr);
    if (dir !== FALLBACK_DATA_DIR) {
      try {
        activeDataDir = FALLBACK_DATA_DIR;
        writeFileAtomic(path.join(FALLBACK_DATA_DIR, LEDGER_FILENAME), serialized);
        return 'tmp';
      } catch (fallbackErr) {
        console.error(`Failed to save ledger in fallback ${FALLBACK_DATA_DIR}:`, fallbackErr);
      }
    }
    return 'memory';
  }
}

function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';
  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }
  if (!CLOUDINARY_CLOUD_NAME_PATTERN.test(cloudName)) {
    if (!warnedInvalidCloudName) {
      warnedInvalidCloudName = true;
      console.error('CLOUDINARY_CLOUD_NAME has an invalid format.');
    }
    return null;
  }
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${cloudName}\0${apiKey}\0${apiSecret}`)
    .digest('hex');
  if (fingerprint !== configuredCloudinaryFingerprint) {
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    configuredCloudinaryFingerprint = fingerprint;
  }
  return { cloudName, apiKey, apiSecret };
}

function isProofExt(value: string): value is ProofExt {
  return (
    value === 'jpg' ||
    value === 'png' ||
    value === 'webp' ||
    value === 'gif' ||
    value === 'pdf'
  );
}

function normalizeCloudinaryFormat(rawFormat: unknown, fallbackExt: ProofExt): ProofExt {
  const normalized = typeof rawFormat === 'string' ? rawFormat.trim().toLowerCase() : '';
  if (normalized === 'jpeg') return 'jpg';
  if (isProofExt(normalized)) return normalized;
  return fallbackExt;
}

function parseProofId(rawId: string): ParsedProofId | null {
  const id = (rawId || '').trim();
  if (!PROOF_ID_PATTERN.test(id)) return null;
  const dotIdx = id.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const stem = id.slice(0, dotIdx);
  const ext = id.slice(dotIdx + 1);
  if (!isProofExt(ext)) return null;
  const isPdf = ext === 'pdf';
  return {
    id,
    stem,
    ext,
    mimeType: PROOF_MIME_BY_EXT[ext],
    // Store PDFs as Cloudinary 'raw' with explicit .pdf suffix to avoid image-PDF delivery blocks
    publicId: isPdf
      ? `${CLOUDINARY_PROOF_PREFIX}/${stem}.pdf`
      : `${CLOUDINARY_PROOF_PREFIX}/${stem}`,
    resourceType: isPdf ? 'raw' : 'image',
  };
}

function isAllowedCloudinaryUrl(rawUrl: string, allowRedirectHost: boolean): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'api.cloudinary.com') return true;
    if (!allowRedirectHost) return false;
    if (host === 'localhost' || /^[0-9.]+$/.test(host) || host.includes(':')) return false;
    return host.endsWith('.cloudinary.com') || host.endsWith('.amazonaws.com');
  } catch {
    return false;
  }
}

function getCloudinaryHttpCode(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const rec = err as { http_code?: unknown; statusCode?: unknown };
  if (typeof rec.http_code === 'number') return rec.http_code;
  if (typeof rec.statusCode === 'number') return rec.statusCode;
  return undefined;
}

async function uploadBufferToCloudinaryPrivate(
  buffer: Buffer,
  stem: string,
  detectedExt: ProofExt
): Promise<{ ext: ProofExt; mimeType: ProofMime; bytes: number }> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    throw new Error('STORAGE_NOT_CONFIGURED');
  }
  const isPdf = detectedExt === 'pdf';
  const resourceType: 'image' | 'raw' = isPdf ? 'raw' : 'image';
  const publicId = isPdf
    ? `${CLOUDINARY_PROOF_PREFIX}/${stem}.pdf`
    : `${CLOUDINARY_PROOF_PREFIX}/${stem}`;
  const result = await new Promise<UploadApiResponse>((resolve, reject) => {
    let settled = false;
    const finish = (err: unknown, res?: UploadApiResponse) => {
      if (settled) return;
      settled = true;
      if (err || !res) {
        reject(err || new Error('Cloudinary upload returned empty response.'));
        return;
      }
      resolve(res);
    };

    try {
      const stream = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: resourceType,
          type: 'private',
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          invalidate: false,
          timeout: CLOUDINARY_UPLOAD_TIMEOUT_MS,
        },
        (err, res) => finish(err, res)
      );
      stream.on('error', (streamErr) => finish(streamErr));
      stream.end(buffer);
    } catch (syncErr) {
      finish(syncErr);
    }
  });

  const ext = isPdf ? 'pdf' : normalizeCloudinaryFormat(result.format, detectedExt);
  const bytes =
    typeof result.bytes === 'number' && result.bytes > 0 && result.bytes <= 10485760
      ? result.bytes
      : buffer.byteLength;
  return {
    ext,
    mimeType: PROOF_MIME_BY_EXT[ext],
    bytes,
  };
}

type CloudinaryFetchOutcome =
  | { status: 'ok'; data: Buffer; mimeType: ProofMime }
  | { status: 'not_found' }
  | { status: 'auth_error'; httpStatus: number }
  | { status: 'error'; httpStatus?: number };

async function fetchProofFromCloudinaryPrivate(
  parsed: ParsedProofId
): Promise<CloudinaryFetchOutcome> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    return { status: 'error' };
  }

  const expiresAt = Math.floor(Date.now() / 1000) + CLOUDINARY_DOWNLOAD_TTL_SECONDS;
  let currentUrl = cloudinary.utils.private_download_url(
    parsed.publicId,
    parsed.resourceType === 'raw' ? '' : parsed.ext,
    {
      resource_type: parsed.resourceType,
      type: 'private',
      expires_at: expiresAt,
    }
  );

  if (!isAllowedCloudinaryUrl(currentUrl, false)) {
    return { status: 'error' };
  }

  try {
    for (let hop = 0; hop <= MAX_CLOUDINARY_REDIRECTS; hop += 1) {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(CLOUDINARY_DOWNLOAD_TIMEOUT_MS),
      });

      if (
        response.status === 301 ||
        response.status === 302 ||
        response.status === 303 ||
        response.status === 307 ||
        response.status === 308
      ) {
        const location = response.headers.get('location');
        if (!location || hop === MAX_CLOUDINARY_REDIRECTS) {
          return { status: 'error', httpStatus: response.status };
        }
        const nextUrl = new URL(location, currentUrl).toString();
        if (!isAllowedCloudinaryUrl(nextUrl, true)) {
          return { status: 'error', httpStatus: response.status };
        }
        currentUrl = nextUrl;
        continue;
      }

      if (response.status === 404) {
        return { status: 'not_found' };
      }
      if (response.status === 401 || response.status === 403) {
        return { status: 'auth_error', httpStatus: response.status };
      }
      if (!response.ok) {
        return { status: 'error', httpStatus: response.status };
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > MAX_PROOF_DOWNLOAD_BYTES) {
          return { status: 'error', httpStatus: 413 };
        }
      }

      const arrayBuf = await response.arrayBuffer();
      const data = Buffer.from(arrayBuf);
      if (data.byteLength === 0 || data.byteLength > MAX_PROOF_DOWNLOAD_BYTES) {
        return { status: 'error', httpStatus: 502 };
      }

      const detected = detectProofFormatFromBuffer(data);
      if (!detected) {
        return { status: 'error', httpStatus: 502 };
      }

      return { status: 'ok', data, mimeType: detected.mimeType };
    }
    return { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

async function deleteProofFromCloudinaryPrivate(parsed: ParsedProofId): Promise<void> {
  const cfg = getCloudinaryConfig();
  if (!cfg) return;
  const res = (await cloudinary.uploader.destroy(parsed.publicId, {
    resource_type: parsed.resourceType,
    type: 'private',
    invalidate: true,
  })) as { result?: string } | undefined;
  const outcome = res?.result;
  if (outcome && outcome !== 'ok' && outcome !== 'not found') {
    throw new Error(`Unexpected Cloudinary delete status: ${outcome}`);
  }
}

function detectProofFormatFromBuffer(buf: Buffer): {
  ext: ProofExt;
  mimeType: ProofMime;
} | null {
  if (buf.byteLength < 12) return null;
  // PDF: %PDF- (optionally preceded by UTF-8 BOM)
  if (
    (buf[0] === 0x25 &&
      buf[1] === 0x50 &&
      buf[2] === 0x44 &&
      buf[3] === 0x46 &&
      buf[4] === 0x2d) ||
    (buf[0] === 0xef &&
      buf[1] === 0xbb &&
      buf[2] === 0xbf &&
      buf[3] === 0x25 &&
      buf[4] === 0x50 &&
      buf[5] === 0x44 &&
      buf[6] === 0x46 &&
      buf[7] === 0x2d)
  ) {
    return { ext: 'pdf', mimeType: 'application/pdf' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mimeType: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mimeType: 'image/png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', mimeType: 'image/webp' };
  }
  // GIF: GIF87a or GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return { ext: 'gif', mimeType: 'image/gif' };
  }
  return null;
}

function resolveConfinedProofPathInDir(
  baseDir: string,
  parsed: ParsedProofId
): string | null {
  const resolvedBase = path.resolve(baseDir);
  const fullPath = path.resolve(resolvedBase, parsed.id);
  if (!fullPath.startsWith(`${resolvedBase}${path.sep}`)) return null;
  return fullPath;
}

// Read-only lookup for any surviving pre-Cloudinary legacy proof files on disk.
// Never creates directories or writes new proof images locally.
function findExistingLegacyProofPath(parsed: ParsedProofId): string | null {
  const dirs = [
    path.join(PRIMARY_DATA_DIR, 'proofs'),
    path.join(FALLBACK_DATA_DIR, 'proofs'),
  ];
  for (const dir of dirs) {
    const fullPath = resolveConfinedProofPathInDir(dir, parsed);
    if (!fullPath) continue;
    try {
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        return fullPath;
      }
    } catch {
      continue;
    }
  }
  return null;
}

function scheduleLegacyProofBackupToCloudinary(parsed: ParsedProofId, data: Buffer): void {
  if (!getCloudinaryConfig()) return;
  if (data.byteLength === 0 || data.byteLength > MAX_PROOF_BYTES) return;
  const detected = detectProofFormatFromBuffer(data);
  if (!detected) return;
  if (inFlightLegacyMigrations.has(parsed.id)) return;
  inFlightLegacyMigrations.add(parsed.id);
  void uploadBufferToCloudinaryPrivate(data, parsed.stem, detected.ext)
    .catch((err) => {
      const code = getCloudinaryHttpCode(err);
      console.warn(
        `Background backup of legacy proof ${parsed.id} to Cloudinary skipped${code ? ` (HTTP ${code})` : ''}.`
      );
    })
    .finally(() => {
      inFlightLegacyMigrations.delete(parsed.id);
    });
}

async function backfillLegacyLocalProofsToCloudinary(): Promise<void> {
  if (!getCloudinaryConfig()) return;
  const dirs = [
    path.join(PRIMARY_DATA_DIR, 'proofs'),
    path.join(FALLBACK_DATA_DIR, 'proofs'),
  ];
  const seen = new Set<string>();

  for (const dir of dirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      const entries = fs.readdirSync(dir);
      for (const entry of entries) {
        if (seen.has(entry)) continue;
        const parsed = parseProofId(entry);
        if (!parsed) continue;
        seen.add(entry);
        const fullPath = resolveConfinedProofPathInDir(dir, parsed);
        if (!fullPath) continue;
        try {
          const stat = fs.statSync(fullPath);
          if (!stat.isFile() || stat.size === 0 || stat.size > MAX_PROOF_BYTES) continue;
          const data = fs.readFileSync(fullPath);
          const detected = detectProofFormatFromBuffer(data);
          if (!detected) continue;
          await uploadBufferToCloudinaryPrivate(data, parsed.stem, detected.ext);
        } catch (err) {
          const code = getCloudinaryHttpCode(err);
          console.warn(
            `Legacy proof backup skipped for ${parsed.id}${code ? ` (HTTP ${code})` : ''}.`
          );
        }
      }
    } catch {
      // Ignore unreadable legacy directories
    }
  }
}

function sanitizeProofDisplayName(rawName: unknown, ext: string): string {
  if (typeof rawName !== 'string') return `receipt.${ext}`;
  const base = path.basename(rawName).replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '').trim();
  if (!base) return `receipt.${ext}`;
  return base.slice(0, 120);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const httpErr = err as { status?: number; type?: string; message?: string } | undefined;
    if (httpErr?.type === 'entity.too.large' || httpErr?.status === 413) {
      res.status(413).json({ error: 'Ledger payload exceeds maximum server size (25 MB).' });
      return;
    }
    if (httpErr?.status === 400 && httpErr?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON payload sent to server.' });
      return;
    }
    next(err);
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/auth/status', async (req, res) => {
    try {
      const token = extractBearer(req);
      const decoded = await verifyGoogleBearerToken(token);
      if (!decoded) {
        res.json({
          mode: 'google',
          configured: Boolean(firebaseAdminAuth),
          authenticated: false,
          authorized: false,
        });
        return;
      }
      const check = isAuthorizedGoogleUser(decoded);
      res.json({
        mode: 'google',
        configured: Boolean(firebaseAdminAuth),
        authenticated: true,
        verified: check.verified,
        authorized: check.allowed,
        email: check.email || undefined,
      });
    } catch {
      res.status(500).json({ error: 'Unable to verify authentication status.' });
    }
  });

  app.get('/api/ledger', requireAuth, (_req, res) => {
    const raw = readLedgerFile();
    if (
      raw &&
      Array.isArray(raw.parties) &&
      Array.isArray(raw.sales) &&
      Array.isArray(raw.payments) &&
      Array.isArray(raw.varieties)
    ) {
      try {
        const migrated = migrateKarachiBillsInState(raw as unknown as LedgerState);
        if (migrated.changed) {
          const persisted = {
            ...migrated.state,
            updatedAt: new Date().toISOString(),
          };
          try {
            writeLedgerFile(persisted as unknown as Record<string, unknown>);
          } catch (err) {
            console.error('Failed to persist Karachi bill migration:', err);
          }
          res.json({ data: persisted });
          return;
        }
      } catch (err) {
        console.error('Skipping Karachi bill migration on load due to error:', err);
      }
    }
    res.json({ data: raw });
  });

  const handleSaveLedger = (req: Request, res: Response): void => {
    const body = req.body as Record<string, unknown> | undefined;
    if (
      !body ||
      typeof body !== 'object' ||
      !Array.isArray(body.parties) ||
      !Array.isArray(body.sales)
    ) {
      res.status(400).json({ error: 'Invalid ledger payload shape' });
      return;
    }
    try {
      let baseState: unknown = body;
      if (Array.isArray(body.payments) && Array.isArray(body.varieties)) {
        try {
          baseState = migrateKarachiBillsInState(body as unknown as LedgerState).state;
        } catch (migrationErr) {
          console.error('Skipping Karachi bill migration during save:', migrationErr);
          baseState = body;
        }
      }
      const updated = {
        ...(baseState as Record<string, unknown>),
        updatedAt: new Date().toISOString(),
      };
      const storage = writeLedgerFile(updated);
      res.json({ ok: true, updatedAt: updated.updatedAt, storage });
    } catch (err) {
      console.error('Failed to save ledger:', err);
      res.status(500).json({ error: 'Unable to save ledger data to server' });
    }
  };

  app.put('/api/ledger', requireAuth, handleSaveLedger);
  app.post('/api/ledger', requireAuth, handleSaveLedger);

  app.delete('/api/ledger', requireAuth, (_req, res) => {
    memoryLedgerCache = null;
    ledgerClearedInMemory = true;
    const files = [
      path.join(PRIMARY_DATA_DIR, LEDGER_FILENAME),
      path.join(FALLBACK_DATA_DIR, LEDGER_FILENAME),
    ];
    for (const filePath of files) {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch (err) {
        console.warn(`Could not remove ledger file (${filePath}):`, err);
      }
    }
    res.json({ ok: true });
  });

  /* ==================== PAYMENT & DEPOSIT PROOF FILES (IMAGES & PDF, PRIVATE CLOUDINARY) ==================== */
  app.post('/api/proofs', requireAuth, async (req, res) => {
    try {
      if (!getCloudinaryConfig()) {
        res.status(503).json({
          error:
            'Permanent cloud storage (Cloudinary) is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in your server environment variables.',
        });
        return;
      }

      const body = (req.body || {}) as { fileName?: unknown; base64Data?: unknown };
      if (typeof body.base64Data !== 'string' || !body.base64Data.trim()) {
        res.status(400).json({ error: 'Proof file data is required.' });
        return;
      }

      let rawBase64 = body.base64Data.trim();
      if (rawBase64.startsWith('data:')) {
        const prefixMatch = rawBase64.match(
          /^data:(?:image\/(?:jpeg|jpg|png|webp|gif)|application\/(?:pdf|x-pdf));base64,([A-Za-z0-9+/=\s]+)$/i
        );
        if (!prefixMatch) {
          res.status(400).json({
            error: 'Only JPEG, PNG, WebP, GIF images or PDF files are allowed.',
          });
          return;
        }
        rawBase64 = prefixMatch[1];
      }

      const compactBase64 = rawBase64.replace(/\s+/g, '');
      if (compactBase64.length === 0 || compactBase64.length > MAX_PROOF_BASE64_CHARS) {
        res.status(413).json({ error: 'Proof file must be under 10 MB.' });
        return;
      }
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compactBase64) || compactBase64.length % 4 !== 0) {
        res.status(400).json({ error: 'Invalid base64 proof payload.' });
        return;
      }

      const buffer = Buffer.from(compactBase64, 'base64');
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_PROOF_BYTES) {
        res.status(413).json({ error: 'Proof file must be under 10 MB.' });
        return;
      }

      const detected = detectProofFormatFromBuffer(buffer);
      if (!detected) {
        res.status(400).json({
          error:
            'Unsupported file format. Please upload a valid JPEG, PNG, WebP, GIF photo or PDF file.',
        });
        return;
      }

      const stem = `proof_${crypto.randomBytes(16).toString('hex')}`;
      const uploaded = await uploadBufferToCloudinaryPrivate(buffer, stem, detected.ext);
      const id = `${stem}.${uploaded.ext}`;
      if (!PROOF_ID_PATTERN.test(id)) {
        res.status(500).json({ error: 'Unable to generate a valid proof attachment reference.' });
        return;
      }

      res.status(201).json({
        proof: {
          id,
          name: sanitizeProofDisplayName(body.fileName, uploaded.ext),
          mimeType: uploaded.mimeType,
          size: uploaded.bytes,
          uploadedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      const code = getCloudinaryHttpCode(err);
      console.error(`Failed to upload proof file to Cloudinary${code ? ` (HTTP ${code})` : ''}.`);
      if (code === 401 || code === 403) {
        res.status(502).json({
          error:
            'Could not authenticate with Cloudinary. Please verify CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on your server.',
        });
        return;
      }
      if (code === 420 || code === 429) {
        res.status(429).json({
          error: 'Cloud storage rate limit reached. Please wait a moment and try again.',
        });
        return;
      }
      res.status(502).json({
        error: 'Unable to save proof file to permanent cloud storage. Please try again.',
      });
    }
  });

  app.get('/api/proofs/:proofId', requireAuth, async (req, res) => {
    const parsed = parseProofId(String(req.params.proofId || ''));
    if (!parsed) {
      res.status(400).json({ error: 'Invalid proof attachment ID.' });
      return;
    }

    const sendProofBytes = (data: Buffer, mimeType: ProofMime) => {
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(data.byteLength));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `inline; filename="${parsed.id}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(data);
    };

    const tryServeLegacyLocal = (): boolean => {
      const legacyPath = findExistingLegacyProofPath(parsed);
      if (!legacyPath) return false;
      try {
        const data = fs.readFileSync(legacyPath);
        const detected = detectProofFormatFromBuffer(data);
        if (!detected) return false;
        scheduleLegacyProofBackupToCloudinary(parsed, data);
        sendProofBytes(data, detected.mimeType);
        return true;
      } catch {
        return false;
      }
    };

    try {
      const hasCloudinary = Boolean(getCloudinaryConfig());
      if (hasCloudinary) {
        const outcome = await fetchProofFromCloudinaryPrivate(parsed);
        if (outcome.status === 'ok') {
          sendProofBytes(outcome.data, outcome.mimeType);
          return;
        }
        if (outcome.status === 'not_found') {
          if (tryServeLegacyLocal()) return;
          res.status(404).json({
            error:
              'Proof file is no longer available. If this receipt was uploaded before permanent cloud storage was enabled, please re-attach it using Replace File.',
          });
          return;
        }
        if (outcome.status === 'auth_error') {
          console.error(
            `Cloudinary authentication failed while loading proof (HTTP ${outcome.httpStatus}).`
          );
          if (tryServeLegacyLocal()) return;
          res.status(502).json({
            error:
              'Could not authenticate with Cloudinary. Please verify CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on your server.',
          });
          return;
        }
        console.error(
          `Cloudinary download failed while loading proof${outcome.httpStatus ? ` (HTTP ${outcome.httpStatus})` : ''}.`
        );
        if (tryServeLegacyLocal()) return;
        res.status(502).json({
          error: 'Temporary error loading proof file from cloud storage. Please try again.',
        });
        return;
      }

      if (tryServeLegacyLocal()) return;
      res.status(503).json({
        error:
          'Permanent cloud storage (Cloudinary) is not configured on this server. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to view proof files.',
      });
    } catch {
      res.status(500).json({ error: 'Unable to load proof file.' });
    }
  });

  app.delete('/api/proofs/:proofId', requireAuth, async (req, res) => {
    const parsed = parseProofId(String(req.params.proofId || ''));
    if (!parsed) {
      res.status(400).json({ error: 'Invalid proof attachment ID.' });
      return;
    }

    try {
      if (getCloudinaryConfig()) {
        await deleteProofFromCloudinaryPrivate(parsed);
      }

      const legacyPath = findExistingLegacyProofPath(parsed);
      if (legacyPath) {
        try {
          fs.unlinkSync(legacyPath);
        } catch {
          // Ignore legacy local cleanup failures
        }
      }

      res.json({ ok: true });
    } catch (err) {
      const code = getCloudinaryHttpCode(err);
      console.error(`Failed to delete proof file from Cloudinary${code ? ` (HTTP ${code})` : ''}.`);
      res.status(502).json({ error: 'Unable to delete proof file from cloud storage.' });
    }
  });

  const distDir = path.resolve(__dirname, 'dist');
  const isProduction =
    (process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start') &&
    fs.existsSync(path.join(distDir, 'index.html'));

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Gulf International Traders ledger server listening on port ${port}`);
    if (getCloudinaryConfig()) {
      console.log('Proof image storage: Cloudinary private cloud storage enabled.');
      void backfillLegacyLocalProofsToCloudinary();
    } else {
      console.warn(
        'Proof image storage: Cloudinary env vars not set (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).'
      );
    }
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
