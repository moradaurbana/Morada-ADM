import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ShieldAlert, LogOut, RefreshCw } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import Layout from './components/Layout';
import Login from './Login';

import Dashboard from './pages/Dashboard';
import Proprietarios from './pages/Proprietarios';
import Inquilinos from './pages/Inquilinos';
import Imoveis from './pages/Imoveis';
import Contratos from './pages/Contratos';
import Financeiro from './pages/Financeiro';
import Relatorios from './pages/Relatorios';
import Manutencao from './pages/Manutencao';
import GestaoManutencoes from './pages/GestaoManutencoes';
import Alertas from './pages/Alertas';
import RotinaFinanceira from './pages/RotinaFinanceira';
import Intermediacoes from './pages/Intermediacoes';
import Usuarios from './pages/Usuarios';
import Onboarding from './pages/Onboarding';
import PublicOnboarding from './pages/PublicOnboarding';
import { findOnboardingRouteByPathname } from './types/onboarding';

const AccessBlockedScreen = () => {
  const { user, accessStatus, accessMessage, logout, refreshProfile } = useAuth();

  const titles: Record<string, string> = {
    inactive: 'Conta desativada',
    pending: 'Acesso pendente',
    missing_profile: 'Acesso não liberado',
    error: 'Erro ao validar acesso',
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f5f5f5] p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8 text-center">
        <div className="w-14 h-14 bg-amber-50 border border-amber-200 rounded-2xl flex items-center justify-center text-amber-600 mx-auto mb-5">
          <ShieldAlert size={28} />
        </div>
        <h1 className="text-xl font-bold text-[#1E2732] mb-2">
          {titles[accessStatus] || 'Acesso restrito'}
        </h1>
        <p className="text-sm text-gray-600 mb-2">
          {accessMessage || 'Sua conta não possui permissão ativa para acessar o sistema.'}
        </p>
        {user?.email && (
          <p className="text-xs text-gray-400 mb-6 break-all">{user.email}</p>
        )}
        <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
          <button
            type="button"
            onClick={() => void refreshProfile()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-gray-200 text-sm font-medium text-[#1E2732] hover:bg-gray-50 transition-colors"
          >
            <RefreshCw size={16} />
            Verificar novamente
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1E2732] text-sm font-medium text-white hover:bg-gray-800 transition-colors"
          >
            <LogOut size={16} />
            Sair
          </button>
        </div>
      </div>
    </div>
  );
};

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading, canRead } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f5f5f5]">
        Carregando...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!canRead) {
    return <AccessBlockedScreen />;
  }

  return <>{children}</>;
};

const AdminRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAdmin } = useAuth();
  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
};

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f5f5f5]">
        Carregando...
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Dashboard />} />
        <Route path="imoveis" element={<Imoveis />} />
        <Route path="proprietarios" element={<Proprietarios />} />
        <Route path="inquilinos" element={<Inquilinos />} />
        <Route path="contratos" element={<Contratos />} />
        <Route path="financeiro" element={<Financeiro />} />
        <Route path="rotina-financeira" element={<RotinaFinanceira />} />
        <Route path="relatorios" element={<Relatorios />} />
        <Route path="manutencao" element={<Manutencao />} />
        <Route path="gestao-manutencoes" element={<GestaoManutencoes />} />
        <Route path="alertas" element={<Alertas />} />
        <Route path="intermediacoes" element={<Intermediacoes />} />
        <Route path="onboarding" element={<Onboarding />} />
        <Route
          path="usuarios"
          element={
            <AdminRoute>
              <Usuarios />
            </AdminRoute>
          }
        />
      </Route>
    </Routes>
  );
}

const PublicSubdomainFallback = () => (
  <div className="min-h-screen flex items-center justify-center bg-[#F4F4F9] p-6">
    <div className="max-w-md w-full bg-white rounded-2xl border border-[#D3D7DE] p-8 text-center">
      <h1 className="text-xl font-semibold text-[#1E2732] mb-2">
        Morada Urbana Consultoria Imobiliária
      </h1>
      <p className="text-sm text-[#7B8491] leading-relaxed">
        Utilize o link pessoal enviado pela nossa equipe via WhatsApp para acessar sua ficha cadastral.
      </p>
    </div>
  </div>
);

export default function App() {
  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const hostname = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';
  const publicOnboardingRoute = findOnboardingRouteByPathname(pathname);

  if (publicOnboardingRoute) {
    return (
      <ErrorBoundary>
        <PublicOnboarding route={publicOnboardingRoute} />
      </ErrorBoundary>
    );
  }

  if (hostname === 'cadastro.moradaurbana.com.br') {
    return (
      <ErrorBoundary>
        <PublicSubdomainFallback />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <HashRouter>
          <AppRoutes />
        </HashRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
