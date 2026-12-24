import cron from 'node-cron';
import { prisma } from '../lib/prisma';
import { getTotvsRmRelatorioFinService } from './TotvsRmRelatorioFinService';
import { comOrigemTotvs } from '../lib/totvsRequestLog';

/**
 * Agenda de Pagamentos (Controladoria) — SOMENTE CONSULTA.
 * O Conecta nunca inclui, edita ou exclui nada no TOTVS nem no Fluig: aqui só existe a leitura (GET)
 * da consulta SQL CONTASAPAGAR (RealizaConsulta). A última leitura fica guardada no Conecta
 * (tabela metricas_agenda_pagamentos_snapshot) para a tela abrir sem chamar o TOTVS.
 *
 * Usa o mesmo login de consulta da Prévia da Folha (TOTVS_RM_FOLPAG_USER / _PASSWORD), separado do
 * usuário de integração: é usado só para leitura, nunca para gravar no TOTVS/Fluig.
 *
 * O TOTVS é consultado só às 02:00 e às 13:00, ou quando o usuário clica em Atualizar.
 * Uma única chamada por atualização, sem caminhos alternativos (erro de login trava o usuário no RM).
 */
const CONTASAPAGAR_PATH_PADRAO = '/api/framework/v1/consultaSQLServer/RealizaConsulta/CONTASAPAGAR/1/G';
const HORARIOS_CRON = ['0 2 * * *', '0 13 * * *'];
const SNAPSHOT_ID = 'latest';
const TABELA = 'metricas_agenda_pagamentos_snapshot';

export type AgendaPagamentosSnapshot = {
  fetchedAt: string | null;
  trigger: string | null;
  fetchedByName: string | null;
  rows: Record<string, unknown>[];
  rowCount: number;
  /** Títulos cancelados no TOTVS que vieram na consulta e não são mostrados no Conecta. */
  canceladosOcultos: number;
  lastError: string | null;
  lastErrorAt: string | null;
};

let emAndamento: Promise<AgendaPagamentosSnapshot> | null = null;
let agendado = false;

/** Login de consulta (o mesmo da Prévia da Folha, só leitura) — nunca cai no usuário de integração. */
function contasAPagarAuth(): { user: string; password: string } | null {
  const user = (process.env.TOTVS_RM_FOLPAG_USER || '').trim();
  const password = (process.env.TOTVS_RM_FOLPAG_PASSWORD || '').trim();
  return user && password ? { user, password } : null;
}

function contasAPagarPath(): string {
  return (process.env.TOTVS_RM_CONTASAPAGAR_PATH || '').trim() || CONTASAPAGAR_PATH_PADRAO;
}

type SnapshotRow = {
  fetchedAt: Date | null;
  trigger: string | null;
  fetchedByName: string | null;
  rows: unknown;
  rowCount: number | null;
  lastError: string | null;
  lastErrorAt: Date | null;
};

const normCampo = (k: string) =>
  k
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\s_./-]/g, '');

/** Colunas que indicam cancelamento (texto "S"/"SIM"/"CANCELADO", 1/true ou uma data preenchida). */
const COLUNAS_CANCELAMENTO = new Set([
  'CANCELADO', 'CANCELADA', 'CANCELAMENTO', 'ESTACANCELADO', 'FLAGCANCELADO', 'STATUSCANCELAMENTO',
  'DATACANCELAMENTO', 'DTCANCELAMENTO', 'CANCELADOEM',
]);
/** Colunas de status/situação: canceladas quando o texto fala em cancelamento. */
const COLUNAS_SITUACAO = new Set([
  'ATIVOCANCELADO', // coluna ATIVO_CANCELADO da consulta CONTASAPAGAR ("ATIVO" / "CANCELADO")
  'SITUACAO', 'STATUS', 'STATUSLANCAMENTO', 'DESCSTATUSLAN', 'STATUSDESC',
]);

function valorMarcaCancelado(valor: unknown, ehData: boolean): boolean {
  if (valor == null) return false;
  if (typeof valor === 'boolean') return valor;
  if (typeof valor === 'number') return valor !== 0;
  const s = String(valor).trim().toUpperCase();
  if (!s) return false;
  if (ehData) return true;
  return ['S', 'SIM', 'Y', 'YES', 'TRUE', '1', 'CANCELADO', 'CANCELADA'].includes(s) || s.includes('CANCEL');
}

/**
 * Título cancelado no TOTVS: não aparece no Conecta. Reconhece STATUSLAN = 2 (cancelado no RM),
 * colunas de cancelamento e status/situação com "CANCEL".
 */
export function tituloCancelado(row: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(row)) {
    const key = normCampo(k);
    if (key === 'STATUSLAN' && Number(v) === 2) return true;
    if (COLUNAS_CANCELAMENTO.has(key) && valorMarcaCancelado(v, key.startsWith('DATA') || key.startsWith('DT') || key.endsWith('EM'))) {
      return true;
    }
    if (COLUNAS_SITUACAO.has(key) && /CANCEL/i.test(String(v ?? ''))) return true;
  }
  return false;
}

export async function obterAgendaPagamentos(): Promise<AgendaPagamentosSnapshot> {
  const res = await prisma.$queryRawUnsafe<SnapshotRow[]>(
    `SELECT "fetchedAt", "trigger", "fetchedByName", "rows", "rowCount", "lastError", "lastErrorAt"
       FROM "${TABELA}" WHERE "id" = $1`,
    SNAPSHOT_ID
  );
  const r = res[0];
  if (!r) {
    return {
      fetchedAt: null, trigger: null, fetchedByName: null, rows: [], rowCount: 0, canceladosOcultos: 0,
      lastError: null, lastErrorAt: null,
    };
  }
  const brutas = Array.isArray(r.rows) ? (r.rows as Record<string, unknown>[]) : [];
  // Cancelados no TOTVS não aparecem no Conecta (a cópia guarda tudo o que a consulta trouxe).
  const rows = brutas.filter((row) => !tituloCancelado(row));
  return {
    fetchedAt: r.fetchedAt ? r.fetchedAt.toISOString() : null,
    trigger: r.trigger,
    fetchedByName: r.fetchedByName,
    rows,
    rowCount: rows.length,
    canceladosOcultos: brutas.length - rows.length,
    lastError: r.lastError,
    lastErrorAt: r.lastErrorAt ? r.lastErrorAt.toISOString() : null,
  };
}

async function registrarErro(mensagem: string): Promise<void> {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "${TABELA}" ("id", "rows", "rowCount", "lastError", "lastErrorAt")
     VALUES ($1, '[]'::jsonb, 0, $2, NOW())
     ON CONFLICT ("id") DO UPDATE SET "lastError" = EXCLUDED."lastError", "lastErrorAt" = NOW()`,
    SNAPSHOT_ID,
    mensagem.slice(0, 1000)
  );
}

async function consultarTotvs(
  trigger: 'cron' | 'manual',
  usuarioNome: string | null,
  detalhe?: string
): Promise<AgendaPagamentosSnapshot> {
  const rm = getTotvsRmRelatorioFinService();
  const auth = contasAPagarAuth();
  if (!auth) {
    const msg =
      'Login da consulta de contas a pagar não configurado no servidor (TOTVS_RM_FOLPAG_USER / TOTVS_RM_FOLPAG_PASSWORD).';
    await registrarErro(msg).catch(() => undefined);
    throw new Error(msg);
  }
  if (!(process.env.TOTVS_RM_BASE_URL || '').trim()) throw new Error('TOTVS RM não configurado no servidor.');
  try {
    // Leitura única (GET) da consulta CONTASAPAGAR com o login próprio — nenhuma escrita no TOTVS.
    const rows = await comOrigemTotvs({ origem: 'agenda_pagamentos', detalhe: detalhe || trigger }, () =>
      rm.fetchRowsForPath(contasAPagarPath(), auth)
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO "${TABELA}"
         ("id", "fetchedAt", "trigger", "fetchedByName", "rows", "rowCount", "lastError", "lastErrorAt")
       VALUES ($1, NOW(), $2, $3, $4::jsonb, $5, NULL, NULL)
       ON CONFLICT ("id") DO UPDATE SET
         "fetchedAt" = NOW(), "trigger" = EXCLUDED."trigger", "fetchedByName" = EXCLUDED."fetchedByName",
         "rows" = EXCLUDED."rows", "rowCount" = EXCLUDED."rowCount", "lastError" = NULL, "lastErrorAt" = NULL`,
      SNAPSHOT_ID,
      trigger,
      usuarioNome,
      JSON.stringify(rows),
      rows.length
    );
    console.log(`[agenda-pagamentos] ${rows.length} linha(s) lidas do TOTVS (${trigger})`);
    return obterAgendaPagamentos();
  } catch (err) {
    const bruto = err instanceof Error ? err.message : String(err);
    console.error(`[agenda-pagamentos] falha ao consultar CONTASAPAGAR (${trigger}):`, bruto);
    const msg = /HTTP 401|FE005|senha inv/i.test(bruto)
      ? 'O TOTVS recusou o login da consulta de contas a pagar (TOTVS_RM_FOLPAG_USER / TOTVS_RM_FOLPAG_PASSWORD). Confira usuário e senha antes de tentar de novo: tentativas com senha errada podem bloquear o usuário no TOTVS.'
      : /HTTP 403/i.test(bruto)
        ? 'O usuário configurado não tem permissão para executar a consulta CONTASAPAGAR no TOTVS.'
        : /HTTP 404/i.test(bruto)
          ? 'Consulta CONTASAPAGAR não encontrada no TOTVS (código, coligada ou sistema diferentes de CONTASAPAGAR/1/G).'
          : bruto.slice(0, 300);
    await registrarErro(msg).catch(() => undefined);
    throw new Error(msg);
  }
}

/** Atualiza a agenda lendo o TOTVS. Cliques simultâneos aproveitam a mesma consulta em andamento. */
export function atualizarAgendaPagamentos(
  trigger: 'cron' | 'manual',
  usuarioNome: string | null,
  /** Onde o pedido nasceu, para o registro de chamadas ao TOTVS (ex.: "Controladoria Gennesis"). */
  detalhe?: string
): Promise<AgendaPagamentosSnapshot> {
  if (emAndamento) return emAndamento;
  emAndamento = consultarTotvs(trigger, usuarioNome, detalhe).finally(() => {
    emAndamento = null;
  });
  return emAndamento;
}

export function agendaPagamentosAtualizando(): boolean {
  return emAndamento !== null;
}

/** Agenda as leituras das 02:00 e das 13:00. Fora disso, só o botão Atualizar consulta o TOTVS. */
export function startAgendaPagamentosScheduler(): void {
  if (agendado) return;
  const flag = (process.env.AGENDA_PAGAMENTOS_SYNC_ENABLED || '').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') {
    console.log('[agenda-pagamentos] leitura agendada desabilitada (AGENDA_PAGAMENTOS_SYNC_ENABLED)');
    return;
  }
  if (!(process.env.TOTVS_RM_BASE_URL || '').trim() || !contasAPagarAuth()) {
    console.warn(
      '[agenda-pagamentos] TOTVS_RM_BASE_URL ou login da consulta (TOTVS_RM_CONTASAPAGAR_*) ausente — leitura não agendada'
    );
    return;
  }
  agendado = true;
  const tz = process.env.TZ || 'America/Sao_Paulo';
  for (const horario of HORARIOS_CRON) {
    cron.schedule(
      horario,
      () => {
        void atualizarAgendaPagamentos('cron', null).catch(() => {
          /* já logado */
        });
      },
      { timezone: tz }
    );
  }
  console.log(`[agenda-pagamentos] leitura agendada: 02:00 e 13:00 (${tz}) — fora disso, só pelo botão Atualizar`);
}
