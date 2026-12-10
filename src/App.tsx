import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Cloud,
  Download,
  FileSpreadsheet,
  Flower2,
  Landmark,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Plus,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  ShoppingBag,
  Sun,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { BrandMark } from './components/BrandMark';
import { CashLedgerView } from './components/CashLedgerView';
import { CloudLoginGate } from './components/CloudLoginGate';
import { CloudConflictInfo, CloudSaveModal } from './components/CloudSaveModal';
import { ExpensesView } from './components/ExpensesView';
import { FloatingQuickActions } from './components/FloatingQuickActions';
import {
  AddPartyModal,
  ConfirmActionModal,
  NewDepositModal,
  NewExpenseModal,
  NewKarachiShipmentModal,
  NewPurchaseModal,
  NewSaleModal,
  NewWastageModal,
  ReceivePaymentModal,
} from './components/Modals';
import { OverviewView } from './components/OverviewView';
import { PartiesView } from './components/PartiesView';
import { PrintPreviewModal } from './components/PrintPreviewModal';
import { ProofViewerModal, ProofViewerTarget } from './components/ProofAttachmentControls';
import { ReportsHubView, ReportsSubTab } from './components/ReportsHubView';
import { ResetAction, ResetLedgerModal } from './components/ResetLedgerModal';
import { SalesRegisterView } from './components/SalesRegisterView';
import { StockPurchasesSubTab, StockPurchasesView } from './components/StockPurchasesView';
import { DECEMBER_2026_SEED } from './data/december2026Seed';
import { formatCloudErrorMessage } from './firebase';
import {
  clearCloudSyncCache,
  CloudLedgerMeta,
  fetchCloudLedgerMeta,
  loadCloudLedger,
  saveCloudLedger,
  signInWithGoogleCloud,
  signOutGoogleCloud,
  statesDifferMaterially,
  subscribeCloudAuth,
  updateCloudAutoSync,
} from './services/cloudLedger';
import {
  deleteProofImage,
  loadLedgerState,
  normalizeLedgerState,
  parseLedgerBackup,
  resetToDecemberSeed,
  saveLedgerState,
  setOnUnauthorized,
  uploadProofImage,
  verifyServerGoogleAccess,
} from './services/ledgerApi';
import {
  DepositEntry,
  ExpenseEntry,
  KarachiShipment,
  LedgerState,
  Party,
  PartyPayment,
  ProofAttachment,
  PurchaseRecord,
  SaleRecord,
  WastageEntry,
} from './types/ledger';
import {
  CsvImportSummary,
  formatDisplayDate,
  formatNumber,
  formatPKR,
  getKarachiTodayIso,
} from './utils/ledgerEngine';
import { buildKarachiShipmentFromSale, isKarachiBillSale } from './utils/cashLedgerSync';
import { PrintDocument, triggerIframePrint } from './utils/printHelper';

type NavTab =
  | 'overview'
  | 'cash'
  | 'sales'
  | 'parties'
  | 'stock'
  | 'expenses'
  | 'reports';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'cash', label: 'Cash Ledger & Deposits', icon: Landmark },
  { id: 'sales', label: 'Sales & Billing', icon: ShoppingBag },
  { id: 'parties', label: 'Parties & Debtors', icon: Users },
  { id: 'stock', label: 'Stock & Purchases', icon: Flower2 },
  { id: 'expenses', label: 'Expenses', icon: ReceiptText },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
];

export default function App() {
  const [state, setState] = useState<LedgerState | null>(null);
  const [cloudAuthorizedUid, setCloudAuthorizedUid] = useState<string | null>(null);
  const [cloudUnauthorized, setCloudUnauthorized] = useState(false);
  const [authBootstrapAttempt, setAuthBootstrapAttempt] = useState(0);
  const explicitSignInRef = useRef(false);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [stockSubTab, setStockSubTab] = useState<StockPurchasesSubTab>('STOCK');
  const [reportsSubTab, setReportsSubTab] = useState<ReportsSubTab>('DAILY');
  const [karachiToday, setKarachiToday] = useState<string>(() => getKarachiTodayIso());
  const [workingDate, setWorkingDate] = useState<string>(() => getKarachiTodayIso());
  const userPinnedDateRef = useRef(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('gulf_ledger_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [printDoc, setPrintDoc] = useState<PrintDocument | null>(null);
  const printHandlerRef = useRef<(() => void) | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const isLight = theme === 'light';
    document.documentElement.classList.toggle('light', isLight);
    document.documentElement.classList.toggle('dark', !isLight);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', isLight ? '#f5f6fa' : '#090c12');
    }
    try {
      localStorage.setItem('gulf_ledger_theme', theme);
    } catch {
      // Non-fatal storage access issue
    }
  }, [theme]);

  // Keep workingDate synced with Asia/Karachi (PKT, UTC+5) midnight rollover unless user manually picked another date
  const syncKarachiClock = useCallback((forceSnap = false) => {
    const todayKhi = getKarachiTodayIso();
    setKarachiToday((prev) => (prev === todayKhi ? prev : todayKhi));
    if (forceSnap) {
      userPinnedDateRef.current = false;
      setWorkingDate(todayKhi);
    } else if (!userPinnedDateRef.current) {
      setWorkingDate((prev) => (prev === todayKhi ? prev : todayKhi));
    }
    return todayKhi;
  }, []);

  useEffect(() => {
    const onTick = () => {
      syncKarachiClock(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncKarachiClock(false);
      }
    };
    const intervalId = window.setInterval(onTick, 30_000);
    window.addEventListener('focus', onTick);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onTick);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [syncKarachiClock]);

  // Firebase Cloud persistence states
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudAuthReady, setCloudAuthReady] = useState(false);
  const [cloudMeta, setCloudMeta] = useState<CloudLedgerMeta | null>(null);
  const [cloudAutoSync, setCloudAutoSync] = useState(true);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudSyncedUid, setCloudSyncedUid] = useState<string | null>(null);
  const [cloudGateError, setCloudGateError] = useState<string | null>(null);
  const [showCloudModal, setShowCloudModal] = useState(false);
  const [cloudConflict, setCloudConflict] = useState<CloudConflictInfo | null>(null);
  const cloudUserRef = useRef<User | null>(null);
  const cloudAutoSyncRef = useRef(true);
  const cloudConflictRef = useRef<CloudConflictInfo | null>(null);
  const cloudDebounceRef = useRef<number | null>(null);
  const reconciledUidRef = useRef<string | null>(null);
  const stateRef = useRef<LedgerState | null>(null);

  useEffect(() => {
    cloudUserRef.current = cloudUser;
  }, [cloudUser]);

  useEffect(() => {
    cloudAutoSyncRef.current = cloudAutoSync;
  }, [cloudAutoSync]);

  useEffect(() => {
    cloudConflictRef.current = cloudConflict;
  }, [cloudConflict]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const openPrintReport = useCallback((doc: PrintDocument) => {
    setPrintDoc(doc);
    triggerIframePrint(doc.html);
  }, []);

  const registerPrintHandler = useCallback((handler: () => void) => {
    printHandlerRef.current = handler;
  }, []);

  // Modal states
  const [showNewSale, setShowNewSale] = useState(false);
  const [editingSale, setEditingSale] = useState<SaleRecord | null>(null);
  const [paymentModalPartyId, setPaymentModalPartyId] = useState<string | undefined | null>(null);
  const [editingPayment, setEditingPayment] = useState<PartyPayment | null>(null);
  const [showNewDeposit, setShowNewDeposit] = useState(false);
  const [editingDeposit, setEditingDeposit] = useState<DepositEntry | null>(null);
  const [showNewExpense, setShowNewExpense] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseEntry | null>(null);
  const [showNewPurchase, setShowNewPurchase] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseRecord | null>(null);
  const [showLogWastage, setShowLogWastage] = useState(false);
  const [editingWastage, setEditingWastage] = useState<WastageEntry | null>(null);
  const [karachiModalVarietyId, setKarachiModalVarietyId] = useState<string | undefined | null>(null);
  const [showAddParty, setShowAddParty] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [proofViewer, setProofViewer] = useState<ProofViewerTarget | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const resetActiveSessionUi = useCallback(() => {
    setState(null);
    setShowResetModal(false);
    setShowCloudModal(false);
    setCloudMeta(null);
    setCloudConflict(null);
    setCloudAuthorizedUid(null);
    setCloudSyncedUid(null);
    setProofViewer(null);
    setEditingSale(null);
    setEditingPayment(null);
    setEditingDeposit(null);
    setEditingExpense(null);
    setEditingPurchase(null);
    setEditingWastage(null);
    reconciledUidRef.current = null;
    if (cloudDebounceRef.current) {
      window.clearTimeout(cloudDebounceRef.current);
      cloudDebounceRef.current = null;
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      resetActiveSessionUi();
      setCloudGateError('Your Google session expired. Please sign in again to continue.');
      void signOutGoogleCloud().catch(() => {
        // Ignore sign-out cleanup errors
      });
    });
  }, [resetActiveSessionUi]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeCloudAuth((user) => {
      setCloudUser(user);
      setCloudAuthReady(true);
      if (!user) {
        resetActiveSessionUi();
        setCloudUnauthorized(false);
      } else {
        setCloudUnauthorized(false);
        setCloudGateError(null);
        setCloudAuthorizedUid((prev) => (prev === user.uid ? prev : null));
        setCloudSyncedUid((prev) => (prev === user.uid ? prev : null));
      }
    });
    return unsubscribe;
  }, [resetActiveSessionUi]);

  const scheduleCloudAutoSave = useCallback(
    (nextState: LedgerState) => {
      const user = cloudUserRef.current;
      if (!user || !user.emailVerified || !cloudAutoSyncRef.current || cloudConflictRef.current) {
        return;
      }
      if (cloudDebounceRef.current) {
        window.clearTimeout(cloudDebounceRef.current);
      }
      const targetUid = user.uid;
      cloudDebounceRef.current = window.setTimeout(() => {
        cloudDebounceRef.current = null;
        const activeUser = cloudUserRef.current;
        if (
          !activeUser ||
          activeUser.uid !== targetUid ||
          !cloudAutoSyncRef.current ||
          cloudConflictRef.current
        ) {
          return;
        }
        void saveCloudLedger(targetUid, nextState, { autoSync: cloudAutoSyncRef.current })
          .then((res) => {
            setCloudMeta(res.meta);
          })
          .catch((err) => {
            showToast(formatCloudErrorMessage(err));
          });
      }, 1200);
    },
    [showToast]
  );

  const reconcileCloudForUser = useCallback(
    async (user: User, localSnapshot: LedgerState, uploadIfEmpty: boolean) => {
      if (!user.emailVerified) {
        const msg = 'Please use a verified Google account for Cloud Save.';
        setCloudGateError(msg);
        showToast(msg);
        return;
      }
      setCloudBusy(true);
      setCloudGateError(null);
      try {
        const meta = await fetchCloudLedgerMeta(user.uid);
        if (!meta) {
          setCloudMeta(null);
          if (uploadIfEmpty) {
            const res = await saveCloudLedger(user.uid, localSnapshot, {
              autoSync: cloudAutoSyncRef.current,
              forceFull: true,
            });
            setCloudMeta(res.meta);
            showToast('Connected · All ledger data saved to Cloud');
          }
          setCloudSyncedUid(user.uid);
          return;
        }

        setCloudMeta(meta);
        setCloudAutoSync(meta.autoSync);

        const normalizedSeed = normalizeLedgerState(DECEMBER_2026_SEED);
        const localIsDefaultSeed = !statesDifferMaterially(localSnapshot, normalizedSeed);
        const cloudTime = Date.parse(meta.savedAtIso || '') || 0;
        const localTime = Date.parse(localSnapshot.updatedAt || '') || 0;

        const loaded = await loadCloudLedger(user.uid);
        if (!loaded) {
          setCloudSyncedUid(user.uid);
          return;
        }

        if (!statesDifferMaterially(loaded.state, localSnapshot)) {
          setCloudMeta(loaded.meta);
          setCloudSyncedUid(user.uid);
          if (uploadIfEmpty) {
            showToast('Connected · Ledger is already synced with Cloud');
          }
          return;
        }

        if (localIsDefaultSeed || cloudTime > localTime) {
          try {
            await saveLedgerState(loaded.state);
          } catch (localErr) {
            if (localErr instanceof Error && localErr.message === 'Authentication required') {
              throw localErr;
            }
          }
          setState(loaded.state);
          setCloudMeta(loaded.meta);
          syncKarachiClock(false);
          setCloudSyncedUid(user.uid);
          showToast('Restored your saved ledger from Cloud');
        } else {
          setCloudConflict({ cloudMeta: loaded.meta, localState: localSnapshot });
          setShowCloudModal(true);
          setCloudSyncedUid(user.uid);
        }
      } catch (err) {
        const msg = formatCloudErrorMessage(err);
        setCloudGateError(msg);
        showToast(msg);
      } finally {
        setCloudBusy(false);
      }
    },
    [showToast, syncKarachiClock]
  );

  useEffect(() => {
    if (!cloudAuthReady || !cloudUser) return;
    if (!cloudUser.emailVerified) {
      setCloudAuthorizedUid(null);
      setCloudUnauthorized(false);
      setCloudSyncedUid(null);
      setState(null);
      return;
    }
    if (reconciledUidRef.current === cloudUser.uid) {
      return;
    }

    let active = true;
    const runKey = cloudUser.uid;
    const uploadIfEmpty = explicitSignInRef.current;
    explicitSignInRef.current = false;

    const bootstrap = async () => {
      setCloudBusy(true);
      setCloudGateError(null);
      setCloudUnauthorized(false);
      try {
        const access = await verifyServerGoogleAccess();
        if (!active) return;
        if (!access.authenticated) {
          setCloudAuthorizedUid(null);
          setCloudGateError(
            'Could not verify your Google session with the server. Please retry or sign in again.'
          );
          return;
        }
        if (!access.authorized) {
          setCloudAuthorizedUid(null);
          setCloudUnauthorized(true);
          setState(null);
          setCloudSyncedUid(null);
          return;
        }

        setCloudAuthorizedUid(runKey);

        let localSnapshot = stateRef.current;
        if (!localSnapshot) {
          try {
            localSnapshot = await loadLedgerState();
          } catch (loadErr) {
            const msg = loadErr instanceof Error ? loadErr.message : '';
            if (msg === 'Authentication required') {
              return;
            }
            // Fall back to baseline seed in memory so Firestore cloud restore can still run
            localSnapshot = normalizeLedgerState(DECEMBER_2026_SEED);
          }
          if (!active) return;
          setState(localSnapshot);
          syncKarachiClock(false);
        }

        reconciledUidRef.current = runKey;
        await reconcileCloudForUser(cloudUser, localSnapshot, uploadIfEmpty);
      } catch (err) {
        if (!active) return;
        reconciledUidRef.current = null;
        const msg = formatCloudErrorMessage(err);
        setCloudGateError(msg);
      } finally {
        if (active) {
          setCloudBusy(false);
        }
      }
    };

    void bootstrap();
    return () => {
      active = false;
    };
  }, [
    cloudAuthReady,
    cloudUser,
    authBootstrapAttempt,
    reconcileCloudForUser,
    syncKarachiClock,
  ]);

  const commitState = (updater: (prev: LedgerState) => LedgerState, message?: string) => {
    setState((prev) => {
      if (!prev) return prev;
      const next: LedgerState = {
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      };
      void saveLedgerState(next).catch((err) => {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'Authentication required') return;
        const hasCloudAutoSync = Boolean(
          cloudUserRef.current?.emailVerified &&
            cloudAutoSyncRef.current &&
            !cloudConflictRef.current
        );
        if (!hasCloudAutoSync) {
          showToast(msg || 'Could not save changes to server');
        }
      });
      scheduleCloudAutoSave(next);
      return next;
    });
    if (message) showToast(message);
  };

  const cleanupProofFile = (proof?: ProofAttachment) => {
    if (!proof?.id) return;
    void deleteProofImage(proof.id).catch(() => {
      // Non-fatal server file cleanup
    });
  };

  const attachDepositProof = async (deposit: DepositEntry, file: File) => {
    try {
      const uploaded = await uploadProofImage(file);
      const oldProof = deposit.proof;
      commitState(
        (prev) => ({
          ...prev,
          deposits: prev.deposits.map((d) => (d.id === deposit.id ? { ...d, proof: uploaded } : d)),
        }),
        'Proof file attached'
      );
      if (oldProof && oldProof.id !== uploaded.id) cleanupProofFile(oldProof);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not attach proof file');
    }
  };

  const viewDepositProof = (deposit: DepositEntry) => {
    if (!deposit.proof) return;
    setProofViewer({
      title: `${deposit.channel} · ${deposit.mode}`,
      subtitle: `${formatDisplayDate(deposit.date)} · ${formatPKR(deposit.amount)}${
        deposit.reference ? ` · Ref: ${deposit.reference}` : ''
      }`,
      proof: deposit.proof,
      onReplace: (next) => {
        commitState((prev) => ({
          ...prev,
          deposits: prev.deposits.map((d) => (d.id === deposit.id ? { ...d, proof: next } : d)),
        }));
        setProofViewer((prev) => (prev ? { ...prev, proof: next } : null));
      },
      onRemove: () => {
        commitState(
          (prev) => ({
            ...prev,
            deposits: prev.deposits.map((d) =>
              d.id === deposit.id ? { ...d, proof: undefined } : d
            ),
          }),
          'Proof file removed'
        );
      },
    });
  };

  const attachPaymentProof = async (payment: PartyPayment, file: File) => {
    try {
      const uploaded = await uploadProofImage(file);
      const oldProof = payment.proof;
      commitState(
        (prev) => ({
          ...prev,
          payments: prev.payments.map((p) => (p.id === payment.id ? { ...p, proof: uploaded } : p)),
        }),
        'Proof file attached'
      );
      if (oldProof && oldProof.id !== uploaded.id) cleanupProofFile(oldProof);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not attach proof file');
    }
  };

  const viewPaymentProof = (payment: PartyPayment) => {
    if (!payment.proof) return;
    const partyName =
      payment.partyId === 'unallocated_sync'
        ? 'Unallocated Debtor Receipt'
        : state?.parties.find((p) => p.id === payment.partyId)?.name || payment.partyId;
    setProofViewer({
      title: `Debtor Receipt · ${partyName}`,
      subtitle: `${formatDisplayDate(payment.date)} · ${formatPKR(payment.amount)} (${payment.method})`,
      proof: payment.proof,
      onReplace: (next) => {
        commitState((prev) => ({
          ...prev,
          payments: prev.payments.map((p) => (p.id === payment.id ? { ...p, proof: next } : p)),
        }));
        setProofViewer((prev) => (prev ? { ...prev, proof: next } : null));
      },
      onRemove: () => {
        commitState(
          (prev) => ({
            ...prev,
            payments: prev.payments.map((p) =>
              p.id === payment.id ? { ...p, proof: undefined } : p
            ),
          }),
          'Proof file removed'
        );
      },
    });
  };

  const attachSaleProof = async (sale: SaleRecord, file: File) => {
    try {
      const uploaded = await uploadProofImage(file);
      const oldProof = sale.proof;
      commitState(
        (prev) => ({
          ...prev,
          sales: prev.sales.map((s) => (s.id === sale.id ? { ...s, proof: uploaded } : s)),
        }),
        'Proof file attached'
      );
      if (oldProof && oldProof.id !== uploaded.id) cleanupProofFile(oldProof);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not attach proof file');
    }
  };

  const viewSaleProof = (sale: SaleRecord) => {
    if (!sale.proof) return;
    const partyName =
      state?.parties.find((p) => p.id === sale.partyId)?.name ||
      (sale.mode === 'cash' ? 'Cash Buyer' : sale.partyId);
    const gross = sale.lines.reduce((sum, l) => sum + l.units * l.rate, 0);
    const net = Math.max(0, gross - (sale.discount || 0));
    setProofViewer({
      title: `Bill #${sale.billNo} · ${partyName}`,
      subtitle: `${formatDisplayDate(sale.date)} · ${formatPKR(net)}`,
      proof: sale.proof,
      onReplace: (next) => {
        commitState((prev) => ({
          ...prev,
          sales: prev.sales.map((s) => (s.id === sale.id ? { ...s, proof: next } : s)),
        }));
        setProofViewer((prev) => (prev ? { ...prev, proof: next } : null));
      },
      onRemove: () => {
        commitState(
          (prev) => ({
            ...prev,
            sales: prev.sales.map((s) => (s.id === sale.id ? { ...s, proof: undefined } : s)),
          }),
          'Proof file removed'
        );
      },
    });
  };

  const attachExpenseProof = async (expense: ExpenseEntry, file: File) => {
    try {
      const uploaded = await uploadProofImage(file);
      const oldProof = expense.proof;
      commitState(
        (prev) => ({
          ...prev,
          expenses: prev.expenses.map((e) => (e.id === expense.id ? { ...e, proof: uploaded } : e)),
        }),
        'Proof file attached'
      );
      if (oldProof && oldProof.id !== uploaded.id) cleanupProofFile(oldProof);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not attach proof file');
    }
  };

  const viewExpenseProof = (expense: ExpenseEntry) => {
    if (!expense.proof) return;
    setProofViewer({
      title: `Expense · ${expense.category}`,
      subtitle: `${formatDisplayDate(expense.date)} · ${formatPKR(expense.amount)}`,
      proof: expense.proof,
      onReplace: (next) => {
        commitState((prev) => ({
          ...prev,
          expenses: prev.expenses.map((e) => (e.id === expense.id ? { ...e, proof: next } : e)),
        }));
        setProofViewer((prev) => (prev ? { ...prev, proof: next } : null));
      },
      onRemove: () => {
        commitState(
          (prev) => ({
            ...prev,
            expenses: prev.expenses.map((e) =>
              e.id === expense.id ? { ...e, proof: undefined } : e
            ),
          }),
          'Proof file removed'
        );
      },
    });
  };

  const attachWastageProof = async (entry: WastageEntry, file: File) => {
    try {
      const uploaded = await uploadProofImage(file);
      const oldProof = entry.proof;
      commitState(
        (prev) => ({
          ...prev,
          wastage: prev.wastage.map((w) => (w.id === entry.id ? { ...w, proof: uploaded } : w)),
        }),
        'Damage proof attached'
      );
      if (oldProof && oldProof.id !== uploaded.id) cleanupProofFile(oldProof);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not attach proof file');
    }
  };

  const viewWastageProof = (entry: WastageEntry) => {
    if (!entry.proof) return;
    const varietyName =
      state?.varieties.find((v) => v.id === entry.varietyId)?.name || entry.varietyId;
    setProofViewer({
      title: `Wastage · ${varietyName}${entry.color ? ` (${entry.color})` : ''}`,
      subtitle: `${formatDisplayDate(entry.date)} · ${formatNumber(entry.units)} stems${
        entry.category ? ` · ${entry.category}` : ''
      }`,
      proof: entry.proof,
      onReplace: (next) => {
        commitState((prev) => ({
          ...prev,
          wastage: prev.wastage.map((w) => (w.id === entry.id ? { ...w, proof: next } : w)),
        }));
        setProofViewer((prev) => (prev ? { ...prev, proof: next } : null));
      },
      onRemove: () => {
        commitState(
          (prev) => ({
            ...prev,
            wastage: prev.wastage.map((w) =>
              w.id === entry.id ? { ...w, proof: undefined } : w
            ),
          }),
          'Proof file removed'
        );
      },
    });
  };

  const handleSaveAllData = useCallback(async () => {
    if (!state || isSaving) return;
    setIsSaving(true);
    try {
      if (cloudDebounceRef.current) {
        window.clearTimeout(cloudDebounceRef.current);
        cloudDebounceRef.current = null;
      }
      const stamped: LedgerState = {
        ...state,
        updatedAt: new Date().toISOString(),
      };
      let localSaved = false;
      let localError: unknown = null;
      try {
        await saveLedgerState(stamped);
        localSaved = true;
      } catch (err) {
        if (err instanceof Error && err.message === 'Authentication required') {
          throw err;
        }
        localError = err;
      }
      setState(stamped);

      const activeUser = cloudUserRef.current;
      if (activeUser && activeUser.emailVerified && !cloudConflictRef.current) {
        try {
          const res = await saveCloudLedger(activeUser.uid, stamped, {
            autoSync: cloudAutoSyncRef.current,
          });
          setCloudMeta(res.meta);
          if (localSaved) {
            showToast(
              res.skippedNoChanges
                ? 'All data saved & already up to date in Cloud'
                : 'All data saved locally & to Cloud'
            );
          } else {
            showToast('Saved to Cloud (local server backup unavailable)');
          }
        } catch (cloudErr) {
          if (localSaved) {
            showToast(`Saved locally · ${formatCloudErrorMessage(cloudErr)}`);
          } else {
            throw cloudErr;
          }
        }
      } else if (localSaved) {
        showToast('Saved locally · Connect Cloud Save so data survives rebuilds');
      } else {
        throw localError || new Error('Failed to save ledger to server');
      }

      setJustSaved(true);
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = window.setTimeout(() => setJustSaved(false), 2400);
    } catch (err) {
      const msg = formatCloudErrorMessage(err);
      if (msg !== 'Authentication required') {
        showToast(msg);
      }
    } finally {
      setIsSaving(false);
    }
  }, [state, isSaving, showToast]);

  const handleCloudSignIn = useCallback(async () => {
    setCloudBusy(true);
    setCloudGateError(null);
    setCloudUnauthorized(false);
    explicitSignInRef.current = true;
    try {
      const user = await signInWithGoogleCloud();
      reconciledUidRef.current = null;
      setCloudUser(user);
      setAuthBootstrapAttempt((prev) => prev + 1);
    } catch (err) {
      explicitSignInRef.current = false;
      const msg = formatCloudErrorMessage(err);
      setCloudGateError(msg);
      showToast(msg);
      setCloudBusy(false);
    }
  }, [showToast]);

  const handleCloudRetryRestore = useCallback(async () => {
    const user = cloudUserRef.current;
    if (!user) return;
    setCloudGateError(null);
    setCloudUnauthorized(false);
    explicitSignInRef.current = true;
    reconciledUidRef.current = null;
    setCloudAuthorizedUid(null);
    setAuthBootstrapAttempt((prev) => prev + 1);
  }, []);

  const handleCloudSignOut = useCallback(async () => {
    setCloudBusy(true);
    setCloudGateError(null);
    try {
      await signOutGoogleCloud();
      resetActiveSessionUi();
      setCloudUnauthorized(false);
      showToast('Signed out');
    } catch (err) {
      const msg = formatCloudErrorMessage(err);
      setCloudGateError(msg);
      showToast(msg);
    } finally {
      setCloudBusy(false);
    }
  }, [resetActiveSessionUi, showToast]);

  const handleCloudSaveNow = useCallback(async () => {
    const user = cloudUserRef.current;
    const current = stateRef.current;
    if (!user || !current) return;
    setCloudBusy(true);
    try {
      if (cloudDebounceRef.current) {
        window.clearTimeout(cloudDebounceRef.current);
        cloudDebounceRef.current = null;
      }
      const stamped: LedgerState = {
        ...current,
        updatedAt: new Date().toISOString(),
      };
      let localSaved = false;
      try {
        await saveLedgerState(stamped);
        localSaved = true;
      } catch (localErr) {
        if (localErr instanceof Error && localErr.message === 'Authentication required') {
          throw localErr;
        }
      }
      const res = await saveCloudLedger(user.uid, stamped, {
        autoSync: cloudAutoSyncRef.current,
        forceFull: true,
      });
      setState(stamped);
      setCloudMeta(res.meta);
      setCloudConflict(null);
      showToast(
        localSaved
          ? 'All ledger data saved permanently to Cloud'
          : 'Saved to Cloud (local server backup unavailable)'
      );
    } catch (err) {
      const msg = formatCloudErrorMessage(err);
      if (msg !== 'Authentication required') {
        showToast(msg);
      }
    } finally {
      setCloudBusy(false);
    }
  }, [showToast]);

  const handleCloudRestoreNow = useCallback(async () => {
    const user = cloudUserRef.current;
    if (!user) return;
    setCloudBusy(true);
    try {
      if (cloudDebounceRef.current) {
        window.clearTimeout(cloudDebounceRef.current);
        cloudDebounceRef.current = null;
      }
      clearCloudSyncCache();
      const loaded = await loadCloudLedger(user.uid);
      if (!loaded) {
        showToast('No saved cloud ledger found for this account');
        return;
      }
      try {
        await saveLedgerState(loaded.state);
      } catch (localErr) {
        if (localErr instanceof Error && localErr.message === 'Authentication required') {
          throw localErr;
        }
      }
      setState(loaded.state);
      setCloudMeta(loaded.meta);
      setCloudAutoSync(loaded.meta.autoSync);
      setCloudConflict(null);
      setShowCloudModal(false);
      syncKarachiClock(false);
      showToast('Restored ledger data from Cloud');
    } catch (err) {
      const msg = formatCloudErrorMessage(err);
      if (msg !== 'Authentication required') {
        showToast(msg);
      }
    } finally {
      setCloudBusy(false);
    }
  }, [showToast, syncKarachiClock]);

  const handleToggleCloudAutoSync = useCallback(
    async (next: boolean) => {
      setCloudAutoSync(next);
      const user = cloudUserRef.current;
      if (!user || !cloudMeta) {
        showToast(next ? 'Auto-save to Cloud enabled' : 'Auto-save to Cloud paused');
        return;
      }
      try {
        await updateCloudAutoSync(user.uid, next);
        setCloudMeta((prev) => (prev ? { ...prev, autoSync: next } : prev));
        showToast(next ? 'Auto-save to Cloud enabled' : 'Auto-save to Cloud paused');
      } catch (err) {
        showToast(formatCloudErrorMessage(err));
      }
    },
    [cloudMeta, showToast]
  );

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) window.clearTimeout(savedTimerRef.current);
      if (cloudDebounceRef.current) window.clearTimeout(cloudDebounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (!cloudUser || cloudSyncedUid !== cloudUser.uid || !state) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSaveAllData();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cloudUser, cloudSyncedUid, state, handleSaveAllData]);

  const handleExportBackup = useCallback(() => {
    if (!state) return;
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gulf-lahore-ledger-backup-${workingDate}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Backup JSON exported');
  }, [state, workingDate, showToast]);

  const handleImportBackupFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseLedgerBackup(text);
        setConfirmDialog({
          title: 'Import Ledger Backup?',
          message: `Replace current ledger with "${file.name}" (${parsed.parties.length} parties, ${parsed.sales.length} bills, ${parsed.deposits.length} deposits, ${parsed.payments.length} receipts, ${parsed.expenses.length} expenses, ${parsed.karachiShipments.length} Karachi shipments)?`,
          confirmLabel: 'Import & Save',
          onConfirm: () => {
            setConfirmDialog(null);
            const stamped: LedgerState = {
              ...parsed,
              updatedAt: new Date().toISOString(),
            };
            void (async () => {
              try {
                let localSaved = false;
                let localError: unknown = null;
                try {
                  await saveLedgerState(stamped);
                  localSaved = true;
                } catch (localErr) {
                  if (localErr instanceof Error && localErr.message === 'Authentication required') {
                    throw localErr;
                  }
                  localError = localErr;
                }
                setState(stamped);
                const user = cloudUserRef.current;
                if (user && user.emailVerified && cloudAutoSyncRef.current) {
                  const res = await saveCloudLedger(user.uid, stamped, {
                    autoSync: cloudAutoSyncRef.current,
                    forceFull: true,
                  });
                  setCloudMeta(res.meta);
                  showToast(
                    localSaved
                      ? 'Ledger backup imported & saved to Cloud'
                      : 'Ledger backup imported & saved to Cloud (local server backup unavailable)'
                  );
                } else if (localSaved) {
                  showToast('Ledger backup imported and saved');
                } else {
                  throw localError || new Error('Failed to save imported ledger to server');
                }
              } catch (err) {
                const msg = formatCloudErrorMessage(err);
                if (msg !== 'Authentication required') {
                  showToast(msg);
                }
              }
            })();
          },
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Invalid backup file');
      }
    },
    [showToast]
  );

  const handleExecuteReset = (action: ResetAction) => {
    if (!state) return;
    setShowResetModal(false);
    setProofViewer(null);

    const collectAllProofs = (src: LedgerState): ProofAttachment[] => [
      ...src.deposits.map((d) => d.proof).filter((p): p is ProofAttachment => Boolean(p)),
      ...src.sales.map((s) => s.proof).filter((p): p is ProofAttachment => Boolean(p)),
      ...src.payments.map((p) => p.proof).filter((p): p is ProofAttachment => Boolean(p)),
      ...src.expenses.map((e) => e.proof).filter((p): p is ProofAttachment => Boolean(p)),
      ...src.wastage.map((w) => w.proof).filter((p): p is ProofAttachment => Boolean(p)),
    ];

    switch (action.scope) {
      case 'page-cash': {
        const proofs = state.deposits
          .map((d) => d.proof)
          .filter((p): p is ProofAttachment => Boolean(p));
        commitState(
          (prev) => ({
            ...prev,
            config: action.resetOpeningCash
              ? { ...prev.config, openingCashBalance: 0 }
              : prev.config,
            deposits: [],
          }),
          action.resetOpeningCash
            ? 'Cash Ledger deposits cleared & opening cash reset to 0'
            : 'All deposits & online transfers cleared'
        );
        proofs.forEach(cleanupProofFile);
        break;
      }
      case 'page-sales': {
        const proofs: ProofAttachment[] = [
          ...(action.clearBills
            ? state.sales.map((s) => s.proof).filter((p): p is ProofAttachment => Boolean(p))
            : []),
          ...(action.clearReceipts
            ? state.payments.map((p) => p.proof).filter((p): p is ProofAttachment => Boolean(p))
            : []),
        ];
        commitState(
          (prev) => ({
            ...prev,
            sales: action.clearBills ? [] : prev.sales,
            payments: action.clearReceipts ? [] : prev.payments,
          }),
          action.clearBills && action.clearReceipts
            ? 'All sale bills & debtor receipts cleared'
            : action.clearBills
              ? 'All sale bills cleared'
              : 'All debtor receipts cleared'
        );
        proofs.forEach(cleanupProofFile);
        break;
      }
      case 'page-parties': {
        commitState(
          (prev) => ({
            ...prev,
            parties: action.removeParties
              ? []
              : prev.parties.map((p) => ({ ...p, openingBalance: 0 })),
          }),
          action.removeParties
            ? 'All saved parties removed'
            : 'All party opening balances reset to PKR 0'
        );
        break;
      }
      case 'page-stock': {
        const proofs = state.wastage
          .map((w) => w.proof)
          .filter((p): p is ProofAttachment => Boolean(p));
        commitState(
          (prev) => ({
            ...prev,
            varieties: action.resetOpeningStock
              ? prev.varieties.map((v) => ({ ...v, openingStock: 0 }))
              : prev.varieties,
            purchases: [],
            wastage: [],
          }),
          action.resetOpeningStock
            ? 'Purchases, wastage & opening stock reset to 0'
            : 'All purchases & wastage entries cleared'
        );
        proofs.forEach(cleanupProofFile);
        break;
      }
      case 'page-karachi': {
        const linkedExpenseIds = new Set(
          (state.karachiShipments || [])
            .map((k) => k.linkedExpenseId)
            .filter((id): id is string => Boolean(id))
        );
        const proofs = state.expenses
          .filter((e) => linkedExpenseIds.has(e.id))
          .map((e) => e.proof)
          .filter((p): p is ProofAttachment => Boolean(p));
        commitState(
          (prev) => ({
            ...prev,
            karachiShipments: [],
            expenses: prev.expenses.filter((e) => !linkedExpenseIds.has(e.id)),
          }),
          'All Karachi shipments cleared & flower stems restored to stock'
        );
        proofs.forEach(cleanupProofFile);
        break;
      }
      case 'page-expenses': {
        const proofs = state.expenses
          .map((e) => e.proof)
          .filter((p): p is ProofAttachment => Boolean(p));
        commitState(
          (prev) => ({ ...prev, expenses: [] }),
          'All expense vouchers cleared'
        );
        proofs.forEach(cleanupProofFile);
        break;
      }
      case 'page-day': {
        const targetDate = action.date;
        const linkedFromDayShipments = new Set(
          (state.karachiShipments || [])
            .filter((k) => k.date === targetDate)
            .map((k) => k.linkedExpenseId)
            .filter((id): id is string => Boolean(id))
        );
        const proofs: ProofAttachment[] = [
          ...state.deposits
            .filter((d) => d.date === targetDate)
            .map((d) => d.proof)
            .filter((p): p is ProofAttachment => Boolean(p)),
          ...state.sales
            .filter((s) => s.date === targetDate)
            .map((s) => s.proof)
            .filter((p): p is ProofAttachment => Boolean(p)),
          ...state.payments
            .filter((p) => p.date === targetDate)
            .map((p) => p.proof)
            .filter((p): p is ProofAttachment => Boolean(p)),
          ...state.expenses
            .filter((e) => e.date === targetDate || linkedFromDayShipments.has(e.id))
            .map((e) => e.proof)
            .filter((p): p is ProofAttachment => Boolean(p)),
          ...state.wastage
            .filter((w) => w.date === targetDate)
            .map((w) => w.proof)
            .filter((p): p is ProofAttachment => Boolean(p)),
        ];
        commitState(
          (prev) => ({
            ...prev,
            deposits: prev.deposits.filter((d) => d.date !== targetDate),
            sales: prev.sales.filter((s) => s.date !== targetDate),
            payments: prev.payments.filter((p) => p.date !== targetDate),
            expenses: prev.expenses.filter(
              (e) => e.date !== targetDate && !linkedFromDayShipments.has(e.id)
            ),
            purchases: prev.purchases.filter((p) => p.date !== targetDate),
            wastage: prev.wastage.filter((w) => w.date !== targetDate),
            karachiShipments: (prev.karachiShipments || []).filter((k) => k.date !== targetDate),
          }),
          `Cleared all entries for ${formatDisplayDate(targetDate)}`
        );
        proofs.forEach(cleanupProofFile);
        break;
      }
      case 'all-zero': {
        const proofs = collectAllProofs(state);
        commitState(
          (prev) => ({
            ...prev,
            config: { ...prev.config, openingCashBalance: 0 },
            varieties: prev.varieties.map((v) => ({ ...v, openingStock: 0 })),
            parties: action.removeParties
              ? []
              : prev.parties.map((p) => ({ ...p, openingBalance: 0 })),
            sales: [],
            payments: [],
            deposits: [],
            expenses: [],
            purchases: [],
            wastage: [],
            karachiShipments: [],
          }),
          action.removeParties
            ? 'All pages & saved parties reset to zero'
            : 'All pages reset to zero (party names kept at PKR 0)'
        );
        proofs.forEach(cleanupProofFile);
        break;
      }
      case 'restore-seed': {
        const proofs = collectAllProofs(state);
        void resetToDecemberSeed()
          .then((fresh) => {
            const stamped: LedgerState = {
              ...fresh,
              updatedAt: new Date().toISOString(),
            };
            setState(stamped);
            scheduleCloudAutoSave(stamped);
            syncKarachiClock(false);
            proofs.forEach(cleanupProofFile);
            showToast('Restored December 2026 baseline ledger');
          })
          .catch(() => {
            showToast('Failed to restore baseline ledger');
          });
        break;
      }
    }
    setEditingSale(null);
    setEditingPayment(null);
    setEditingDeposit(null);
    setEditingExpense(null);
    setEditingPurchase(null);
  };

  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const nextPartySrNo = state
    ? state.parties
        .filter((p) => p.type === 'credit')
        .reduce((m, p) => Math.max(m, p.srNo), 100) + 1
    : 101;
  const showLoginGate =
    !cloudUser ||
    !cloudUser.emailVerified ||
    cloudUnauthorized ||
    cloudAuthorizedUid !== cloudUser.uid ||
    cloudSyncedUid !== cloudUser.uid ||
    !state;

  return (
    <AnimatePresence mode="wait" initial={false}>
      {!cloudAuthReady ? (
        <motion.div
          key="auth-boot"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-slate-950 text-slate-100"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_40%,rgba(16,185,129,0.12),transparent_65%)]"
          />
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex flex-col items-center text-center"
          >
            <div className="mb-4 flex h-13 w-13 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400 shadow-lg shadow-emerald-950/25">
              <BrandMark className="h-6 w-6" />
            </div>
            <p className="font-display text-lg font-bold tracking-[-0.015em] text-white">
              Gulf International Traders
            </p>
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
              <span>Verifying Google session...</span>
            </div>
          </motion.div>
        </motion.div>
      ) : showLoginGate ? (
        <motion.div
          key="auth-gate"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
          <CloudLoginGate
            user={cloudUser}
            busy={cloudBusy}
            syncing={Boolean(
              cloudUser && cloudUser.emailVerified && !cloudUnauthorized && !cloudGateError
            )}
            unauthorized={cloudUnauthorized}
            error={cloudGateError}
            onSignIn={handleCloudSignIn}
            onRetryRestore={handleCloudRetryRestore}
            onSignOutCloud={handleCloudSignOut}
          />
        </motion.div>
      ) : (
        <motion.div
          key="auth-workspace"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="flex min-h-dvh bg-slate-950 text-slate-100"
        >
          {/* Mobile Sidebar Backdrop */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                onClick={() => setMobileMenuOpen(false)}
                className="fixed inset-0 z-30 bg-slate-950/75 backdrop-blur-[1px] lg:hidden"
              />
            )}
          </AnimatePresence>

      {/* Left Sidebar Rail */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 flex h-dvh w-[min(17.5rem,84vw)] flex-col overflow-hidden border-r border-slate-800 bg-slate-900 text-slate-100 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:sticky lg:top-0 lg:h-screen lg:w-[260px] lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-15 shrink-0 items-center justify-between gap-2.5 border-b border-slate-800 px-4 sm:h-16 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
              <BrandMark className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-bold tracking-[-0.015em] text-white">
                {state.config.companyName}
              </p>
              <p className="truncate text-[11px] font-medium text-slate-400">
                {state.config.branchName}
              </p>
            </div>
          </div>
          <button
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4">
          <p className="mb-2 px-3 text-[11px] font-medium text-slate-500">Workspace</p>
          <div className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13px] transition whitespace-nowrap ${
                    active
                      ? 'font-semibold text-emerald-300'
                      : 'font-medium text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="sidebar-active-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 36, mass: 0.7 }}
                      className="pointer-events-none absolute inset-0 rounded-xl border border-emerald-500/25 bg-emerald-500/12 shadow-xs"
                    />
                  )}
                  <Icon
                    className={`relative z-10 h-4 w-4 shrink-0 transition ${
                      active ? 'text-emerald-400' : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  />
                  <span className="relative z-10 truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <div className="shrink-0 space-y-2 border-t border-slate-800 p-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:p-4">
          <button
            type="button"
            onClick={() => void handleSaveAllData()}
            disabled={isSaving}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 active:scale-[0.99] disabled:opacity-60"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : justSaved ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>
              {isSaving ? 'Saving All Data...' : justSaved ? 'All Data Saved' : 'Save All Data'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowCloudModal(true)}
            className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
              cloudUser
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
            }`}
          >
            <Cloud className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {cloudUser ? 'Cloud Save & Restore' : 'Connect Cloud Save'}
            </span>
          </button>

          <input
            ref={backupInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportBackupFile(e)}
            className="hidden"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={handleExportBackup}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>Export JSON</span>
            </button>
            <button
              onClick={() => backupInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>Import JSON</span>
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() =>
                setConfirmDialog({
                  title: 'Restore December 2026 Baseline?',
                  message:
                    'This will reset all saved changes back to the original December 1–3, 2026 ledger figures from your PDF.',
                  confirmLabel: 'Restore Seed Data',
                  onConfirm: () => {
                    setConfirmDialog(null);
                    void resetToDecemberSeed()
                      .then((fresh) => {
                        const stamped: LedgerState = {
                          ...fresh,
                          updatedAt: new Date().toISOString(),
                        };
                        setState(stamped);
                        scheduleCloudAutoSave(stamped);
                        showToast('Restored December 2026 baseline ledger');
                      })
                      .catch(() => {
                        showToast('Failed to restore baseline ledger');
                      });
                  },
                })
              }
              title="Reset to December 2026 baseline data"
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Baseline</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCloudSignOut()}
              disabled={cloudBusy}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-800 px-2.5 py-2 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-60"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-20 flex h-15 items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 backdrop-blur-xl sm:h-16 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-700 text-slate-300 transition hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm font-bold leading-tight tracking-[-0.02em] text-white sm:text-lg">
                {activeNavItem.label}
              </h1>
              <p className="truncate text-[11px] font-medium text-slate-400 sm:hidden">
                {formatDisplayDate(workingDate)} · PKT
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <div className="hidden items-center gap-1.5 sm:flex">
              <input
                type="date"
                value={workingDate}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!next) return;
                  const todayKhi = getKarachiTodayIso();
                  setKarachiToday(todayKhi);
                  userPinnedDateRef.current = next !== todayKhi;
                  setWorkingDate(next);
                }}
                title="Default entry date (synced with Karachi time · PKT)"
                className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 tabular-nums transition focus:border-emerald-500 focus:outline-none"
              />
              {workingDate !== karachiToday && (
                <button
                  type="button"
                  onClick={() => syncKarachiClock(true)}
                  title={`Sync date to today in Karachi (${formatDisplayDate(karachiToday)})`}
                  className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 transition hover:bg-emerald-500/20 whitespace-nowrap"
                >
                  Today
                </button>
              )}
            </div>
            <div
              role="group"
              aria-label="Color theme"
              className="inline-flex h-9 shrink-0 items-center rounded-xl border border-slate-700 bg-slate-950 p-0.5 sm:h-auto"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={theme === 'light'}
                aria-label="Light theme"
                title="Switch to Light theme"
                className={`relative inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition sm:px-2.5 ${
                  theme === 'light'
                    ? 'text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {theme === 'light' && (
                  <motion.span
                    layoutId="header-theme-pill"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
                  />
                )}
                <Sun className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10 hidden lg:inline">Light</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={theme === 'dark'}
                aria-label="Dark theme"
                title="Switch to Dark theme"
                className={`relative inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11px] font-semibold transition sm:px-2.5 ${
                  theme === 'dark'
                    ? 'text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {theme === 'dark' && (
                  <motion.span
                    layoutId="header-theme-pill"
                    transition={{ type: 'spring', stiffness: 500, damping: 36 }}
                    className="pointer-events-none absolute inset-0 rounded-lg bg-emerald-600 shadow-xs"
                  />
                )}
                <Moon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10 hidden lg:inline">Dark</span>
              </button>
            </div>
            <button
              onClick={() => void handleSaveAllData()}
              disabled={isSaving}
              title="Save all data"
              aria-label="Save all data"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-60 sm:hidden"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : justSaved ? (
                <Check className="h-4 w-4" />
              ) : (
                <Save className="h-4 w-4" />
              )}
            </button>
            <button
              onClick={() => setShowResetModal(true)}
              title={`Reset ${activeNavItem.label} or reset all pages`}
              aria-label="Reset ledger options"
              className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 whitespace-nowrap shrink-0 sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5 text-rose-400" />
              <span className="hidden md:inline">Reset All</span>
            </button>
            <button
              onClick={() => printHandlerRef.current?.()}
              title="Print current report"
              aria-label="Print report"
              className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-100 transition hover:bg-slate-700 whitespace-nowrap shrink-0 sm:h-auto sm:w-auto sm:px-3 sm:py-1.5"
            >
              <Printer className="h-3.5 w-3.5 text-slate-300" />
              <span className="hidden md:inline">Print Report</span>
            </button>
            <button
              onClick={() => {
                syncKarachiClock(false);
                setShowNewSale(true);
              }}
              className="hidden items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 active:scale-[0.98] whitespace-nowrap shrink-0 sm:inline-flex"
            >
              <Plus className="h-3.5 w-3.5" />
              New Sale Bill
            </button>
          </div>
        </header>

        {/* Active View Canvas */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-3.5 pb-[calc(env(safe-area-inset-bottom)+5.75rem)] sm:p-6 sm:pb-24">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
          {activeTab === 'overview' && (
            <OverviewView
              state={state}
              onNavigate={(tab) => {
                if (tab === 'karachi') {
                  setActiveTab('stock');
                  setStockSubTab('KARACHI');
                } else {
                  if (tab === 'stock') setStockSubTab('STOCK');
                  if (tab === 'reports') setReportsSubTab('DAILY');
                  setActiveTab(tab);
                }
              }}
              onOpenNewSale={() => setShowNewSale(true)}
              onOpenReceivePayment={() => setPaymentModalPartyId('')}
              onOpenNewDeposit={() => setShowNewDeposit(true)}
              onOpenNewExpense={() => setShowNewExpense(true)}
              onOpenNewKarachiShipment={() => setKarachiModalVarietyId('')}
              onPrintReport={openPrintReport}
              registerPrintHandler={registerPrintHandler}
            />
          )}

          {activeTab === 'cash' && (
            <CashLedgerView
              state={state}
              onOpenNewDeposit={() => setShowNewDeposit(true)}
              onEditDeposit={(deposit) => setEditingDeposit(deposit)}
              onDeleteDeposit={(id) =>
                setConfirmDialog({
                  title: 'Delete Deposit Slip?',
                  message: 'This deposit tranche will be removed from the Cash Ledger.',
                  confirmLabel: 'Delete Deposit',
                  onConfirm: () => {
                    const target = state.deposits.find((d) => d.id === id);
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        deposits: prev.deposits.filter((d) => d.id !== id),
                      }),
                      'Deposit entry deleted'
                    );
                    cleanupProofFile(target?.proof);
                  },
                })
              }
              onUpdateOpeningCash={(amount) =>
                commitState(
                  (prev) => ({
                    ...prev,
                    config: { ...prev.config, openingCashBalance: amount },
                  }),
                  `Opening cash balance updated to PKR ${formatPKR(amount)}`
                )
              }
              onViewDepositProof={viewDepositProof}
              onAttachDepositProof={attachDepositProof}
              onPrintReport={openPrintReport}
              registerPrintHandler={registerPrintHandler}
            />
          )}

          {activeTab === 'sales' && (
            <SalesRegisterView
              state={state}
              onOpenNewSale={() => setShowNewSale(true)}
              onOpenReceivePayment={(partyId) => setPaymentModalPartyId(partyId ?? '')}
              onEditSale={(sale) => setEditingSale(sale)}
              onEditPayment={(payment) => setEditingPayment(payment)}
              onDeleteSale={(id) =>
                setConfirmDialog({
                  title: 'Delete Sale Invoice?',
                  message:
                    'Removing this bill will restore its sold flower stems to stock and update party/cash balances.',
                  confirmLabel: 'Delete Bill',
                  onConfirm: () => {
                    const target = state.sales.find((s) => s.id === id);
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        sales: prev.sales.filter((s) => s.id !== id),
                      }),
                      'Sale invoice removed'
                    );
                    cleanupProofFile(target?.proof);
                  },
                })
              }
              onDeletePayment={(payment: PartyPayment) => {
                const partyName =
                  payment.partyId === 'unallocated_sync'
                    ? 'Unallocated Debtor Receipt'
                    : state.parties.find((p) => p.id === payment.partyId)?.name || payment.partyId;
                setConfirmDialog({
                  title: 'Delete Debtor Receipt?',
                  message: `Removing PKR ${formatNumber(payment.amount)} received from ${partyName} will add it back to the party balance and update Daily Cash In Hand.`,
                  confirmLabel: 'Delete Receipt',
                  onConfirm: () => {
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        payments: prev.payments.filter((p) => p.id !== payment.id),
                      }),
                      'Debtor receipt removed'
                    );
                    cleanupProofFile(payment.proof);
                  },
                });
              }}
              onMoveToKarachi={(sale: SaleRecord) => {
                const shipment = buildKarachiShipmentFromSale(
                  sale,
                  state.varieties,
                  `khi_moved_${Date.now()}`
                );
                const totalStems = shipment.lines.reduce((s, l) => s + l.units, 0);
                if (totalStems === 0) return;
                setConfirmDialog({
                  title: `Move Bill #${sale.billNo} to Karachi Shipments?`,
                  message: `This moves ${formatNumber(totalStems)} flower stems out of Sales Ledger into Shipments to Karachi (${shipment.referenceNo}). Stock remains deducted once under "Sent to Karachi" and party/cash sales totals are adjusted automatically.`,
                  confirmLabel: 'Move to Karachi',
                  onConfirm: () => {
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        sales: prev.sales.filter((s) => s.id !== sale.id),
                        karachiShipments: [...(prev.karachiShipments || []), shipment],
                      }),
                      `Moved Bill #${sale.billNo} to Shipments to Karachi (${shipment.referenceNo})`
                    );
                    cleanupProofFile(sale.proof);
                  },
                });
              }}
              onViewSaleProof={viewSaleProof}
              onAttachSaleProof={attachSaleProof}
              onViewPaymentProof={viewPaymentProof}
              onAttachPaymentProof={attachPaymentProof}
              onPrintReport={openPrintReport}
              registerPrintHandler={registerPrintHandler}
            />
          )}

          {activeTab === 'parties' && (
            <PartiesView
              state={state}
              onOpenAddParty={() => setShowAddParty(true)}
              onOpenReceivePayment={(partyId) => setPaymentModalPartyId(partyId ?? '')}
              onEditSale={(sale) => setEditingSale(sale)}
              onEditPayment={(payment) => setEditingPayment(payment)}
              onViewPaymentProof={viewPaymentProof}
              onAttachPaymentProof={attachPaymentProof}
              onViewSaleProof={viewSaleProof}
              onAttachSaleProof={attachSaleProof}
              onPrintReport={openPrintReport}
              registerPrintHandler={registerPrintHandler}
            />
          )}

          {activeTab === 'stock' && (
            <StockPurchasesView
              state={state}
              workingDate={workingDate}
              subTab={stockSubTab}
              onChangeSubTab={setStockSubTab}
              onOpenNewPurchase={() => setShowNewPurchase(true)}
              onOpenLogWastage={() => setShowLogWastage(true)}
              onOpenSendKarachi={(varietyId) => setKarachiModalVarietyId(varietyId ?? '')}
              onEditPurchase={(purchase) => setEditingPurchase(purchase)}
              onDeletePurchase={(id) =>
                setConfirmDialog({
                  title: 'Delete AWB Purchase?',
                  message: 'Removing this shipment will deduct its stems from stock reconciliation.',
                  confirmLabel: 'Delete Purchase',
                  onConfirm: () => {
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        purchases: prev.purchases.filter((p) => p.id !== id),
                      }),
                      'Purchase shipment removed'
                    );
                  },
                })
              }
              onEditWastage={(entry) => setEditingWastage(entry)}
              onDeleteWastage={(id) =>
                setConfirmDialog({
                  title: 'Remove Wastage Entry?',
                  message: 'This will restore those stems back into chiller stock.',
                  confirmLabel: 'Remove Entry',
                  onConfirm: () => {
                    const target = state.wastage.find((w) => w.id === id);
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        wastage: prev.wastage.filter((w) => w.id !== id),
                      }),
                      'Wastage entry removed'
                    );
                    if (target?.proof) cleanupProofFile(target.proof);
                  },
                })
              }
              onDeleteKarachiShipment={(shipment: KarachiShipment) =>
                setConfirmDialog({
                  title: `Delete Karachi Shipment ${shipment.referenceNo}?`,
                  message: shipment.linkedExpenseId
                    ? 'Removing this shipment will restore all dispatched flower stems back to your Lahore chiller stock and remove its linked Cargo Bill expense.'
                    : 'Removing this shipment will restore all dispatched flower stems back to your Lahore chiller stock.',
                  confirmLabel: 'Delete & Restore Stock',
                  onConfirm: () => {
                    const linkedExp = shipment.linkedExpenseId
                      ? state.expenses.find((e) => e.id === shipment.linkedExpenseId)
                      : undefined;
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        karachiShipments: (prev.karachiShipments || []).filter(
                          (k) => k.id !== shipment.id
                        ),
                        expenses: shipment.linkedExpenseId
                          ? prev.expenses.filter((e) => e.id !== shipment.linkedExpenseId)
                          : prev.expenses,
                      }),
                      `Removed shipment ${shipment.referenceNo} and restored stock`
                    );
                    cleanupProofFile(linkedExp?.proof);
                  },
                })
              }
              onAttachWastageProof={attachWastageProof}
              onViewWastageProof={viewWastageProof}
              onUpdateOpeningStock={(varietyId, openingStock) =>
                commitState(
                  (prev) => ({
                    ...prev,
                    varieties: prev.varieties.map((v) =>
                      v.id === varietyId ? { ...v, openingStock } : v
                    ),
                  }),
                  'Opening stock updated'
                )
              }
              onPrintReport={openPrintReport}
              registerPrintHandler={registerPrintHandler}
              onNotify={showToast}
            />
          )}

          {activeTab === 'expenses' && (
            <ExpensesView
              state={state}
              onOpenAddExpense={() => setShowNewExpense(true)}
              onEditExpense={(expense) => setEditingExpense(expense)}
              onDeleteExpense={(id) =>
                setConfirmDialog({
                  title: 'Delete Expense Voucher?',
                  message: 'Removing this expense will add its amount back to Cash In Hand.',
                  confirmLabel: 'Delete Expense',
                  onConfirm: () => {
                    const target = state.expenses.find((e) => e.id === id);
                    setConfirmDialog(null);
                    commitState(
                      (prev) => ({
                        ...prev,
                        expenses: prev.expenses.filter((e) => e.id !== id),
                      }),
                      'Expense voucher removed'
                    );
                    cleanupProofFile(target?.proof);
                  },
                })
              }
              onViewExpenseProof={viewExpenseProof}
              onAttachExpenseProof={attachExpenseProof}
              onPrintReport={openPrintReport}
              registerPrintHandler={registerPrintHandler}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsHubView
              state={state}
              defaultDate={workingDate}
              subTab={reportsSubTab}
              onChangeSubTab={setReportsSubTab}
              onApplyImport={(nextState, summary: CsvImportSummary) => {
                commitState(
                  () => nextState,
                  `Imported CSV (${summary.depositsImported} deposits, ${summary.cashSalesImported} cash sales, ${summary.debitEntriesImported} debit entries)`
                );
              }}
              onExportJsonBackup={handleExportBackup}
              onPrintReport={openPrintReport}
              registerPrintHandler={registerPrintHandler}
              onNotify={showToast}
            />
          )}
          </motion.div>
        </main>
      </div>

      {/* Modals */}
      <AnimatePresence>
        {showNewSale && (
          <motion.div
            key="modal-new-sale"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewSaleModal
              state={state}
              defaultDate={workingDate}
              onClose={() => setShowNewSale(false)}
              onSave={(sale: SaleRecord) => {
                if (isKarachiBillSale(sale, state.parties)) {
                  const shipment = buildKarachiShipmentFromSale(
                    sale,
                    state.varieties,
                    `khi_${Date.now()}`
                  );
                  if (shipment.lines.length > 0) {
                    commitState(
                      (prev) => ({
                        ...prev,
                        karachiShipments: [...(prev.karachiShipments || []), shipment],
                      }),
                      `Routed Bill #${sale.billNo} to Shipments to Karachi (${shipment.referenceNo})`
                    );
                    cleanupProofFile(sale.proof);
                    return;
                  }
                }
                commitState(
                  (prev) => ({ ...prev, sales: [...prev.sales, sale] }),
                  `Saved Bill #${sale.billNo}`
                );
              }}
            />
          </motion.div>
        )}

        {editingSale && (
          <motion.div
            key={`modal-edit-sale-${editingSale.id}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewSaleModal
              key={editingSale.id}
              state={state}
              defaultDate={editingSale.date}
              initialSale={editingSale}
              onClose={() => setEditingSale(null)}
              onSave={(updated: SaleRecord) => {
                const previousProof = editingSale.proof;
                if (isKarachiBillSale(updated, state.parties)) {
                  const shipment = buildKarachiShipmentFromSale(
                    updated,
                    state.varieties,
                    `khi_${Date.now()}`
                  );
                  if (shipment.lines.length > 0) {
                    commitState(
                      (prev) => ({
                        ...prev,
                        sales: prev.sales.filter((s) => s.id !== updated.id),
                        karachiShipments: [...(prev.karachiShipments || []), shipment],
                      }),
                      `Moved Bill #${updated.billNo} to Shipments to Karachi (${shipment.referenceNo})`
                    );
                    cleanupProofFile(previousProof);
                    if (updated.proof && updated.proof.id !== previousProof?.id) {
                      cleanupProofFile(updated.proof);
                    }
                    return;
                  }
                }
                commitState(
                  (prev) => ({
                    ...prev,
                    sales: prev.sales.map((s) => (s.id === updated.id ? updated : s)),
                  }),
                  `Updated Bill #${updated.billNo}`
                );
                if (previousProof && previousProof.id !== updated.proof?.id) {
                  cleanupProofFile(previousProof);
                }
              }}
            />
          </motion.div>
        )}

        {paymentModalPartyId !== null && (
          <motion.div
            key="modal-receive-payment"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <ReceivePaymentModal
              state={state}
              defaultDate={workingDate}
              initialPartyId={paymentModalPartyId || undefined}
              onClose={() => setPaymentModalPartyId(null)}
              onSave={(payment: PartyPayment) =>
                commitState(
                  (prev) => ({ ...prev, payments: [...prev.payments, payment] }),
                  'Debtor receipt recorded'
                )
              }
            />
          </motion.div>
        )}

        {editingPayment && (
          <motion.div
            key={`modal-edit-payment-${editingPayment.id}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <ReceivePaymentModal
              key={editingPayment.id}
              state={state}
              defaultDate={editingPayment.date}
              initialPayment={editingPayment}
              onClose={() => setEditingPayment(null)}
              onSave={(updated: PartyPayment) => {
                const previousProof = editingPayment.proof;
                commitState(
                  (prev) => ({
                    ...prev,
                    payments: prev.payments.map((p) => (p.id === updated.id ? updated : p)),
                  }),
                  'Debtor receipt updated'
                );
                if (previousProof && previousProof.id !== updated.proof?.id) {
                  cleanupProofFile(previousProof);
                }
              }}
            />
          </motion.div>
        )}

        {showNewDeposit && (
          <motion.div
            key="modal-new-deposit"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewDepositModal
              defaultDate={workingDate}
              onClose={() => setShowNewDeposit(false)}
              onSave={(deposit: DepositEntry) =>
                commitState(
                  (prev) => ({ ...prev, deposits: [...prev.deposits, deposit] }),
                  `Logged ${deposit.channel} deposit`
                )
              }
            />
          </motion.div>
        )}

        {editingDeposit && (
          <motion.div
            key={`modal-edit-deposit-${editingDeposit.id}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewDepositModal
              key={editingDeposit.id}
              defaultDate={editingDeposit.date}
              initialDeposit={editingDeposit}
              onClose={() => setEditingDeposit(null)}
              onSave={(updated: DepositEntry) => {
                const previousProof = editingDeposit.proof;
                commitState(
                  (prev) => ({
                    ...prev,
                    deposits: prev.deposits.map((d) => (d.id === updated.id ? updated : d)),
                  }),
                  'Deposit entry updated'
                );
                if (previousProof && previousProof.id !== updated.proof?.id) {
                  cleanupProofFile(previousProof);
                }
              }}
            />
          </motion.div>
        )}

        {showNewExpense && (
          <motion.div
            key="modal-new-expense"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewExpenseModal
              categories={state.config.expenseCategories}
              defaultDate={workingDate}
              onClose={() => setShowNewExpense(false)}
              onSave={(expense: ExpenseEntry) =>
                commitState(
                  (prev) => ({ ...prev, expenses: [...prev.expenses, expense] }),
                  `Recorded expense: ${expense.category}`
                )
              }
            />
          </motion.div>
        )}

        {editingExpense && (
          <motion.div
            key={`modal-edit-expense-${editingExpense.id}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewExpenseModal
              key={editingExpense.id}
              categories={state.config.expenseCategories}
              defaultDate={editingExpense.date}
              initialExpense={editingExpense}
              onClose={() => setEditingExpense(null)}
              onSave={(updated: ExpenseEntry) => {
                const previousProof = editingExpense.proof;
                commitState(
                  (prev) => ({
                    ...prev,
                    expenses: prev.expenses.map((e) => (e.id === updated.id ? updated : e)),
                  }),
                  'Expense voucher updated'
                );
                if (previousProof && previousProof.id !== updated.proof?.id) {
                  cleanupProofFile(previousProof);
                }
              }}
            />
          </motion.div>
        )}

        {showNewPurchase && (
          <motion.div
            key="modal-new-purchase"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewPurchaseModal
              state={state}
              defaultDate={workingDate}
              onClose={() => setShowNewPurchase(false)}
              onSave={(purchase: PurchaseRecord) =>
                commitState(
                  (prev) => ({ ...prev, purchases: [...prev.purchases, purchase] }),
                  `Logged AWB #${purchase.awbNo}`
                )
              }
            />
          </motion.div>
        )}

        {editingPurchase && (
          <motion.div
            key={`modal-edit-purchase-${editingPurchase.id}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewPurchaseModal
              key={editingPurchase.id}
              state={state}
              defaultDate={editingPurchase.date}
              initialPurchase={editingPurchase}
              onClose={() => setEditingPurchase(null)}
              onSave={(updated: PurchaseRecord) =>
                commitState(
                  (prev) => ({
                    ...prev,
                    purchases: prev.purchases.map((p) => (p.id === updated.id ? updated : p)),
                  }),
                  `Updated AWB #${updated.awbNo}`
                )
              }
            />
          </motion.div>
        )}

        {showLogWastage && (
          <motion.div
            key="modal-new-wastage"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewWastageModal
              state={state}
              defaultDate={workingDate}
              onClose={() => setShowLogWastage(false)}
              onSave={(entry: WastageEntry) =>
                commitState(
                  (prev) => ({ ...prev, wastage: [...prev.wastage, entry] }),
                  'Wastage stems deducted from stock'
                )
              }
            />
          </motion.div>
        )}

        {editingWastage && (
          <motion.div
            key={`modal-edit-wastage-${editingWastage.id}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewWastageModal
              key={editingWastage.id}
              state={state}
              defaultDate={editingWastage.date}
              initialEntry={editingWastage}
              onClose={() => setEditingWastage(null)}
              onSave={(updated: WastageEntry) => {
                const oldProof = editingWastage.proof;
                commitState(
                  (prev) => ({
                    ...prev,
                    wastage: prev.wastage.map((w) => (w.id === updated.id ? updated : w)),
                  }),
                  'Wastage entry updated'
                );
                if (oldProof && oldProof.id !== updated.proof?.id) {
                  cleanupProofFile(oldProof);
                }
              }}
            />
          </motion.div>
        )}

        {karachiModalVarietyId !== null && (
          <motion.div
            key="modal-karachi-shipment"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <NewKarachiShipmentModal
              state={state}
              defaultDate={workingDate}
              initialVarietyId={karachiModalVarietyId || undefined}
              onClose={() => setKarachiModalVarietyId(null)}
              onSave={(shipment: KarachiShipment, logFreightAsExpense: boolean) =>
                commitState(
                  (prev) => ({
                    ...prev,
                    karachiShipments: [...(prev.karachiShipments || []), shipment],
                    expenses:
                      logFreightAsExpense && shipment.freightCost && shipment.linkedExpenseId
                        ? [
                            ...prev.expenses,
                            {
                              id: shipment.linkedExpenseId,
                              date: shipment.date,
                              category: 'Cargo Bill',
                              description: `Karachi shipment ${shipment.referenceNo} (${shipment.transportMode})`,
                              amount: shipment.freightCost,
                            },
                          ]
                        : prev.expenses,
                  }),
                  `Dispatched ${shipment.referenceNo} to Karachi · Stock updated`
                )
              }
            />
          </motion.div>
        )}

        {showAddParty && (
          <motion.div
            key="modal-add-party"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <AddPartyModal
              nextSrNo={nextPartySrNo}
              onClose={() => setShowAddParty(false)}
              onSave={(party: Party) =>
                commitState(
                  (prev) => ({ ...prev, parties: [...prev.parties, party] }),
                  `Added party: ${party.name}`
                )
              }
            />
          </motion.div>
        )}

        {showResetModal && (
          <motion.div
            key="modal-reset-ledger"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <ResetLedgerModal
              activeTab={
                activeTab === 'stock' && stockSubTab === 'KARACHI'
                  ? 'karachi'
                  : activeTab === 'stock' && stockSubTab === 'CALCULATOR'
                    ? 'stock_calculator'
                    : activeTab === 'reports' && reportsSubTab === 'MONTHLY'
                      ? 'monthly'
                      : activeTab === 'reports' && reportsSubTab === 'PRINT'
                        ? 'print'
                        : activeTab
              }
              activeTabLabel={
                activeTab === 'stock' && stockSubTab === 'KARACHI'
                  ? 'Shipments to Karachi'
                  : activeTab === 'stock' && stockSubTab === 'CALCULATOR'
                    ? 'Stock Calculator'
                    : activeTab === 'reports' && reportsSubTab === 'MONTHLY'
                      ? 'Monthly Report'
                      : activeTab === 'reports' && reportsSubTab === 'PRINT'
                        ? 'Print Reports'
                        : activeTab === 'reports'
                          ? 'Daily Report & CSV'
                          : activeNavItem.label
              }
              state={state}
              defaultDate={workingDate}
              onExportBackup={handleExportBackup}
              onClose={() => setShowResetModal(false)}
              onExecute={handleExecuteReset}
            />
          </motion.div>
        )}

        {showCloudModal && (
          <motion.div
            key="modal-cloud-save"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <CloudSaveModal
              user={cloudUser}
              cloudMeta={cloudMeta}
              localState={state}
              autoSync={cloudAutoSync}
              isBusy={cloudBusy}
              conflict={cloudConflict}
              onSignIn={handleCloudSignIn}
              onSignOut={handleCloudSignOut}
              onSaveToCloud={handleCloudSaveNow}
              onRestoreFromCloud={handleCloudRestoreNow}
              onToggleAutoSync={handleToggleCloudAutoSync}
              onExportBackup={handleExportBackup}
              onTriggerImportBackup={() => backupInputRef.current?.click()}
              onClose={() => setShowCloudModal(false)}
            />
          </motion.div>
        )}

        {confirmDialog && (
          <motion.div
            key="modal-confirm"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <ConfirmActionModal
              title={confirmDialog.title}
              message={confirmDialog.message}
              confirmLabel={confirmDialog.confirmLabel}
              onCancel={() => setConfirmDialog(null)}
              onConfirm={confirmDialog.onConfirm}
            />
          </motion.div>
        )}

        {proofViewer && (
          <motion.div
            key="modal-proof-viewer"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <ProofViewerModal
              target={proofViewer}
              onClose={() => setProofViewer(null)}
              onNotify={showToast}
            />
          </motion.div>
        )}

        {printDoc && (
          <motion.div
            key="modal-print-preview"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14, ease: [0.16, 1, 0.3, 1] } }}
            className="fixed inset-0 z-50"
          >
            <PrintPreviewModal
              title={printDoc.title}
              subtitle={printDoc.subtitle}
              filename={printDoc.filename}
              html={printDoc.html}
              onClose={() => setPrintDoc(null)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Quick Entry Button */}
      <FloatingQuickActions
        activeDate={workingDate}
        karachiToday={karachiToday}
        hidden={Boolean(
          mobileMenuOpen ||
            showNewSale ||
            editingSale ||
            paymentModalPartyId !== null ||
            editingPayment ||
            showNewDeposit ||
            editingDeposit ||
            showNewExpense ||
            editingExpense ||
            showNewPurchase ||
            editingPurchase ||
            showLogWastage ||
            editingWastage ||
            karachiModalVarietyId !== null ||
            showAddParty ||
            showResetModal ||
            showCloudModal ||
            confirmDialog ||
            proofViewer ||
            printDoc
        )}
        onSyncKarachiToday={() => {
          const todayKhi = syncKarachiClock(true);
          showToast(`Date synced to Karachi today (${formatDisplayDate(todayKhi)})`);
        }}
        onNewSale={() => {
          syncKarachiClock(false);
          setShowNewSale(true);
        }}
        onDebtorPayment={() => {
          syncKarachiClock(false);
          setPaymentModalPartyId('');
        }}
        onLogDeposit={() => {
          syncKarachiClock(false);
          setShowNewDeposit(true);
        }}
        onRecordExpense={() => {
          syncKarachiClock(false);
          setShowNewExpense(true);
        }}
        onLogWastage={() => {
          syncKarachiClock(false);
          setShowLogWastage(true);
        }}
      />

      {/* Non-blocking status toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="no-print fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] z-50 rounded-xl border border-slate-700 bg-slate-800/95 px-4 py-2.5 text-center text-xs font-medium text-white shadow-2xl backdrop-blur-md sm:inset-x-auto sm:bottom-24 sm:right-6 sm:max-w-sm sm:text-left"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
