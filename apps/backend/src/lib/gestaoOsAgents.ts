import { prisma } from './prisma';
import type { GestaoOsAccessContext } from './gestaoOsAccess';

/**
 * Agentes da contratação (POC 1.2, req 02).
 * - GERENCIADORA: padrão (sem registro) — a equipe que opera o sistema.
 * - ADMINISTRACAO: fiscais do órgão; usam o mesmo sistema com perfil (req 05) e abrangência (req 06).
 * - CREDENCIADA: login ligado a uma empresa da Rede Credenciada; só enxerga o Portal da Credenciada.
 */
export type GestaoOsAgentType = 'GERENCIADORA' | 'ADMINISTRACAO' | 'CREDENCIADA';

export const AGENT_LABELS: Record<GestaoOsAgentType, string> = {
  GERENCIADORA: 'Gerenciadora',
  ADMINISTRACAO: 'Administração',
  CREDENCIADA: 'Credenciada',
};

export type UserAgentInfo = {
  agentType: GestaoOsAgentType;
  providerId: string | null;
  isActive: boolean;
};

const CACHE_MS = 15_000;
const cache = new Map<string, { at: number; value: UserAgentInfo | null }>();

export function invalidateUserAgentCache(userId?: string) {
  if (userId) cache.delete(userId);
  else cache.clear();
}

/** Registro de agente do usuário (null = Gerenciadora). Com cache curto: roda em toda requisição. */
export async function loadUserAgent(userId: string): Promise<UserAgentInfo | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value: UserAgentInfo | null = null;
  try {
    const row = await prisma.gestaoOsUserAgent.findUnique({
      where: { userId },
      select: { agentType: true, providerId: true, isActive: true },
    });
    if (row && (row.agentType === 'ADMINISTRACAO' || row.agentType === 'CREDENCIADA')) {
      value = {
        agentType: row.agentType,
        providerId: row.providerId,
        isActive: row.isActive,
      };
    }
  } catch {
    // Tabela ainda não criada (deploy em andamento): trata como Gerenciadora.
    value = null;
  }
  cache.set(userId, { at: Date.now(), value });
  return value;
}

/** Empresa da credenciada, se o usuário for credenciada ativa. */
export async function credenciadaProviderIdOf(userId: string): Promise<string | null> {
  const agent = await loadUserAgent(userId);
  return agent?.agentType === 'CREDENCIADA' && agent.providerId ? agent.providerId : null;
}

/**
 * Rotas da API que o login da credenciada pode chamar. Todo o resto é recusado no servidor
 * (separação entre os ambientes).
 */
const CREDENCIADA_ALLOWED_PREFIXES = [
  '/api/auth/',
  '/api/gestao-os-portal',
];

export function isCredenciadaAllowedApiPath(originalUrl: string): boolean {
  const path = (originalUrl || '').split('?')[0];
  return CREDENCIADA_ALLOWED_PREFIXES.some((prefix) => path === prefix.replace(/\/$/, '') || path.startsWith(prefix));
}

export const CREDENCIADA_BLOCKED_MESSAGE =
  'Acesso da credenciada: use o Portal da Credenciada. Esta área é de outro ambiente.';

/**
 * Contexto de OS para o portal: só é montado depois de conferir que a OS é da empresa.
 * Permite ver a OS e registrar andamento, anexos e mensagens; nada de gestão.
 */
export function credenciadaGestaoOsAccess(userId: string, providerId: string): GestaoOsAccessContext {
  return {
    userId,
    isAdmin: false,
    canAnalisar: false,
    canExecutar: false,
    canEncerrar: false,
    canCadastros: false,
    canMeusChamados: false,
    canViewAll: true,
    companyId: null,
    profile: null,
    memberships: [],
    scopeBuildingIds: null,
    executorProviderId: providerId,
  };
}
