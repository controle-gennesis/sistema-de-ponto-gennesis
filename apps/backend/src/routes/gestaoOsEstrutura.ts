import { Router, Response, NextFunction } from 'express';
import { pathToModuleKey, PERMISSION_ACCESS_ACTION } from '@sistema-ponto/permission-modules';
import { AuthRequest, requirePermissionManagerOrAdministrator } from '../middleware/auth';
import { requireModuleAccess } from '../middleware/permissionAuth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { describeScope, parseScopeLevel } from '../lib/gestaoOsScope';

/**
 * Estrutura organizacional (POC 1.8, req 03) e abrangência dos usuários (req 06).
 * Níveis: Órgão (GestaoOsCompany) → Unidade (GestaoOsBranch) → Prédio → Setor → Local.
 */
const router = Router();
export const ESTRUTURA_MODULE_KEY = pathToModuleKey('/ponto/sistema-gestao-os/estrutura');
const PERMISOES_KEY = pathToModuleKey('/ponto/permissoes');
const ALTERAR_PERMISSOES_KEY = pathToModuleKey('/ponto/controle/alterar-permissoes');

const requireEstrutura = requireModuleAccess(ESTRUTURA_MODULE_KEY);

/** Ler a árvore: quem cuida da estrutura ou quem define a abrangência dos usuários. */
async function requireTreeReader(req: AuthRequest, _res: Response, next: NextFunction) {
  try {
    if (!req.user) return next(createError('Usuário não autenticado', 401));
    if (req.user.isAdmin) return next();
    const ok = await prisma.userPermission.findFirst({
      where: {
        userId: req.user.id,
        allowed: true,
        action: PERMISSION_ACCESS_ACTION,
        module: { in: [ESTRUTURA_MODULE_KEY, PERMISOES_KEY, ALTERAR_PERMISSOES_KEY] }
      },
      select: { id: true }
    });
    return ok ? next() : next(createError('Você não tem permissão para ver a estrutura organizacional', 403));
  } catch (e) {
    return next(e);
  }
}

const clean = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max);

router.get('/tree', requireTreeReader, async (_req, res, next) => {
  try {
    const [orgaos, predios, scopes] = await Promise.all([
      prisma.gestaoOsCompany.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          code: true,
          isActive: true,
          branches: { orderBy: { name: 'asc' }, select: { id: true, name: true, code: true, isActive: true } }
        }
      }),
      prisma.gestaoOsBuilding.findMany({
        orderBy: { name: 'asc' },
        select: {
          id: true,
          name: true,
          code: true,
          isActive: true,
          companyId: true,
          branchId: true,
          sectors: {
            where: { isActive: true },
            orderBy: { name: 'asc' },
            select: { id: true, name: true, places: { where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } } }
          },
          _count: { select: { workOrders: true } }
        }
      }),
      prisma.gestaoOsUserScope.groupBy({ by: ['level', 'targetId'], _count: { _all: true } })
    ]);
    const usersOn = new Map(scopes.map((s) => [`${s.level}:${s.targetId}`, s._count._all]));
    const building = (b: (typeof predios)[number]) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      isActive: b.isActive,
      workOrders: b._count.workOrders,
      users: usersOn.get(`PREDIO:${b.id}`) ?? 0,
      sectors: b.sectors
    });
    const branchCompany = new Map(orgaos.flatMap((o) => o.branches.map((u) => [u.id, o.id] as [string, string])));
    res.json({
      success: true,
      data: {
        orgaos: orgaos.map((o) => ({
          id: o.id,
          name: o.name,
          code: o.code,
          isActive: o.isActive,
          users: usersOn.get(`ORGAO:${o.id}`) ?? 0,
          unidades: o.branches.map((u) => ({
            id: u.id,
            name: u.name,
            code: u.code,
            isActive: u.isActive,
            users: usersOn.get(`UNIDADE:${u.id}`) ?? 0,
            predios: predios.filter((b) => b.branchId === u.id).map(building)
          })),
          prediosSemUnidade: predios.filter((b) => !b.branchId && b.companyId === o.id).map(building)
        })),
        prediosSemOrgao: predios
          .filter((b) => (!b.branchId || !branchCompany.has(b.branchId)) && (!b.companyId || !orgaos.some((o) => o.id === b.companyId)))
          .map(building)
      }
    });
  } catch (e) {
    next(e);
  }
});

router.post('/orgaos', requireEstrutura, async (req, res, next) => {
  try {
    const name = clean(req.body?.name);
    if (name.length < 2) throw createError('Informe o nome do órgão', 400);
    const row = await prisma.gestaoOsCompany.create({ data: { name, code: clean(req.body?.code, 30) || null } });
    res.status(201).json({ success: true, data: { id: row.id } });
  } catch (e) {
    next(e);
  }
});

router.patch('/orgaos/:id', requireEstrutura, async (req, res, next) => {
  try {
    const data: { name?: string; code?: string | null; isActive?: boolean } = {};
    if (req.body?.name !== undefined) {
      data.name = clean(req.body.name);
      if (data.name.length < 2) throw createError('Informe o nome do órgão', 400);
    }
    if (req.body?.code !== undefined) data.code = clean(req.body.code, 30) || null;
    if (req.body?.isActive !== undefined) data.isActive = req.body.isActive === true;
    await prisma.gestaoOsCompany.update({ where: { id: req.params.id }, data });
    res.json({ success: true });
  } catch (e) {
    next(e);
  }
});

router.post('/unidades', requireEstrutura, async (req, res, next) => {
  try {
    const name = clean(req.body?.name);
    const companyId = clean(req.body?.orgaoId, 60);
    if (name.length < 2) throw createError('Informe o nome da unidade', 400);
    if (!(await prisma.gestaoOsCompany.findUnique({ where: { id: companyId }, select: { id: true } }))) {
      throw createError('Escolha o órgão da unidade', 400);
    }
    const row = await prisma.gestaoOsBranch.create({ data: { name, companyId, code: clean(req.body?.code, 30) || null } });
    res.status(201).json({ success: true, data: { id: row.id } });
  } catch (e) {
    next(e);
  }
});

/** Renomear, inativar ou mover a unidade para outro órgão (os prédios vão junto). */
router.patch('/unidades/:id', requireEstrutura, async (req, res, next) => {
  try {
    const data: { name?: string; code?: string | null; isActive?: boolean; companyId?: string } = {};
    if (req.body?.name !== undefined) {
      data.name = clean(req.body.name);
      if (data.name.length < 2) throw createError('Informe o nome da unidade', 400);
    }
    if (req.body?.code !== undefined) data.code = clean(req.body.code, 30) || null;
    if (req.body?.isActive !== undefined) data.isActive = req.body.isActive === true;
    if (req.body?.orgaoId !== undefined) {
      const companyId = clean(req.body.orgaoId, 60);
      if (!(await prisma.gestaoOsCompany.findUnique({ where: { id: companyId }, select: { id: true } }))) {
        throw createError('Órgão não encontrado', 400);
      }
      data.companyId = companyId;
    }
    await prisma.$transaction(async (tx) => {
      await tx.gestaoOsBranch.update({ where: { id: req.params.id }, data });
      if (data.companyId) {
        await tx.gestaoOsBuilding.updateMany({ where: { branchId: req.params.id }, data: { companyId: data.companyId } });
      }
    });
    res.json({ success: true });
  } catch (e) {
    next(e);
  }
});

/** Ligar o prédio a uma unidade (ou tirar). O órgão do prédio acompanha a unidade. */
router.patch('/predios/:id', requireEstrutura, async (req, res, next) => {
  try {
    const branchId = clean(req.body?.unidadeId, 60) || null;
    let companyId: string | null = null;
    if (branchId) {
      const u = await prisma.gestaoOsBranch.findUnique({ where: { id: branchId }, select: { companyId: true } });
      if (!u) throw createError('Unidade não encontrada', 400);
      companyId = u.companyId;
    }
    await prisma.gestaoOsBuilding.update({ where: { id: req.params.id }, data: { branchId, companyId } });
    res.json({ success: true });
  } catch (e) {
    next(e);
  }
});

// ── Abrangência do usuário (req 06) ─────────────────────────────────

/** Quem tem abrangência neste órgão, unidade ou prédio (só leitura). */
router.get('/usuarios/:level/:targetId', requireTreeReader, async (req, res, next) => {
  try {
    const level = parseScopeLevel(req.params.level);
    if (!level) throw createError('Nível inválido', 400);
    const rows = await prisma.gestaoOsUserScope.findMany({
      where: { level, targetId: req.params.targetId },
      select: { userId: true }
    });
    const users = rows.length
      ? await prisma.user.findMany({
          where: { id: { in: rows.map((r) => r.userId) } },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, cpf: true, profilePhotoUrl: true }
        })
      : [];
    res.json({ success: true, data: users });
  } catch (e) {
    next(e);
  }
});

router.get('/scopes/:userId', requirePermissionManagerOrAdministrator, async (req, res, next) => {
  try {
    const rows = await prisma.gestaoOsUserScope.findMany({
      where: { userId: req.params.userId },
      orderBy: { createdAt: 'asc' },
      select: { level: true, targetId: true }
    });
    res.json({ success: true, data: await describeScope(rows) });
  } catch (e) {
    next(e);
  }
});

/** Substitui a abrangência do usuário. Lista vazia = sem restrição (vê tudo, como antes). */
router.put('/scopes/:userId', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res, next) => {
  try {
    const userId = req.params.userId;
    const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!target) throw createError('Usuário não encontrado', 404);
    const raw: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
    const items = new Map<string, { level: string; targetId: string }>();
    for (const it of raw) {
      const level = parseScopeLevel((it as { level?: unknown })?.level);
      const targetId = clean((it as { targetId?: unknown })?.targetId, 60);
      if (!level || !targetId) throw createError('Item de abrangência inválido', 400);
      items.set(`${level}:${targetId}`, { level, targetId });
    }
    const list = [...items.values()];
    const known = await describeScope(list);
    if (known.some((k) => k.name === '(removido)')) throw createError('Algum item da abrangência não existe mais', 400);
    const actor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
    await prisma.$transaction(async (tx) => {
      await tx.gestaoOsUserScope.deleteMany({ where: { userId } });
      for (const it of list) {
        await tx.gestaoOsUserScope.create({
          data: { userId, level: it.level, targetId: it.targetId, createdById: req.user!.id, createdByName: actor?.name ?? null }
        });
      }
    });
    res.json({ success: true, data: known });
  } catch (e) {
    next(e);
  }
});

export default router;
