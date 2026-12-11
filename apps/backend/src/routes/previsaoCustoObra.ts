import { Router, Response, NextFunction } from 'express';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
} from '@sistema-ponto/permission-modules';
import { authenticate, AuthRequest } from '../middleware/auth';
import { createError } from '../middleware/errorHandler';
import { prisma } from '../lib/prisma';
import { ReuniaoService } from '../services/ReuniaoService';

/**
 * Controladoria → Previsão de Custo em Obra: respostas de algumas perguntas dos relatórios
 * mensais (aba Reuniões dos contratos), por centro de custo e mês de competência. Somente leitura.
 * Módulo da diretoria: quem tem a permissão vê todos os contratos (sem filtro por contrato).
 */
export const PREVISAO_CUSTO_OBRA_MODULE_KEY = pathToModuleKey('/ponto/metricas/previsao-custo-obra');

/** Perguntas exibidas, na ordem da tela. A busca no formulário é pelo título. */
export const PREVISAO_CUSTO_OBRA_PERGUNTAS = [
  'Faturamento do mês atual (∑ Fat Gennesis e Fat empreitas)',
  'Faturamento por colaborador Gennesis',
  'Faturamento por empreita',
  'Previsão de faturamento (Mês subsequente)',
  'Previsão de Custo - Material',
  'Previsão de Custo - Equipamentos',
  'Previsão de Custo - Veículos',
] as const;

/** Sem acento, maiúsculas, pontuação e símbolos (ex.: ∑), com espaços simples. */
function normalizarTitulo(texto: string): string {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const ALVOS = PREVISAO_CUSTO_OBRA_PERGUNTAS.map((titulo) => ({ titulo, norm: normalizarTitulo(titulo) }));

/** Índice da pergunta da lista que corresponde ao título do formulário (-1 se nenhuma). */
function indiceDaPergunta(tituloFormulario: string): number {
  const norm = normalizarTitulo(tituloFormulario);
  if (!norm) return -1;
  const exato = ALVOS.findIndex((a) => a.norm === norm);
  if (exato >= 0) return exato;
  return ALVOS.findIndex((a) => norm.startsWith(a.norm));
}

async function assertAcesso(req: AuthRequest): Promise<void> {
  if (!req.user?.id) throw createError('Usuário não autenticado', 401);
  if (req.user.isAdmin) return;
  const row = await prisma.userPermission.findFirst({
    where: {
      userId: req.user.id,
      module: PREVISAO_CUSTO_OBRA_MODULE_KEY,
      allowed: true,
      action: { in: [PERMISSION_ACCESS_ACTION, ...PERMISSION_MODULE_CRUD_ACTIONS] },
    },
    select: { id: true },
  });
  if (!row) throw createError('Você não tem permissão para acessar a Previsão de Custo em Obra', 403);
}

type RelatorioPrevisao = {
  costCenterCode: string;
  costCenterName: string;
  contractId: string;
  contractName: string;
  contractNumber: string;
  entryId: string;
  monthKey: string;
  mes: string;
  responsavel: string;
  finalizadoEm: string;
  respostas: Array<{ pergunta: string; resposta: string; complemento: string; tipo: string }>;
};

const service = new ReuniaoService();
const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    const contracts = await prisma.contract.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, number: true, costCenter: { select: { code: true, name: true } } },
    });
    const ccNome = new Map(contracts.map((c) => [c.id, c.costCenter?.name || '']));
    const linhas = await service.listMensalRespostas(contracts);

    // Um registro por relatório (contrato + mês), com as 7 respostas na ordem da lista.
    const porRelatorio = new Map<string, RelatorioPrevisao>();
    for (const l of linhas) {
      let rel = porRelatorio.get(l.entryId + '|' + l.contractId);
      if (!rel) {
        rel = {
          costCenterCode: l.costCenterCode,
          costCenterName: ccNome.get(l.contractId) || '',
          contractId: l.contractId,
          contractName: l.contractName,
          contractNumber: l.contractNumber,
          entryId: l.entryId,
          monthKey: l.monthKey,
          mes: l.mes,
          responsavel: l.responsavel,
          finalizadoEm: l.finalizadoEm,
          respostas: PREVISAO_CUSTO_OBRA_PERGUNTAS.map((pergunta) => ({
            pergunta,
            resposta: '',
            complemento: '',
            tipo: '',
          })),
        };
        porRelatorio.set(l.entryId + '|' + l.contractId, rel);
      }
      const i = indiceDaPergunta(l.pergunta);
      // Se a pergunta aparece mais de uma vez no formulário, vale a primeira resposta preenchida.
      if (i < 0 || rel.respostas[i].resposta) continue;
      rel.respostas[i] = { pergunta: rel.respostas[i].pergunta, resposta: l.resposta, complemento: l.complemento, tipo: l.tipo };
    }

    return res.json({
      success: true,
      data: { perguntas: PREVISAO_CUSTO_OBRA_PERGUNTAS, relatorios: [...porRelatorio.values()] },
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
