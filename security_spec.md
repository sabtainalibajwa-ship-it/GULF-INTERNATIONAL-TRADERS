# Security Specification — Gulf International Traders Cloud Ledger

## 1. Data Invariants & Relationship Mapping
- **Master Source of Truth**: `/ledgers/{ledgerId}` is strictly keyed by the owner's verified Firebase Auth UID (`ledgerId == request.auth.uid` and `data.ownerId == request.auth.uid`).
- **Master Gate**: All 9 subcollections (`varieties`, `parties`, `sales`, `payments`, `deposits`, `expenses`, `purchases`, `wastage`, `karachiShipments`) derive ownership from the parent `/ledgers/{ledgerId}` document via `get()`/`exists()` on single-document operations (`get`, `create`, `update`, `delete`), and enforce `ledgerId == request.auth.uid && resource.data.ownerId == request.auth.uid` on `list` queries.
- **Verified Identity**: Every read and write requires `request.auth != null && request.auth.token.email_verified == true`.
- **PII / Business Contact Isolation**: `parties` documents (containing optional `phone`, `city`, `notes`) are strictly private to the owner (`ownerId == request.auth.uid`). Zero blanket `isSignedIn()` reads exist anywhere.
- **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on create and remain immutable (`incoming().createdAt == existing().createdAt`) on update. `updatedAt` must equal `request.time` on both create and update. `ownerId` and `id` are immutable after creation.
- **Strict Keys & Boundaries**: Every entity enforces `hasAll([...]) && hasOnly([...])` via standalone `isValid[Entity](data)` helpers executed on both `create` and `update`. Every `string` has an explicit `.size()` bound, every `list` has a hard `.size() <= 100` cap plus element-0 type verification, and every document ID path variable is guarded by `isValidId()` (`^[a-zA-Z0-9_\-]+$`, length `1..128`).
- **Proof Attachments**: Only compact metadata maps are stored (matching `^proof_[a-f0-9]{32}\.(jpg|png|webp|gif|pdf)$` for images and PDFs). No base64 blobs or binaries are allowed in Firestore.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)

1. **Unauthenticated Root Read**: `GET /ledgers/uid_alice` with `auth = null`.
2. **Unverified Email Spoof Write**: `CREATE /ledgers/uid_alice` with `auth = { uid: "uid_alice", token: { email: "Sabtainalibajwa@gmail.com", email_verified: false } }`.
3. **Cross-Tenant Identity Spoofing (Root)**: `CREATE /ledgers/uid_bob` by `uid_alice` setting `{ ownerId: "uid_alice", ... }`.
4. **Cross-Tenant PII Read (`parties`)**: `GET /ledgers/uid_bob/parties/party_1` by verified `uid_alice`.
5. **Orphaned Subcollection Write**: `CREATE /ledgers/uid_alice/sales/sale_1` when parent `/ledgers/uid_alice` does not exist yet.
6. **Shadow / Ghost Field Injection**: `CREATE /ledgers/uid_alice/sales/sale_1` including extra field `isAdmin: true` or `bypassAudit: true`.
7. **Owner Reassignment Update**: `UPDATE /ledgers/uid_alice/sales/sale_1` changing `ownerId` from `"uid_alice"` to `"uid_bob"`.
8. **Document ID Poisoning**: `CREATE /ledgers/uid_alice/deposits/../../evil$id` or a 1,500-character ID string.
9. **Client-Forged Timestamp**: `CREATE /ledgers/uid_alice/expenses/exp_1` with `createdAt = "2020-01-01T00:00:00Z"` instead of `request.time` (`serverTimestamp()`).
10. **Immutable `createdAt` Tampering**: `UPDATE /ledgers/uid_alice/expenses/exp_1` modifying `createdAt` alongside `amount`.
11. **Value & Type Poisoning on Allowed Update Key**: `UPDATE /ledgers/uid_alice/deposits/dep_1` setting `amount: "1000000"` (string instead of number) or `channel: "HACKED_BANK"`.
12. **Unbounded Array / Invalid Proof Blob Injection**: `CREATE /ledgers/uid_alice/sales/sale_2` with `lines.size() == 101` or `proof: { id: "data:image/png;base64,...", ... }`.
