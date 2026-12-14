import { Prisma } from '@prisma/client';
import { prisma } from './prisma';

/** Cria a OS já com o próximo número da lista (max + 1); tenta de novo se duas forem criadas ao mesmo tempo. */
export async function criarPleitoComNumero(data: Prisma.PleitoCreateInput) {
  for (let tentativa = 0; ; tentativa++) {
    const agg = await prisma.pleito.aggregate({ _max: { displayNumber: true } });
    try {
      return await prisma.pleito.create({ data: { ...data, displayNumber: (agg._max.displayNumber ?? 0) + 1 } });
    } catch (err) {
      const conflito = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
      const alvo = String((err as { meta?: { target?: unknown } })?.meta?.target ?? '');
      if (!conflito || !alvo.includes('displayNumber') || tentativa >= 4) throw err;
    }
  }
}
