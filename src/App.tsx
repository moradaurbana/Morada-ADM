import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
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

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-[#f5f5f5]">Carregando...</div>;
  }
  
  if (!user) {
    return <Navigate to="/login" />;
  }
  
  return <>{children}</>;
};

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-[#f5f5f5]">Carregando...</div>;
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" /> : <Login />} />
      <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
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
      </Route>
    </Routes>
  );
}

export default function App() {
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
