import { useState } from 'react';
import { formatBRL, formatKg, formatPercent } from '../../constants/catalogDefaults';

export interface MonthlyChartPoint {
  key: string;
  label: string;
  revenue: number;
  cost: number;
  profit: number;
  kg: number;
}

export function MonthlyRevenueProfitChart({ data }: { data: MonthlyChartPoint[] }) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (data.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center text-sm text-stone-500 dark:text-stone-400">
        Sem movimentações de vendas para exibir no gráfico.
      </div>
    );
  }

  const maxVal = Math.max(...data.map((d) => Math.max(d.revenue, d.cost, d.profit, 1)), 100);
  const chartHeight = 200;
  const barGroupWidth = 72;
  const svgWidth = Math.max(360, data.length * barGroupWidth + 48);

  const activePoint = hoveredIndex !== null ? data[hoveredIndex] : null;

  return (
    <div className="space-y-4 w-full max-w-full min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-stone-600 dark:text-stone-300">
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm bg-stone-800 dark:bg-stone-200 inline-block" />
            Faturamento
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm bg-red-800 dark:bg-red-500 inline-block" />
            Lucro Líquido
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm bg-stone-400 dark:bg-stone-600 inline-block" />
            Custo
          </span>
        </div>

        <div className="min-h-[24px] text-xs font-mono-tabular text-stone-700 dark:text-stone-200 break-words">
          {activePoint ? (
            <span>
              {activePoint.label}: Receita {formatBRL(activePoint.revenue)} · Lucro{' '}
              {formatBRL(activePoint.profit)} (
              {formatPercent(
                activePoint.revenue > 0 ? (activePoint.profit / activePoint.revenue) * 100 : 0
              )}
              ) · {formatKg(activePoint.kg)}
            </span>
          ) : (
            <span className="text-stone-400 dark:text-stone-500">
              Toque ou passe o cursor nas barras para detalhar
            </span>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto pb-1">
        <svg
          viewBox={`0 0 ${svgWidth} ${chartHeight + 40}`}
          className={`w-full h-52 sm:h-64 ${data.length > 5 ? 'min-w-[480px]' : ''}`}
          role="img"
          aria-label="Gráfico mensal de faturamento, custo e lucro líquido"
        >
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = chartHeight - ratio * (chartHeight - 20) + 10;
            return (
              <line
                key={ratio}
                x1={16}
                x2={svgWidth - 16}
                y1={y}
                y2={y}
                stroke="currentColor"
                className="text-stone-200 dark:text-stone-800"
                strokeDasharray="3 3"
              />
            );
          })}

          {data.map((point, idx) => {
            const groupX = 28 + idx * barGroupWidth;
            const revH = (point.revenue / maxVal) * (chartHeight - 24);
            const profH = Math.max(0, (point.profit / maxVal) * (chartHeight - 24));
            const costH = (point.cost / maxVal) * (chartHeight - 24);
            const isHovered = hoveredIndex === idx;

            return (
              <g
                key={point.key}
                onMouseEnter={() => setHoveredIndex(idx)}
                onMouseLeave={() => setHoveredIndex(null)}
                onClick={() => setHoveredIndex((prev) => (prev === idx ? null : idx))}
                className="cursor-pointer"
              >
                <rect
                  x={groupX - 6}
                  y={8}
                  width={barGroupWidth - 10}
                  height={chartHeight + 2}
                  rx={6}
                  fill="currentColor"
                  className={`transition-opacity duration-150 ${
                    isHovered
                      ? 'text-stone-100 dark:text-stone-800/60 opacity-100'
                      : 'opacity-0'
                  }`}
                />
                <rect
                  x={groupX}
                  y={chartHeight - revH + 10}
                  width={14}
                  height={Math.max(2, revH)}
                  rx={3}
                  className="fill-stone-800 dark:fill-stone-200 transition-all duration-200"
                />
                <rect
                  x={groupX + 17}
                  y={chartHeight - profH + 10}
                  width={14}
                  height={Math.max(2, profH)}
                  rx={3}
                  className="fill-red-800 dark:fill-red-500 transition-all duration-200"
                />
                <rect
                  x={groupX + 34}
                  y={chartHeight - costH + 10}
                  width={14}
                  height={Math.max(2, costH)}
                  rx={3}
                  className="fill-stone-400 dark:fill-stone-600 transition-all duration-200"
                />
                <text
                  x={groupX + 24}
                  y={chartHeight + 28}
                  textAnchor="middle"
                  className="fill-stone-500 dark:fill-stone-400 text-[11px] font-medium"
                >
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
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

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let cumulativeFraction = 0;

  const focused = slices.find((s) => s.id === activeId) || slices[0];

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-44 h-44 shrink-0">
        <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90">
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="18"
            className="text-stone-200 dark:text-stone-800"
          />
          {slices.map((slice) => {
            const fraction = slice.revenue / totalRevenue;
            const dashArray = `${fraction * circumference} ${circumference}`;
            const dashOffset = -cumulativeFraction * circumference;
            cumulativeFraction += fraction;

            return (
              <circle
                key={slice.id}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={slice.strokeColor}
                strokeWidth={activeId === slice.id ? 22 : 18}
                strokeDasharray={dashArray}
                strokeDashoffset={dashOffset}
                className="transition-all duration-200 cursor-pointer"
                onMouseEnter={() => setActiveId(slice.id)}
                onMouseLeave={() => setActiveId(null)}
                onClick={() => setActiveId((prev) => (prev === slice.id ? null : slice.id))}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
          <span className="text-[11px] text-stone-500 dark:text-stone-400 truncate max-w-[100px]">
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
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-stone-800 dark:text-stone-100 inline-flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                    style={{ backgroundColor: slice.strokeColor }}
                  />
                  <span className="truncate">{slice.name}</span>
                </span>
                <span className="font-mono-tabular text-stone-700 dark:text-stone-200 font-medium whitespace-nowrap shrink-0">
                  {formatBRL(slice.revenue)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                <span className="truncate">
                  {formatKg(slice.kg)} · Lucro {formatBRL(slice.profit)}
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
                <span className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                  {item.name}
                </span>
                <span className="text-[11px] text-stone-400 dark:text-stone-500 truncate">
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
