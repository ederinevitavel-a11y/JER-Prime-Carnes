import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  formatBRL,
  formatPercent,
  formatQuantityByUnit,
  formatSplitVolume,
  getMonthLabel,
  getPaymentMethodLabel,
  getUnitShortSuffix,
  normalizePricingUnit,
} from '../constants/catalogDefaults';
import type { PricingUnit, Product, Sale } from '../types';

export interface MonthlyProductPerformanceRow {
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

interface ExportMonthlyPdfParams {
  selectedMonth: string;
  products: Product[];
  sales: Sale[];
  issuedBy?: string;
}

function pdfText(value: string | number): string {
  return String(value ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

function capitalize(str: string): string {
  if (!str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function computeMonthlyProductRows(
  products: Product[],
  monthSales: Sale[]
): MonthlyProductPerformanceRow[] {
  const unitMap = new Map<string, PricingUnit>();
  const map = new Map<string, MonthlyProductPerformanceRow>();

  for (const p of products) {
    const unit = normalizePricingUnit(p.unitLabel);
    unitMap.set(p.id, unit);
    map.set(p.id, {
      productId: p.id,
      productName: p.name,
      unitLabel: unit,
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
    const unit = normalizePricingUnit(s.unitLabel || unitMap.get(s.productId));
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
}

export function exportMonthlyReportPdf({
  selectedMonth,
  products,
  sales,
  issuedBy,
}: ExportMonthlyPdfParams): void {
  const monthSales = sales.filter((s) => s.saleMonth === selectedMonth);
  const productRows = computeMonthlyProductRows(products, monthSales);
  const unitMap = new Map<string, PricingUnit>();
  for (const p of products) {
    unitMap.set(p.id, normalizePricingUnit(p.unitLabel));
  }

  const totals = productRows.reduce(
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

  const margin = totals.revenue > 0 ? (totals.profit / totals.revenue) * 100 : 0;
  const avgTicketPerOp = totals.salesCount > 0 ? totals.revenue / totals.salesCount : 0;
  const stockKgOnly = products.reduce(
    (acc, p) => acc + (normalizePricingUnit(p.unitLabel) === 'kg' ? p.stockKg : 0),
    0
  );
  const stockPkgOnly = products.reduce(
    (acc, p) => acc + (normalizePricingUnit(p.unitLabel) === 'pacote' ? p.stockKg : 0),
    0
  );
  const stockCostValue = products.reduce((acc, p) => acc + p.stockKg * p.costPerKg, 0);
  const stockSaleValue = products.reduce((acc, p) => acc + p.stockKg * p.pricePerKg, 0);

  const monthTitle = capitalize(getMonthLabel(selectedMonth));
  const generatedAt = new Date().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  // Header Banner
  doc.setFillColor(20, 18, 16);
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setFillColor(153, 27, 27);
  doc.rect(0, 28, pageWidth, 1.5, 'F');

  doc.setTextColor(250, 249, 247);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('JER PRIME CARNES', marginX, 12.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(214, 211, 209);
  doc.text(pdfText(`Relatório Mensal e Faturamento - ${monthTitle}`), marginX, 19.5);

  doc.setFontSize(8.5);
  doc.setTextColor(168, 162, 158);
  doc.text(pdfText(`Emitido em: ${generatedAt}`), pageWidth - marginX, 12.5, {
    align: 'right',
  });
  if (issuedBy) {
    doc.text(pdfText(`Responsável: ${issuedBy}`), pageWidth - marginX, 18.5, {
      align: 'right',
    });
  }

  // Executive KPI Grid (3 columns x 2 rows)
  let cursorY = 36;
  doc.setTextColor(28, 25, 23);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(pdfText('Resumo Executivo de Faturamento'), marginX, cursorY);
  cursorY += 4;

  const kpis = [
    {
      label: 'Faturamento Bruto',
      value: pdfText(formatBRL(totals.revenue)),
      sub: pdfText(`${totals.salesCount} operações · Custo ${formatBRL(totals.cost)}`),
      accent: [28, 25, 23] as const,
    },
    {
      label: 'Lucro Líquido',
      value: pdfText(formatBRL(totals.profit)),
      sub: pdfText(`Margem líquida: ${formatPercent(margin)}`),
      accent: totals.profit >= 0 ? ([4, 120, 87] as const) : ([185, 28, 28] as const),
    },
    {
      label: 'Saídas no Mês',
      value: pdfText(formatSplitVolume(totals.soldKgOnly, totals.soldPkgOnly)),
      sub: pdfText(`Ticket médio/venda: ${formatBRL(avgTicketPerOp)}`),
      accent: [153, 27, 27] as const,
    },
    {
      label: 'Custo Total das Saídas',
      value: pdfText(formatBRL(totals.cost)),
      sub: pdfText(
        totals.revenue > 0
          ? `Representa ${formatPercent((totals.cost / totals.revenue) * 100)} da receita`
          : 'Sem movimentações no período'
      ),
      accent: [68, 64, 60] as const,
    },
    {
      label: 'Estoque Atual (Câmara Fria)',
      value: pdfText(formatSplitVolume(stockKgOnly, stockPkgOnly)),
      sub: pdfText(`Potencial de venda: ${formatBRL(stockSaleValue)}`),
      accent: [28, 25, 23] as const,
    },
    {
      label: 'Custo do Estoque Atual',
      value: pdfText(formatBRL(stockCostValue)),
      sub: pdfText(`${products.length} cortes cadastrados no catálogo`),
      accent: [68, 64, 60] as const,
    },
  ];

  const colGap = 3.5;
  const boxWidth = (contentWidth - colGap * 2) / 3;
  const boxHeight = 19;

  kpis.forEach((kpi, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = marginX + col * (boxWidth + colGap);
    const y = cursorY + row * (boxHeight + 3);

    doc.setFillColor(250, 249, 247);
    doc.setDrawColor(231, 229, 228);
    doc.roundedRect(x, y, boxWidth, boxHeight, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(pdfText(kpi.label), x + 3, y + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(kpi.accent[0], kpi.accent[1], kpi.accent[2]);
    doc.text(kpi.value, x + 3, y + 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 113, 108);
    doc.text(kpi.sub, x + 3, y + 16.2, { maxWidth: boxWidth - 6 });
  });

  cursorY += boxHeight * 2 + 12;

  // Section 2: Performance by Noble Cut
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(28, 25, 23);
  doc.text(pdfText('Desempenho por Corte Nobre'), marginX, cursorY);
  cursorY += 3;

  if (totals.salesCount === 0) {
    doc.setFillColor(250, 249, 247);
    doc.setDrawColor(231, 229, 228);
    doc.roundedRect(marginX, cursorY, contentWidth, 16, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(87, 83, 78);
    doc.text(
      pdfText(
        `Nenhuma venda ou saída registrada em ${monthTitle}. O detalhamento de performance está zerado.`
      ),
      marginX + 4,
      cursorY + 9.5
    );
    cursorY += 22;
  } else {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'Corte Nobre',
          'Vendas',
          'Volume',
          'Preço Médio',
          'Receita Bruta',
          'Custo',
          'Lucro Líq.',
          'Margem',
          'Estoque',
        ],
      ],
      body: productRows.map((r) => [
        pdfText(r.productName),
        String(r.salesCount),
        pdfText(formatQuantityByUnit(r.kgSold, r.unitLabel)),
        r.salesCount > 0
          ? pdfText(`${formatBRL(r.avgPricePerKg)}/${getUnitShortSuffix(r.unitLabel)}`)
          : '-',
        pdfText(formatBRL(r.revenue)),
        pdfText(formatBRL(r.cost)),
        pdfText(formatBRL(r.profit)),
        pdfText(formatPercent(r.marginPct)),
        pdfText(formatQuantityByUnit(r.currentStockKg, r.unitLabel)),
      ]),
      foot: [
        [
          'Total Consolidado',
          String(totals.salesCount),
          pdfText(formatSplitVolume(totals.soldKgOnly, totals.soldPkgOnly)),
          '-',
          pdfText(formatBRL(totals.revenue)),
          pdfText(formatBRL(totals.cost)),
          pdfText(formatBRL(totals.profit)),
          pdfText(formatPercent(margin)),
          pdfText(formatSplitVolume(stockKgOnly, stockPkgOnly)),
        ],
      ],
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.3,
        textColor: [28, 25, 23],
        lineColor: [231, 229, 228],
        lineWidth: 0.1,
      },
      headStyles: {
        fillColor: [41, 37, 36],
        textColor: [250, 249, 247],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: [245, 245, 244],
        textColor: [28, 25, 23],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [250, 249, 247],
      },
      columnStyles: {
        0: { cellWidth: 34 },
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right', fontStyle: 'bold' },
        5: { halign: 'right' },
        6: { halign: 'right', textColor: [4, 120, 87], fontStyle: 'bold' },
        7: { halign: 'right' },
        8: { halign: 'right' },
      },
    });

    const afterCutTable =
      (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
      cursorY + 30;
    cursorY = afterCutTable + 9;

    // Section 3: Payment Methods Summary
    const paymentMap = new Map<
      string,
      { label: string; count: number; kgOnly: number; pkgOnly: number; revenue: number }
    >();
    for (const s of monthSales) {
      const label = getPaymentMethodLabel(s.paymentMethod);
      const unit = normalizePricingUnit(s.unitLabel || unitMap.get(s.productId));
      const prev = paymentMap.get(s.paymentMethod) || {
        label,
        count: 0,
        kgOnly: 0,
        pkgOnly: 0,
        revenue: 0,
      };
      prev.count += 1;
      if (unit === 'kg') prev.kgOnly += s.quantityKg;
      else prev.pkgOnly += s.quantityKg;
      prev.revenue += s.totalRevenue;
      paymentMap.set(s.paymentMethod, prev);
    }
    const paymentRows = Array.from(paymentMap.values()).sort(
      (a, b) => b.revenue - a.revenue
    );

    if (paymentRows.length > 0) {
      if (cursorY > 240) {
        doc.addPage();
        cursorY = 18;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(28, 25, 23);
      doc.text(pdfText('Faturamento por Forma de Pagamento'), marginX, cursorY);
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX },
        head: [['Forma de Pagamento', 'Operações', 'Volume', 'Receita Bruta', 'Participação']],
        body: paymentRows.map((p) => [
          pdfText(p.label),
          String(p.count),
          pdfText(formatSplitVolume(p.kgOnly, p.pkgOnly)),
          pdfText(formatBRL(p.revenue)),
          pdfText(
            formatPercent(totals.revenue > 0 ? (p.revenue / totals.revenue) * 100 : 0)
          ),
        ]),
        styles: {
          font: 'helvetica',
          fontSize: 8,
          cellPadding: 2.3,
          textColor: [28, 25, 23],
          lineColor: [231, 229, 228],
          lineWidth: 0.1,
        },
        headStyles: {
          fillColor: [153, 27, 27],
          textColor: [250, 249, 247],
          fontStyle: 'bold',
        },
        alternateRowStyles: {
          fillColor: [250, 249, 247],
        },
        columnStyles: {
          1: { halign: 'right' },
          2: { halign: 'right' },
          3: { halign: 'right', fontStyle: 'bold' },
          4: { halign: 'right' },
        },
      });

      const afterPaymentTable =
        (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ??
        cursorY + 25;
      cursorY = afterPaymentTable + 9;
    }

    // Section 4: Detailed Sales & Exits Log
    const sortedSales = [...monthSales].sort((a, b) =>
      b.saleDate.localeCompare(a.saleDate)
    );

    if (sortedSales.length > 0) {
      if (cursorY > 230) {
        doc.addPage();
        cursorY = 18;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(28, 25, 23);
      doc.text(
        pdfText(`Detalhamento de Vendas e Saídas (${sortedSales.length})`),
        marginX,
        cursorY
      );
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: marginX, right: marginX },
        head: [
          [
            'Data',
            'Cliente',
            'Corte Nobre',
            'Tipo',
            'Pagamento',
            'Qtd',
            'Receita',
            'Lucro',
            'Sócio',
          ],
        ],
        body: sortedSales.map((s) => {
          const [y, m, d] = (s.saleDate || '').split('-');
          const dateBr = y && m && d ? `${d}/${m}/${y}` : s.saleDate;
          const unit = s.unitLabel || unitMap.get(s.productId);
          return [
            pdfText(dateBr),
            pdfText(s.customerName || 'Consumidor Avulso'),
            pdfText(s.productName),
            s.saleType === 'quick_exit' ? 'Saída Rápida' : 'Venda',
            pdfText(getPaymentMethodLabel(s.paymentMethod)),
            pdfText(formatQuantityByUnit(s.quantityKg, unit)),
            pdfText(formatBRL(s.totalRevenue)),
            pdfText(formatBRL(s.profit)),
            pdfText(s.performedByName),
          ];
        }),
        styles: {
          font: 'helvetica',
          fontSize: 7.3,
          cellPadding: 2,
          textColor: [28, 25, 23],
          lineColor: [231, 229, 228],
          lineWidth: 0.1,
        },
        headStyles: {
          fillColor: [41, 37, 36],
          textColor: [250, 249, 247],
          fontStyle: 'bold',
        },
        alternateRowStyles: {
          fillColor: [250, 249, 247],
        },
        columnStyles: {
          0: { cellWidth: 18 },
          5: { halign: 'right' },
          6: { halign: 'right', fontStyle: 'bold' },
          7: { halign: 'right', textColor: [4, 120, 87] },
        },
      });
    }
  }

  // Footer across all pages
  const pageCount = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(231, 229, 228);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 113, 108);
    doc.text(
      pdfText('JER PRIME CARNES - Relatório Financeiro e Operacional'),
      marginX,
      pageHeight - 7.5
    );
    doc.text(
      pdfText(`Página ${i} de ${pageCount}`),
      pageWidth - marginX,
      pageHeight - 7.5,
      { align: 'right' }
    );
  }

  doc.save(`relatorio-jer-prime-${selectedMonth}.pdf`);
}
