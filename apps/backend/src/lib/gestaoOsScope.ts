import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

/**
 * Abrangência do usuário (POC 1.8, req 06): pontos da estrutura organizacional
 * (Órgão → Unidade → Prédio) cujas OS a pessoa pode ver. Sem abrangência = vê tudo (como antes).
 */
export type ScopeLevel = 'ORGAO' | 'UNIDADE' | 'PREDIO';
export const SCOPE_LEVELS: ScopeLevel[] = ['ORGAO', 'UNIDADE', 'PREDIO'];
export const SCOPE_LEVEL_LABEL: Record<ScopeLevel, string> = { ORGAO: 'Órgão', UNIDADE: 'Unidade', PREDIO: 'Prédio' };
export const OUT_OF_SCOPE_MESSAGE =
  'Este registro é de uma unidade fora da sua abrangência. Peça a quem gerencia permissões para ampliar sua abrangência, se precisar.';

export function parseScopeLevel(v: unknown): ScopeLevel | null {
  const s = String(v ?? '').toUpperCase();
  return (SCOPE_LEVELS as string[]).includes(s) ? (s as ScopeLevel) : null;
}

/** Prédios alcançados pela abrangência do usuário; null = sem restrição. */
export async function loadUserScopeBuildingIds(userId: string): Promise<string[] | null> {
  const rows = await prisma.gestaoOsUserScope.findMany({ where: { userId }, select: { level: true, targetId: true } });
  if (!rows.length) return null;
  const of = (level: ScopeLevel) => rows.filter((r) => r.level === level).map((r) => r.targetId);
  const orgaos = of('ORGAO');
  const unidades = of('UNIDADE');
  const predios = of('PREDIO');
  const buildings = await prisma.gestaoOsBuilding.findMany({
    where: {
      OR: [
        { id: { in: predios } },
        { branchId: { in: unidades } },
        { companyId: { in: orgaos } },
        { branch: { is: { companyId: { in: orgaos } } } }
      ]
    },
    select: { id: true }
  });
  return buildings.map((b) => b.id);
}

/** A pessoa sempre vê o que abriu, o que é dela ou da equipe dela; o resto, só dentro da abrangência. */
export function scopeAllowsWorkOrder(
  scopeBuildingIds: string[] | null,
  userId: string,
  wo: { buildingId: string | null; requesterId: string; assigneeId: string | null; teamUserIds?: unknown }
): boolean {
  if (!scopeBuildingIds) return true;
  if (wo.requesterId === userId || wo.assigneeId === userId) return true;
  if (Array.isArray(wo.teamUserIds) && wo.teamUserIds.map(String).includes(userId)) return true;
  return !!wo.buildingId && scopeBuildingIds.includes(wo.buildingId);
}

/** Filtro de OS pela abrangência (vai dentro de um AND, para não brigar com outros OR). */
export function scopeWorkOrderWhere(
  scopeBuildingIds: string[] | null,
  userId: string
): Prisma.GestaoOsWorkOrderWhereInput | null {
  if (!scopeBuildingIds) return null;
  return {
    OR: [
      { buildingId: { in: scopeBuildingIds } },
      { requesterId: userId },
      { assigneeId: userId },
      { teamUserIds: { array_contains: [userId] } }
    ]
  };
}

/** Rótulo legível de cada item da abrangência (para a ficha e para a auditoria). */
export async function describeScope(items: Array<{ level: string; targetId: string }>) {
  const ids = (l: ScopeLevel) => items.filter((i) => i.level === l).map((i) => i.targetId);
  const [orgaos, unidades, predios] = await Promise.all([
    prisma.gestaoOsCompany.findMany({ where: { id: { in: ids('ORGAO') } }, select: { id: true, name: true } }),
    prisma.gestaoOsBranch.findMany({
      where: { id: { in: ids('UNIDADE') } },
      select: { id: true, name: true, company: { select: { name: true } } }
    }),
    prisma.gestaoOsBuilding.findMany({ where: { id: { in: ids('PREDIO') } }, select: { id: true, name: true } })
  ]);
  const names = new Map<string, string>([
    ...orgaos.map((o) => [o.id, o.name] as [string, string]),
    ...unidades.map((u) => [u.id, `${u.company.name} › ${u.name}`] as [string, string]),
    ...predios.map((p) => [p.id, p.name] as [string, string])
  ]);
  return items.map((i) => ({
    level: i.level,
    levelLabel: SCOPE_LEVEL_LABEL[i.level as ScopeLevel] ?? i.level,
    targetId: i.targetId,
    name: names.get(i.targetId) ?? '(removido)'
  }));
}
