import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FileText,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteProofImage,
  fetchProofBlobUrl,
  uploadProofImage,
} from '../services/ledgerApi';
import { ProofAttachment } from '../types/ledger';

const PROOF_ACCEPT_TYPES = 'image/jpeg,image/png,image/webp,image/gif,application/pdf,.pdf';

export function isPdfProof(proof?: ProofAttachment): boolean {
  if (!proof) return false;
  return (
    proof.mimeType === 'application/pdf' ||
    /\.pdf$/i.test(proof.id) ||
    /\.pdf$/i.test(proof.name)
  );
}

export function formatProofSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/* ==================== MODAL FORM PICKER ==================== */
interface ProofPickerFieldProps {
  label?: string;
  helperText?: string;
  proof: ProofAttachment | undefined;
  preserveProofId?: string;
  onChange: (next: ProofAttachment | undefined) => void;
  onBusyChange?: (busy: boolean) => void;
}

export const ProofPickerField: React.FC<ProofPickerFieldProps> = ({
  label = 'Proof Photo or PDF (Optional)',
  helperText = 'JPG, PNG, WebP, GIF, or PDF · Max 5 MB',
  proof,
  preserveProofId,
  onChange,
  onBusyChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const isPdf = isPdfProof(proof);

  useEffect(() => {
    onBusyChange?.(uploading);
  }, [uploading, onBusyChange]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    if (!proof || isPdfProof(proof)) {
      setPreviewUrl(null);
      return;
    }
    void fetchProofBlobUrl(proof.id)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setPreviewUrl(url);
      })
      .catch(() => {
        if (active) setPreviewUrl(null);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [proof?.id]);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(true);
    const previousId = proof?.id;
    try {
      const uploaded = await uploadProofImage(file);
      onChange(uploaded);
      if (previousId && previousId !== uploaded.id && previousId !== preserveProofId) {
        void deleteProofImage(previousId).catch(() => {
          // Non-fatal orphan cleanup
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach proof file.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemove = () => {
    const targetId = proof?.id;
    onChange(undefined);
    setError(null);
    if (targetId && targetId !== preserveProofId) {
      void deleteProofImage(targetId).catch(() => {
        // Non-fatal cleanup
      });
    }
  };

  return (
    <div>
      <label className="block text-xs font-semibold text-slate-300">{label}</label>
      <input
        ref={fileInputRef}
        type="file"
        accept={PROOF_ACCEPT_TYPES}
        onChange={(e) => void handleFileSelected(e)}
        className="hidden"
      />

      {!proof ? (
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="mt-1 flex w-full flex-wrap items-center justify-center gap-2 rounded-lg border border-dashed border-slate-700 bg-slate-950/70 px-3 py-3 text-xs font-medium text-slate-300 transition hover:border-emerald-500/50 hover:bg-slate-950 hover:text-white disabled:opacity-60"
        >
          {uploading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              <span>Uploading proof file...</span>
            </>
          ) : (
            <>
              <Camera className="h-4 w-4 text-emerald-400" />
              <span>Attach slip photo or PDF</span>
              <span className="text-[11px] text-slate-500">({helperText})</span>
            </>
          )}
        </button>
      ) : (
        <div className="mt-1 flex items-center gap-3 rounded-lg border border-slate-700 bg-slate-950 p-2">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-slate-800 bg-slate-900">
            {isPdf ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-rose-500/10 text-rose-300">
                <FileText className="h-4 w-4" />
                <span className="text-[9px] font-bold tracking-wider">PDF</span>
              </div>
            ) : previewUrl ? (
              <img
                src={previewUrl}
                alt={proof.name}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-slate-500">
                <ImageIcon className="h-4 w-4" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-slate-100">{proof.name}</p>
            <p className="text-[11px] text-emerald-400 tabular-nums">
              {isPdf ? 'PDF Attached' : 'Attached'} · {formatProofSize(proof.size)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="rounded-md border border-slate-700 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
            >
              {uploading ? 'Uploading...' : 'Replace'}
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={handleRemove}
              title="Remove attached proof"
              className="rounded-md p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {error && <p className="mt-1 text-[11px] text-rose-400">{error}</p>}
    </div>
  );
};

/* ==================== INLINE TABLE PROOF BUTTON ==================== */
interface ProofRowButtonProps {
  proof?: ProofAttachment;
  onView: () => void;
  onQuickAttach: (file: File) => Promise<void> | void;
  compact?: boolean;
}

export const ProofRowButton: React.FC<ProofRowButtonProps> = ({
  proof,
  onView,
  onQuickAttach,
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      await onQuickAttach(file);
    } finally {
      setBusy(false);
    }
  };

  if (proof) {
    const isPdf = isPdfProof(proof);
    return (
      <button
        type="button"
        onClick={onView}
        title={`View ${isPdf ? 'PDF' : 'picture'} proof: ${proof.name}`}
        className={
          compact
            ? 'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold text-emerald-400 hover:bg-emerald-500/10'
            : 'inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap'
        }
      >
        {isPdf ? (
          <FileText className="h-3 w-3 shrink-0" />
        ) : (
          <ImageIcon className="h-3 w-3 shrink-0" />
        )}
        <span>{isPdf ? 'PDF' : 'Proof'}</span>
      </button>
    );
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={PROOF_ACCEPT_TYPES}
        onChange={(e) => void handleChange(e)}
        className="hidden"
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        title="Attach photo or PDF proof"
        className={
          compact
            ? 'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50'
            : 'inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950/60 px-2 py-1 text-[11px] font-medium text-slate-400 hover:border-slate-700 hover:text-slate-200 whitespace-nowrap disabled:opacity-50'
        }
      >
        {busy ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <ImagePlus className="h-3 w-3 shrink-0" />
        )}
        <span>{busy ? 'Saving...' : 'Attach'}</span>
      </button>
    </>
  );
};

/* ==================== LIGHTBOX VIEWER MODAL ==================== */
export interface ProofViewerTarget {
  title: string;
  subtitle: string;
  proof: ProofAttachment;
  onReplace: (next: ProofAttachment) => void;
  onRemove: () => void;
}

interface ProofViewerModalProps {
  target: ProofViewerTarget;
  onClose: () => void;
  onNotify?: (msg: string) => void;
}

export const ProofViewerModal: React.FC<ProofViewerModalProps> = ({
  target,
  onClose,
  onNotify,
}) => {
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isPdf = isPdfProof(target.proof);

  useEffect(() => {
    let active = true;
    let currentUrl: string | null = null;
    setLoading(true);
    setError(null);
    void fetchProofBlobUrl(target.proof.id)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        currentUrl = url;
        setBlobUrl(url);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load proof file.');
        setLoading(false);
      });
    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [target.proof.id]);

  const handleDownload = () => {
    if (!blobUrl) return;
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = target.proof.name || target.proof.id;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleReplace = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    const oldId = target.proof.id;
    try {
      const next = await uploadProofImage(file);
      target.onReplace(next);
      if (oldId !== next.id) {
        void deleteProofImage(oldId).catch(() => {});
      }
      onNotify?.('Proof file updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not replace proof file.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = () => {
    const oldId = target.proof.id;
    target.onRemove();
    void deleteProofImage(oldId).catch(() => {});
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-bold text-white">
              {target.title}
            </h3>
            <p className="truncate text-xs text-slate-400">
              {target.subtitle} · {target.proof.name} ({formatProofSize(target.proof.size)})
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

        <div className="flex min-h-[260px] flex-1 items-center justify-center overflow-auto bg-slate-950 p-4">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              {isPdf ? 'Loading PDF document...' : 'Loading proof picture...'}
            </div>
          ) : error ? (
            <div className="flex max-w-md flex-col items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-5 py-6 text-center">
              {isPdf ? (
                <FileText className="h-7 w-7 text-rose-400/80" />
              ) : (
                <ImageIcon className="h-7 w-7 text-rose-400/80" />
              )}
              <p className="text-xs leading-relaxed text-rose-300">{error}</p>
            </div>
          ) : blobUrl ? (
            isPdf ? (
              <div className="flex w-full flex-col gap-2">
                <iframe
                  src={blobUrl}
                  title={target.proof.name}
                  className="h-[64vh] w-full rounded-lg border border-slate-800 bg-white"
                />
                <p className="text-center text-[11px] text-slate-400">
                  If the PDF preview is blank on your device, tap Download below to view it.
                </p>
              </div>
            ) : (
              <img
                src={blobUrl}
                alt={target.proof.name}
                className="max-h-[68vh] w-auto max-w-full rounded-lg border border-slate-800 object-contain"
              />
            )
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-900 px-5 py-3">
          <div className="flex items-center gap-2">
            <input
              ref={replaceInputRef}
              type="file"
              accept={PROOF_ACCEPT_TYPES}
              onChange={(e) => void handleReplace(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => replaceInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-60"
            >
              <Camera className="h-3.5 w-3.5" />
              {busy ? 'Uploading...' : 'Replace File'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleRemove}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          </div>
          <div className="flex items-center gap-2">
            {blobUrl && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
