import { Router, Response, NextFunction } from 'express';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
} from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { atualizarPreviaFolha, obterPreviaFolha } from '../services/PreviaFolhaService';
import { atualizarAgendaPagamentos, obterAgendaPagamentos } from '../services/AgendaPagamentosService';
import { carregarBoletosEmAberto } from './previsaoCustoBoletos';
import { carregarPrevisaoCustoObra } from './previsaoCustoObra';

/**
 * Controladoria → Controle Gennesis: resumo dos módulos da Controladoria (Custo e Faturamento,
 * Folha de Pagamento, Previsão de Custo Boletos, Previsão de Custo em Obra e Combustível). Somente leitura.
 * Permissão própria: quem tem o Controle Gennesis vê os resumos mesmo sem a permissão de cada módulo.
 * A Folha e a Agenda de Pagamentos usam a cópia já guardada no Conecta — nenhuma consulta nova ao TOTVS.
 */
export const CONTROLE_GENNESIS_MODULE_KEY = pathToModuleKey('/ponto/metricas/controle-gennesis');

async function assertAcesso(req: AuthRequest): Promise<void> {
  if (!req.user?.id) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  const row = await prisma.userPermission.findFirst({
    where: {
      userId: req.user.id,
      module: CONTROLE_GENNESIS_MODULE_KEY,
      allowed: true,
      action: { in: [PERMISSION_ACCESS_ACTION, ...PERMISSION_MODULE_CRUD_ACTIONS] },
    },
    select: { id: true },
  });
  if (!row) throw createError('Você não tem permissão para acessar o Controle Gennesis', 403);
}

const router = Router();
router.use(authenticate);

/** Cada parte separada: se uma falhar, as outras continuam aparecendo na tela. */
router.get('/folha', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    // Mesma cópia guardada que a tela da Folha lê (o resumo é montado na tela, igual ao módulo).
    const snap = await obterPreviaFolha();
    return res.json({ success: true, data: { atualizadoEm: snap.fetchedAt, rows: snap.rows || [] } });
  } catch (error) {
    return next(error);
  }
});

/** Agenda de Pagamentos: última leitura guardada da consulta CONTASAPAGAR. */
router.get('/agenda-pagamentos', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    const snap = await obterAgendaPagamentos();
    return res.json({
      success: true,
      data: { fetchedAt: snap.fetchedAt, rows: snap.rows || [], canceladosOcultos: snap.canceladosOcultos ?? 0 },
    });
  } catch (error) {
    return next(error);
  }
});

type ResultadoLeitura = { ok: boolean; fetchedAt: string | null; rowCount: number; erro: string | null; pulado?: boolean };

/**
 * Botão "Atualizar tudo": lê de novo no TOTVS, uma de cada vez, a Agenda de Pagamentos e a Folha.
 * SOMENTE LEITURA (GET das consultas CONTASAPAGAR e FOLPAG) — nada é gravado no TOTVS.
 * Se o TOTVS recusar o login na primeira, a segunda não é tentada (tentativas com senha errada bloqueiam o usuário).
 * Os demais quadros (planilha, boletos, obra, combustível) são recarregados pela própria tela.
 */
router.post('/atualizar', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    const usuario = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
    const nome = usuario?.name ?? null;
    const detalhe = 'Controle Gennesis';
    const loginRecusado = (msg: string | null) => !!msg && /recusou o login/i.test(msg);
    // Botão de cada seção: alvo "agenda" ou "folha" lê só aquela consulta; sem alvo, lê as duas.
    const alvo = String(req.body?.alvo ?? '').trim();
    if (alvo && alvo !== 'agenda' && alvo !== 'folha') throw createError('Consulta desconhecida', 400);
    const lerAgenda = !alvo || alvo === 'agenda';
    const lerFolha = !alvo || alvo === 'folha';

    const agenda: ResultadoLeitura | null = !lerAgenda
      ? null
      : await atualizarAgendaPagamentos('manual', nome, detalhe)
          .then((snap) => ({ ok: true, fetchedAt: snap.fetchedAt, rowCount: snap.rowCount, erro: null }))
          .catch((e: unknown) => ({ ok: false, fetchedAt: null, rowCount: 0, erro: e instanceof Error ? e.message : String(e) }));

    const folha: ResultadoLeitura | null = !lerFolha
      ? null
      : loginRecusado(agenda?.erro ?? null)
      ? {
          ok: false,
          fetchedAt: null,
          rowCount: 0,
          erro: 'Não tentada: o TOTVS recusou o login da Agenda de Pagamentos. Confira os logins antes de tentar de novo.',
          pulado: true,
        }
      : await atualizarPreviaFolha('manual', nome, detalhe)
          .then((snap) => ({ ok: true, fetchedAt: snap.fetchedAt, rowCount: snap.rowCount, erro: null }))
          .catch((e: unknown) => ({ ok: false, fetchedAt: null, rowCount: 0, erro: e instanceof Error ? e.message : String(e) }));

    return res.json({ success: true, data: { agenda, folha } });
  } catch (error) {
    return next(error);
  }
});

router.get('/boletos', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    return res.json({ success: true, data: await carregarBoletosEmAberto() });
  } catch (error) {
    return next(error);
  }
});

/**
 * Combustível: abastecimentos concluídos com litros e preço (mesma conta da Análise de Abastecimento:
 * litros × preço do litro). A data é a do abastecimento informado (ou a data prevista / do pedido).
 */
router.get('/combustivel', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    const rows = await prisma.fuelRefuelRequest.findMany({
      where: { status: 'COMPLETED', litersRefueled: { not: null }, pricePerLiter: { not: null } },
      select: {
        id: true,
        requestedAt: true,
        refuelDate: true,
        refuelReportedAt: true,
        costCenter: true,
        litersRefueled: true,
        pricePerLiter: true,
        contract: { select: { id: true, name: true, number: true } },
      },
    });
    const data = rows.map((r) => {
      const quando = r.refuelReportedAt || r.refuelDate || r.requestedAt;
      // Data no fuso de Brasília (AAAA-MM-DD), igual à tela da análise.
      const ymd = quando
        ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(quando)
        : null;
      const litros = Number(r.litersRefueled);
      const preco = Number(r.pricePerLiter);
      const nome = r.contract?.name?.trim() || r.contract?.number?.trim() || r.costCenter?.trim() || 'Sem contrato';
      return {
        id: r.id,
        data: ymd,
        contratoKey: r.contract?.id || r.costCenter || 'none',
        contrato: nome,
        litros,
        preco,
        valor: litros * preco,
      };
    });
    return res.json({ success: true, data });
  } catch (error) {
    return next(error);
  }
});

router.get('/obra', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    return res.json({ success: true, data: await carregarPrevisaoCustoObra() });
  } catch (error) {
    return next(error);
  }
});

export default router;
