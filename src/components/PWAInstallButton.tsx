import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'sidebar' | 'storefront';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const canPromptOrGuide = isInstallable || isIOS;
  if (!canPromptOrGuide) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const label = isIOS ? 'Instalar no iPhone' : 'Instalar App';

  let buttonClassName =
    'inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-2.5 sm:px-3 sm:py-2 rounded-lg border border-red-800/40 dark:border-red-700/60 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0';

  if (variant === 'sidebar') {
    buttonClassName =
      'w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-red-800 hover:bg-red-700 text-stone-50 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap';
  } else if (variant === 'storefront') {
    buttonClassName =
      'w-full inline-flex items-center justify-center gap-2 px-5 min-h-[44px] py-2.5 rounded-lg border border-stone-700 hover:border-amber-500/70 bg-stone-900/80 hover:bg-stone-800 text-stone-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap';
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={label}
        title={label}
        className={buttonClassName}
      >
        {isIOS ? (
          <Smartphone className="w-4 h-4 shrink-0" />
        ) : (
          <Download className="w-4 h-4 shrink-0" />
        )}
        <span className={variant === 'header' ? 'hidden sm:inline' : ''}>{label}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 p-5 sm:p-6 shadow-2xl space-y-4 text-stone-900 dark:text-stone-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-red-800 dark:text-red-400">
                  Aplicativo no iPhone / iPad
                </p>
                <h3
                  id="ios-install-title"
                  className="text-base font-bold text-stone-900 dark:text-stone-50 mt-0.5 break-words"
                >
                  Instalar JER PRIME na Tela de Início
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Fechar instruções"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="space-y-3 text-xs sm:text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
              <li className="flex items-start gap-2.5">
                <span className="font-mono-tabular font-bold text-red-800 dark:text-red-400 shrink-0">
                  1.
                </span>
                <span>
                  Toque no botão{' '}
                  <strong className="inline-flex items-center gap-1 text-stone-900 dark:text-stone-100">
                    Compartilhar <Share className="w-3.5 h-3.5 inline" />
                  </strong>{' '}
                  na barra do Safari.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono-tabular font-bold text-red-800 dark:text-red-400 shrink-0">
                  2.
                </span>
                <span>
                  Role para baixo e toque em{' '}
                  <strong className="text-stone-900 dark:text-stone-100">
                    Adicionar à Tela de Início
                  </strong>
                  .
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="font-mono-tabular font-bold text-red-800 dark:text-red-400 shrink-0">
                  3.
                </span>
                <span>
                  Toque em <strong className="text-stone-900 dark:text-stone-100">Adicionar</strong>{' '}
                  para abrir o painel direto pelo ícone como um aplicativo nativo.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] py-2.5 rounded-lg bg-stone-900 dark:bg-stone-100 text-stone-50 dark:text-stone-950 text-xs font-semibold cursor-pointer"
            >
              Entendi
            </button>
          </div>
        </div>
      )}
    </>
  );
}
