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
  INITIAL_PRODUCT_TEMPLATES,
  normalizePartnerDisplayName,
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
  type Partner,
  type PartnerRole,
  type PaymentMethod,
  type Product,
  type SaleType,
  type StockNotification,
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

  const isBootAdmin = isBootstrapAdminEmail(email) && user.emailVerified;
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
        unitLabel: 'pacote',
        origin: clampStr(product.origin, 80),
        marblingGrade: clampStr(product.marblingGrade, 40),
        imageUrl: clampStr(product.imageUrl || resolveFallbackImage(product.id), 500),
        inStock: newStock > 0,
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
              `Estoque de ${product.name} normalizado (${newStock} pacotes) por ${actor.name}.`,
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
      unitLabel: 'pacote',
      origin: clampStr(product.origin, 80),
      marblingGrade: clampStr(product.marblingGrade, 40),
      imageUrl: clampStr(product.imageUrl || resolveFallbackImage(product.id), 500),
      inStock: sanitizedNewStock > 0,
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
        `Alerta de segurança: ${product.name} atingiu ${sanitizedNewStock} pacotes (mínimo: ${product.minStockKg} pacotes).`,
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
          `Estoque de ${product.name} normalizado (${sanitizedNewStock} pacotes).`,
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
          `Estoque insuficiente para ${line.product.name} (disponível: ${line.product.stockKg} pacotes).`
        );
      }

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
        unitLabel: 'pacote',
        origin: clampStr(line.product.origin, 80),
        marblingGrade: clampStr(line.product.marblingGrade, 40),
        imageUrl: clampStr(line.product.imageUrl || resolveFallbackImage(line.product.id), 500),
        inStock: newStock > 0,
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
          `Estoque mínimo atingido: ${line.product.name} com ${newStock} pacotes (segurança: ${line.product.minStockKg} pacotes).`,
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
  supplier: string;
  batchCode: string;
  featured: boolean;
  active: boolean;
  actor: ActivePartnerActor;
}): Promise<void> {
  const isNew = !params.id;
  const docId = params.id ? sanitizeId(params.id) : sanitizeId(`${params.name}_${Date.now().toString(36)}`);
  const skuClean = sanitizeId(params.sku || docId).toUpperCase().slice(0, BLUEPRINT_LIMITS.SKU_MAX);
  const stockKg = roundKg(Math.max(0, params.stockKg));
  const minStockKg = roundKg(Math.max(0, params.minStockKg));
  const costPerKg = roundMoney(Math.max(0, params.costPerKg));
  const pricePerKg = roundMoney(Math.max(0.01, params.pricePerKg));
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
        supplier: clampStr(params.supplier, 80),
        batchCode: clampStr(params.batchCode, 40),
        featured: params.featured,
        active: params.active,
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
        supplier: clampStr(params.supplier, 80),
        batchCode: clampStr(params.batchCode, 40),
        featured: params.featured,
        active: params.active,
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
      unitLabel: 'pacote',
      origin: clampStr(params.origin, 80),
      marblingGrade: clampStr(params.marblingGrade, 40),
      imageUrl: imgUrl,
      inStock: stockKg > 0,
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

export async function saveCustomer(params: {
  id?: string;
  name: string;
  phone: string;
  email: string;
  document: string;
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
        email: clampStr(params.email, 120),
        document: clampStr(params.document, 24),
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
        email: clampStr(params.email, 120),
        document: clampStr(params.document, 24),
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
        unitLabel: 'pacote',
        origin: clampStr(item.product.origin, 80),
        marblingGrade: clampStr(item.product.marblingGrade, 40),
        imageUrl: clampStr(
          item.product.imageUrl || resolveFallbackImage(item.product.id),
          500
        ),
        inStock: item.product.stockKg > 0,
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
        email: '',
        document: '',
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

export async function wipeTestRecordsIfNeeded(actor: ActivePartnerActor): Promise<void> {
  const wipedKey = 'jer_db_wiped_v5';
  if (localStorage.getItem(wipedKey) === 'true') return;

  try {
    const collectionsToClear = [
      'sales',
      'stockMovements',
      'customers',
      'notifications',
      'customerFeedbacks',
    ];

    for (const colName of collectionsToClear) {
      const snap = await getDocs(query(collection(db, colName), where('storeId', '==', STORE_ID), limit(200)));
      if (!snap.empty) {
        const batch = writeBatch(db);
        for (const docSnap of snap.docs) {
          batch.delete(docSnap.ref);
        }
        await batch.commit();
      }
    }

    const productsSnap = await getDocs(query(collection(db, 'products'), where('storeId', '==', STORE_ID)));
    if (!productsSnap.empty) {
      const pBatch = writeBatch(db);
      for (const docSnap of productsSnap.docs) {
        pBatch.update(docSnap.ref, { stockKg: 0, updatedAt: serverTimestamp() });
      }
      await pBatch.commit();
    }

    const catalogSnap = await getDocs(query(collection(db, 'publicCatalog'), where('storeId', '==', STORE_ID)));
    if (!catalogSnap.empty) {
      const cBatch = writeBatch(db);
      for (const docSnap of catalogSnap.docs) {
        cBatch.update(docSnap.ref, { inStock: false, updatedAt: serverTimestamp() });
      }
      await cBatch.commit();
    }

    localStorage.setItem(wipedKey, 'true');
  } catch (error) {
    console.error('Wipe test records error:', error);
  }
}



