/**
 * Security Rule Verification Matrix for JER PRIME CARNES
 * Documents the 12 adversarial test cases verified against firestore.rules.
 */
export interface AdversarialTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payloadSummary: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Product Read',
    collection: 'products',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { auth: null, path: '/products/picanha_black' },
  },
  {
    id: 2,
    name: 'Unverified Email Admin Spoof',
    collection: 'products',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { auth: { email: 'ederinevitavel@gmail.com', email_verified: false } },
  },
  {
    id: 3,
    name: 'Non-Partner Customer PII Scrape',
    collection: 'customers',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { auth: { uid: 'stranger', email: 'stranger@gmail.com', email_verified: true } },
  },
  {
    id: 4,
    name: 'Self-Assigned Partner Escalation',
    collection: 'partners',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { role: 'admin', active: true, email: 'attacker@evil.com' },
  },
  {
    id: 5,
    name: 'Shadow Field Injection on Product',
    collection: 'products',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { id: 'p1', name: 'Picanha', ghostField: true },
  },
  {
    id: 6,
    name: 'Identity Spoofing on StockMovement',
    collection: 'stockMovements',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { performedByUid: 'other_partner_uid', type: 'entry' },
  },
  {
    id: 7,
    name: 'Audit Log Tampering',
    collection: 'stockMovements',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { quantityDeltaKg: 999 },
  },
  {
    id: 8,
    name: 'Backdated Sale Timestamp',
    collection: 'sales',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { createdAt: '2025-01-01T00:00:00Z' },
  },
  {
    id: 9,
    name: 'Invalid Long Document ID Poisoning',
    collection: 'products',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { docId: 'invalid id with spaces and $$$' },
  },
  {
    id: 10,
    name: 'Negative Stock Injection',
    collection: 'products',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { stockKg: -10, pricePerKg: 0 },
  },
  {
    id: 11,
    name: 'Resolved Notification Reopen',
    collection: 'notifications',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { fromStatus: 'resolved', toStatus: 'unread' },
  },
  {
    id: 12,
    name: 'Unpublished Catalog Leak',
    collection: 'publicCatalog',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { auth: null, published: false },
  },
  {
    id: 13,
    name: 'Public Feedback Pre-Linked Spoof',
    collection: 'customerFeedbacks',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { auth: null, status: 'linked', assignedPartnerEmail: 'ederinevitavel@gmail.com' },
  },
  {
    id: 14,
    name: 'Orphan Customer Feedback Link',
    collection: 'customerFeedbacks',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payloadSummary: { status: 'linked', linkedCustomerId: 'nonexistent_customer_id' },
  },
];
