# Security Specification — EgliseCollecte (Firestore)

## Data Invariants
1. Every church resource lives under `/churches/{churchId}/...`. Access requires an active profile in `/profiles/{uid}` belonging to that exact `churchId`, except the bootstrapped super admin (`mutmitt@gmail.com` with `email_verified == true`).
2. Self-registered users can only create their own `/profiles/{uid}` with `role == 'member'`, `active == true`, and `church_id == 'main'`. Role and active-state changes require `super_admin`.
3. Every document ID validated on single-document operations (`get`, `create`, `update`, `delete`) must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
4. Payments cannot be deleted (`allow delete: if false`) and cannot bypass `void_requested` before reaching `voided`. Document ID must match `client_id` for offline idempotency.
5. `audit_logs` are strictly append-only (`allow update, delete: if false`) with `actor_id == request.auth.uid`.
6. Public QR receipt verification (`/receipt_verifications/{token}`) allows single-document `get` only (no `list`) and never stores member PII.
7. Timestamps `created_at` and `updated_at` (plus `opened_at`, `submitted_at`, `occurred_at` on creation) must match `request.time`.
8. String fields all enforce explicit `.size()` upper bounds matching `firebase-blueprint.json`.

## Dirty Dozen Malicious Payloads
1. **Self-Role Escalation**: User creates `/profiles/{uid}` with `{ role: "super_admin" }` → `PERMISSION_DENIED`.
2. **Role Tampering on Update**: Collector updates own `/profiles/{uid}` with `{ role: "admin" }` → `PERMISSION_DENIED`.
3. **Cross-Tenant Read**: User with `church_id: "other"` reads `/churches/main/members/m1` → `PERMISSION_DENIED`.
4. **Email Spoof**: Unverified token (`email_verified: false`) matching `mutmitt@gmail.com` accesses `/churches/main/settings/general` → `PERMISSION_DENIED`.
5. **Shadow Field Injection**: Collector creates payment with extra ghost field `{ isVerified: true }` → `PERMISSION_DENIED`.
6. **Negative Payment Amount**: Collector creates payment with `{ amount: -50 }` → `PERMISSION_DENIED`.
7. **Forged Collector Identity**: Collector creates payment with `{ collector_id: "someone_else" }` → `PERMISSION_DENIED`.
8. **Payment Deletion**: Any user (even `super_admin`) deletes `/churches/main/payments/p1` → `PERMISSION_DENIED`.
9. **State Shortcutting on Void**: Collector updates payment directly from `validated` to `voided` → `PERMISSION_DENIED`.
10. **Audit Log Tampering**: User updates or deletes `/churches/main/audit_logs/log1` → `PERMISSION_DENIED`.
11. **Public Receipt Enumeration**: Anonymous user runs `list` on `/receipt_verifications` → `PERMISSION_DENIED`.
12. **ID Poisoning**: Attacker writes document with 500-char ID or invalid characters (`../bad`) → `PERMISSION_DENIED`.
