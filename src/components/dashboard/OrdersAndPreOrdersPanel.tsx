import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  MessageCircle,
  PackageCheck,
  Plus,
  ShoppingBag,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatBRL,
  formatQuantityByUnit,
  getPaymentMethodLabel,
  getUnitShortSuffix,
  normalizeActivePaymentMethod,
  normalizePricingUnit,
  PAYMENT_METHOD_LABELS,
  PRICING_UNIT_OPTIONS,
  sanitizeId,
} from '../../constants/catalogDefaults';
import {
  approveAndFulfillStoreOrder,
  createPartnerPreOrder,
  normalizePhoneDigits,
  updateStoreOrderStatus,
  type ActivePartnerActor,
} from '../../services/firestoreService';
import type {
  Customer,
  OrderStatus,
  PaymentMethod,
  PricingUnit,
  Product,
  StockNotification,
  StoreOrder,
  StoreOrderItem,
} from '../../types';

interface OrdersAndPreOrdersPanelProps {
  orders: StoreOrder[];
  products: Product[];
  customers: Customer[];
  notifications: StockNotification[];
  actor: ActivePartnerActor;
}

type OrderFilterTab = 'active' | 'storefront' | 'preorder' | 'history';

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendente (Vitrine/Novo)',
  reserved: 'Encomenda Reservada',
  completed: 'Aprovado & Baixado',
  cancelled: 'Cancelado',
};

function formatDateBr(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function formatTimestampBr(order: StoreOrder): string {
  try {
    const dt = order.createdAt?.toDate?.();
    if (!dt) return 'Agora mesmo';
    return dt.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recente';
  }
}

export function OrdersAndPreOrdersPanel({
  orders,
  products,
  customers,
  notifications,
  actor,
}: OrdersAndPreOrdersPanelProps) {
  const [filterTab, setFilterTab] = useState<OrderFilterTab>('active');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [paymentOverrides, setPaymentOverrides] = useState<Record<string, PaymentMethod>>({});
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  // Modal state for "+ Nova Encomenda"
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('new');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [createCustomerInCrm, setCreateCustomerInCrm] = useState(true);
  const [deliveryDate, setDeliveryDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('PIX');
  const [initialStatus, setInitialStatus] = useState<'reserved' | 'pending'>('reserved');
  const [notes, setNotes] = useState('');

  // Item builder inside modal
  const [itemMode, setItemMode] = useState<'catalog' | 'custom'>(
    products.length > 0 ? 'catalog' : 'custom'
  );
  const [catalogProductId, setCatalogProductId] = useState<string>(products[0]?.id || '');
  const [customCutName, setCustomCutName] = useState('');
  const [customUnitLabel, setCustomUnitLabel] = useState<PricingUnit>('pacote');
  const [itemQtyStr, setItemQtyStr] = useState('1');
  const [itemPriceStr, setItemPriceStr] = useState(
    products[0] ? String(products[0].pricePerKg) : ''
  );
  const [itemCostStr, setItemCostStr] = useState('');
  const [draftItems, setDraftItems] = useState<StoreOrderItem[]>([]);
  const [savingPreOrder, setSavingPreOrder] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const productUnitMap = useMemo(() => {
    const map = new Map<string, PricingUnit>();
    for (const p of products) {
      map.set(p.id, normalizePricingUnit(p.unitLabel));
    }
    return map;
  }, [products]);

  const selectedCatalogProduct = useMemo(
    () => products.find((p) => p.id === catalogProductId) || null,
    [products, catalogProductId]
  );

  const activeModalUnit: PricingUnit =
    itemMode === 'catalog'
      ? normalizePricingUnit(selectedCatalogProduct?.unitLabel)
      : customUnitLabel;

  const formatOrderHeaderVolume = (order: StoreOrder): string => {
    let kgSum = 0;
    let pkgSum = 0;
    for (const item of order.items) {
      const unit = item.unitLabel || productUnitMap.get(item.productId);
      if (normalizePricingUnit(unit) === 'kg') {
        kgSum += item.quantityKg;
      } else {
        pkgSum += item.quantityKg;
      }
    }
    if (kgSum > 0 && pkgSum > 0) {
      return `${formatQuantityByUnit(pkgSum, 'pacote')} + ${formatQuantityByUnit(kgSum, 'kg')}`;
    }
    if (kgSum > 0) {
      return formatQuantityByUnit(kgSum, 'kg');
    }
    return formatQuantityByUnit(pkgSum || order.totalPackages, 'pacote');
  };

  const openNotifications = useMemo(
    () => notifications.filter((n) => n.status !== 'resolved'),
    [notifications]
  );

  const activeOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending' || o.status === 'reserved').length,
    [orders]
  );

  const storefrontActiveCount = useMemo(
    () =>
      orders.filter(
        (o) => o.source === 'storefront' && (o.status === 'pending' || o.status === 'reserved')
      ).length,
    [orders]
  );

  const preorderActiveCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.source === 'custom_preorder' && (o.status === 'pending' || o.status === 'reserved')
      ).length,
    [orders]
  );

  const filteredOrders = useMemo(() => {
    if (filterTab === 'active') {
      return orders.filter((o) => o.status === 'pending' || o.status === 'reserved');
    }
    if (filterTab === 'storefront') {
      return orders.filter((o) => o.source === 'storefront');
    }
    if (filterTab === 'preorder') {
      return orders.filter((o) => o.source === 'custom_preorder');
    }
    return orders.filter((o) => o.status === 'completed' || o.status === 'cancelled');
  }, [orders, filterTab]);

  const openNewPreOrderModal = () => {
    const firstProd = products[0];
    setSelectedCustomerId('new');
    setCustomerName('');
    setCustomerPhone('');
    setCreateCustomerInCrm(true);
    setDeliveryDate('');
    setPaymentMethod('PIX');
    setInitialStatus('reserved');
    setNotes('');
    setItemMode(firstProd ? 'catalog' : 'custom');
    setCatalogProductId(firstProd?.id || '');
    setCustomCutName('');
    setCustomUnitLabel('pacote');
    setItemQtyStr('1');
    setItemPriceStr(firstProd ? String(firstProd.pricePerKg) : '');
    setItemCostStr('');
    setDraftItems([]);
    setModalError(null);
    setModalOpen(true);
  };

  const handleCatalogProductChange = (prodId: string) => {
    setCatalogProductId(prodId);
    const prod = products.find((p) => p.id === prodId);
    if (prod) {
      setItemPriceStr(String(prod.pricePerKg));
      setItemCostStr(String(prod.costPerKg));
    }
  };

  const handleAddDraftItem = () => {
    setModalError(null);
    const qty = Number(itemQtyStr.replace(',', '.')) || 0;
    const price = Number(itemPriceStr.replace(',', '.')) || 0;
    const cost = Number(itemCostStr.replace(',', '.')) || 0;

    if (qty <= 0) {
      setModalError('Informe uma quantidade válida maior que zero.');
      return;
    }

    if (itemMode === 'catalog') {
      const prod = products.find((p) => p.id === catalogProductId);
      if (!prod) {
        setModalError('Selecione um corte do catálogo.');
        return;
      }
      const effectivePrice = price > 0 ? price : prod.pricePerKg;
      setDraftItems((prev) => [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          quantityKg: qty,
          unitPricePerKg: effectivePrice,
          unitCostPerKg: prod.costPerKg,
          unitLabel: normalizePricingUnit(prod.unitLabel),
          lineTotal: Math.round(qty * effectivePrice * 100) / 100,
        },
      ]);
    } else {
      const cleanCustom = customCutName.trim();
      if (cleanCustom.length < 2) {
        setModalError('Informe o nome do corte sob encomenda.');
        return;
      }
      if (price <= 0) {
        setModalError('Informe o preço unitário combinado com o cliente.');
        return;
      }
      setDraftItems((prev) => [
        ...prev,
        {
          productId: `custom_${sanitizeId(cleanCustom)}`,
          productName: cleanCustom,
          quantityKg: qty,
          unitPricePerKg: price,
          unitCostPerKg: Math.max(0, cost),
          unitLabel: customUnitLabel,
          lineTotal: Math.round(qty * price * 100) / 100,
        },
      ]);
      setCustomCutName('');
      setItemPriceStr('');
      setItemCostStr('');
    }
    setItemQtyStr('1');
  };

  const handleSavePreOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const selectedCustomer =
      selectedCustomerId !== 'new'
        ? customers.find((c) => c.id === selectedCustomerId) || null
        : null;

    if (draftItems.length === 0) {
      setModalError('Adicione pelo menos 1 corte à lista da encomenda (clique em "+ Adicionar Item").');
      return;
    }

    setSavingPreOrder(true);
    try {
      const res = await createPartnerPreOrder({
        customer: selectedCustomer,
        customerName,
        customerPhone,
        createCustomerInCrm: selectedCustomer ? false : createCustomerInCrm,
        deliveryDate,
        paymentMethod,
        status: initialStatus,
        items: draftItems,
        notes,
        actor,
      });
      setModalOpen(false);
      setFilterTab('active');
      setFeedback({
        type: 'success',
        text: `Encomenda ${res.orderCode} registrada com sucesso por ${actor.name}.`,
      });
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Não foi possível salvar a encomenda.'
      );
    } finally {
      setSavingPreOrder(false);
    }
  };

  const handleApproveOrder = async (order: StoreOrder) => {
    setProcessingId(order.id);
    setFeedback(null);
    try {
      const result = await approveAndFulfillStoreOrder({
        order,
        products,
        customers,
        openNotifications,
        paymentMethodOverride: normalizeActivePaymentMethod(
          paymentOverrides[order.id] || order.paymentMethod
        ),
        actor,
      });
      if (result.triggeredAlerts.length > 0) {
        setFeedback({
          type: 'warning',
          text: `Pedido ${order.orderCode} aprovado (${result.orderRef}) e baixado do estoque! Alerta de estoque mínimo em: ${result.triggeredAlerts.join(', ')}.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Pedido ${order.orderCode} aprovado (${result.orderRef}) com baixa automática no estoque e faturamento atualizado!`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao aprovar pedido.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleSetStatus = async (orderId: string, status: OrderStatus) => {
    setProcessingId(orderId);
    setFeedback(null);
    try {
      await updateStoreOrderStatus({ orderId, status, actor });
      setConfirmCancelId(null);
      setFeedback({
        type: 'success',
        text:
          status === 'reserved'
            ? 'Pedido marcado como Encomenda Reservada.'
            : 'Pedido cancelado.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao atualizar status do pedido.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const checkOrderStock = (order: StoreOrder) => {
    const missing: string[] = [];
    for (const item of order.items) {
      const prod =
        products.find((p) => p.id === item.productId) ||
        products.find(
          (p) => p.name.toLowerCase().trim() === item.productName.toLowerCase().trim()
        );
      if (prod && prod.stockKg < item.quantityKg) {
        missing.push(
          `${prod.name} (saldo: ${formatQuantityByUnit(prod.stockKg, prod.unitLabel)})`
        );
      }
    }
    return missing;
  };

  return (
    <div className="space-y-6">
      {/* Toolbar & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:inline-flex w-full lg:w-auto items-stretch gap-1 p-1 rounded-lg bg-stone-100 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700">
          <button
            type="button"
            onClick={() => setFilterTab('active')}
            className={`px-2.5 sm:px-3 min-h-[40px] sm:min-h-0 py-1.5 rounded-md text-[11px] sm:text-xs font-medium text-center leading-tight transition-colors cursor-pointer sm:whitespace-nowrap ${
              filterTab === 'active'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            Pendentes & Encomendas ({activeOrdersCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('storefront')}
            className={`px-2.5 sm:px-3 min-h-[40px] sm:min-h-0 py-1.5 rounded-md text-[11px] sm:text-xs font-medium text-center leading-tight transition-colors cursor-pointer sm:whitespace-nowrap ${
              filterTab === 'storefront'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            Vitrine ({storefrontActiveCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('preorder')}
            className={`px-2.5 sm:px-3 min-h-[40px] sm:min-h-0 py-1.5 rounded-md text-[11px] sm:text-xs font-medium text-center leading-tight transition-colors cursor-pointer sm:whitespace-nowrap ${
              filterTab === 'preorder'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            Encomendas ({preorderActiveCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterTab('history')}
            className={`px-2.5 sm:px-3 min-h-[40px] sm:min-h-0 py-1.5 rounded-md text-[11px] sm:text-xs font-medium text-center leading-tight transition-colors cursor-pointer sm:whitespace-nowrap ${
              filterTab === 'history'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            Histórico
          </button>
        </div>

        <button
          type="button"
          onClick={openNewPreOrderModal}
          className="w-full lg:w-auto inline-flex items-center justify-center gap-2 px-4 min-h-[44px] sm:min-h-[42px] rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 shrink-0" />
          Nova Encomenda
        </button>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-start gap-3 text-sm ${
            feedback.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              : feedback.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-6 sm:p-10 text-center space-y-3">
          <ShoppingBag className="w-8 h-8 text-stone-400 mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
              {filterTab === 'history'
                ? 'Nenhum pedido concluído ou cancelado ainda'
                : 'Nenhum pedido ou encomenda pendente no momento'}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto leading-relaxed">
              Pedidos enviados pela vitrine pública chegam aqui automaticamente para aprovação em 1 clique, e você também pode cadastrar encomendas personalizadas recebidas por fora.
            </p>
          </div>
          {filterTab !== 'history' && (
            <button
              type="button"
              onClick={openNewPreOrderModal}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] sm:min-h-0 py-2.5 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Registrar Primeira Encomenda
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filteredOrders.map((order) => {
            const isActionable = order.status === 'pending' || order.status === 'reserved';
            const missingStock = isActionable ? checkOrderStock(order) : [];
            const isBusy = processingId === order.id;
            const phoneDigits = normalizePhoneDigits(order.customerPhone);
            const waUrl =
              phoneDigits.length >= 8
                ? `https://wa.me/${phoneDigits.startsWith('55') ? phoneDigits : `55${phoneDigits}`}?text=${encodeURIComponent(
                    `Olá ${order.customerName}! Sobre seu pedido ${order.orderCode} na JER PRIME CARNES (${order.itemsSummary})...`
                  )}`
                : null;
            const effectivePayment = paymentOverrides[order.id] || order.paymentMethod;

            return (
              <div
                key={order.id}
                className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
                      <span className="font-mono-tabular font-semibold text-stone-900 dark:text-stone-100">
                        {order.orderCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {order.source === 'storefront' ? 'Pedido da Vitrine' : 'Encomenda'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          order.status === 'pending'
                            ? 'text-amber-700 dark:text-amber-400'
                            : order.status === 'reserved'
                            ? 'text-blue-700 dark:text-blue-400'
                            : order.status === 'completed'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-stone-500'
                        }`}
                      >
                        {STATUS_LABELS[order.status]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{formatTimestampBr(order)}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="text-base font-bold text-stone-900 dark:text-stone-50">
                        {order.customerName}
                      </h3>
                      <span className="font-mono-tabular text-xs text-stone-600 dark:text-stone-300">
                        {order.customerPhone}
                      </span>
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <p className="font-mono-tabular text-lg font-bold text-stone-900 dark:text-stone-50">
                      {order.estimatedTotal > 0 ? formatBRL(order.estimatedTotal) : 'Sob consulta'}
                    </p>
                    <p className="font-mono-tabular text-xs text-stone-500 dark:text-stone-400">
                      {formatOrderHeaderVolume(order)} · {getPaymentMethodLabel(effectivePayment)}
                    </p>
                  </div>
                </div>

                {/* Items table/list */}
                <div className="border-t border-b border-stone-100 dark:border-stone-800 py-3 space-y-2">
                  {order.items.map((item, idx) => {
                    const itemUnit = item.unitLabel || productUnitMap.get(item.productId);
                    return (
                    <div
                      key={`${order.id}-item-${idx}`}
                      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs"
                    >
                      <span className="text-stone-800 dark:text-stone-200 font-medium break-words">
                        {formatQuantityByUnit(item.quantityKg, itemUnit)} de {item.productName}
                      </span>
                      <span className="font-mono-tabular text-stone-600 dark:text-stone-300 shrink-0">
                        {item.unitPricePerKg > 0 ? (
                          <>
                            {formatBRL(item.unitPricePerKg)}/{getUnitShortSuffix(itemUnit)} ·{' '}
                            <strong className="text-stone-900 dark:text-stone-100">
                              {formatBRL(item.lineTotal)}
                            </strong>
                          </>
                        ) : (
                          <strong className="text-amber-700 dark:text-amber-400">
                            Sob consulta
                          </strong>
                        )}
                      </span>
                    </div>
                    );
                  })}
                </div>

                {/* Metadata: Delivery Date, Partner, Notes, Stock check */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-stone-500 dark:text-stone-400">
                  {order.deliveryDate && (
                    <span className="inline-flex items-center gap-1 text-stone-700 dark:text-stone-300 font-medium">
                      <Calendar className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      Entrega/Retirada: {formatDateBr(order.deliveryDate)}
                    </span>
                  )}
                  {order.preferredPartner && (
                    <span>
                      Atendimento: <strong className="text-stone-700 dark:text-stone-200">{order.preferredPartner}</strong>
                    </span>
                  )}
                  {order.notes && (
                    <span className="text-stone-700 dark:text-stone-300">
                      Obs: &ldquo;{order.notes}&rdquo;
                    </span>
                  )}
                  {order.saleOrderRef && (
                    <span className="font-mono-tabular text-emerald-700 dark:text-emerald-400 font-medium">
                      Baixa: {order.saleOrderRef} por {order.approvedByName}
                    </span>
                  )}
                </div>

                {missingStock.length > 0 && (
                  <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 px-3 py-2 rounded-lg flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Estoque atual insuficiente para baixa imediata em: {missingStock.join(', ')}. Mantenha reservado e dê entrada no estoque antes de aprovar.
                    </span>
                  </p>
                )}

                {isActionable && (
                  <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <label
                        htmlFor={`pay-${order.id}`}
                        className="text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap"
                      >
                        Pagamento:
                      </label>
                      <select
                        id={`pay-${order.id}`}
                        value={normalizeActivePaymentMethod(effectivePayment)}
                        onChange={(e) =>
                          setPaymentOverrides((prev) => ({
                            ...prev,
                            [order.id]: e.target.value as PaymentMethod,
                          }))
                        }
                        className="flex-1 sm:flex-none min-h-[42px] sm:min-h-[36px] px-2.5 py-1 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-xs font-medium"
                      >
                        {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => (
                          <option key={method} value={method}>
                            {PAYMENT_METHOD_LABELS[method]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
                      {confirmCancelId === order.id ? (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetStatus(order.id, 'cancelled')}
                            className="w-full sm:w-auto px-3 min-h-[42px] sm:min-h-[38px] rounded-lg bg-red-700 hover:bg-red-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Confirmar Cancelamento
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelId(null)}
                            className="w-full sm:w-auto px-3 min-h-[42px] sm:min-h-[38px] rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            Voltar
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmCancelId(order.id)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 min-h-[42px] sm:min-h-[38px] rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-600 dark:text-stone-300 text-xs font-medium cursor-pointer whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancelar
                          </button>

                          {order.status === 'pending' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSetStatus(order.id, 'reserved')}
                              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[42px] sm:min-h-[38px] rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-100 text-xs font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Reservar Encomenda
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy || missingStock.length > 0}
                            onClick={() => void handleApproveOrder(order)}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 min-h-[42px] sm:min-h-[38px] rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <PackageCheck className="w-4 h-4 shrink-0" />
                            {isBusy ? 'Processando...' : 'Aprovar e Dar Baixa'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: + Nova Encomenda */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-preorder-title"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-white/95 dark:bg-stone-900/95 backdrop-blur-md px-4 sm:px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="new-preorder-title"
                  className="text-base font-bold text-stone-900 dark:text-stone-50 break-words"
                >
                  Registrar Nova Encomenda
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 break-words">
                  Para pedidos agendados, cortes especiais fora da vitrine ou encomendas via WhatsApp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
                className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePreOrder} className="p-4 sm:p-6 space-y-5">
              {modalError && (
                <p className="text-xs text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3 rounded-lg">
                  {modalError}
                </p>
              )}

              {/* Customer selection */}
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-stone-700 dark:text-stone-200">
                  1. Cliente
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                >
                  <option value="new">+ Informar novo cliente</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.phone || 'sem telefone'})
                    </option>
                  ))}
                </select>

                {selectedCustomerId === 'new' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-stone-500 dark:text-stone-400 mb-1">
                        Nome do Cliente *
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={100}
                        placeholder="Ex: Marcos Oliveira"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-stone-500 dark:text-stone-400 mb-1">
                        WhatsApp / Telefone *
                      </label>
                      <input
                        type="tel"
                        required
                        minLength={8}
                        maxLength={30}
                        placeholder="(11) 99999-9999"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                      />
                    </div>
                    <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createCustomerInCrm}
                        onChange={(e) => setCreateCustomerInCrm(e.target.checked)}
                        className="rounded border-stone-300 accent-red-800"
                      />
                      Salvar cliente automaticamente na aba Clientes (CRM)
                    </label>
                  </div>
                )}
              </div>

              {/* Add items */}
              <div className="space-y-3 pt-3 border-t border-stone-100 dark:border-stone-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-700 dark:text-stone-200">
                    2. Cortes da Encomenda
                  </span>
                  <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto p-1 rounded-lg bg-stone-100 dark:bg-stone-800 text-[11px] sm:text-xs">
                    <button
                      type="button"
                      onClick={() => setItemMode('catalog')}
                      className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 rounded-md font-medium text-center leading-tight cursor-pointer ${
                        itemMode === 'catalog'
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-300'
                      }`}
                    >
                      Do Catálogo
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setItemMode('custom');
                        setItemPriceStr('');
                        setItemCostStr('');
                      }}
                      className={`px-2.5 min-h-[36px] sm:min-h-0 py-1.5 rounded-md font-medium text-center leading-tight cursor-pointer ${
                        itemMode === 'custom'
                          ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                          : 'text-stone-600 dark:text-stone-300'
                      }`}
                    >
                      Corte Especial (Fora da Vitrine)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                      {itemMode === 'catalog' ? 'Corte do Catálogo' : 'Nome do Corte Especial *'}
                    </label>
                    {itemMode === 'catalog' ? (
                      <select
                        value={catalogProductId}
                        onChange={(e) => handleCatalogProductChange(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-xs"
                      >
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (saldo: {formatQuantityByUnit(p.stockKg, p.unitLabel)})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        maxLength={80}
                        placeholder="Ex: Bife Ancho Angus / Tomahawk"
                        value={customCutName}
                        onChange={(e) => setCustomCutName(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-xs"
                      />
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                      Qtd ({getUnitShortSuffix(activeModalUnit)})
                    </label>
                    <input
                      type="number"
                      min={activeModalUnit === 'kg' ? '0.1' : '1'}
                      step={activeModalUnit === 'kg' ? '0.1' : '1'}
                      value={itemQtyStr}
                      onChange={(e) => setItemQtyStr(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-xs"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                      Valor / {getUnitShortSuffix(activeModalUnit)} (R$)
                    </label>
                    <input
                      type="number"
                      min="0.1"
                      step="0.01"
                      placeholder="0,00"
                      value={itemPriceStr}
                      onChange={(e) => setItemPriceStr(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-xs"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={handleAddDraftItem}
                      className="w-full min-h-[40px] px-3 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-stone-50 dark:text-stone-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      + Adicionar
                    </button>
                  </div>
                </div>

                {itemMode === 'custom' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                        Cobrança do corte especial
                      </label>
                      <div className="grid grid-cols-2 p-1 rounded-lg bg-stone-100 dark:bg-stone-800 text-xs">
                        {PRICING_UNIT_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setCustomUnitLabel(opt.value)}
                            className={`min-h-[34px] rounded-md font-medium cursor-pointer transition-colors ${
                              customUnitLabel === opt.value
                                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                                : 'text-stone-600 dark:text-stone-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-500 dark:text-stone-400 mb-1">
                        Custo estimado por {activeModalUnit === 'kg' ? 'quilo (kg)' : 'pacote'} (R$ — opcional)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0,00"
                        value={itemCostStr}
                        onChange={(e) => setItemCostStr(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-xs"
                      />
                    </div>
                  </div>
                )}

                {draftItems.length > 0 && (
                  <div className="rounded-xl border border-stone-200 dark:border-stone-800 divide-y divide-stone-100 dark:divide-stone-800">
                    {draftItems.map((item, idx) => (
                      <div
                        key={`draft-${idx}`}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-medium text-stone-800 dark:text-stone-200 break-words min-w-0">
                          {formatQuantityByUnit(item.quantityKg, item.unitLabel)} de {item.productName}
                        </span>
                        <div className="flex items-center gap-3 shrink-0 ml-auto">
                          <span className="font-mono-tabular text-stone-700 dark:text-stone-200 font-semibold">
                            {formatBRL(item.lineTotal)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remover item"
                            className="text-stone-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    <div className="px-3.5 py-2 bg-stone-50 dark:bg-stone-950/60 flex items-center justify-between text-xs font-bold">
                      <span>Total da Encomenda</span>
                      <span className="font-mono-tabular">
                        {formatBRL(draftItems.reduce((acc, i) => acc + i.lineTotal, 0))}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Delivery, Payment, Status, Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-stone-100 dark:border-stone-800">
                <div>
                  <label className="block text-xs text-stone-600 dark:text-stone-300 mb-1">
                    Data Entrega / Retirada
                  </label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-stone-600 dark:text-stone-300 mb-1">
                    Forma de Pagamento
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-xs"
                  >
                    {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => (
                      <option key={method} value={method}>
                        {PAYMENT_METHOD_LABELS[method]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-stone-600 dark:text-stone-300 mb-1">
                    Situação Inicial
                  </label>
                  <select
                    value={initialStatus}
                    onChange={(e) =>
                      setInitialStatus(e.target.value as 'reserved' | 'pending')
                    }
                    className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-xs"
                  >
                    <option value="reserved">Encomenda Reservada</option>
                    <option value="pending">Pendente de Confirmação</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-stone-600 dark:text-stone-300 mb-1">
                  Observações da Encomenda
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  placeholder="Ex: Peça inteira para sábado às 11h, cliente paga na retirada..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                />
              </div>

              <div className="pt-3 border-t border-stone-200 dark:border-stone-800 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 min-h-[42px] rounded-lg border border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-300 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPreOrder}
                  className="px-5 min-h-[42px] rounded-lg bg-red-800 hover:bg-red-700 disabled:opacity-60 text-stone-50 text-xs font-semibold cursor-pointer"
                >
                  {savingPreOrder ? 'Salvando...' : 'Salvar Encomenda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
