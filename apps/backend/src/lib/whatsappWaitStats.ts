import { prisma } from './prisma';

/**
 * Espera média (em minutos) entre entrar na fila de atendimento humano e alguém assumir,
 * considerando os últimos atendimentos. Retorna null quando ainda não há histórico.
 */
export async function averageWaitMinutes(sample = 20): Promise<number | null> {
  const rows = await prisma.whatsAppConversation.findMany({
    where: { payload: { path: ['attendantHandoffEver'], equals: true } },
    orderBy: { updatedAt: 'desc' },
    take: 200,
    select: { payload: true },
  });
  const waits: number[] = [];
  for (const r of rows) {
    const p = (r.payload ?? {}) as Record<string, unknown>;
    const req = typeof p.attendantRequestedAt === 'string' ? Date.parse(p.attendantRequestedAt) : NaN;
    const start = typeof p.attendantInProgressAt === 'string' ? Date.parse(p.attendantInProgressAt) : NaN;
    if (!Number.isFinite(req) || !Number.isFinite(start) || start < req) continue;
    waits.push((start - req) / 60000);
    if (waits.length >= sample) break;
  }
  if (waits.length === 0) return null;
  return waits.reduce((a, b) => a + b, 0) / waits.length;
}

export function textoEsperaMedia(minutes: number | null): string {
  if (minutes == null) return '';
  if (minutes < 1) return 'Normalmente você é atendido em menos de 1 minuto.';
  return `O tempo médio de espera nos últimos atendimentos é de cerca de ${Math.round(minutes)} min.`;
}
