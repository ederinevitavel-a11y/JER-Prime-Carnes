import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Package,
  TrendingUp,
} from 'lucide-react';
import {
  formatBRL,
  formatKg,
  formatPercent,
  getMonthLabel,
} from '../../constants/catalogDefaults';
import type {
  DashboardTab,
  Product,
  Sale,
  StockMovement,
  StockNotification,
} from '../../types';
import {
  MonthlyRevenueProfitChart,
  PartnerActivityChart,
  ProductShareDonutChart,
  type MonthlyChartPoint,
  type PartnerActivityPoint,
  type ProductShareSlice,
} from './DynamicCharts';

interface FinancialDashboardViewProps {
  products: Product[];
  sales: Sale[];
  movements: StockMovement[];
  notifications: StockNotification[];
  onNavigate: (tab: DashboardTab) => void;
  onInitializeBase: () => Promise<void>;
  onOpenNotifications: () => void;
}

const SLICE_COLORS = [
  { colorClass: 'bg-red-800', strokeColor: '#991B1B' },
  { colorClass: 'bg-amber-600', strokeColor: '#D97706' },
  { colorClass: 'bg-stone-700', strokeColor: '#44403C' },
  { colorClass: 'bg-emerald-700', strokeColor: '#047857' },
];

export function FinancialDashboardView({
  products,
  sales,
  movements,
  notifications,
  onNavigate,
  onInitializeBase,
  onOpenNotifications,
}: FinancialDashboardViewProps) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [seeding, setSeeding] = useState(false);

  const availableMonths = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    for (const s of sales) {
      if (s.saleMonth) set.add(s.saleMonth);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [sales, currentMonth]);

  const monthSales = useMemo(
    () => sales.filter((s) => s.saleMonth === selectedMonth),
    [sales, selectedMonth]
  );

  const monthlyRevenue = monthSales.reduce((acc, s) => acc + s.totalRevenue, 0);
  const monthlyCost = monthSales.reduce((acc, s) => acc + s.totalCost, 0);
  const monthlyProfit = monthSales.reduce((acc, s) => acc + s.profit, 0);
  const monthlyMargin = monthlyRevenue > 0 ? (monthlyProfit / monthlyRevenue) * 100 : 0;
  const monthlyKg = monthSales.reduce((acc, s) => acc + s.quantityKg, 0);

  const inventoryCostValue = products.reduce((acc, p) => acc + p.stockKg * p.costPerKg, 0);
  const inventorySaleValue = products.reduce((acc, p) => acc + p.stockKg * p.pricePerKg, 0);
  const totalStockKg = products.reduce((acc, p) => acc + p.stockKg, 0);

  const activeAlerts = notifications.filter((n) => n.status !== 'resolved');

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
      });
    }
    for (const s of sales) {
      const existing = byMonth.get(s.saleMonth);
      if (existing) {
        existing.revenue += s.totalRevenue;
        existing.cost += s.totalCost;
        existing.profit += s.profit;
        existing.kg += s.quantityKg;
      }
    }
    return Array.from(byMonth.values());
  }, [sales, availableMonths]);

  const productSlices: ProductShareSlice[] = useMemo(() => {
    const map = new Map<string, { id: string; name: string; revenue: number; profit: number; kg: number }>();
    for (const s of monthSales) {
      const prev = map.get(s.productId) || {
        id: s.productId,
        name: s.productName,
        revenue: 0,
        profit: 0,
        kg: 0,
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
  }, [monthSales]);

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

        <div className="flex items-center">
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
                {activeAlerts.map((a) => `${a.productName} (${formatKg(a.currentStockKg)})`).join(' · ')}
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
            Unidades Vendidas no Mês (pacote)
          </p>
          <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-50 break-words">
            {formatKg(monthlyKg)}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 font-mono-tabular">
            Ticket médio/pacote:{' '}
            {formatBRL(monthlyKg > 0 ? monthlyRevenue / monthlyKg : 0)}
          </p>
        </div>

        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-5 space-y-2 min-w-0">
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Estoque Atual (Câmara Fria)
          </p>
          <p className="font-mono-tabular text-xl sm:text-2xl font-bold text-stone-900 dark:text-stone-50 break-words">
            {formatKg(totalStockKg)}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400 font-mono-tabular break-words">
            Potencial venda: {formatBRL(inventorySaleValue)} (Custo: {formatBRL(inventoryCostValue)})
          </p>
        </div>
      </div>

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
              {movements.slice(0, 6).map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-stone-900 dark:text-stone-100 truncate">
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
                      {formatKg(m.quantityDeltaKg)}
                    </span>
                    <p className="font-mono-tabular text-[11px] text-stone-400">
                      Saldo: {formatKg(m.newStockKg)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
