# Security Summary

**Reviewed Files**: 19
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Profile Email Verification | `firestore.rules` | 17, 94 | Verified login checks did not enforce that the stored profile email matched the authenticated Google account email, allowing potential email spoofing on a user's own profile document. | Medium | Fixed | Required `request.auth.token.email` to be present and enforced case-insensitive equality (`data.email.lower() == request.auth.token.email.lower()`) on user profiles. |
| Bootstrap Admin Protection | `firestore.rules` | 333–337 | Any administrator could update a founding partner record to revoke `active` status or demote `role` from `admin`, potentially locking out core store owners. | High | Fixed | Locked the three founding partner emails so updates must preserve `role == 'admin'` and `active == true`. |
| Audit Attribution Spoofing | `firestore.rules` | 226, 254 | Sales and stock movement rules checked the writer's UID, but did not verify that `performedByEmail` matched the signed-in partner's Google email. | Medium | Fixed | Added strict matching (`data.performedByEmail.lower() == request.auth.token.email.lower()`) on both sales and stock movement records. |
| Unsafe Image & Avatar URLs | `firestore.rules` | 96, 121, 150 | Catalog items, internal products, and user profiles accepted arbitrary text strings in `imageUrl` / `photoURL`, which could store dangerous link schemes (such as `javascript:` or `data:`). | Medium | Fixed | Restricted stored image URLs to local `/` paths or `http(s)://` URLs in Firestore rules and added client-side URL filtering in `ResilientImage` (`src/components/ResilientImage.tsx:23`) and catalog writes (`src/services/firestoreService.ts:67`). |
| Unbounded Numeric Metrics | `firestore.rules` | 151, 185–187, 217–219, 244–246 | Customer totals, revenue, profit, and stock movement deltas lacked realistic upper/lower bounds, allowing corrupted or extreme numeric payloads. | Low | Fixed | Added explicit numeric range limits on customer spend/kg/order counts, sale revenue/cost/profit, and stock quantity deltas. |
| Empty Public Feedback Bypass | `firestore.rules` | 301 | Public customer feedback accepted an empty string (`""`) for `purchasedCut`, bypassing the UI requirement to identify the purchased cut. | Low | Fixed | Enforced `purchasedCut.size() >= 1` (up to 80 characters) in Firestore rules. |
| Notification Sign-Off Spoofing | `firestore.rules` | 494 | Updating an active stock alert allowed setting `acknowledgedByUid` to another person's UID instead of only empty or the current partner's UID. | Low | Fixed | Restricted `acknowledgedByUid` updates to either empty (`''`) or `request.auth.uid`. |
| Spreadsheet Formula Injection | `src/components/dashboard/MonthlyReportsView.tsx` | 117–121 | Exporting monthly reports to CSV wrote product names directly into semicolon-delimited rows without neutralizing leading formula characters (`=`, `+`, `-`, `@`). | Medium | Fixed | Added `escapeCsvCell` to prefix leading formula triggers with a single quote (`'`) and escape double quotes before generating the CSV download. |
| Raw Error Payload Exposure | `src/components/ErrorBoundary.tsx` | 39–48 | Unexpected JSON-formatted exception messages could display raw internal diagnostic text in the fallback screen. | Low | Fixed | Filtered raw JSON payloads in `ErrorBoundary` so users only see safe, human-readable status messages. |
| Unhandled Partner & Alert Errors | `src/components/dashboard/AuditAndPartnersView.tsx`, `src/components/dashboard/NotificationsPanel.tsx` | 81–127, 25–41 | Partner status toggles, removals, and stock alert acknowledgements lacked user-visible error handling when database permissions or connectivity failed. | Low | Fixed | Wrapped partner and alert mutations in `try/catch` blocks with loading state guards and clear inline error banners. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Global Deny-by-Default Access | `firestore.rules` | Top-level wildcard rule (`match /{document=**}`) denies all reads and writes unless explicitly matched by a verified collection rule. |
| Customer & Sales Data Isolation | `firestore.rules` | Customer profiles, sales history, stock audit logs, notifications, and feedback lists require verified Google sign-in and active partner status (`isPartner()`). |
| Public Storefront Boundary | `firestore.rules` | Non-signed-in visitors can only read published showcase items (`published == true`) and submit new feedback strictly in `pending` status with empty CRM link fields. |
| Immutable Audit Trail | `firestore.rules` | `stockMovements` forbids all updates and deletes (`allow update, delete: if false;`), preserving an unalterable stock ledger. |
| Safe DOM & External Links | `src/components/PublicStorefrontLogin.tsx` | Zero raw HTML injection (`innerHTML` / `dangerouslySetInnerHTML`) exists across `src/`; all WhatsApp `target="_blank"` links include `rel="noopener noreferrer"`. |
| Dependencies (`firebase`) | `package.json` | A read-only dependency check (`bun audit`) flagged 2 transitive advisories in `@grpc/grpc-js@1.9.16` bundled inside `firebase@13.4.0` (already the latest available version). `@grpc/grpc-js` is a Node gRPC transport dependency not bundled or executed in the browser storefront/dashboard runtime. |

---

## PoC Verification

### 1. Unsafe Image URL Injection in Storefront & Catalog
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Dynamic Image URL Scheme |
| Impact | Medium |
| Affected File | `firestore.rules:121,150`, `src/components/ResilientImage.tsx:23-41`, `src/services/firestoreService.ts:67-82` |
| Test Scenario | Attempting to store or render `javascript:alert(1)` or `data:text/html,<script>alert(1)</script>` as a product `imageUrl`. |

#### How It Was Fixed
Both Firestore validation rules and client rendering/write helpers now reject any URL that does not begin with a safe local `/` path or an explicit `http:` / `https:` protocol.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload `imageUrl: "javascript:alert(1)"` reaches Firestore catalog or product write | Evaluated by `isValidPublicCatalogItem` (`firestore.rules:121`) and `isValidProduct` (`firestore.rules:150`) |
| 2 | Pattern check `data.imageUrl.matches('^(/\|https?://).*')` fails to match `javascript:` | **Write Rejected by Database Rules** |
| 3 | Even if passed into UI directly, `sanitizeImageSrc` (`src/components/ResilientImage.tsx:23-41`) parses URL protocol, rejects non-`http(s):` / non-local `/` paths, and returns `""` | **Handled Safely (Falls back to SVG badge)** |

#### Conclusion
**Fix Verified** - Neither database writes nor image rendering will accept executable URL schemes.

---

### 2. Spreadsheet Formula Injection on Monthly CSV Export
#### Summary
| Field | Value |
|---|---|
| Issue Type | Spreadsheet Formula Injection |
| Impact | Medium |
| Affected File | `src/components/dashboard/MonthlyReportsView.tsx:117-154` |
| Test Scenario | A product named `=CMD('calc')` or `+SUM(1+1)` exported in the monthly report CSV and opened in Excel/Sheets. |

#### How It Was Fixed
Added `escapeCsvCell` to detect cells starting with `=`, `+`, `-`, `@`, tab, or carriage return, prefix them with `'`, and double-escape any quotes inside quoted CSV fields.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `handleExportCsv` iterates `productRows` (`MonthlyReportsView.tsx:139`) with `r.productName = "=CMD('calc')"` | Input enters `escapeCsvCell` |
| 2 | Regex `/^[=+\-@\t\r]/.test(str)` (`MonthlyReportsView.tsx:119`) matches leading `=` | Prefixed to `'=CMD('calc')` |
| 3 | Cell wraps in double quotes (`"'=CMD('calc')"`) before Blob download | **Handled Safely (Evaluated as plain text)** |

#### Conclusion
**Fix Verified** - Exported reports neutralize formula triggers before Excel or Sheets opens the file.

---

### 3. Bootstrap Admin Demotion & Audit Attribution Spoofing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege Integrity & Audit Identity Bypass |
| Impact | High |
| Affected File | `firestore.rules:226,254,333-337` |
| Test Scenario | Updating a founding partner document to `active: false` / `role: 'partner'`, or writing a `sales` record with another partner's `performedByEmail`. |

#### How It Was Fixed
Founding partner records cannot be deactivated or demoted via document updates, and `sales` / `stockMovements` documents require both UID and case-insensitive email equality with the signed-in token.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Update targets `partners/ederinevitavel@gmail.com` with `{ role: 'partner', active: false }` | Reaches partner update rule (`firestore.rules:333-337`) |
| 2 | Guard checks `!(partnerEmail in [...]) \|\| (incoming().role == 'admin' && incoming().active == true)` | **Denied by Firestore Rules** |
| 3 | Sale creation submits `performedByEmail: 'other@partner.com'` while signed in as `jaison.man@hotmail.com` | `isValidSale` (`firestore.rules:226`) fails `data.performedByEmail.lower() == request.auth.token.email.lower()` -> **Denied** |

#### Conclusion
**Fix Verified** - Core admin access cannot be revoked and financial/inventory logs cannot forge another partner's email attribution.
