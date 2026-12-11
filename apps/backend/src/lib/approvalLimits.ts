import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';

/**
 * Alçadas de aprovação (POC 2.4, req 07): limite de valor por usuário ou por cargo (perfil).
 * Sem limite cadastrado = sem limite (a permissão sozinha decide, como antes).
 * Limite do usuário vale sobre o do cargo.
 */
export type ApprovalScope = 'BUDGET' | 'MEASUREMENT';

export const APPROVAL_SCOPE_LABEL: Record<ApprovalScope, string> = {
  BUDGET: 'aprovar orçamento da OS',
  MEASUREMENT: 'aprovar medição da OS'
};

export type EffectiveLimit = {
  /** null = sem limite. */
  limit: number | null;
  source: 'USUARIO' | 'PERFIL' | 'CARGO' | null;
  position: string | null;
  profileName?: string | null;
};

export function parseScope(value: unknown): ApprovalScope {
  const s = String(value ?? '').toUpperCase();
  if (s === 'BUDGET' || s === 'MEASUREMENT') return s;
  throw createError('Tipo de alçada inválido', 400);
}

const fmt = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export async function effectiveApprovalLimit(userId: string, scope: ApprovalScope): Promise<EffectiveLimit> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { employee: { select: { position: true } } }
  });
  const position = user?.employee?.position?.trim() || null;
  const own = await prisma.gestaoOsApprovalLimit.findFirst({ where: { scope, userId } });
  if (own) return { limit: own.maxAmount == null ? null : Number(own.maxAmount), source: 'USUARIO', position };
  const member = await prisma.accessProfileMember.findUnique({
    where: { userId },
    select: { profileId: true, profile: { select: { name: true } } }
  });
  if (member) {
    const byProfile = await prisma.gestaoOsApprovalLimit.findFirst({ where: { scope, profileId: member.profileId } });
    if (byProfile) {
      return {
        limit: byProfile.maxAmount == null ? null : Number(byProfile.maxAmount),
        source: 'PERFIL',
        position,
        profileName: member.profile.name
      };
    }
  }
  if (position) {
    const byPosition = await prisma.gestaoOsApprovalLimit.findFirst({ where: { scope, position } });
    if (byPosition) {
      return { limit: byPosition.maxAmount == null ? null : Number(byPosition.maxAmount), source: 'CARGO', position };
    }
  }
  return { limit: null, source: null, position };
}

export function limitCovers(limit: EffectiveLimit, amount: number) {
  return limit.limit == null || amount <= limit.limit + 0.005;
}

export function limitLabel(limit: EffectiveLimit) {
  if (limit.limit == null) return 'sem limite';
  const origem =
    limit.source === 'CARGO'
      ? ` (alçada do cargo ${limit.position})`
      : limit.source === 'PERFIL'
        ? ` (alçada do perfil ${limit.profileName})`
        : '';
  return `até ${fmt(limit.limit)}${origem}`;
}

export function aboveLimitMessage(scope: ApprovalScope, limit: EffectiveLimit, amount: number) {
  return `Valor acima da sua alçada: você pode ${APPROVAL_SCOPE_LABEL[scope]} ${limitLabel(limit)} e este é de ${fmt(amount)}. Foi encaminhado a quem tem alçada suficiente.`;
}
