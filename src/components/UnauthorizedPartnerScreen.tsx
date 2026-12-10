import { useState } from 'react';
import { Check, Copy, LogOut, ShieldAlert } from 'lucide-react';
import { BRAND_LOGO_URL } from '../constants/catalogDefaults';
import { ResilientImage } from './ResilientImage';

interface UnauthorizedPartnerScreenProps {
  email: string;
  displayName: string;
  onLogout: () => Promise<void>;
}

export function UnauthorizedPartnerScreen({
  email,
  displayName,
  onLogout,
}: UnauthorizedPartnerScreenProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0D0C0B] text-stone-100 flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-lg w-full bg-[#151311] border border-stone-800 rounded-2xl p-5 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <ResilientImage
            src={BRAND_LOGO_URL}
            alt="JER PRIME CARNES"
            isLogo
            className="h-10 w-auto object-contain rounded"
            containerClassName="h-10"
          />
          <div className="min-w-0">
            <p className="font-display text-lg sm:text-xl font-bold text-stone-50 break-words">
              JER PRIME CARNES
            </p>
            <p className="text-xs text-stone-400">Verificação de Acesso dos Sócios</p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-800/50 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1.5 text-sm min-w-0">
            <p className="font-semibold text-stone-100">
              Conta ainda não vinculada ao quadro de sócios
            </p>
            <p className="text-stone-300 leading-relaxed">
              Você entrou como <span className="font-medium text-stone-100">{displayName}</span> (
              <span className="font-mono-tabular text-xs text-amber-300 break-all">{email}</span>). Peça ao sócio administrador para liberar este e-mail na aba <strong className="text-stone-100">Auditoria de Movimentações</strong>.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] py-2.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-100 text-xs font-medium transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'E-mail copiado' : 'Copiar meu e-mail'}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] py-2.5 rounded-lg border border-stone-700 hover:border-stone-500 text-stone-200 text-xs font-medium transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Voltar para a Vitrine
          </button>
        </div>
      </div>
    </div>
  );
}
