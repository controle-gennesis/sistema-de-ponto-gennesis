import http2 from 'http2';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma';

/**
 * Aviso de ligação do iPhone (VoIP push, direto pela Apple). Ele acorda o app mesmo fechado e o app
 * mostra a tela nativa de ligação. Precisa das variáveis APNS_KEY_ID, APNS_TEAM_ID e APNS_KEY_P8
 * (conteúdo do arquivo .p8); sem elas nada é enviado e a ligação segue só pelo aviso comum.
 */

const BUNDLE_ID = process.env.APNS_BUNDLE_ID || 'br.com.gennesis.conecta';
const HOST_PRODUCAO = 'https://api.push.apple.com';
const HOST_TESTE = 'https://api.sandbox.push.apple.com';
const TOKEN_RE = /^[0-9a-fA-F]{32,200}$/;

export function voipConfigurado(): boolean {
  return !!(process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID && process.env.APNS_KEY_P8);
}

export function isValidVoipToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_RE.test(token);
}

export async function registerVoipToken(userId: string, token: string) {
  await prisma.$executeRaw`
    INSERT INTO "push_voip_tokens" ("token", "userId", "updatedAt")
    VALUES (${token}, ${userId}, NOW())
    ON CONFLICT ("token") DO UPDATE SET "userId" = EXCLUDED."userId", "updatedAt" = NOW()
  `;
}

export async function removeVoipToken(userId: string, token: string) {
  await prisma.$executeRaw`DELETE FROM "push_voip_tokens" WHERE "token" = ${token} AND "userId" = ${userId}`;
}

async function tokensDe(userId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ token: string }>>`
    SELECT "token" FROM "push_voip_tokens" WHERE "userId" = ${userId}
  `;
  return rows.map((r) => r.token);
}

let jwtCache: { valor: string; em: number } | null = null;

function autorizacao(): string {
  // A Apple aceita o mesmo token por até 1h; renovo a cada 40 min.
  if (jwtCache && Date.now() - jwtCache.em < 40 * 60_000) return jwtCache.valor;
  const chave = (process.env.APNS_KEY_P8 ?? '').replace(/\\n/g, '\n');
  const valor = jwt.sign({}, chave, {
    algorithm: 'ES256',
    issuer: process.env.APNS_TEAM_ID,
    header: { alg: 'ES256', kid: process.env.APNS_KEY_ID },
  });
  jwtCache = { valor, em: Date.now() };
  return valor;
}

type Resultado = { status: number; motivo?: string };

function enviarUm(host: string, token: string, corpo: string, auth: string): Promise<Resultado> {
  return new Promise((resolve) => {
    let feito = false;
    const fim = (r: Resultado) => {
      if (feito) return;
      feito = true;
      try {
        client.close();
      } catch {
        /* já fechado */
      }
      resolve(r);
    };
    const client = http2.connect(host);
    client.on('error', () => fim({ status: 0, motivo: 'conexao' }));
    client.setTimeout(8000, () => fim({ status: 0, motivo: 'tempo' }));
    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      authorization: `bearer ${auth}`,
      'apns-topic': `${BUNDLE_ID}.voip`,
      'apns-push-type': 'voip',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 45),
      'content-type': 'application/json',
    });
    let status = 0;
    let texto = '';
    req.on('response', (h) => {
      status = Number(h[':status']);
    });
    req.setEncoding('utf8');
    req.on('data', (d) => (texto += d));
    req.on('end', () => {
      let motivo: string | undefined;
      try {
        motivo = JSON.parse(texto || '{}').reason;
      } catch {
        motivo = undefined;
      }
      fim({ status, motivo });
    });
    req.on('error', () => fim({ status: 0, motivo: 'requisicao' }));
    req.end(corpo);
  });
}

export type LigacaoVoip = {
  callId: string;
  nome: string;
  video: boolean;
  grupo: boolean;
  chatId: string;
};

/**
 * Manda a ligação para os iPhones da pessoa. Devolve quantos aparelhos receberam (0 = nenhum:
 * quem chama o envio segue com o aviso comum). Nunca lança.
 */
export async function enviarVoipLigacao(userId: string, ligacao: LigacaoVoip): Promise<number> {
  try {
    if (!voipConfigurado()) return 0;
    const tokens = await tokensDe(userId);
    if (!tokens.length) return 0;
    const auth = autorizacao();
    const corpo = JSON.stringify({ type: 'call', ...ligacao });
    const mortos: string[] = [];
    let entregues = 0;
    for (const token of tokens) {
      // Produção primeiro; um aparelho de teste (build de desenvolvimento) só existe no ambiente de teste.
      let r = await enviarUm(HOST_PRODUCAO, token, corpo, auth);
      if (r.status === 400 && r.motivo === 'BadDeviceToken') r = await enviarUm(HOST_TESTE, token, corpo, auth);
      if (r.status === 200) entregues += 1;
      else if (r.status === 410 || (r.status === 400 && r.motivo === 'BadDeviceToken') || r.motivo === 'Unregistered') {
        mortos.push(token);
      } else {
        console.warn(`[voip] falha ao avisar ligação: status=${r.status} motivo=${r.motivo ?? '?'}`);
      }
    }
    if (mortos.length) {
      await prisma.$executeRaw`DELETE FROM "push_voip_tokens" WHERE "token" = ANY(${mortos}::text[])`;
    }
    return entregues;
  } catch (err) {
    console.warn('[voip] erro:', err instanceof Error ? err.message : err);
    return 0;
  }
}
