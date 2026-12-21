import React, { useEffect, useRef } from 'react';
import { Outlet, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { 
  LayoutDashboard, 
  Users, 
  Home, 
  FileText, 
  DollarSign, 
  PieChart, 
  LogOut,
  Menu,
  X,
  Building2,
  Settings,
  Bell,
  Wrench,
  CalendarCheck,
  Briefcase,
  ShieldCheck,
  ClipboardCheck,
  ChevronDown,
} from 'lucide-react';
import { cn } from '../lib/utils';
import EvolutionStatusWidget from './EvolutionStatusWidget';
import NotificationsBell from './NotificationsBell';
import { syncBackendSchedulerFromFirestore, triggerAutoDailyAdminAlertsIfDue } from '../lib/operationalAlerts';

import { LOGOS } from '../constants/images';

export default function Layout() {
  const { user, logout, isAdmin, canOperate } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState(false);
  const [logoError, setLogoError] = React.useState(false);
  const location = useLocation();
  const [onboardingOpen, setOnboardingOpen] = React.useState(() =>
    location.pathname.startsWith('/onboarding')
  );
  const autoCheckTriggeredRef = useRef<string | null>(null);

  useEffect(() => {
    if (canOperate && user?.uid && autoCheckTriggeredRef.current !== user.uid) {
      autoCheckTriggeredRef.current = user.uid;
      void syncBackendSchedulerFromFirestore();
      void triggerAutoDailyAdminAlertsIfDue();
    }
  }, [canOperate, user?.uid]);

  useEffect(() => {
    if (location.pathname.startsWith('/onboarding')) {
      setOnboardingOpen(true);
    }
  }, [location.pathname]);

  const logoPath = LOGOS.logo;

  const navItems = [
    { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/imoveis', icon: Home, label: 'Imóveis' },
    { to: '/proprietarios', icon: Users, label: 'Proprietários' },
    { to: '/inquilinos', icon: Users, label: 'Inquilinos' },
    { to: '/contratos', icon: FileText, label: 'Contratos' },
    { to: '/financeiro', icon: DollarSign, label: 'Financeiro' },
    { to: '/rotina-financeira', icon: CalendarCheck, label: 'Rotina Financeira' },
    { to: '/gestao-manutencoes', icon: Wrench, label: 'Serviços / Reparos' },
    { to: '/alertas', icon: Bell, label: 'Gestão de Alertas' },
    { to: '/relatorios', icon: PieChart, label: 'Relatórios (IR)' },
    { to: '/intermediacoes', icon: Briefcase, label: 'Intermediações (Vendas)' },
    { to: '/manutencao', icon: Settings, label: 'Manutenção' },
    ...(isAdmin ? [{ to: '/usuarios', icon: ShieldCheck, label: 'Usuários' }] : []),
  ];

  const onboardingSubItems = [
    { to: '/onboarding?tab=links', tab: 'links', label: 'Links e Convites' },
    { to: '/onboarding?tab=pre-cadastros', tab: 'pre-cadastros', label: 'Pré-cadastros' },
    { to: '/onboarding?tab=checklist', tab: 'checklist', label: 'Checklist de Documentos' },
  ];

  const activeOnboardingTab = new URLSearchParams(location.search).get('tab') || 'links';
  const isOnboardingActive = location.pathname.startsWith('/onboarding');

  const currentNav = isOnboardingActive
    ? { label: 'Onboarding' }
    : navItems.find(item => item.to === location.pathname);

  return (
    <div className="min-h-screen bg-[#f5f5f5] flex">
      {/* Sidebar */}
      <aside className={cn(
        "fixed lg:static inset-y-0 left-0 z-40 w-64 bg-[#1E2732] text-white transition-transform duration-300 ease-in-out transform",
        isMobileMenuOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
      )}>
        <div className="h-full flex flex-col">
          <div className="p-6 flex items-center gap-4 border-b border-gray-700/50">
            <div className="h-12 w-12 flex-shrink-0 bg-white rounded-xl flex items-center justify-center overflow-hidden shadow-xl border border-white/10">
              {!logoError ? (
                <img 
                  src={logoPath} 
                  alt="Logo" 
                  className="h-full w-full object-contain p-1.5" 
                  onError={() => setLogoError(true)}
                />
              ) : (
                <Building2 className="h-7 w-7 text-orange-600" />
              )}
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-xl font-bold text-white tracking-tight leading-none">Morada</span>
              <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.3em] leading-none">Urbana</span>
            </div>
          </div>

          <nav className="flex-1 py-6 px-4 space-y-2 overflow-y-auto">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setIsMobileMenuOpen(false)}
                className={({ isActive }) => cn(
                  "flex items-center gap-3 px-4 py-3 rounded-lg transition-colors",
                  isActive 
                    ? "bg-[#F47B20] text-white" 
                    : "text-gray-300 hover:bg-gray-800 hover:text-white"
                )}
              >
                <item.icon size={20} />
                <span className="font-medium">{item.label}</span>
              </NavLink>
            ))}

            {/* Hub expansível: Onboarding */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setOnboardingOpen((prev) => !prev)}
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-4 py-3 rounded-lg transition-colors cursor-pointer",
                  isOnboardingActive
                    ? "bg-[#F47B20]/20 text-white"
                    : "text-gray-300 hover:bg-gray-800 hover:text-white"
                )}
                aria-expanded={onboardingOpen}
              >
                <span className="flex items-center gap-3">
                  <ClipboardCheck size={20} />
                  <span className="font-medium">Onboarding</span>
                </span>
                <ChevronDown
                  size={16}
                  className={cn(
                    "transition-transform duration-200",
                    onboardingOpen && "rotate-180"
                  )}
                />
              </button>

              {onboardingOpen && (
                <div className="mt-1 ml-4 pl-3 border-l border-gray-700/80 space-y-1">
                  {onboardingSubItems.map((sub) => {
                    const active = isOnboardingActive && activeOnboardingTab === sub.tab;
                    return (
                      <NavLink
                        key={sub.to}
                        to={sub.to}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className={cn(
                          "block px-3 py-2 rounded-lg text-xs font-medium transition-colors",
                          active
                            ? "bg-[#F47B20] text-white"
                            : "text-gray-400 hover:text-white hover:bg-gray-800"
                        )}
                      >
                        {sub.label}
                      </NavLink>
                    );
                  })}
                </div>
              )}
            </div>
          </nav>

          <div className="p-4 border-t border-gray-700">
            <div className="flex items-center gap-3 mb-4 px-4">
              <div className="w-10 h-10 rounded-full bg-gray-600 flex items-center justify-center overflow-hidden">
                {user?.photoURL ? (
                  <img src={user.photoURL} alt="Avatar" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <span className="text-sm font-bold">{user?.email?.charAt(0).toUpperCase()}</span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate">{user?.displayName || 'Usuário'}</p>
                <p className="text-xs text-gray-400 truncate">{user?.email}</p>
              </div>
            </div>
            <button 
              onClick={logout}
              className="w-full flex items-center gap-3 px-4 py-2 text-sm text-gray-300 hover:text-white hover:bg-gray-800 rounded-lg transition-colors"
            >
              <LogOut size={18} />
              Sair
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="bg-white border-b border-gray-200 px-4 lg:px-8 h-14 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button 
              type="button"
              className="lg:hidden p-1.5 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label="Abrir menu"
            >
              {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="flex items-center gap-2 text-xs text-gray-500 min-w-0">
              <span className="font-semibold text-[#1E2732] hidden sm:inline">Morada Urbana</span>
              <span className="text-gray-300 hidden sm:inline">/</span>
              <span className="font-medium text-gray-700 truncate">
                {currentNav?.label || 'Painel'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <NotificationsBell />
            <EvolutionStatusWidget variant="header" className="shrink-0" />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 lg:p-8 flex flex-col">
          <Outlet />
        </div>
      </main>

      {/* Mobile Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}
    </div>
  );
}
