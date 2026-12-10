import React, { useState } from 'react';
import { motion } from 'motion/react';
import { CalendarRange, FileSpreadsheet, Printer } from 'lucide-react';
import { LedgerState } from '../types/ledger';
import { CsvImportSummary } from '../utils/ledgerEngine';
import { PrintDocument } from '../utils/printHelper';
import { DailyReportView } from './DailyReportView';
import { MonthlyReportView } from './MonthlyReportView';
import { PrintCenterView } from './PrintCenterView';

export type ReportsSubTab = 'DAILY' | 'MONTHLY' | 'PRINT';

interface ReportsHubViewProps {
  state: LedgerState;
  defaultDate: string;
  subTab?: ReportsSubTab;
  onChangeSubTab?: (tab: ReportsSubTab) => void;
  onApplyImport: (nextState: LedgerState, summary: CsvImportSummary) => void;
  onExportJsonBackup: () => void;
  onPrintReport: (doc: PrintDocument) => void;
  registerPrintHandler: (handler: () => void) => void;
  onNotify: (message: string) => void;
}

export const ReportsHubView: React.FC<ReportsHubViewProps> = ({
  state,
  defaultDate,
  subTab: controlledSubTab,
  onChangeSubTab,
  onApplyImport,
  onExportJsonBackup,
  onPrintReport,
  registerPrintHandler,
  onNotify,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<ReportsSubTab>('DAILY');
  const subTab = controlledSubTab ?? internalSubTab;
  const setSubTab = (next: ReportsSubTab) => {
    setInternalSubTab(next);
    onChangeSubTab?.(next);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Reports sections"
          className="inline-flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'DAILY'}
            onClick={() => setSubTab('DAILY')}
            className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'DAILY'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'DAILY' && (
              <motion.span
                layoutId="reports-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <FileSpreadsheet className="relative z-10 h-3.5 w-3.5" />
            <span className="relative z-10">Daily Report &amp; CSV</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'MONTHLY'}
            onClick={() => setSubTab('MONTHLY')}
            className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'MONTHLY'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'MONTHLY' && (
              <motion.span
                layoutId="reports-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <CalendarRange className="relative z-10 h-3.5 w-3.5" />
            <span className="relative z-10">Monthly Report</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'PRINT'}
            onClick={() => setSubTab('PRINT')}
            className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              subTab === 'PRINT'
                ? 'text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {subTab === 'PRINT' && (
              <motion.span
                layoutId="reports-subtab-pill"
                transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
              />
            )}
            <Printer className="relative z-10 h-3.5 w-3.5" />
            <span className="relative z-10">Print Reports</span>
          </button>
        </div>
      </div>

      <div key={subTab} className="animate-view-enter">
        {subTab === 'DAILY' && (
          <DailyReportView
            state={state}
            onApplyImport={onApplyImport}
            onPrintReport={onPrintReport}
            registerPrintHandler={registerPrintHandler}
          />
        )}

        {subTab === 'MONTHLY' && (
          <MonthlyReportView
            state={state}
            defaultDate={defaultDate}
            onPrintReport={onPrintReport}
            registerPrintHandler={registerPrintHandler}
          />
        )}

        {subTab === 'PRINT' && (
          <PrintCenterView
            state={state}
            defaultDate={defaultDate}
            onExportJsonBackup={onExportJsonBackup}
            onPrintReport={onPrintReport}
            registerPrintHandler={registerPrintHandler}
            onNotify={onNotify}
          />
        )}
      </div>
    </div>
  );
};
