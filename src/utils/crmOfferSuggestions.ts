import {
  formatBRL,
  formatQuantityByUnit,
  getUnitSuffix,
  normalizePartnerDisplayName,
} from '../constants/catalogDefaults';
import type { Customer, CustomerFeedback, PricingUnit, Product, Sale } from '../types';

export type OfferCategory =
  | 'recovery'
  | 'reactivation'
  | 'cross_sell'
  | 'loyalty_combo'
  | 'first_order';

export type OfferPriority = 'high' | 'medium' | 'low';

export interface CustomerProductBreakdownItem {
  productId: string;
  productName: string;
  totalPackages: number;
  totalRevenue: number;
  ordersCount: number;
  unitLabel?: PricingUnit;
}

export interface CustomerCrmMetrics {
  sales: Sale[];
  productBreakdown: CustomerProductBreakdownItem[];
  lastPurchaseDate: string | null;
  daysSinceLastPurchase: number | null;
  totalPackages: number;
  totalSpent: number;
  ordersCount: number;
  avgTicket: number;
}

export interface CrmOfferSuggestion {
  id: string;
  customer: Customer;
  category: OfferCategory;
  categoryLabel: string;
  priority: OfferPriority;
  priorityLabel: string;
  score: number;
  offerTitle: string;
  offerSummary: string;
  crmReason: string;
  recommendedProducts: {
    id: string;
    name: string;
    packages: number;
    unitPrice: number;
    unitLabel?: PricingUnit;
  }[];
  suggestedValue: number;
  stockStatusText: string;
  hasInStockProducts: boolean;
  ownerPartnerName: string;
  whatsappMessage: string;
  whatsappHref: string | null;
}

export function buildCustomerWhatsAppHref(
  rawPhone: string | undefined | null,
  message: string
): string | null {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  const international =
    digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}

function getFirstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first || fullName.trim() || 'Cliente';
}

function findComplementaryProduct(
  boughtIds: Set<string>,
  activeProducts: Product[]
): Product | undefined {
  const unboughtInStock = activeProducts.filter(
    (p) => !boughtIds.has(p.id) && p.stockKg > 0
  );
  if (unboughtInStock.length > 0) {
    return unboughtInStock.sort((a, b) => b.stockKg - a.stockKg)[0];
  }
  return activeProducts.find((p) => !boughtIds.has(p.id));
}

export function buildCustomerOfferSuggestion(
  customer: Customer,
  stats: CustomerCrmMetrics,
  products: Product[],
  customerFeedbacks: CustomerFeedback[]
): CrmOfferSuggestion | null {
  const activeProducts = products.filter((p) => p.active);
  const pricedActive = activeProducts.filter((p) => p.pricePerKg > 0);
  const poolBase = pricedActive.length > 0 ? pricedActive : activeProducts;
  const inStockProducts = poolBase.filter((p) => p.stockKg > 0);
  const catalogPool = inStockProducts.length > 0 ? inStockProducts : poolBase;

  if (catalogPool.length === 0) return null;

  const firstName = getFirstName(customer.name);
  const ownerPartnerName = normalizePartnerDisplayName(customer.createdByName);
  const senderIntro = ownerPartnerName
    ? `Aqui é ${ownerPartnerName}, da JER PRIME CARNES`
    : 'Aqui é da JER PRIME CARNES';
  const isB2B =
    customer.segment === 'Churrascaria' ||
    customer.segment === 'Restaurante' ||
    customer.segment === 'Emporio';

  const favoriteBreakdown = stats.productBreakdown[0];
  const favoriteProduct =
    (favoriteBreakdown
      ? activeProducts.find((p) => p.id === favoriteBreakdown.productId)
      : undefined) || catalogPool[0];

  const boughtProductIds = new Set(stats.productBreakdown.map((b) => b.productId));
  const complementaryProduct = findComplementaryProduct(boughtProductIds, activeProducts);

  const sortedFeedbacks = [...customerFeedbacks].sort((a, b) => a.rating - b.rating);
  const lowRatingFeedback = sortedFeedbacks.find((f) => f.rating <= 3);
  const positiveFeedback = [...customerFeedbacks]
    .sort((a, b) => b.rating - a.rating)
    .find((f) => f.rating >= 4);

  // 1. Recovery priority if customer left a low rating feedback
  if (lowRatingFeedback) {
    const targetProduct =
      catalogPool.find((p) =>
        lowRatingFeedback.purchasedCut.toLowerCase().includes(p.name.toLowerCase().split(' ')[0])
      ) || favoriteProduct;
    const recPkgs = isB2B ? 4 : 2;
    const suggestedValue = recPkgs * targetProduct.pricePerKg;
    const msg = `Olá ${firstName}, ${senderIntro}! Agradecemos muito pelo seu feedback sobre ${lowRatingFeedback.purchasedCut || 'seu último pedido'}. Separamos um lote recém-chegado e bem selecionado de ${targetProduct.name} e queremos oferecer uma condição especial para você experimentar nossa nova remessa. Posso reservar ${formatQuantityByUnit(recPkgs, targetProduct.unitLabel)} para você?`;

    return {
      id: `offer_${customer.id}_recovery`,
      customer,
      category: 'recovery',
      categoryLabel: 'Pós-Feedback · Atenção',
      priority: 'high',
      priorityLabel: 'Prioridade Alta',
      score: 98,
      offerTitle: `Atendimento VIP + ${targetProduct.name}`,
      offerSummary: `Revisão cuidadosa com ${formatQuantityByUnit(recPkgs, targetProduct.unitLabel)} de ${targetProduct.name} de lote selecionado.`,
      crmReason: `Avaliação ${lowRatingFeedback.rating}/5 registrada na vitrine (${lowRatingFeedback.purchasedCut || 'atendimento'}).`,
      recommendedProducts: [
        {
          id: targetProduct.id,
          name: targetProduct.name,
          packages: recPkgs,
          unitPrice: targetProduct.pricePerKg,
          unitLabel: targetProduct.unitLabel,
        },
      ],
      suggestedValue,
      stockStatusText:
        targetProduct.stockKg > 0
          ? `${formatQuantityByUnit(targetProduct.stockKg, targetProduct.unitLabel)} em estoque`
          : 'Sem estoque atual',
      hasInStockProducts: targetProduct.stockKg > 0,
      ownerPartnerName,
      whatsappMessage: msg,
      whatsappHref: buildCustomerWhatsAppHref(customer.phone, msg),
    };
  }

  // 2. Reactivation for inactive repeat/past buyers (>= 14 days without purchase)
  if (stats.ordersCount > 0 && stats.daysSinceLastPurchase !== null && stats.daysSinceLastPurchase >= 14) {
    const avgPackagesPerOrder = Math.max(
      isB2B ? 5 : 2,
      Math.round(stats.totalPackages / Math.max(1, stats.ordersCount))
    );
    const hasSecondCut =
      complementaryProduct && complementaryProduct.id !== favoriteProduct.id && complementaryProduct.stockKg > 0;

    const recommendedProducts = hasSecondCut
      ? [
          {
            id: favoriteProduct.id,
            name: favoriteProduct.name,
            packages: avgPackagesPerOrder,
            unitPrice: favoriteProduct.pricePerKg,
            unitLabel: favoriteProduct.unitLabel,
          },
          {
            id: complementaryProduct.id,
            name: complementaryProduct.name,
            packages: 1,
            unitPrice: complementaryProduct.pricePerKg,
            unitLabel: complementaryProduct.unitLabel,
          },
        ]
      : [
          {
            id: favoriteProduct.id,
            name: favoriteProduct.name,
            packages: avgPackagesPerOrder,
            unitPrice: favoriteProduct.pricePerKg,
            unitLabel: favoriteProduct.unitLabel,
          },
        ];

    const suggestedValue = recommendedProducts.reduce(
      (sum, item) => sum + item.packages * item.unitPrice,
      0
    );

    const favQtyText = formatQuantityByUnit(avgPackagesPerOrder, favoriteProduct.unitLabel);
    const compOneText = hasSecondCut
      ? formatQuantityByUnit(1, complementaryProduct.unitLabel)
      : '';
    const urgent = stats.daysSinceLastPurchase >= 25;
    const offerTitle = hasSecondCut
      ? `Recompra ${favoriteProduct.name} + ${complementaryProduct.name}`
      : isB2B
        ? `Reposição ${customer.segment}: ${favQtyText} de ${favoriteProduct.name}`
        : `Recompra ${favoriteProduct.name} (${favQtyText})`;

    const priceSuffix = suggestedValue > 0 ? ` por ${formatBRL(suggestedValue)}` : '';
    const singlePriceSuffix = suggestedValue > 0 ? ` (${formatBRL(suggestedValue)})` : '';
    const msg = hasSecondCut
      ? `Olá ${firstName}, tudo bem? ${senderIntro}! Faz ${stats.daysSinceLastPurchase} dias desde seu último pedido de ${favoriteProduct.name} e acabou de chegar lote fresco na câmara fria. Se quiser aproveitar, consigo separar ${favQtyText} de ${favoriteProduct.name} + ${compOneText} de ${complementaryProduct.name} para completar o churrasco${priceSuffix}. Posso reservar?`
      : `Olá ${firstName}, tudo bem? ${senderIntro}! Notamos que seu último pedido de ${favoriteProduct.name} foi há ${stats.daysSinceLastPurchase} dias. Chegou remessa nova com marmoreio excelente — quer que a gente separe ${favQtyText}${singlePriceSuffix} para entrega?`;

    return {
      id: `offer_${customer.id}_reactivation`,
      customer,
      category: 'reactivation',
      categoryLabel: 'Recompra / Inativo',
      priority: urgent ? 'high' : 'medium',
      priorityLabel: urgent ? 'Prioridade Alta' : 'Boa Oportunidade',
      score: (urgent ? 90 : 78) + Math.min(10, stats.ordersCount * 2),
      offerTitle,
      offerSummary: hasSecondCut
        ? `${favQtyText} do corte favorito + ${compOneText} de ${complementaryProduct.name} para elevar o ticket.`
        : `Reposição no volume habitual do cliente (${favQtyText} de ${favoriteProduct.name}).`,
      crmReason: `Última compra há ${stats.daysSinceLastPurchase} dias · Favorito: ${favoriteBreakdown?.productName || favoriteProduct.name} (${formatQuantityByUnit(favoriteBreakdown?.totalPackages || 0, favoriteBreakdown?.unitLabel || favoriteProduct.unitLabel)}).`,
      recommendedProducts,
      suggestedValue,
      stockStatusText: `${formatQuantityByUnit(favoriteProduct.stockKg, favoriteProduct.unitLabel)} de ${favoriteProduct.name} em estoque`,
      hasInStockProducts: favoriteProduct.stockKg > 0,
      ownerPartnerName,
      whatsappMessage: msg,
      whatsappHref: buildCustomerWhatsAppHref(customer.phone, msg),
    };
  }

  // 3. Cross-sell when customer bought only 1 cut so far and complementary cut is in stock
  if (stats.ordersCount > 0 && complementaryProduct && complementaryProduct.stockKg > 0) {
    const comboBasePkgs = isB2B ? 3 : 1;
    const compQty = isB2B ? 2 : 1;
    const recommendedProducts = [
      {
        id: favoriteProduct.id,
        name: favoriteProduct.name,
        packages: comboBasePkgs,
        unitPrice: favoriteProduct.pricePerKg,
        unitLabel: favoriteProduct.unitLabel,
      },
      {
        id: complementaryProduct.id,
        name: complementaryProduct.name,
        packages: compQty,
        unitPrice: complementaryProduct.pricePerKg,
        unitLabel: complementaryProduct.unitLabel,
      },
    ];
    const suggestedValue = recommendedProducts.reduce(
      (sum, item) => sum + item.packages * item.unitPrice,
      0
    );

    const feedbackNote = positiveFeedback
      ? ` Vi também sua avaliação ${positiveFeedback.rating}/5 — obrigado pela confiança!`
      : '';

    const msg = `Olá ${firstName}, tudo bem? ${senderIntro}!${feedbackNote} Como você já curte nosso ${favoriteProduct.name}, queremos sugerir experimentar também o ${complementaryProduct.name}, que está com marmoreio e capa de gordura impecáveis nesta semana. Monte seu combo com ${formatQuantityByUnit(comboBasePkgs, favoriteProduct.unitLabel)} de ${favoriteProduct.name} + ${formatQuantityByUnit(compQty, complementaryProduct.unitLabel)} de ${complementaryProduct.name}${suggestedValue > 0 ? ` por ${formatBRL(suggestedValue)}` : ''}. Vamos separar?`;

    return {
      id: `offer_${customer.id}_cross_sell`,
      customer,
      category: 'cross_sell',
      categoryLabel: 'Cross-sell (Outro Corte)',
      priority: stats.ordersCount >= 2 ? 'high' : 'medium',
      priorityLabel: stats.ordersCount >= 2 ? 'Prioridade Alta' : 'Boa Oportunidade',
      score: 74 + Math.min(12, stats.ordersCount * 3) + (positiveFeedback ? 6 : 0),
      offerTitle: `Apresentar ${complementaryProduct.name} (Combo 2 Cortes)`,
      offerSummary: `Cliente só comprou ${favoriteProduct.name} até agora. Oferecer degustação combinada com ${complementaryProduct.name}.`,
      crmReason: `${stats.ordersCount} pedido(s) concentrados em ${favoriteProduct.name} e ainda não comprou ${complementaryProduct.name}.`,
      recommendedProducts,
      suggestedValue,
      stockStatusText: `${formatQuantityByUnit(complementaryProduct.stockKg, complementaryProduct.unitLabel)} de ${complementaryProduct.name} disponíveis`,
      hasInStockProducts: true,
      ownerPartnerName,
      whatsappMessage: msg,
      whatsappHref: buildCustomerWhatsAppHref(customer.phone, msg),
    };
  }

  // 4. First order / Lead conversion (customers registered manually or from vitrine feedback with 0 orders)
  if (stats.ordersCount === 0) {
    const picanha = catalogPool.find((p) => p.id === 'picanha_black') || catalogPool[0];
    const contrafile =
      catalogPool.find((p) => p.id === 'contrafile_1953' && p.id !== picanha.id) ||
      catalogPool.find((p) => p.id !== picanha.id);

    const feedbackCutHint = customerFeedbacks[0]?.purchasedCut;
    const preferredFromFeedback = feedbackCutHint
      ? catalogPool.find((p) =>
          feedbackCutHint.toLowerCase().includes(p.name.toLowerCase().split(' ')[0])
        )
      : undefined;

    const primary = preferredFromFeedback || picanha;
    const secondary = contrafile && contrafile.id !== primary.id ? contrafile : undefined;

    const recommendedProducts = secondary
      ? [
          {
            id: primary.id,
            name: primary.name,
            packages: isB2B ? 3 : 1,
            unitPrice: primary.pricePerKg,
            unitLabel: primary.unitLabel,
          },
          {
            id: secondary.id,
            name: secondary.name,
            packages: isB2B ? 3 : 1,
            unitPrice: secondary.pricePerKg,
            unitLabel: secondary.unitLabel,
          },
        ]
      : [
          {
            id: primary.id,
            name: primary.name,
            packages: isB2B ? 4 : 2,
            unitPrice: primary.pricePerKg,
            unitLabel: primary.unitLabel,
          },
        ];

    const suggestedValue = recommendedProducts.reduce(
      (sum, item) => sum + item.packages * item.unitPrice,
      0
    );

    const primaryQtyText = formatQuantityByUnit(recommendedProducts[0].packages, primary.unitLabel);
    const secondaryQtyText = secondary
      ? formatQuantityByUnit(recommendedProducts[1].packages, secondary.unitLabel)
      : '';

    const offerTitle = secondary
      ? `Kit Boas-Vindas: ${primary.name} + ${secondary.name}`
      : `1º Pedido: ${primary.name} (${primaryQtyText})`;

    const msg = secondary
      ? `Olá ${firstName}, tudo bem? ${senderIntro}! ${feedbackCutHint ? `Recebemos seu contato pela vitrine sobre ${feedbackCutHint} e ` : ''}preparamos uma sugestão de Kit Inicial com ${primaryQtyText} de ${primary.name} + ${secondaryQtyText} de ${secondary.name}${suggestedValue > 0 ? ` por ${formatBRL(suggestedValue)}` : ''}. Quer garantir para o próximo churrasco?`
      : `Olá ${firstName}, tudo bem? ${senderIntro}! Temos lote novo de ${primary.name} selecionado na câmara fria${primary.pricePerKg > 0 ? ` por ${formatBRL(primary.pricePerKg)}/${getUnitSuffix(primary.unitLabel)}` : ''}. Posso separar ${primaryQtyText}${suggestedValue > 0 ? ` (${formatBRL(suggestedValue)})` : ''} para seu primeiro pedido?`;

    return {
      id: `offer_${customer.id}_first_order`,
      customer,
      category: 'first_order',
      categoryLabel: '1º Pedido / Lead',
      priority: feedbackCutHint ? 'high' : 'medium',
      priorityLabel: feedbackCutHint ? 'Lead Quente' : 'Novo Contato',
      score: feedbackCutHint ? 82 : 60,
      offerTitle,
      offerSummary: secondary
        ? `Conversão de primeiro pedido combinando ${primary.name} e ${secondary.name}.`
        : `Oferta inicial de ${primaryQtyText} de ${primary.name}.`,
      crmReason: feedbackCutHint
        ? `Contato cadastrado sem pedido no CRM · Demonstrou interesse em ${feedbackCutHint}.`
        : `Cadastro sem compras registradas no CRM (${customer.segment}).`,
      recommendedProducts,
      suggestedValue,
      stockStatusText: `${formatQuantityByUnit(primary.stockKg, primary.unitLabel)} de ${primary.name} em estoque`,
      hasInStockProducts: primary.stockKg > 0,
      ownerPartnerName,
      whatsappMessage: msg,
      whatsappHref: buildCustomerWhatsAppHref(customer.phone, msg),
    };
  }

  // 5. Loyalty / VIP volume combo for active repeat customers
  const baseQty = Math.max(isB2B ? 6 : 2, Math.ceil((stats.totalPackages / Math.max(1, stats.ordersCount)) + 1));
  const secondActiveCut =
    complementaryProduct && complementaryProduct.id !== favoriteProduct.id
      ? complementaryProduct
      : activeProducts.find((p) => p.id !== favoriteProduct.id && p.stockKg > 0);
  const recommendedProducts =
    secondActiveCut && secondActiveCut.stockKg > 0
      ? [
          {
            id: favoriteProduct.id,
            name: favoriteProduct.name,
            packages: Math.max(1, baseQty - 1),
            unitPrice: favoriteProduct.pricePerKg,
            unitLabel: favoriteProduct.unitLabel,
          },
          {
            id: secondActiveCut.id,
            name: secondActiveCut.name,
            packages: 1,
            unitPrice: secondActiveCut.pricePerKg,
            unitLabel: secondActiveCut.unitLabel,
          },
        ]
      : [
          {
            id: favoriteProduct.id,
            name: favoriteProduct.name,
            packages: baseQty,
            unitPrice: favoriteProduct.pricePerKg,
            unitLabel: favoriteProduct.unitLabel,
          },
        ];

  const suggestedValue = recommendedProducts.reduce(
    (sum, item) => sum + item.packages * item.unitPrice,
    0
  );

  const msg = `Olá ${firstName}, tudo bem? ${senderIntro}! Como você já é cliente da casa, separamos prioridade no lote novo para seu próximo pedido: ${recommendedProducts.map((r) => `${formatQuantityByUnit(r.packages, r.unitLabel)} de ${r.name}`).join(' + ')}${suggestedValue > 0 ? ` (total ${formatBRL(suggestedValue)})` : ''}. Quer que eu deixe reservado para você?`;

  const crmTotalText =
    stats.productBreakdown.length > 0
      ? stats.productBreakdown
          .map((b) => formatQuantityByUnit(b.totalPackages, b.unitLabel || favoriteProduct.unitLabel))
          .join(' + ')
      : formatQuantityByUnit(stats.totalPackages, favoriteProduct.unitLabel);

  return {
    id: `offer_${customer.id}_loyalty`,
    customer,
    category: 'loyalty_combo',
    categoryLabel: isB2B ? 'Lote Recorrente B2B' : 'Combo Fidelidade',
    priority: stats.ordersCount >= 3 || isB2B ? 'medium' : 'low',
    priorityLabel: stats.ordersCount >= 3 ? 'Cliente VIP' : 'Recorrente',
    score: 65 + Math.min(20, stats.ordersCount * 3),
    offerTitle:
      recommendedProducts.length > 1
        ? `Kit Churrasco VIP (${recommendedProducts.map((r) => r.name.split(' ')[0]).join(' + ')})`
        : `Upgrade de Volume: ${formatQuantityByUnit(baseQty, favoriteProduct.unitLabel)} ${favoriteProduct.name}`,
    offerSummary: `Sugestão de aumento gradual de ticket acima da média atual (${formatBRL(stats.avgTicket)}).`,
    crmReason: `${stats.ordersCount} pedido(s) · Ticket médio ${formatBRL(stats.avgTicket)} · Total de ${crmTotalText}.`,
    recommendedProducts,
    suggestedValue,
    stockStatusText: `${formatQuantityByUnit(favoriteProduct.stockKg, favoriteProduct.unitLabel)} de ${favoriteProduct.name} em estoque`,
    hasInStockProducts: favoriteProduct.stockKg > 0,
    ownerPartnerName,
    whatsappMessage: msg,
    whatsappHref: buildCustomerWhatsAppHref(customer.phone, msg),
  };
}

export function buildAllCustomerOfferSuggestions(
  customers: Customer[],
  crmByCustomerId: Map<string, CustomerCrmMetrics>,
  products: Product[],
  feedbacksByCustomerId: Map<string, CustomerFeedback[]>
): CrmOfferSuggestion[] {
  const suggestions: CrmOfferSuggestion[] = [];

  for (const customer of customers) {
    const stats = crmByCustomerId.get(customer.id);
    if (!stats) continue;
    const customerFeedbacks = feedbacksByCustomerId.get(customer.id) || [];
    const suggestion = buildCustomerOfferSuggestion(
      customer,
      stats,
      products,
      customerFeedbacks
    );
    if (suggestion) {
      suggestions.push(suggestion);
    }
  }

  return suggestions.sort((a, b) => b.score - a.score);
}
