import React from 'react';
import { Download, Printer, X } from 'lucide-react';
import { downloadPrintableHtml, triggerIframePrint } from '../utils/printHelper';

interface PrintPreviewModalProps {
  title: string;
  subtitle: string;
  filename: string;
  html: string;
  onClose: () => void;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  title,
  subtitle,
  filename,
  html,
  onClose,
}) => {
  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 sm:items-center sm:p-4">
      <div className="animate-modal flex h-[94dvh] w-full max-w-4xl flex-col rounded-t-2xl border border-slate-800 bg-slate-900 pb-[env(safe-area-inset-bottom)] shadow-2xl sm:h-[90dvh] sm:rounded-xl sm:pb-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-800 px-4 py-3 sm:gap-3 sm:px-5 sm:py-4">
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-sm font-bold text-white sm:text-base">{title}</h3>
            <p className="truncate text-[11px] text-slate-400 sm:text-xs">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => downloadPrintableHtml(filename, html)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 whitespace-nowrap shrink-0 sm:px-3"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="sm:hidden">Save .html</span>
              <span className="hidden sm:inline">Download Printable Sheet (.html)</span>
            </button>
            <button
              onClick={() => triggerIframePrint(html)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0 sm:px-3.5"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              title="Close preview"
              aria-label="Close preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="border-b border-slate-800 bg-slate-950/60 px-5 py-2 text-[11px] text-slate-400">
          If your embedded preview blocks the browser print dialog, click{' '}
          <strong className="text-slate-200">Download Printable Sheet (.html)</strong> and open it
          to print or save as PDF cleanly.
        </div>

        <div className="flex-1 overflow-hidden bg-slate-950 p-4">
          <iframe
            title={title}
            srcDoc={html}
            className="h-full w-full rounded-lg border border-slate-800 bg-white"
          />
        </div>
      </div>
    </div>
  );
};
