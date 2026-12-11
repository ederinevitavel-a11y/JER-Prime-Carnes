import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  ClipboardList,
  FileDown,
  Package,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import { exportMonthlyReportPdf } from '../../utils/pdfReportExporter';
import {
  formatBRL,
  formatPercent,
  formatQuantityByUnit,
  formatSplitVolume,
  getMonthLabel,
  getPaymentMethodLabel,
  normalizePricingUnit,
} from '../../constants/catalogDefaults';
import type {
  DashboardTab,
  OrderStatus,
  PricingUnit,
  Product,
  Sale,
  StockMovement,
  StockNotification,
  StoreOrder,
} from '../../types';
import {
  MonthlyRevenueProfitChart,
  NobleCutsPeriodRecharts,
  PartnerActivityChart,
  ProductShareDonutChart,
  type MonthlyChartPoint,
  type PartnerActivityPoint,
  type ProductShareSlice,
} from './DynamicCharts';

interface FinancialDashboardViewProps {
  products: Product[];
  sales: Sale[];
  orders?: StoreOrder[];
  movements: StockMovement[];
  notifications: StockNotification[];
  pendingOrdersCount?: number;
  issuedBy?: string;
  onNavigate: (tab: DashboardTab) => void;
  onOpenPendingOrders?: () => void;
  onInitializeBase: () => Promise<void>;
  onOpenNotifications: () => void;
}

const SLICE_COLORS = [
  { colorClass: 'bg-red-800', strokeColor: '#991B1B' },
  { colorClass: 'bg-amber-600', strokeColor: '#D97706' },
  { colorClass: 'bg-stone-700', strokeColor: '#44403C' },
  { colorClass: 'bg-emerald-700', strokeColor: '#047857' },
];

type DashboardOrderTab = 'active' | 'preorder' | 'storefront' | 'completed';

const ORDER_STATUS_TEXT: Record<OrderStatus, string> = {
  pending: 'Pendente',
  reserved: 'Encomenda Reservada',
  completed: 'Aprovado & Faturado',
  cancelled: 'Cancelado',
};

function formatDateBr(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function resolveOrderMonth(order: StoreOrder, fallbackMonth: string): string {
  if (order.deliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(order.deliveryDate)) {
    return order.deliveryDate.slice(0, 7);
  }
  try {
    const dt = order.createdAt?.toDate?.();
    if (dt) return dt.toISOString().slice(0, 7);
  } catch {
    // fallback below
  }
  return fallbackMonth;
}

export function FinancialDashboardView({
  products,
  sales,
  orders = [],
  movements,
  notifications,
  pendingOrdersCount = 0,
  issuedBy,
  onNavigate,
  onOpenPendingOrders,
  onInitializeBase,
  onOpenNotifications,
}: FinancialDashboardViewProps) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const todayIso = new Date().toISOString().slice(0, 10);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [orderTab, setOrderTab] = useState<DashboardOrderTab>('active');
  const [seeding, setSeeding] = useState(false);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    for (const s of sales) {
      if (s.saleMonth) set.add(s.saleMonth);
    }
    for (const o of orders) {
      set.add(resolveOrderMonth(o, currentMonth));
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [sales, orders, currentMonth]);

  const productUnitMap = useMemo(() => {
    const map = new Map<string, PricingUnit>();
    for (const p of products) {
      map.set(p.id, normalizePricingUnit(p.unitLabel));
    }
    return map;
  }, [products]);

  const monthSales = useMemo(
    () => sales.filter((s) => s.saleMonth === selectedMonth),
    [sales, selectedMonth]
  );

  const monthlyRevenue = monthSales.reduce((acc, s) => acc + s.totalRevenue, 0);
  const monthlyCost = monthSales.reduce((acc, s) => acc + s.totalCost, 0);
  const monthlyProfit = monthSales.reduce((acc, s) => acc + s.profit, 0);
  const monthlyMargin = monthlyRevenue > 0 ? (monthlyProfit / monthlyRevenue) * 100 : 0;
  const monthlyKg = monthSales.reduce((acc, s) => acc + s.quantityKg, 0);

  const monthSalesSplit = useMemo(() => {
    let kg = 0;
    let pkg = 0;
    for (const s of monthSales) {
      const unit = normalizePricingUnit(s.unitLabel || productUnitMap.get(s.productId));
      if (unit === 'kg') kg += s.quantityKg;
      else pkg += s.quantityKg;
    }
    return { kg, pkg };
  }, [monthSales, productUnitMap]);

  const inventoryCostValue = products.reduce((acc, p) => acc + p.stockKg * p.costPerKg, 0);
  const inventorySaleValue = products.reduce((acc, p) => acc + p.stockKg * p.pricePerKg, 0);
  const stockVolumeSplit = useMemo(() => {
    let kg = 0;
    let pkg = 0;
    for (const p of products) {
      if (normalizePricingUnit(p.unitLabel) === 'kg') kg += p.stockKg;
      else pkg += p.stockKg;
    }
    return { kg, pkg };
  }, [products]);

  const activeAlerts = notifications.filter((n) => n.status !== 'resolved');

  const getOrderSplit = (order: StoreOrder) => {
    let kg = 0;
    let pkg = 0;
    for (const item of order.items) {
      const unit = normalizePricingUnit(item.unitLabel || productUnitMap.get(item.productId));
      if (unit === 'kg') kg += item.quantityKg;
      else pkg += item.quantityKg;
    }
    return { kg, pkg };
  };

  const ordersSummary = useMemo(() => {
    const catalogIds = new Set(products.map((p) => p.id));
    const active = orders.filter((o) => o.status === 'pending' || o.status === 'reserved');
    const activePreOrders = active.filter((o) => o.source === 'custom_preorder');
    const activeStorefront = active.filter((o) => o.source === 'storefront');
    const allPreOrders = orders.filter((o) => o.source === 'custom_preorder');
    const allStorefront = orders.filter((o) => o.source === 'storefront');

    const monthOrders = orders.filter(
      (o) => resolveOrderMonth(o, currentMonth) === selectedMonth
    );
    const monthCompleted = monthOrders.filter((o) => o.status === 'completed');
    const monthCancelled = monthOrders.filter((o) => o.status === 'cancelled');

    const sumOrderSplit = (list: StoreOrder[]) => {
      let kg = 0;
      let pkg = 0;
      for (const order of list) {
        for (const item of order.items) {
          const unit = normalizePricingUnit(
            item.unitLabel || productUnitMap.get(item.productId)
          );
          if (unit === 'kg') kg += item.quantityKg;
          else pkg += item.quantityKg;
        }
      }
      return { kg, pkg };
    };

    let reservedKgOnly = 0;
    let reservedPkgOnly = 0;
    for (const order of active) {
      for (const item of order.items) {
        if (catalogIds.has(item.productId)) {
          const unit = normalizePricingUnit(
            item.unitLabel || productUnitMap.get(item.productId)
          );
          if (unit === 'kg') reservedKgOnly += item.quantityKg;
          else reservedPkgOnly += item.quantityKg;
        }
      }
    }

    const sortedActive = [...active].sort((a, b) => {
      if (a.deliveryDate && b.deliveryDate) return a.deliveryDate.localeCompare(b.deliveryDate);
      if (a.deliveryDate) return -1;
      if (b.deliveryDate) return 1;
      return 0;
    });

    const overdueOrTodayCount = active.filter(
      (o) => Boolean(o.deliveryDate) && o.deliveryDate <= todayIso
    ).length;

    return {
      active: sortedActive,
      activeEstimatedTotal: active.reduce((acc, o) => acc + o.estimatedTotal, 0),
      activeSplit: sumOrderSplit(active),
      activePreOrdersCount: activePreOrders.length,
      activePreOrdersTotal: activePreOrders.reduce((acc, o) => acc + o.estimatedTotal, 0),
      activePreOrdersSplit: sumOrderSplit(activePreOrders),
      activeStorefrontCount: activeStorefront.length,
      activeStorefrontTotal: activeStorefront.reduce((acc, o) => acc + o.estimatedTotal, 0),
      activeStorefrontSplit: sumOrderSplit(activeStorefront),
      allPreOrders,
      allStorefront,
      monthCompleted,
      monthCompletedTotal: monthCompleted.reduce((acc, o) => acc + o.estimatedTotal, 0),
      monthCancelledCount: monthCancelled.length,
      reservedKgOnly,
      reservedPkgOnly,
      overdueOrTodayCount,
    };
  }, [orders, products, productUnitMap, selectedMonth, currentMonth, todayIso]);

  const displayedOrders = useMemo(() => {
    if (orderTab === 'active') return ordersSummary.active;
    if (orderTab === 'preorder') return ordersSummary.allPreOrders;
    if (orderTab === 'storefront') return ordersSummary.allStorefront;
    return ordersSummary.monthCompleted;
  }, [orderTab, ordersSummary]);

  const chartSeries: MonthlyChartPoint[] = useMemo(() => {
    const byMonth = new Map<string, MonthlyChartPoint>();
    for (const m of [...availableMonths].reverse()) {
      byMonth.set(m, {
        key: m,
        label: m.slice(5) + '/' + m.slice(2, 4),
        revenue: 0,
        cost: 0,
        profit: 0,
        kg: 0,
        kgOnly: 0,
        pkgOnly: 0,
      });
    }
    for (const s of sales) {
      const existing = byMonth.get(s.saleMonth);
      if (existing) {
        const unit = normalizePricingUnit(s.unitLabel || productUnitMap.get(s.productId));
        existing.revenue += s.totalRevenue;
        existing.cost += s.totalCost;
        existing.profit += s.profit;
        existing.kg += s.quantityKg;
        if (unit === 'kg') existing.kgOnly = (existing.kgOnly || 0) + s.quantityKg;
        else existing.pkgOnly = (existing.pkgOnly || 0) + s.quantityKg;
      }
    }
    return Array.from(byMonth.values());
  }, [sales, availableMonths, productUnitMap]);

  const productSlices: ProductShareSlice[] = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; revenue: number; profit: number; kg: number; unitLabel: PricingUnit }
    >();
    for (const s of monthSales) {
      const unit = normalizePricingUnit(s.unitLabel || productUnitMap.get(s.productId));
      const prev = map.get(s.productId) || {
        id: s.productId,
        name: s.productName,
        revenue: 0,
        profit: 0,
        kg: 0,
        unitLabel: unit,
      };
      prev.revenue += s.totalRevenue;
      prev.profit += s.profit;
      prev.kg += s.quantityKg;
      map.set(s.productId, prev);
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .map((item, idx) => ({
        ...item,
        ...SLICE_COLORS[idx % SLICE_COLORS.length],
      }));
  }, [monthSales, productUnitMap]);

  const partnerStats: PartnerActivityPoint[] = useMemo(() => {
    const map = new Map<string, PartnerActivityPoint>();
    for (const m of movements) {
      const prev = map.get(m.performedByEmail) || {
        name: m.performedByName,
        email: m.performedByEmail,
        operationsCount: 0,
        revenueGenerated: 0,
        kgSold: 0,
      };
      prev.operationsCount += 1;
      map.set(m.performedByEmail, prev);
    }
    for (const s of monthSales) {
      const prev = map.get(s.performedByEmail) || {
        name: s.performedByName,
        email: s.performedByEmail,
        operationsCount: 0,
        revenueGenerated: 0,
        kgSold: 0,
      };
      prev.revenueGenerated += s.totalRevenue;
      prev.kgSold += s.quantityKg;
      map.set(s.performedByEmail, prev);
    }
    return Array.from(map.values()).sort((a, b) => b.operationsCount - a.operationsCount);
  }, [movements, monthSales]);

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onInitializeBase();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header & Month Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-50">
            Dashboard Financeiro & Operacional
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Receita mensal, lucro líquido, giro por corte e rastreabilidade dos sócios.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Selecionar mês de referência"
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 text-sm sm:text-xs font-medium capitalize"
          >
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {getMonthLabel(m)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              exportMonthlyReportPdf({
                selectedMonth,
                products,
                sales,
                issuedBy,
              })
            }
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 min-h-[44px] sm:min-h-0 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileDown className="w-3.5 h-3.5 text-red-800 dark:text-red-400" />
            Exportar PDF
          </button>
        </div>
      </div>

      {/* First-Time Base Catalog Initialization Card */}
      {products.length === 0 && (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-stone-900 dark:text-stone-50">
              Inicializar Catálogo Base JER PRIME CARNES
            </h3>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              Carregue instantaneamente os cortes iniciais <strong className="text-stone-700 dark:text-stone-200">Picanha Black</strong> e <strong className="text-stone-700 dark:text-stone-200">Contrafilé 1953</strong> no banco de dados com estoque de segurança configurado.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSeed}
            disabled={seeding}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[44px] py-2.5 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Package className="w-4 h-4" />
            {seeding ? 'Carregando...' : 'Inicializar Cortes Base'}
          </button>
        </div>
      )}

      {/* Pending Storefront Orders & Pre-Orders Banner */}
      {pendingOrdersCount > 0 && (
        <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShoppingBag className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                {pendingOrdersCount}{' '}
                {pendingOrdersCount === 1
                  ? 'pedido ou encomenda aguardando aprovação'
                  : 'pedidos e encomendas aguardando aprovação'}
              </p>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                Aprove com 1 clique para registrar o faturamento e dar baixa automática no estoque.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => (onOpenPendingOrders ? onOpenPendingOrders() : onNavigate('quick-exit'))}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Ver Pedidos e Dar Baixa
          </button>
        </div>
      )}

      {/* Low-Stock Alert Banner */}
      {activeAlerts.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                {activeAlerts.length}{' '}
                {activeAlerts.length === 1
                  ? 'corte atingiu o estoque mínimo de segurança'
                  : 'cortes atingiram o estoque mínimo de segurança'}
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5 break-words">
                {activeAlerts
                  .map(
                    (a) =>
                      `${a.productName} (${formatQuantityByUnit(a.currentStockKg, productUnitMap.get(a.productId))})`
                  )
                  .join(' · ')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={onOpenNotifications}
              className="flex-1 sm:flex-none min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-amber-900 hover:bg-amber-800 text-amber-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Ver Alertas
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="flex-1 sm:flex-none min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors cursor-pointer whitespace-nowrap"
            >
              Repor Estoque
            </button>
          </div>
        </div>
      )}

      {/* 4 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-5 space-y-2 min-w-0">
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Faturamento ({selectedMonth})
          </p>
          <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-50 break-words">
            {formatBRL(monthlyRevenue)}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 font-mono-tabular">
            Custo: {formatBRL(monthlyCost)} · {monthSales.length} vendas
          </p>
        </div>

        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-5 space-y-2 min-w-0">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
              Lucro Líquido Mensal
            </p>
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <p
            className={`font-mono-tabular text-xl sm:text-2xl font-bold break-words ${
              monthlyProfit >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatBRL(monthlyProfit)}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 font-mono-tabular">
            Margem líquida: {formatPercent(monthlyMargin)}
          </p>
        </div>

        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-5 space-y-2 min-w-0">
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Volume Vendido no Mês
          </p>
          <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-50 break-words">
            {formatSplitVolume(monthSalesSplit.kg, monthSalesSplit.pkg)}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 font-mono-tabular">
            {monthSalesSplit.kg > 0 && monthSalesSplit.pkg > 0
              ? `Ticket médio/venda: ${formatBRL(
                  monthSales.length > 0 ? monthlyRevenue / monthSales.length : 0
                )}`
              : `Ticket médio/${monthSalesSplit.kg > 0 ? 'kg' : 'pacote'}: ${formatBRL(
                  monthlyKg > 0 ? monthlyRevenue / monthlyKg : 0
                )}`}
          </p>
        </div>

        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-5 space-y-2 min-w-0">
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Estoque Atual (Câmara Fria)
          </p>
          <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-50 break-words">
            {formatSplitVolume(stockVolumeSplit.kg, stockVolumeSplit.pkg)}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 font-mono-tabular break-words">
            Potencial venda: {formatBRL(inventorySaleValue)} (Custo: {formatBRL(inventoryCostValue)})
            {(ordersSummary.reservedKgOnly > 0 || ordersSummary.reservedPkgOnly > 0) &&
              ` · Comprometido em pedidos/encomendas: ${formatSplitVolume(
                ordersSummary.reservedKgOnly,
                ordersSummary.reservedPkgOnly
              )}`}
          </p>
        </div>
      </div>

      {/* Orders & Custom Pre-Orders (Encomendas) Dashboard Section */}
      <section className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-red-800 dark:text-red-400 shrink-0" />
              <h3 className="text-sm sm:text-base font-bold text-stone-900 dark:text-stone-100 break-words">
                Encomendas &amp; Pedidos da Vitrine
              </h3>
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 break-words">
              Visão em tempo real das encomendas agendadas, pedidos da vitrine aguardando baixa e faturamento concluído.
            </p>
          </div>

          <button
            type="button"
            onClick={() => (onOpenPendingOrders ? onOpenPendingOrders() : onNavigate('quick-exit'))}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 min-h-[42px] sm:min-h-0 py-2 rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Gerenciar Pedidos &amp; Encomendas
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 4 Structured Tabular Order Summary Cells */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-stone-200 dark:border-stone-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-stone-800 bg-stone-50/60 dark:bg-stone-950/50">
          <div className="p-3.5 sm:p-4 space-y-1 min-w-0">
            <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Em Aberto (A Faturar)
            </p>
            <p className="font-mono-tabular text-lg font-bold text-stone-900 dark:text-stone-50 break-words">
              {formatBRL(ordersSummary.activeEstimatedTotal)}
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono-tabular break-words">
              {ordersSummary.active.length} em aberto ·{' '}
              {formatSplitVolume(ordersSummary.activeSplit.kg, ordersSummary.activeSplit.pkg)}
              {ordersSummary.overdueOrTodayCount > 0 &&
                ` · ${ordersSummary.overdueOrTodayCount} p/ hoje ou atrasada`}
            </p>
          </div>

          <div className="p-3.5 sm:p-4 space-y-1 min-w-0">
            <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Encomendas Agendadas
            </p>
            <p className="font-mono-tabular text-lg font-bold text-amber-700 dark:text-amber-400 break-words">
              {ordersSummary.activePreOrdersCount}{' '}
              <span className="text-xs font-semibold">
                {ordersSummary.activePreOrdersCount === 1 ? 'encomenda' : 'encomendas'}
              </span>
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono-tabular break-words">
              {formatBRL(ordersSummary.activePreOrdersTotal)} ·{' '}
              {formatSplitVolume(
                ordersSummary.activePreOrdersSplit.kg,
                ordersSummary.activePreOrdersSplit.pkg
              )}
            </p>
          </div>

          <div className="p-3.5 sm:p-4 space-y-1 min-w-0">
            <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Pedidos da Vitrine (Pendentes)
            </p>
            <p className="font-mono-tabular text-lg font-bold text-emerald-700 dark:text-emerald-400 break-words">
              {ordersSummary.activeStorefrontCount}{' '}
              <span className="text-xs font-semibold">
                {ordersSummary.activeStorefrontCount === 1 ? 'pedido' : 'pedidos'}
              </span>
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono-tabular break-words">
              {formatBRL(ordersSummary.activeStorefrontTotal)} ·{' '}
              {formatSplitVolume(
                ordersSummary.activeStorefrontSplit.kg,
                ordersSummary.activeStorefrontSplit.pkg
              )}
            </p>
          </div>

          <div className="p-3.5 sm:p-4 space-y-1 min-w-0">
            <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
              Concluídas ({selectedMonth})
            </p>
            <p className="font-mono-tabular text-lg font-bold text-stone-900 dark:text-stone-50 break-words">
              {formatBRL(ordersSummary.monthCompletedTotal)}
            </p>
            <p className="text-[11px] text-stone-500 dark:text-stone-400 font-mono-tabular break-words">
              {ordersSummary.monthCompleted.length} aprovadas
              {ordersSummary.monthCancelledCount > 0 &&
                ` · ${ordersSummary.monthCancelledCount} canceladas`}
            </p>
          </div>
        </div>

        {/* Interactive Filter Tabs */}
        <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700">
          <button
            type="button"
            onClick={() => setOrderTab('active')}
            className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors text-center leading-tight cursor-pointer ${
              orderTab === 'active'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-50'
            }`}
          >
            Em Aberto ({ordersSummary.active.length})
          </button>
          <button
            type="button"
            onClick={() => setOrderTab('preorder')}
            className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors text-center leading-tight cursor-pointer ${
              orderTab === 'preorder'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-50'
            }`}
          >
            Encomendas ({ordersSummary.allPreOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setOrderTab('storefront')}
            className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors text-center leading-tight cursor-pointer ${
              orderTab === 'storefront'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-50'
            }`}
          >
            Vitrine ({ordersSummary.allStorefront.length})
          </button>
          <button
            type="button"
            onClick={() => setOrderTab('completed')}
            className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors text-center leading-tight cursor-pointer ${
              orderTab === 'completed'
                ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-50'
            }`}
          >
            Concluídas ({ordersSummary.monthCompleted.length})
          </button>
        </div>

        {/* Orders List */}
        {displayedOrders.length === 0 ? (
          <div className="py-6 text-center space-y-2 border-t border-stone-100 dark:border-stone-800">
            <p className="text-xs sm:text-sm text-stone-500 dark:text-stone-400">
              {orderTab === 'active'
                ? 'Nenhum pedido da vitrine ou encomenda pendente no momento.'
                : orderTab === 'preorder'
                ? 'Nenhuma encomenda personalizada registrada ainda.'
                : orderTab === 'storefront'
                ? 'Nenhum pedido recebido pela vitrine pública ainda.'
                : `Nenhuma encomenda ou pedido concluído em ${selectedMonth}.`}
            </p>
            <button
              type="button"
              onClick={() =>
                onOpenPendingOrders ? onOpenPendingOrders() : onNavigate('quick-exit')
              }
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 dark:text-red-400 hover:underline cursor-pointer"
            >
              Registrar encomenda ou ver histórico completo
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800">
            {displayedOrders.slice(0, 6).map((order) => {
              const isActive = order.status === 'pending' || order.status === 'reserved';
              const isOverdue = isActive && Boolean(order.deliveryDate) && order.deliveryDate < todayIso;
              const isToday = isActive && order.deliveryDate === todayIso;
              const statusColorClass =
                order.status === 'completed'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : order.status === 'cancelled'
                  ? 'text-stone-400 dark:text-stone-500'
                  : order.status === 'reserved'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-red-700 dark:text-red-400';

              return (
                <div
                  key={order.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-500 dark:text-stone-400">
                      <span className="font-mono-tabular font-semibold text-stone-700 dark:text-stone-200">
                        {order.orderCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {order.source === 'storefront' ? 'Vitrine Pública' : 'Encomenda'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-semibold ${statusColorClass}`}>
                        {ORDER_STATUS_TEXT[order.status]}
                      </span>
                      {isOverdue && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-red-700 dark:text-red-400">
                            Entrega em atraso
                          </span>
                        </>
                      )}
                      {isToday && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-amber-700 dark:text-amber-400">
                            Entrega hoje
                          </span>
                        </>
                      )}
                    </div>

                    <p className="font-semibold text-stone-900 dark:text-stone-100 break-words leading-snug">
                      {order.customerName}
                      {order.customerPhone ? ` (${order.customerPhone})` : ''}
                    </p>

                    <p className="text-stone-600 dark:text-stone-300 break-words leading-snug">
                      {order.itemsSummary ||
                        order.items
                          .map(
                            (i) =>
                              `${formatQuantityByUnit(i.quantityKg, i.unitLabel || productUnitMap.get(i.productId))} ${i.productName}`
                          )
                          .join(' · ')}
                    </p>
                  </div>

                  <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 shrink-0">
                    <div className="sm:text-right">
                      <p className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100">
                        {formatBRL(order.estimatedTotal)}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400">
                        {(() => {
                          const split = getOrderSplit(order);
                          return formatSplitVolume(split.kg, split.pkg);
                        })()}{' '}
                        · {getPaymentMethodLabel(order.paymentMethod)}
                      </p>
                    </div>

                    {order.deliveryDate && (
                      <span className="inline-flex items-center gap-1 font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400">
                        <Calendar className="w-3 h-3 shrink-0" />
                        {formatDateBr(order.deliveryDate)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {displayedOrders.length > 6 && (
              <div className="pt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() =>
                    onOpenPendingOrders ? onOpenPendingOrders() : onNavigate('quick-exit')
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-800 dark:text-red-400 hover:underline cursor-pointer"
                >
                  Ver todos os {displayedOrders.length} registros em Pedidos &amp; Encomendas
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Recharts Period Revenue & Noble Cuts Exits */}
      <section className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 min-w-0">
        <NobleCutsPeriodRecharts
          sales={sales}
          products={products}
          selectedMonth={selectedMonth}
          onNavigateToSales={() => onNavigate('quick-exit')}
        />
      </section>

      {/* Dynamic Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Evolução Mensal: Receita vs Lucro Líquido
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Comparativo consolidado de faturamento, custo e margem realizada
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1 text-xs font-medium text-red-800 dark:text-red-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Ver Relatório
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <MonthlyRevenueProfitChart data={chartSeries} />
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
          <div>
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              Participação por Corte ({selectedMonth})
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Distribuição de receita e volume entre os produtos
            </p>
          </div>
          <ProductShareDonutChart slices={productSlices} />
        </div>
      </div>

      {/* Bottom Row: Partner Activity & Recent Movements */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Operações por Sócio
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Movimentações e faturamento atribuídos por sócio
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-medium text-red-800 dark:text-red-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Auditoria
            </button>
          </div>
          <PartnerActivityChart data={partnerStats} />
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Movimentações Recentes no Estoque
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Últimas entradas e saídas registradas no sistema
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-red-800 dark:text-red-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Abrir Estoque
            </button>
          </div>

          {movements.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400 py-6 text-center">
              Nenhuma movimentação registrada ainda.
            </p>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              {movements.slice(0, 6).map((m) => {
                const unit = productUnitMap.get(m.productId);
                return (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-stone-900 dark:text-stone-100 break-words leading-snug">
                      {m.productName} · {m.reason}
                    </p>
                    <p className="text-stone-500 dark:text-stone-400">
                      Por {m.performedByName}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className={`font-mono-tabular font-semibold ${
                        m.quantityDeltaKg > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {m.quantityDeltaKg > 0 ? '+' : ''}
                      {formatQuantityByUnit(m.quantityDeltaKg, unit)}
                    </span>
                    <p className="font-mono-tabular text-[11px] text-stone-400">
                      Saldo: {formatQuantityByUnit(m.newStockKg, unit)}
                    </p>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
