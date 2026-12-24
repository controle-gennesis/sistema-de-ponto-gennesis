import crypto from 'crypto';
import type { PrismaClient } from '@prisma/client';
import { hashPassword, comparePassword } from './passwordHash';

/**
 * PIN da Controladoria Gennesis (tela de proteção da TV da diretoria).
 * Quem tem "exigir PIN" marcado só vê os dados do módulo depois de digitar o PIN de 3 dígitos;
 * o desbloqueio vale 2 horas. O PIN fica com hash (como senha) e é conferido aqui no servidor.
 */
export const PIN_DESBLOQUEIO_HORAS = 2;
const PIN_TENTATIVAS_MAX = 5;
const PIN_TRAVA_MINUTOS = 5;
export const PIN_HEADER = 'x-controladoria-pin';

type PinRow = {
  userId: string;
  exigePin: boolean;
  pinHash: string | null;
  tentativas: number;
  /** Segundos que faltam da trava (o banco compara com NOW(), sem confusão de fuso). */
  travaRestanteSeg: number | null;
};

export async function ensureControladoriaTvPinTable(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "controladoria_tv_pins" (
      "userId" TEXT NOT NULL,
      "exigePin" BOOLEAN NOT NULL DEFAULT false,
      "pinHash" TEXT,
      "tentativas" INTEGER NOT NULL DEFAULT 0,
      "travadoAte" TIMESTAMP(3),
      "atualizadoPor" TEXT,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "controladoria_tv_pins_pkey" PRIMARY KEY ("userId")
    )
  `);
}

async function lerPin(prisma: PrismaClient, userId: string): Promise<PinRow | null> {
  const rows = await prisma.$queryRaw<PinRow[]>`
    SELECT "userId", "exigePin", "pinHash", "tentativas",
      CASE WHEN "travadoAte" > NOW() THEN CEIL(EXTRACT(EPOCH FROM ("travadoAte" - NOW())))::int ELSE NULL END AS "travaRestanteSeg"
    FROM "controladoria_tv_pins" WHERE "userId" = ${userId}
  `;
  return rows[0] ?? null;
}

/** O usuário precisa do PIN para ver a Controladoria Gennesis? */
export async function usuarioExigePin(prisma: PrismaClient, userId: string): Promise<boolean> {
  const row = await lerPin(prisma, userId);
  return Boolean(row?.exigePin && row.pinHash);
}

export async function lerConfiguracaoPin(
  prisma: PrismaClient,
  userId: string
): Promise<{ exigePin: boolean; temPin: boolean }> {
  const row = await lerPin(prisma, userId);
  return { exigePin: Boolean(row?.exigePin), temPin: Boolean(row?.pinHash) };
}

export function pinValido(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{3}$/.test(pin);
}

/** Marca/desmarca a proteção; com PIN novo, troca o hash e zera as tentativas. */
export async function salvarConfiguracaoPin(
  prisma: PrismaClient,
  params: { userId: string; exigePin: boolean; pin?: string; atualizadoPor: string }
): Promise<void> {
  const atual = await lerPin(prisma, params.userId);
  const pinHash = params.pin ? await hashPassword(params.pin) : atual?.pinHash ?? null;
  if (params.exigePin && !pinHash) throw new Error('Informe o PIN de 3 dígitos.');
  await prisma.$executeRaw`
    INSERT INTO "controladoria_tv_pins" ("userId", "exigePin", "pinHash", "tentativas", "travadoAte", "atualizadoPor", "updatedAt")
    VALUES (${params.userId}, ${params.exigePin}, ${pinHash}, 0, NULL, ${params.atualizadoPor}, NOW())
    ON CONFLICT ("userId") DO UPDATE SET
      "exigePin" = EXCLUDED."exigePin",
      "pinHash" = EXCLUDED."pinHash",
      "tentativas" = CASE WHEN ${Boolean(params.pin)} THEN 0 ELSE "controladoria_tv_pins"."tentativas" END,
      "travadoAte" = CASE WHEN ${Boolean(params.pin)} THEN NULL ELSE "controladoria_tv_pins"."travadoAte" END,
      "atualizadoPor" = EXCLUDED."atualizadoPor",
      "updatedAt" = NOW()
  `;
}

function segredo(): string {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET não configurado');
  return `controladoria-tv-pin:${s}`;
}

function assinar(texto: string): string {
  return crypto.createHmac('sha256', segredo()).update(texto).digest('base64url');
}

/** Token de desbloqueio: usuário + validade, assinado. Não fica guardado no servidor. */
function emitirToken(userId: string, expiraEm: number): string {
  const corpo = `${userId}.${expiraEm}`;
  return `${corpo}.${assinar(corpo)}`;
}

export function tokenDesbloqueioValido(userId: string, token: unknown): boolean {
  if (typeof token !== 'string') return false;
  const partes = token.split('.');
  if (partes.length !== 3) return false;
  const [uid, expira, assinatura] = partes;
  if (uid !== userId || !/^\d+$/.test(expira) || Number(expira) < Date.now()) return false;
  const esperado = assinar(`${uid}.${expira}`);
  const a = Buffer.from(assinatura);
  const b = Buffer.from(esperado);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export type ResultadoDesbloqueio =
  | { ok: true; token: string; expiraEm: string }
  | { ok: false; motivo: 'sem-pin' | 'travado' | 'errado'; tentativasRestantes?: number; travadoAte?: string };

/** Confere o PIN; 5 erros seguidos travam por 5 minutos. */
export async function desbloquearComPin(
  prisma: PrismaClient,
  userId: string,
  pin: string
): Promise<ResultadoDesbloqueio> {
  const row = await lerPin(prisma, userId);
  if (!row?.exigePin || !row.pinHash) return { ok: false, motivo: 'sem-pin' };
  if (row.travaRestanteSeg && row.travaRestanteSeg > 0) {
    return { ok: false, motivo: 'travado', travadoAte: new Date(Date.now() + row.travaRestanteSeg * 1000).toISOString() };
  }
  if (await comparePassword(pin, row.pinHash)) {
    await prisma.$executeRaw`
      UPDATE "controladoria_tv_pins" SET "tentativas" = 0, "travadoAte" = NULL WHERE "userId" = ${userId}
    `;
    const expira = Date.now() + PIN_DESBLOQUEIO_HORAS * 3600 * 1000;
    return { ok: true, token: emitirToken(userId, expira), expiraEm: new Date(expira).toISOString() };
  }
  const tentativas = row.tentativas + 1;
  if (tentativas >= PIN_TENTATIVAS_MAX) {
    await prisma.$executeRaw`
      UPDATE "controladoria_tv_pins"
      SET "tentativas" = 0, "travadoAte" = NOW() + make_interval(mins => ${PIN_TRAVA_MINUTOS}::int)
      WHERE "userId" = ${userId}
    `;
    return { ok: false, motivo: 'travado', travadoAte: new Date(Date.now() + PIN_TRAVA_MINUTOS * 60 * 1000).toISOString() };
  }
  await prisma.$executeRaw`
    UPDATE "controladoria_tv_pins" SET "tentativas" = ${tentativas}, "travadoAte" = NULL WHERE "userId" = ${userId}
  `;
  return { ok: false, motivo: 'errado', tentativasRestantes: PIN_TENTATIVAS_MAX - tentativas };
}
