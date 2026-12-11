import { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Boxes,
  FileSpreadsheet,
  History,
  LogOut,
  Moon,
  Sun,
  Users,
  Zap,
} from 'lucide-react';
import { BRAND_LOGO_URL } from '../../constants/catalogDefaults';
import { useOrderPushAlerts } from '../../hooks/useOrderPushAlerts';
import type { ActivePartnerActor } from '../../services/firestoreService';
import type {
  Customer,
  CustomerFeedback,
  DashboardTab,
  Partner,
  Product,
  Sale,
  StockMovement,
  StockNotification,
  StoreOrder,
} from '../../types';
import { PWAInstallButton } from '../PWAInstallButton';
import { ResilientImage } from '../ResilientImage';
import { AuditAndPartnersView } from './AuditAndPartnersView';
import { CustomersView } from './CustomersView';
import { FinancialDashboardView } from './FinancialDashboardView';
import { InventoryView } from './InventoryView';
import { MonthlyReportsView } from './MonthlyReportsView';
import { NotificationsPanel } from './NotificationsPanel';
import { QuickExitAndSalesView } from './QuickExitAndSalesView';

interface DashboardLayoutProps {
  actor: ActivePartnerActor;
  isAdmin: boolean;
  products: Product[];
  customers: Customer[];
  sales: Sale[];
  movements: StockMovement[];
  notifications: StockNotification[];
  partners: Partner[];
  feedbacks: CustomerFeedback[];
  orders: StoreOrder[];
  dataLoading: boolean;
  onInitializeBase: () => Promise<void>;
  onLogout: () => Promise<void>;
}

const NAV_ITEMS: {
  id: DashboardTab;
  label: string;
  mobileLabel: string;
  icon: typeof BarChart3;
}[] = [
  { id: 'dashboard', label: 'Financeiro', mobileLabel: 'Financeiro', icon: BarChart3 },
  { id: 'quick-exit', label: 'Vendas & Encomendas', mobileLabel: 'Vendas', icon: Zap },
  { id: 'inventory', label: 'Estoque & Cortes', mobileLabel: 'Estoque', icon: Boxes },
  { id: 'reports', label: 'Relatórios Mensais', mobileLabel: 'Relatórios', icon: FileSpreadsheet },
  { id: 'customers', label: 'Clientes', mobileLabel: 'Clientes', icon: Users },
  {
    id: 'audit',
    label: 'Auditoria de Movimentações',
    mobileLabel: 'Auditoria',
    icon: History,
  },
];

export function DashboardLayout({
  actor,
  isAdmin,
  products,
  customers,
  sales,
  movements,
  notifications,
  partners,
  feedbacks,
  orders,
  dataLoading,
  onInitializeBase,
  onLogout,
}: DashboardLayoutProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('dashboard');
  const [salesSubTabRequest, setSalesSubTabRequest] = useState<'orders' | 'direct-sale' | undefined>(
    undefined
  );
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    return () => {
      root.classList.remove('dark');
    };
  }, [darkMode]);

  const unreadAlertsCount = notifications.filter((n) => n.status === 'unread').length;
  const pendingFeedbacksCount = feedbacks.filter((f) => f.status === 'pending').length;
  const pendingOrdersCount = orders.filter(
    (o) => o.status === 'pending' || o.status === 'reserved'
  ).length;
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab);
  const { alertsEnabled, permission, notificationsSupported, toggleAlerts } =
    useOrderPushAlerts(orders, dataLoading);

  const handleSelectTab = (tab: DashboardTab) => {
    setSalesSubTabRequest(undefined);
    setActiveTab(tab);
  };

  return (
    <div className="min-h-[100dvh] bg-[#FAF9F7] dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#141210] text-stone-100 border-r border-stone-800 no-print">
        <div className="px-5 py-5 border-b border-stone-800/80 flex items-center gap-3">
          <ResilientImage
            src={BRAND_LOGO_URL}
            alt="JER PRIME CARNES"
            isLogo
            className="h-9 w-auto object-contain rounded"
            containerClassName="h-9"
          />
          <div className="min-w-0">
            <p className="font-display text-base font-bold text-stone-50 truncate">
              JER PRIME CARNES
            </p>
            <p className="text-[11px] text-stone-400 truncate">Gestão dos Sócios</p>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-red-800 text-stone-50'
                    : 'text-stone-300 hover:text-stone-50 hover:bg-stone-800/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate flex-1 text-left">{item.label}</span>
                {item.id === 'quick-exit' && pendingOrdersCount > 0 && (
                  <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-emerald-500 text-stone-950 text-[10px] font-bold leading-none">
                    {pendingOrdersCount}
                  </span>
                )}
                {item.id === 'customers' && pendingFeedbacksCount > 0 && (
                  <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-amber-500 text-stone-950 text-[10px] font-bold leading-none">
                    {pendingFeedbacksCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-stone-800/80 space-y-2.5">
          <div className="text-xs">
            <p className="font-semibold text-stone-100 truncate">{actor.name}</p>
            <p className="text-[11px] text-stone-400 truncate">{actor.email}</p>
          </div>
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={onLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-stone-700 hover:bg-stone-800 text-stone-200 text-xs font-medium transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair da Conta
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-stone-900/95 backdrop-blur-md border-b border-stone-200 dark:border-stone-800 px-3 sm:px-8 py-2 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <ResilientImage
              src={BRAND_LOGO_URL}
              alt="JER PRIME CARNES"
              isLogo
              className="lg:hidden h-7 w-7 object-cover rounded-full shrink-0"
              containerClassName="lg:hidden h-7 w-7 rounded-full overflow-hidden shrink-0"
            />
            <div className="flex items-center gap-1.5 sm:gap-2 text-xs text-stone-500 dark:text-stone-400 min-w-0">
              <span className="font-semibold text-stone-900 dark:text-stone-100 whitespace-nowrap shrink-0">
                <span className="sm:hidden">JER PRIME</span>
                <span className="hidden sm:inline">JER PRIME CARNES</span>
              </span>
              <span aria-hidden="true" className="shrink-0">/</span>
              <span className="sm:hidden font-medium text-stone-700 dark:text-stone-200 whitespace-nowrap">
                {activeNav?.mobileLabel}
              </span>
              <span className="hidden sm:inline truncate">{activeNav?.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <PWAInstallButton variant="header" />

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:p-2 flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setNotificationsOpen(true)}
              aria-label="Notificações de estoque mínimo"
              className="relative inline-flex items-center justify-center gap-1.5 sm:gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 px-2.5 sm:px-3 sm:py-2 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Alertas</span>
              {unreadAlertsCount > 0 && (
                <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-red-700 text-white text-[10px] font-bold leading-none">
                  {unreadAlertsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onLogout}
              aria-label={`Sair da conta (${actor.name})`}
              title={`Sair (${actor.name})`}
              className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-3.5 py-4 pb-28 sm:p-8 sm:pb-28 lg:pb-8 max-w-7xl w-full mx-auto min-w-0">
          {dataLoading && products.length === 0 ? (
            <div className="space-y-4">
              <div className="h-8 w-64 bg-stone-200 dark:bg-stone-800 rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-stone-200 dark:bg-stone-800 rounded-xl animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <FinancialDashboardView
                  products={products}
                  sales={sales}
                  orders={orders}
                  movements={movements}
                  notifications={notifications}
                  pendingOrdersCount={pendingOrdersCount}
                  issuedBy={actor.name}
                  onNavigate={handleSelectTab}
                  onOpenPendingOrders={() => {
                    setSalesSubTabRequest('orders');
                    setActiveTab('quick-exit');
                  }}
                  onInitializeBase={onInitializeBase}
                  onOpenNotifications={() => setNotificationsOpen(true)}
                />
              )}

              {activeTab === 'quick-exit' && (
                <QuickExitAndSalesView
                  products={products}
                  customers={customers}
                  sales={sales}
                  orders={orders}
                  notifications={notifications}
                  initialSubTab={salesSubTabRequest}
                  actor={actor}
                />
              )}

              {activeTab === 'inventory' && (
                <InventoryView
                  products={products}
                  notifications={notifications}
                  actor={actor}
                  onInitializeBase={onInitializeBase}
                />
              )}

              {activeTab === 'reports' && (
                <MonthlyReportsView
                  products={products}
                  sales={sales}
                  issuedBy={actor.name}
                />
              )}

              {activeTab === 'customers' && (
                <CustomersView
                  customers={customers}
                  sales={sales}
                  products={products}
                  feedbacks={feedbacks}
                  partners={partners}
                  isAdmin={isAdmin}
                  actor={actor}
                />
              )}

              {activeTab === 'audit' && (
                <AuditAndPartnersView
                  movements={movements}
                  products={products}
                  partners={partners}
                  isAdmin={isAdmin}
                  currentUid={actor.uid}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Icon Navigation */}
      <nav
        aria-label="Navegação inferior do painel"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#141210]/95 backdrop-blur-md border-t border-stone-800 px-1 pt-1 pb-[calc(0.375rem+env(safe-area-inset-bottom))] grid grid-cols-6 gap-0 no-print"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[54px] rounded-xl px-0.5 transition-colors cursor-pointer min-w-0 ${
                isActive
                  ? 'bg-red-900/35 text-white'
                  : 'text-stone-400 hover:text-stone-200'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-2.5 h-0.5 rounded-full bg-red-500"
                />
              )}
              <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-red-400' : ''}`} />
              <span className="text-[9.5px] min-[390px]:text-[10px] font-medium leading-tight tracking-tight text-center">
                {item.mobileLabel}
              </span>
              {item.id === 'quick-exit' && pendingOrdersCount > 0 && (
                <span className="font-mono-tabular absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-emerald-500 text-stone-950 text-[9px] font-bold flex items-center justify-center leading-none">
                  {pendingOrdersCount}
                </span>
              )}
              {item.id === 'customers' && pendingFeedbacksCount > 0 && (
                <span className="font-mono-tabular absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-stone-950 text-[9px] font-bold flex items-center justify-center leading-none">
                  {pendingFeedbacksCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <NotificationsPanel
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        notifications={notifications}
        products={products}
        actor={actor}
        onGoToInventory={handleSelectTab}
        orderAlerts={{
          enabled: alertsEnabled,
          permission,
          supported: notificationsSupported,
          onToggle: toggleAlerts,
        }}
      />
    </div>
  );
}
