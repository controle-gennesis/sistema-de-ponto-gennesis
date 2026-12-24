import { Router, Response, NextFunction } from 'express';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
} from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest, requirePermissionManagerOrAdministrator } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { atualizarPreviaFolha, obterPreviaFolha } from '../services/PreviaFolhaService';
import { atualizarAgendaPagamentos, obterAgendaPagamentos } from '../services/AgendaPagamentosService';
import { carregarBoletosEmAberto } from './previsaoCustoBoletos';
import { carregarPrevisaoCustoObra } from './previsaoCustoObra';
import {
  desbloquearComPin,
  lerConfiguracaoPin,
  PIN_DESBLOQUEIO_HORAS,
  PIN_HEADER,
  pinValido,
  salvarConfiguracaoPin,
  tokenDesbloqueioValido,
  usuarioExigePin,
} from '../lib/controladoriaTvPin';

/**
 * Controladoria → Controladoria Gennesis: resumo dos módulos da Controladoria (Custo e Faturamento,
 * Folha de Pagamento, Previsão de Custo em Boletos, Previsão de Custo em Obra e Combustível). Somente leitura.
 * Permissão própria: quem tem a Controladoria Gennesis vê os resumos mesmo sem a permissão de cada módulo.
 * A Folha e a Agenda de Pagamentos usam a cópia já guardada no Conecta — nenhuma consulta nova ao TOTVS.
 */
export const CONTROLE_GENNESIS_MODULE_KEY = pathToModuleKey('/ponto/metricas/controle-gennesis');

async function temAcessoAoModulo(userId: string): Promise<boolean> {
  const row = await prisma.userPermission.findFirst({
    where: {
      userId,
      module: CONTROLE_GENNESIS_MODULE_KEY,
      allowed: true,
      action: { in: [PERMISSION_ACCESS_ACTION, ...PERMISSION_MODULE_CRUD_ACTIONS] },
    },
    select: { id: true },
  });
  if (row) return true;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { employee: { select: { position: true } } } });
  return (user?.employee?.position || '').toLowerCase() === 'administrador';
}

/** Só a permissão do módulo (usada pela própria tela de PIN). */
async function assertAcessoModulo(req: AuthRequest): Promise<void> {
  if (!req.user?.id) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  if (!(await temAcessoAoModulo(req.user.id))) {
    throw createError('Você não tem permissão para acessar a Controladoria Gennesis', 403);
  }
}

/** Permissão do módulo e, para quem tem a tela de proteção, o PIN digitado há menos de 2 horas. */
async function assertAcesso(req: AuthRequest): Promise<void> {
  await assertAcessoModulo(req);
  const userId = req.user!.id;
  if ((await usuarioExigePin(prisma, userId)) && !tokenDesbloqueioValido(userId, req.headers[PIN_HEADER])) {
    throw createError('Digite o PIN da Controladoria Gennesis para ver os dados.', 423);
  }
}

const router = Router();
router.use(authenticate);

/** A tela precisa pedir o PIN para este usuário? */
router.get('/pin/status', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcessoModulo(req);
    return res.json({
      success: true,
      data: { exigePin: await usuarioExigePin(prisma, req.user!.id), horas: PIN_DESBLOQUEIO_HORAS },
    });
  } catch (error) {
    return next(error);
  }
});

/** Confere o PIN e devolve o token que libera os dados por 2 horas. */
router.post('/pin/desbloquear', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcessoModulo(req);
    const pin = req.body?.pin;
    if (!pinValido(pin)) throw createError('O PIN tem 3 dígitos.', 400);
    const r = await desbloquearComPin(prisma, req.user!.id, pin);
    if (r.ok) return res.json({ success: true, data: { token: r.token, expiraEm: r.expiraEm } });
    if (r.motivo === 'sem-pin') return res.json({ success: true, data: { token: null, expiraEm: null } });
    return res.status(r.motivo === 'travado' ? 429 : 422).json({
      success: false,
      message:
        r.motivo === 'travado'
          ? 'Muitas tentativas erradas. Aguarde alguns minutos.'
          : `PIN incorreto. ${r.tentativasRestantes} tentativa(s) antes de travar.`,
      data: { motivo: r.motivo, tentativasRestantes: r.tentativasRestantes ?? null, travadoAte: r.travadoAte ?? null },
    });
  } catch (error) {
    return next(error);
  }
});

/** Gerenciar permissões: proteção por PIN de um usuário (o campo fica embaixo do acesso ao módulo). */
router.get('/pin/usuarios/:userId', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = String(req.params.userId);
    const temAcesso = await temAcessoAoModulo(userId);
    return res.json({ success: true, data: { temAcesso, ...(await lerConfiguracaoPin(prisma, userId)) } });
  } catch (error) {
    return next(error);
  }
});

router.put('/pin/usuarios/:userId', requirePermissionManagerOrAdministrator, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // O campo aparece assim que o acesso é marcado na tela, antes de salvar as permissões;
    // sem o acesso ao módulo, o PIN guardado não libera nada.
    const userId = String(req.params.userId);
    const exigePin = req.body?.exigePin === true;
    const pin = req.body?.pin;
    if (pin !== undefined && pin !== null && pin !== '' && !pinValido(pin)) {
      throw createError('O PIN precisa ter exatamente 3 números.', 400);
    }
    const atual = await lerConfiguracaoPin(prisma, userId);
    if (exigePin && !pinValido(pin) && !atual.temPin) throw createError('Informe o PIN de 3 dígitos.', 400);
    const editor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
    await salvarConfiguracaoPin(prisma, {
      userId,
      exigePin,
      pin: pinValido(pin) ? pin : undefined,
      atualizadoPor: editor?.name ?? req.user!.id,
    });
    return res.json({ success: true, data: { temAcesso: true, ...(await lerConfiguracaoPin(prisma, userId)) } });
  } catch (error) {
    return next(error);
  }
});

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
    const detalhe = 'Controladoria Gennesis';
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
 * litros × preço do litro). A data é a mesma da Fila de Abastecimento: a data marcada para abastecer
 * (ou a do pedido).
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
        costCenter: true,
        litersRefueled: true,
        pricePerLiter: true,
        contract: { select: { id: true, name: true, number: true } },
      },
    });
    const data = rows.map((r) => {
      const quando = r.refuelDate || r.requestedAt;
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
