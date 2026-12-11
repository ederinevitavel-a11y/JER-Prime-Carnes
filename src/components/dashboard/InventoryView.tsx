import { useState } from 'react';
import {
  AlertTriangle,
  Edit3,
  Eye,
  EyeOff,
  PackagePlus,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  formatBRL,
  formatPercent,
  formatQuantityByUnit,
  getUnitSuffix,
  isCatalogPriceHidden,
  normalizePricingUnit,
  PRICING_UNIT_OPTIONS,
  resolveFallbackImage,
} from '../../constants/catalogDefaults';
import {
  addStockEntry,
  recordManualAdjustment,
  saveProductCatalog,
  updateProductHidePriceWhenOutOfStock,
  updateProductPricingUnit,
  updateProductStorefrontVisibility,
  type ActivePartnerActor,
} from '../../services/firestoreService';
import type { PricingUnit, Product, StockNotification } from '../../types';
import { ResilientImage } from '../ResilientImage';

interface InventoryViewProps {
  products: Product[];
  notifications: StockNotification[];
  actor: ActivePartnerActor;
  onInitializeBase: () => Promise<void>;
}

export function InventoryView({
  products,
  notifications,
  actor,
  onInitializeBase,
}: InventoryViewProps) {
  const [entryModalProduct, setEntryModalProduct] = useState<Product | null>(null);
  const [entryQty, setEntryQty] = useState('20');
  const [entryCost, setEntryCost] = useState('');
  const [entryReason, setEntryReason] = useState('Reposição de lote frigorífico');

  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustType, setAdjustType] = useState<'adjustment' | 'loss'>('adjustment');
  const [adjustNewStock, setAdjustNewStock] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [formState, setFormState] = useState({
    sku: '',
    name: '',
    subtitle: '',
    category: 'Cortes Nobres',
    description: '',
    origin: '',
    marblingGrade: '',
    imageUrl: '',
    stockKg: '25',
    minStockKg: '15',
    costPerKg: '70',
    pricePerKg: '119.90',
    unitLabel: 'pacote' as PricingUnit,
    supplier: '',
    batchCode: '',
    featured: true,
    active: true,
    hidePriceWhenOutOfStock: false,
  });

  const [saving, setSaving] = useState(false);
  const [updatingUnitId, setUpdatingUnitId] = useState<string | null>(null);
  const [updatingVisibilityId, setUpdatingVisibilityId] = useState<string | null>(null);
  const [updatingHidePriceId, setUpdatingHidePriceId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openNotifications = notifications.filter((n) => n.status !== 'resolved');

  const openNewProductModal = () => {
    setEditingProduct(null);
    setFormState({
      sku: `JER-${Date.now().toString().slice(-4)}`,
      name: '',
      subtitle: 'Corte Nobre Selecionado',
      category: 'Cortes Nobres',
      description: '',
      origin: 'Angus Certificado',
      marblingGrade: 'BMS 5-6',
      imageUrl: '',
      stockKg: '20',
      minStockKg: '10',
      costPerKg: '22.00',
      pricePerKg: '35.00',
      unitLabel: 'pacote',
      supplier: '',
      batchCode: `LOT-${new Date().getFullYear()}`,
      featured: true,
      active: true,
      hidePriceWhenOutOfStock: false,
    });
    setErrorMsg(null);
    setEditModalOpen(true);
  };

  const openEditProductModal = (product: Product) => {
    setEditingProduct(product);
    setFormState({
      sku: product.sku,
      name: product.name,
      subtitle: product.subtitle,
      category: product.category,
      description: product.description,
      origin: product.origin,
      marblingGrade: product.marblingGrade,
      imageUrl: product.imageUrl,
      stockKg: String(product.stockKg),
      minStockKg: String(product.minStockKg),
      costPerKg: String(product.costPerKg),
      pricePerKg: product.pricePerKg > 0 ? String(product.pricePerKg) : '',
      unitLabel: normalizePricingUnit(product.unitLabel),
      supplier: product.supplier,
      batchCode: product.batchCode,
      featured: product.featured,
      active: product.active,
      hidePriceWhenOutOfStock: Boolean(product.hidePriceWhenOutOfStock),
    });
    setErrorMsg(null);
    setEditModalOpen(true);
  };

  const handleQuickUnitChange = async (product: Product, nextUnit: PricingUnit) => {
    if (normalizePricingUnit(product.unitLabel) === nextUnit) return;
    setUpdatingUnitId(product.id);
    setErrorMsg(null);
    try {
      await updateProductPricingUnit({
        product,
        unitLabel: nextUnit,
        actor,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível alterar a unidade na vitrine.'
      );
    } finally {
      setUpdatingUnitId(null);
    }
  };

  const handleToggleVisibility = async (product: Product, nextActive: boolean) => {
    if (product.active === nextActive) return;
    setUpdatingVisibilityId(product.id);
    setErrorMsg(null);
    try {
      await updateProductStorefrontVisibility({
        product,
        active: nextActive,
        actor,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível atualizar a visibilidade na vitrine.'
      );
    } finally {
      setUpdatingVisibilityId(null);
    }
  };

  const handleToggleHidePrice = async (product: Product) => {
    if (product.pricePerKg <= 0) {
      openEditProductModal(product);
      return;
    }
    const nextHide = !Boolean(product.hidePriceWhenOutOfStock);
    setUpdatingHidePriceId(product.id);
    setErrorMsg(null);
    try {
      await updateProductHidePriceWhenOutOfStock({
        product,
        hidePriceWhenOutOfStock: nextHide,
        actor,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível atualizar a exibição do preço na vitrine.'
      );
    } finally {
      setUpdatingHidePriceId(null);
    }
  };

  const handleConfirmStockEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryModalProduct) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await addStockEntry({
        product: entryModalProduct,
        quantityKg: Number(entryQty.replace(',', '.')),
        costPerKg: entryCost ? Number(entryCost.replace(',', '.')) : undefined,
        reason: entryReason,
        actor,
        openNotifications,
      });
      setEntryModalProduct(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar entrada.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await recordManualAdjustment({
        product: adjustProduct,
        type: adjustType,
        newStockKg: Number(adjustNewStock.replace(',', '.')),
        reason: adjustReason || 'Ajuste de inventário físico',
        actor,
        openNotifications,
      });
      setAdjustProduct(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao registrar ajuste.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCatalogProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await saveProductCatalog({
        id: editingProduct?.id,
        sku: formState.sku,
        name: formState.name,
        subtitle: formState.subtitle,
        category: formState.category,
        description: formState.description || formState.subtitle,
        origin: formState.origin,
        marblingGrade: formState.marblingGrade,
        imageUrl: formState.imageUrl,
        stockKg: Number(formState.stockKg.replace(',', '.')) || 0,
        minStockKg: Number(formState.minStockKg.replace(',', '.')) || 0,
        costPerKg: Number(formState.costPerKg.replace(',', '.')) || 0,
        pricePerKg: formState.pricePerKg.trim()
          ? Math.max(0, Number(formState.pricePerKg.replace(',', '.')) || 0)
          : 0,
        unitLabel: formState.unitLabel,
        supplier: formState.supplier,
        batchCode: formState.batchCode,
        featured: formState.featured,
        active: formState.active,
        hidePriceWhenOutOfStock: formState.hidePriceWhenOutOfStock,
        actor,
      });
      setEditModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar produto.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-stone-900 dark:text-stone-50">
            Estoque
          </h2>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            Inclua quantidades de estoque, escolha se o preço na vitrine é por Kilo ou por Pacote e mantenha o catálogo sincronizado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {products.length === 0 && (
            <button
              type="button"
              onClick={onInitializeBase}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 min-h-[44px] sm:min-h-0 py-2.5 rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-800 dark:text-stone-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              Inicializar Picanha Black & Contrafilé 1953
            </button>
          )}
          <button
            type="button"
            onClick={openNewProductModal}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 min-h-[44px] sm:min-h-0 py-2.5 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Corte
          </button>
        </div>
      </div>

      {errorMsg && !editModalOpen && !entryModalProduct && !adjustProduct && (
        <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 p-3 rounded-lg">
          {errorMsg}
        </p>
      )}

      {products.length === 0 ? (
        <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-10 text-center space-y-4">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            Seu estoque inicial ainda não foi carregado no Firestore.
          </p>
          <button
            type="button"
            onClick={onInitializeBase}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-sm font-semibold transition-colors cursor-pointer"
          >
            Carregar Picanha Black & Contrafilé 1953
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {products.map((product) => {
            const isCritical = product.stockKg === 0 || product.stockKg <= product.minStockKg * 0.5;
            const isLow = product.stockKg <= product.minStockKg;
            const marginPct =
              product.pricePerKg > 0
                ? ((product.pricePerKg - product.costPerKg) / product.pricePerKg) * 100
                : 0;
            const fillPct = Math.min(
              100,
              Math.max(4, (product.stockKg / Math.max(product.minStockKg * 3, 1)) * 100)
            );

            return (
              <div
                key={product.id}
                className="min-w-0 bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="p-4 sm:p-5 flex gap-3.5 sm:gap-4">
                  <div className="w-20 h-20 sm:w-28 sm:h-24 rounded-lg overflow-hidden bg-stone-100 dark:bg-stone-800 shrink-0">
                    <ResilientImage
                      src={product.imageUrl}
                      fallbackSrc={resolveFallbackImage(product.id, product.imageUrl)}
                      alt={product.name}
                      className="w-full h-full object-cover"
                      containerClassName="w-full h-full"
                      fallbackTitle={product.name}
                    />
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono-tabular text-[11px] text-stone-400 break-words">
                          {product.sku} · {product.batchCode}
                        </p>
                        <h3 className="text-base font-bold text-stone-900 dark:text-stone-50 break-words leading-snug">
                          {product.name}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditProductModal(product)}
                        aria-label={`Editar ${product.name}`}
                        className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-xs text-stone-500 dark:text-stone-400 break-words">
                      {product.origin} · {product.marblingGrade}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs">
                      <span className="font-mono-tabular">
                        <span className="text-stone-400">Venda:</span>{' '}
                        {product.pricePerKg <= 0 ? (
                          <strong className="text-amber-700 dark:text-amber-400">
                            Sem preço (Sob consulta)
                          </strong>
                        ) : isCatalogPriceHidden(product) ? (
                          <strong className="text-amber-700 dark:text-amber-400">
                            Sob consulta · {formatBRL(product.pricePerKg)}/{getUnitSuffix(product.unitLabel)}
                          </strong>
                        ) : (
                          <strong className="text-stone-900 dark:text-stone-100">
                            {formatBRL(product.pricePerKg)}/{getUnitSuffix(product.unitLabel)}
                          </strong>
                        )}
                      </span>
                      <span className="font-mono-tabular">
                        <span className="text-stone-400">Custo:</span>{' '}
                        <span className="text-stone-700 dark:text-stone-300">
                          {formatBRL(product.costPerKg)}/{getUnitSuffix(product.unitLabel)}
                        </span>
                      </span>
                      {product.pricePerKg > 0 && (
                        <span className="font-mono-tabular text-emerald-700 dark:text-emerald-400 font-medium">
                          Margem {formatPercent(marginPct)}
                        </span>
                      )}
                    </div>

                    <div className="pt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400">
                          Preço na vitrine:
                        </span>
                        <div
                          className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700"
                          role="group"
                          aria-label={`Modo de cobrança na vitrine para ${product.name}`}
                        >
                          {PRICING_UNIT_OPTIONS.map((opt) => {
                            const activeUnit = normalizePricingUnit(product.unitLabel) === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={updatingUnitId === product.id}
                                onClick={() => void handleQuickUnitChange(product, opt.value)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                  activeUnit
                                    ? 'bg-red-800 text-stone-50 shadow-xs'
                                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-stone-100'
                                }`}
                              >
                                {opt.shortLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={updatingVisibilityId === product.id}
                        onClick={() => void handleToggleVisibility(product, !product.active)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          product.active
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                            : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70'
                        }`}
                      >
                        {product.active ? (
                          <>
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            Na vitrine
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5 shrink-0" />
                            Oculto · Voltar para a vitrine
                          </>
                        )}
                      </button>

                      {(product.stockKg <= 0 || product.hidePriceWhenOutOfStock || product.pricePerKg <= 0) && (
                        <button
                          type="button"
                          disabled={updatingHidePriceId === product.id}
                          onClick={() => void handleToggleHidePrice(product)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                            isCatalogPriceHidden(product)
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70'
                              : 'bg-stone-100 dark:bg-stone-800 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
                          }`}
                        >
                          {product.pricePerKg <= 0
                            ? 'Definir preço'
                            : isCatalogPriceHidden(product)
                              ? 'Preço oculto (sem estoque)'
                              : product.hidePriceWhenOutOfStock
                                ? 'Oculta preço ao zerar'
                                : 'Ocultar preço sem estoque'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-4 sm:px-5 pb-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <span
                      className={`font-medium inline-flex items-center gap-1.5 ${
                        isCritical
                          ? 'text-red-700 dark:text-red-400'
                          : isLow
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-stone-700 dark:text-stone-300'
                      }`}
                    >
                      {isLow && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                      Saldo atual:{' '}
                      <strong className="font-mono-tabular">
                        {formatQuantityByUnit(product.stockKg, product.unitLabel)}
                      </strong>
                    </span>
                    <span className="font-mono-tabular text-stone-500 dark:text-stone-400">
                      Mínimo segurança: {formatQuantityByUnit(product.minStockKg, product.unitLabel)}
                    </span>
                  </div>

                  <div className="h-2 w-full bg-stone-100 dark:bg-stone-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isCritical
                          ? 'bg-red-600'
                          : isLow
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                      }`}
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                </div>

                <div className="px-4 sm:px-5 py-3 bg-stone-50 dark:bg-stone-950/60 border-t border-stone-200 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
                  <span className="text-[11px] text-stone-500 dark:text-stone-400 break-words">
                    Última alt.: {product.updatedByName}
                  </span>

                  <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustProduct(product);
                        setAdjustNewStock(String(product.stockKg));
                        setAdjustType('adjustment');
                        setAdjustReason('');
                        setErrorMsg(null);
                      }}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 hover:bg-stone-100 dark:hover:bg-stone-800 text-stone-700 dark:text-stone-200 text-xs font-medium transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Ajustar
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEntryModalProduct(product);
                        setEntryQty('20');
                        setEntryCost(String(product.costPerKg));
                        setEntryReason('Entrada de novo lote');
                        setErrorMsg(null);
                      }}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 py-1.5 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-stone-50 dark:text-stone-950 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <PackagePlus className="w-3.5 h-3.5" />
                      Incluir Estoque
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Incluir Estoque */}
      {entryModalProduct && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setEntryModalProduct(null)}
        >
          <form
            onSubmit={handleConfirmStockEntry}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-stone-900 dark:text-stone-50 break-words leading-snug">
                  Incluir Estoque · {entryModalProduct.name}
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Saldo atual: {formatQuantityByUnit(entryModalProduct.stockKg, entryModalProduct.unitLabel)} · Sócio: {actor.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEntryModalProduct(null)}
                aria-label="Fechar modal"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorMsg && (
              <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-lg">
                {errorMsg}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  {normalizePricingUnit(entryModalProduct.unitLabel) === 'kg'
                    ? 'Quantidade a incluir (kg)'
                    : 'Quantidade a incluir — unidades (pacote)'}
                </label>
                <input
                  type="number"
                  step={normalizePricingUnit(entryModalProduct.unitLabel) === 'kg' ? '0.1' : '1'}
                  min={normalizePricingUnit(entryModalProduct.unitLabel) === 'kg' ? '0.1' : '1'}
                  required
                  value={entryQty}
                  onChange={(e) => setEntryQty(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Custo do lote (R$/{getUnitSuffix(entryModalProduct.unitLabel)})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={entryCost}
                  onChange={(e) => setEntryCost(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                Motivo / Nota Fiscal / Lote
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={220}
                value={entryReason}
                onChange={(e) => setEntryReason(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEntryModalProduct(null)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Salvando...' : 'Confirmar Entrada'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Ajuste Manual / Perda */}
      {adjustProduct && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setAdjustProduct(null)}
        >
          <form
            onSubmit={handleConfirmAdjustment}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-stone-900 dark:text-stone-50 break-words leading-snug">
                  Ajuste de Balanço · {adjustProduct.name}
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Saldo atual: {formatQuantityByUnit(adjustProduct.stockKg, adjustProduct.unitLabel)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                aria-label="Fechar modal"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorMsg && (
              <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-lg">
                {errorMsg}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Tipo de registro
                </label>
                <select
                  value={adjustType}
                  onChange={(e) => setAdjustType(e.target.value as 'adjustment' | 'loss')}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                >
                  <option value="adjustment">Acerto de Inventário</option>
                  <option value="loss">Quebra / Apara / Perda</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  {normalizePricingUnit(adjustProduct.unitLabel) === 'kg'
                    ? 'Novo saldo exato (kg)'
                    : 'Novo saldo exato — unidades (pacote)'}
                </label>
                <input
                  type="number"
                  step={normalizePricingUnit(adjustProduct.unitLabel) === 'kg' ? '0.1' : '1'}
                  min="0"
                  required
                  value={adjustNewStock}
                  onChange={(e) => setAdjustNewStock(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                Motivo obrigatório
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={220}
                placeholder="Ex: Limpeza de gordura / conferência câmara fria"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 pt-2">
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-950 text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Salvando...' : 'Aplicar Ajuste'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Cadastrar / Editar Corte */}
      {editModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setEditModalOpen(false)}
        >
          <form
            onSubmit={handleSaveCatalogProduct}
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-5 shadow-xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-stone-900 dark:text-stone-50 break-words leading-snug">
                {editingProduct ? `Editar ${editingProduct.name}` : 'Cadastrar Novo Corte'}
              </h3>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                aria-label="Fechar modal"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-1.5 flex items-center justify-center rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {errorMsg && (
              <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2.5 rounded-lg">
                {errorMsg}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Nome do Corte
                </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={formState.name}
                    onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Código SKU
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingProduct)}
                    maxLength={32}
                    value={formState.sku}
                    onChange={(e) => setFormState({ ...formState, sku: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm disabled:opacity-60"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1.5">
                    Modo de Preço na Vitrine e Estoque
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700">
                    {PRICING_UNIT_OPTIONS.map((opt) => {
                      const isSelected = formState.unitLabel === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setFormState({ ...formState, unitLabel: opt.value })}
                          className={`min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-red-800 text-stone-50 shadow-xs'
                              : 'text-stone-700 dark:text-stone-300 hover:bg-white/60 dark:hover:bg-stone-900/50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Preço de Venda (R$/{getUnitSuffix(formState.unitLabel)})
                    {(formState.hidePriceWhenOutOfStock ||
                      (Number(formState.stockKg.replace(',', '.')) || 0) <= 0) && (
                      <span className="ml-1 text-[11px] font-normal text-stone-400">
                        (opcional sem estoque)
                      </span>
                    )}
                  </label>
                  <input
                    type="number"
                    step="0.10"
                    min="0"
                    required={
                      !formState.hidePriceWhenOutOfStock &&
                      (Number(formState.stockKg.replace(',', '.')) || 0) > 0
                    }
                    placeholder="Deixe vazio ou 0 para Sob consulta"
                    value={formState.pricePerKg}
                    onChange={(e) => setFormState({ ...formState, pricePerKg: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Custo Unitário (R$/{getUnitSuffix(formState.unitLabel)})
                  </label>
                  <input
                    type="number"
                    step="0.10"
                    min="0"
                    required
                    value={formState.costPerKg}
                    onChange={(e) => setFormState({ ...formState, costPerKg: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                  />
                </div>

                {!editingProduct && (
                  <div>
                    <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                      {formState.unitLabel === 'kg'
                        ? 'Estoque Inicial (kg)'
                        : 'Estoque Inicial — unidades (pacote)'}
                    </label>
                    <input
                      type="number"
                      step={formState.unitLabel === 'kg' ? '0.1' : '1'}
                      min="0"
                      required
                      value={formState.stockKg}
                      onChange={(e) => setFormState({ ...formState, stockKg: e.target.value })}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    {formState.unitLabel === 'kg'
                      ? 'Estoque Mínimo de Segurança (kg)'
                      : 'Estoque Mínimo de Segurança — unidades (pacote)'}
                  </label>
                  <input
                    type="number"
                    step={formState.unitLabel === 'kg' ? '0.1' : '1'}
                    min="0"
                    required
                    value={formState.minStockKg}
                    onChange={(e) => setFormState({ ...formState, minStockKg: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-mono-tabular text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Origem / Raça
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={formState.origin}
                    onChange={(e) => setFormState({ ...formState, origin: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Marmoreio / Padrão
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={formState.marblingGrade}
                    onChange={(e) => setFormState({ ...formState, marblingGrade: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    Fornecedor
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={formState.supplier}
                    onChange={(e) => setFormState({ ...formState, supplier: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                    URL da Imagem (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    placeholder="https://... ou caminho interno"
                    value={formState.imageUrl}
                    onChange={(e) => setFormState({ ...formState, imageUrl: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                  Descrição na Vitrine Pública
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={formState.description}
                  onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs text-stone-700 dark:text-stone-300">
                <label className="inline-flex items-center gap-2 py-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.active}
                    onChange={(e) => setFormState({ ...formState, active: e.target.checked })}
                    className="w-4 h-4 accent-red-800"
                  />
                  Publicado na vitrine pública
                </label>
                <label className="inline-flex items-center gap-2 py-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.featured}
                    onChange={(e) => setFormState({ ...formState, featured: e.target.checked })}
                    className="w-4 h-4 accent-red-800"
                  />
                  Destacar na página inicial
                </label>
                <label className="inline-flex items-center gap-2 py-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.hidePriceWhenOutOfStock}
                    onChange={(e) =>
                      setFormState({ ...formState, hidePriceWhenOutOfStock: e.target.checked })
                    }
                    className="w-4 h-4 accent-red-800"
                  />
                  Sem preço quando não houver estoque (exibir &ldquo;Sob consulta&rdquo;)
                </label>
              </div>

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 sm:gap-3 pt-2 border-t border-stone-100 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg border border-stone-300 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold cursor-pointer"
              >
                {saving ? 'Salvando...' : 'Salvar Corte'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
