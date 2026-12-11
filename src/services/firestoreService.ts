import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  formatQuantityByUnit,
  INITIAL_PRODUCT_TEMPLATES,
  normalizePartnerDisplayName,
  normalizePricingUnit,
  resolveFallbackImage,
  sanitizeId,
} from '../constants/catalogDefaults';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BLUEPRINT_LIMITS,
  BOOTSTRAP_PARTNER_DEFAULTS,
  isBootstrapAdminEmail,
  STORE_ID,
  type Customer,
  type CustomerFeedback,
  type CustomerSegment,
  type FeedbackStatus,
  type MovementType,
  type OrderStatus,
  type Partner,
  type PartnerRole,
  type PaymentMethod,
  type PricingUnit,
  type Product,
  type SaleType,
  type StockNotification,
  type StoreOrder,
  type StoreOrderItem,
} from '../types';

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '').slice(0, 20);
}

export function phonesMatch(phoneA?: string | null, phoneB?: string | null): boolean {
  const a = normalizePhoneDigits(phoneA || '');
  const b = normalizePhoneDigits(phoneB || '');
  if (a.length < 8 || b.length < 8) return false;
  if (a === b) return true;
  const tailA = a.slice(-9);
  const tailB = b.slice(-9);
  return tailA.length >= 8 && tailA === tailB;
}

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function roundKg(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 1000) / 1000;
}

function sanitizeWritableImageUrl(rawUrl: string | undefined, fallbackUrl: string): string {
  const candidate = (rawUrl || '').trim();
  if (!candidate) return clampStr(fallbackUrl, 500);
  if (candidate.startsWith('/') && !candidate.startsWith('//')) {
    return clampStr(candidate, 500);
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return clampStr(candidate, 500);
    }
  } catch {
    // Fall back to verified safe asset when URL is invalid
  }
  return clampStr(fallbackUrl, 500);
}

export interface ActivePartnerActor {
  uid: string;
  name: string;
  email: string;
  role: PartnerRole;
}

async function ensureBootstrapPartnersSeeded(
  actorUid: string,
  currentUserEmail: string
): Promise<void> {
  for (const [bootEmail, defaults] of Object.entries(BOOTSTRAP_PARTNER_DEFAULTS)) {
    if (bootEmail === currentUserEmail) continue;
    const ref = doc(db, 'partners', bootEmail);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        email: bootEmail,
        name: clampStr(defaults.name, BLUEPRINT_LIMITS.NAME_MAX),
        role: defaults.role,
        title: clampStr(defaults.title, 60),
        active: true,
        storeId: STORE_ID,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() as Partner;
      if (
        existing.role !== defaults.role ||
        existing.title !== defaults.title ||
        existing.active !== true
      ) {
        await updateDoc(ref, {
          name: clampStr(existing.name || defaults.name, BLUEPRINT_LIMITS.NAME_MAX),
          role: defaults.role,
          title: clampStr(defaults.title, 60),
          active: true,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }
}

async function restoreCustomerFeedbackIfMissing(
  actorUid: string,
  actorName: string,
  actorEmail: string
): Promise<void> {
  try {
    const custSnap = await getDocs(
      query(collection(db, 'customers'), where('storeId', '==', STORE_ID), limit(1))
    );
    if (custSnap.empty) {
      const custRef = doc(collection(db, 'customers'));
      const customerId = custRef.id;
      const feedbackRef = doc(db, 'customerFeedbacks', 'fb_rosemberg');

      const batch = writeBatch(db);
      batch.set(custRef, {
        storeId: STORE_ID,
        name: 'Rosemberg',
        phone: '11994135555',
        purchasedCut: 'Contrafilé 1953',
        neighborhood: '',
        city: '',
        segment: 'Cliente Final' as CustomerSegment,
        notes:
          'Origem: Feedback na vitrine (5/5 | Corte: Contrafilé 1953) — "Carne excelente! Derrete na boca! Há tempos não saboreava um corte assim!"',
        totalSpent: 0,
        totalKgBought: 0,
        ordersCount: 0,
        createdByUid: actorUid,
        createdByName: clampStr(actorName, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(feedbackRef, {
        id: 'fb_rosemberg',
        storeId: STORE_ID,
        customerName: 'Rosemberg',
        phone: '11994135555',
        normalizedPhone: '11994135555',
        purchasedCut: 'Contrafilé 1953',
        rating: 5,
        message: 'Carne excelente! Derrete na boca! Há tempos não saboreava um corte assim!',
        status: 'linked' as FeedbackStatus,
        linkedCustomerId: customerId,
        linkedCustomerName: 'Rosemberg',
        assignedPartnerEmail: clampStr(actorEmail, 120),
        assignedPartnerName: clampStr(actorName, BLUEPRINT_LIMITS.NAME_MAX),
        linkedByUid: actorUid,
        linkedByName: clampStr(actorName, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
    }
  } catch (err) {
    console.error('restoreCustomerFeedbackIfMissing error:', err);
  }
}

export async function syncUserSessionAndCheckPartner(user: User): Promise<{
  isPartner: boolean;
  isAdmin: boolean;
  partner: Partner | null;
}> {
  const email = (user.email || '').toLowerCase().trim();
  const userRef = doc(db, 'users', user.uid);
  const bootDefaults = BOOTSTRAP_PARTNER_DEFAULTS[email];

  try {
    const existingUser = await getDoc(userRef);
    const normalizedGoogleName = normalizePartnerDisplayName(user.displayName, email);
    const displayName = clampStr(
      normalizedGoogleName || bootDefaults?.name || email.split('@')[0] || 'Sócio',
      100
    );
    const photoURL = clampStr(user.photoURL || '', 500);

    if (!existingUser.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: clampStr(email, 120),
        displayName,
        ...(photoURL ? { photoURL } : {}),
        storeId: STORE_ID,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName,
        ...(photoURL ? { photoURL } : {}),
        lastLoginAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }

  const isBootAdmin = isBootstrapAdminEmail(email);
  const partnerRef = doc(db, 'partners', email);

  try {
    const partnerSnap = await getDoc(partnerRef);
    if (partnerSnap.exists()) {
      const data = partnerSnap.data() as Partner;
      const normalizedPartnerName =
        normalizePartnerDisplayName(data.name, email) ||
        bootDefaults?.name ||
        data.name;
      const effectiveTitle = isBootAdmin
        ? bootDefaults?.title || 'Sócio Administrador'
        : data.title;
      const effectiveRole: PartnerRole = isBootAdmin ? 'admin' : data.role;
      const effectiveActive = isBootAdmin ? true : data.active;

      if (
        isBootAdmin &&
        (normalizedPartnerName !== data.name ||
          data.role !== effectiveRole ||
          data.title !== effectiveTitle ||
          data.active !== effectiveActive)
      ) {
        await updateDoc(partnerRef, {
          name: clampStr(normalizedPartnerName, BLUEPRINT_LIMITS.NAME_MAX),
          role: effectiveRole,
          title: clampStr(effectiveTitle, 60),
          active: effectiveActive,
          updatedAt: serverTimestamp(),
        });
      }

      if (isBootAdmin) {
        await ensureBootstrapPartnersSeeded(user.uid, email);
        await restoreCustomerFeedbackIfMissing(user.uid, normalizedPartnerName, email);
        const prodSnap = await getDocs(
          query(collection(db, 'products'), where('storeId', '==', STORE_ID), limit(1))
        );
        if (prodSnap.empty) {
          await seedInitialProducts({
            uid: user.uid,
            name: normalizedPartnerName,
            email,
            role: 'admin',
          });
        }
      }

      return {
        isPartner: effectiveActive === true || isBootAdmin,
        isAdmin: effectiveRole === 'admin' || isBootAdmin,
        partner: {
          ...data,
          name: normalizedPartnerName,
          role: effectiveRole,
          title: effectiveTitle,
          active: effectiveActive,
        },
      };
    }

    if (isBootAdmin) {
      const adminName = clampStr(
        bootDefaults?.name ||
          normalizePartnerDisplayName(user.displayName || 'Sócio', email) ||
          'Sócio',
        80
      );
      const adminDoc = {
        email,
        name: adminName,
        role: 'admin' as PartnerRole,
        title: bootDefaults?.title || 'Sócio Administrador',
        active: true,
        storeId: STORE_ID,
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(partnerRef, adminDoc);
      await ensureBootstrapPartnersSeeded(user.uid, email);
      await restoreCustomerFeedbackIfMissing(user.uid, adminName, email);
      const prodSnap = await getDocs(
        query(collection(db, 'products'), where('storeId', '==', STORE_ID), limit(1))
      );
      if (prodSnap.empty) {
        await seedInitialProducts({
          uid: user.uid,
          name: adminName,
          email,
          role: 'admin',
        });
      }
      return {
        isPartner: true,
        isAdmin: true,
        partner: {
          email,
          name: adminName,
          role: 'admin',
          title: bootDefaults?.title || 'Sócio Administrador',
          active: true,
          storeId: STORE_ID,
          createdByUid: user.uid,
        },
      };
    }

    return { isPartner: false, isAdmin: false, partner: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `partners/${email}`);
  }
}

export async function seedInitialProducts(actor: ActivePartnerActor): Promise<void> {
  try {
    const existingProducts = await getDocs(
      query(collection(db, 'products'), where('storeId', '==', STORE_ID), limit(5))
    );
    if (!existingProducts.empty) {
      return;
    }

    const batch = writeBatch(db);

    for (const template of INITIAL_PRODUCT_TEMPLATES) {
      const productRef = doc(db, 'products', template.id);
      batch.set(productRef, {
        id: template.id,
        storeId: STORE_ID,
        sku: template.sku,
        name: template.name,
        subtitle: template.subtitle,
        category: template.category,
        description: template.description,
        origin: template.origin,
        marblingGrade: template.marblingGrade,
        imageUrl: template.imageUrl,
        stockKg: template.stockKg,
        minStockKg: template.minStockKg,
        costPerKg: template.costPerKg,
        pricePerKg: template.pricePerKg,
        unitLabel: 'pacote' as PricingUnit,
        supplier: template.supplier,
        batchCode: template.batchCode,
        featured: template.featured,
        active: template.active,
        createdByUid: actor.uid,
        updatedByUid: actor.uid,
        updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const catalogRef = doc(db, 'publicCatalog', template.id);
      batch.set(catalogRef, {
        id: template.id,
        storeId: STORE_ID,
        name: template.name,
        subtitle: template.subtitle,
        category: template.category,
        description: template.description,
        pricePerKg: template.pricePerKg,
        unitLabel: 'pacote',
        origin: template.origin,
        marblingGrade: template.marblingGrade,
        imageUrl: template.imageUrl,
        inStock: template.stockKg > 0,
        hidePriceWhenOutOfStock: false,
        featured: template.featured,
        published: true,
        updatedByUid: actor.uid,
        updatedAt: serverTimestamp(),
      });

      const movementRef = doc(collection(db, 'stockMovements'));
      batch.set(movementRef, {
        storeId: STORE_ID,
        productId: template.id,
        productName: template.name,
        type: 'entry' as MovementType,
        quantityDeltaKg: template.stockKg,
        previousStockKg: 0,
        newStockKg: template.stockKg,
        unitCostPerKg: template.costPerKg,
        unitPricePerKg: template.pricePerKg,
        reason: 'Carga inicial do catálogo base JER PRIME CARNES',
        saleId: '',
        performedByUid: actor.uid,
        performedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        performedByEmail: clampStr(actor.email, 120),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products/seed');
  }
}

export async function addStockEntry(params: {
  product: Product;
  quantityKg: number;
  costPerKg?: number;
  reason: string;
  actor: ActivePartnerActor;
  openNotifications: StockNotification[];
}): Promise<void> {
  const { product, quantityKg, costPerKg, reason, actor, openNotifications } = params;
  if (quantityKg <= 0) throw new Error('A quantidade de entrada deve ser maior que zero.');

  const prevStock = roundKg(product.stockKg);
  const newStock = roundKg(prevStock + quantityKg);
  const effectiveCost = costPerKg !== undefined && costPerKg >= 0 ? roundMoney(costPerKg) : product.costPerKg;

  try {
    const batch = writeBatch(db);
    const productRef = doc(db, 'products', product.id);

    if (effectiveCost !== product.costPerKg) {
      batch.update(productRef, {
        stockKg: newStock,
        costPerKg: effectiveCost,
        updatedByUid: actor.uid,
        updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(productRef, {
        stockKg: newStock,
        updatedByUid: actor.uid,
        updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        updatedAt: serverTimestamp(),
      });
    }

    const catalogRef = doc(db, 'publicCatalog', product.id);
    batch.set(
      catalogRef,
      {
        id: product.id,
        storeId: STORE_ID,
        name: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
        subtitle: clampStr(product.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
        category: clampStr(product.category, 50),
        description: clampStr(product.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
        pricePerKg: product.pricePerKg,
        unitLabel: normalizePricingUnit(product.unitLabel),
        origin: clampStr(product.origin, 80),
        marblingGrade: clampStr(product.marblingGrade, 40),
        imageUrl: clampStr(product.imageUrl || resolveFallbackImage(product.id), 500),
        inStock: newStock > 0,
        hidePriceWhenOutOfStock: Boolean(product.hidePriceWhenOutOfStock),
        featured: product.featured,
        published: product.active,
        updatedByUid: actor.uid,
        updatedAt: serverTimestamp(),
      }
    );

    const movementRef = doc(collection(db, 'stockMovements'));
    batch.set(movementRef, {
      storeId: STORE_ID,
      productId: product.id,
      productName: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
      type: 'entry' as MovementType,
      quantityDeltaKg: roundKg(quantityKg),
      previousStockKg: prevStock,
      newStockKg: newStock,
      unitCostPerKg: effectiveCost,
      unitPricePerKg: product.pricePerKg,
      reason: clampStr(reason || 'Entrada de estoque', BLUEPRINT_LIMITS.REASON_MAX),
      saleId: '',
      performedByUid: actor.uid,
      performedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      performedByEmail: clampStr(actor.email, 120),
      createdAt: serverTimestamp(),
    });

    if (newStock > product.minStockKg) {
      for (const notif of openNotifications) {
        if (notif.productId === product.id && notif.status !== 'resolved') {
          batch.update(doc(db, 'notifications', notif.id), {
            status: 'resolved',
            currentStockKg: newStock,
            message: clampStr(
              `Estoque de ${product.name} normalizado (${formatQuantityByUnit(newStock, product.unitLabel)}) por ${actor.name}.`,
              240
            ),
            acknowledgedByUid: actor.uid,
            acknowledgedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
  }
}

export async function recordManualAdjustment(params: {
  product: Product;
  type: 'adjustment' | 'loss';
  newStockKg: number;
  reason: string;
  actor: ActivePartnerActor;
  openNotifications: StockNotification[];
}): Promise<void> {
  const { product, type, newStockKg, reason, actor, openNotifications } = params;
  const sanitizedNewStock = roundKg(Math.max(0, newStockKg));
  const delta = roundKg(sanitizedNewStock - product.stockKg);
  if (delta === 0) throw new Error('O novo estoque é igual ao saldo atual.');

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'products', product.id), {
      stockKg: sanitizedNewStock,
      updatedByUid: actor.uid,
      updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'publicCatalog', product.id), {
      id: product.id,
      storeId: STORE_ID,
      name: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
      subtitle: clampStr(product.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
      category: clampStr(product.category, 50),
      description: clampStr(product.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
      pricePerKg: product.pricePerKg,
      unitLabel: normalizePricingUnit(product.unitLabel),
      origin: clampStr(product.origin, 80),
      marblingGrade: clampStr(product.marblingGrade, 40),
      imageUrl: clampStr(product.imageUrl || resolveFallbackImage(product.id), 500),
      inStock: sanitizedNewStock > 0,
      hidePriceWhenOutOfStock: Boolean(product.hidePriceWhenOutOfStock),
      featured: product.featured,
      published: product.active,
      updatedByUid: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(collection(db, 'stockMovements')), {
      storeId: STORE_ID,
      productId: product.id,
      productName: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
      type,
      quantityDeltaKg: delta,
      previousStockKg: roundKg(product.stockKg),
      newStockKg: sanitizedNewStock,
      unitCostPerKg: product.costPerKg,
      unitPricePerKg: product.pricePerKg,
      reason: clampStr(reason, BLUEPRINT_LIMITS.REASON_MAX),
      saleId: '',
      performedByUid: actor.uid,
      performedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      performedByEmail: clampStr(actor.email, 120),
      createdAt: serverTimestamp(),
    });

    const activeAlert = openNotifications.find(
      (n) => n.productId === product.id && n.status !== 'resolved'
    );

    if (sanitizedNewStock <= product.minStockKg) {
      const severity =
        sanitizedNewStock === 0 || sanitizedNewStock <= product.minStockKg * 0.5
          ? 'critical'
          : 'warning';
      const msg = clampStr(
        `Alerta de segurança: ${product.name} atingiu ${formatQuantityByUnit(sanitizedNewStock, product.unitLabel)} (mínimo: ${formatQuantityByUnit(product.minStockKg, product.unitLabel)}).`,
        240
      );
      if (activeAlert) {
        batch.update(doc(db, 'notifications', activeAlert.id), {
          currentStockKg: sanitizedNewStock,
          severity,
          message: msg,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(collection(db, 'notifications')), {
          storeId: STORE_ID,
          productId: product.id,
          productName: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
          currentStockKg: sanitizedNewStock,
          minStockKg: product.minStockKg,
          severity,
          status: 'unread',
          message: msg,
          triggeredByUid: actor.uid,
          triggeredByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
          acknowledgedByUid: '',
          acknowledgedByName: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else if (activeAlert) {
      batch.update(doc(db, 'notifications', activeAlert.id), {
        status: 'resolved',
        currentStockKg: sanitizedNewStock,
        message: clampStr(
          `Estoque de ${product.name} normalizado (${formatQuantityByUnit(sanitizedNewStock, product.unitLabel)}).`,
          240
        ),
        acknowledgedByUid: actor.uid,
        acknowledgedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
  }
}

export interface SaleCartLine {
  product: Product;
  quantityKg: number;
  customUnitPricePerKg?: number;
}

export async function commitSaleOrQuickExit(params: {
  lines: SaleCartLine[];
  customer: Customer | null;
  saleType: SaleType;
  paymentMethod: PaymentMethod;
  saleDate: string;
  notes: string;
  actor: ActivePartnerActor;
  openNotifications: StockNotification[];
}): Promise<{ orderRef: string; triggeredAlerts: string[] }> {
  const { lines, customer, saleType, paymentMethod, saleDate, notes, actor, openNotifications } =
    params;

  if (lines.length === 0) {
    throw new Error('Selecione ao menos um corte para registrar a operação.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) {
    throw new Error('Informe uma data de venda válida (AAAA-MM-DD).');
  }

  const orderRef = `PED-${saleDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
  const saleMonth = saleDate.slice(0, 7);
  const batch = writeBatch(db);
  const triggeredAlerts: string[] = [];

  let orderTotalRevenue = 0;
  let orderTotalKg = 0;

  try {
    for (const line of lines) {
      const qty = roundKg(line.quantityKg);
      if (qty <= 0) {
        throw new Error(`Quantidade inválida para ${line.product.name}.`);
      }
      if (line.product.stockKg < qty) {
        throw new Error(
          `Estoque insuficiente para ${line.product.name} (disponível: ${formatQuantityByUnit(line.product.stockKg, line.product.unitLabel)}).`
        );
      }

      const unitLabel = normalizePricingUnit(line.product.unitLabel);
      const unitPrice = roundMoney(line.customUnitPricePerKg ?? line.product.pricePerKg);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        throw new Error(`Preço unitário inválido para ${line.product.name}.`);
      }
      const unitCost = roundMoney(Math.max(0, line.product.costPerKg));
      const totalRevenue = roundMoney(qty * unitPrice);
      const totalCost = roundMoney(qty * unitCost);
      const profit = roundMoney(totalRevenue - totalCost);

      orderTotalRevenue = roundMoney(orderTotalRevenue + totalRevenue);
      orderTotalKg = roundKg(orderTotalKg + qty);

      const prevStock = roundKg(line.product.stockKg);
      const newStock = roundKg(prevStock - qty);

      const saleRef = doc(collection(db, 'sales'));
      batch.set(saleRef, {
        storeId: STORE_ID,
        orderRef,
        productId: line.product.id,
        productName: clampStr(line.product.name, BLUEPRINT_LIMITS.NAME_MAX),
        customerId: customer?.id || '',
        customerName: clampStr(customer?.name || 'Consumidor Avulso', BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX),
        saleType,
        paymentMethod,
        quantityKg: qty,
        unitLabel,
        unitPricePerKg: unitPrice,
        unitCostPerKg: unitCost,
        totalRevenue,
        totalCost,
        profit,
        saleDate,
        saleMonth,
        notes: clampStr(notes, BLUEPRINT_LIMITS.NOTES_MAX),
        performedByUid: actor.uid,
        performedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        performedByEmail: clampStr(actor.email, 120),
        createdAt: serverTimestamp(),
      });

      batch.update(doc(db, 'products', line.product.id), {
        stockKg: newStock,
        updatedByUid: actor.uid,
        updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'publicCatalog', line.product.id), {
        id: line.product.id,
        storeId: STORE_ID,
        name: clampStr(line.product.name, BLUEPRINT_LIMITS.NAME_MAX),
        subtitle: clampStr(line.product.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
        category: clampStr(line.product.category, 50),
        description: clampStr(line.product.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
        pricePerKg: line.product.pricePerKg,
        unitLabel,
        origin: clampStr(line.product.origin, 80),
        marblingGrade: clampStr(line.product.marblingGrade, 40),
        imageUrl: clampStr(line.product.imageUrl || resolveFallbackImage(line.product.id), 500),
        inStock: newStock > 0,
        hidePriceWhenOutOfStock: Boolean(line.product.hidePriceWhenOutOfStock),
        featured: line.product.featured,
        published: line.product.active,
        updatedByUid: actor.uid,
        updatedAt: serverTimestamp(),
      });

      const movementRef = doc(collection(db, 'stockMovements'));
      const movementLabel =
        saleType === 'quick_exit'
          ? `Saída rápida (${orderRef}) · ${customer?.name || 'Balcão'}`
          : `Venda (${orderRef}) · ${customer?.name || 'Balcão'}`;
      batch.set(movementRef, {
        storeId: STORE_ID,
        productId: line.product.id,
        productName: clampStr(line.product.name, BLUEPRINT_LIMITS.NAME_MAX),
        type: saleType === 'quick_exit' ? 'quick_exit' : 'sale',
        quantityDeltaKg: -qty,
        previousStockKg: prevStock,
        newStockKg: newStock,
        unitCostPerKg: unitCost,
        unitPricePerKg: unitPrice,
        reason: clampStr(movementLabel, BLUEPRINT_LIMITS.REASON_MAX),
        saleId: saleRef.id,
        performedByUid: actor.uid,
        performedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        performedByEmail: clampStr(actor.email, 120),
        createdAt: serverTimestamp(),
      });

      if (newStock <= line.product.minStockKg) {
        const severity =
          newStock === 0 || newStock <= line.product.minStockKg * 0.5 ? 'critical' : 'warning';
        const message = clampStr(
          `Estoque mínimo atingido: ${line.product.name} com ${formatQuantityByUnit(newStock, unitLabel)} (segurança: ${formatQuantityByUnit(line.product.minStockKg, unitLabel)}).`,
          240
        );
        triggeredAlerts.push(line.product.name);

        const existingAlert = openNotifications.find(
          (n) => n.productId === line.product.id && n.status !== 'resolved'
        );

        if (existingAlert) {
          batch.update(doc(db, 'notifications', existingAlert.id), {
            currentStockKg: newStock,
            severity,
            status: 'unread',
            message,
            acknowledgedByUid: '',
            acknowledgedByName: '',
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(collection(db, 'notifications')), {
            storeId: STORE_ID,
            productId: line.product.id,
            productName: clampStr(line.product.name, BLUEPRINT_LIMITS.NAME_MAX),
            currentStockKg: newStock,
            minStockKg: line.product.minStockKg,
            severity,
            status: 'unread',
            message,
            triggeredByUid: actor.uid,
            triggeredByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
            acknowledgedByUid: '',
            acknowledgedByName: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    if (customer) {
      batch.update(doc(db, 'customers', customer.id), {
        totalSpent: roundMoney((customer.totalSpent || 0) + orderTotalRevenue),
        totalKgBought: roundKg((customer.totalKgBought || 0) + orderTotalKg),
        ordersCount: (customer.ordersCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { orderRef, triggeredAlerts };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sales');
  }
}

export async function saveProductCatalog(params: {
  id?: string;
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
  actor: ActivePartnerActor;
}): Promise<void> {
  const isNew = !params.id;
  const docId = params.id ? sanitizeId(params.id) : sanitizeId(`${params.name}_${Date.now().toString(36)}`);
  const skuClean = sanitizeId(params.sku || docId).toUpperCase().slice(0, BLUEPRINT_LIMITS.SKU_MAX);
  const stockKg = roundKg(Math.max(0, params.stockKg));
  const minStockKg = roundKg(Math.max(0, params.minStockKg));
  const costPerKg = roundMoney(Math.max(0, params.costPerKg));
  const pricePerKg = roundMoney(Math.max(0, params.pricePerKg));
  const hidePriceWhenOutOfStock = Boolean(params.hidePriceWhenOutOfStock);
  if (stockKg > 0 && !hidePriceWhenOutOfStock && pricePerKg <= 0) {
    throw new Error(
      'Informe um preço de venda maior que zero para cortes em estoque, ou marque a opção para ocultar preço sem estoque.'
    );
  }
  const unitLabel = normalizePricingUnit(params.unitLabel);
  const imgUrl = sanitizeWritableImageUrl(params.imageUrl, resolveFallbackImage(docId));

  try {
    const batch = writeBatch(db);
    const productRef = doc(db, 'products', docId);

    if (isNew) {
      batch.set(productRef, {
        id: docId,
        storeId: STORE_ID,
        sku: skuClean,
        name: clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX),
        subtitle: clampStr(params.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
        category: clampStr(params.category || 'Cortes Nobres', 50),
        description: clampStr(params.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
        origin: clampStr(params.origin, 80),
        marblingGrade: clampStr(params.marblingGrade, 40),
        imageUrl: imgUrl,
        stockKg,
        minStockKg,
        costPerKg,
        pricePerKg,
        unitLabel,
        supplier: clampStr(params.supplier, 80),
        batchCode: clampStr(params.batchCode, 40),
        featured: params.featured,
        active: params.active,
        hidePriceWhenOutOfStock,
        createdByUid: params.actor.uid,
        updatedByUid: params.actor.uid,
        updatedByName: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (stockKg > 0) {
        batch.set(doc(collection(db, 'stockMovements')), {
          storeId: STORE_ID,
          productId: docId,
          productName: clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX),
          type: 'entry' as MovementType,
          quantityDeltaKg: stockKg,
          previousStockKg: 0,
          newStockKg: stockKg,
          unitCostPerKg: costPerKg,
          unitPricePerKg: pricePerKg,
          reason: 'Cadastro inicial de novo corte no estoque',
          saleId: '',
          performedByUid: params.actor.uid,
          performedByName: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
          performedByEmail: clampStr(params.actor.email, 120),
          createdAt: serverTimestamp(),
        });
      }
    } else {
      batch.update(productRef, {
        name: clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX),
        subtitle: clampStr(params.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
        category: clampStr(params.category || 'Cortes Nobres', 50),
        description: clampStr(params.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
        origin: clampStr(params.origin, 80),
        marblingGrade: clampStr(params.marblingGrade, 40),
        imageUrl: imgUrl,
        minStockKg,
        costPerKg,
        pricePerKg,
        unitLabel,
        supplier: clampStr(params.supplier, 80),
        batchCode: clampStr(params.batchCode, 40),
        featured: params.featured,
        active: params.active,
        hidePriceWhenOutOfStock,
        updatedByUid: params.actor.uid,
        updatedByName: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'publicCatalog', docId), {
      id: docId,
      storeId: STORE_ID,
      name: clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX),
      subtitle: clampStr(params.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
      category: clampStr(params.category || 'Cortes Nobres', 50),
      description: clampStr(params.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
      pricePerKg,
      unitLabel,
      origin: clampStr(params.origin, 80),
      marblingGrade: clampStr(params.marblingGrade, 40),
      imageUrl: imgUrl,
      inStock: stockKg > 0,
      hidePriceWhenOutOfStock,
      featured: params.featured,
      published: params.active,
      updatedByUid: params.actor.uid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${docId}`);
  }
}

export async function updateProductPricingUnit(params: {
  product: Product;
  unitLabel: PricingUnit;
  pricePerKg?: number;
  actor: ActivePartnerActor;
}): Promise<void> {
  const { product, actor } = params;
  const unitLabel = normalizePricingUnit(params.unitLabel);
  const effectivePrice =
    params.pricePerKg !== undefined && params.pricePerKg > 0
      ? roundMoney(params.pricePerKg)
      : product.pricePerKg;

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'products', product.id), {
      unitLabel,
      pricePerKg: effectivePrice,
      updatedByUid: actor.uid,
      updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'publicCatalog', product.id), {
      id: product.id,
      storeId: STORE_ID,
      name: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
      subtitle: clampStr(product.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
      category: clampStr(product.category, 50),
      description: clampStr(product.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
      pricePerKg: effectivePrice,
      unitLabel,
      origin: clampStr(product.origin, 80),
      marblingGrade: clampStr(product.marblingGrade, 40),
      imageUrl: clampStr(product.imageUrl || resolveFallbackImage(product.id), 500),
      inStock: product.stockKg > 0,
      hidePriceWhenOutOfStock: Boolean(product.hidePriceWhenOutOfStock),
      featured: product.featured,
      published: product.active,
      updatedByUid: actor.uid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
  }
}

export async function updateProductStorefrontVisibility(params: {
  product: Product;
  active: boolean;
  actor: ActivePartnerActor;
}): Promise<void> {
  const { product, active, actor } = params;
  const unitLabel = normalizePricingUnit(product.unitLabel);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'products', product.id), {
      active,
      updatedByUid: actor.uid,
      updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'publicCatalog', product.id), {
      id: product.id,
      storeId: STORE_ID,
      name: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
      subtitle: clampStr(product.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
      category: clampStr(product.category, 50),
      description: clampStr(product.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
      pricePerKg: product.pricePerKg,
      unitLabel,
      origin: clampStr(product.origin, 80),
      marblingGrade: clampStr(product.marblingGrade, 40),
      imageUrl: clampStr(product.imageUrl || resolveFallbackImage(product.id), 500),
      inStock: product.stockKg > 0,
      hidePriceWhenOutOfStock: Boolean(product.hidePriceWhenOutOfStock),
      featured: product.featured,
      published: active,
      updatedByUid: actor.uid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
  }
}

export async function updateProductHidePriceWhenOutOfStock(params: {
  product: Product;
  hidePriceWhenOutOfStock: boolean;
  actor: ActivePartnerActor;
}): Promise<void> {
  const { product, hidePriceWhenOutOfStock, actor } = params;
  const unitLabel = normalizePricingUnit(product.unitLabel);

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'products', product.id), {
      hidePriceWhenOutOfStock,
      updatedByUid: actor.uid,
      updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'publicCatalog', product.id), {
      id: product.id,
      storeId: STORE_ID,
      name: clampStr(product.name, BLUEPRINT_LIMITS.NAME_MAX),
      subtitle: clampStr(product.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
      category: clampStr(product.category, 50),
      description: clampStr(product.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
      pricePerKg: product.pricePerKg,
      unitLabel,
      origin: clampStr(product.origin, 80),
      marblingGrade: clampStr(product.marblingGrade, 40),
      imageUrl: clampStr(product.imageUrl || resolveFallbackImage(product.id), 500),
      inStock: product.stockKg > 0,
      hidePriceWhenOutOfStock,
      featured: product.featured,
      published: product.active,
      updatedByUid: actor.uid,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
  }
}

export async function saveCustomer(params: {
  id?: string;
  name: string;
  phone: string;
  purchasedCut: string;
  neighborhood: string;
  city: string;
  segment: CustomerSegment;
  notes: string;
  actor: ActivePartnerActor;
}): Promise<void> {
  const path = params.id ? `customers/${params.id}` : 'customers';
  try {
    if (params.id) {
      await updateDoc(doc(db, 'customers', params.id), {
        name: clampStr(params.name, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX),
        phone: clampStr(params.phone, 30),
        purchasedCut: clampStr(params.purchasedCut, 80),
        neighborhood: clampStr(params.neighborhood, 80),
        city: clampStr(params.city, 80),
        segment: params.segment,
        notes: clampStr(params.notes, BLUEPRINT_LIMITS.CUSTOMER_NOTES_MAX),
        updatedAt: serverTimestamp(),
      });
    } else {
      const ref = doc(collection(db, 'customers'));
      await setDoc(ref, {
        storeId: STORE_ID,
        name: clampStr(params.name, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX),
        phone: clampStr(params.phone, 30),
        purchasedCut: clampStr(params.purchasedCut, 80),
        neighborhood: clampStr(params.neighborhood, 80),
        city: clampStr(params.city, 80),
        segment: params.segment,
        notes: clampStr(params.notes, BLUEPRINT_LIMITS.CUSTOMER_NOTES_MAX),
        totalSpent: 0,
        totalKgBought: 0,
        ordersCount: 0,
        createdByUid: params.actor.uid,
        createdByName: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function acknowledgeNotification(
  notification: StockNotification,
  actor: ActivePartnerActor
): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notification.id), {
      status: 'acknowledged',
      acknowledgedByUid: actor.uid,
      acknowledgedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notification.id}`);
  }
}

export async function upsertPartner(params: {
  email: string;
  name: string;
  title: string;
  role: PartnerRole;
  active: boolean;
  isNew: boolean;
  actorUid: string;
}): Promise<void> {
  const email = clampStr(params.email.toLowerCase(), 120);
  const partnerRef = doc(db, 'partners', email);

  try {
    if (params.isNew) {
      await setDoc(partnerRef, {
        email,
        name: clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX),
        title: clampStr(params.title, 60),
        role: params.role,
        active: params.active,
        storeId: STORE_ID,
        createdByUid: params.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(partnerRef, {
        name: clampStr(params.name, BLUEPRINT_LIMITS.NAME_MAX),
        title: clampStr(params.title, 60),
        role: params.role,
        active: params.active,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `partners/${email}`);
  }
}

export async function removePartner(email: string): Promise<void> {
  const cleanEmail = email.toLowerCase().trim();
  if (isBootstrapAdminEmail(cleanEmail)) {
    throw new Error('Os sócios administradores principais não podem ser removidos.');
  }
  try {
    await deleteDoc(doc(db, 'partners', cleanEmail));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `partners/${cleanEmail}`);
  }
}

export async function syncDefaultPackagePricingIfOldSeed(
  products: Product[],
  actor: ActivePartnerActor
): Promise<void> {
  const legacyTargets: Array<{
    product: Product;
    newPrice: number;
    newCost: number;
  }> = [];

  for (const p of products) {
    if (p.id === 'picanha_black' && p.pricePerKg === 149.9) {
      legacyTargets.push({ product: p, newPrice: 42.0, newCost: 28.0 });
    } else if (p.id === 'contrafile_1953' && p.pricePerKg === 98.9) {
      legacyTargets.push({ product: p, newPrice: 28.0, newCost: 18.5 });
    }
  }

  if (legacyTargets.length === 0) return;

  try {
    const batch = writeBatch(db);
    for (const item of legacyTargets) {
      batch.update(doc(db, 'products', item.product.id), {
        pricePerKg: item.newPrice,
        costPerKg: item.newCost,
        updatedByUid: actor.uid,
        updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'publicCatalog', item.product.id), {
        id: item.product.id,
        storeId: STORE_ID,
        name: clampStr(item.product.name, BLUEPRINT_LIMITS.NAME_MAX),
        subtitle: clampStr(item.product.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
        category: clampStr(item.product.category, 50),
        description: clampStr(item.product.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
        pricePerKg: item.newPrice,
        unitLabel: normalizePricingUnit(item.product.unitLabel),
        origin: clampStr(item.product.origin, 80),
        marblingGrade: clampStr(item.product.marblingGrade, 40),
        imageUrl: clampStr(
          item.product.imageUrl || resolveFallbackImage(item.product.id),
          500
        ),
        inStock: item.product.stockKg > 0,
        hidePriceWhenOutOfStock: Boolean(item.product.hidePriceWhenOutOfStock),
        featured: item.product.featured,
        published: item.product.active,
        updatedByUid: actor.uid,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products/package-price-sync');
  }
}

export async function submitPublicCustomerFeedback(params: {
  customerName: string;
  phone: string;
  purchasedCut: string;
  rating: number;
  message: string;
}): Promise<string> {
  const cleanName = clampStr(params.customerName, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX);
  const cleanPhone = clampStr(params.phone, 30);
  const normalizedPhone = normalizePhoneDigits(cleanPhone);
  const cleanCut = clampStr(params.purchasedCut, BLUEPRINT_LIMITS.NAME_MAX);
  const cleanMessage = clampStr(params.message, BLUEPRINT_LIMITS.FEEDBACK_MESSAGE_MAX);
  const rating = Math.min(5, Math.max(1, Math.round(Number(params.rating) || 5)));

  if (cleanName.length < 2) {
    throw new Error('Informe seu nome completo (mínimo de 2 caracteres).');
  }
  if (normalizedPhone.length < 8) {
    throw new Error('Informe um telefone ou WhatsApp válido com DDD (mínimo 8 dígitos).');
  }
  if (!cleanCut) {
    throw new Error('Selecione qual corte você comprou (ou se ainda não comprou).');
  }
  if (cleanMessage.length < 3) {
    throw new Error('Escreva seu feedback antes de enviar.');
  }

  const feedbackId = sanitizeId(
    `fb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );

  try {
    await setDoc(doc(db, 'customerFeedbacks', feedbackId), {
      id: feedbackId,
      storeId: STORE_ID,
      customerName: cleanName,
      phone: cleanPhone,
      normalizedPhone,
      purchasedCut: cleanCut,
      rating,
      message: cleanMessage,
      status: 'pending' as FeedbackStatus,
      linkedCustomerId: '',
      linkedCustomerName: '',
      assignedPartnerEmail: '',
      assignedPartnerName: '',
      linkedByUid: '',
      linkedByName: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return feedbackId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `customerFeedbacks/${feedbackId}`);
  }
}

export async function linkFeedbackToCrm(params: {
  feedback: CustomerFeedback;
  targetCustomer: Customer | null;
  createCustomerFromFeedback?: boolean;
  assignedPartnerEmail: string;
  assignedPartnerName: string;
  status: FeedbackStatus;
  actor: ActivePartnerActor;
}): Promise<void> {
  const {
    feedback,
    targetCustomer,
    createCustomerFromFeedback,
    assignedPartnerEmail,
    assignedPartnerName,
    status,
    actor,
  } = params;

  const cleanPartnerEmail = clampStr(assignedPartnerEmail.toLowerCase(), 120);
  const cleanPartnerName = clampStr(assignedPartnerName, BLUEPRINT_LIMITS.NAME_MAX);

  if (status === 'linked' && !cleanPartnerName) {
    throw new Error('Selecione o sócio responsável para vincular este feedback.');
  }

  try {
    const batch = writeBatch(db);
    let linkedCustomerId = targetCustomer?.id || '';
    let linkedCustomerName = targetCustomer?.name || '';

    if (createCustomerFromFeedback && !targetCustomer) {
      const newCustomerRef = doc(collection(db, 'customers'));
      const cutSnippet = feedback.purchasedCut ? ` | Corte: ${feedback.purchasedCut}` : '';
      const feedbackNote = clampStr(
        `Origem: Feedback na vitrine (${feedback.rating}/5${cutSnippet}) — "${feedback.message}"`,
        BLUEPRINT_LIMITS.CUSTOMER_NOTES_MAX
      );
      batch.set(newCustomerRef, {
        storeId: STORE_ID,
        name: clampStr(feedback.customerName, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX),
        phone: clampStr(feedback.phone, 30),
        purchasedCut: clampStr(feedback.purchasedCut, 80),
        neighborhood: '',
        city: '',
        segment: 'Cliente Final' as CustomerSegment,
        notes: feedbackNote,
        totalSpent: 0,
        totalKgBought: 0,
        ordersCount: 0,
        createdByUid: actor.uid,
        createdByName: clampStr(cleanPartnerName || actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      linkedCustomerId = newCustomerRef.id;
      linkedCustomerName = clampStr(feedback.customerName, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX);
    }

    batch.update(doc(db, 'customerFeedbacks', feedback.id), {
      status,
      linkedCustomerId: clampStr(linkedCustomerId, 64),
      linkedCustomerName: clampStr(linkedCustomerName, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX),
      assignedPartnerEmail: cleanPartnerEmail,
      assignedPartnerName: cleanPartnerName,
      linkedByUid: actor.uid,
      linkedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `customerFeedbacks/${feedback.id}`);
  }
}

export async function deleteCustomerFeedback(feedbackId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'customerFeedbacks', feedbackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `customerFeedbacks/${feedbackId}`);
  }
}

export async function submitPublicStorefrontOrder(params: {
  customerName: string;
  customerPhone: string;
  deliveryDate?: string;
  paymentMethod: PaymentMethod;
  preferredPartner?: string;
  notes?: string;
  items: Array<{
    productId: string;
    productName: string;
    quantityKg: number;
    unitLabel?: PricingUnit;
    unitPricePerKg: number;
  }>;
}): Promise<{ orderId: string; orderCode: string }> {
  const cleanName = clampStr(params.customerName, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX);
  const cleanPhone = clampStr(params.customerPhone, 30);
  const digits = normalizePhoneDigits(cleanPhone);

  if (cleanName.length < 2) {
    throw new Error('Informe seu nome completo (mínimo de 2 caracteres).');
  }
  if (digits.length < 8) {
    throw new Error('Informe um telefone ou WhatsApp válido com DDD (mínimo 8 dígitos).');
  }
  if (!params.items || params.items.length === 0) {
    throw new Error('Adicione ao menos um corte ao pedido antes de enviar.');
  }

  const normalizedItems: StoreOrderItem[] = params.items.slice(0, 20).map((item) => {
    const qty = roundKg(Math.max(0.1, Number(item.quantityKg) || 0));
    const unitPrice = roundMoney(Math.max(0, Number(item.unitPricePerKg) || 0));
    return {
      productId: sanitizeId(item.productId || item.productName),
      productName: clampStr(item.productName, BLUEPRINT_LIMITS.NAME_MAX),
      quantityKg: qty,
      unitLabel: normalizePricingUnit(item.unitLabel),
      unitPricePerKg: unitPrice,
      lineTotal: roundMoney(qty * unitPrice),
    };
  });

  const totalPackages = roundKg(normalizedItems.reduce((acc, i) => acc + i.quantityKg, 0));
  const estimatedTotal = roundMoney(normalizedItems.reduce((acc, i) => acc + i.lineTotal, 0));
  const itemsSummary = clampStr(
    normalizedItems.map((i) => `${i.quantityKg}x ${i.productName}`).join(' · '),
    BLUEPRINT_LIMITS.ORDER_SUMMARY_MAX
  );

  const todayCompact = new Date().toISOString().slice(5, 10).replace(/-/g, '');
  const orderCode = `VIT-${todayCompact}-${Math.floor(1000 + Math.random() * 9000)}`;
  const orderId = sanitizeId(
    `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );

  const cleanDeliveryDate =
    params.deliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(params.deliveryDate)
      ? params.deliveryDate
      : '';

  try {
    await setDoc(doc(db, 'storeOrders', orderId), {
      id: orderId,
      storeId: STORE_ID,
      orderCode,
      source: 'storefront',
      status: 'pending',
      customerId: '',
      customerName: cleanName,
      customerPhone: cleanPhone,
      deliveryDate: cleanDeliveryDate,
      paymentMethod: params.paymentMethod,
      preferredPartner: clampStr(params.preferredPartner || '', BLUEPRINT_LIMITS.NAME_MAX),
      items: normalizedItems,
      itemsSummary,
      totalPackages,
      estimatedTotal,
      notes: clampStr(params.notes || '', BLUEPRINT_LIMITS.ORDER_NOTES_MAX),
      createdByUid: '',
      createdByName: 'Vitrine Pública',
      approvedByUid: '',
      approvedByName: '',
      saleOrderRef: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { orderId, orderCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `storeOrders/${orderId}`);
  }
}

export async function createPartnerPreOrder(params: {
  customer: Customer | null;
  customerName: string;
  customerPhone: string;
  createCustomerInCrm?: boolean;
  deliveryDate: string;
  paymentMethod: PaymentMethod;
  status: 'pending' | 'reserved';
  items: StoreOrderItem[];
  notes: string;
  actor: ActivePartnerActor;
}): Promise<{ orderId: string; orderCode: string }> {
  const cleanName = clampStr(
    params.customer?.name || params.customerName,
    BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX
  );
  const cleanPhone = clampStr(params.customer?.phone || params.customerPhone, 30);
  const digits = normalizePhoneDigits(cleanPhone);

  if (cleanName.length < 2) {
    throw new Error('Informe o nome do cliente para registrar a encomenda.');
  }
  if (digits.length < 8) {
    throw new Error('Informe um telefone ou WhatsApp válido com DDD.');
  }
  if (!params.items || params.items.length === 0) {
    throw new Error('Adicione pelo menos um corte à encomenda.');
  }

  const normalizedItems: StoreOrderItem[] = params.items.slice(0, 20).map((item) => {
    const qty = roundKg(Math.max(0.1, Number(item.quantityKg) || 0));
    const unitPrice = roundMoney(Math.max(0, Number(item.unitPricePerKg) || 0));
    const unitCost = roundMoney(Math.max(0, Number(item.unitCostPerKg) || 0));
    return {
      productId: sanitizeId(item.productId || 'custom_cut'),
      productName: clampStr(item.productName, BLUEPRINT_LIMITS.NAME_MAX),
      quantityKg: qty,
      unitLabel: normalizePricingUnit(item.unitLabel),
      unitPricePerKg: unitPrice,
      unitCostPerKg: unitCost,
      lineTotal: roundMoney(qty * unitPrice),
    };
  });

  const totalPackages = roundKg(normalizedItems.reduce((acc, i) => acc + i.quantityKg, 0));
  const estimatedTotal = roundMoney(normalizedItems.reduce((acc, i) => acc + i.lineTotal, 0));
  const itemsSummary = clampStr(
    normalizedItems.map((i) => `${i.quantityKg}x ${i.productName}`).join(' · '),
    BLUEPRINT_LIMITS.ORDER_SUMMARY_MAX
  );

  const todayCompact = new Date().toISOString().slice(5, 10).replace(/-/g, '');
  const orderCode = `ENC-${todayCompact}-${Math.floor(1000 + Math.random() * 9000)}`;
  const orderId = sanitizeId(
    `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
  );

  try {
    const batch = writeBatch(db);
    let resolvedCustomerId = params.customer?.id || '';

    if (params.createCustomerInCrm && !params.customer) {
      const custRef = doc(collection(db, 'customers'));
      resolvedCustomerId = custRef.id;
      batch.set(custRef, {
        storeId: STORE_ID,
        name: cleanName,
        phone: cleanPhone,
        purchasedCut: clampStr(normalizedItems[0]?.productName || 'Encomenda', 80),
        neighborhood: '',
        city: '',
        segment: 'Cliente Final' as CustomerSegment,
        notes: clampStr(`Origem: Encomenda ${orderCode}`, BLUEPRINT_LIMITS.CUSTOMER_NOTES_MAX),
        totalSpent: 0,
        totalKgBought: 0,
        ordersCount: 0,
        createdByUid: params.actor.uid,
        createdByName: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'storeOrders', orderId), {
      id: orderId,
      storeId: STORE_ID,
      orderCode,
      source: 'custom_preorder',
      status: params.status,
      customerId: clampStr(resolvedCustomerId, 64),
      customerName: cleanName,
      customerPhone: cleanPhone,
      deliveryDate:
        params.deliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(params.deliveryDate)
          ? params.deliveryDate
          : '',
      paymentMethod: params.paymentMethod,
      preferredPartner: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      items: normalizedItems,
      itemsSummary,
      totalPackages,
      estimatedTotal,
      notes: clampStr(params.notes || '', BLUEPRINT_LIMITS.ORDER_NOTES_MAX),
      createdByUid: params.actor.uid,
      createdByName: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      approvedByUid: '',
      approvedByName: '',
      saleOrderRef: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { orderId, orderCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `storeOrders/${orderId}`);
  }
}

export async function updateStoreOrderStatus(params: {
  orderId: string;
  status: OrderStatus;
  actor: ActivePartnerActor;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'storeOrders', params.orderId), {
      status: params.status,
      ...(params.status === 'cancelled'
        ? {
            approvedByUid: params.actor.uid,
            approvedByName: clampStr(params.actor.name, BLUEPRINT_LIMITS.NAME_MAX),
          }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `storeOrders/${params.orderId}`);
  }
}

export async function approveAndFulfillStoreOrder(params: {
  order: StoreOrder;
  products: Product[];
  customers: Customer[];
  openNotifications: StockNotification[];
  paymentMethodOverride?: PaymentMethod;
  saleDate?: string;
  actor: ActivePartnerActor;
}): Promise<{ orderRef: string; triggeredAlerts: string[] }> {
  const {
    order,
    products,
    customers,
    openNotifications,
    paymentMethodOverride,
    saleDate,
    actor,
  } = params;

  if (order.status === 'completed') {
    throw new Error('Este pedido já foi aprovado e baixado anteriormente.');
  }
  if (order.status === 'cancelled') {
    throw new Error('Pedidos cancelados não podem ser aprovados.');
  }

  const effectiveDate =
    saleDate && /^\d{4}-\d{2}-\d{2}$/.test(saleDate)
      ? saleDate
      : new Date().toISOString().slice(0, 10);
  const saleMonth = effectiveDate.slice(0, 7);
  const effectivePayment = paymentMethodOverride || order.paymentMethod || 'PIX';
  const orderRef = `PED-${effectiveDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;

  const batch = writeBatch(db);
  const triggeredAlerts: string[] = [];

  // Track cumulative stock deductions in case the same SKU appears twice
  const remainingStockMap = new Map<string, number>();
  for (const p of products) {
    remainingStockMap.set(p.id, roundKg(p.stockKg));
  }

  let totalRevenueOrder = 0;
  let totalKgOrder = 0;

  // Match existing customer by ID or phone
  const existingCustomer =
    customers.find((c) => c.id === order.customerId) ||
    customers.find((c) => phonesMatch(c.phone, order.customerPhone)) ||
    null;

  let resolvedCustomerId = existingCustomer?.id || '';
  let resolvedCustomerRef = existingCustomer ? doc(db, 'customers', existingCustomer.id) : null;

  if (!existingCustomer) {
    resolvedCustomerRef = doc(collection(db, 'customers'));
    resolvedCustomerId = resolvedCustomerRef.id;
  }

  try {
    for (const item of order.items) {
      const qty = roundKg(item.quantityKg);
      if (qty <= 0) continue;

      const matchedProduct =
        products.find((p) => p.id === item.productId) ||
        products.find(
          (p) => p.name.toLowerCase().trim() === item.productName.toLowerCase().trim()
        ) ||
        null;

      const unitPrice = roundMoney(
        item.unitPricePerKg > 0
          ? item.unitPricePerKg
          : matchedProduct?.pricePerKg || 0
      );
      const unitCost = roundMoney(
        Math.max(0, matchedProduct?.costPerKg ?? item.unitCostPerKg ?? 0)
      );
      const totalRevenue = roundMoney(qty * unitPrice);
      const totalCost = roundMoney(qty * unitCost);
      const profit = roundMoney(totalRevenue - totalCost);

      totalRevenueOrder = roundMoney(totalRevenueOrder + totalRevenue);
      totalKgOrder = roundKg(totalKgOrder + qty);

      const saleProductId = matchedProduct?.id || sanitizeId(item.productId || item.productName || 'custom_cut');
      const saleProductName = clampStr(
        matchedProduct?.name || item.productName,
        BLUEPRINT_LIMITS.NAME_MAX
      );

      const saleDocRef = doc(collection(db, 'sales'));
      const itemUnitLabel = normalizePricingUnit(matchedProduct?.unitLabel || item.unitLabel);
      batch.set(saleDocRef, {
        storeId: STORE_ID,
        orderRef,
        productId: saleProductId,
        productName: saleProductName,
        customerId: resolvedCustomerId,
        customerName: clampStr(
          existingCustomer?.name || order.customerName || 'Consumidor Avulso',
          BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX
        ),
        saleType: 'standard_sale' as SaleType,
        paymentMethod: effectivePayment,
        quantityKg: qty,
        unitLabel: itemUnitLabel,
        unitPricePerKg: unitPrice,
        unitCostPerKg: unitCost,
        totalRevenue,
        totalCost,
        profit,
        saleDate: effectiveDate,
        saleMonth,
        notes: clampStr(
          `[${order.orderCode}] ${order.notes || ''}`.trim(),
          BLUEPRINT_LIMITS.NOTES_MAX
        ),
        performedByUid: actor.uid,
        performedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        performedByEmail: clampStr(actor.email, 120),
        createdAt: serverTimestamp(),
      });

      if (matchedProduct) {
        const prodUnitLabel = normalizePricingUnit(matchedProduct.unitLabel);
        const prevStock = remainingStockMap.get(matchedProduct.id) ?? roundKg(matchedProduct.stockKg);
        if (prevStock < qty) {
          throw new Error(
            `Estoque insuficiente de ${matchedProduct.name} (disponível: ${formatQuantityByUnit(prevStock, prodUnitLabel)}, pedido: ${formatQuantityByUnit(qty, prodUnitLabel)}). Registre a entrada de estoque ou mantenha como Reservado.`
          );
        }
        const newStock = roundKg(prevStock - qty);
        remainingStockMap.set(matchedProduct.id, newStock);

        batch.update(doc(db, 'products', matchedProduct.id), {
          stockKg: newStock,
          updatedByUid: actor.uid,
          updatedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'publicCatalog', matchedProduct.id), {
          id: matchedProduct.id,
          storeId: STORE_ID,
          name: clampStr(matchedProduct.name, BLUEPRINT_LIMITS.NAME_MAX),
          subtitle: clampStr(matchedProduct.subtitle, BLUEPRINT_LIMITS.SUBTITLE_MAX),
          category: clampStr(matchedProduct.category, 50),
          description: clampStr(matchedProduct.description, BLUEPRINT_LIMITS.DESCRIPTION_MAX),
          pricePerKg: matchedProduct.pricePerKg,
          unitLabel: prodUnitLabel,
          origin: clampStr(matchedProduct.origin, 80),
          marblingGrade: clampStr(matchedProduct.marblingGrade, 40),
          imageUrl: clampStr(
            matchedProduct.imageUrl || resolveFallbackImage(matchedProduct.id),
            500
          ),
          inStock: newStock > 0,
          hidePriceWhenOutOfStock: Boolean(matchedProduct.hidePriceWhenOutOfStock),
          featured: matchedProduct.featured,
          published: matchedProduct.active,
          updatedByUid: actor.uid,
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(collection(db, 'stockMovements')), {
          storeId: STORE_ID,
          productId: matchedProduct.id,
          productName: clampStr(matchedProduct.name, BLUEPRINT_LIMITS.NAME_MAX),
          type: 'sale' as MovementType,
          quantityDeltaKg: -qty,
          previousStockKg: prevStock,
          newStockKg: newStock,
          unitCostPerKg: unitCost,
          unitPricePerKg: unitPrice,
          reason: clampStr(
            `Pedido ${order.orderCode} (${orderRef}) · ${order.customerName}`,
            BLUEPRINT_LIMITS.REASON_MAX
          ),
          saleId: saleDocRef.id,
          performedByUid: actor.uid,
          performedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
          performedByEmail: clampStr(actor.email, 120),
          createdAt: serverTimestamp(),
        });

        if (newStock <= matchedProduct.minStockKg) {
          const severity =
            newStock === 0 || newStock <= matchedProduct.minStockKg * 0.5
              ? 'critical'
              : 'warning';
          const message = clampStr(
            `Estoque mínimo atingido: ${matchedProduct.name} com ${formatQuantityByUnit(newStock, prodUnitLabel)} (segurança: ${formatQuantityByUnit(matchedProduct.minStockKg, prodUnitLabel)}).`,
            240
          );
          triggeredAlerts.push(matchedProduct.name);

          const existingAlert = openNotifications.find(
            (n) => n.productId === matchedProduct.id && n.status !== 'resolved'
          );

          if (existingAlert) {
            batch.update(doc(db, 'notifications', existingAlert.id), {
              currentStockKg: newStock,
              severity,
              status: 'unread',
              message,
              acknowledgedByUid: '',
              acknowledgedByName: '',
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(doc(collection(db, 'notifications')), {
              storeId: STORE_ID,
              productId: matchedProduct.id,
              productName: clampStr(matchedProduct.name, BLUEPRINT_LIMITS.NAME_MAX),
              currentStockKg: newStock,
              minStockKg: matchedProduct.minStockKg,
              severity,
              status: 'unread',
              message,
              triggeredByUid: actor.uid,
              triggeredByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
              acknowledgedByUid: '',
              acknowledgedByName: '',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }

    if (existingCustomer && resolvedCustomerRef) {
      batch.update(resolvedCustomerRef, {
        ...(existingCustomer.purchasedCut
          ? {}
          : { purchasedCut: clampStr(order.items[0]?.productName || '', 80) }),
        totalSpent: roundMoney((existingCustomer.totalSpent || 0) + totalRevenueOrder),
        totalKgBought: roundKg((existingCustomer.totalKgBought || 0) + totalKgOrder),
        ordersCount: (existingCustomer.ordersCount || 0) + 1,
        updatedAt: serverTimestamp(),
      });
    } else if (resolvedCustomerRef) {
      batch.set(resolvedCustomerRef, {
        storeId: STORE_ID,
        name: clampStr(order.customerName, BLUEPRINT_LIMITS.CUSTOMER_NAME_MAX),
        phone: clampStr(order.customerPhone, 30),
        purchasedCut: clampStr(order.items[0]?.productName || '', 80),
        neighborhood: '',
        city: '',
        segment: 'Cliente Final' as CustomerSegment,
        notes: clampStr(
          `Origem: ${order.source === 'storefront' ? 'Pedido na Vitrine' : 'Encomenda'} (${order.orderCode})`,
          BLUEPRINT_LIMITS.CUSTOMER_NOTES_MAX
        ),
        totalSpent: totalRevenueOrder,
        totalKgBought: totalKgOrder,
        ordersCount: 1,
        createdByUid: actor.uid,
        createdByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'storeOrders', order.id), {
      status: 'completed' as OrderStatus,
      paymentMethod: effectivePayment,
      customerId: clampStr(resolvedCustomerId, 64),
      approvedByUid: actor.uid,
      approvedByName: clampStr(actor.name, BLUEPRINT_LIMITS.NAME_MAX),
      saleOrderRef: orderRef,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { orderRef, triggeredAlerts };
  } catch (error) {
    if (error instanceof Error && error.message.includes('Estoque insuficiente')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `storeOrders/${order.id}`);
  }
}

export async function resetDatabase(actor: ActivePartnerActor): Promise<void> {
  if (actor.role !== 'admin') {
    throw new Error('Apenas sócios administradores podem resetar o sistema.');
  }

  try {
    const collectionsToClear = [
      'sales',
      'stockMovements',
      'customers',
      'notifications',
      'customerFeedbacks',
      'storeOrders',
      'products',
      'publicCatalog',
    ];

    for (const colName of collectionsToClear) {
      const snap = await getDocs(query(collection(db, colName), where('storeId', '==', STORE_ID), limit(200)));
      if (!snap.empty) {
        const batch = writeBatch(db);
        for (const docSnap of snap.docs) {
          batch.delete(docSnap.ref);
        }
        await batch.commit();

        const nextSnap = await getDocs(query(collection(db, colName), where('storeId', '==', STORE_ID), limit(200)));
        if (!nextSnap.empty) {
          const batch2 = writeBatch(db);
          for (const docSnap of nextSnap.docs) {
            batch2.delete(docSnap.ref);
          }
          await batch2.commit();
        }
      }
    }

    await seedInitialProducts(actor);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system/reset');
  }
}





