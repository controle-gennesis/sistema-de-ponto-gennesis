import { prisma } from './prisma';

/** Folga entre o relógio do navegador (createdAt do espelho) e o do servidor (histórico). */
const FOLGA_MS = 3 * 60 * 1000;

type Espelho = { id: string; createdAt: Date; createdByName?: string | null };

/**
 * Espelhos antigos não guardavam o autor. A tela salva logo após a criação, então quem salvou
 * Espelhos de NF naqueles minutos é o autor. Se mais de uma pessoa salvou, fica sem nome.
 */
export async function autoresPeloHistorico(espelhos: Espelho[]): Promise<Map<string, string>> {
  const nomes = new Map<string, string>();
  const semAutor = espelhos.filter((e) => !e.createdByName && e.createdAt);
  if (!semAutor.length) return nomes;
  const horarios = semAutor.map((e) => e.createdAt.getTime());
  const salvamentos = await prisma.auditLog.findMany({
    where: {
      entity: 'EspelhoNfMirror',
      action: 'CREATE',
      createdAt: {
        gte: new Date(Math.min(...horarios) - FOLGA_MS),
        lte: new Date(Math.max(...horarios) + FOLGA_MS),
      },
    },
    select: { userId: true, createdAt: true },
  });
  const usuarios = await prisma.user.findMany({
    where: { id: { in: [...new Set(salvamentos.map((s) => s.userId).filter((id): id is string => !!id))] } },
    select: { id: true, name: true },
  });
  const nomePorId = new Map(usuarios.map((u) => [u.id, u.name?.trim()]));
  for (const e of semAutor) {
    const perto = salvamentos.filter((s) => Math.abs(s.createdAt.getTime() - e.createdAt.getTime()) <= FOLGA_MS);
    if (!perto.length || new Set(perto.map((s) => s.userId)).size !== 1) continue;
    const nome = nomePorId.get(perto[0].userId ?? '');
    if (nome) nomes.set(e.id, nome);
  }
  return nomes;
}
