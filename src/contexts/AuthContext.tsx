import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { auth, db } from '../lib/firebase';
import { doc, getDoc } from 'firebase/firestore';

export type UserRole = 'admin' | 'operador' | 'leitor';
export type AccessStatus =
  | 'loading'
  | 'signed_out'
  | 'active'
  | 'inactive'
  | 'pending'
  | 'missing_profile'
  | 'error';

const BOOTSTRAP_ADMIN_EMAIL = 'jeferson.bernardes2024@gmail.com';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  role: UserRole | null;
  ativo: boolean;
  accessStatus: AccessStatus;
  accessMessage: string | null;
  isAdmin: boolean;
  canOperate: boolean;
  canRead: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  role: null,
  ativo: false,
  accessStatus: 'loading',
  accessMessage: null,
  isAdmin: false,
  canOperate: false,
  canRead: false,
  signIn: async () => {},
  requestPasswordReset: async () => {},
  logout: async () => {},
  refreshProfile: async () => {},
});

export const useAuth = () => useContext(AuthContext);

function mapFirebaseAuthError(error: any): string {
  const code = String(error?.code || '');
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha inválidos.';
    case 'auth/invalid-email':
      return 'Informe um endereço de e-mail válido.';
    case 'auth/user-disabled':
      return 'Esta conta foi desativada pelo administrador.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
    case 'auth/network-request-failed':
      return 'Falha de rede ao autenticar. Verifique sua conexão.';
    case 'auth/operation-not-allowed':
      return 'Login por e-mail/senha ainda não está habilitado no Firebase Auth.';
    default:
      return 'Não foi possível concluir a autenticação. Tente novamente.';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [role, setRole] = useState<UserRole | null>(null);
  const [ativo, setAtivo] = useState(false);
  const [accessStatus, setAccessStatus] = useState<AccessStatus>('loading');
  const [accessMessage, setAccessMessage] = useState<string | null>(null);

  const resetAccessState = useCallback((status: AccessStatus, message: string | null = null) => {
    setRole(null);
    setAtivo(false);
    setAccessStatus(status);
    setAccessMessage(message);
  }, []);

  const loadUserProfile = useCallback(
    async (currentUser: User) => {
      const normalizedEmail = (currentUser.email || '').trim().toLowerCase();
      const isBootstrapAdmin =
        normalizedEmail === BOOTSTRAP_ADMIN_EMAIL && currentUser.emailVerified === true;

      try {
        const userDocRef = doc(db, 'usuarios', currentUser.uid);
        const userDoc = await getDoc(userDocRef);

        if (!userDoc.exists()) {
          if (isBootstrapAdmin) {
            setRole('admin');
            setAtivo(true);
            setAccessStatus('active');
            setAccessMessage(null);
            return;
          }
          resetAccessState(
            'missing_profile',
            'Sua conta ainda não foi liberada por um administrador. Solicite o provisionamento do seu acesso.'
          );
          return;
        }

        const data = userDoc.data() || {};
        const docRole = data.role as string | undefined;
        const docStatus = String(data.status || '').toLowerCase();
        const isDisabled =
          data.ativo === false || docStatus === 'inativo' || docStatus === 'desativado';
        const isPending = docStatus === 'pendente' || docRole === 'pendente';

        if (isDisabled) {
          resetAccessState(
            'inactive',
            'Sua conta está inativa. Entre em contato com o administrador para reativar o acesso.'
          );
          return;
        }

        if (isPending) {
          resetAccessState(
            'pending',
            'Seu cadastro está pendente de aprovação por um administrador.'
          );
          return;
        }

        if (docRole !== 'admin' && docRole !== 'operador' && docRole !== 'leitor') {
          if (isBootstrapAdmin) {
            setRole('admin');
            setAtivo(true);
            setAccessStatus('active');
            setAccessMessage(null);
            return;
          }
          resetAccessState(
            'pending',
            'Sua conta ainda não possui uma permissão válida definida pelo administrador.'
          );
          return;
        }

        setRole(docRole);
        setAtivo(true);
        setAccessStatus('active');
        setAccessMessage(null);
      } catch (error) {
        console.error('Erro ao verificar perfil de acesso:', error);
        if (isBootstrapAdmin) {
          setRole('admin');
          setAtivo(true);
          setAccessStatus('active');
          setAccessMessage(null);
          return;
        }
        resetAccessState(
          'error',
          'Não foi possível validar sua permissão de acesso. Tente novamente ou contate o administrador.'
        );
      }
    },
    [resetAccessState]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        setLoading(true);
        await loadUserProfile(currentUser);
      } else {
        resetAccessState('signed_out', null);
      }
      setLoading(false);
    });

    return unsubscribe;
  }, [loadUserProfile, resetAccessState]);

  const signIn = async (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      throw new Error('Informe e-mail e senha para entrar.');
    }
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error));
    }
  };

  const requestPasswordReset = async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      throw new Error('Informe seu e-mail para receber o link de redefinição de senha.');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (error) {
      throw new Error(mapFirebaseAuthError(error));
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Erro ao encerrar sessão:', error);
    }
  };

  const refreshProfile = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    await loadUserProfile(auth.currentUser);
    setLoading(false);
  };

  const isAdmin = accessStatus === 'active' && role === 'admin';
  const canOperate = accessStatus === 'active' && (role === 'admin' || role === 'operador');
  const canRead =
    accessStatus === 'active' && (role === 'admin' || role === 'operador' || role === 'leitor');

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        role,
        ativo,
        accessStatus,
        accessMessage,
        isAdmin,
        canOperate,
        canRead,
        signIn,
        requestPasswordReset,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
