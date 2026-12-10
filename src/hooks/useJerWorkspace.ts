import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { useEffect, useRef, useState } from 'react';
import {
  INITIAL_PUBLIC_SHOWCASE,
  normalizePartnerDisplayName,
} from '../constants/catalogDefaults';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import {
  seedInitialProducts,
  syncDefaultPackagePricingIfOldSeed,
  syncUserSessionAndCheckPartner,
  type ActivePartnerActor,
} from '../services/firestoreService';
import {
  STORE_ID,
  type Customer,
  type CustomerFeedback,
  type Partner,
  type Product,
  type PublicCatalogItem,
  type Sale,
  type StockMovement,
  type StockNotification,
  type StoreOrder,
} from '../types';

export function useJerWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [checkingAccess, setCheckingAccess] = useState(false);
  const [isPartner, setIsPartner] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [activePartner, setActivePartner] = useState<Partner | null>(null);

  const [publicCatalog, setPublicCatalog] = useState<PublicCatalogItem[]>(INITIAL_PUBLIC_SHOWCASE);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [notifications, setNotifications] = useState<StockNotification[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [feedbacks, setFeedbacks] = useState<CustomerFeedback[]>([]);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const priceSyncRanRef = useRef(false);

  // Public storefront showcase listener (safe unauthenticated read of published items only)
  useEffect(() => {
    const q = query(
      collection(db, 'publicCatalog'),
      where('published', '==', true),
      limit(24)
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (!snapshot.empty) {
          const items = snapshot.docs.map((d) => d.data() as PublicCatalogItem);
          setPublicCatalog(items);
        } else {
          setPublicCatalog(INITIAL_PUBLIC_SHOWCASE);
        }
      },
      () => {
        // Fallback silently to initial storefront catalog on public landing page
        setPublicCatalog(INITIAL_PUBLIC_SHOWCASE);
      }
    );
    return unsubscribe;
  }, []);

  // Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setIsPartner(false);
        setIsAdmin(false);
        setActivePartner(null);
        setProducts([]);
        setCustomers([]);
        setSales([]);
        setMovements([]);
        setNotifications([]);
        setPartners([]);
        setFeedbacks([]);
        setOrders([]);
        return;
      }

      setCheckingAccess(true);
      setAuthError(null);
      try {
        const res = await syncUserSessionAndCheckPartner(currentUser);
        setIsPartner(res.isPartner);
        setIsAdmin(res.isAdmin);
        setActivePartner(res.partner);
      } catch (error) {
        console.error('Erro ao validar acesso do sócio:', error);
        setAuthError('Não foi possível validar o perfil de acesso no Firestore.');
        setIsPartner(false);
        setIsAdmin(false);
      } finally {
        setCheckingAccess(false);
      }
    });

    return unsubscribe;
  }, []);

  // Partner workspace Firestore live sync (strictly gated on authReady && user && isPartner)
  useEffect(() => {
    if (!authReady || !user || !isPartner) {
      return;
    }

    setDataLoading(true);

    const unsubProducts = onSnapshot(
      query(collection(db, 'products'), where('storeId', '==', STORE_ID), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Product;
          return {
            ...data,
            id: d.id,
            updatedByName: normalizePartnerDisplayName(data.updatedByName) || data.updatedByName,
          };
        });
        list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        setProducts(list);
        setDataLoading(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'products')
    );

    const unsubCustomers = onSnapshot(
      query(collection(db, 'customers'), where('storeId', '==', STORE_ID), limit(250)),
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Customer;
          return {
            ...data,
            id: d.id,
            createdByName: normalizePartnerDisplayName(data.createdByName) || data.createdByName,
          };
        });
        list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        setCustomers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'customers')
    );

    const unsubSales = onSnapshot(
      query(
        collection(db, 'sales'),
        where('storeId', '==', STORE_ID),
        limit(500)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data() as Sale;
            return {
              ...data,
              id: d.id,
              performedByName:
                normalizePartnerDisplayName(data.performedByName, data.performedByEmail) ||
                data.performedByName,
            };
          })
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setSales(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'sales')
    );

    const unsubMovements = onSnapshot(
      query(
        collection(db, 'stockMovements'),
        where('storeId', '==', STORE_ID),
        limit(300)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data() as StockMovement;
            return {
              ...data,
              id: d.id,
              performedByName:
                normalizePartnerDisplayName(data.performedByName, data.performedByEmail) ||
                data.performedByName,
            };
          })
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setMovements(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'stockMovements')
    );

    const unsubNotifications = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('storeId', '==', STORE_ID),
        limit(100)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data() as StockNotification;
            return {
              ...data,
              id: d.id,
              triggeredByName:
                normalizePartnerDisplayName(data.triggeredByName) || data.triggeredByName,
              acknowledgedByName: data.acknowledgedByName
                ? normalizePartnerDisplayName(data.acknowledgedByName) || data.acknowledgedByName
                : '',
              message: data.message.replace(/\beder\s+inevit[aá]vel\b/gi, 'Eder'),
            };
          })
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    const unsubPartners = onSnapshot(
      query(collection(db, 'partners'), where('storeId', '==', STORE_ID), limit(20)),
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Partner;
          return {
            ...data,
            name: normalizePartnerDisplayName(data.name, data.email) || data.name,
          };
        });
        list.sort((a, b) => {
          if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
          return a.name.localeCompare(b.name, 'pt-BR');
        });
        setPartners(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'partners')
    );

    const unsubFeedbacks = onSnapshot(
      query(
        collection(db, 'customerFeedbacks'),
        where('storeId', '==', STORE_ID),
        limit(200)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            ...(d.data() as CustomerFeedback),
            id: d.id,
          }))
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setFeedbacks(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'customerFeedbacks')
    );

    const unsubOrders = onSnapshot(
      query(
        collection(db, 'storeOrders'),
        where('storeId', '==', STORE_ID),
        limit(200)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            ...(d.data() as StoreOrder),
            id: d.id,
          }))
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setOrders(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'storeOrders')
    );

    return () => {
      unsubProducts();
      unsubCustomers();
      unsubSales();
      unsubMovements();
      unsubNotifications();
      unsubPartners();
      unsubFeedbacks();
      unsubOrders();
    };
  }, [authReady, user, isPartner]);

  const signInWithGoogle = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Falha ao autenticar com o Google.';
      if (!message.includes('popup-closed-by-user')) {
        setAuthError('Não foi possível concluir o login com Google. Tente novamente.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  const actor: ActivePartnerActor | null = user
    ? {
        uid: user.uid,
        name:
          normalizePartnerDisplayName(
            activePartner?.name || user.displayName,
            user.email
          ) ||
          user.email?.split('@')[0] ||
          'Sócio',
        email: (user.email || '').toLowerCase(),
        role: isAdmin ? 'admin' : 'partner',
      }
    : null;

  useEffect(() => {
    if (!authReady || !user || !isPartner || !actor || products.length === 0) return;
    if (priceSyncRanRef.current) return;
    const hasLegacySeed = products.some(
      (p) =>
        (p.id === 'picanha_black' && p.pricePerKg === 149.9) ||
        (p.id === 'contrafile_1953' && p.pricePerKg === 98.9)
    );
    if (!hasLegacySeed) {
      priceSyncRanRef.current = true;
      return;
    }
    priceSyncRanRef.current = true;
    void syncDefaultPackagePricingIfOldSeed(products, actor);
  }, [authReady, user, isPartner, actor, products]);

  const initializeBaseCatalog = async () => {
    if (!actor) return;
    await seedInitialProducts(actor);
  };

  return {
    authReady,
    user,
    authError,
    isSigningIn,
    checkingAccess,
    isPartner,
    isAdmin,
    activePartner,
    actor,
    publicCatalog,
    products,
    customers,
    sales,
    movements,
    notifications,
    partners,
    feedbacks,
    orders,
    dataLoading,
    signInWithGoogle,
    logout,
    initializeBaseCatalog,
  };
}
