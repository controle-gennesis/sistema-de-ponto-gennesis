import { Router, Response, NextFunction } from 'express';
import { AuthRequest, requirePermissionManagerOrAdministrator } from '../middleware/auth';
import { requireModuleAccess } from '../middleware/permissionAuth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { hashPassword } from '../lib/passwordHash';
import { isValidCpf, onlyDigits } from '../lib/employeeCpfLookup';
import { GESTAO_OS_CREDENCIADAS_KEY } from '../lib/gestaoOsAccess';
import { AGENT_LABELS, invalidateUserAgentCache, type GestaoOsAgentType } from '../lib/gestaoOsAgents';

/**
 * Agentes da contratação (POC 1.2, req 02).
 * - Acessos da credenciada: criados na Rede Credenciada (aba Acessos da empresa).
 * - Tipo de agente dos usuários internos (Gerenciadora ou Administração): na ficha do funcionário.
 * Montado em /api/gestao-os/agentes.
 */
const router = Router();

const requireCredenciadasModule = requireModuleAccess(GESTAO_OS_CREDENCIADAS_KEY);

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function actorName(userId: string | undefined): Promise<string | null> {
  if (!userId) return null;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name ?? null;
}

async function listProviderAccesses(providerId: string) {
  const rows = await prisma.gestaoOsUserAgent.findMany({
    where: { providerId, agentType: 'CREDENCIADA' },
    orderBy: { createdAt: 'asc' },
  });
  if (!rows.length) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, name: true, email: true, cpf: true, isActive: true, lastLoginAt: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  return rows
    .map((r) => {
      const u = byId.get(r.userId);
      if (!u) return null;
      return {
        userId: u.id,
        name: u.name,
        email: u.email,
        cpf: u.cpf,
        isActive: r.isActive && u.isActive,
        lastLoginAt: u.lastLoginAt,
        createdAt: r.createdAt,
        createdByName: r.createdByName,
      };
    })
    .filter(Boolean);
}

/** Acessos (logins) de uma empresa credenciada. */
router.get(
  '/providers/:providerId/users',
  requireCredenciadasModule,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const provider = await prisma.gestaoOsProvider.findUnique({
        where: { id: req.params.providerId },
        select: { id: true },
      });
      if (!provider) throw createError('Credenciada não encontrada', 404);
      res.json({ success: true, data: await listProviderAccesses(provider.id) });
    } catch (error) {
      next(error);
    }
  }
);

/** Cria o login de uma pessoa da credenciada (mesma tela de login do sistema). */
router.post(
  '/providers/:providerId/users',
  requireCredenciadasModule,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const provider = await prisma.gestaoOsProvider.findUnique({
        where: { id: req.params.providerId },
        select: { id: true, name: true, tradeName: true, status: true },
      });
      if (!provider) throw createError('Credenciada não encontrada', 404);
      if (provider.status === 'DESCREDENCIADA' || provider.status === 'INACTIVE') {
        throw createError('Empresa inativa ou descredenciada não recebe acesso novo', 400);
      }

      const name = str(req.body?.name);
      const email = str(req.body?.email).toLowerCase();
      const cpf = onlyDigits(str(req.body?.cpf));
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      if (name.length < 3) throw createError('Informe o nome da pessoa', 400);
      if (!email.includes('@')) throw createError('E-mail inválido', 400);
      if (!isValidCpf(cpf)) throw createError('CPF inválido', 400);
      if (password.length < 6) throw createError('Senha deve ter pelo menos 6 caracteres', 400);

      const existing = await prisma.user.findFirst({
        where: { OR: [{ email }, { cpf }] },
        select: { id: true },
      });
      if (existing) throw createError('Já existe um usuário com este e-mail ou CPF', 400);

      const passwordHash = await hashPassword(password);
      const createdByName = await actorName(req.user?.id);
      const companyLabel = provider.tradeName || provider.name;

      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            // O nome leva a empresa: aparece assim na Timeline, nos comentários e na Auditoria.
            name: `${name} (${companyLabel})`,
            email,
            cpf,
            password: passwordHash,
            role: 'EMPLOYEE',
          },
          select: { id: true },
        });
        await tx.gestaoOsUserAgent.create({
          data: {
            userId: user.id,
            agentType: 'CREDENCIADA',
            providerId: provider.id,
            createdById: req.user?.id ?? null,
            createdByName,
          },
        });
        return user;
      });
      invalidateUserAgentCache(created.id);

      res.status(201).json({ success: true, data: await listProviderAccesses(provider.id) });
    } catch (error) {
      next(error);
    }
  }
);

/** Desativa ou reativa um acesso da credenciada (sem apagar o histórico). */
router.patch(
  '/providers/:providerId/users/:userId',
  requireCredenciadasModule,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const row = await prisma.gestaoOsUserAgent.findUnique({ where: { userId: req.params.userId } });
      if (!row || row.agentType !== 'CREDENCIADA' || row.providerId !== req.params.providerId) {
        throw createError('Acesso não encontrado nesta credenciada', 404);
      }
      const isActive = req.body?.isActive === true;
      await prisma.$transaction(async (tx) => {
        await tx.gestaoOsUserAgent.update({ where: { userId: row.userId }, data: { isActive } });
        await tx.user.update({
          where: { id: row.userId },
          data: {
            isActive,
            // Desativar derruba as sessões abertas.
            ...(isActive ? {} : { tokenVersion: { increment: 1 } }),
          },
        });
      });
      invalidateUserAgentCache(row.userId);
      res.json({ success: true, data: await listProviderAccesses(req.params.providerId) });
    } catch (error) {
      next(error);
    }
  }
);

/** Tipo de agente de um usuário (ficha do funcionário). */
router.get(
  '/users/:userId',
  requirePermissionManagerOrAdministrator,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const row = await prisma.gestaoOsUserAgent.findUnique({ where: { userId: req.params.userId } });
      const agentType: GestaoOsAgentType =
        row?.agentType === 'ADMINISTRACAO' || row?.agentType === 'CREDENCIADA' ? row.agentType : 'GERENCIADORA';
      let provider: { id: string; name: string; tradeName: string | null } | null = null;
      if (row?.providerId) {
        provider = await prisma.gestaoOsProvider.findUnique({
          where: { id: row.providerId },
          select: { id: true, name: true, tradeName: true },
        });
      }
      res.json({
        success: true,
        data: { agentType, label: AGENT_LABELS[agentType], provider, isActive: row?.isActive ?? true },
      });
    } catch (error) {
      next(error);
    }
  }
);

/** Define Gerenciadora ou Administração para um usuário interno. Credenciada só pela Rede Credenciada. */
router.put(
  '/users/:userId',
  requirePermissionManagerOrAdministrator,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const agentType = str(req.body?.agentType).toUpperCase();
      if (agentType !== 'GERENCIADORA' && agentType !== 'ADMINISTRACAO') {
        throw createError('Escolha Gerenciadora ou Administração', 400);
      }
      const user = await prisma.user.findUnique({ where: { id: req.params.userId }, select: { id: true } });
      if (!user) throw createError('Usuário não encontrado', 404);
      const current = await prisma.gestaoOsUserAgent.findUnique({ where: { userId: user.id } });
      if (current?.agentType === 'CREDENCIADA') {
        throw createError('Este login é de credenciada: gerencie pela Rede Credenciada', 400);
      }
      if (agentType === 'GERENCIADORA') {
        if (current) await prisma.gestaoOsUserAgent.delete({ where: { userId: user.id } });
      } else if (!current) {
        await prisma.gestaoOsUserAgent.create({
          data: {
            userId: user.id,
            agentType: 'ADMINISTRACAO',
            createdById: req.user?.id ?? null,
            createdByName: await actorName(req.user?.id),
          },
        });
      }
      invalidateUserAgentCache(user.id);
      res.json({
        success: true,
        data: { agentType, label: AGENT_LABELS[agentType as GestaoOsAgentType], provider: null, isActive: true },
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
