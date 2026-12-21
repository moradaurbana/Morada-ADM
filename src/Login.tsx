import React, { useState } from 'react';
import { useAuth } from './contexts/AuthContext';
import { LogIn, Mail, Lock, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';

function Login() {
  const { signIn, requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetSent(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await signIn(email, password);
      } else {
        await requestPasswordReset(email);
        setResetSent(
          'Se o e-mail estiver cadastrado, você receberá um link para redefinir sua senha.'
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Erro ao processar sua solicitação.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f5f5f5] p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-xl p-8">
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-[#F47B20] rounded-2xl flex items-center justify-center text-white font-bold text-3xl mx-auto mb-5">
            M
          </div>
          <h1 className="text-2xl font-bold text-[#1E2732] mb-1">Morada Urbana</h1>
          <p className="text-sm text-gray-500">
            {mode === 'login'
              ? 'Acesso restrito — Sistema de Administração de Locações'
              : 'Informe seu e-mail para redefinir a senha'}
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
            <AlertCircle size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {resetSent && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-700">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            <span>{resetSent}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-email" className="block text-xs font-semibold text-gray-700 mb-1.5">
              E-mail
            </label>
            <div className="relative">
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@empresa.com.br"
                className="w-full h-11 pl-10 pr-3 rounded-xl border border-gray-200 text-sm text-[#1E2732] outline-none focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15"
              />
            </div>
          </div>

          {mode === 'login' && (
            <div>
              <label htmlFor="login-password" className="block text-xs font-semibold text-gray-700 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full h-11 pl-10 pr-3 rounded-xl border border-gray-200 text-sm text-[#1E2732] outline-none focus:border-[#F47B20] focus:ring-2 focus:ring-[#F47B20]/15"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 flex items-center justify-center gap-2 bg-[#1E2732] text-white rounded-xl hover:bg-gray-800 disabled:opacity-60 transition-colors font-medium text-sm"
          >
            <LogIn size={18} />
            {submitting
              ? mode === 'login'
                ? 'Entrando...'
                : 'Enviando...'
              : mode === 'login'
              ? 'Entrar'
              : 'Enviar link de redefinição'}
          </button>
        </form>

        <div className="mt-5 text-center">
          {mode === 'login' ? (
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setError(null);
                setResetSent(null);
              }}
              className="text-xs font-medium text-gray-500 hover:text-[#F47B20] transition-colors"
            >
              Esqueci minha senha
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setResetSent(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-[#1E2732] transition-colors"
            >
              <ArrowLeft size={14} />
              Voltar para o login
            </button>
          )}
        </div>

        <p className="mt-6 text-center text-[11px] text-gray-400">
          Contas são criadas exclusivamente pelo administrador do sistema.
        </p>
      </div>
    </div>
  );
}

export default Login;
