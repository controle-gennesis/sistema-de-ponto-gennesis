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
  // Antes "Mão de obra"; só os relatórios preenchidos com o título novo entram aqui.
  'Previsão de Custo - Empreita',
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

/**
 * Número de uma resposta já formatada ("R$ 1.500,00", "28", "12,5%") para somar nos totais.
 * Só para perguntas de valor/número/percentual ou com texto só numérico (campos de fórmula).
 */
export function valorNumericoDaResposta(resposta: string, tipo: string): number | null {
  const texto = String(resposta || '').trim();
  if (!texto) return null;
  const limpo = texto.replace(/^R\$\s*/, '').replace(/\s*%$/, '').trim();
  const numerico = /^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(limpo) || /^-?\d+(,\d+)?$/.test(limpo);
  if (!numerico) return null;
  // Outros tipos: só o formato dos campos de fórmula (sempre 2 casas, ex.: 1.234,50).
  if (!['valor', 'number', 'percent'].includes(tipo) && (limpo !== texto || !/,\d{2}$/.test(limpo))) return null;
  const n = Number(limpo.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

type RespostaPrevisao = { resposta: string; complemento: string; valor: number | null };

type PerguntaPrevisao = {
  key: string;
  titulo: string;
  /** Tipo do campo no formulário (valor, number, percent...), para formatar os totais. */
  tipo: string;
  /** Alguma resposta veio como número: entra na soma dos totais. */
  numerica: boolean;
};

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
  /** Respostas por chave da pergunta (título da lista, normalizado). */
  respostas: Record<string, RespostaPrevisao>;
};

const service = new ReuniaoService();
/** Relatórios mensais preenchidos com as respostas das perguntas (usado também pelo Controladoria Gennesis). */
export async function carregarPrevisaoCustoObra() {
  const contracts = await prisma.contract.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, number: true, costCenter: { select: { code: true, name: true } } },
  });
  const ccNome = new Map(contracts.map((c) => [c.id, c.costCenter?.name || '']));
  const linhas = await service.listMensalRespostas(contracts);

  // As perguntas, na ordem da lista.
  const perguntas: PerguntaPrevisao[] = ALVOS.map((a) => ({ key: a.norm, titulo: a.titulo, tipo: '', numerica: false }));

  // Um registro por relatório (contrato + mês), com as respostas das perguntas.
  const porRelatorio = new Map<string, RelatorioPrevisao>();
  for (const l of linhas) {
    const relKey = l.entryId + '|' + l.contractId;
    let rel = porRelatorio.get(relKey);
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
        respostas: {},
      };
      porRelatorio.set(relKey, rel);
    }

    const i = indiceDaPergunta(l.pergunta);
    if (i < 0) continue;
    const key = ALVOS[i].norm;
    const valor = valorNumericoDaResposta(l.resposta, l.tipo);

    const item = perguntas[i];
    if (!item.tipo) item.tipo = l.tipo;
    if (valor !== null) item.numerica = true;

    // Se a pergunta aparece mais de uma vez no formulário, vale a primeira resposta preenchida.
    if (rel.respostas[key]?.resposta) continue;
    rel.respostas[key] = { resposta: l.resposta, complemento: l.complemento, valor };
  }

  return {
    perguntas,
    relatorios: [...porRelatorio.values()],
  };
}

const router = Router();
router.use(authenticate);

router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await assertAcesso(req);
    return res.json({ success: true, data: await carregarPrevisaoCustoObra() });
  } catch (error) {
    return next(error);
  }
});

export default router;
