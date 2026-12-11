import { useMemo, useState } from 'react';
import {
  Archive,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Eye,
  Link2,
  MessageCircle,
  MessageSquare,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  CUSTOMER_SEGMENT_LABELS,
  formatBRL,
  formatPercent,
  formatQuantityByUnit,
  formatSplitVolume,
  getPaymentMethodLabel,
  normalizePartnerDisplayName,
  normalizePricingUnit,
} from '../../constants/catalogDefaults';
import {
  deleteCustomerFeedback,
  linkFeedbackToCrm,
  phonesMatch,
  saveCustomer,
  type ActivePartnerActor,
} from '../../services/firestoreService';
import {
  BOOTSTRAP_PARTNER_DEFAULTS,
  type Customer,
  type CustomerFeedback,
  type CustomerSegment,
  type Partner,
  type PricingUnit,
  type Product,
  type Sale,
} from '../../types';
import {
  buildAllCustomerOfferSuggestions,
  type CrmOfferSuggestion,
  type CustomerCrmMetrics,
  type OfferCategory,
} from '../../utils/crmOfferSuggestions';

interface CustomersViewProps {
  customers: Customer[];
  sales: Sale[];
  products: Product[];
  feedbacks: CustomerFeedback[];
  partners: Partner[];
  isAdmin: boolean;
  actor: ActivePartnerActor;
}

type CustomerCrmStats = CustomerCrmMetrics;

export function CustomersView({
  customers,
  sales,
  products,
  feedbacks,
  partners,
  isAdmin,
  actor,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [segmentFilter, setSegmentFilter] = useState<string>('all');
  const [productFilter, setProductFilter] = useState<string>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');

  const [selectedCrmCustomer, setSelectedCrmCustomer] = useState<Customer | null>(null);
  const [copiedOfferId, setCopiedOfferId] = useState<string | null>(null);
  const [offerFilter, setOfferFilter] = useState<'all' | OfferCategory>('all');
  const [offersExpanded, setOffersExpanded] = useState(false);

  const [feedbackTab, setFeedbackTab] = useState<'pending' | 'history'>('pending');
  const [linkingFeedbackId, setLinkingFeedbackId] = useState<string | null>(null);
  const [feedbackPartnerChoice, setFeedbackPartnerChoice] = useState<Record<string, string>>({});
  const [feedbackCustomerChoice, setFeedbackCustomerChoice] = useState<Record<string, string>>({});
  const [feedbackActionError, setFeedbackActionError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    phone: '',
    purchasedCut: '',
    neighborhood: '',
    city: '',
    segment: 'Cliente Final' as CustomerSegment,
    notes: '',
  });

  const customerCutOptions = useMemo(() => {
    const list = Array.from(new Set(products.map((p) => p.name.trim()).filter(Boolean)));
    if (list.length === 0) {
      list.push('Picanha Black', 'Contrafilé 1953');
    }
    const standard = [
      ...list,
      'Picanha Black & Contrafilé 1953',
      'Ainda não comprei',
    ];
    if (form.purchasedCut && !standard.includes(form.purchasedCut)) {
      standard.push(form.purchasedCut);
    }
    return standard;
  }, [products, form.purchasedCut]);

  const productUnitMap = useMemo(() => {
    const map = new Map<string, PricingUnit>();
    for (const p of products) {
      map.set(p.id, normalizePricingUnit(p.unitLabel));
    }
    return map;
  }, [products]);

  // Compute CRM purchase breakdown per customer from live sales
  const crmByCustomerId = useMemo(() => {
    const map = new Map<string, CustomerCrmStats>();
    const todayMs = new Date().setHours(0, 0, 0, 0);

    for (const c of customers) {
      const custSales = sales.filter(
        (s) =>
          s.customerId === c.id ||
          (!s.customerId && s.customerName.trim().toLowerCase() === c.name.trim().toLowerCase())
      );

      const prodMap = new Map<string, CustomerCrmStats['productBreakdown'][number]>();
      const distinctOrders = new Set<string>();
      let latestDate: string | null = null;
      let totalPackages = 0;
      let totalSpent = 0;

      for (const s of custSales) {
        totalPackages += s.quantityKg;
        totalSpent += s.totalRevenue;
        distinctOrders.add(s.orderRef || s.id);
        if (!latestDate || s.saleDate > latestDate) {
          latestDate = s.saleDate;
        }

        const unit = normalizePricingUnit(s.unitLabel || productUnitMap.get(s.productId));
        const prevProd = prodMap.get(s.productId) || {
          productId: s.productId,
          productName: s.productName,
          totalPackages: 0,
          totalRevenue: 0,
          ordersCount: 0,
          unitLabel: unit,
        };
        prevProd.totalPackages += s.quantityKg;
        prevProd.totalRevenue += s.totalRevenue;
        prevProd.ordersCount += 1;
        prodMap.set(s.productId, prevProd);
      }

      const effectiveOrdersCount = Math.max(c.ordersCount || 0, distinctOrders.size);
      const effectiveTotalPackages = Math.max(c.totalKgBought || 0, totalPackages);
      const effectiveTotalSpent = Math.max(c.totalSpent || 0, totalSpent);

      let daysSince: number | null = null;
      if (latestDate) {
        const lastMs = new Date(`${latestDate}T00:00:00`).getTime();
        if (Number.isFinite(lastMs)) {
          daysSince = Math.max(0, Math.floor((todayMs - lastMs) / (1000 * 60 * 60 * 24)));
        }
      }

      map.set(c.id, {
        sales: custSales,
        productBreakdown: Array.from(prodMap.values()).sort(
          (a, b) => b.totalRevenue - a.totalRevenue
        ),
        lastPurchaseDate: latestDate,
        daysSinceLastPurchase: daysSince,
        totalPackages: effectiveTotalPackages,
        totalSpent: effectiveTotalSpent,
        ordersCount: effectiveOrdersCount,
        avgTicket:
          effectiveOrdersCount > 0 ? effectiveTotalSpent / effectiveOrdersCount : 0,
      });
    }

    return map;
  }, [customers, sales, productUnitMap]);

  const formatStatsVolume = (stats?: CustomerCrmStats | null): string => {
    if (!stats) return formatQuantityByUnit(0, 'pacote');
    if (stats.productBreakdown.length === 0) {
      return formatQuantityByUnit(stats.totalPackages, 'pacote');
    }
    let kg = 0;
    let pkg = 0;
    for (const item of stats.productBreakdown) {
      if (normalizePricingUnit(item.unitLabel || productUnitMap.get(item.productId)) === 'kg') {
        kg += item.totalPackages;
      } else {
        pkg += item.totalPackages;
      }
    }
    return formatSplitVolume(kg, pkg);
  };

  const currentActorShortName = normalizePartnerDisplayName(actor.name, actor.email) || actor.name;

  const getCustomerOwnerName = (customer: Customer): string =>
    normalizePartnerDisplayName(customer.createdByName) || 'Sócio';

  const matchesOwnerFilter = (customer: Customer): boolean => {
    if (ownerFilter === 'all') return true;
    const owner = getCustomerOwnerName(customer).toLowerCase();
    if (ownerFilter === '__mine__') {
      return (
        customer.createdByUid === actor.uid ||
        owner === currentActorShortName.toLowerCase()
      );
    }
    return owner === ownerFilter.toLowerCase();
  };

  const customerOwnerOptions = useMemo(() => {
    const names = new Set<string>();
    for (const c of customers) {
      const normalized = normalizePartnerDisplayName(c.createdByName);
      if (normalized) names.add(normalized);
    }
    for (const info of Object.values(BOOTSTRAP_PARTNER_DEFAULTS)) {
      names.add(info.name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [customers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (segmentFilter !== 'all' && c.segment !== segmentFilter) return false;
      if (!matchesOwnerFilter(c)) return false;

      if (productFilter !== 'all') {
        const stats = crmByCustomerId.get(c.id);
        const boughtProduct = stats?.productBreakdown.some(
          (p) => p.productId === productFilter
        );
        if (!boughtProduct) return false;
      }

      if (!q) return true;
      const stats = crmByCustomerId.get(c.id);
      const boughtNames = stats?.productBreakdown.map((p) => p.productName.toLowerCase()).join(' ') || '';
      const ownerName = getCustomerOwnerName(c).toLowerCase();

      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.purchasedCut.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        ownerName.includes(q) ||
        boughtNames.includes(q)
      );
    });
  }, [customers, search, segmentFilter, productFilter, ownerFilter, crmByCustomerId, actor.uid, currentActorShortName]);

  const crmOverview = useMemo(() => {
    let recurring = 0;
    let linkedRevenue = 0;
    for (const c of customers) {
      const s = crmByCustomerId.get(c.id);
      if (s) {
        if (s.ordersCount >= 2) recurring += 1;
        linkedRevenue += s.totalSpent;
      }
    }
    return { recurring, linkedRevenue };
  }, [customers, crmByCustomerId]);

  const partnerOptions = useMemo(() => {
    const map = new Map<string, { email: string; name: string }>();
    for (const [email, info] of Object.entries(BOOTSTRAP_PARTNER_DEFAULTS)) {
      map.set(email, { email, name: info.name });
    }
    for (const p of partners) {
      if (p.active) {
        map.set(p.email.toLowerCase(), { email: p.email.toLowerCase(), name: p.name });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [partners]);

  const pendingFeedbacks = useMemo(
    () => feedbacks.filter((f) => f.status === 'pending'),
    [feedbacks]
  );

  const historyFeedbacks = useMemo(
    () => feedbacks.filter((f) => f.status !== 'pending'),
    [feedbacks]
  );

  const findCustomerByFeedbackPhone = (phone: string): Customer | undefined =>
    customers.find((c) => phonesMatch(c.phone, phone));

  const feedbacksByCustomerId = useMemo(() => {
    const map = new Map<string, CustomerFeedback[]>();
    for (const c of customers) {
      const matches = feedbacks.filter(
        (f) =>
          f.linkedCustomerId === c.id ||
          (f.status === 'pending' && phonesMatch(f.phone, c.phone))
      );
      map.set(c.id, matches);
    }
    return map;
  }, [customers, feedbacks]);

  const offerSuggestions = useMemo(
    () =>
      buildAllCustomerOfferSuggestions(
        customers,
        crmByCustomerId,
        products,
        feedbacksByCustomerId
      ),
    [customers, crmByCustomerId, products, feedbacksByCustomerId]
  );

  const offerByCustomerId = useMemo(() => {
    const map = new Map<string, CrmOfferSuggestion>();
    for (const item of offerSuggestions) {
      map.set(item.customer.id, item);
    }
    return map;
  }, [offerSuggestions]);

  const ownerFilteredOffers = useMemo(
    () => offerSuggestions.filter((o) => matchesOwnerFilter(o.customer)),
    [offerSuggestions, ownerFilter, actor.uid, currentActorShortName]
  );

  const filteredOffers = useMemo(() => {
    if (offerFilter === 'all') return ownerFilteredOffers;
    return ownerFilteredOffers.filter((o) => o.category === offerFilter);
  }, [ownerFilteredOffers, offerFilter]);

  const visibleOffers = offersExpanded ? filteredOffers : filteredOffers.slice(0, 3);

  const offerCategoryCounts = useMemo(() => {
    const counts: Record<OfferCategory, number> = {
      recovery: 0,
      reactivation: 0,
      cross_sell: 0,
      loyalty_combo: 0,
      first_order: 0,
    };
    for (const o of ownerFilteredOffers) {
      counts[o.category] += 1;
    }
    return counts;
  }, [ownerFilteredOffers]);

  const handleLinkFeedback = async (
    fb: CustomerFeedback,
    explicitTargetMode?: string,
    explicitPartnerEmail?: string
  ) => {
    setFeedbackActionError(null);
    setLinkingFeedbackId(fb.id);
    try {
      const matched = findCustomerByFeedbackPhone(fb.phone);
      const selectedMode =
        explicitTargetMode ??
        feedbackCustomerChoice[fb.id] ??
        (matched ? matched.id : '__create_new__');

      const selectedPartnerEmail =
        explicitPartnerEmail ??
        feedbackPartnerChoice[fb.id] ??
        actor.email;
      const partnerEntry =
        partnerOptions.find((p) => p.email === selectedPartnerEmail) || {
          email: actor.email,
          name: actor.name,
        };

      const targetCustomer =
        selectedMode !== '__create_new__' && selectedMode !== '__partner_only__'
          ? customers.find((c) => c.id === selectedMode) || null
          : null;

      await linkFeedbackToCrm({
        feedback: fb,
        targetCustomer,
        createCustomerFromFeedback: selectedMode === '__create_new__',
        assignedPartnerEmail: partnerEntry.email,
        assignedPartnerName: partnerEntry.name,
        status: 'linked',
        actor,
      });
    } catch (err) {
      setFeedbackActionError(
        err instanceof Error ? err.message : 'Não foi possível vincular o feedback.'
      );
    } finally {
      setLinkingFeedbackId(null);
    }
  };

  const handleArchiveFeedback = async (fb: CustomerFeedback) => {
    setFeedbackActionError(null);
    setLinkingFeedbackId(fb.id);
    try {
      await linkFeedbackToCrm({
        feedback: fb,
        targetCustomer: null,
        createCustomerFromFeedback: false,
        assignedPartnerEmail: fb.assignedPartnerEmail || '',
        assignedPartnerName: fb.assignedPartnerName || '',
        status: 'archived',
        actor,
      });
    } catch (err) {
      setFeedbackActionError(
        err instanceof Error ? err.message : 'Não foi possível arquivar o feedback.'
      );
    } finally {
      setLinkingFeedbackId(null);
    }
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    setFeedbackActionError(null);
    setLinkingFeedbackId(feedbackId);
    try {
      await deleteCustomerFeedback(feedbackId);
    } catch (err) {
      setFeedbackActionError(
        err instanceof Error ? err.message : 'Erro ao excluir feedback.'
      );
    } finally {
      setLinkingFeedbackId(null);
    }
  };

  const openCreateModal = () => {
    setEditingCustomer(null);
    setForm({
      name: '',
      phone: '',
      purchasedCut: '',
      neighborhood: '',
      city: '',
      segment: 'Cliente Final',
      notes: '',
    });
    setErrorMsg(null);
    setModalOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setForm({
      name: customer.name,
      phone: customer.phone,
      purchasedCut: customer.purchasedCut || '',
      neighborhood: customer.neighborhood,
      city: customer.city,
      segment: customer.segment,
      notes: customer.notes,
    });
    setErrorMsg(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await saveCustomer({
        id: editingCustomer?.id,
        ...form,
        actor,
      });
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar cliente.');
    } finally {
      setSaving(false);
    }
  };

  const selectedStats = selectedCrmCustomer
    ? crmByCustomerId.get(selectedCrmCustomer.id) || null
    : null;

  const selectedOffer = selectedCrmCustomer
    ? offerByCustomerId.get(selectedCrmCustomer.id) || null
    : null;

  const handleCopyOfferMessage = async (offerKey: string, message: string) => {
    try {
      await navigator.clipboard.writeText(message);
      setCopiedOfferId(offerKey);
      setTimeout(() => {
        setCopiedOfferId((curr) => (curr === offerKey ? null : curr));
      }, 2500);
    } catch {
      setCopiedOfferId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-50">
            CRM & Registro de Clientes
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Acompanhe o histórico completo do que cada cliente comprou, cortes favoritos, ticket médio e frequência de recompra.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 min-h-[44px] sm:min-h-0 py-2.5 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Novo Cliente
        </button>
      </div>

      {/* CRM Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">Base Cadastrada</p>
          <p className="font-mono-tabular text-xl font-bold text-stone-900 dark:text-stone-50 mt-1">
            {customers.length} clientes
          </p>
        </div>
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">Clientes Recorrentes (2+ pedidos)</p>
          <p className="font-mono-tabular text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {crmOverview.recurring}
          </p>
        </div>
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4">
          <p className="text-xs text-stone-500 dark:text-stone-400">Receita Vinculada ao CRM</p>
          <p className="font-mono-tabular text-xl font-bold text-stone-900 dark:text-stone-50 mt-1">
            {formatBRL(crmOverview.linkedRevenue)}
          </p>
        </div>
      </div>

      {/* CRM Offer Suggestions Panel */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-stone-200 dark:border-stone-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  Sugestões de Ofertas do CRM
                </h3>
                <span className="font-mono-tabular text-[11px] font-semibold px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200/70 dark:border-red-900/60">
                  {ownerFilteredOffers.length} {ownerFilteredOffers.length === 1 ? 'oportunidade' : 'oportunidades'}
                </span>
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Recomendações automáticas com identificação do sócio que cadastrou o cliente para envio direto sem dúvidas.
              </p>
            </div>
          </div>

          {offerSuggestions.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 max-w-full">
              <select
                value={ownerFilter}
                onChange={(e) => setOwnerFilter(e.target.value)}
                aria-label="Filtrar ofertas por sócio do cadastro"
                className="w-full sm:w-auto min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 text-sm sm:text-xs font-medium"
              >
                <option value="all">Todos os sócios</option>
                <option value="__mine__">Meus cadastros ({currentActorShortName})</option>
                {customerOwnerOptions.map((ownerName) => (
                  <option key={ownerName} value={ownerName}>
                    Cadastro: {ownerName}
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-800 rounded-lg max-w-full">
                <button
                  type="button"
                  onClick={() => {
                    setOfferFilter('all');
                    setOffersExpanded(false);
                  }}
                  className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    offerFilter === 'all'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  Todas ({ownerFilteredOffers.length})
                </button>
              {offerCategoryCounts.reactivation > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOfferFilter('reactivation');
                    setOffersExpanded(true);
                  }}
                  className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    offerFilter === 'reactivation'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  Recompra ({offerCategoryCounts.reactivation})
                </button>
              )}
              {offerCategoryCounts.cross_sell > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOfferFilter('cross_sell');
                    setOffersExpanded(true);
                  }}
                  className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    offerFilter === 'cross_sell'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  Outro Corte ({offerCategoryCounts.cross_sell})
                </button>
              )}
              {offerCategoryCounts.loyalty_combo > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOfferFilter('loyalty_combo');
                    setOffersExpanded(true);
                  }}
                  className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    offerFilter === 'loyalty_combo'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  Combo VIP ({offerCategoryCounts.loyalty_combo})
                </button>
              )}
              {offerCategoryCounts.first_order > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOfferFilter('first_order');
                    setOffersExpanded(true);
                  }}
                  className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    offerFilter === 'first_order'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  1º Pedido ({offerCategoryCounts.first_order})
                </button>
              )}
              {offerCategoryCounts.recovery > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOfferFilter('recovery');
                    setOffersExpanded(true);
                  }}
                  className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    offerFilter === 'recovery'
                      ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  Atenção ({offerCategoryCounts.recovery})
                </button>
              )}
                </div>
            </div>
          )}
        </div>

        {offerSuggestions.length === 0 ? (
          <div className="p-6 text-center text-xs text-stone-500 dark:text-stone-400">
            Cadastre clientes e registre vendas ou feedbacks para o CRM gerar sugestões personalizadas de ofertas.
          </div>
        ) : filteredOffers.length === 0 ? (
          <div className="p-6 text-center text-xs text-stone-500 dark:text-stone-400">
            Nenhuma sugestão nesta categoria no momento.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 p-4 sm:p-5">
              {visibleOffers.map((offer) => {
                const isCopied = copiedOfferId === offer.id;
                const priorityBorder =
                  offer.priority === 'high'
                    ? 'border-l-4 border-l-red-700 dark:border-l-red-500'
                    : offer.priority === 'medium'
                      ? 'border-l-4 border-l-amber-500'
                      : 'border-l-4 border-l-emerald-600 dark:border-l-emerald-500';

                return (
                  <div
                    key={offer.id}
                    className={`rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/50 p-4 flex flex-col justify-between gap-3.5 min-w-0 ${priorityBorder}`}
                  >
                    <div className="space-y-2.5 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-red-800 dark:text-red-400 block">
                            {offer.categoryLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCrmCustomer(offer.customer);
                              setCopiedOfferId(null);
                            }}
                            className="text-left text-sm font-bold text-stone-900 dark:text-stone-100 hover:text-red-800 dark:hover:text-red-400 transition-colors cursor-pointer break-words block max-w-full mt-0.5"
                          >
                            {offer.customer.name}
                          </button>
                          <p className="text-[11px] text-stone-500 dark:text-stone-400">
                            {CUSTOMER_SEGMENT_LABELS[offer.customer.segment]}
                            {offer.customer.city ? ` · ${offer.customer.city}` : ''}
                          </p>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-50 block">
                            {formatBRL(offer.suggestedValue)}
                          </span>
                          <span className="text-[11px] text-stone-500 dark:text-stone-400">
                            {offer.priorityLabel}
                          </span>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 space-y-1">
                        <p className="text-xs font-bold text-stone-900 dark:text-stone-100 break-words">
                          {offer.offerTitle}
                        </p>
                        <p className="text-[11px] text-stone-600 dark:text-stone-300 leading-relaxed break-words">
                          {offer.offerSummary}
                        </p>
                      </div>

                      <div className="space-y-1 text-[11px]">
                        <p className="text-stone-600 dark:text-stone-300 leading-relaxed break-words">
                          <strong className="text-stone-800 dark:text-stone-100">Base CRM:</strong>{' '}
                          {offer.crmReason}
                        </p>
                        <p className="text-stone-600 dark:text-stone-300">
                          <strong className="text-stone-800 dark:text-stone-100">Sócio do cadastro:</strong>{' '}
                          <span
                            className={
                              offer.ownerPartnerName &&
                              offer.ownerPartnerName.toLowerCase() === currentActorShortName.toLowerCase()
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'font-semibold text-stone-800 dark:text-stone-100'
                            }
                          >
                            {offer.ownerPartnerName || 'Sócio'}
                            {offer.ownerPartnerName &&
                            offer.ownerPartnerName.toLowerCase() === currentActorShortName.toLowerCase()
                              ? ' (Você)'
                              : ''}
                          </span>
                        </p>
                        <p
                          className={`font-medium ${
                            offer.hasInStockProducts
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {offer.stockStatusText}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-stone-200/70 dark:border-stone-800">
                      {offer.whatsappHref ? (
                        <a
                          href={offer.whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          Enviar WhatsApp
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEditModal(offer.customer)}
                          className="flex-1 min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 text-xs font-medium cursor-pointer whitespace-nowrap"
                        >
                          Adicionar Tel.
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopyOfferMessage(offer.id, offer.whatsappMessage)}
                        className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-stone-50 dark:text-stone-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-700 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {isCopied ? 'Copiada!' : 'Copiar Texto'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredOffers.length > 3 && (
              <div className="px-4 sm:px-5 pb-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setOffersExpanded((prev) => !prev)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 text-xs font-semibold transition-colors cursor-pointer"
                >
                  {offersExpanded ? (
                    <>
                      <ChevronUp className="w-4 h-4" />
                      Mostrar menos sugestões
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-4 h-4" />
                      Ver todas as {filteredOffers.length} sugestões
                    </>
                  )}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Vitrine Feedbacks & Admin Manual Linking Queue */}
      {feedbacks.length > 0 && (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <MessageSquare className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                  Feedbacks Recebidos na Vitrine
                </h3>
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Feedbacks de clientes já cadastrados combinam pelo telefone; novos contatos aguardam o admin vincular ao responsável.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto p-1 rounded-lg bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setFeedbackTab('pending')}
                className={`px-3 min-h-[38px] sm:min-h-0 py-1.5 rounded-md text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap ${
                  feedbackTab === 'pending'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                Aguardando ({pendingFeedbacks.length})
              </button>
              <button
                type="button"
                onClick={() => setFeedbackTab('history')}
                className={`px-3 min-h-[38px] sm:min-h-0 py-1.5 rounded-md text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap ${
                  feedbackTab === 'history'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                    : 'text-stone-600 dark:text-stone-400'
                }`}
              >
                Vinculados ({historyFeedbacks.length})
              </button>
            </div>
          </div>

          {feedbackActionError && (
            <p className="mx-4 mt-3 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-lg">
              {feedbackActionError}
            </p>
          )}

          {feedbackTab === 'pending' ? (
            pendingFeedbacks.length === 0 ? (
              <div className="p-6 text-center text-xs text-stone-500 dark:text-stone-400">
                Nenhum feedback aguardando vinculação no momento.
              </div>
            ) : (
              <div className="divide-y divide-stone-100 dark:divide-stone-800">
                {pendingFeedbacks.map((fb) => {
                  const matchedCustomer = findCustomerByFeedbackPhone(fb.phone);
                  const chosenMode =
                    feedbackCustomerChoice[fb.id] ??
                    (matchedCustomer ? matchedCustomer.id : '__create_new__');
                  const chosenPartnerEmail =
                    feedbackPartnerChoice[fb.id] ?? actor.email;
                  const createdLabel = fb.createdAt?.toDate?.()
                    ? fb.createdAt.toDate().toLocaleDateString('pt-BR')
                    : 'Recente';

                  return (
                    <div key={fb.id} className="p-4 sm:p-5 space-y-3 text-xs">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-stone-900 dark:text-stone-100">
                              {fb.customerName}
                            </span>
                            <span className="font-mono-tabular text-stone-500 dark:text-stone-400">
                              {fb.phone}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-amber-500 font-mono-tabular font-semibold">
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                              {fb.rating}/5
                            </span>
                            <span className="text-[11px] text-stone-400 font-mono-tabular">
                              {createdLabel}
                            </span>
                          </div>

                          {matchedCustomer ? (
                            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Cliente encontrado no CRM pelo telefone: {matchedCustomer.name}
                            </p>
                          ) : (
                            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Novo contato (ainda não comprou conosco) · Aguardando admin vincular ao responsável
                            </p>
                          )}
                        </div>
                      </div>

                      {fb.purchasedCut && (
                        <p className="text-[11px] font-medium text-stone-600 dark:text-stone-300">
                          Corte informado: <span className="text-stone-900 dark:text-stone-100">{fb.purchasedCut}</span>
                        </p>
                      )}

                      <p className="text-xs text-stone-700 dark:text-stone-200 bg-stone-50 dark:bg-stone-950/60 border border-stone-200/80 dark:border-stone-800 rounded-lg p-3 leading-relaxed break-words">
                        “{fb.message}”
                      </p>

                      {isAdmin ? (
                        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5 pt-1">
                          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                            <div className="min-w-0">
                              <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                                Vincular Cliente no CRM
                              </label>
                              <select
                                value={chosenMode}
                                onChange={(e) =>
                                  setFeedbackCustomerChoice((prev) => ({
                                    ...prev,
                                    [fb.id]: e.target.value,
                                  }))
                                }
                                className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-100 text-sm sm:text-xs"
                              >
                                <option value="__create_new__">
                                  + Cadastrar novo cliente na base ({fb.customerName})
                                </option>
                                <option value="__partner_only__">
                                  Vincular somente ao responsável (sem criar cliente)
                                </option>
                                {customers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    Cliente: {c.name} ({c.phone || 'sem tel.'})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="min-w-0">
                              <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                                Sócio Responsável
                              </label>
                              <select
                                value={chosenPartnerEmail}
                                onChange={(e) =>
                                  setFeedbackPartnerChoice((prev) => ({
                                    ...prev,
                                    [fb.id]: e.target.value,
                                  }))
                                }
                                className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-100 text-sm sm:text-xs"
                              >
                                {partnerOptions.map((p) => (
                                  <option key={p.email} value={p.email}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 lg:self-end">
                            <button
                              type="button"
                              disabled={linkingFeedbackId === fb.id}
                              onClick={() => handleLinkFeedback(fb)}
                              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] sm:min-h-[38px] rounded-lg bg-red-800 hover:bg-red-700 disabled:opacity-60 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {chosenMode === '__create_new__' ? (
                                <UserPlus className="w-3.5 h-3.5" />
                              ) : (
                                <Link2 className="w-3.5 h-3.5" />
                              )}
                              {linkingFeedbackId === fb.id ? 'Salvando...' : 'Vincular'}
                            </button>
                            <button
                              type="button"
                              disabled={linkingFeedbackId === fb.id}
                              onClick={() => handleArchiveFeedback(fb)}
                              title="Arquivar feedback"
                              aria-label={`Arquivar feedback de ${fb.customerName}`}
                              className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg border border-stone-300 dark:border-stone-700 text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
                            >
                              <Archive className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={linkingFeedbackId === fb.id}
                              onClick={() => handleDeleteFeedback(fb.id)}
                              title="Excluir feedback"
                              aria-label={`Excluir feedback de ${fb.customerName}`}
                              className="min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-lg border border-stone-300 dark:border-stone-700 text-stone-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11px] text-stone-400">
                          Aguardando um Sócio Administrador vincular manualmente ao responsável.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : historyFeedbacks.length === 0 ? (
            <div className="p-6 text-center text-xs text-stone-500 dark:text-stone-400">
              Nenhum feedback vinculado ainda.
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800 max-h-96 overflow-y-auto">
              {historyFeedbacks.map((fb) => (
                <div key={fb.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-stone-900 dark:text-stone-100">
                        {fb.customerName}
                      </span>
                      <span className="font-mono-tabular text-stone-500 dark:text-stone-400">
                        {fb.phone}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-amber-500 font-mono-tabular font-semibold">
                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                        {fb.rating}/5
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {fb.linkedCustomerName && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-medium">
                          CRM: {fb.linkedCustomerName}
                        </span>
                      )}
                      {fb.assignedPartnerName && (
                        <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-200 font-medium">
                          Responsável: {fb.assignedPartnerName}
                        </span>
                      )}
                      {fb.status === 'archived' && (
                        <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-500">
                          Arquivado
                        </span>
                      )}
                    </div>
                  </div>
                  {fb.purchasedCut && (
                    <p className="text-[11px] font-medium text-stone-600 dark:text-stone-300">
                      Corte informado: <span className="text-stone-900 dark:text-stone-100">{fb.purchasedCut}</span>
                    </p>
                  )}
                  <p className="text-stone-600 dark:text-stone-300 leading-relaxed break-words">
                    “{fb.message}”
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Search, Product Bought Filter & Segment Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              placeholder="Buscar por nome, telefone, cidade ou corte..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-0 pl-10 pr-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-red-800"
            />
          </div>

          <select
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            aria-label="Filtrar por corte comprado"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200 text-sm sm:text-xs font-medium"
          >
            <option value="all">Todos os cortes comprados</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                Comprou {p.name}
              </option>
            ))}
          </select>

          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            aria-label="Filtrar por sócio do cadastro"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-200 text-sm sm:text-xs font-medium"
          >
            <option value="all">Todos os sócios</option>
            <option value="__mine__">Meus clientes ({currentActorShortName})</option>
            {customerOwnerOptions.map((ownerName) => (
              <option key={ownerName} value={ownerName}>
                Sócio: {ownerName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-lg max-w-full">
          <button
            type="button"
            onClick={() => setSegmentFilter('all')}
            className={`px-3 min-h-[38px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              segmentFilter === 'all'
                ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
            }`}
          >
            Todos ({customers.length})
          </button>
          {(Object.keys(CUSTOMER_SEGMENT_LABELS) as CustomerSegment[]).map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSegmentFilter(seg)}
              className={`px-3 min-h-[38px] sm:min-h-0 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                segmentFilter === seg
                  ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-sm'
                  : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
              }`}
            >
              {CUSTOMER_SEGMENT_LABELS[seg]}
            </button>
          ))}
        </div>
      </div>

      {/* Customers Cards (Mobile) + Table (Desktop) */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <UserCheck className="w-8 h-8 text-stone-400 mx-auto" />
            <p className="text-sm text-stone-500 dark:text-stone-400">
              {customers.length === 0
                ? 'Nenhum cliente cadastrado ainda. Registre seu primeiro cliente para construir seu histórico CRM.'
                : 'Nenhum cliente encontrado para os filtros aplicados.'}
            </p>
            {customers.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Cadastrar Primeiro Cliente
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile CRM Cards */}
            <div className="md:hidden divide-y divide-stone-100 dark:divide-stone-800">
              {filtered.map((customer) => {
                const stats = crmByCustomerId.get(customer.id);
                const customerOffer = offerByCustomerId.get(customer.id);
                const boughtSummary =
                  stats && stats.productBreakdown.length > 0
                    ? stats.productBreakdown
                        .map(
                          (p) =>
                            `${p.productName} (${formatQuantityByUnit(p.totalPackages, p.unitLabel || productUnitMap.get(p.productId))})`
                        )
                        .join(' · ')
                    : 'Sem compras registradas';

                return (
                  <div key={customer.id} className="p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-stone-900 dark:text-stone-100 break-words leading-snug">
                          {customer.name}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400">
                          {CUSTOMER_SEGMENT_LABELS[customer.segment]}
                          {customer.city ? ` · ${customer.city}` : ''}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400">
                          Cadastro: <span className="font-medium text-stone-700 dark:text-stone-200">{getCustomerOwnerName(customer)}</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100">
                          {formatBRL(stats?.totalSpent || 0)}
                        </p>
                        <p className="font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400">
                          {stats?.ordersCount || 0} ped. · {formatStatsVolume(stats)}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px]">
                      {customer.phone && (
                        <p className="text-stone-500 dark:text-stone-400 break-words">
                          {customer.phone}
                        </p>
                      )}
                      {customer.purchasedCut && (
                        <p className="text-red-800 dark:text-red-400 font-medium break-words">
                          Carne: {customer.purchasedCut}
                        </p>
                      )}
                      <p
                        className={
                          stats && stats.productBreakdown.length > 0
                            ? 'text-stone-800 dark:text-stone-200 font-medium break-words'
                            : 'text-stone-400'
                        }
                      >
                        Comprou: {boughtSummary}
                      </p>
                      {customerOffer && (
                        <p className="text-red-800 dark:text-red-400 font-medium break-words">
                          Oferta sugerida: {customerOffer.offerTitle} ({formatBRL(customerOffer.suggestedValue)})
                        </p>
                      )}
                      {stats?.lastPurchaseDate && (
                        <p className="font-mono-tabular text-stone-500 dark:text-stone-400">
                          Última compra: {stats.lastPurchaseDate}
                          {stats.daysSinceLastPurchase !== null
                            ? stats.daysSinceLastPurchase === 0
                              ? ' (Hoje)'
                              : ` (há ${stats.daysSinceLastPurchase}d)`
                            : ''}
                        </p>
                      )}
                      {(feedbacksByCustomerId.get(customer.id)?.length || 0) > 0 && (
                        <p className="text-amber-700 dark:text-amber-400 font-medium">
                          {feedbacksByCustomerId.get(customer.id)?.length} feedback(s) no CRM
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCrmCustomer(customer);
                          setCopiedOfferId(null);
                        }}
                        className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-950 text-xs font-semibold cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                        Ver CRM & Oferta
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(customer)}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 text-xs font-medium cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                        Editar
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 dark:bg-stone-950/60 text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-stone-800">
                  <tr>
                    <th className="py-3 px-4 font-medium">Cliente & Segmento</th>
                    <th className="py-3 px-4 font-medium">Contato</th>
                    <th className="py-3 px-4 font-medium">O que Comprou (Cortes)</th>
                    <th className="py-3 px-4 font-medium">Última Compra</th>
                    <th className="py-3 px-4 font-medium text-right">Pedidos</th>
                    <th className="py-3 px-4 font-medium text-right">Volume Comprado</th>
                    <th className="py-3 px-4 font-medium text-right">Total Comprado</th>
                    <th className="py-3 px-4 font-medium text-right">CRM / Editar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {filtered.map((customer) => {
                    const stats = crmByCustomerId.get(customer.id);
                    const customerOffer = offerByCustomerId.get(customer.id);
                    const boughtSummary =
                      stats && stats.productBreakdown.length > 0
                        ? stats.productBreakdown
                            .map(
                              (p) =>
                                `${p.productName} (${formatQuantityByUnit(p.totalPackages, p.unitLabel || productUnitMap.get(p.productId))})`
                            )
                            .join(' · ')
                        : 'Sem compras registradas';

                    return (
                      <tr
                        key={customer.id}
                        className="hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors"
                      >
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCrmCustomer(customer);
                              setCopiedOfferId(null);
                            }}
                            className="text-left group cursor-pointer"
                          >
                            <p className="font-semibold text-stone-900 dark:text-stone-100 group-hover:text-red-800 dark:group-hover:text-red-400 transition-colors">
                              {customer.name}
                            </p>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400">
                              {CUSTOMER_SEGMENT_LABELS[customer.segment]}
                              {customer.city ? ` · ${customer.city}` : ''}
                            </p>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400">
                              Sócio: <span className="font-medium text-stone-700 dark:text-stone-200">{getCustomerOwnerName(customer)}</span>
                            </p>
                          </button>
                        </td>
                        <td className="py-3.5 px-4 text-stone-600 dark:text-stone-300">
                          <p className="font-mono-tabular">{customer.phone || '—'}</p>
                          <p className="text-[11px] text-stone-500 dark:text-stone-400 font-medium">{customer.purchasedCut || '—'}</p>
                        </td>
                        <td className="py-3.5 px-4 max-w-xs">
                          <p
                            className={`text-xs truncate ${
                              stats && stats.productBreakdown.length > 0
                                ? 'text-stone-800 dark:text-stone-200 font-medium'
                                : 'text-stone-400'
                            }`}
                            title={boughtSummary}
                          >
                            {boughtSummary}
                          </p>
                          {customerOffer && (
                            <p
                              className="text-[11px] text-red-800 dark:text-red-400 font-medium truncate mt-0.5"
                              title={`${customerOffer.offerTitle} · ${formatBRL(customerOffer.suggestedValue)}`}
                            >
                              Oferta: {customerOffer.offerTitle}
                            </p>
                          )}
                          {customer.notes && (
                            <p className="text-[11px] text-stone-400 truncate mt-0.5">
                              Obs: {customer.notes}
                            </p>
                          )}
                          {(feedbacksByCustomerId.get(customer.id)?.length || 0) > 0 && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium mt-0.5">
                              {feedbacksByCustomerId.get(customer.id)?.length} feedback(s) registrado(s)
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono-tabular text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {stats?.lastPurchaseDate ? (
                            <div>
                              <span>{stats.lastPurchaseDate}</span>
                              {stats.daysSinceLastPurchase !== null && (
                                <p className="text-[11px] text-stone-400">
                                  {stats.daysSinceLastPurchase === 0
                                    ? 'Hoje'
                                    : `há ${stats.daysSinceLastPurchase}d`}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-stone-400">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-700 dark:text-stone-300">
                          {stats?.ordersCount || 0}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-700 dark:text-stone-300">
                          {formatStatsVolume(stats)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-stone-900 dark:text-stone-100">
                          {formatBRL(stats?.totalSpent || 0)}
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCrmCustomer(customer);
                                setCopiedOfferId(null);
                              }}
                              aria-label={`Ver histórico CRM de ${customer.name}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 text-[11px] font-medium transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              CRM
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(customer)}
                              aria-label={`Editar ${customer.name}`}
                              className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Drawer: Perfil CRM & Histórico Completo do Cliente */}
      {selectedCrmCustomer && selectedStats && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="crm-drawer-title"
          onClick={() => setSelectedCrmCustomer(null)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-stone-900 border-l border-stone-200 dark:border-stone-800 h-[100dvh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 break-words">
                  {CUSTOMER_SEGMENT_LABELS[selectedCrmCustomer.segment]} · Cadastro por{' '}
                  <span className="text-stone-800 dark:text-stone-200 font-semibold">
                    {getCustomerOwnerName(selectedCrmCustomer)}
                  </span>
                </p>
                <h3
                  id="crm-drawer-title"
                  className="text-lg font-bold text-stone-900 dark:text-stone-50 mt-0.5 break-words leading-snug"
                >
                  {selectedCrmCustomer.name}
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 break-words">
                  {[
                    selectedCrmCustomer.phone,
                    selectedCrmCustomer.purchasedCut ? `Carne: ${selectedCrmCustomer.purchasedCut}` : '',
                    [selectedCrmCustomer.neighborhood, selectedCrmCustomer.city]
                      .filter(Boolean)
                      .join(', '),
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Sem dados de contato adicionais'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCrmCustomer(null)}
                aria-label="Fechar perfil CRM"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
              {/* CRM KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40 min-w-0">
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">Total Gasto</p>
                  <p className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100 mt-1 break-words">
                    {formatBRL(selectedStats.totalSpent)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40 min-w-0">
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">Total Comprado</p>
                  <p className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100 mt-1 break-words">
                    {formatStatsVolume(selectedStats)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40 min-w-0">
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">Ticket Médio</p>
                  <p className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100 mt-1 break-words">
                    {formatBRL(selectedStats.avgTicket)}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40 min-w-0">
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">Última Compra</p>
                  <p className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100 mt-1 break-words">
                    {selectedStats.lastPurchaseDate || '—'}
                  </p>
                </div>
              </div>

              {/* Sugestão de Oferta Personalizada & Preferências CRM */}
              {selectedOffer && (
                <div className="p-4 rounded-xl border border-red-200/80 dark:border-red-900/50 bg-red-50/40 dark:bg-red-950/20 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-red-800 dark:text-red-400">
                        <Sparkles className="w-3.5 h-3.5" />
                        Oferta Sugerida pelo CRM · {selectedOffer.categoryLabel}
                      </span>
                      <h4 className="text-sm font-bold text-stone-900 dark:text-stone-100 mt-1 break-words">
                        {selectedOffer.offerTitle}
                      </h4>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-50 block">
                        {formatBRL(selectedOffer.suggestedValue)}
                      </span>
                      <span className="text-[11px] text-stone-500 dark:text-stone-400">
                        valor estimado
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-stone-700 dark:text-stone-200 leading-relaxed break-words">
                    {selectedOffer.crmReason}
                  </p>
                  {selectedOffer.ownerPartnerName && (
                    <p className="text-[11px] text-stone-600 dark:text-stone-300">
                      Envio indicado para{' '}
                      <strong className="text-stone-900 dark:text-stone-100">
                        {selectedOffer.ownerPartnerName}
                      </strong>{' '}
                      (sócio que registrou o cliente — mensagem já assinada com o nome dele).
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {selectedOffer.recommendedProducts.map((item) => (
                      <span
                        key={item.id}
                        className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-stone-800 dark:text-stone-200 font-mono-tabular"
                      >
                        {formatQuantityByUnit(item.packages, item.unitLabel || productUnitMap.get(item.id))} {item.name} · {formatBRL(item.packages * item.unitPrice)}
                      </span>
                    ))}
                  </div>

                  <div className="p-3 rounded-lg bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800">
                    <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 mb-1">
                      Mensagem pronta sugerida:
                    </p>
                    <p className="text-xs text-stone-700 dark:text-stone-200 leading-relaxed break-words">
                      “{selectedOffer.whatsappMessage}”
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    {selectedOffer.whatsappHref && (
                      <a
                        href={selectedOffer.whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                        Enviar Oferta no WhatsApp
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyOfferMessage(
                          `drawer_${selectedOffer.id}`,
                          selectedOffer.whatsappMessage
                        )
                      }
                      className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-stone-50 dark:text-stone-950 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {copiedOfferId === `drawer_${selectedOffer.id}` ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedOfferId === `drawer_${selectedOffer.id}`
                        ? 'Oferta copiada!'
                        : 'Copiar mensagem'}
                    </button>
                  </div>
                </div>
              )}

              {/* Observações do Cliente */}
              <div className="p-4 rounded-xl border border-stone-200 dark:border-stone-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100">
                    Preferências & Anotações
                  </h4>
                  <button
                    type="button"
                    onClick={() => openEditModal(selectedCrmCustomer)}
                    className="min-h-[36px] flex items-center text-xs font-medium text-red-800 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    Editar cadastro
                  </button>
                </div>
                <p className="text-xs text-stone-600 dark:text-stone-300 leading-relaxed break-words">
                  {selectedCrmCustomer.notes ||
                    'Nenhuma preferência registrada. Use Editar cadastro para anotar o ponto da carne ou frequência preferida.'}
                </p>
              </div>

              {/* Breakdown: O que o cliente mais comprou */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-red-800 dark:text-red-400" />
                  <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100 uppercase tracking-wider">
                    Cortes Comprados pelo Cliente
                  </h4>
                </div>

                {selectedStats.productBreakdown.length === 0 ? (
                  <p className="text-xs text-stone-500 dark:text-stone-400 py-3">
                    Nenhuma compra vinculada a este cliente ainda. Selecione este cliente na aba Registro de Vendas para alimentar o CRM automaticamente.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {selectedStats.productBreakdown.map((item) => {
                      const sharePct =
                        selectedStats.totalSpent > 0
                          ? (item.totalRevenue / selectedStats.totalSpent) * 100
                          : 0;
                      const itemUnit = item.unitLabel || productUnitMap.get(item.productId);
                      return (
                        <div key={item.productId} className="space-y-1.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-xs">
                            <span className="font-semibold text-stone-900 dark:text-stone-100 break-words">
                              {item.productName}
                            </span>
                            <span className="font-mono-tabular text-stone-700 dark:text-stone-200 shrink-0">
                              {formatQuantityByUnit(item.totalPackages, itemUnit)} · {formatBRL(item.totalRevenue)} (
                              {formatPercent(sharePct)})
                            </span>
                          </div>
                          <div className="h-2 w-full bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-red-800 dark:bg-red-500 rounded-full"
                              style={{ width: `${Math.max(6, sharePct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Feedbacks do Cliente no CRM */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100 uppercase tracking-wider">
                    Feedbacks do Cliente (
                    {feedbacksByCustomerId.get(selectedCrmCustomer.id)?.length || 0})
                  </h4>
                </div>

                {(feedbacksByCustomerId.get(selectedCrmCustomer.id)?.length || 0) === 0 ? (
                  <p className="text-xs text-stone-500 dark:text-stone-400 py-2">
                    Nenhum feedback enviado por este cliente na vitrine ainda.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {(feedbacksByCustomerId.get(selectedCrmCustomer.id) || []).map((fb) => (
                      <div
                        key={fb.id}
                        className="p-3.5 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/40 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-mono-tabular font-semibold">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                            {fb.rating}/5
                          </span>
                          {fb.status === 'linked' ? (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                              Vinculado · Responsável: {fb.assignedPartnerName}
                            </span>
                          ) : (
                            <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Combinado por telefone · Aguardando confirmação
                            </span>
                          )}
                        </div>
                        {fb.purchasedCut && (
                          <p className="text-[11px] font-medium text-stone-600 dark:text-stone-300">
                            Corte informado: <span className="text-stone-900 dark:text-stone-100">{fb.purchasedCut}</span>
                          </p>
                        )}
                        <p className="text-stone-700 dark:text-stone-200 leading-relaxed break-words">
                          “{fb.message}”
                        </p>
                        {fb.status === 'pending' && isAdmin && (
                          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 pt-1">
                            <select
                              value={feedbackPartnerChoice[fb.id] ?? actor.email}
                              onChange={(e) =>
                                setFeedbackPartnerChoice((prev) => ({
                                  ...prev,
                                  [fb.id]: e.target.value,
                                }))
                              }
                              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-sm sm:text-xs"
                            >
                              {partnerOptions.map((p) => (
                                <option key={p.email} value={p.email}>
                                  Resp.: {p.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={linkingFeedbackId === fb.id}
                              onClick={() =>
                                handleLinkFeedback(
                                  fb,
                                  selectedCrmCustomer.id,
                                  feedbackPartnerChoice[fb.id] ?? actor.email
                                )
                              }
                              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-red-800 hover:bg-red-700 text-white text-xs sm:text-[11px] font-semibold cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                              Confirmar Vínculo no CRM
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Linha do Tempo de Compras */}
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-stone-500" />
                  <h4 className="text-xs font-bold text-stone-900 dark:text-stone-100 uppercase tracking-wider">
                    Histórico de Compras ({selectedStats.sales.length})
                  </h4>
                </div>

                {selectedStats.sales.length === 0 ? (
                  <p className="text-xs text-stone-500 dark:text-stone-400 py-2">
                    Sem pedidos registrados para este cliente.
                  </p>
                ) : (
                  <div className="divide-y divide-stone-100 dark:divide-stone-800 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
                    {selectedStats.sales.map((sale) => (
                      <div key={sale.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-stone-900 dark:text-stone-100">
                            {sale.productName} ·{' '}
                            {formatQuantityByUnit(
                              sale.quantityKg,
                              sale.unitLabel || productUnitMap.get(sale.productId)
                            )}
                          </span>
                          <span className="font-mono-tabular font-bold text-stone-900 dark:text-stone-100">
                            {formatBRL(sale.totalRevenue)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                          <span className="font-mono-tabular">
                            {sale.saleDate} · {sale.orderRef} ·{' '}
                            {getPaymentMethodLabel(sale.paymentMethod)}
                          </span>
                          <span>Atendido por {sale.performedByName}</span>
                        </div>
                        {sale.notes && (
                          <p className="text-[11px] text-stone-500 dark:text-stone-400">
                            Obs: {sale.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Cadastrar / Editar Cliente */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-50 break-words leading-snug">
                {editingCustomer ? `Editar ${editingCustomer.name}` : 'Novo Cliente'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar modal"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorMsg && (
              <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-lg">
                {errorMsg}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Nome Completo / Razão Social
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Segmento
                </label>
                <select
                  value={form.segment}
                  onChange={(e) =>
                    setForm({ ...form, segment: e.target.value as CustomerSegment })
                  }
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                >
                  {(Object.keys(CUSTOMER_SEGMENT_LABELS) as CustomerSegment[]).map((seg) => (
                    <option key={seg} value={seg}>
                      {CUSTOMER_SEGMENT_LABELS[seg]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Telefone / WhatsApp
                </label>
                <input
                  type="text"
                  maxLength={30}
                  placeholder="(11) 99999-9999"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Qual corte você comprou?
                </label>
                <select
                  value={form.purchasedCut}
                  onChange={(e) => setForm({ ...form, purchasedCut: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                >
                  <option value="">Selecione o corte comprado...</option>
                  {customerCutOptions.map((cutName) => (
                    <option key={cutName} value={cutName}>
                      {cutName}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Bairro
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.neighborhood}
                  onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Cidade
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Preferências & Observações (CRM)
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  placeholder="Ex: Prefere Picanha Black (2 pacotes por pedido), compra quinzenal..."
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 pt-2 border-t border-stone-100 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Salvando...' : 'Salvar Cliente'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
