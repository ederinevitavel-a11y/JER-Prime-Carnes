# Security Specification — JER PRIME CARNES

## 1. Data Invariants
1. **Default Deny & Verified Identity**: All Firestore access defaults to `false`. Every authenticated write requires `request.auth != null && request.auth.token.email_verified == true`.
2. **Partner Gate & Bootstrapped Admin**: Only `ederinevitavel@gmail.com`, `rafa-cnunes@hotmail.com`, `jaison.man@hotmail.com` (verified), or active verified partners registered in `/partners/{email}` can read or write business collections (`products`, `customers`, `sales`, `stockMovements`, `notifications`).
3. **Public Showcase Isolation**: Unauthenticated visitors on the login page can ONLY read `/publicCatalog/{productId}` where `resource.data.published == true`. Cost price, margins, exact stock kg, and customer PII are strictly excluded from `/publicCatalog`.
4. **PII Isolation**: `/customers/{customerId}` (phone, email, document, address) and `/users/{userId}` are never readable by unauthenticated users or non-partner authenticated users.
5. **Audit Log Immutability**: `/stockMovements/{movementId}` records are append-only (`allow update, delete: if false`). `performedByUid` MUST equal `request.auth.uid`, and `createdAt` MUST equal `request.time`.
6. **Atomic Stock Synchronization**: Creating a sale (`/sales/{saleId}`) or stock movement (`/stockMovements/{movementId}`) must reference an existing product in `/products/{productId}` and match `request.auth.uid` as the performer.
7. **Temporal & Structural Integrity**: Every document enforces strict `hasAll` and `hasOnly` field checks, string `.size()` bounds, numeric range checks, and server timestamps (`request.time`).
8. **Feedback Drop-Box Isolation**: Unauthenticated storefront visitors can ONLY `create` a `pending` document in `/customerFeedbacks/{feedbackId}` with empty linking/partner fields and server timestamps. Only verified partners can `get`/`list` feedbacks, and only verified admins can `update`/`delete` or link a feedback to `/customers/{customerId}` (verified atomically via `existsAfter`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Product Read/Write**: `GET /products/picanha_black` without auth -> `PERMISSION_DENIED`.
2. **Unverified Email Admin Spoof**: `email == 'ederinevitavel@gmail.com'` with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Non-Partner PII Scrape**: Authenticated stranger `LIST /customers` or `LIST /customerFeedbacks` -> `PERMISSION_DENIED`.
4. **Self-Assigned Partner Escalation**: Non-admin user tries `CREATE /partners/attacker@evil.com` with `role: 'admin'` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection on Product**: Partner tries `CREATE /products/p1` with extra ghost field `isVerified: true` -> `PERMISSION_DENIED`.
6. **Identity Spoofing on Stock Movement**: Partner A tries `CREATE /stockMovements/m1` with `performedByUid: 'partner-b-uid'` -> `PERMISSION_DENIED`.
7. **Audit Log Tampering**: Partner tries `UPDATE /stockMovements/m1` or `DELETE /stockMovements/m1` -> `PERMISSION_DENIED`.
8. **Backdated Timestamp Attack on Sale**: Partner tries `CREATE /sales/s1` with client-forged `createdAt` not equal to `request.time` -> `PERMISSION_DENIED`.
9. **Resource Exhaustion / ID Poisoning**: Partner tries `CREATE /products/<150-char-invalid-id>` -> `PERMISSION_DENIED`.
10. **Negative Stock / Negative Price Injection**: Partner tries `UPDATE /products/picanha_black` with `stockKg: -5` or `pricePerKg: 0` -> `PERMISSION_DENIED`.
11. **Terminal Notification Reopen**: Non-admin tries to mutate `acknowledgedByUid` back to empty or alter `productId` on resolved notification -> `PERMISSION_DENIED`.
12. **Unpublished Catalog Leak**: Unauthenticated user tries `GET /publicCatalog/draft_cut` where `published == false` -> `PERMISSION_DENIED`.
13. **Public Feedback Pre-Linked Spoof**: Unauthenticated visitor tries `CREATE /customerFeedbacks/fb_1` with `status: 'linked'` or non-empty `assignedPartnerEmail` -> `PERMISSION_DENIED`.
14. **Orphan Customer Feedback Link**: Admin tries `UPDATE /customerFeedbacks/fb_1` with nonexistent `linkedCustomerId: 'ghost_cust'` -> `PERMISSION_DENIED`.
