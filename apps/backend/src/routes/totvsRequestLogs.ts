import express from 'express';
import { authenticate, requireAdministrator } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { ensureTotvsRequestLogTable } from '../lib/ensureTotvsRequestLogTable';
import { inicioDoPeriodoChamadas } from '../lib/periodoChamadas';

const router = express.Router();

router.use(authenticate, requireAdministrator);

/** Resumo das chamadas ao TOTVS no período: total, por origem e por dia. */
router.get('/summary', async (req, res, next) => {
  try {
    await ensureTotvsRequestLogTable(prisma);
    const { desde, dias } = inicioDoPeriodoChamadas(req.query);
    const where = { createdAt: { gte: desde } };
    const [total, comErro, porOrigem, tempo, porDia] = await Promise.all([
      prisma.totvsRequestLog.count({ where }),
      prisma.totvsRequestLog.count({ where: { ...where, ok: false } }),
      prisma.totvsRequestLog.groupBy({
        by: ['origem'],
        where,
        _count: { _all: true },
        _avg: { durationMs: true },
        _max: { durationMs: true },
        orderBy: { _count: { origem: 'desc' } },
      }),
      prisma.totvsRequestLog.aggregate({ where, _sum: { durationMs: true } }),
      prisma.$queryRaw<Array<{ dia: string; origem: string; total: number }>>`
        SELECT to_char(("createdAt" AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS dia,
               "origem", count(*)::int AS total
        FROM "totvs_request_logs"
        WHERE "createdAt" >= ${desde}
        GROUP BY 1, 2
        ORDER BY 1 DESC, 3 DESC
      `,
    ]);
    return res.json({
      success: true,
      data: {
        dias,
        total,
        comErro,
        segundosTotais: Math.round((tempo._sum.durationMs ?? 0) / 1000),
        porOrigem: porOrigem.map((r) => ({
          origem: r.origem,
          total: r._count._all,
          mediaMs: Math.round(r._avg.durationMs ?? 0),
          maxMs: r._max.durationMs ?? 0,
        })),
        porDia,
      },
    });
  } catch (error) {
    return next(error);
  }
});

/** Últimas chamadas registradas. */
router.get('/', async (req, res, next) => {
  try {
    await ensureTotvsRequestLogTable(prisma);
    const limite = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const origem = typeof req.query.origem === 'string' && req.query.origem ? req.query.origem : undefined;
    const itens = await prisma.totvsRequestLog.findMany({
      where: origem ? { origem } : undefined,
      orderBy: { createdAt: 'desc' },
      take: limite,
    });
    const ids = [...new Set(itens.map((i) => i.userId).filter((v): v is string => Boolean(v)))];
    const usuarios = ids.length
      ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    const nomePorId = new Map(usuarios.map((u) => [u.id, u.name]));
    const data = itens.map((i) => ({ ...i, userName: i.userId ? (nomePorId.get(i.userId) ?? null) : null }));
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

export default router;
