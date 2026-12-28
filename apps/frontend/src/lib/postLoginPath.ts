export const EMPREITEIROS_PATH = '/ponto/empreiteiros';
/** Portal da Credenciada (POC 1.2, req 02): ambiente próprio, fora do menu do sistema. */
export const CREDENCIADA_PORTAL_PATH = '/portal-credenciada';

export function isCredenciadaUser(user?: { agent?: { agentType?: string | null } | null } | null): boolean {
  return user?.agent?.agentType === 'CREDENCIADA';
}

export function isLinkedEmpreiteiroUser(user?: {
  empreiteiro?: { id?: string | null } | null;
  employee?: { id?: string | null } | null;
} | null): boolean {
  return Boolean(user?.empreiteiro?.id);
}

export function isEmpreiteiroAllowedPath(pathname?: string | null): boolean {
  if (!pathname) return false;
  return pathname === EMPREITEIROS_PATH || pathname.startsWith(`${EMPREITEIROS_PATH}/`);
}

export const CONTROLADORIA_GENNESIS_PATH = '/ponto/metricas/controle-gennesis';

export function postLoginPath(user?: {
  empreiteiro?: { id?: string | null } | null;
  employee?: { id?: string | null } | null;
  agent?: { agentType?: string | null } | null;
  /** PIN da Controladoria exigido (TV da diretoria): abre direto na Controladoria Gennesis. */
  controladoriaTv?: boolean | null;
} | null): string {
  if (isCredenciadaUser(user)) return CREDENCIADA_PORTAL_PATH;
  if (user?.empreiteiro?.id) return EMPREITEIROS_PATH;
  // Login de empreiteiro só com acesso (ainda sem cadastro vinculado)
  if (user && !user.employee) return EMPREITEIROS_PATH;
  if (user?.controladoriaTv) return CONTROLADORIA_GENNESIS_PATH;
  return '/ponto/home';
}
