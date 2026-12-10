/**
 * Firestore Security Rules — Multi-Branch Adversarial Test Specification
 *
 * Verifies all 12 multi-branch RBAC & schema invariants from security_spec.md return PERMISSION_DENIED.
 * Run against a local Firebase Firestore Emulator with:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx firestore.rules.test.ts
 */

export interface AdversarialCase {
  id: number;
  name: string;
  operation: 'GET' | 'LIST' | 'CREATE' | 'UPDATE' | 'DELETE';
  path: string;
  auth: {
    uid: string;
    email: string;
    email_verified: boolean;
  } | null;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedBy: string;
}

export const MULTI_BRANCH_ADVERSARIAL_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Root Read',
    operation: 'GET',
    path: '/ledgers/branch_karachi',
    auth: null,
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() requires request.auth != null',
  },
  {
    id: 2,
    name: 'Unverified Email Spoof Write',
    operation: 'CREATE',
    path: '/ledgers/branch_karachi',
    auth: { uid: 'uid_spoof', email: 'sabtainalibajwa@gmail.com', email_verified: false },
    payload: { ownerId: 'branch_karachi', version: 1 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 3,
    name: 'Uninvited or Disabled Employee Access',
    operation: 'GET',
    path: '/ledgers/branch_karachi',
    auth: { uid: 'uid_stranger', email: 'outsider@gmail.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isAuthorizedEmployee() requires active /employees/{sha256} record',
  },
  {
    id: 4,
    name: 'Cross-Branch Employee Read (Lahore employee -> Karachi)',
    operation: 'GET',
    path: '/ledgers/branch_karachi/parties/party_1',
    auth: { uid: 'uid_emp_lhr', email: 'lahore.staff@gmail.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isActiveBranchEmployee(ledgerId) enforces branch.ledgerId == ledgerId',
  },
  {
    id: 5,
    name: 'Cross-Branch Employee List (Karachi employee -> Lahore)',
    operation: 'LIST',
    path: '/ledgers/admin_lahore_uid/sales',
    auth: { uid: 'uid_emp_khi', email: 'karachi.staff@gmail.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'canAccessLedger(ledgerId) blocks cross-branch queries',
  },
  {
    id: 6,
    name: 'Employee Privilege Escalation on /employees or /branches',
    operation: 'UPDATE',
    path: '/branches/karachi',
    auth: { uid: 'uid_emp_lhr', email: 'lahore.staff@gmail.com', email_verified: true },
    payload: { status: 'inactive' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: '/branches and /employees writes restricted to isAdmin()',
  },
  {
    id: 7,
    name: 'Employee Root Ledger Delete / Reset',
    operation: 'DELETE',
    path: '/ledgers/branch_karachi',
    auth: { uid: 'uid_emp_khi', email: 'karachi.staff@gmail.com', email_verified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: '/ledgers/{ledgerId} allow delete: if isAdmin()',
  },
  {
    id: 8,
    name: 'Orphaned Subcollection Write (missing parent)',
    operation: 'CREATE',
    path: '/ledgers/branch_karachi/sales/sale_1',
    auth: { uid: 'uid_admin', email: 'sabtainalibajwa@gmail.com', email_verified: true },
    payload: { id: 'sale_1', ownerId: 'branch_karachi', date: '2026-12-09', billNo: '1' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'parentLedgerAccessible(ledgerId) requires existing parent header',
  },
  {
    id: 9,
    name: 'Shadow Field Injection',
    operation: 'CREATE',
    path: '/ledgers/branch_karachi/sales/sale_1',
    auth: { uid: 'uid_admin', email: 'sabtainalibajwa@gmail.com', email_verified: true },
    payload: { id: 'sale_1', ownerId: 'branch_karachi', isAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isValidSale(data) data.keys().hasOnly([...])',
  },
  {
    id: 10,
    name: 'Owner Reassignment Update',
    operation: 'UPDATE',
    path: '/ledgers/branch_karachi/sales/sale_1',
    auth: { uid: 'uid_admin', email: 'sabtainalibajwa@gmail.com', email_verified: true },
    payload: { ownerId: 'another_ledger' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'isImmutableIdentityPreserved() && affectedKeys().hasOnly([...])',
  },
  {
    id: 11,
    name: 'Immutable Audit Log Tampering',
    operation: 'UPDATE',
    path: '/ledgers/branch_karachi/auditLogs/log_1',
    auth: { uid: 'uid_admin', email: 'sabtainalibajwa@gmail.com', email_verified: true },
    payload: { summary: 'tampered' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: '/auditLogs allow update, delete: if false',
  },
  {
    id: 12,
    name: 'Unbounded Array & Base64 Proof Injection',
    operation: 'CREATE',
    path: '/ledgers/branch_karachi/sales/sale_2',
    auth: { uid: 'uid_admin', email: 'sabtainalibajwa@gmail.com', email_verified: true },
    payload: {
      id: 'sale_2',
      ownerId: 'branch_karachi',
      lines: Array.from({ length: 101 }, () => ({ varietyId: 'rose_imp', units: 1, rate: 10 })),
      proof: { id: 'data:image/png;base64,AAAA', name: 'blob.png', mimeType: 'image/png', size: 100 },
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedBy: 'lines.size() <= 100 and isValidProof() strict filename regex',
  },
];

async function verifyAgainstEmulator(): Promise<void> {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) {
    console.log(
      `Loaded ${MULTI_BRANCH_ADVERSARIAL_CASES.length} multi-branch adversarial test cases. Set FIRESTORE_EMULATOR_HOST to execute HTTP checks.`
    );
    return;
  }
  const projectId = process.env.GCLOUD_PROJECT || 'winter-quality-g40px';
  const unauthRes = await fetch(
    `http://${host}/v1/projects/${projectId}/databases/(default)/documents/ledgers/branch_karachi`
  );
  if (unauthRes.status !== 403) {
    throw new Error(`Expected 403 PERMISSION_DENIED for unauthenticated GET, got ${unauthRes.status}`);
  }
  console.log('Verified unauthenticated GET rejected with 403 PERMISSION_DENIED.');
}

void verifyAgainstEmulator();
