import type { CustomerSegment, PaymentMethod, PricingUnit, PublicCatalogItem } from '../types';
import { BOOTSTRAP_ADMIN_EMAIL, STORE_ID } from '../types';

export const BRAND_LOGO_URL = '/src/assets/images/logo_jer_prime.webp';
export const HERO_BANNER_IMAGE = '/src/assets/images/hero_jer_prime_cuts.webp';

export const PRODUCT_IMAGES = {
  picanha_black: {
    primary: '/src/assets/images/picanha_black_primary.webp',
    fallback: '/src/assets/images/cut_picanha_black.webp',
  },
  contrafile_1953: {
    primary: '/src/assets/images/contrafile_1953_primary.webp',
    fallback: '/src/assets/images/cut_contrafile_1953.webp',
  },
} as const;

export const INITIAL_PUBLIC_SHOWCASE: PublicCatalogItem[] = [
  {
    id: 'picanha_black',
    storeId: STORE_ID,
    name: 'Picanha Black',
    subtitle: 'Seleção Angus Certificada · Capa de Gordura Uniforme',
    category: 'Cortes Nobres',
    description:
      'Corte nobre extraído da ponta da alcatra com marmoreio intenso, cobertura de gordura uniforme e maturação controlada para suculência excepcional na brasa.',
    pricePerKg: 42.0,
    unitLabel: 'pacote',
    origin: 'Angus Certificado · RS',
    marblingGrade: 'BMS 6-7 · Prime',
    imageUrl: PRODUCT_IMAGES.picanha_black.primary,
    fallbackImageUrl: PRODUCT_IMAGES.picanha_black.fallback,
    inStock: true,
    featured: true,
    published: true,
  },
  {
    id: 'contrafile_1953',
    storeId: STORE_ID,
    name: 'Contrafilé 1953',
    subtitle: 'Linha Clássica Maturada · Maciez & Sabor Marcante',
    category: 'Cortes Nobres',
    description:
      'Contrafilé selecionado da linha 1953, com fibras curtas, gordura lateral equilibrada e acabamento artesanal ideal para bifes altos e grelha de alta temperatura.',
    pricePerKg: 28.0,
    unitLabel: 'pacote',
    origin: 'Seleção 1953 · Britânico',
    marblingGrade: 'BMS 5 · Maturado',
    imageUrl: PRODUCT_IMAGES.contrafile_1953.primary,
    fallbackImageUrl: PRODUCT_IMAGES.contrafile_1953.fallback,
    inStock: true,
    featured: true,
    published: true,
  },
];

export const INITIAL_PRODUCT_TEMPLATES = [
  {
    id: 'picanha_black',
    sku: 'JER-PIC-BLK',
    name: 'Picanha Black',
    subtitle: 'Seleção Angus Certificada · Capa de Gordura Uniforme',
    category: 'Cortes Nobres',
    description:
      'Corte nobre extraído da ponta da alcatra com marmoreio intenso, cobertura de gordura uniforme e maturação controlada.',
    origin: 'Angus Certificado · RS',
    marblingGrade: 'BMS 6-7 · Prime',
    imageUrl: PRODUCT_IMAGES.picanha_black.primary,
    stockKg: 0,
    minStockKg: 12,
    costPerKg: 28.0,
    pricePerKg: 42.0,
    supplier: 'Frigorífico Black Angus Sul',
    batchCode: 'LOT-PB-2026',
    featured: true,
    active: true,
  },
  {
    id: 'contrafile_1953',
    sku: 'JER-CTF-1953',
    name: 'Contrafilé 1953',
    subtitle: 'Linha Clássica Maturada · Maciez & Sabor Marcante',
    category: 'Cortes Nobres',
    description:
      'Contrafilé selecionado da linha 1953, com fibras curtas, gordura lateral equilibrada e acabamento artesanal.',
    origin: 'Seleção 1953 · Britânico',
    marblingGrade: 'BMS 5 · Maturado',
    imageUrl: PRODUCT_IMAGES.contrafile_1953.primary,
    stockKg: 0,
    minStockKg: 15,
    costPerKg: 18.5,
    pricePerKg: 28.0,
    supplier: 'Marfrig 1953 Prime',
    batchCode: 'LOT-CF-1953',
    featured: true,
    active: true,
  },
] as const;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  PIX: 'PIX',
  Dinheiro: 'Dinheiro',
};

const LEGACY_PAYMENT_LABELS: Record<string, string> = {
  PIX: 'PIX',
  Dinheiro: 'Dinheiro',
  'Cartao Credito': 'Cartão de Crédito',
  'Cartao Debito': 'Cartão de Débito',
  Faturado: 'Faturado / Prazo',
};

export function getPaymentMethodLabel(method?: string | null): string {
  if (!method) return 'PIX';
  return LEGACY_PAYMENT_LABELS[method] || method;
}

export function normalizeActivePaymentMethod(method?: string | null): PaymentMethod {
  return method === 'Dinheiro' ? 'Dinheiro' : 'PIX';
}

export const CUSTOMER_SEGMENT_LABELS: Record<CustomerSegment, string> = {
  'Cliente Final': 'Cliente Final',
  Churrascaria: 'Churrascaria',
  Restaurante: 'Restaurante',
  Emporio: 'Empório / Boutique',
};

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function isCatalogPriceHidden(item: {
  inStock?: boolean;
  stockKg?: number;
  pricePerKg?: number;
  hidePriceWhenOutOfStock?: boolean;
}): boolean {
  const price = Number(item.pricePerKg ?? 0);
  if (price <= 0) return true;
  const outOfStock =
    item.inStock !== undefined ? !item.inStock : Number(item.stockKg ?? 0) <= 0;
  return Boolean(item.hidePriceWhenOutOfStock && outOfStock);
}

export const PRICING_UNIT_OPTIONS: Array<{
  value: PricingUnit;
  label: string;
  shortLabel: string;
}> = [
  { value: 'pacote', label: 'Por Pacote', shortLabel: 'Pacote' },
  { value: 'kg', label: 'Por Quilo (kg)', shortLabel: 'Quilo (kg)' },
];

export function normalizePricingUnit(unit?: string | null): PricingUnit {
  return unit === 'kg' ? 'kg' : 'pacote';
}

export function getUnitSuffix(unit?: string | null): string {
  return normalizePricingUnit(unit) === 'kg' ? 'kg' : 'pacote';
}

export function getUnitShortSuffix(unit?: string | null): string {
  return normalizePricingUnit(unit) === 'kg' ? 'kg' : 'pct';
}

export function formatQuantityByUnit(value: number, unit?: string | null): string {
  const v = Number.isFinite(value) ? value : 0;
  const formatted = Number.isInteger(v)
    ? v.toLocaleString('pt-BR')
    : v.toLocaleString('pt-BR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 2,
      });
  if (normalizePricingUnit(unit) === 'kg') {
    return `${formatted} kg`;
  }
  return `${formatted} ${Math.abs(v) === 1 ? 'pacote' : 'pacotes'}`;
}

export function formatSplitVolume(kgTotal: number, pkgTotal: number): string {
  const hasKg = Math.abs(kgTotal) > 0.001;
  const hasPkg = Math.abs(pkgTotal) > 0.001;
  if (hasKg && hasPkg) {
    return `${formatQuantityByUnit(pkgTotal, 'pacote')} + ${formatQuantityByUnit(kgTotal, 'kg')}`;
  }
  if (hasKg) {
    return formatQuantityByUnit(kgTotal, 'kg');
  }
  return formatQuantityByUnit(pkgTotal, 'pacote');
}

export function formatPackages(value: number): string {
  return formatQuantityByUnit(value, 'pacote');
}

export const formatKg = formatPackages;

export function formatPercent(value: number): string {
  return `${(Number.isFinite(value) ? value : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

export function resolveFallbackImage(productId: string, imageUrl?: string): string {
  if (productId === 'picanha_black') return PRODUCT_IMAGES.picanha_black.fallback;
  if (productId === 'contrafile_1953') return PRODUCT_IMAGES.contrafile_1953.fallback;
  if (imageUrl?.includes('Si0m2LI')) return PRODUCT_IMAGES.picanha_black.fallback;
  if (imageUrl?.includes('i052usF')) return PRODUCT_IMAGES.contrafile_1953.fallback;
  return HERO_BANNER_IMAGE;
}

export function sanitizeId(input: string): string {
  const cleaned = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 64) || `item_${Date.now()}`;
}

export function getMonthLabel(monthStr: string): string {
  const [year, month] = monthStr.split('-').map(Number);
  if (!year || !month) return monthStr;
  const date = new Date(year, month - 1, 1);
  return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

export function normalizePartnerDisplayName(
  rawName?: string | null,
  email?: string | null
): string {
  const trimmed = (rawName || '').trim();
  const replaced = trimmed
    .replace(/\beder\s+inevit[aá]vel\b/gi, 'Eder')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const cleanEmail = (email || '').toLowerCase().trim();
  if (
    cleanEmail === BOOTSTRAP_ADMIN_EMAIL &&
    (!replaced || /^eder\s*\(s[oó]cio administrador\)$/i.test(replaced))
  ) {
    return 'Eder';
  }

  return replaced;
}
