import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from './prisma';
import { ensureTotvsRequestLogTable } from './ensureTotvsRequestLogTable';

/** De onde partiu a chamada ao TOTVS RM. */
export type OrigemChamadaTotvs =
  | 'fornecedores' // cópia de fornecedores (automática ou botão Atualizar base)
  | 'materiais' // cópia de materiais e serviços
  | 'condicoes_pagamento'
  | 'locais_estoque'
  | 'previa_folha'
  | 'agenda_pagamentos' // Agenda de Pagamentos: consulta CONTASAPAGAR (só leitura)
  | 'total_pago_contrato' // ficha do contrato: total pago
  | 'gastos_operacionais'
  | 'extrato_caixa'
  | 'ocs_boleto_pix'
  | 'produtos_ativos'
  | 'envio_oc' // envio de ordem de compra ao RM
  | 'outra';

type ContextoTotvs = {
  origem?: OrigemChamadaTotvs;
  detalhe?: string;
  userId?: string;
  /** Pedido HTTP em andamento: o usuário só é conhecido depois do login do pedido. */
  req?: Request;
};

const armazenamento = new AsyncLocalStorage<ContextoTotvs>();

/** Tudo que o `fn` chamar (inclusive assíncrono) será registrado com esta origem. */
export function comOrigemTotvs<T>(contexto: ContextoTotvs, fn: () => T): T {
  return armazenamento.run({ ...armazenamento.getStore(), ...contexto }, fn);
}

function origemPelaRota(url: string): OrigemChamadaTotvs | undefined {
  const caminho = url.split('?')[0] ?? '';
  if (/^\/api\/contracts\/gastos-operacionais/.test(caminho)) return 'gastos_operacionais';
  if (/^\/api\/contracts\/[^/]+\/totvs-total-pago/.test(caminho)) return 'total_pago_contrato';
  if (caminho.startsWith('/api/extrato-caixa')) return 'extrato_caixa';
  if (caminho.startsWith('/api/ocs-boleto-pix')) return 'ocs_boleto_pix';
  if (caminho.startsWith('/api/metricas/previa-folha')) return 'previa_folha';
  if (caminho.startsWith('/api/metricas/agenda-pagamentos')) return 'agenda_pagamentos';
  if (caminho.startsWith('/api/construction-materials/totvs/produtos-ativos')) return 'produtos_ativos';
  return undefined;
}

/** Guarda o pedido e a origem pela rota, para as chamadas ao TOTVS feitas por ele. */
export function contextoTotvsDoPedido(req: Request, _res: Response, next: NextFunction): void {
  armazenamento.run({ req, origem: origemPelaRota(req.originalUrl) }, next);
}

let tabelaPronta: Promise<void> | null = null;

/**
 * Só registra no site no ar (produção com banco remoto): chamadas feitas em localhost não entram na contagem.
 * `TOTVS_REQUEST_LOG=on` força o registro (para depurar localmente); `off` desliga.
 */
function registroTotvsHabilitado(): boolean {
  const forcado = (process.env.TOTVS_REQUEST_LOG || '').trim().toLowerCase();
  if (forcado === 'on') return true;
  if (forcado === 'off') return false;
  if (process.env.NODE_ENV !== 'production') return false;
  return !/localhost|127\.0\.0\.1/i.test(process.env.DATABASE_URL || '');
}

function caminhoSemQuery(url: string): string {
  try {
    return new URL(url).pathname.slice(0, 300);
  } catch {
    return url.split('?')[0]!.slice(0, 300);
  }
}

/**
 * Registra uma chamada HTTP feita ao TOTVS RM. Nunca lança erro nem atrasa a chamada original;
 * não grava senhas, tokens, usuários do RM nem o corpo da requisição.
 */
export function registrarChamadaTotvs(dados: {
  metodo: string;
  url: string;
  status?: number | null;
  ok: boolean;
  duracaoMs: number;
  /** Quantidade de linhas devolvidas (consultas). */
  linhas?: number;
  erro?: string;
}): void {
  if (!registroTotvsHabilitado()) return;
  const ctx = armazenamento.getStore();
  const reqUser = (ctx?.req as (Request & { user?: { id?: string } }) | undefined)?.user?.id;
  void (async () => {
    try {
      tabelaPronta ??= ensureTotvsRequestLogTable(prisma);
      await tabelaPronta;
      await prisma.totvsRequestLog.create({
        data: {
          origem: ctx?.origem ?? 'outra',
          detalhe: ctx?.detalhe?.slice(0, 200) ?? null,
          userId: ctx?.userId ?? reqUser ?? null,
          metodo: dados.metodo,
          path: caminhoSemQuery(dados.url),
          status: dados.status ?? null,
          ok: dados.ok,
          durationMs: Math.max(0, Math.round(dados.duracaoMs)),
          linhas: dados.linhas ?? null,
          erro: dados.erro ? dados.erro.slice(0, 300) : null,
        },
      });
    } catch (err) {
      tabelaPronta = null;
      console.warn('[totvs-log] não foi possível registrar a chamada:', (err as Error)?.message);
    }
  })();
}
