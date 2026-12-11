import type { Timestamp } from 'firebase/firestore';

export const STORE_ID = 'jer-prime-carnes';
export const BOOTSTRAP_ADMIN_EMAIL = 'ederinevitavel@gmail.com';
export const BOOTSTRAP_ADMIN_EMAILS = [
  'ederinevitavel@gmail.com',
  'rafa-cnunes@hotmail.com',
  'jaison.man@hotmail.com',
] as const;

export const BOOTSTRAP_PARTNER_DEFAULTS: Record<
  string,
  { name: string; title: string; role: PartnerRole }
> = {
  'ederinevitavel@gmail.com': {
    name: 'Eder',
    title: 'Sócio Administrador',
    role: 'admin',
  },
  'rafa-cnunes@hotmail.com': {
    name: 'Rafael',
    title: 'Sócio Administrador',
    role: 'admin',
  },
  'jaison.man@hotmail.com': {
    name: 'Jaison',
    title: 'Sócio Administrador',
    role: 'admin',
  },
};

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return (BOOTSTRAP_ADMIN_EMAILS as readonly string[]).includes(
    email.toLowerCase().trim()
  );
}

export type PartnerRole = 'admin' | 'partner';
export type CustomerSegment = 'Cliente Final' | 'Churrascaria' | 'Restaurante' | 'Emporio';
export type PaymentMethod = 'PIX' | 'Dinheiro';
export type PricingUnit = 'pacote' | 'kg';
export type SaleType = 'standard_sale' | 'quick_exit';
export type MovementType = 'entry' | 'sale' | 'quick_exit' | 'adjustment' | 'loss';
export type NotificationSeverity = 'warning' | 'critical';
export type NotificationStatus = 'unread' | 'acknowledged' | 'resolved';
export type FeedbackStatus = 'pending' | 'linked' | 'archived';

export interface Partner {
  email: string;
  name: string;
  role: PartnerRole;
  title: string;
  active: boolean;
  storeId: string;
  createdByUid: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  storeId: string;
  createdAt?: Timestamp;
  lastLoginAt?: Timestamp;
}

export interface PublicCatalogItem {
  id: string;
  storeId: string;
  name: string;
  subtitle: string;
  category: string;
  description: string;
  pricePerKg: number;
  unitLabel: string;
  origin: string;
  marblingGrade: string;
  imageUrl: string;
  fallbackImageUrl?: string;
  inStock: boolean;
  hidePriceWhenOutOfStock?: boolean;
  featured: boolean;
  published: boolean;
  updatedByUid?: string;
  updatedAt?: Timestamp;
}

export interface Product {
  id: string;
  storeId: string;
  sku: string;
  name: string;
  subtitle: string;
  category: string;
  description: string;
  origin: string;
  marblingGrade: string;
  imageUrl: string;
  stockKg: number;
  minStockKg: number;
  costPerKg: number;
  pricePerKg: number;
  unitLabel?: PricingUnit;
  supplier: string;
  batchCode: string;
  featured: boolean;
  active: boolean;
  hidePriceWhenOutOfStock?: boolean;
  createdByUid: string;
  updatedByUid: string;
  updatedByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Customer {
  id: string;
  storeId: string;
  name: string;
  phone: string;
  purchasedCut: string;
  neighborhood: string;
  city: string;
  segment: CustomerSegment;
  notes: string;
  totalSpent: number;
  totalKgBought: number;
  ordersCount: number;
  createdByUid: string;
  createdByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Sale {
  id: string;
  storeId: string;
  orderRef: string;
  productId: string;
  productName: string;
  customerId: string;
  customerName: string;
  saleType: SaleType;
  paymentMethod: PaymentMethod;
  quantityKg: number;
  unitLabel?: PricingUnit;
  unitPricePerKg: number;
  unitCostPerKg: number;
  totalRevenue: number;
  totalCost: number;
  profit: number;
  saleDate: string;
  saleMonth: string;
  notes: string;
  performedByUid: string;
  performedByName: string;
  performedByEmail: string;
  createdAt?: Timestamp;
}

export interface StockMovement {
  id: string;
  storeId: string;
  productId: string;
  productName: string;
  type: MovementType;
  quantityDeltaKg: number;
  previousStockKg: number;
  newStockKg: number;
  unitCostPerKg: number;
  unitPricePerKg: number;
  reason: string;
  saleId: string;
  performedByUid: string;
  performedByName: string;
  performedByEmail: string;
  createdAt?: Timestamp;
}

export interface StockNotification {
  id: string;
  storeId: string;
  productId: string;
  productName: string;
  currentStockKg: number;
  minStockKg: number;
  severity: NotificationSeverity;
  status: NotificationStatus;
  message: string;
  triggeredByUid: string;
  triggeredByName: string;
  acknowledgedByUid: string;
  acknowledgedByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CustomerFeedback {
  id: string;
  storeId: string;
  customerName: string;
  phone: string;
  normalizedPhone: string;
  purchasedCut: string;
  rating: number;
  message: string;
  status: FeedbackStatus;
  linkedCustomerId: string;
  linkedCustomerName: string;
  assignedPartnerEmail: string;
  assignedPartnerName: string;
  linkedByUid: string;
  linkedByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type OrderSource = 'storefront' | 'custom_preorder';
export type OrderStatus = 'pending' | 'reserved' | 'completed' | 'cancelled';

export interface StoreOrderItem {
  productId: string;
  productName: string;
  quantityKg: number;
  unitLabel?: PricingUnit;
  unitPricePerKg: number;
  unitCostPerKg?: number;
  lineTotal: number;
}

export interface StoreOrder {
  id: string;
  storeId: string;
  orderCode: string;
  source: OrderSource;
  status: OrderStatus;
  customerId: string;
  customerName: string;
  customerPhone: string;
  deliveryDate: string;
  paymentMethod: PaymentMethod;
  preferredPartner: string;
  items: StoreOrderItem[];
  itemsSummary: string;
  totalPackages: number;
  estimatedTotal: number;
  notes: string;
  createdByUid: string;
  createdByName: string;
  approvedByUid: string;
  approvedByName: string;
  saleOrderRef: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type DashboardTab =
  | 'dashboard'
  | 'quick-exit'
  | 'inventory'
  | 'reports'
  | 'customers'
  | 'audit';

export const BLUEPRINT_LIMITS = {
  NAME_MAX: 80,
  CUSTOMER_NAME_MAX: 100,
  SUBTITLE_MAX: 120,
  DESCRIPTION_MAX: 500,
  NOTES_MAX: 240,
  CUSTOMER_NOTES_MAX: 300,
  ORDER_NOTES_MAX: 300,
  ORDER_SUMMARY_MAX: 300,
  FEEDBACK_MESSAGE_MAX: 500,
  REASON_MAX: 240,
  SKU_MAX: 32,
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
} as const;
