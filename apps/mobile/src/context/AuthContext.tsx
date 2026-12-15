import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { clearMediaToken, loadMediaToken } from '../utils/resolveMediaUrl';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearListCache } from '../lib/offlineListCache';
import { unregisterPushTokenFromServer } from '../notifications/pushRegistration';
import { User } from '../types';
import { buildApiUrl } from '../config/api';
import { refreshAuthToken, setUnauthorizedHandler } from '../services/api';
import { pararAudio } from '../chat/tocador';
import { serializeLoginIdentifier } from '../lib/cpf';
import {
  authenticateWithBiometrics,
  disableBiometricLogin,
  enableBiometricLogin,
  getBiometricCapability,
  getStoredCredentials,
  isBiometricEnabled,
  saveBiometricCredentials,
  type BiometricCapability,
} from '../services/biometricAuth';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  login: (identifier: string, password: string, rememberMe?: boolean) => Promise<void>;
  loginWithBiometrics: () => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: User) => Promise<void>;
  loading: boolean;
  biometric: BiometricCapability & { enabled: boolean };
  refreshBiometric: () => Promise<void>;
  enableBiometrics: (identifier: string, password: string) => Promise<void>;
  disableBiometrics: () => Promise<void>;
}

/** Primeiro nome de quem entrou por último neste aparelho (sobrevive ao logout). */
export const LAST_FIRST_NAME_KEY = 'lastUserFirstName';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

const storage = {
  getItem: async (key: string) => {
    if (Platform.OS === 'web') {
      return Promise.resolve(localStorage.getItem(key));
    }
    return AsyncStorage.getItem(key);
  },
  setItem: async (key: string, value: string) => {
    if (Platform.OS === 'web') {
      localStorage.setItem(key, value);
      return Promise.resolve();
    }
    return AsyncStorage.setItem(key, value);
  },
  removeItem: async (key: string) => {
    if (Platform.OS === 'web') {
      localStorage.removeItem(key);
      return Promise.resolve();
    }
    return AsyncStorage.removeItem(key);
  },
};

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [biometric, setBiometric] = useState<BiometricCapability & { enabled: boolean }>({
    available: false,
    enrolled: false,
    label: 'biometria',
    enabled: false,
  });

  const refreshBiometric = useCallback(async () => {
    const cap = await getBiometricCapability();
    const enabled = await isBiometricEnabled();
    setBiometric({ ...cap, enabled });
  }, []);

  useEffect(() => {
    void loadStoredAuth();
    // Quando o api.ts detecta token expirado/refresh falho, precisa limpar o `user`
    // em memória — senão a UI segue achando que está autenticado com storage vazio.
    setUnauthorizedHandler(() => setUser(null));
    return () => setUnauthorizedHandler(null);
  }, []);

  // Chave temporária dos anexos protegidos: pedida ao entrar, descartada ao sair.
  useEffect(() => {
    if (user?.id) void loadMediaToken();
    else clearMediaToken();
  }, [user?.id]);

  // Guarda só o primeiro nome pra saudação da tela de login (o `user` é apagado no logout).
  useEffect(() => {
    const first = String(user?.name || '').trim().split(/\s+/)[0];
    if (first) void storage.setItem(LAST_FIRST_NAME_KEY, first).catch(() => {});
  }, [user?.name]);

  const hydrateUserFromStorage = async () => {
    const token = await storage.getItem('token');
    const userData = await storage.getItem('user');
    if (!token || !userData) return false;
    setUser(JSON.parse(userData));
    return true;
  };

  /**
   * Confere com o servidor se o token guardado ainda vale, antes de abrir o app logado.
   * Vencido: tenta renovar em silêncio; se não der, a sessão é apagada e o app abre direto no
   * login (antes ele entrava, as telas davam erro e só então voltava para o login com aviso).
   * Sem internet ou servidor fora do ar, confia no token: o app funciona offline.
   */
  const conferirSessao = async (): Promise<boolean> => {
    const token = await storage.getItem('token');
    if (!token) return false;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(buildApiUrl('/api/auth/me'), {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        const json = await res.json().catch(() => null);
        const fresh = (json?.data ?? json) as User | null;
        if (fresh?.id) await storage.setItem('user', JSON.stringify(fresh));
        return true;
      }
      if (res.status !== 401 && res.status !== 403) return true;
    } catch {
      return true;
    }
    return Boolean(await refreshAuthToken());
  };

  const loadStoredAuth = async () => {
    try {
      const cap = await getBiometricCapability();
      const enabled = await isBiometricEnabled();
      setBiometric({ ...cap, enabled });

      const remembered = await storage.getItem('rememberMe');
      if (remembered === '0') {
        // Usuário desmarcou "Lembrar-me" — não restaura a sessão salva ao reabrir o app.
        // Mantém a preferência salva (não apaga 'rememberMe') pra que o fallback de
        // login biométrico, mais abaixo, saiba respeitar essa escolha em vez de
        // presumir rememberMe=true.
        await storage.removeItem('token');
        await storage.removeItem('user');
      } else {
        const token = await storage.getItem('token');
        const userData = await storage.getItem('user');
        if (token && userData && !enabled && (await conferirSessao())) {
          const atual = await storage.getItem('user');
          if (atual) setUser(JSON.parse(atual));
        }
      }
    } catch (error) {
      console.error('Erro ao carregar dados de autenticação:', error);
    } finally {
      setLoading(false);
    }

  };

  const persistSession = async (userData: User, token: string) => {
    await storage.setItem('token', token);
    await storage.setItem('user', JSON.stringify(userData));
    setUser(userData);
  };

  const login = async (identifier: string, password: string, rememberMe: boolean = true) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(buildApiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: serializeLoginIdentifier(identifier),
          password,
          source: 'mobile',
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Erro ao fazer login');
      }

      const data = await response.json();
      if (!data.success) throw new Error('Erro ao fazer login');
      const { user: userData, token } = data.data;
      await persistSession(userData, token);
      await storage.setItem('rememberMe', rememberMe ? '1' : '0');

      // Só atualiza as credenciais guardadas — não pede Face ID de novo.
      if (await isBiometricEnabled()) {
        try {
          await saveBiometricCredentials(identifier, password);
        } catch {
          /* sessão já aberta */
        }
      }
    } catch (error: any) {
      if (error.name === 'AbortError') {
        throw new Error('Timeout: Servidor não respondeu em 10 segundos');
      }
      throw error;
    }
  };

  const loginWithBiometrics = async () => {
    const cap = await getBiometricCapability();
    if (!cap.available) {
      throw new Error(`Cadastre ${cap.label} neste aparelho para entrar.`);
    }
    // Lê as credenciais do cofre enquanto o Face ID é confirmado (só são usadas depois do sucesso).
    const credsPromise = getStoredCredentials();
    await authenticateWithBiometrics(`Entre com ${cap.label}`);

    // Sessão vencida: cai para o login com as credenciais guardadas, sem abrir o app antes.
    if ((await conferirSessao()) && (await hydrateUserFromStorage())) return;

    const creds = await credsPromise;
    if (!creds) {
      throw new Error('Entre com e-mail/CPF e senha no primeiro acesso.');
    }
    // Respeita a preferência de "Lembrar-me" salva anteriormente — sem isso o fallback
    // sempre persistia a sessão (default rememberMe=true), revertendo silenciosamente
    // uma escolha de "não lembrar" que o usuário tinha feito no último login manual.
    const remembered = await storage.getItem('rememberMe');
    await login(creds.identifier, creds.password, remembered !== '0');
  };

  const enableBiometrics = async (identifier: string, password: string) => {
    await enableBiometricLogin(identifier, password);
    await refreshBiometric();
  };

  const disableBiometrics = async () => {
    await disableBiometricLogin();
    await refreshBiometric();
  };

  const logout = async () => {
    // O áudio do chat segue tocando fora da conversa: ao sair da conta, para (a barra dele some junto).
    pararAudio();
    const avisarServidor = async () => {
      // Antes de apagar a sessão: este aparelho para de receber push da conta que está saindo.
      await unregisterPushTokenFromServer();
      const token = await storage.getItem('token');
      if (token) {
        await fetch(buildApiUrl('/api/auth/logout'), {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    };
    try {
      // Sair não pode depender do servidor: sem resposta em poucos segundos, sai assim mesmo.
      await Promise.race([avisarServidor(), new Promise<void>((resolve) => setTimeout(resolve, 3000))]);
    } catch (error) {
      console.error('Erro ao fazer logout:', error);
    } finally {
      await storage.removeItem('token');
      await storage.removeItem('user');
      await storage.removeItem('rememberMe');
      // Listas em cache são de quem saiu: não podem aparecer pra próxima pessoa.
      await clearListCache();
      setUser(null);
    }
  };

  const updateUser = async (next: User) => {
    setUser(next);
    await storage.setItem('user', JSON.stringify(next));
  };

  const value: AuthContextType = {
    user,
    isAuthenticated: !!user,
    login,
    loginWithBiometrics,
    logout,
    updateUser,
    loading,
    biometric,
    refreshBiometric,
    enableBiometrics,
    disableBiometrics,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
};
