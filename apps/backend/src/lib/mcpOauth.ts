import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ORCAMENTO_MODULE_KEY, PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { prisma } from './prisma';
import { loadUserAgent } from './gestaoOsAgents';

export const ACESSO_SEGUNDOS = 60 * 60;
export const RENOVACAO_SEGUNDOS = 30 * 24 * 60 * 60;
export const CODIGO_SEGUNDOS = 5 * 60;
export const ENVIO_SEGUNDOS = 10 * 60;

/** Endereço público do backend (fixo: não vem do cabeçalho do pedido). */
export function urlPublica(): string {
  const env = process.env.API_PUBLIC_URL?.trim();
  if (env) return env.replace(/\/+$/, '');
  if (process.env.RAILWAY_ENVIRONMENT || process.env.NODE_ENV === 'production') {
    return 'https://api.gennesisconecta.com.br';
  }
  return `http://localhost:${process.env.PORT || '5000'}`;
}

export const urlDoConector = () => `${urlPublica()}/mcp/orcamento`;

/** Chave própria: token do conector não vale como sessão do sistema, e vice-versa. */
function segredo(): string {
  const base = process.env.JWT_SECRET;
  if (!base) throw new Error('JWT_SECRET não configurado');
  return crypto.createHmac('sha256', base).update('mcp-orcamento').digest('hex');
}

/** Só a equipe com acesso à página de Orçamentos (ou administrador). Credenciada fica de fora. */
export async function usuarioAutorizado(userId: string): Promise<{ id: string; tokenVersion: number } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, tokenVersion: true, employee: { select: { position: true } } },
  });
  if (!user?.isActive) return null;
  const agent = await loadUserAgent(user.id);
  if (agent?.agentType === 'CREDENCIADA') return null;
  if ((user.employee?.position || '').toLowerCase() !== 'administrador') {
    const permission = await prisma.userPermission.findUnique({
      where: {
        userId_module_action: { userId: user.id, module: ORCAMENTO_MODULE_KEY, action: PERMISSION_ACCESS_ACTION },
      },
    });
    if (!permission?.allowed) return null;
  }
  return { id: user.id, tokenVersion: user.tokenVersion };
}

export function assinarAcesso(userId: string, tokenVersion: number): string {
  return jwt.sign({ tv: tokenVersion }, segredo(), {
    subject: userId,
    audience: urlDoConector(),
    expiresIn: ACESSO_SEGUNDOS,
  });
}

export async function usuarioDoAcesso(token: string): Promise<{ id: string } | null> {
  let claims: jwt.JwtPayload;
  try {
    claims = jwt.verify(token, segredo(), { audience: urlDoConector() }) as jwt.JwtPayload;
  } catch {
    return null;
  }
  const user = claims.sub ? await usuarioAutorizado(claims.sub) : null;
  return user && user.tokenVersion === claims.tv ? user : null;
}

/** Registro de cliente sem banco: o próprio client_id assinado guarda os endereços de retorno. */
export const assinarCliente = (redirectUris: string[]) => jwt.sign({ ru: redirectUris }, segredo());

export function retornosDoCliente(clientId: string): string[] | null {
  try {
    const claims = jwt.verify(clientId, segredo()) as jwt.JwtPayload;
    return Array.isArray(claims.ru) ? (claims.ru as string[]) : null;
  } catch {
    return null;
  }
}

/** Só o Claude: claude.ai / claude.com, ou o Claude Code na própria máquina. */
export function retornoPermitido(uri: string): boolean {
  if (uri === 'https://claude.ai/api/mcp/auth_callback' || uri === 'https://claude.com/api/mcp/auth_callback') {
    return true;
  }
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/callback$/.test(uri);
}

const hashDe = (valor: string) => crypto.createHash('sha256').update(valor).digest('hex');

export type TipoUso = 'codigo' | 'renovacao' | 'envio';

/** Cria um segredo de uso único; no banco fica só o hash. */
export async function criarUsoUnico(
  tipo: TipoUso,
  userId: string,
  dados: Record<string, unknown>,
  segundos: number,
): Promise<string> {
  const valor = crypto.randomBytes(32).toString('base64url');
  const expiraEm = new Date(Date.now() + segundos * 1000);
  await prisma.$executeRaw`DELETE FROM "mcp_oauth_uso" WHERE "expiraEm" < ${new Date()}`;
  await prisma.$executeRaw`
    INSERT INTO "mcp_oauth_uso" ("hash","tipo","userId","dados","expiraEm")
    VALUES (${hashDe(valor)}, ${tipo}, ${userId}, ${JSON.stringify(dados)}, ${expiraEm})
  `;
  return valor;
}

type Uso = { userId: string; dados: Record<string, any> };

const paraUso = (r?: { userId: string; dados: string }): Uso | null =>
  r ? { userId: r.userId, dados: JSON.parse(r.dados) } : null;

export async function verUsoUnico(tipo: TipoUso, valor: string): Promise<Uso | null> {
  const rows = await prisma.$queryRaw<Array<{ userId: string; dados: string }>>`
    SELECT "userId","dados" FROM "mcp_oauth_uso"
    WHERE "hash" = ${hashDe(valor)} AND "tipo" = ${tipo} AND "expiraEm" > ${new Date()}
  `;
  return paraUso(rows[0]);
}

/** Apaga e devolve: dois pedidos simultâneos não conseguem usar o mesmo segredo. */
export async function consumirUsoUnico(tipo: TipoUso, valor: string): Promise<Uso | null> {
  const rows = await prisma.$queryRaw<Array<{ userId: string; dados: string }>>`
    DELETE FROM "mcp_oauth_uso"
    WHERE "hash" = ${hashDe(valor)} AND "tipo" = ${tipo} AND "expiraEm" > ${new Date()}
    RETURNING "userId","dados"
  `;
  return paraUso(rows[0]);
}
