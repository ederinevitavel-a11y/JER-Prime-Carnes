import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatBRL,
  formatPercent,
  formatQuantityByUnit,
  formatSplitVolume,
  normalizePricingUnit,
} from '../../constants/catalogDefaults';
import type { PricingUnit, Product, Sale } from '../../types';

export interface MonthlyChartPoint {
  key: string;
  label: string;
  revenue: number;
  cost: number;
  profit: number;
  kg: number;
  kgOnly?: number;
  pkgOnly?: number;
}

type PeriodPreset = '7d' | '30d' | 'month' | 'monthly';

interface CutBreakdownItem {
  name: string;
  exits: number;
  revenue: number;
  unitLabel?: PricingUnit;
}

interface PeriodChartPoint {
  key: string;
  label: string;
  fullLabel: string;
  revenue: number;
  profit: number;
  exits: number;
  exitsKg: number;
  exitsPkg: number;
  ordersCount: number;
  cuts: CutBreakdownItem[];
}

function formatCompactBRL(value: number): string {
  const num = Number(value) || 0;
  if (Math.abs(num) >= 1000) {
    return `R$ ${(num / 1000).toLocaleString('pt-BR', {
      minimumFractionDigits: num % 1000 === 0 ? 0 : 1,
      maximumFractionDigits: 1,
    })}k`;
  }
  return `R$ ${num.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDayShort(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${day}/${month}`;
}

function formatDayFull(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatMonthShort(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  return `${m}/${y?.slice(2) ?? ''}`;
}

function formatMonthFull(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
  });
}

interface PeriodTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: PeriodChartPoint }>;
}

function PeriodChartTooltip({ active, payload }: PeriodTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  const margin = point.revenue > 0 ? (point.profit / point.revenue) * 100 : 0;

  return (
    <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg shadow-lg p-3 text-xs space-y-2 min-w-[220px] max-w-[280px]">
      <div className="flex items-center justify-between gap-3 border-b border-stone-100 dark:border-stone-800 pb-1.5">
        <span className="font-semibold text-stone-900 dark:text-stone-100 capitalize">
          {point.fullLabel}
        </span>
        <span className="font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400">
          {point.ordersCount} {point.ordersCount === 1 ? 'op.' : 'ops.'}
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-stone-300">
            <span className="w-2 h-2 rounded-xs bg-stone-800 dark:bg-stone-200 inline-block" />
            Faturamento
          </span>
          <span className="font-mono-tabular font-semibold text-stone-900 dark:text-stone-100">
            {formatBRL(point.revenue)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-stone-300">
            <span className="w-2 h-2 rounded-xs bg-emerald-700 dark:bg-emerald-400 inline-block" />
            Lucro Líquido
          </span>
          <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
            {formatBRL(point.profit)} ({formatPercent(margin)})
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-stone-600 dark:text-stone-300">
            <span className="w-2 h-2 rounded-full bg-red-800 dark:bg-red-400 inline-block" />
            Saídas
          </span>
          <span className="font-mono-tabular font-semibold text-red-800 dark:text-red-400">
            {formatSplitVolume(point.exitsKg, point.exitsPkg)}
          </span>
        </div>
      </div>

      {point.cuts.length > 0 && (
        <div className="border-t border-stone-100 dark:border-stone-800 pt-1.5 space-y-1">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
            Carnes nobres no período
          </p>
          {point.cuts.slice(0, 4).map((cut) => (
            <div
              key={cut.name}
              className="flex items-center justify-between gap-2 text-[11px] text-stone-700 dark:text-stone-300"
            >
              <span className="break-words">{cut.name}</span>
              <span className="font-mono-tabular whitespace-nowrap shrink-0">
                {formatQuantityByUnit(cut.exits, cut.unitLabel)} · {formatBRL(cut.revenue)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NobleCutsPeriodRecharts({
  sales,
  products,
  selectedMonth,
  onNavigateToSales,
}: {
  sales: Sale[];
  products: Product[];
  selectedMonth?: string;
  onNavigateToSales?: () => void;
}) {
  const [period, setPeriod] = useState<PeriodPreset>('30d');
  const [selectedProductId, setSelectedProductId] = useState<string>('all');

  const productUnitMap = useMemo(() => {
    const map = new Map<string, PricingUnit>();
    for (const p of products) {
      map.set(p.id, normalizePricingUnit(p.unitLabel));
    }
    return map;
  }, [products]);

  const cutOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set(p.id, p.name);
    }
    for (const s of sales) {
      if (!map.has(s.productId)) {
        map.set(s.productId, s.productName);
      }
    }
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [products, sales]);

  const filteredSales = useMemo(() => {
    if (selectedProductId === 'all') return sales;
    return sales.filter((s) => s.productId === selectedProductId);
  }, [sales, selectedProductId]);

  const chartSeries: PeriodChartPoint[] = useMemo(() => {
    const accumulateCuts = (items: Sale[]): CutBreakdownItem[] => {
      const cutMap = new Map<string, CutBreakdownItem>();
      for (const s of items) {
        const unit = normalizePricingUnit(s.unitLabel || productUnitMap.get(s.productId));
        const prev = cutMap.get(s.productName) || {
          name: s.productName,
          exits: 0,
          revenue: 0,
          unitLabel: unit,
        };
        prev.exits += s.quantityKg;
        prev.revenue += s.totalRevenue;
        cutMap.set(s.productName, prev);
      }
      return Array.from(cutMap.values()).sort((a, b) => b.revenue - a.revenue);
    };

    const splitTotals = (items: Sale[]) => {
      let exitsKg = 0;
      let exitsPkg = 0;
      for (const s of items) {
        const unit = normalizePricingUnit(s.unitLabel || productUnitMap.get(s.productId));
        if (unit === 'kg') exitsKg += s.quantityKg;
        else exitsPkg += s.quantityKg;
      }
      return { exitsKg, exitsPkg };
    };

    if (period === 'monthly') {
      const monthKeys = new Set<string>();
      const now = new Date();
      for (let i = 5; i >= 0; i -= 1) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        monthKeys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
      for (const s of filteredSales) {
        if (s.saleMonth) monthKeys.add(s.saleMonth);
      }
      if (selectedMonth) monthKeys.add(selectedMonth);

      const sortedMonths = Array.from(monthKeys).sort((a, b) => a.localeCompare(b));
      return sortedMonths.map((monthKey) => {
        const items = filteredSales.filter((s) => s.saleMonth === monthKey);
        const { exitsKg, exitsPkg } = splitTotals(items);
        return {
          key: monthKey,
          label: formatMonthShort(monthKey),
          fullLabel: formatMonthFull(monthKey),
          revenue: items.reduce((acc, s) => acc + s.totalRevenue, 0),
          profit: items.reduce((acc, s) => acc + s.profit, 0),
          exits: items.reduce((acc, s) => acc + s.quantityKg, 0),
          exitsKg,
          exitsPkg,
          ordersCount: items.length,
          cuts: accumulateCuts(items),
        };
      });
    }

    if (period === 'month') {
      const targetMonth = selectedMonth || toIsoDate(new Date()).slice(0, 7);
      const [y, m] = targetMonth.split('-').map(Number);
      const daysInMonth = y && m ? new Date(y, m, 0).getDate() : 30;
      const salesByDay = new Map<string, Sale[]>();
      for (const s of filteredSales) {
        if (s.saleMonth === targetMonth && s.saleDate) {
          const arr = salesByDay.get(s.saleDate) || [];
          arr.push(s);
          salesByDay.set(s.saleDate, arr);
        }
      }

      const points: PeriodChartPoint[] = [];
      for (let day = 1; day <= daysInMonth; day += 1) {
        const iso = `${targetMonth}-${String(day).padStart(2, '0')}`;
        const items = salesByDay.get(iso) || [];
        const { exitsKg, exitsPkg } = splitTotals(items);
        points.push({
          key: iso,
          label: String(day).padStart(2, '0'),
          fullLabel: formatDayFull(iso),
          revenue: items.reduce((acc, s) => acc + s.totalRevenue, 0),
          profit: items.reduce((acc, s) => acc + s.profit, 0),
          exits: items.reduce((acc, s) => acc + s.quantityKg, 0),
          exitsKg,
          exitsPkg,
          ordersCount: items.length,
          cuts: accumulateCuts(items),
        });
      }
      return points;
    }

    const numDays = period === '7d' ? 7 : 30;
    const today = new Date();
    const salesByDay = new Map<string, Sale[]>();
    for (const s of filteredSales) {
      if (s.saleDate) {
        const arr = salesByDay.get(s.saleDate) || [];
        arr.push(s);
        salesByDay.set(s.saleDate, arr);
      }
    }

    const points: PeriodChartPoint[] = [];
    for (let i = numDays - 1; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = toIsoDate(d);
      const items = salesByDay.get(iso) || [];
      const { exitsKg, exitsPkg } = splitTotals(items);
      points.push({
        key: iso,
        label: formatDayShort(iso),
        fullLabel: formatDayFull(iso),
        revenue: items.reduce((acc, s) => acc + s.totalRevenue, 0),
        profit: items.reduce((acc, s) => acc + s.profit, 0),
        exits: items.reduce((acc, s) => acc + s.quantityKg, 0),
        exitsKg,
        exitsPkg,
        ordersCount: items.length,
        cuts: accumulateCuts(items),
      });
    }
    return points;
  }, [filteredSales, period, selectedMonth, productUnitMap]);

  const periodTotals = useMemo(() => {
    return chartSeries.reduce(
      (acc, p) => ({
        revenue: acc.revenue + p.revenue,
        profit: acc.profit + p.profit,
        exits: acc.exits + p.exits,
        exitsKg: acc.exitsKg + p.exitsKg,
        exitsPkg: acc.exitsPkg + p.exitsPkg,
        ordersCount: acc.ordersCount + p.ordersCount,
      }),
      { revenue: 0, profit: 0, exits: 0, exitsKg: 0, exitsPkg: 0, ordersCount: 0 }
    );
  }, [chartSeries]);

  const periodOptions: { id: PeriodPreset; label: string }[] = [
    { id: '7d', label: '7 dias' },
    { id: '30d', label: '30 dias' },
    { id: 'month', label: 'No mês' },
    { id: 'monthly', label: 'Mensal' },
  ];

  const periodMargin =
    periodTotals.revenue > 0 ? (periodTotals.profit / periodTotals.revenue) * 100 : 0;

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header & Interactive Period / Cut Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            Faturamento e Saídas de Carnes Nobres por Período
          </h3>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Acompanhamento integrado de receita bruta, lucro líquido e volume escoado
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 w-full lg:w-auto">
          <div
            role="group"
            aria-label="Selecionar período do gráfico"
            className="grid grid-cols-4 sm:inline-flex w-full sm:w-auto items-center gap-1 p-1 rounded-lg bg-stone-100 dark:bg-stone-800/80 border border-stone-200 dark:border-stone-700"
          >
            {periodOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-2 sm:px-3 min-h-[38px] sm:min-h-0 py-1.5 rounded-md text-[11px] sm:text-xs font-medium text-center transition-colors cursor-pointer whitespace-nowrap ${
                  period === opt.id
                    ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-50 shadow-xs'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            aria-label="Filtrar corte nobre no gráfico"
            className="w-full sm:w-auto min-h-[42px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 text-sm sm:text-xs font-medium"
          >
            <option value="all">Todos os cortes nobres</option>
            {cutOptions.map((cut) => (
              <option key={cut.id} value={cut.id}>
                {cut.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Period Summary Strip & Legend */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5 border-y border-stone-100 dark:border-stone-800/80 text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-stone-600 dark:text-stone-300">
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className="w-3 h-3 rounded-xs bg-stone-800 dark:bg-stone-200 inline-block" />
            Faturamento:{' '}
            <strong className="font-mono-tabular text-stone-900 dark:text-stone-100">
              {formatBRL(periodTotals.revenue)}
            </strong>
          </span>
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className="w-3 h-3 rounded-xs bg-emerald-700 dark:bg-emerald-400 inline-block" />
            Lucro:{' '}
            <strong className="font-mono-tabular text-emerald-700 dark:text-emerald-400">
              {formatBRL(periodTotals.profit)} ({formatPercent(periodMargin)})
            </strong>
          </span>
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <span className="w-3 h-0.5 bg-red-800 dark:bg-red-400 inline-block" />
            Saídas:{' '}
            <strong className="font-mono-tabular text-red-800 dark:text-red-400">
              {formatSplitVolume(periodTotals.exitsKg, periodTotals.exitsPkg)}
            </strong>
          </span>
        </div>

        <span className="font-mono-tabular text-stone-500 dark:text-stone-400 whitespace-nowrap">
          {periodTotals.ordersCount}{' '}
          {periodTotals.ordersCount === 1 ? 'operação no período' : 'operações no período'}
        </span>
      </div>

      {/* Recharts Canvas or Empty State */}
      {periodTotals.ordersCount === 0 ? (
        <div className="h-[260px] flex flex-col items-center justify-center text-center px-4 space-y-3 border border-dashed border-stone-200 dark:border-stone-800 rounded-lg">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
              Sem faturamento ou saídas neste período
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md">
              Assim que os sócios registrarem vendas ou saídas rápidas, o gráfico exibirá a evolução de receita e volume por período.
            </p>
          </div>
          {onNavigateToSales && (
            <button
              type="button"
              onClick={onNavigateToSales}
              className="px-4 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              Registrar Venda ou Saída
            </button>
          )}
        </div>
      ) : (
        <div className="w-full h-[300px] min-w-0">
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart
              data={chartSeries}
              margin={{ top: 10, right: 2, left: -12, bottom: 0 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="var(--chart-grid)"
              />
              <XAxis
                dataKey="label"
                tick={{ fill: 'var(--chart-axis)', fontSize: 10 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--chart-grid)' }}
                minTickGap={16}
              />
              <YAxis
                yAxisId="revenue"
                tickFormatter={formatCompactBRL}
                tick={{ fill: 'var(--chart-axis)', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={54}
              />
              <YAxis
                yAxisId="exits"
                orientation="right"
                allowDecimals={false}
                tickFormatter={(v: number) => `${v}`}
                tick={{ fill: 'var(--chart-exits)', fontSize: 10 }}
                tickLine={false}
                axisLine={false}
                width={34}
              />
              <Tooltip
                content={<PeriodChartTooltip />}
                cursor={{ fill: 'var(--chart-grid)', opacity: 0.35 }}
              />
              <Bar
                yAxisId="revenue"
                dataKey="revenue"
                name="Faturamento (R$)"
                fill="var(--chart-revenue)"
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
              <Bar
                yAxisId="revenue"
                dataKey="profit"
                name="Lucro Líquido (R$)"
                fill="var(--chart-profit)"
                radius={[4, 4, 0, 0]}
                maxBarSize={32}
              />
              <Line
                yAxisId="exits"
                type="monotone"
                dataKey="exits"
                name="Volume de Saídas"
                stroke="var(--chart-exits)"
                strokeWidth={2.5}
                dot={{ r: 3, fill: 'var(--chart-exits)', strokeWidth: 0 }}
                activeDot={{ r: 5.5 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

interface MonthlyBarTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: MonthlyChartPoint }>;
}

function MonthlyBarTooltip({ active, payload }: MonthlyBarTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0].payload;
  const margin = p.revenue > 0 ? (p.profit / p.revenue) * 100 : 0;

  return (
    <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 rounded-lg shadow-lg p-3 text-xs space-y-1.5 min-w-[200px]">
      <p className="font-semibold text-stone-900 dark:text-stone-100 border-b border-stone-100 dark:border-stone-800 pb-1">
        {p.label}
      </p>
      <div className="flex items-center justify-between gap-4">
        <span className="text-stone-500 dark:text-stone-400">Faturamento</span>
        <span className="font-mono-tabular font-semibold text-stone-900 dark:text-stone-100">
          {formatBRL(p.revenue)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-stone-500 dark:text-stone-400">Lucro Líquido</span>
        <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
          {formatBRL(p.profit)} ({formatPercent(margin)})
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-stone-500 dark:text-stone-400">Custo</span>
        <span className="font-mono-tabular text-stone-700 dark:text-stone-300">
          {formatBRL(p.cost)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-stone-100 dark:border-stone-800">
        <span className="text-stone-500 dark:text-stone-400">Saídas</span>
        <span className="font-mono-tabular font-medium text-red-800 dark:text-red-400">
          {p.kgOnly !== undefined || p.pkgOnly !== undefined
            ? formatSplitVolume(p.kgOnly || 0, p.pkgOnly || 0)
            : formatQuantityByUnit(p.kg, 'pacote')}
        </span>
      </div>
    </div>
  );
}

export function MonthlyRevenueProfitChart({ data }: { data: MonthlyChartPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-stone-500 dark:text-stone-400">
        Sem movimentações de vendas para exibir no gráfico.
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full max-w-full min-w-0">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-stone-600 dark:text-stone-300">
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded-xs bg-stone-800 dark:bg-stone-200 inline-block" />
          Faturamento
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded-xs bg-emerald-700 dark:bg-emerald-400 inline-block" />
          Lucro Líquido
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-3 h-3 rounded-xs bg-stone-400 dark:bg-stone-600 inline-block" />
          Custo
        </span>
      </div>

      <div className="w-full h-[240px] min-w-0">
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="var(--chart-grid)"
            />
            <XAxis
              dataKey="label"
              tick={{ fill: 'var(--chart-axis)', fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--chart-grid)' }}
            />
            <YAxis
              tickFormatter={formatCompactBRL}
              tick={{ fill: 'var(--chart-axis)', fontSize: 10 }}
              tickLine={false}
              axisLine={false}
              width={54}
            />
            <Tooltip
              content={<MonthlyBarTooltip />}
              cursor={{ fill: 'var(--chart-grid)', opacity: 0.35 }}
            />
            <Bar
              dataKey="revenue"
              name="Faturamento"
              fill="var(--chart-revenue)"
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
            />
            <Bar
              dataKey="profit"
              name="Lucro Líquido"
              fill="var(--chart-profit)"
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
            />
            <Bar
              dataKey="cost"
              name="Custo"
              fill="var(--chart-cost)"
              radius={[4, 4, 0, 0]}
              maxBarSize={28}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export interface ProductShareSlice {
  id: string;
  name: string;
  revenue: number;
  profit: number;
  kg: number;
  unitLabel?: PricingUnit;
  colorClass: string;
  strokeColor: string;
}

export function ProductShareDonutChart({ slices }: { slices: ProductShareSlice[] }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const totalRevenue = slices.reduce((acc, s) => acc + s.revenue, 0);

  if (slices.length === 0 || totalRevenue <= 0) {
    return (
      <div className="h-56 flex items-center justify-center text-sm text-stone-500 dark:text-stone-400">
        Registre vendas para visualizar a participação de cada corte.
      </div>
    );
  }

  const focused = slices.find((s) => s.id === activeId) || slices[0];

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-44 h-44 shrink-0">
        <ResponsiveContainer width={176} height={176}>
          <PieChart>
            <Pie
              data={slices}
              dataKey="revenue"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={74}
              paddingAngle={2}
              stroke="none"
              onMouseEnter={(_, index) => setActiveId(slices[index]?.id ?? null)}
              onMouseLeave={() => setActiveId(null)}
              onClick={(_, index) => {
                const clicked = slices[index]?.id ?? null;
                setActiveId((prev) => (prev === clicked ? null : clicked));
              }}
            >
              {slices.map((slice) => (
                <Cell
                  key={slice.id}
                  fill={slice.strokeColor}
                  opacity={!activeId || activeId === slice.id ? 1 : 0.45}
                  className="cursor-pointer outline-none"
                />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
          <span className="text-[10px] leading-tight text-stone-500 dark:text-stone-400 break-words max-w-[92px]">
            {focused.name}
          </span>
          <span className="font-mono-tabular text-sm font-bold text-stone-900 dark:text-stone-100 mt-0.5">
            {formatPercent((focused.revenue / totalRevenue) * 100)}
          </span>
        </div>
      </div>

      <div className="flex-1 w-full min-w-0 space-y-2.5 sm:space-y-3">
        {slices.map((slice) => {
          const pct = (slice.revenue / totalRevenue) * 100;
          return (
            <div
              key={slice.id}
              onMouseEnter={() => setActiveId(slice.id)}
              onMouseLeave={() => setActiveId(null)}
              onClick={() => setActiveId((prev) => (prev === slice.id ? null : slice.id))}
              className={`p-2.5 rounded-lg border transition-colors cursor-pointer ${
                activeId === slice.id
                  ? 'border-stone-400 dark:border-stone-600 bg-stone-50 dark:bg-stone-800/60'
                  : 'border-transparent'
              }`}
            >
              <div className="flex items-start justify-between gap-2 text-xs">
                <span className="font-semibold text-stone-800 dark:text-stone-100 inline-flex items-start gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block shrink-0 mt-1"
                    style={{ backgroundColor: slice.strokeColor }}
                  />
                  <span className="break-words leading-snug">{slice.name}</span>
                </span>
                <span className="font-mono-tabular text-stone-700 dark:text-stone-200 font-medium whitespace-nowrap shrink-0">
                  {formatBRL(slice.revenue)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                <span className="break-words">
                  {formatQuantityByUnit(slice.kg, slice.unitLabel)} · Lucro {formatBRL(slice.profit)}
                </span>
                <span className="font-mono-tabular shrink-0">{formatPercent(pct)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export interface PartnerActivityPoint {
  name: string;
  email: string;
  operationsCount: number;
  revenueGenerated: number;
  kgSold: number;
}

export function PartnerActivityChart({ data }: { data: PartnerActivityPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
        Nenhuma movimentação registrada pelos sócios ainda.
      </div>
    );
  }

  const maxOps = Math.max(...data.map((d) => d.operationsCount), 1);

  return (
    <div className="space-y-4">
      {data.map((item) => {
        const widthPct = Math.max(8, (item.operationsCount / maxOps) * 100);
        return (
          <div key={item.email} className="space-y-1.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
              <div className="min-w-0 flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold text-stone-900 dark:text-stone-100 break-words">
                  {item.name}
                </span>
                <span className="text-[11px] text-stone-400 dark:text-stone-500 break-all">
                  {item.email}
                </span>
              </div>
              <span className="font-mono-tabular text-stone-700 dark:text-stone-200 font-medium whitespace-nowrap shrink-0">
                {item.operationsCount} mov. · {formatBRL(item.revenueGenerated)}
              </span>
            </div>
            <div className="h-2.5 w-full bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-red-800 dark:bg-red-600 rounded-full transition-all duration-300"
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
