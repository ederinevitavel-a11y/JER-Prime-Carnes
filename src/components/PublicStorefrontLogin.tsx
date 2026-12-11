import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Flame,
  Home,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquare,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  BRAND_LOGO_URL,
  formatBRL,
  formatQuantityByUnit,
  getUnitSuffix,
  HERO_BANNER_IMAGE,
  isCatalogPriceHidden,
  normalizePricingUnit,
  PAYMENT_METHOD_LABELS,
  PRODUCT_IMAGES,
  resolveFallbackImage,
} from '../constants/catalogDefaults';
import {
  submitPublicCustomerFeedback,
  submitPublicStorefrontOrder,
} from '../services/firestoreService';
import type { PaymentMethod, PublicCatalogItem } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import { ResilientImage } from './ResilientImage';

interface PublicStorefrontLoginProps {
  catalog: PublicCatalogItem[];
  onSignIn: () => Promise<void>;
  isSigningIn: boolean;
  authError: string | null;
}

const STORE_WHATSAPP_CONTACTS = [
  {
    id: 'jairson',
    name: 'Jairson',
    displayPhone: '(11) 98670-2539',
    waNumber: '5511986702539',
  },
  {
    id: 'rafael',
    name: 'Rafael',
    displayPhone: '(11) 99812-0036',
    waNumber: '5511998120036',
  },
  {
    id: 'eder',
    name: 'Eder',
    displayPhone: '(11) 98475-9506',
    waNumber: '5511984759506',
  },
] as const;

function buildWhatsAppUrl(waNumber: string, text: string): string {
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(text)}`;
}

type HeritageCutKey = 'contrafile' | 'picanha' | 'vazio';

interface CutHeritageInfo {
  id: HeritageCutKey;
  catalogMatchId: string;
  tabLabel: string;
  brandLine: string;
  title: string;
  regionBadge: string;
  history: string;
  anatomy: string;
  specs: Array<{ label: string; value: string }>;
}

const CUT_HERITAGE_DATA: Record<HeritageCutKey, CutHeritageInfo> = {
  contrafile: {
    id: 'contrafile',
    catalogMatchId: 'contrafile_1953',
    tabLabel: 'Contrafilé 1953',
    brandLine: 'Linha 1953 Friboi · Origem Clássica',
    title: 'Contrafilé 1953 (Bife de Chorizo)',
    regionBadge: 'Lombo Dorsal',
    history:
      'Criada pela Friboi em homenagem ao ano de 1953 — marco da fundação do grupo em Anápolis (GO) — a linha 1953 resgata a excelência da pecuária clássica. Os lotes reúnem novilhos precoces com cruzamento europeu (como Angus e Hereford) e maturação controlada para entregar maciez e sabor constante.',
    anatomy:
      'Localizado na parte superior do lombo (costas do boi), ao longo das vértebras dorsais e lombares — logo atrás do acém, acima do filé mignon e antes da alcatra. Por ser um músculo de baixa movimentação, possui fibras curtas e macias protegidas por uma tira de gordura lateral contínua, equivalente ao clássico Bife de Chorizo.',
    specs: [
      { label: 'Posição no boi', value: 'Região lombar dorsal (acima do filé mignon)' },
      { label: 'Padrão da linha', value: 'Novilhos precoces · Maturação controlada' },
      { label: 'Gordura natural', value: 'Capa lateral uniforme (sabor na brasa)' },
    ],
  },
  picanha: {
    id: 'picanha',
    catalogMatchId: 'picanha_black',
    tabLabel: 'Picanha Black Friboi',
    brandLine: 'Linha Black Friboi · Seleção Angus',
    title: 'Picanha Black Friboi',
    regionBadge: 'Garupa · Topo da Alcatra',
    history:
      'Desenvolvida como a linha de altíssimo padrão da Friboi para o churrasco brasileiro, a série Black trabalha com seleção rigorosa de bovinos Angus. O foco está no alto marmoreio entremeado às fibras e no acabamento homogêneo de gordura, elevando suculência e aroma em cada medalhão.',
    anatomy:
      'Fica na porção superior e traseira da alcatra (região da garupa), logo atrás do contrafilé e acima do coxão duro. Tem formato triangular característico recoberto por uma capa espessa de gordura e é um corte nobre raro: cada animal rende apenas duas peças pequenas (cerca de 1 kg a 1,3 kg cada), delimitadas até a terceira veia.',
    specs: [
      { label: 'Posição no boi', value: 'Topo traseiro da alcatra (garupa)' },
      { label: 'Padrão da linha', value: 'Seleção Black Angus · Alto marmoreio' },
      { label: 'Exclusividade', value: 'Apenas 2 peças por boi (até a 3ª veia)' },
    ],
  },
  vazio: {
    id: 'vazio',
    catalogMatchId: 'bife_do_vazio',
    tabLabel: 'Bife do Vazio 1953',
    brandLine: 'Linha 1953 Friboi · Corte do Flanco',
    title: 'Bife do Vazio 1953',
    regionBadge: 'Região Abdominal · Flanco',
    history:
      'Clássico absoluto da parrilla gaúcha, uruguaia e argentina (onde é conhecido como Vacío), o Bife do Vazio integra a linha 1953 Friboi com seleção de novilhos de cruzamento europeu (como Angus). Sua maturação controlada valoriza a suculência e o sabor intenso característico dos cortes abdominais.',
    anatomy:
      'Extraído da região abdominal inferior e traseira do bovino (flanco / parede abdominal), logo abaixo do filé mignon e da alcatra, entre a costela e a perna traseira. Por formar uma peça plana com fibras longas, camada fina de membrana externa e gordura entremeada, entrega maciez marcante e crosta dourada quando assado inteiro ou em bifes largos na brasa.',
    specs: [
      { label: 'Posição no boi', value: 'Região abdominal traseira (flanco)' },
      { label: 'Padrão da linha', value: 'Linha 1953 · Angus Certificado' },
      { label: 'Fibras & preparo', value: 'Fibras longas · Grelha, brasa ou frigideira' },
    ],
  },
};

function resolveHeritageKey(itemId: string, itemName: string): HeritageCutKey {
  const normalized = `${itemId} ${itemName}`.toLowerCase();
  if (normalized.includes('picanha')) return 'picanha';
  if (normalized.includes('vazio') || normalized.includes('frald')) return 'vazio';
  return 'contrafile';
}

export function PublicStorefrontLogin({
  catalog,
  onSignIn,
  isSigningIn,
  authError,
}: PublicStorefrontLoginProps) {
  const [selectedCut, setSelectedCut] = useState<PublicCatalogItem | null>(null);
  const [guests, setGuests] = useState(10);
  const [copiedModalOrder, setCopiedModalOrder] = useState(false);

  const [tipsModalOpen, setTipsModalOpen] = useState(false);
  const [activeTipTab, setActiveTipTab] = useState<'picanha' | 'contrafile' | 'brasa'>('picanha');
  const [heritageModalOpen, setHeritageModalOpen] = useState(false);
  const [activeHeritageCut, setActiveHeritageCut] = useState<HeritageCutKey>('contrafile');

  // Public customer feedback modal state
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [feedbackForm, setFeedbackForm] = useState({
    customerName: '',
    phone: '',
    purchasedCut: '',
    rating: 5,
    message: '',
  });
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSubmitted, setFeedbackSubmitted] = useState(false);

  // Direct multi-cut inquiry bag for storefront visitors
  const [bagQuantities, setBagQuantities] = useState<Record<string, number>>({});
  const [copiedBag, setCopiedBag] = useState(false);
  const [orderCustomerName, setOrderCustomerName] = useState('');
  const [orderCustomerPhone, setOrderCustomerPhone] = useState('');
  const [orderPaymentMethod, setOrderPaymentMethod] = useState<PaymentMethod>('PIX');
  const [orderDeliveryDate, setOrderDeliveryDate] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<{
    orderCode: string;
    customerName: string;
    itemsText: string;
    totalText: string;
  } | null>(null);

  const selectedCutUnit = normalizePricingUnit(selectedCut?.unitLabel);
  const selectedCutPriceHidden = selectedCut ? isCatalogPriceHidden(selectedCut) : false;
  const recommendedPackages =
    selectedCutUnit === 'kg'
      ? Math.max(0.5, Math.round(guests * 0.4 * 2) / 2)
      : Math.max(1, Math.ceil(guests / 2));
  const estimatedPrice =
    selectedCut && !selectedCutPriceHidden ? recommendedPackages * selectedCut.pricePerKg : 0;

  const catalogPricingSummary = useMemo(() => {
    if (catalog.length === 0) return 'Preço por Pacote';
    const units = new Set(catalog.map((c) => normalizePricingUnit(c.unitLabel)));
    if (units.size === 1) {
      return units.has('kg') ? 'Preço por Quilo (kg)' : 'Preço por Pacote';
    }
    return 'Preço por Quilo ou Pacote';
  }, [catalog]);

  const bagItems = useMemo(() => {
    return catalog
      .map((item) => ({
        item,
        qty: bagQuantities[item.id] || 0,
      }))
      .filter((entry) => entry.qty > 0);
  }, [catalog, bagQuantities]);

  const bagTotalPackages = bagItems.reduce((sum, entry) => sum + entry.qty, 0);
  const bagHasHiddenPrice = bagItems.some(({ item }) => isCatalogPriceHidden(item));
  const bagAllHiddenPrice =
    bagItems.length > 0 && bagItems.every(({ item }) => isCatalogPriceHidden(item));
  const bagTotalPrice = bagItems.reduce(
    (sum, entry) =>
      sum + (isCatalogPriceHidden(entry.item) ? 0 : entry.qty * entry.item.pricePerKg),
    0
  );
  const bagTotalDisplay = bagAllHiddenPrice
    ? 'Sob consulta'
    : bagHasHiddenPrice
      ? `${formatBRL(bagTotalPrice)} + sob consulta`
      : formatBRL(bagTotalPrice);
  const bagSummaryLabel = useMemo(() => {
    if (bagItems.length === 0) return '0 cortes';
    const units = new Set(bagItems.map(({ item }) => normalizePricingUnit(item.unitLabel)));
    if (units.size === 1) {
      const onlyUnit = units.has('kg') ? 'kg' : 'pacote';
      return formatQuantityByUnit(bagTotalPackages, onlyUnit);
    }
    return `${bagItems.length} ${bagItems.length === 1 ? 'corte' : 'cortes'}`;
  }, [bagItems, bagTotalPackages]);

  const updateBagQty = (productId: string, delta: number) => {
    setBagQuantities((prev) => {
      const nextVal = Math.max(
        0,
        Math.round(((prev[productId] || 0) + delta) * 100) / 100
      );
      const copy = { ...prev };
      if (nextVal === 0) {
        delete copy[productId];
      } else {
        copy[productId] = nextVal;
      }
      return copy;
    });
    setCopiedBag(false);
    setSubmittedOrder(null);
    setOrderError(null);
  };

  const buildModalInquiryText = (partnerName?: string) => {
    if (!selectedCut) return '';
    const unit = getUnitSuffix(selectedCut.unitLabel);
    const greeting = partnerName ? `Olá, ${partnerName}! ` : 'Olá, equipe JER PRIME CARNES! ';
    if (isCatalogPriceHidden(selectedCut)) {
      return `${greeting}Gostaria de consultar disponibilidade e valor de ${formatQuantityByUnit(recommendedPackages, selectedCut.unitLabel)} de ${selectedCut.name} (preço sob consulta) para aproximadamente ${guests} pessoas.`;
    }
    return `${greeting}Gostaria de pedir ${formatQuantityByUnit(recommendedPackages, selectedCut.unitLabel)} de ${selectedCut.name} (${formatBRL(selectedCut.pricePerKg)}/${unit} · total estimado ${formatBRL(estimatedPrice)}) para aproximadamente ${guests} pessoas.`;
  };

  const buildFullBagText = (partnerName?: string, orderCodeOverride?: string) => {
    const greeting = partnerName ? `Olá, ${partnerName}! ` : 'Olá, equipe JER PRIME CARNES! ';
    if (bagItems.length === 0) {
      return `${greeting}Gostaria de consultar os cortes e fechar um pedido na JER PRIME CARNES.`;
    }
    const codeTag = orderCodeOverride ? ` (Pedido ${orderCodeOverride})` : '';
    const clientLine = orderCustomerName.trim()
      ? `\nCliente: ${orderCustomerName.trim()}${orderCustomerPhone.trim() ? ` · ${orderCustomerPhone.trim()}` : ''}`
      : '';
    const paymentLine = `\nPagamento: ${PAYMENT_METHOD_LABELS[orderPaymentMethod]}`;
    const deliveryLine = orderDeliveryDate ? `\nData desejada: ${orderDeliveryDate.split('-').reverse().join('/')}` : '';
    const notesLine = orderNotes.trim() ? `\nObs: ${orderNotes.trim()}` : '';
    const lines = bagItems.map(({ item, qty }) =>
      isCatalogPriceHidden(item)
        ? `- ${formatQuantityByUnit(qty, item.unitLabel)} de ${item.name} (preço sob consulta)`
        : `- ${formatQuantityByUnit(qty, item.unitLabel)} de ${item.name} (${formatBRL(item.pricePerKg)}/${getUnitSuffix(item.unitLabel)} = ${formatBRL(qty * item.pricePerKg)})`
    );
    return `${greeting}Gostaria de fechar o seguinte pedido${codeTag} na JER PRIME CARNES:\n${lines.join('\n')}\nTotal estimado: ${bagTotalDisplay} (${bagSummaryLabel}).${clientLine}${paymentLine}${deliveryLine}${notesLine}`;
  };

  const handleSavePublicOrder = async (preferredPartner = ''): Promise<string | null> => {
    if (bagItems.length === 0) return null;
    if (submittedOrder) return submittedOrder.orderCode;

    setOrderSubmitting(true);
    setOrderError(null);
    try {
      const res = await submitPublicStorefrontOrder({
        customerName: orderCustomerName,
        customerPhone: orderCustomerPhone,
        deliveryDate: orderDeliveryDate,
        paymentMethod: orderPaymentMethod,
        preferredPartner,
        notes: orderNotes,
        items: bagItems.map(({ item, qty }) => ({
          productId: item.id,
          productName: item.name,
          quantityKg: qty,
          unitLabel: normalizePricingUnit(item.unitLabel),
          unitPricePerKg: isCatalogPriceHidden(item) ? 0 : item.pricePerKg,
        })),
      });
      setSubmittedOrder({
        orderCode: res.orderCode,
        customerName: orderCustomerName.trim(),
        itemsText: bagItems
          .map(({ item, qty }) => `${formatQuantityByUnit(qty, item.unitLabel)} de ${item.name}`)
          .join(' · '),
        totalText: bagTotalDisplay,
      });
      return res.orderCode;
    } catch (err) {
      setOrderError(
        err instanceof Error
          ? err.message
          : 'Não foi possível registrar o pedido. Preencha nome e WhatsApp e tente novamente.'
      );
      return null;
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleCopyModalInquiry = async () => {
    if (!selectedCut) return;
    try {
      await navigator.clipboard.writeText(buildModalInquiryText());
      setCopiedModalOrder(true);
      setTimeout(() => setCopiedModalOrder(false), 2500);
    } catch {
      setCopiedModalOrder(false);
    }
  };

  const handleCopyFullBag = async () => {
    if (bagItems.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildFullBagText());
      setCopiedBag(true);
      setTimeout(() => setCopiedBag(false), 2500);
    } catch {
      setCopiedBag(false);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackSubmitting(true);
    setFeedbackError(null);
    try {
      await submitPublicCustomerFeedback(feedbackForm);
      setFeedbackSubmitted(true);
      setFeedbackForm({
        customerName: '',
        phone: '',
        purchasedCut: '',
        rating: 5,
        message: '',
      });
    } catch (err) {
      setFeedbackError(
        err instanceof Error
          ? err.message
          : 'Não foi possível enviar seu feedback. Verifique os dados e tente novamente.'
      );
    } finally {
      setFeedbackSubmitting(false);
    }
  };

  const gridColsClass =
    catalog.length <= 2
      ? 'grid-cols-1 md:grid-cols-2'
      : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3';

  const heroCutsHighlight = useMemo(() => {
    if (catalog.length === 0) return 'Picanha Black, Contrafilé 1953 & Vazio';
    const names = catalog.map((c) => c.name);
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} & ${names[1]}`;
    return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
  }, [catalog]);

  return (
    <div className="min-h-screen bg-[#0A0908] text-stone-100 flex flex-col overflow-x-clip">
      {/* Top Bar Contract: 3 zones */}
      <header className="lg:sticky top-0 z-30 bg-[#0A0908]/92 backdrop-blur-md border-b border-stone-800/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 sm:py-3.5 flex items-center justify-between gap-3 xl:gap-6">
          <a
            href="#vitrine"
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 rounded-md"
          >
            <ResilientImage
              src={BRAND_LOGO_URL}
              alt="JER PRIME CARNES"
              isLogo
              eager
              className="h-8 sm:h-9 w-8 sm:w-9 object-cover rounded-full shrink-0"
              containerClassName="h-8 sm:h-9 w-8 sm:w-9 rounded-full overflow-hidden shrink-0 ring-1 ring-amber-500/30"
            />
            <span className="font-display text-base min-[380px]:text-lg sm:text-xl font-bold tracking-[0.06em] text-stone-50 whitespace-nowrap truncate">
              JER PRIME CARNES
            </span>
          </a>

          <nav className="hidden lg:flex items-center gap-2 xl:gap-3">
            <a
              href="#vitrine"
              className="inline-flex items-center justify-center gap-2 px-3 xl:px-4 py-2 rounded-lg bg-[#141210]/85 border border-stone-700/80 hover:border-amber-500/60 hover:bg-[#1A1714] text-stone-100 text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70"
            >
              <Home className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Vitrine</span>
            </a>
            <a
              href="#cortes"
              className="inline-flex items-center justify-center gap-2 px-3 xl:px-4 py-2 rounded-lg bg-[#141210]/85 border border-stone-700/80 hover:border-amber-500/60 hover:bg-[#1A1714] text-stone-100 text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70"
            >
              <Flame className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Cortes e Preços</span>
            </a>
            <a
              href="#como-pedir"
              className="inline-flex items-center justify-center gap-2 px-3 xl:px-4 py-2 rounded-lg bg-[#141210]/85 border border-stone-700/80 hover:border-amber-500/60 hover:bg-[#1A1714] text-stone-100 text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Como Pedir</span>
            </a>
            <a
              href="#acesso-socios"
              className="inline-flex items-center justify-center gap-2 px-3 xl:px-4 py-2 rounded-lg bg-[#141210]/85 border border-stone-700/80 hover:border-amber-500/60 hover:bg-[#1A1714] text-stone-100 text-xs font-medium transition-all duration-200 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/70"
            >
              <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Acesso Sócios</span>
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                setFeedbackError(null);
                setFeedbackSubmitted(false);
                setFeedbackModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 px-3.5 sm:px-5 min-h-[44px] sm:min-h-0 sm:py-2.5 rounded-lg bg-gradient-to-b from-red-800 to-red-900 hover:from-red-700 hover:to-red-800 ring-1 ring-inset ring-white/15 text-stone-50 text-xs font-semibold tracking-wide transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Feedback</span>
            </button>
          </div>
        </div>
      </header>

      {/* Directive Storefront Hero */}
      <section
        id="vitrine"
        className="relative border-b border-stone-800/70 bg-[radial-gradient(ellipse_75%_55%_at_80%_15%,rgba(153,27,27,0.16),transparent_65%),radial-gradient(ellipse_55%_45%_at_12%_85%,rgba(217,119,6,0.06),transparent_60%)]"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-7 sm:gap-9 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 min-w-0 flex flex-col justify-between space-y-6 sm:space-y-7 py-1">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <span className="h-px w-7 bg-amber-500/75 shrink-0" aria-hidden="true" />
                <p className="text-[11px] sm:text-xs font-medium tracking-[0.18em] text-amber-400/90 uppercase">
                  Boutique de Carnes Nobres
                </p>
              </div>
              <h1 className="font-display text-[clamp(2.05rem,4.2vw,3.35rem)] font-semibold tracking-tight text-stone-50 leading-[1.06] [text-wrap:balance]">
                Cortes nobres selecionados,{' '}
                <span className="italic font-medium text-amber-100/95">
                  prontos para o seu pedido.
                </span>
              </h1>
              <p className="text-sm sm:text-base text-stone-300/95 leading-relaxed max-w-xl">
                Escolha seus cortes abaixo, simule a quantidade ideal para o seu churrasco e envie o pedido pronto para nossa equipe.
              </p>
            </div>

            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:flex sm:flex-wrap items-stretch sm:items-center gap-3 sm:gap-4">
              <button
                type="button"
                onClick={() => setHeritageModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] py-2.5 rounded-lg bg-gradient-to-b from-red-800 to-red-900 hover:from-red-700 hover:to-red-800 ring-1 ring-inset ring-white/15 shadow-[0_10px_28px_-10px_rgba(153,27,27,0.75)] text-stone-50 text-sm font-semibold transition-all duration-200 whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                Cortes no Boi
              </button>
              <button
                type="button"
                onClick={() => setTipsModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] py-2.5 rounded-lg bg-[#141210]/80 border border-stone-700/80 hover:border-amber-500/60 hover:bg-[#1A1714] text-stone-100 text-sm font-medium transition-all duration-200 whitespace-nowrap cursor-pointer"
              >
                <Flame className="w-4 h-4 text-amber-500 shrink-0" />
                Dicas de Churrasco
              </button>
            </div>

            {/* Direct Price & Quality Snapshot */}
            <div
              className={`rounded-xl bg-[#13110F]/90 border border-stone-800/80 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] p-4 sm:px-5 sm:py-4 grid gap-4 ${
                catalog.length >= 3
                  ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4'
                  : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3'
              }`}
            >
              {catalog.slice(0, 3).map((item) => (
                <div key={item.id} className="min-w-0">
                  <p className="text-[11px] sm:text-xs text-stone-400 truncate">{item.name}</p>
                  {isCatalogPriceHidden(item) ? (
                    <p className="text-sm sm:text-base font-semibold text-amber-400 mt-1 whitespace-nowrap">
                      Sob consulta
                    </p>
                  ) : (
                    <p className="font-mono-tabular text-sm sm:text-[15px] font-semibold text-stone-50 mt-1 flex flex-wrap items-baseline gap-x-0.5 leading-snug">
                      <span className="whitespace-nowrap">{formatBRL(item.pricePerKg)}</span>
                      <span className="text-[11px] font-normal text-stone-400 whitespace-nowrap">
                        /{item.unitLabel || 'pacote'}
                      </span>
                    </p>
                  )}
                </div>
              ))}
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-stone-400">Conservação</p>
                <p className="font-mono-tabular text-sm sm:text-[15px] font-semibold text-stone-50 mt-1 whitespace-nowrap">
                  0°C – 2°C
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 min-w-0">
            <div className="group relative h-64 sm:h-80 lg:h-full min-h-[250px] sm:min-h-[360px] rounded-2xl overflow-hidden border border-stone-800/90 ring-1 ring-inset ring-white/10 bg-stone-950 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)]">
              <ResilientImage
                src={HERO_BANNER_IMAGE}
                alt="Cortes nobres JER PRIME CARNES em bloco de basalto"
                eager
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
                containerClassName="w-full h-full"
                fallbackTitle="JER PRIME CARNES"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0908]/95 via-[#0A0908]/30 to-black/15 pointer-events-none" />
              <div className="absolute bottom-0 inset-x-0 p-5 sm:p-7">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <span className="h-px w-5 bg-amber-400/80 shrink-0" aria-hidden="true" />
                  <p className="text-[11px] sm:text-xs text-amber-400 font-medium tracking-wider uppercase">
                    Destaques da Vitrine
                  </p>
                </div>
                <p className="font-display text-xl sm:text-3xl font-semibold text-stone-50 leading-tight [text-wrap:balance]">
                  {heroCutsHighlight}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Catalog Vitrine with Direct Selection */}
      <section
        id="cortes"
        className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-12 sm:py-16 space-y-8 sm:space-y-10"
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-800/80 pb-6">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="h-px w-6 bg-amber-500/75 shrink-0" aria-hidden="true" />
              <p className="text-[11px] sm:text-xs font-medium tracking-[0.16em] text-amber-400/90 uppercase">
                Catálogo Ativo · {catalogPricingSummary}
              </p>
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-stone-50 mt-1.5 tracking-tight">
              Escolha seus Cortes
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-stone-400 max-w-md sm:text-right leading-relaxed">
            Adicione os cortes para montar seu resumo de pedido ou use o simulador de churrasco em cada item.
          </p>
        </div>

        <div className={`grid ${gridColsClass} gap-6 sm:gap-8`}>
          {catalog.map((item) => {
            const qty = bagQuantities[item.id] || 0;

            return (
              <article
                key={item.id}
                className="group min-w-0 bg-[#141210] border border-stone-800/85 hover:border-amber-500/35 rounded-2xl overflow-hidden flex flex-col shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] hover:shadow-[0_22px_50px_-18px_rgba(0,0,0,0.85)] transition-all duration-200 hover:-translate-y-0.5"
              >
                <div className="aspect-[16/10] sm:aspect-[4/3] w-full bg-[#1C1916] overflow-hidden relative">
                  <ResilientImage
                    src={item.imageUrl}
                    fallbackSrc={
                      item.fallbackImageUrl || resolveFallbackImage(item.id, item.imageUrl)
                    }
                    alt={item.name}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    containerClassName="w-full h-full"
                    fallbackTitle={item.name}
                  />
                  <div
                    className="absolute inset-0 bg-gradient-to-t from-[#141210] via-transparent to-black/15 pointer-events-none"
                    aria-hidden="true"
                  />
                  <div
                    className="absolute inset-0 shadow-[inset_0_0_28px_rgba(10,9,8,0.28)] pointer-events-none"
                    aria-hidden="true"
                  />
                </div>

                <div className="p-5 sm:p-6 pt-3 sm:pt-4 flex-1 flex flex-col justify-between space-y-5">
                  <div className="flex-1 flex flex-col space-y-3">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs text-stone-400">
                      <span>{item.origin}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.marblingGrade}</span>
                      <span aria-hidden="true">·</span>
                      <span className={item.inStock ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                        {item.inStock ? 'Pronta entrega' : 'Sob consulta'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <h3 className="font-display text-2xl sm:text-[1.7rem] font-semibold text-stone-50 break-words leading-tight">
                        {item.name}
                      </h3>
                      {isCatalogPriceHidden(item) ? (
                        <p className="text-sm sm:text-base font-semibold text-amber-400 shrink-0 whitespace-nowrap">
                          Sob consulta
                        </p>
                      ) : (
                        <p className="font-mono-tabular text-lg sm:text-xl font-bold text-stone-50 shrink-0 whitespace-nowrap">
                          {formatBRL(item.pricePerKg)}
                          <span className="text-xs font-normal text-stone-400 whitespace-nowrap">
                            /{item.unitLabel || 'pacote'}
                          </span>
                        </p>
                      )}
                    </div>

                    <p className="text-sm text-stone-300/90 leading-relaxed flex-1">
                      {item.description}
                    </p>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveHeritageCut(resolveHeritageKey(item.id, item.name));
                        setHeritageModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400/95 hover:text-amber-300 underline-offset-4 hover:underline transition-colors cursor-pointer pt-1 self-start text-left"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {CUT_HERITAGE_DATA[resolveHeritageKey(item.id, item.name)].regionBadge} — Ver história e local no boi
                      </span>
                    </button>
                  </div>

                  <div className="pt-4 border-t border-stone-800/75 flex flex-wrap items-stretch gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCut(item);
                        setGuests(10);
                        setCopiedModalOrder(false);
                      }}
                      className="flex-1 min-w-[138px] inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[44px] rounded-lg bg-[#0D0C0B]/70 border border-stone-700/80 hover:border-stone-500 hover:bg-stone-800/60 text-stone-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Calculator className="w-3.5 h-3.5 shrink-0" />
                      Simular Churrasco
                    </button>

                    {qty === 0 ? (
                      <button
                        type="button"
                        onClick={() => updateBagQty(item.id, 1)}
                        className="flex-1 min-w-[138px] inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] rounded-lg bg-gradient-to-b from-red-800 to-red-900 hover:from-red-700 hover:to-red-800 ring-1 ring-inset ring-white/15 text-stone-50 text-xs font-semibold transition-all duration-200 whitespace-nowrap cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        Adicionar ao Pedido
                      </button>
                    ) : (
                      <div className="flex-1 min-w-[138px] min-h-[44px] inline-flex items-center justify-between gap-1.5 bg-[#0D0C0B] border border-stone-700/90 rounded-lg p-1">
                        {(() => {
                          const isKgUnit = normalizePricingUnit(item.unitLabel) === 'kg';
                          const stepQty = isKgUnit ? 0.5 : 1;
                          return (
                            <>
                              <button
                                type="button"
                                onClick={() => updateBagQty(item.id, -stepQty)}
                                aria-label={`Remover ${formatQuantityByUnit(stepQty, item.unitLabel)} de ${item.name}`}
                                className="min-w-[40px] min-h-[36px] flex items-center justify-center rounded-md hover:bg-stone-800 text-stone-200 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="font-mono-tabular text-xs font-semibold text-stone-50 px-1.5 whitespace-nowrap">
                                {formatQuantityByUnit(qty, item.unitLabel)}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateBagQty(item.id, stepQty)}
                                aria-label={`Adicionar ${formatQuantityByUnit(stepQty, item.unitLabel)} de ${item.name}`}
                                className="min-w-[40px] min-h-[36px] flex items-center justify-center rounded-md bg-red-800 hover:bg-red-700 text-white cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Direct Inquiry Summary Bar when visitor selects cuts */}
        {bagItems.length > 0 && (
          <div
            id="resumo-pedido"
            className="bg-gradient-to-b from-[#171412] to-[#12100E] border border-amber-500/25 ring-1 ring-inset ring-white/[0.04] rounded-2xl p-5 sm:p-7 space-y-5 shadow-[0_24px_60px_-22px_rgba(0,0,0,0.85)]"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                  <ShoppingBag className="w-4 h-4" />
                  <span>Resumo do seu Pedido ({bagSummaryLabel})</span>
                </div>
                <p className="text-sm text-stone-200">
                  {bagItems
                    .map(({ item, qty }) =>
                      isCatalogPriceHidden(item)
                        ? `${formatQuantityByUnit(qty, item.unitLabel)} de ${item.name} (sob consulta)`
                        : `${formatQuantityByUnit(qty, item.unitLabel)} de ${item.name} (${formatBRL(qty * item.pricePerKg)})`
                    )
                    .join(' · ')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                <div className="text-left sm:text-right mr-auto lg:mr-0">
                  <p className="text-[11px] text-stone-400">Total estimado</p>
                  <p className="font-mono-tabular text-xl font-bold text-stone-50">
                    {bagTotalDisplay}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setBagQuantities({});
                    setSubmittedOrder(null);
                    setOrderError(null);
                  }}
                  aria-label="Limpar seleção"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-stone-700 hover:border-stone-500 text-stone-400 hover:text-stone-100 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleCopyFullBag}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 min-h-[44px] py-2.5 rounded-lg border border-stone-700 hover:border-stone-500 text-stone-100 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedBag ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedBag ? 'Pedido Copiado!' : 'Copiar Resumo'}
                </button>
              </div>
            </div>

            {submittedOrder ? (
              <div className="p-4 rounded-xl bg-emerald-950/40 border border-emerald-700/60 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-emerald-100">
                        Pedido {submittedOrder.orderCode} registrado como pendente para os sócios!
                      </p>
                      <p className="text-xs text-emerald-200/80">
                        {submittedOrder.customerName} · {submittedOrder.itemsText} · {submittedOrder.totalText}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBagQuantities({});
                      setSubmittedOrder(null);
                      setOrderNotes('');
                      setOrderDeliveryDate('');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-emerald-700/70 text-emerald-100 hover:bg-emerald-900/50 text-xs font-medium cursor-pointer whitespace-nowrap self-start sm:self-center"
                  >
                    Novo Pedido
                  </button>
                </div>
              </div>
            ) : (
              <div className="pt-4 border-t border-stone-800/80 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-stone-200">
                    Seus dados para registrar o pedido no painel e enviar no WhatsApp:
                  </p>
                </div>

                {orderError && (
                  <p className="text-xs text-red-300 bg-red-950/50 border border-red-800/70 p-3 rounded-lg">
                    {orderError}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="vitrine-order-name" className="block text-[11px] font-medium text-stone-400 mb-1">
                      Seu Nome *
                    </label>
                    <input
                      id="vitrine-order-name"
                      type="text"
                      maxLength={100}
                      placeholder="Ex: Carlos Mendes"
                      value={orderCustomerName}
                      onChange={(e) => {
                        setOrderCustomerName(e.target.value);
                        setOrderError(null);
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 placeholder:text-stone-500 text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                    />
                  </div>

                  <div>
                    <label htmlFor="vitrine-order-phone" className="block text-[11px] font-medium text-stone-400 mb-1">
                      Seu WhatsApp / Telefone *
                    </label>
                    <input
                      id="vitrine-order-phone"
                      type="tel"
                      maxLength={30}
                      placeholder="(11) 99999-9999"
                      value={orderCustomerPhone}
                      onChange={(e) => {
                        setOrderCustomerPhone(e.target.value);
                        setOrderError(null);
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 placeholder:text-stone-500 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                    />
                  </div>

                  <div>
                    <label htmlFor="vitrine-order-payment" className="block text-[11px] font-medium text-stone-400 mb-1">
                      Pagamento Preferido
                    </label>
                    <select
                      id="vitrine-order-payment"
                      value={orderPaymentMethod}
                      onChange={(e) => setOrderPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                    >
                      {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => (
                        <option key={method} value={method}>
                          {PAYMENT_METHOD_LABELS[method]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="vitrine-order-date" className="block text-[11px] font-medium text-stone-400 mb-1">
                      Data desejada (opcional)
                    </label>
                    <input
                      id="vitrine-order-date"
                      type="date"
                      value={orderDeliveryDate}
                      onChange={(e) => setOrderDeliveryDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 font-mono-tabular text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                  <div className="flex-1">
                    <label htmlFor="vitrine-order-notes" className="block text-[11px] font-medium text-stone-400 mb-1">
                      Observações / Detalhes da encomenda (opcional)
                    </label>
                    <input
                      id="vitrine-order-notes"
                      type="text"
                      maxLength={300}
                      placeholder="Ex: Retirar sábado à tarde, peças embaladas para churrasco..."
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 placeholder:text-stone-500 text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={orderSubmitting}
                    onClick={() => void handleSavePublicOrder('')}
                    className="inline-flex items-center justify-center gap-2 px-5 min-h-[42px] rounded-lg bg-red-800 hover:bg-red-700 disabled:opacity-60 text-stone-50 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {orderSubmitting ? 'Registrando...' : 'Confirmar Pedido Pendente'}
                  </button>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-stone-800/80 space-y-2.5">
              <p className="text-xs font-medium text-stone-300">
                Enviar pedido direto pelo WhatsApp para fechar (também registra no painel automaticamente):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {STORE_WHATSAPP_CONTACTS.map((contact) => (
                  <a
                    key={contact.id}
                    href={buildWhatsAppUrl(
                      contact.waNumber,
                      buildFullBagText(contact.name, submittedOrder?.orderCode)
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      const digits = orderCustomerPhone.replace(/\D/g, '');
                      if (!submittedOrder && (orderCustomerName.trim().length < 2 || digits.length < 8)) {
                        e.preventDefault();
                        setOrderError(
                          'Informe seu nome e telefone/WhatsApp acima para registrar o pedido pendente e abrir o WhatsApp.'
                        );
                        return;
                      }
                      if (!submittedOrder) {
                        void handleSavePublicOrder(contact.name);
                      }
                    }}
                    className="inline-flex flex-wrap items-center justify-between gap-2 px-4 min-h-[44px] py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold transition-colors min-w-0"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span className="break-words">{contact.name}</span>
                    </span>
                    <span className="font-mono-tabular text-[11px] text-emerald-100 whitespace-nowrap shrink-0">
                      {contact.displayPhone}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Simple 3-Step Ordering Guide */}
      <section id="como-pedir" className="border-t border-stone-800/80 bg-[#0F0E0C]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="h-px w-6 bg-amber-500/75 shrink-0" aria-hidden="true" />
                <p className="text-[11px] sm:text-xs font-medium tracking-[0.16em] text-amber-400/90 uppercase">
                  Atendimento Direto
                </p>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-stone-50 mt-1">
                Do pedido à brasa em três passos
              </h2>
            </div>
            <p className="text-xs text-stone-400">
              Aceitamos PIX e dinheiro na entrega ou retirada.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            <div className="border-t border-stone-800/90 pt-5 space-y-2">
              <p className="font-display italic text-2xl font-semibold text-amber-400/90 leading-none">
                01
              </p>
              <h3 className="text-base font-semibold text-stone-100">Escolha os cortes</h3>
              <p className="text-sm text-stone-400 leading-relaxed">
                Adicione a quantidade desejada na vitrine ou use o simulador pelo número de convidados para calcular sem erro.
              </p>
            </div>
            <div className="border-t border-stone-800/90 pt-5 space-y-2">
              <p className="font-display italic text-2xl font-semibold text-amber-400/90 leading-none">
                02
              </p>
              <h3 className="text-base font-semibold text-stone-100">Chame no WhatsApp</h3>
              <p className="text-sm text-stone-400 leading-relaxed">
                Ao adicionar seus cortes, clique em um dos contatos no resumo do pedido para abrir o WhatsApp já preenchido.
              </p>
            </div>
            <div className="border-t border-stone-800/90 pt-5 space-y-2">
              <p className="font-display italic text-2xl font-semibold text-amber-400/90 leading-none">
                03
              </p>
              <h3 className="text-base font-semibold text-stone-100">Retirada ou entrega</h3>
              <p className="text-sm text-stone-400 leading-relaxed">
                Confirmamos o lote refrigerado (0°C – 2°C) na hora e finalizamos o pagamento via PIX ou dinheiro.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Partner Login Area */}
      <section id="acesso-socios" className="border-t border-stone-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 sm:gap-8">
          <div className="space-y-2.5 max-w-xl">
            <div className="flex items-center gap-2.5">
              <span className="h-px w-6 bg-amber-500/75 shrink-0" aria-hidden="true" />
              <p className="text-[11px] sm:text-xs font-medium tracking-[0.16em] text-amber-400/90 uppercase">
                Área Restrita · Sócios
              </p>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-stone-50">
              Painel de Gestão JER PRIME CARNES
            </h2>
            <p className="text-sm text-stone-400 leading-relaxed">
              Acesso exclusivo para os sócios registrarem saídas rápidas, entradas de estoque, CRM de clientes e relatórios mensais.
            </p>
          </div>

          <div className="w-full lg:w-auto lg:min-w-[330px] bg-[#141210] border border-stone-800/90 ring-1 ring-inset ring-white/[0.04] rounded-2xl p-5 sm:p-7 flex flex-col gap-4 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.85)]">
            <div className="flex items-center gap-3">
              <ResilientImage
                src={BRAND_LOGO_URL}
                alt="JER PRIME CARNES"
                isLogo
                className="h-10 w-10 object-cover rounded-full shrink-0"
                containerClassName="h-10 w-10 rounded-full overflow-hidden shrink-0 ring-1 ring-amber-500/30"
              />
              <div>
                <p className="text-sm font-semibold text-stone-100">Portal dos Sócios</p>
                <p className="text-xs text-stone-400">Login autorizado via Google</p>
              </div>
            </div>

            {authError && (
              <div className="p-3 rounded-lg bg-red-950/60 border border-red-800/70 text-xs text-red-200">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="w-full inline-flex items-center justify-center gap-3 px-6 min-h-[44px] py-3 rounded-lg bg-gradient-to-b from-red-800 to-red-900 hover:from-red-700 hover:to-red-800 ring-1 ring-inset ring-white/15 disabled:opacity-60 text-stone-50 text-sm font-semibold transition-all duration-200 cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              {isSigningIn ? 'Autenticando...' : 'Entrar com Conta Google'}
            </button>

            <PWAInstallButton variant="storefront" />
          </div>
        </div>
      </section>

      <footer className="mt-auto border-t border-stone-800/70 pt-6 pb-24 lg:py-7 px-4 sm:px-6 bg-[#080706]">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 sm:gap-4 text-center sm:text-left text-xs text-stone-500">
          <span className="font-medium text-stone-400">JER PRIME CARNES · Boutique de Cortes Nobres</span>
          <span>Vitrine Pública &amp; Controle Interno</span>
        </div>
      </footer>

      {/* Mobile & Tablet Fixed Bottom Icon Navigation (4 non-duplicate destinations) */}
      <nav
        aria-label="Atalhos da vitrine no celular"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0A0908]/95 backdrop-blur-md border-t border-stone-800/85 px-2 pt-1 pb-[calc(0.375rem+env(safe-area-inset-bottom))] grid grid-cols-4 gap-1"
      >
        <a
          href="#vitrine"
          className="flex flex-col items-center justify-center gap-1 min-h-[50px] rounded-xl text-stone-300 hover:text-white active:bg-stone-800/70 transition-colors"
        >
          <Home className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-[10px] font-medium leading-none">Início</span>
        </a>
        <a
          href="#cortes"
          className="flex flex-col items-center justify-center gap-1 min-h-[50px] rounded-xl text-stone-300 hover:text-white active:bg-stone-800/70 transition-colors"
        >
          <Flame className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="text-[10px] font-medium leading-none">Catálogo</span>
        </a>
        <a
          href={bagItems.length > 0 ? '#resumo-pedido' : '#como-pedir'}
          className="relative flex flex-col items-center justify-center gap-1 min-h-[50px] rounded-xl text-stone-300 hover:text-white active:bg-stone-800/70 transition-colors"
        >
          <ShoppingBag className="w-4 h-4 text-red-400 shrink-0" />
          <span className="text-[10px] font-medium leading-none">
            {bagItems.length > 0 ? 'Pedido' : 'Como Pedir'}
          </span>
          {bagTotalPackages > 0 && (
            <span className="font-mono-tabular absolute top-1 right-4 min-w-[16px] h-4 px-1 rounded-full bg-red-700 text-white text-[9px] font-bold flex items-center justify-center leading-none">
              {Number.isInteger(bagTotalPackages)
                ? bagTotalPackages
                : bagTotalPackages.toFixed(1)}
            </span>
          )}
        </a>
        <a
          href="#acesso-socios"
          className="flex flex-col items-center justify-center gap-1 min-h-[50px] rounded-xl text-stone-300 hover:text-white active:bg-stone-800/70 transition-colors"
        >
          <Lock className="w-4 h-4 text-stone-400 shrink-0" />
          <span className="text-[10px] font-medium leading-none">Sócios</span>
        </a>
      </nav>

      {/* Product Detail & Barbecue Calculator Modal */}
      {selectedCut && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cut-modal-title"
          onClick={() => setSelectedCut(null)}
        >
          <div
            className="bg-[#141210] border border-stone-800/90 ring-1 ring-inset ring-white/[0.05] rounded-2xl max-w-2xl w-full max-h-[90dvh] overflow-y-auto shadow-[0_24px_80px_-16px_rgba(0,0,0,0.9)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="grid grid-cols-1 md:grid-cols-2">
              <div className="aspect-[4/3] md:aspect-auto bg-stone-900">
                <ResilientImage
                  src={selectedCut.imageUrl}
                  fallbackSrc={
                    selectedCut.fallbackImageUrl ||
                    resolveFallbackImage(selectedCut.id, selectedCut.imageUrl)
                  }
                  alt={selectedCut.name}
                  className="w-full h-full object-cover"
                  containerClassName="w-full h-full min-h-[200px] sm:min-h-[240px]"
                  fallbackTitle={selectedCut.name}
                />
              </div>

              <div className="p-5 sm:p-6 flex flex-col justify-between space-y-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-amber-500">{selectedCut.origin}</p>
                      <h3
                        id="cut-modal-title"
                        className="font-display text-2xl font-semibold text-stone-50 mt-0.5"
                      >
                        {selectedCut.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedCut(null)}
                      aria-label="Fechar detalhes"
                      className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-stone-400 mt-1">
                    {selectedCut.marblingGrade} ·{' '}
                    {selectedCutPriceHidden
                      ? 'Preço sob consulta'
                      : `${formatBRL(selectedCut.pricePerKg)} / ${selectedCut.unitLabel || 'pacote'}`}
                  </p>
                  <p className="text-sm text-stone-300 mt-3 leading-relaxed">
                    {selectedCut.description}
                  </p>

                  <div className="mt-4 pt-4 border-t border-stone-800">
                    <div className="flex items-center justify-between gap-2 text-xs text-stone-300 mb-2">
                      <span>Simulador de Churrasco ({guests} pessoas)</span>
                      <span className="font-mono-tabular font-semibold text-amber-400 whitespace-nowrap">
                        ~ {formatQuantityByUnit(recommendedPackages, selectedCut.unitLabel)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={40}
                      value={guests}
                      onChange={(e) => setGuests(Number(e.target.value))}
                      className="w-full h-6 accent-red-700 cursor-pointer"
                    />
                    <div className="flex items-center justify-between mt-3 text-sm">
                      <span className="text-stone-400">Estimativa para o corte:</span>
                      <span className="font-mono-tabular font-semibold text-stone-50">
                        {selectedCutPriceHidden ? 'Sob consulta' : formatBRL(estimatedPrice)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        updateBagQty(selectedCut.id, recommendedPackages);
                        setSelectedCut(null);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 min-h-[44px] py-2.5 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Adicionar {formatQuantityByUnit(recommendedPackages, selectedCut.unitLabel)}
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyModalInquiry}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 min-h-[44px] py-2.5 rounded-lg border border-stone-700 hover:border-stone-500 text-stone-100 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      {copiedModalOrder ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      {copiedModalOrder ? 'Copiado!' : 'Copiar Pedido'}
                    </button>
                  </div>

                  <div className="pt-2 border-t border-stone-800 space-y-2">
                    <p className="text-[11px] text-stone-400">
                      Ou fechar direto pelo WhatsApp:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {STORE_WHATSAPP_CONTACTS.map((contact) => (
                        <a
                          key={contact.id}
                          href={buildWhatsAppUrl(
                            contact.waNumber,
                            buildModalInquiryText(contact.name)
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[40px] rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs sm:text-[11px] font-semibold transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{contact.name}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Public Barbecue Tips Modal (no login required) */}
      {tipsModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tips-modal-title"
          onClick={() => setTipsModalOpen(false)}
        >
          <div
            className="bg-[#141210] border border-stone-800/90 ring-1 ring-inset ring-white/[0.05] rounded-2xl max-w-3xl w-full max-h-[90dvh] overflow-y-auto shadow-[0_24px_80px_-16px_rgba(0,0,0,0.9)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-[#141210]/95 backdrop-blur-md px-5 sm:px-6 py-4 border-b border-stone-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Flame className="w-5 h-5 text-amber-500 shrink-0" />
                <div className="min-w-0">
                  <h3
                    id="tips-modal-title"
                    className="font-display text-lg sm:text-2xl font-semibold text-stone-50 break-words leading-snug"
                  >
                    Guia de Churrasco JER PRIME
                  </h3>
                  <p className="text-xs text-stone-400 break-words leading-snug">
                    Preparo ideal para Picanha Black Friboi e Contrafilé 1953
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTipsModalOpen(false)}
                aria-label="Fechar dicas de churrasco"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-6">
              {/* Interactive Cut Guide Tabs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-stone-900 border border-stone-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setActiveTipTab('picanha')}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTipTab === 'picanha'
                      ? 'bg-red-800 text-stone-50'
                      : 'text-stone-300 hover:text-stone-50 hover:bg-stone-800/70'
                  }`}
                >
                  Picanha Black Friboi
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTipTab('contrafile')}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTipTab === 'contrafile'
                      ? 'bg-red-800 text-stone-50'
                      : 'text-stone-300 hover:text-stone-50 hover:bg-stone-800/70'
                  }`}
                >
                  Contrafilé 1953
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTipTab('brasa')}
                  className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTipTab === 'brasa'
                      ? 'bg-red-800 text-stone-50'
                      : 'text-stone-300 hover:text-stone-50 hover:bg-stone-800/70'
                  }`}
                >
                  Braseiro & Pontos
                </button>
              </div>

              {activeTipTab === 'picanha' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                    <div className="sm:col-span-5 aspect-[4/3] rounded-xl overflow-hidden bg-stone-900 border border-stone-800">
                      <ResilientImage
                        src={
                          catalog.find((c) => c.id === 'picanha_black')?.imageUrl ||
                          PRODUCT_IMAGES.picanha_black.primary
                        }
                        fallbackSrc={PRODUCT_IMAGES.picanha_black.fallback}
                        alt="Picanha Black Friboi"
                        className="w-full h-full object-cover"
                        containerClassName="w-full h-full"
                        fallbackTitle="Picanha Black Friboi"
                      />
                    </div>
                    <div className="sm:col-span-7 space-y-2.5">
                      <p className="text-xs text-amber-500 font-medium">
                        Picanha Black Friboi · Seleção Angus
                      </p>
                      <h4 className="font-display text-2xl font-semibold text-stone-50">
                        Medalhões suculentos com gordura caramelizada
                      </h4>
                      <p className="text-sm text-stone-300 leading-relaxed">
                        Corte com capa de gordura uniforme e marmoreio intenso. O segredo está no corte grosso transversal às fibras e na selagem inicial da gordura.
                      </p>
                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        {(() => {
                          const picanhaItem = catalog.find((c) => c.id === 'picanha_black');
                          if (picanhaItem && isCatalogPriceHidden(picanhaItem)) {
                            return (
                              <span className="text-sm font-semibold text-amber-400">
                                Sob consulta
                              </span>
                            );
                          }
                          return (
                            <span className="font-mono-tabular text-sm font-semibold text-stone-100">
                              {formatBRL(picanhaItem?.pricePerKg ?? 42)}
                              <span className="text-xs font-normal text-stone-400">
                                {' '}
                                / {getUnitSuffix(picanhaItem?.unitLabel)}
                              </span>
                            </span>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => {
                            const cutId =
                              catalog.find(
                                (c) =>
                                  c.id === 'picanha_black' ||
                                  c.name.toLowerCase().includes('picanha')
                              )?.id ?? 'picanha_black';
                            updateBagQty(cutId, 1);
                            setTipsModalOpen(false);
                            document
                              .getElementById('cortes')
                              ?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Adicionar ao Pedido
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-stone-800">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">1. Descongelamento & Corte</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Descongele na geladeira por 12h–24h e retire 30 min antes do fogo. Corte medalhões de 2,5 a 3 cm sempre no sentido perpendicular às fibras, mantendo a capa de gordura.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">2. Sal na Hora Certa</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Use sal de parrilla ou sal entrefino dos dois lados apenas segundos antes de colocar na grelha para evitar perda de líquidos.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">3. Fogo Forte & Grelha</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Com brasa viva (20 cm da grelha), sele primeiro a gordura em pé por 2 a 3 minutos até dourar. Depois grelhe 3 a 4 minutos de cada lado para ponto menos.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">4. Descanso & Servir</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Descanse a carne por 5 minutos na tábua antes de fatiar em tiras finas. Harmonize com farofa na manteiga, vinagrete e cerveja pilsen ou Cabernet Sauvignon.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTipTab === 'contrafile' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                    <div className="sm:col-span-5 aspect-[4/3] rounded-xl overflow-hidden bg-stone-900 border border-stone-800">
                      <ResilientImage
                        src={
                          catalog.find((c) => c.id === 'contrafile_1953')?.imageUrl ||
                          PRODUCT_IMAGES.contrafile_1953.primary
                        }
                        fallbackSrc={PRODUCT_IMAGES.contrafile_1953.fallback}
                        alt="Contrafilé 1953"
                        className="w-full h-full object-cover"
                        containerClassName="w-full h-full"
                        fallbackTitle="Contrafilé 1953"
                      />
                    </div>
                    <div className="sm:col-span-7 space-y-2.5">
                      <p className="text-xs text-amber-500 font-medium">
                        Contrafilé 1953 · Linha Clássica Maturada
                      </p>
                      <h4 className="font-display text-2xl font-semibold text-stone-50">
                        Bifes altos estilo Chorizo com crosta dourada
                      </h4>
                      <p className="text-sm text-stone-300 leading-relaxed">
                        Fibras curtas, maciez natural e tira de gordura lateral que garante sabor marcante na grelha de alta temperatura.
                      </p>
                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        {(() => {
                          const contrafileItem = catalog.find((c) => c.id === 'contrafile_1953');
                          if (contrafileItem && isCatalogPriceHidden(contrafileItem)) {
                            return (
                              <span className="text-sm font-semibold text-amber-400">
                                Sob consulta
                              </span>
                            );
                          }
                          return (
                            <span className="font-mono-tabular text-sm font-semibold text-stone-100">
                              {formatBRL(contrafileItem?.pricePerKg ?? 28)}
                              <span className="text-xs font-normal text-stone-400">
                                {' '}
                                / {getUnitSuffix(contrafileItem?.unitLabel)}
                              </span>
                            </span>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => {
                            const cutId =
                              catalog.find(
                                (c) =>
                                  c.id === 'contrafile_1953' ||
                                  c.name.toLowerCase().includes('contrafil')
                              )?.id ?? 'contrafile_1953';
                            updateBagQty(cutId, 1);
                            setTipsModalOpen(false);
                            document
                              .getElementById('cortes')
                              ?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Adicionar ao Pedido
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-stone-800">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">1. Espessura & Cortes na Gordura</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Corte bifes altos de 2,5 a 3,5 cm. Faça dois pequenos talhos superficiais apenas na borda externa da gordura para o bife permanecer plano na grelha.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">2. Tempero Equilibrado</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Sal de parrilla antes de grelhar e pimenta-do-reino moída na hora ao retirar da brasa. Evite furar a carne com garfo ao virar; use sempre pegador.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">3. Crosta & Suculência</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Doure a tira de gordura lateral em pé por ~2 minutos em brasa forte. Sele 3 a 4 minutos de cada lado sem ficar mexendo no bife para formar crosta uniforme.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-amber-400">4. Descanso & Acompanhamentos</p>
                      <p className="text-xs text-stone-300 leading-relaxed">
                        Deixe descansar 4 minutos antes de fatiar em tiras generosas. Combina perfeitamente com chimichurri fresco, batata rústica na brasa e Malbec ou IPA.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTipTab === 'brasa' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="p-4 rounded-xl bg-stone-900/70 border border-stone-800 space-y-1.5">
                      <p className="font-mono-tabular text-xs font-semibold text-amber-400">
                        52°C – 54°C
                      </p>
                      <p className="text-sm font-semibold text-stone-100">Mal Passado</p>
                      <p className="text-xs text-stone-400 leading-relaxed">
                        Crosta bem selada por fora e centro vermelho vivo. Ideal para quem prioriza maciez máxima (~3 min por lado).
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-stone-900/70 border border-amber-500/40 space-y-1.5">
                      <p className="font-mono-tabular text-xs font-semibold text-amber-400">
                        55°C – 57°C · Recomendado
                      </p>
                      <p className="text-sm font-semibold text-stone-100">Ao Ponto para Mal</p>
                      <p className="text-xs text-stone-400 leading-relaxed">
                        Equilíbrio perfeito para Picanha Black e Contrafilé 1953: gordura derretida e centro vermelho-rosado (~4 min por lado).
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-stone-900/70 border border-stone-800 space-y-1.5">
                      <p className="font-mono-tabular text-xs font-semibold text-amber-400">
                        60°C – 63°C
                      </p>
                      <p className="text-sm font-semibold text-stone-100">Ao Ponto</p>
                      <p className="text-xs text-stone-400 leading-relaxed">
                        Interior rosado uniforme e firme ao toque (~5 min por lado em fogo médio-forte sem chamas diretas).
                      </p>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-stone-800 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs text-stone-300 leading-relaxed">
                    <div>
                      <p className="font-semibold text-stone-100 mb-1">Teste da Mão na Grelha</p>
                      <p>
                        Posicione a palma da mão na altura da grelha (cerca de 20 cm da brasa). Se aguentar o calor por <strong>4 a 5 segundos</strong>, a brasa está no ponto exato para selar cortes nobres em bifes ou medalhões.
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold text-stone-100 mb-1">Cálculo Rápido de Quantidade</p>
                      <p>
                        Considere em média <strong>400 g a 500 g por pessoa</strong> (ou 1 pacote para cada 2 adultos) quando houver acompanhamentos, e ajuste para mais em degustações focadas em carnes.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-stone-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <p className="text-xs text-stone-400">
                  Dica: adicione os cortes na vitrine e copie o resumo pronto do pedido.
                </p>
                <a
                  href="#cortes"
                  onClick={() => setTipsModalOpen(false)}
                  className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] sm:min-h-0 sm:py-2.5 rounded-lg bg-stone-100 hover:bg-white text-stone-950 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Escolher Cortes na Vitrine
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cuts Heritage & Bovine Anatomy Modal (opened by the "Cortes" button) */}
      {heritageModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="heritage-modal-title"
          onClick={() => setHeritageModalOpen(false)}
        >
          <div
            className="bg-[#141210] border border-stone-800/90 ring-1 ring-inset ring-white/[0.05] rounded-2xl max-w-4xl w-full max-h-[90dvh] overflow-y-auto shadow-[0_24px_80px_-16px_rgba(0,0,0,0.9)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-[#141210]/95 backdrop-blur-md px-5 sm:px-6 py-4 border-b border-stone-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BookOpen className="w-5 h-5 text-amber-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium tracking-widest text-amber-500/90 uppercase break-words leading-snug">
                    Origem, História & Anatomia no Boi
                  </p>
                  <h3
                    id="heritage-modal-title"
                    className="font-display text-lg sm:text-2xl font-semibold text-stone-50 break-words leading-snug"
                  >
                    Conheça onde nasce cada corte nobre
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setHeritageModalOpen(false)}
                aria-label="Fechar história e anatomia dos cortes"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 bg-stone-900 border border-stone-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setActiveHeritageCut('contrafile')}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeHeritageCut === 'contrafile'
                      ? 'bg-red-800 text-stone-50'
                      : 'text-stone-300 hover:text-stone-50 hover:bg-stone-800/70'
                  }`}
                >
                  Contrafilé 1953
                </button>
                <button
                  type="button"
                  onClick={() => setActiveHeritageCut('picanha')}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeHeritageCut === 'picanha'
                      ? 'bg-red-800 text-stone-50'
                      : 'text-stone-300 hover:text-stone-50 hover:bg-stone-800/70'
                  }`}
                >
                  Picanha Black Friboi
                </button>
                <button
                  type="button"
                  onClick={() => setActiveHeritageCut('vazio')}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeHeritageCut === 'vazio'
                      ? 'bg-red-800 text-stone-50'
                      : 'text-stone-300 hover:text-stone-50 hover:bg-stone-800/70'
                  }`}
                >
                  Bife do Vazio 1953
                </button>
              </div>

              {(() => {
                const activeInfo = CUT_HERITAGE_DATA[activeHeritageCut];
                const matchingCatalogItem =
                  catalog.find((c) => c.id === activeInfo.catalogMatchId) ||
                  catalog.find(
                    (c) => resolveHeritageKey(c.id, c.name) === activeHeritageCut
                  );

                return (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                    {/* Interactive Bovine Silhouette Cut Map */}
                    <div className="lg:col-span-6 space-y-3">
                      <div className="rounded-xl bg-[#0D0C0B] border border-stone-800 p-3 sm:p-4">
                        <svg
                          viewBox="0 0 520 290"
                          className="w-full h-auto select-none"
                          role="img"
                          aria-label="Mapa anatômico do boi destacando a localização do Contrafilé 1953 no lombo dorsal, da Picanha Black Friboi na garupa sobre a alcatra e do Bife do Vazio 1953 na região abdominal do flanco"
                        >
                          <line
                            x1="36"
                            y1="262"
                            x2="474"
                            y2="262"
                            stroke="#292524"
                            strokeWidth="1.5"
                          />

                          <g>
                            <line
                              x1="274"
                              y1="84"
                              x2="255"
                              y2="46"
                              stroke={activeHeritageCut === 'contrafile' ? '#F59E0B' : '#57534E'}
                              strokeWidth="1.5"
                              strokeDasharray="3 3"
                            />
                            <circle
                              cx="274"
                              cy="84"
                              r="3.5"
                              fill={activeHeritageCut === 'contrafile' ? '#F59E0B' : '#78716C'}
                            />
                            <text
                              x="255"
                              y="30"
                              textAnchor="middle"
                              fill={activeHeritageCut === 'contrafile' ? '#FBBF24' : '#A8A29E'}
                              fontSize="11"
                              fontWeight="700"
                            >
                              CONTRAFILÉ 1953
                            </text>
                            <text
                              x="255"
                              y="42"
                              textAnchor="middle"
                              fill="#78716C"
                              fontSize="9"
                            >
                              Lombo Dorsal
                            </text>
                          </g>

                          <g>
                            <line
                              x1="392"
                              y1="82"
                              x2="412"
                              y2="46"
                              stroke={activeHeritageCut === 'picanha' ? '#EF4444' : '#57534E'}
                              strokeWidth="1.5"
                              strokeDasharray="3 3"
                            />
                            <circle
                              cx="392"
                              cy="82"
                              r="3.5"
                              fill={activeHeritageCut === 'picanha' ? '#EF4444' : '#78716C'}
                            />
                            <text
                              x="418"
                              y="30"
                              textAnchor="middle"
                              fill={activeHeritageCut === 'picanha' ? '#F87171' : '#A8A29E'}
                              fontSize="11"
                              fontWeight="700"
                            >
                              PICANHA BLACK
                            </text>
                            <text
                              x="418"
                              y="42"
                              textAnchor="middle"
                              fill="#78716C"
                              fontSize="9"
                            >
                              Garupa · Topo da Alcatra
                            </text>
                          </g>

                          <path
                            d="M 56,74 C 60,82 68,87 76,88 C 86,84 102,82 118,80 C 136,68 164,67 186,80 C 202,83 275,83 344,83 C 384,78 424,84 446,104 C 455,126 458,162 460,204 L 453,204 C 451,170 448,144 442,124 C 444,152 436,184 416,204 L 424,228 L 417,260 L 405,260 L 408,228 L 386,198 L 375,256 L 364,256 L 368,197 C 325,194 252,196 184,187 L 179,260 L 167,260 L 167,200 L 148,188 L 142,256 L 131,256 L 135,186 C 118,180 105,156 96,133 C 76,139 52,138 36,132 C 32,126 33,116 42,110 C 56,101 66,94 69,89 C 61,85 55,80 56,74 Z"
                            fill="#1C1917"
                            stroke="#44403C"
                            strokeWidth="1.75"
                            strokeLinejoin="round"
                          />

                          <path
                            d="M 205,83 L 203,189 M 342,83 L 340,194 M 204,126 L 341,126 M 256,126 L 256,146 L 341,146 M 341,116 L 418,124 L 434,166 L 341,166"
                            fill="none"
                            stroke="#292524"
                            strokeWidth="1.2"
                          />

                          <text x="156" y="138" textAnchor="middle" fill="#57534E" fontSize="9">
                            Dianteiro / Acém
                          </text>
                          <text x="240" y="172" textAnchor="middle" fill="#57534E" fontSize="9">
                            Costela
                          </text>
                          <text x="298" y="140" textAnchor="middle" fill="#57534E" fontSize="8">
                            Filé Mignon
                          </text>
                          <text x="378" y="148" textAnchor="middle" fill="#57534E" fontSize="9">
                            Alcatra
                          </text>

                          <g
                            onClick={() => setActiveHeritageCut('contrafile')}
                            className="cursor-pointer"
                          >
                            <path
                              d="M 205,84 L 342,84 L 341,125 L 204,125 Z"
                              fill={
                                activeHeritageCut === 'contrafile'
                                  ? 'rgba(217, 119, 6, 0.42)'
                                  : 'rgba(217, 119, 6, 0.12)'
                              }
                              stroke={activeHeritageCut === 'contrafile' ? '#F59E0B' : '#78350F'}
                              strokeWidth={activeHeritageCut === 'contrafile' ? '2' : '1.2'}
                            />
                            <text
                              x="273"
                              y="108"
                              textAnchor="middle"
                              fill={activeHeritageCut === 'contrafile' ? '#FEF3C7' : '#A8A29E'}
                              fontSize="10"
                              fontWeight="700"
                            >
                              Contrafilé
                            </text>
                          </g>

                          <g
                            onClick={() => setActiveHeritageCut('picanha')}
                            className="cursor-pointer"
                          >
                            <path
                              d="M 343,84 Q 388,78 428,93 L 414,122 L 342,115 Z"
                              fill={
                                activeHeritageCut === 'picanha'
                                  ? 'rgba(185, 28, 28, 0.55)'
                                  : 'rgba(185, 28, 28, 0.16)'
                              }
                              stroke={activeHeritageCut === 'picanha' ? '#EF4444' : '#7F1D1D'}
                              strokeWidth={activeHeritageCut === 'picanha' ? '2' : '1.2'}
                            />
                            <text
                              x="384"
                              y="105"
                              textAnchor="middle"
                              fill={activeHeritageCut === 'picanha' ? '#FEE2E2' : '#A8A29E'}
                              fontSize="10"
                              fontWeight="700"
                            >
                              Picanha
                            </text>
                          </g>

                          <g
                            onClick={() => setActiveHeritageCut('vazio')}
                            className="cursor-pointer"
                          >
                            <path
                              d="M 288,147 L 340,147 L 340,193 Q 310,194 278,192 Q 280,168 288,147 Z"
                              fill={
                                activeHeritageCut === 'vazio'
                                  ? 'rgba(16, 185, 129, 0.44)'
                                  : 'rgba(16, 185, 129, 0.14)'
                              }
                              stroke={activeHeritageCut === 'vazio' ? '#10B981' : '#065F46'}
                              strokeWidth={activeHeritageCut === 'vazio' ? '2' : '1.2'}
                            />
                            <text
                              x="311"
                              y="173"
                              textAnchor="middle"
                              fill={activeHeritageCut === 'vazio' ? '#D1FAE5' : '#A8A29E'}
                              fontSize="9.5"
                              fontWeight="700"
                            >
                              Vazio
                            </text>
                          </g>

                          <g>
                            <line
                              x1="310"
                              y1="190"
                              x2="282"
                              y2="224"
                              stroke={activeHeritageCut === 'vazio' ? '#10B981' : '#57534E'}
                              strokeWidth="1.5"
                              strokeDasharray="3 3"
                            />
                            <circle
                              cx="310"
                              cy="190"
                              r="3.5"
                              fill={activeHeritageCut === 'vazio' ? '#10B981' : '#78716C'}
                            />
                            <text
                              x="282"
                              y="237"
                              textAnchor="middle"
                              fill={activeHeritageCut === 'vazio' ? '#34D399' : '#A8A29E'}
                              fontSize="11"
                              fontWeight="700"
                            >
                              BIFE DO VAZIO
                            </text>
                            <text
                              x="282"
                              y="249"
                              textAnchor="middle"
                              fill="#78716C"
                              fontSize="9"
                            >
                              Flanco · Região Abdominal
                            </text>
                          </g>
                        </svg>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-800/80 text-[11px] text-stone-400">
                          <span>Clique em uma área destacada no boi para alternar</span>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/80 inline-block" />
                              Contrafilé 1953
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-sm bg-red-600/90 inline-block" />
                              Picanha Black
                            </span>
                            <span className="inline-flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/80 inline-block" />
                              Bife do Vazio
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Editorial History + Anatomical Explanation */}
                    <div className="lg:col-span-6 space-y-4">
                      <div>
                        <p className="text-xs font-medium text-amber-500">{activeInfo.brandLine}</p>
                        <h4 className="font-display text-2xl sm:text-3xl font-semibold text-stone-50 mt-0.5">
                          {activeInfo.title}
                        </h4>
                      </div>

                      <div className="space-y-3 text-sm text-stone-300 leading-relaxed">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-1">
                            A História da Linha
                          </p>
                          <p>{activeInfo.history}</p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-stone-400 mb-1">
                            Onde Fica no Boi
                          </p>
                          <p>{activeInfo.anatomy}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                        {activeInfo.specs.map((spec) => (
                          <div
                            key={spec.label}
                            className="p-3 rounded-xl bg-[#0D0C0B] border border-stone-800/90 space-y-1"
                          >
                            <p className="text-[11px] text-stone-400">{spec.label}</p>
                            <p className="text-xs font-semibold text-stone-100 leading-snug">
                              {spec.value}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const activeInfo = CUT_HERITAGE_DATA[activeHeritageCut];
                const matchingCatalogItem =
                  catalog.find((c) => c.id === activeInfo.catalogMatchId) ||
                  catalog.find(
                    (c) => resolveHeritageKey(c.id, c.name) === activeHeritageCut
                  );

                return (
                  <div className="pt-4 border-t border-stone-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    {matchingCatalogItem ? (
                      <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full">
                        <button
                          type="button"
                          onClick={() => {
                            updateBagQty(matchingCatalogItem.id, 1);
                            setHeritageModalOpen(false);
                            document
                              .getElementById('cortes')
                              ?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] sm:min-h-[42px] py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer text-center"
                        >
                          <Plus className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Adicionar {matchingCatalogItem.name} (
                            {isCatalogPriceHidden(matchingCatalogItem)
                              ? 'Sob consulta'
                              : formatBRL(matchingCatalogItem.pricePerKg)}
                            )
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHeritageModalOpen(false);
                            setSelectedCut(matchingCatalogItem);
                            setGuests(10);
                            setCopiedModalOrder(false);
                          }}
                          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-4 min-h-[44px] sm:min-h-[42px] rounded-lg border border-stone-700 hover:border-stone-500 text-stone-200 text-xs font-medium transition-colors cursor-pointer"
                        >
                          <Calculator className="w-3.5 h-3.5 shrink-0" />
                          Simular Churrasco
                        </button>
                      </div>
                    ) : (
                      <a
                        href="#cortes"
                        onClick={() => setHeritageModalOpen(false)}
                        className="inline-flex items-center justify-center gap-2 px-5 min-h-[44px] sm:min-h-[42px] rounded-lg bg-stone-100 hover:bg-white text-stone-950 text-xs font-semibold transition-colors whitespace-nowrap sm:ml-auto"
                      >
                        Escolher Cortes na Vitrine
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Public Customer Feedback Modal */}
      {feedbackModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-modal-title"
          onClick={() => setFeedbackModalOpen(false)}
        >
          <div
            className="bg-[#141210] border border-stone-800/90 ring-1 ring-inset ring-white/[0.05] rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto shadow-[0_24px_80px_-16px_rgba(0,0,0,0.9)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 sm:px-6 py-4 border-b border-stone-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <MessageSquare className="w-5 h-5 text-amber-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium tracking-widest text-amber-500/90 uppercase break-words leading-snug">
                    Atendimento · JER PRIME CARNES
                  </p>
                  <h3
                    id="feedback-modal-title"
                    className="font-display text-lg sm:text-2xl font-semibold text-stone-50 break-words leading-snug"
                  >
                    Deixe seu Feedback
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackModalOpen(false)}
                aria-label="Fechar janela de feedback"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-100 hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {feedbackSubmitted ? (
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-950/70 border border-emerald-700/60 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                </div>
                <div className="space-y-1.5">
                  <h4 className="font-display text-2xl font-semibold text-stone-50">
                    Feedback registrado com sucesso!
                  </h4>
                  <p className="text-sm text-stone-300 leading-relaxed">
                    Obrigado por compartilhar sua opinião com a JER PRIME CARNES. Seu feedback já foi encaminhado para nosso CRM.
                  </p>
                </div>
                <div className="pt-2 flex flex-col sm:flex-row justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFeedbackSubmitted(false)}
                    className="px-4 min-h-[42px] rounded-lg border border-stone-700 hover:border-stone-500 text-stone-200 text-xs font-medium cursor-pointer"
                  >
                    Enviar outro feedback
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedbackModalOpen(false)}
                    className="px-5 min-h-[42px] rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold cursor-pointer"
                  >
                    Voltar à Vitrine
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitFeedback} className="p-5 sm:p-6 space-y-4">
                <p className="text-xs text-stone-300 leading-relaxed">
                  Conte como foi sua experiência com nossos cortes ou deixe seu contato caso ainda não tenha comprado conosco.
                </p>

                {feedbackError && (
                  <p className="text-xs text-red-300 bg-red-950/50 border border-red-800/70 p-3 rounded-lg">
                    {feedbackError}
                  </p>
                )}

                <div>
                  <label
                    htmlFor="fb-name"
                    className="block text-xs font-medium text-stone-300 mb-1.5"
                  >
                    Seu Nome *
                  </label>
                  <input
                    id="fb-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    placeholder="Ex: João Silva"
                    value={feedbackForm.customerName}
                    onChange={(e) =>
                      setFeedbackForm({ ...feedbackForm, customerName: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 placeholder:text-stone-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="fb-phone"
                    className="block text-xs font-medium text-stone-300 mb-1.5"
                  >
                    Telefone / WhatsApp de Contato *
                  </label>
                  <input
                    id="fb-phone"
                    type="tel"
                    required
                    minLength={8}
                    maxLength={30}
                    placeholder="(11) 99999-9999"
                    value={feedbackForm.phone}
                    onChange={(e) =>
                      setFeedbackForm({ ...feedbackForm, phone: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 placeholder:text-stone-500 font-mono-tabular text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                  />
                </div>

                <div>
                  <label
                    htmlFor="fb-cut"
                    className="block text-xs font-medium text-stone-300 mb-1.5"
                  >
                    Qual corte você comprou? *
                  </label>
                  <select
                    id="fb-cut"
                    required
                    value={feedbackForm.purchasedCut}
                    onChange={(e) =>
                      setFeedbackForm({ ...feedbackForm, purchasedCut: e.target.value })
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                  >
                    <option value="" disabled>
                      Selecione o corte comprado...
                    </option>
                    {Array.from(new Set(catalog.map((item) => item.name))).map((cutName) => (
                      <option key={cutName} value={cutName}>
                        {cutName}
                      </option>
                    ))}
                    <option value="Picanha Black & Contrafilé 1953">
                      Picanha Black &amp; Contrafilé 1953
                    </option>
                    <option value="Ainda não comprei">Ainda não comprei</option>
                  </select>
                </div>

                <div>
                  <span className="block text-xs font-medium text-stone-300 mb-1.5">
                    Sua Avaliação
                  </span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFeedbackForm({ ...feedbackForm, rating: star })}
                        aria-label={`Avaliar com ${star} estrela${star > 1 ? 's' : ''}`}
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-stone-800/80 transition-colors cursor-pointer"
                      >
                        <Star
                          className={`w-5 h-5 ${
                            star <= feedbackForm.rating
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-stone-600'
                          }`}
                        />
                      </button>
                    ))}
                    <span className="font-mono-tabular text-xs text-stone-400 ml-2">
                      {feedbackForm.rating}/5
                    </span>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="fb-message"
                    className="block text-xs font-medium text-stone-300 mb-1.5"
                  >
                    Seu Feedback *
                  </label>
                  <textarea
                    id="fb-message"
                    required
                    rows={3}
                    minLength={3}
                    maxLength={500}
                    placeholder="Conte sobre a qualidade da carne, ponto na grelha, atendimento ou sugestão..."
                    value={feedbackForm.message}
                    onChange={(e) =>
                      setFeedbackForm({ ...feedbackForm, message: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-lg border border-stone-700 bg-[#0D0C0B] text-stone-100 placeholder:text-stone-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-red-700"
                  />
                  <p className="text-[11px] text-stone-500 text-right mt-1 font-mono-tabular">
                    {feedbackForm.message.length}/500
                  </p>
                </div>

                <div className="pt-2 border-t border-stone-800 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFeedbackModalOpen(false)}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-lg border border-stone-700 hover:border-stone-500 text-stone-300 text-xs font-medium cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={feedbackSubmitting}
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-lg bg-red-800 hover:bg-red-700 disabled:opacity-60 text-stone-50 text-xs font-semibold cursor-pointer"
                  >
                    {feedbackSubmitting ? 'Enviando...' : 'Enviar Feedback'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
