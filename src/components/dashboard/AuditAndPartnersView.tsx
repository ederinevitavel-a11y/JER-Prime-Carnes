import { useMemo, useState } from 'react';
import { ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import { formatQuantityByUnit, normalizePricingUnit } from '../../constants/catalogDefaults';
import { removePartner, upsertPartner } from '../../services/firestoreService';
import {
  isBootstrapAdminEmail,
  type MovementType,
  type Partner,
  type PartnerRole,
  type PricingUnit,
  type Product,
  type StockMovement,
} from '../../types';

interface AuditAndPartnersViewProps {
  movements: StockMovement[];
  products: Product[];
  partners: Partner[];
  isAdmin: boolean;
  currentUid: string;
}

const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  entry: 'Entrada de Estoque',
  sale: 'Venda Registrada',
  quick_exit: 'Saída Rápida',
  adjustment: 'Ajuste de Inventário',
  loss: 'Quebra / Perda',
};

export function AuditAndPartnersView({
  movements,
  products,
  partners,
  isAdmin,
  currentUid,
}: AuditAndPartnersViewProps) {
  const [filterType, setFilterType] = useState<string>('all');
  const [filterPartner, setFilterPartner] = useState<string>('all');
  const [filterProduct, setFilterProduct] = useState<string>('all');

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newTitle, setNewTitle] = useState('Sócio Operacional');
  const [newRole, setNewRole] = useState<PartnerRole>('partner');
  const [partnerSaving, setPartnerSaving] = useState(false);
  const [partnerFeedback, setPartnerFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);



  const productUnitMap = useMemo(() => {
    const map = new Map<string, PricingUnit>();
    for (const p of products) {
      map.set(p.id, normalizePricingUnit(p.unitLabel));
    }
    return map;
  }, [products]);

  const uniqueMovementPerformers = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of movements) {
      map.set(m.performedByEmail, m.performedByName);
    }
    return Array.from(map.entries());
  }, [movements]);

  const filteredMovements = useMemo(() => {
    return movements.filter((m) => {
      if (filterType !== 'all' && m.type !== filterType) return false;
      if (filterPartner !== 'all' && m.performedByEmail !== filterPartner) return false;
      if (filterProduct !== 'all' && m.productId !== filterProduct) return false;
      return true;
    });
  }, [movements, filterType, filterPartner, filterProduct]);

  const handleAddPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setPartnerSaving(true);
    setPartnerFeedback(null);
    try {
      const cleanEmail = newEmail.trim().toLowerCase();
      const exists = partners.some((p) => p.email.toLowerCase() === cleanEmail);
      await upsertPartner({
        email: cleanEmail,
        name: newName,
        title: newTitle,
        role: newRole,
        active: true,
        isNew: !exists,
        actorUid: currentUid,
      });
      setNewEmail('');
      setNewName('');
      setPartnerFeedback({
        type: 'success',
        text: `Sócio ${cleanEmail} salvo no quadro societário.`,
      });
    } catch (err) {
      setPartnerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível salvar o sócio.',
      });
    } finally {
      setPartnerSaving(false);
    }
  };

  const handleTogglePartner = async (partner: Partner) => {
    if (!isAdmin || isBootstrapAdminEmail(partner.email)) return;
    setPartnerFeedback(null);
    try {
      await upsertPartner({
        email: partner.email,
        name: partner.name,
        title: partner.title,
        role: partner.role,
        active: !partner.active,
        isNew: false,
        actorUid: currentUid,
      });
      setPartnerFeedback({
        type: 'success',
        text: `Acesso de ${partner.name} ${partner.active ? 'pausado' : 'reativado'} com sucesso.`,
      });
    } catch (err) {
      setPartnerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível atualizar o status do sócio.',
      });
    }
  };

  const handleRemovePartner = async (partner: Partner) => {
    if (!isAdmin || isBootstrapAdminEmail(partner.email)) return;
    setPartnerFeedback(null);
    try {
      await removePartner(partner.email);
      setPartnerFeedback({
        type: 'success',
        text: `Sócio ${partner.name} removido do quadro societário.`,
      });
    } catch (err) {
      setPartnerFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível remover o sócio.',
      });
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-stone-900 dark:text-stone-50">
          Auditoria de Movimentações
        </h2>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Rastreamento imutável de quem executou cada entrada, saída rápida, venda ou ajuste no estoque.
        </p>
      </div>



      {/* 3 Partners Governance Section */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl p-4 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 dark:border-stone-800 pb-4">
          <div className="flex items-start sm:items-center gap-2.5">
            <Users className="w-5 h-5 text-red-800 dark:text-red-400 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
                Sócios Autorizados ({partners.length} / 3)
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Cadastre os e-mails Google dos outros sócios para que cada um faça login individualmente.
              </p>
            </div>
          </div>
          {isAdmin && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              Permissão de Sócio Administrador
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {partners.map((p) => (
            <div
              key={p.email}
              className="p-4 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-950/50 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-900 dark:text-stone-100 break-words">
                    {p.name}
                  </span>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      p.active
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-stone-400'
                    }`}
                  >
                    {p.active ? 'Ativo' : 'Suspenso'}
                  </span>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 break-words">{p.title}</p>
                <p className="font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400 mt-2 break-all">
                  {p.email}
                </p>
              </div>

              {isAdmin && !isBootstrapAdminEmail(p.email) && (
                <div className="flex items-center justify-between pt-2 border-t border-stone-200 dark:border-stone-800 text-xs">
                  <button
                    type="button"
                    onClick={() => handleTogglePartner(p)}
                    className="min-h-[44px] sm:min-h-[36px] flex items-center text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white font-medium cursor-pointer"
                  >
                    {p.active ? 'Pausar Acesso' : 'Reativar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePartner(p)}
                    aria-label={`Remover ${p.name}`}
                    className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center text-stone-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        {isAdmin && (
          <form
            onSubmit={handleAddPartner}
            className="pt-4 border-t border-stone-100 dark:border-stone-800 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
          >
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                Nome do Sócio
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                placeholder="Ex: João Silva"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm sm:text-xs"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                E-mail Google do Sócio
              </label>
              <input
                type="email"
                required
                maxLength={120}
                placeholder="socio@gmail.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm sm:text-xs"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">
                Função / Cargo
              </label>
              <select
                value={newTitle}
                onChange={(e) => {
                  setNewTitle(e.target.value);
                  setNewRole(e.target.value === 'Sócio Administrador' ? 'admin' : 'partner');
                }}
                className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 text-sm sm:text-xs"
              >
                <option value="Sócio Operacional">Sócio Operacional</option>
                <option value="Sócio Comercial">Sócio Comercial</option>
                <option value="Sócio Diretor">Sócio Diretor</option>
                <option value="Sócio Administrador">Sócio Administrador</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={partnerSaving}
                className="w-full min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-stone-900 dark:bg-stone-100 hover:bg-stone-800 dark:hover:bg-white text-stone-50 dark:text-stone-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {partnerSaving ? 'Salvando...' : 'Autorizar'}
              </button>
            </div>
            {partnerFeedback && (
              <p
                className={`sm:col-span-12 text-xs font-medium ${
                  partnerFeedback.type === 'error'
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {partnerFeedback.text}
              </p>
            )}
          </form>
        )}
      </div>

      {/* Audit Log Filters & Cards (Mobile) + Table (Desktop) */}
      <div className="bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-stone-200 dark:border-stone-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
              Histórico Completo de Movimentações
            </h3>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Exibindo {filteredMovements.length} de {movements.length} operações auditadas
            </p>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
            <select
              value={filterPartner}
              onChange={(e) => setFilterPartner(e.target.value)}
              aria-label="Filtrar por sócio"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 text-sm sm:text-xs"
            >
              <option value="all">Todos os Sócios</option>
              {uniqueMovementPerformers.map(([email, name]) => (
                <option key={email} value={email}>
                  {name} ({email})
                </option>
              ))}
            </select>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              aria-label="Filtrar por tipo de operação"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 text-sm sm:text-xs"
            >
              <option value="all">Todas as Operações</option>
              {(Object.keys(MOVEMENT_TYPE_LABELS) as MovementType[]).map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>

            <select
              value={filterProduct}
              onChange={(e) => setFilterProduct(e.target.value)}
              aria-label="Filtrar por corte"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200 text-sm sm:text-xs"
            >
              <option value="all">Todos os Cortes</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredMovements.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500 dark:text-stone-400">
            Nenhuma movimentação encontrada para os filtros selecionados.
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-stone-100 dark:divide-stone-800">
              {filteredMovements.map((m) => {
                const unit = productUnitMap.get(m.productId);
                const dateLabel = m.createdAt?.toDate
                  ? m.createdAt.toDate().toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : 'Agora';

                return (
                  <div key={m.id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-stone-900 dark:text-stone-100 break-words leading-snug">
                          {m.productName}
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400">
                          {MOVEMENT_TYPE_LABELS[m.type]} · <span className="font-mono-tabular">{dateLabel}</span>
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-mono-tabular text-sm font-bold ${
                            m.quantityDeltaKg > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {m.quantityDeltaKg > 0 ? '+' : ''}
                          {formatQuantityByUnit(m.quantityDeltaKg, unit)}
                        </span>
                        <p className="font-mono-tabular text-[11px] text-stone-500 dark:text-stone-400">
                          {formatQuantityByUnit(m.previousStockKg, unit)} → {formatQuantityByUnit(m.newStockKg, unit)}
                        </p>
                      </div>
                    </div>

                    <p className="text-stone-600 dark:text-stone-300 break-words">{m.reason}</p>

                    <div className="pt-1.5 border-t border-stone-100 dark:border-stone-800/70 flex flex-wrap items-center justify-between gap-1 text-[11px] text-stone-500 dark:text-stone-400">
                      <span className="font-medium text-stone-700 dark:text-stone-200">
                        Por {m.performedByName}
                      </span>
                      <span className="font-mono-tabular break-all max-w-full">{m.performedByEmail}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 dark:bg-stone-950/60 text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-stone-800">
                  <tr>
                    <th className="py-3 px-4 font-medium">Data / Hora</th>
                    <th className="py-3 px-4 font-medium">Sócio Responsável</th>
                    <th className="py-3 px-4 font-medium">Operação</th>
                    <th className="py-3 px-4 font-medium">Corte</th>
                    <th className="py-3 px-4 font-medium text-right">Variação</th>
                    <th className="py-3 px-4 font-medium text-right">Saldo (Antes → Depois)</th>
                    <th className="py-3 px-4 font-medium">Motivo / Referência</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {filteredMovements.map((m) => {
                    const unit = productUnitMap.get(m.productId);
                    const dateLabel = m.createdAt?.toDate
                      ? m.createdAt.toDate().toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'Agora';

                    return (
                      <tr
                        key={m.id}
                        className="hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-mono-tabular text-stone-500 dark:text-stone-400 whitespace-nowrap">
                          {dateLabel}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-stone-900 dark:text-stone-100">
                            {m.performedByName}
                          </p>
                          <p className="text-[11px] text-stone-400">{m.performedByEmail}</p>
                        </td>
                        <td className="py-3 px-4 font-medium text-stone-700 dark:text-stone-200">
                          {MOVEMENT_TYPE_LABELS[m.type]}
                        </td>
                        <td className="py-3 px-4 font-medium text-stone-900 dark:text-stone-100">
                          {m.productName}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono-tabular font-semibold ${
                            m.quantityDeltaKg > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {m.quantityDeltaKg > 0 ? '+' : ''}
                          {formatQuantityByUnit(m.quantityDeltaKg, unit)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatQuantityByUnit(m.previousStockKg, unit)} → {formatQuantityByUnit(m.newStockKg, unit)}
                        </td>
                        <td className="py-3 px-4 text-stone-600 dark:text-stone-300 max-w-xs truncate">
                          {m.reason}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
