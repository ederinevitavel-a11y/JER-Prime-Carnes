import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Plus,
  ShoppingBag,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  formatBRL,
  formatQuantityByUnit,
  getPaymentMethodLabel,
  getUnitSuffix,
  normalizePricingUnit,
  PAYMENT_METHOD_LABELS,
  resolveFallbackImage,
} from '../../constants/catalogDefaults';
import {
  commitSaleOrQuickExit,
  type ActivePartnerActor,
  type SaleCartLine,
} from '../../services/firestoreService';
import type {
  Customer,
  PaymentMethod,
  PricingUnit,
  Product,
  Sale,
  StockNotification,
  StoreOrder,
} from '../../types';
import { ResilientImage } from '../ResilientImage';
import { OrdersAndPreOrdersPanel } from './OrdersAndPreOrdersPanel';

interface QuickExitAndSalesViewProps {
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  orders: StoreOrder[];
  notifications: StockNotification[];
  initialSubTab?: 'orders' | 'direct-sale';
  actor: ActivePartnerActor;
}

const PRESET_KG_OPTIONS = [1, 2, 3, 5, 10, 15];

export function QuickExitAndSalesView({
  products,
  customers,
  sales,
  orders,
  notifications,
  initialSubTab,
  actor,
}: QuickExitAndSalesViewProps) {
  const activeOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending' || o.status === 'reserved').length,
    [orders]
  );
  const [subTab, setSubTab] = useState<'orders' | 'direct-sale'>(
    initialSubTab || (activeOrdersCount > 0 ? 'orders' : 'direct-sale')
  );

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id || '');
  const [quantityStr, setQuantityStr] = useState<string>('1');
  const [customPriceStr, setCustomPriceStr] = useState<string>('');
  const [customerId, setCustomerId] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('PIX');
  const [saleDate, setSaleDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState<string>('');
  const [cartLines, setCartLines] = useState<SaleCartLine[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);
  const productUnitMap = useMemo(() => {
    const map = new Map<string, PricingUnit>();
    for (const p of products) {
      map.set(p.id, normalizePricingUnit(p.unitLabel));
    }
    return map;
  }, [products]);
  const selectedProduct =
    activeProducts.find((p) => p.id === selectedProductId) || activeProducts[0] || null;
  const selectedUnit = normalizePricingUnit(selectedProduct?.unitLabel);
  const selectedUnitSuffix = getUnitSuffix(selectedUnit);

  const parsedQty = Number(quantityStr.replace(',', '.')) || 0;
  const effectiveUnitPrice = customPriceStr
    ? Number(customPriceStr.replace(',', '.')) || 0
    : selectedProduct?.pricePerKg || 0;

  const quickRevenue = parsedQty * effectiveUnitPrice;
  const quickCost = parsedQty * (selectedProduct?.costPerKg || 0);
  const quickProfit = quickRevenue - quickCost;

  const selectedCustomer = customers.find((c) => c.id === customerId) || null;
  const openNotifications = notifications.filter((n) => n.status !== 'resolved');

  const handleSelectProduct = (product: Product) => {
    setSelectedProductId(product.id);
    setCustomPriceStr('');
    setFeedback(null);
  };

  const handleAddToCart = () => {
    if (!selectedProduct || parsedQty <= 0) return;
    if (selectedProduct.stockKg < parsedQty) {
      setFeedback({
        type: 'error',
        text: `Estoque insuficiente de ${selectedProduct.name} (saldo: ${formatQuantityByUnit(selectedProduct.stockKg, selectedUnit)}).`,
      });
      return;
    }

    setCartLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.product.id === selectedProduct.id);
      if (existingIdx >= 0) {
        const updated = [...prev];
        const nextQty = updated[existingIdx].quantityKg + parsedQty;
        if (nextQty > selectedProduct.stockKg) {
          setFeedback({
            type: 'error',
            text: `Soma no pedido excede o saldo disponível (${formatQuantityByUnit(selectedProduct.stockKg, selectedUnit)}).`,
          });
          return prev;
        }
        updated[existingIdx] = {
          ...updated[existingIdx],
          quantityKg: nextQty,
          customUnitPricePerKg: effectiveUnitPrice,
        };
        return updated;
      }
      return [
        ...prev,
        {
          product: selectedProduct,
          quantityKg: parsedQty,
          customUnitPricePerKg: effectiveUnitPrice,
        },
      ];
    });
    setFeedback(null);
  };

  const handleQuickExitNow = async () => {
    if (!selectedProduct) return;
    if (parsedQty <= 0) {
      setFeedback({ type: 'error', text: 'Informe uma quantidade válida maior que zero.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const result = await commitSaleOrQuickExit({
        lines: [
          {
            product: selectedProduct,
            quantityKg: parsedQty,
            customUnitPricePerKg: effectiveUnitPrice,
          },
        ],
        customer: selectedCustomer,
        saleType: 'quick_exit',
        paymentMethod,
        saleDate,
        notes: notes || 'Saída rápida no balcão',
        actor,
        openNotifications,
      });

      setNotes('');
      setCustomPriceStr('');
      if (result.triggeredAlerts.length > 0) {
        setFeedback({
          type: 'warning',
          text: `Saída ${result.orderRef} registrada por ${actor.name}. Alerta de estoque mínimo disparado para: ${result.triggeredAlerts.join(', ')}.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Saída rápida ${result.orderRef} (${formatQuantityByUnit(parsedQty, selectedUnit)} de ${selectedProduct.name}) registrada por ${actor.name}.`,
        });
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Erro ao registrar saída rápida.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCommitCart = async () => {
    if (cartLines.length === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const result = await commitSaleOrQuickExit({
        lines: cartLines,
        customer: selectedCustomer,
        saleType: 'standard_sale',
        paymentMethod,
        saleDate,
        notes: notes || 'Venda registrada no sistema',
        actor,
        openNotifications,
      });
      setCartLines([]);
      setNotes('');
      if (result.triggeredAlerts.length > 0) {
        setFeedback({
          type: 'warning',
          text: `Pedido ${result.orderRef} concluído. Atenção: estoque mínimo atingido em ${result.triggeredAlerts.join(', ')}.`,
        });
      } else {
        setFeedback({
          type: 'success',
          text: `Pedido ${result.orderRef} concluído com sucesso por ${actor.name}.`,
        });
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Erro ao finalizar pedido.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const cartTotalRevenue = cartLines.reduce(
    (acc, l) => acc + l.quantityKg * (l.customUnitPricePerKg ?? l.product.pricePerKg),
    0
  );

  return (
    <div className="space-y-6 sm:space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-50">
            Vendas, Pedidos da Vitrine & Encomendas
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Aprove pedidos recebidos da vitrine, registre encomendas personalizadas ou lance saídas rápidas no balcão ({actor.name}).
          </p>
        </div>

        <div className="grid grid-cols-2 lg:inline-flex w-full lg:w-auto items-stretch gap-1 p-1 rounded-lg bg-stone-100 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('orders')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 min-h-[44px] sm:min-h-0 py-2 rounded-md text-[11px] sm:text-xs font-semibold text-center leading-tight transition-colors cursor-pointer sm:whitespace-nowrap ${
              subTab === 'orders'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>Pedidos & Encomendas</span>
            {activeOrdersCount > 0 && (
              <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-amber-500 text-stone-950 text-[10px] font-bold leading-none shrink-0">
                {activeOrdersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('direct-sale')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3.5 min-h-[44px] sm:min-h-0 py-2 rounded-md text-[11px] sm:text-xs font-semibold text-center leading-tight transition-colors cursor-pointer sm:whitespace-nowrap ${
              subTab === 'direct-sale'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
            }`}
          >
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span>Venda / Saída Direta</span>
          </button>
        </div>
      </div>

      {subTab === 'orders' ? (
        <OrdersAndPreOrdersPanel
          orders={orders}
          products={products}
          customers={customers}
          notifications={notifications}
          actor={actor}
        />
      ) : (
        <>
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

          {activeProducts.length === 0 ? (
            <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-8 text-center text-sm text-stone-500 dark:text-stone-400">
              Nenhum corte cadastrado ainda. Inicialize ou cadastre produtos na aba Estoque & Cortes.
            </div>
          ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
          {/* Left: Product Selection & Quick Controls */}
          <div className="lg:col-span-7 min-w-0 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-5 sm:space-y-6">
            <div>
              <p className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider mb-3">
                1. Selecione o Corte
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeProducts.map((product) => {
                  const isSelected = selectedProduct?.id === product.id;
                  const isLow = product.stockKg <= product.minStockKg;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => handleSelectProduct(product)}
                      className={`text-left p-3.5 rounded-xl border transition-all flex items-center gap-3.5 cursor-pointer ${
                        isSelected
                          ? 'border-red-800 dark:border-red-500 bg-red-50/50 dark:bg-red-950/20'
                          : 'border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                      }`}
                    >
                      <div className="w-16 h-14 rounded-lg overflow-hidden bg-stone-100 dark:bg-stone-800 shrink-0">
                        <ResilientImage
                          src={product.imageUrl}
                          fallbackSrc={resolveFallbackImage(product.id, product.imageUrl)}
                          alt={product.name}
                          className="w-full h-full object-cover"
                          containerClassName="w-full h-full"
                          fallbackTitle={product.name}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-sm text-stone-900 dark:text-stone-100 break-words leading-snug">
                          {product.name}
                        </p>
                        <p className="font-mono-tabular text-xs text-stone-700 dark:text-stone-300 mt-0.5">
                          {product.pricePerKg > 0
                            ? `${formatBRL(product.pricePerKg)} / ${getUnitSuffix(product.unitLabel)}`
                            : 'Sem preço definido'}
                        </p>
                        <p
                          className={`font-mono-tabular text-[11px] mt-0.5 ${
                            isLow
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : 'text-stone-500 dark:text-stone-400'
                          }`}
                        >
                          Saldo: {formatQuantityByUnit(product.stockKg, product.unitLabel)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedProduct && (
              <>
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                    2. Quantidade da Saída — {selectedUnit === 'kg' ? 'peso (kg)' : 'unidades (pacote)'}
                  </p>
                  <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-2">
                    {PRESET_KG_OPTIONS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setQuantityStr(String(pct))}
                        className={`px-2 sm:px-3.5 min-h-[44px] sm:min-h-0 py-2 rounded-lg text-[11px] sm:text-xs font-mono-tabular font-medium border transition-colors cursor-pointer whitespace-nowrap text-center ${
                          parsedQty === pct
                            ? 'bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-950 border-stone-900 dark:border-stone-100'
                            : 'bg-stone-50 dark:bg-stone-800 text-stone-700 dark:text-stone-200 border-stone-200 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-700'
                        }`}
                      >
                        {formatQuantityByUnit(pct, selectedUnit)}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                        Quantidade personalizada — {selectedUnit === 'kg' ? 'peso (kg)' : 'unidades (pacote)'}
                      </label>
                      <input
                        type="number"
                        step={selectedUnit === 'kg' ? '0.1' : '1'}
                        min={selectedUnit === 'kg' ? '0.1' : '1'}
                        value={quantityStr}
                        onChange={(e) => setQuantityStr(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-red-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                        Preço unitário negociado (R$/{selectedUnitSuffix})
                      </label>
                      <input
                        type="number"
                        step="0.10"
                        min="0.10"
                        placeholder={
                          selectedProduct.pricePerKg > 0
                            ? selectedProduct.pricePerKg.toFixed(2)
                            : 'Informe o valor'
                        }
                        value={customPriceStr}
                        onChange={(e) => setCustomPriceStr(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-red-800"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-stone-100 dark:border-stone-800">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                      Cliente (Opcional)
                    </label>
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-red-800"
                    >
                      <option value="">Consumidor Avulso</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                      Pagamento
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-red-800"
                    >
                      {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => (
                        <option key={method} value={method}>
                          {PAYMENT_METHOD_LABELS[method]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                      Data da Operação
                    </label>
                    <input
                      type="date"
                      value={saleDate}
                      onChange={(e) => setSaleDate(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-red-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                    Observação rápida
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    placeholder="Ex: Retirada no balcão, corte em bifes de 3cm..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-red-800"
                  />
                </div>
              </>
            )}
          </div>

          {/* Right: Live Financial Preview + Quick Exit / Multi-Item Cart */}
          <div className="lg:col-span-5 min-w-0 space-y-5">
            {selectedProduct && (
              <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Resumo da Saída Rápida
                  </h3>
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    Responsável: {actor.name}
                  </span>
                </div>

                <div className="space-y-2.5 text-sm border-y border-stone-100 dark:border-stone-800 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-stone-500 dark:text-stone-400 shrink-0">Corte</span>
                    <span className="font-medium text-stone-900 dark:text-stone-100 text-right min-w-0 break-words">
                      {selectedProduct.name} ({formatQuantityByUnit(parsedQty, selectedUnit)})
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-stone-500 dark:text-stone-400">Receita Total</span>
                    <span className="font-mono-tabular font-bold text-stone-900 dark:text-stone-50 shrink-0">
                      {formatBRL(quickRevenue)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-stone-500 dark:text-stone-400">Lucro Estimado</span>
                    <span
                      className={`font-mono-tabular font-semibold shrink-0 ${
                        quickProfit >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatBRL(quickProfit)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-stone-500 dark:text-stone-400">Saldo Pós-Saída</span>
                    <span
                      className={`font-mono-tabular shrink-0 ${
                        selectedProduct.stockKg - parsedQty <= selectedProduct.minStockKg
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : 'text-stone-700 dark:text-stone-300'
                      }`}
                    >
                      {formatQuantityByUnit(Math.max(0, selectedProduct.stockKg - parsedQty), selectedUnit)}
                    </span>
                  </div>
                </div>

                {selectedProduct.stockKg - parsedQty <= selectedProduct.minStockKg &&
                  parsedQty > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-400 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      Esta saída acionará o alerta automático de estoque mínimo ({formatQuantityByUnit(selectedProduct.minStockKg, selectedUnit)}).
                    </p>
                  )}

                <div className="flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    onClick={handleQuickExitNow}
                    disabled={submitting || parsedQty <= 0 || selectedProduct.stockKg < parsedQty}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 min-h-[44px] py-3 rounded-lg bg-red-800 hover:bg-red-700 disabled:opacity-50 text-stone-50 text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Zap className="w-4 h-4" />
                    {submitting ? 'Registrando...' : 'Registrar Saída Rápida'}
                  </button>
                  <button
                    type="button"
                    onClick={handleAddToCart}
                    disabled={submitting || parsedQty <= 0 || selectedProduct.stockKg < parsedQty}
                    className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] py-3 rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 disabled:opacity-50 text-stone-800 dark:text-stone-200 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    Pedido Múltiplo
                  </button>
                </div>
              </div>
            )}

            {/* Multi-cut Order Cart */}
            {cartLines.length > 0 && (
              <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100">
                    <ShoppingBag className="w-4 h-4 text-red-700 dark:text-red-400" />
                    Pedido em Montagem ({cartLines.length})
                  </span>
                  <span className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100">
                    {formatBRL(cartTotalRevenue)}
                  </span>
                </div>

                <div className="divide-y divide-stone-100 dark:divide-stone-800">
                  {cartLines.map((line) => (
                    <div
                      key={line.product.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-stone-900 dark:text-stone-100 break-words">
                          {line.product.name}
                        </p>
                        <p className="font-mono-tabular text-stone-500 dark:text-stone-400">
                          {formatQuantityByUnit(line.quantityKg, line.product.unitLabel)} ×{' '}
                          {formatBRL(line.customUnitPricePerKg ?? line.product.pricePerKg)}/{getUnitSuffix(line.product.unitLabel)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-tabular font-semibold text-stone-800 dark:text-stone-200">
                          {formatBRL(
                            line.quantityKg * (line.customUnitPricePerKg ?? line.product.pricePerKg)
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCartLines((prev) =>
                              prev.filter((l) => l.product.id !== line.product.id)
                            )
                          }
                          aria-label="Remover item do pedido"
                          className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-lg text-stone-400 hover:text-red-600 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleCommitCart}
                  disabled={submitting}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-stone-50 dark:text-stone-950 text-sm font-semibold transition-colors cursor-pointer"
                >
                  {submitting ? 'Finalizando...' : 'Finalizar Venda Completa'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Recent Sales Table (Desktop) + Cards (Mobile) */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            Últimas Vendas & Saídas Rápidas
          </h3>
          <span className="font-mono-tabular text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {sales.length} registros
          </span>
        </div>

        {sales.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500 dark:text-stone-400">
            Nenhuma venda registrada até o momento.
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-stone-100 dark:divide-stone-800">
              {sales.slice(0, 25).map((sale) => {
                const saleUnit = sale.unitLabel || productUnitMap.get(sale.productId);
                return (
                <div key={sale.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-900 dark:text-stone-100 break-words leading-snug">
                        {sale.productName}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400 mt-0.5 break-words">
                        {sale.orderRef} · {sale.saleDate} ·{' '}
                        {sale.saleType === 'quick_exit' ? 'Saída Rápida' : 'Venda'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100">
                        {formatBRL(sale.totalRevenue)}
                      </p>
                      <p className="font-mono-tabular text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Lucro: {formatBRL(sale.profit)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-100 dark:border-stone-800/70 text-[11px] text-stone-500 dark:text-stone-400">
                    <span className="break-words">
                      {sale.customerName} · {getPaymentMethodLabel(sale.paymentMethod)}
                    </span>
                    <span className="font-mono-tabular text-stone-700 dark:text-stone-300 shrink-0">
                      {formatQuantityByUnit(sale.quantityKg, saleUnit)} · Por {sale.performedByName}
                    </span>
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
                    <th className="py-3 px-4 font-medium">Pedido / Data</th>
                    <th className="py-3 px-4 font-medium">Corte</th>
                    <th className="py-3 px-4 font-medium">Cliente</th>
                    <th className="py-3 px-4 font-medium">Sócio</th>
                    <th className="py-3 px-4 font-medium text-right">Qtd.</th>
                    <th className="py-3 px-4 font-medium text-right">Receita</th>
                    <th className="py-3 px-4 font-medium text-right">Lucro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {sales.slice(0, 25).map((sale) => {
                    const saleUnit = sale.unitLabel || productUnitMap.get(sale.productId);
                    return (
                    <tr
                      key={sale.id}
                      className="hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="font-mono-tabular font-medium text-stone-900 dark:text-stone-100">
                          {sale.orderRef}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400">
                          {sale.saleDate} · {sale.saleType === 'quick_exit' ? 'Saída Rápida' : 'Venda'}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-medium text-stone-800 dark:text-stone-200">
                        {sale.productName}
                      </td>
                      <td className="py-3 px-4 text-stone-600 dark:text-stone-300">
                        <p>{sale.customerName}</p>
                        <p className="text-[11px] text-stone-400">
                          {getPaymentMethodLabel(sale.paymentMethod)}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-stone-600 dark:text-stone-300">
                        {sale.performedByName}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-stone-800 dark:text-stone-200">
                        {formatQuantityByUnit(sale.quantityKg, saleUnit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-stone-900 dark:text-stone-100">
                        {formatBRL(sale.totalRevenue)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatBRL(sale.profit)}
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
        </>
      )}
    </div>
  );
}
