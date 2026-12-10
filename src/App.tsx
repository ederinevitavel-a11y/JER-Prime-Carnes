import { motion, useReducedMotion } from 'motion/react';
import { DashboardLayout } from './components/dashboard/DashboardLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PublicStorefrontLogin } from './components/PublicStorefrontLogin';
import { ResilientImage } from './components/ResilientImage';
import { UnauthorizedPartnerScreen } from './components/UnauthorizedPartnerScreen';
import {
  BRAND_LOGO_URL,
  normalizePartnerDisplayName,
} from './constants/catalogDefaults';
import { useJerWorkspace } from './hooks/useJerWorkspace';

function JerPrimeApp() {
  const {
    authReady,
    user,
    authError,
    isSigningIn,
    checkingAccess,
    isPartner,
    isAdmin,
    actor,
    publicCatalog,
    products,
    customers,
    sales,
    movements,
    notifications,
    partners,
    feedbacks,
    orders,
    dataLoading,
    signInWithGoogle,
    logout,
    initializeBaseCatalog,
  } = useJerWorkspace();

  const shouldReduceMotion = useReducedMotion();

  if (!authReady || checkingAccess) {
    return (
      <div className="min-h-[100dvh] bg-[#0D0C0B] text-stone-200 flex items-center justify-center px-6">
        <div className="text-center flex flex-col items-center space-y-5">
          <div className="relative flex items-center justify-center w-44 h-44 sm:w-52 sm:h-52">
            <motion.div
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-stone-800 border-t-red-700 border-r-amber-500/60"
              animate={shouldReduceMotion ? undefined : { rotate: 360 }}
              transition={
                shouldReduceMotion
                  ? undefined
                  : { duration: 2.2, repeat: Infinity, ease: 'linear' }
              }
            />
            <motion.div
              className="relative z-10 flex items-center justify-center w-36 h-36 sm:w-44 sm:h-44 rounded-full overflow-hidden bg-stone-950 border border-stone-800/80 shadow-xl"
              animate={
                shouldReduceMotion
                  ? undefined
                  : { y: [0, -5, 0], scale: [1, 1.04, 1] }
              }
              transition={
                shouldReduceMotion
                  ? undefined
                  : { duration: 2.4, repeat: Infinity, ease: 'easeInOut' }
              }
            >
              <ResilientImage
                src={BRAND_LOGO_URL}
                alt="JER PRIME CARNES"
                isLogo
                className="w-full h-full object-cover rounded-full"
                containerClassName="w-full h-full rounded-full overflow-hidden"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_0_22px_rgba(13,12,11,0.55)]"
              />
            </motion.div>
          </div>

          <div className="space-y-2.5 flex flex-col items-center">
            <p className="font-display text-2xl sm:text-3xl font-semibold tracking-wide text-stone-50">
              JER PRIME CARNES
            </p>
            <div className="w-36 h-0.5 bg-stone-800 rounded-full overflow-hidden">
              <motion.div
                aria-hidden="true"
                className="h-full w-1/2 bg-gradient-to-r from-transparent via-red-700 to-amber-500/80"
                animate={
                  shouldReduceMotion ? undefined : { x: ['-100%', '220%'] }
                }
                transition={
                  shouldReduceMotion
                    ? undefined
                    : { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
                }
              />
            </div>
            <p className="text-xs text-stone-400">Carregando ambiente...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <PublicStorefrontLogin
        catalog={publicCatalog}
        onSignIn={signInWithGoogle}
        isSigningIn={isSigningIn}
        authError={authError}
      />
    );
  }

  if (!isPartner || !actor) {
    return (
      <UnauthorizedPartnerScreen
        email={user.email || ''}
        displayName={
          normalizePartnerDisplayName(user.displayName, user.email) || 'Usuário'
        }
        onLogout={logout}
      />
    );
  }

  return (
    <DashboardLayout
      actor={actor}
      isAdmin={isAdmin}
      products={products}
      customers={customers}
      sales={sales}
      movements={movements}
      notifications={notifications}
      partners={partners}
      feedbacks={feedbacks}
      orders={orders}
      dataLoading={dataLoading}
      onInitializeBase={initializeBaseCatalog}
      onLogout={logout}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <JerPrimeApp />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
