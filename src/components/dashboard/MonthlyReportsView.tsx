import { useMemo, useState } from 'react';
import { Download, FileDown, Printer } from 'lucide-react';
import {
  formatBRL,
  formatPercent,
  formatQuantityByUnit,
  formatSplitVolume,
  getMonthLabel,
  getUnitSuffix,
  normalizePricingUnit,
} from '../../constants/catalogDefaults';
import type { PricingUnit, Product, Sale } from '../../types';
import { exportMonthlyReportPdf } from '../../utils/pdfReportExporter';
import { MonthlyRevenueProfitChart, type MonthlyChartPoint } from './DynamicCharts';

interface MonthlyReportsViewProps {
  products: Product[];
  sales: Sale[];
  issuedBy?: string;
}

interface ProductReportRow {
  productId: string;
  productName: string;
  unitLabel: PricingUnit;
  salesCount: number;
  kgSold: number;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number;
  avgPricePerKg: number;
  currentStockKg: number;
}

export function MonthlyReportsView({ products, sales, issuedBy }: MonthlyReportsViewProps) {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);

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

  const productUnitMap = useMemo(() => {
    const map = new Map<string, PricingUnit>();
    for (const p of products) {
      map.set(p.id, normalizePricingUnit(p.unitLabel));
    }
    return map;
  }, [products]);

  const productRows: ProductReportRow[] = useMemo(() => {
    const map = new Map<string, ProductReportRow>();

    for (const p of products) {
      map.set(p.id, {
        productId: p.id,
        productName: p.name,
        unitLabel: normalizePricingUnit(p.unitLabel),
        salesCount: 0,
        kgSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        marginPct: 0,
        avgPricePerKg: 0,
        currentStockKg: p.stockKg,
      });
    }

    for (const s of monthSales) {
      const unit = normalizePricingUnit(s.unitLabel || productUnitMap.get(s.productId));
      const existing = map.get(s.productId) || {
        productId: s.productId,
        productName: s.productName,
        unitLabel: unit,
        salesCount: 0,
        kgSold: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        marginPct: 0,
        avgPricePerKg: 0,
        currentStockKg: 0,
      };
      existing.salesCount += 1;
      existing.kgSold += s.quantityKg;
      existing.revenue += s.totalRevenue;
      existing.cost += s.totalCost;
      existing.profit += s.profit;
      map.set(s.productId, existing);
    }

    return Array.from(map.values())
      .map((row) => ({
        ...row,
        marginPct: row.revenue > 0 ? (row.profit / row.revenue) * 100 : 0,
        avgPricePerKg: row.kgSold > 0 ? row.revenue / row.kgSold : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [products, monthSales, productUnitMap]);

  const totals = useMemo(() => {
    return productRows.reduce(
      (acc, r) => ({
        salesCount: acc.salesCount + r.salesCount,
        kgSold: acc.kgSold + r.kgSold,
        soldKgOnly: acc.soldKgOnly + (r.unitLabel === 'kg' ? r.kgSold : 0),
        soldPkgOnly: acc.soldPkgOnly + (r.unitLabel === 'pacote' ? r.kgSold : 0),
        revenue: acc.revenue + r.revenue,
        cost: acc.cost + r.cost,
        profit: acc.profit + r.profit,
      }),
      {
        salesCount: 0,
        kgSold: 0,
        soldKgOnly: 0,
        soldPkgOnly: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
      }
    );
  }, [productRows]);

  const productComparisonChart: MonthlyChartPoint[] = productRows.map((r) => ({
    key: r.productId,
    label: r.productName.slice(0, 14),
    revenue: r.revenue,
    cost: r.cost,
    profit: r.profit,
    kg: r.kgSold,
    kgOnly: r.unitLabel === 'kg' ? r.kgSold : 0,
    pkgOnly: r.unitLabel === 'pacote' ? r.kgSold : 0,
  }));

  const escapeCsvCell = (value: string | number): string => {
    const str = String(value ?? '');
    const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  };

  const handleExportCsv = () => {
    const header = [
      'Mes',
      'Produto',
      'Unidade',
      'Vendas',
      'Volume Vendido',
      'Receita Bruta (BRL)',
      'Custo Total (BRL)',
      'Lucro Liquido (BRL)',
      'Margem (%)',
      'Preco Medio/Unid. (BRL)',
      'Estoque Atual',
    ]
      .map(escapeCsvCell)
      .join(';');

    const lines = productRows.map((r) =>
      [
        selectedMonth,
        r.productName,
        r.unitLabel === 'kg' ? 'kg' : 'pacote',
        r.salesCount,
        r.kgSold.toFixed(2).replace('.', ','),
        r.revenue.toFixed(2).replace('.', ','),
        r.cost.toFixed(2).replace('.', ','),
        r.profit.toFixed(2).replace('.', ','),
        r.marginPct.toFixed(1).replace('.', ','),
        r.avgPricePerKg.toFixed(2).replace('.', ','),
        r.currentStockKg.toFixed(2).replace('.', ','),
      ]
        .map(escapeCsvCell)
        .join(';')
    );

    const csvContent = '\uFEFF' + [header, ...lines].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `relatorio-jer-prime-${selectedMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-50">
            Relatórios Mensais por Produto
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Desempenho individual de cada corte: volume vendido, faturamento, custo, lucro e margem mensal.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto no-print">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Selecionar mês do relatório"
            className="col-span-2 sm:w-auto min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 text-sm sm:text-xs font-medium capitalize"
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
            className="inline-flex items-center justify-center gap-2 px-3 sm:px-4 min-h-[44px] sm:min-h-0 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5 shrink-0" />
            Exportar PDF
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center justify-center gap-2 px-3 sm:px-4 min-h-[44px] sm:min-h-0 py-2 rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 px-4 min-h-[44px] sm:min-h-0 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-stone-50 dark:text-stone-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5 shrink-0" />
            Imprimir
          </button>
        </div>
      </div>

      {/* Comparative Chart per Product */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-4 min-w-0 overflow-hidden">
        <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100 capitalize">
          Comparativo por Produto · {getMonthLabel(selectedMonth)}
        </h3>
        {totals.salesCount > 0 ? (
          <MonthlyRevenueProfitChart data={productComparisonChart} />
        ) : (
          <p className="text-xs text-stone-400 dark:text-stone-500 py-6 text-center">
            Nenhuma venda registrada para compor o comparativo deste mês.
          </p>
        )}
      </div>

      {/* Product Performance Cards (Mobile) + Table (Desktop) */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-stone-200 dark:border-stone-800 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            Detalhamento de Performance por Corte
          </h3>
          <span className="font-mono-tabular text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {totals.salesCount} operações
          </span>
        </div>

        {totals.salesCount === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
              Nenhuma venda registrada em {getMonthLabel(selectedMonth)}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              O detalhamento de performance por corte está zerado para o início das atividades.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-stone-100 dark:divide-stone-800">
              {productRows.map((row) => (
            <div key={row.productId} className="p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-stone-900 dark:text-stone-100 break-words leading-snug">
                    {row.productName}
                  </p>
                  <p className="font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                    {row.salesCount} vendas · {formatQuantityByUnit(row.kgSold, row.unitLabel)} vendidos
                  </p>
                </div>
                <span className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                  Margem {formatPercent(row.marginPct)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-stone-100 dark:border-stone-800/80">
                <div>
                  <p className="text-[11px] text-stone-400">Receita Bruta</p>
                  <p className="font-mono-tabular font-semibold text-stone-900 dark:text-stone-100">
                    {formatBRL(row.revenue)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-stone-400">Lucro Líquido</p>
                  <p className="font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatBRL(row.profit)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-stone-400">Custo · Preço Médio</p>
                  <p className="font-mono-tabular text-stone-600 dark:text-stone-300">
                    {formatBRL(row.cost)} · {row.salesCount > 0 ? `${formatBRL(row.avgPricePerKg)}/${getUnitSuffix(row.unitLabel)}` : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-stone-400">Saldo Atual</p>
                  <p className="font-mono-tabular text-stone-700 dark:text-stone-200">
                    {formatQuantityByUnit(row.currentStockKg, row.unitLabel)}
                  </p>
                </div>
              </div>
            </div>
          ))}

          {/* Consolidated Mobile Summary */}
          <div className="p-4 bg-stone-50 dark:bg-stone-950/70 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-stone-900 dark:text-stone-100">
                Total Consolidado ({totals.salesCount} ops.)
              </span>
              <span className="font-mono-tabular font-semibold text-stone-800 dark:text-stone-200">
                {formatSplitVolume(totals.soldKgOnly, totals.soldPkgOnly)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div>
                <p className="text-[11px] text-stone-400">Receita</p>
                <p className="font-mono-tabular font-bold text-stone-900 dark:text-stone-100">
                  {formatBRL(totals.revenue)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-stone-400">Custo</p>
                <p className="font-mono-tabular font-medium text-stone-700 dark:text-stone-300">
                  {formatBRL(totals.cost)}
                </p>
              </div>
              <div className="col-span-2 pt-1 border-t border-stone-200/70 dark:border-stone-800/70 flex items-center justify-between gap-2">
                <p className="text-[11px] text-stone-500 dark:text-stone-400">
                  Lucro ({formatPercent(totals.revenue > 0 ? (totals.profit / totals.revenue) * 100 : 0)})
                </p>
                <p className="font-mono-tabular font-bold text-emerald-700 dark:text-emerald-400">
                  {formatBRL(totals.profit)}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50 dark:bg-stone-950/60 text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-stone-800">
              <tr>
                <th className="py-3 px-4 font-medium">Produto</th>
                <th className="py-3 px-4 font-medium text-right">Vendas</th>
                <th className="py-3 px-4 font-medium text-right">Volume Vendido</th>
                <th className="py-3 px-4 font-medium text-right">Preço Médio</th>
                <th className="py-3 px-4 font-medium text-right">Receita Bruta</th>
                <th className="py-3 px-4 font-medium text-right">Custo</th>
                <th className="py-3 px-4 font-medium text-right">Lucro Líquido</th>
                <th className="py-3 px-4 font-medium text-right">Margem</th>
                <th className="py-3 px-4 font-medium text-right">Saldo Atual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {productRows.map((row) => (
                <tr
                  key={row.productId}
                  className="hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors"
                >
                  <td className="py-3.5 px-4 font-semibold text-stone-900 dark:text-stone-100">
                    {row.productName}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-600 dark:text-stone-300">
                    {row.salesCount}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-800 dark:text-stone-200">
                    {formatQuantityByUnit(row.kgSold, row.unitLabel)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-600 dark:text-stone-300">
                    {row.salesCount > 0 ? `${formatBRL(row.avgPricePerKg)}/${getUnitSuffix(row.unitLabel)}` : '—'}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-stone-900 dark:text-stone-100">
                    {formatBRL(row.revenue)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-600 dark:text-stone-300">
                    {formatBRL(row.cost)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatBRL(row.profit)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-700 dark:text-stone-200">
                    {formatPercent(row.marginPct)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-600 dark:text-stone-300">
                    {formatQuantityByUnit(row.currentStockKg, row.unitLabel)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-stone-50 dark:bg-stone-950/80 border-t border-stone-200 dark:border-stone-800 font-semibold">
              <tr>
                <td className="py-3.5 px-4 text-stone-900 dark:text-stone-100">
                  Total Consolidado
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-800 dark:text-stone-200">
                  {totals.salesCount}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-900 dark:text-stone-100">
                  {formatSplitVolume(totals.soldKgOnly, totals.soldPkgOnly)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-500">
                  —
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-900 dark:text-stone-100">
                  {formatBRL(totals.revenue)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-700 dark:text-stone-300">
                  {formatBRL(totals.cost)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-emerald-700 dark:text-emerald-400">
                  {formatBRL(totals.profit)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-900 dark:text-stone-100">
                  {formatPercent(totals.revenue > 0 ? (totals.profit / totals.revenue) * 100 : 0)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono-tabular text-stone-500">
                  —
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </>
    )}
  </div>
</div>
);
}
