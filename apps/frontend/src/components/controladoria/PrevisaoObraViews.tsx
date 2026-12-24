'use client';

import React from 'react';
import { CalendarDays, CheckCircle2, ChevronRight, CircleDashed, Sigma } from 'lucide-react';

/**
 * Peças da Previsão de Custo em Obra (totais por pergunta e respostas por centro de custo).
 * Usadas no módulo Previsão de Custo em Obra e no Controladoria Gennesis.
 */
export type Pergunta = { key: string; titulo: string; tipo: string; numerica: boolean };
export type Resposta = { resposta: string; complemento: string; valor: number | null };
export type Relatorio = {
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
  respostas: Record<string, Resposta>;
};

type GrupoMes = { key: string; monthKey: string; label: string; relatorios: Relatorio[] };
type GrupoContrato = { contractId: string; contractName: string; contractNumber: string; relatorios: Relatorio[] };
export type GrupoCc = { key: string; label: string; code: string; contratos: GrupoContrato[]; meses: GrupoMes[] };

export function rotuloCc(r: Relatorio): string {
  return (r.costCenterName || r.contractName || 'Sem centro de custo').trim().toUpperCase();
}

/** Centro de custo → contratos e meses (mais recente primeiro) → relatórios (um por contrato). */
export function agrupar(relatorios: Relatorio[]): GrupoCc[] {
  const ccs = new Map<
    string,
    { label: string; code: string; contratos: Map<string, GrupoContrato>; meses: Map<string, GrupoMes> }
  >();
  for (const r of relatorios) {
    const label = rotuloCc(r);
    const ccKey = `cc:${r.costCenterCode || label}`;
    let cc = ccs.get(ccKey);
    if (!cc) ccs.set(ccKey, (cc = { label, code: r.costCenterCode, contratos: new Map(), meses: new Map() }));
    let ct = cc.contratos.get(r.contractId);
    if (!ct) {
      cc.contratos.set(
        r.contractId,
        (ct = { contractId: r.contractId, contractName: r.contractName, contractNumber: r.contractNumber, relatorios: [] })
      );
    }
    ct.relatorios.push(r);
    const mKey = `${ccKey}|${r.monthKey || r.mes}`;
    let mes = cc.meses.get(mKey);
    if (!mes) cc.meses.set(mKey, (mes = { key: mKey, monthKey: r.monthKey, label: r.mes || r.monthKey, relatorios: [] }));
    mes.relatorios.push(r);
  }
  return [...ccs.entries()]
    .map(([key, cc]) => ({
      key,
      label: cc.label,
      code: cc.code,
      contratos: [...cc.contratos.values()].sort((a, b) => a.contractName.localeCompare(b.contractName, 'pt-BR')),
      meses: [...cc.meses.values()]
        .map((m) => ({ ...m, relatorios: m.relatorios.sort((a, b) => a.contractName.localeCompare(b.contractName, 'pt-BR')) }))
        .sort((a, b) => b.monthKey.localeCompare(a.monthKey)),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

/** Valor → "R$ 1.500,00"; percentual → "12,5%"; número → "1.234,5". */
export function formatarValor(valor: number, tipo: string): string {
  if (tipo === 'percent') return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  if (tipo === 'number') return valor.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const txt = valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return tipo === 'valor' ? `R$ ${txt}` : txt;
}

/** Soma da pergunta nos relatórios (percentual: média). null quando ninguém respondeu com número. */
export function totalDaPergunta(p: Pergunta, relatorios: Relatorio[]): { valor: number; respostas: number } | null {
  let soma = 0;
  let n = 0;
  for (const r of relatorios) {
    const v = r.respostas[p.key]?.valor;
    if (typeof v === 'number') {
      soma += v;
      n += 1;
    }
  }
  if (n === 0) return null;
  return { valor: p.tipo === 'percent' ? soma / n : soma, respostas: n };
}

/** O centro de custo tem relatório na competência (ou período) escolhida. */
export function ccPreenchido(cc: GrupoCc, noPeriodo: (r: Relatorio) => boolean): boolean {
  return cc.contratos.some((ct) => ct.relatorios.some(noPeriodo));
}

/** Quantos centros de custo têm relatório na competência escolhida. */
export function contarPreenchidos(
  grupos: GrupoCc[],
  noPeriodo: (r: Relatorio) => boolean
): { feitos: number; total: number } {
  return { feitos: grupos.filter((cc) => ccPreenchido(cc, noPeriodo)).length, total: grupos.length };
}

/** Selo "Preenchido · Dezembro/2026" (verde) ou "Não preenchido" (cinza). */
export function SeloPreenchido({ preenchido, competencia }: { preenchido: boolean; competencia: string }) {
  return preenchido ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
      Preenchido · {competencia}
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-xs font-medium text-gray-500 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-400">
      <CircleDashed className="h-3.5 w-3.5" aria-hidden />
      Não preenchido
    </span>
  );
}

const Vazio = () => <span className="font-normal text-gray-400 dark:text-gray-500">—</span>;

export function PainelTotais({
  titulo,
  competencia,
  subtitulo,
  perguntas,
  relatorios,
  destaque = false,
  preenchidos,
}: {
  titulo: string;
  /** Mês de competência dos totais (ex.: Novembro/2026). */
  competencia: string;
  subtitulo?: string;
  perguntas: Pergunta[];
  relatorios: Relatorio[];
  destaque?: boolean;
  /** Centros de custo com relatório na competência / total de centros de custo. */
  preenchidos?: { feitos: number; total: number };
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        destaque
          ? 'border-red-200 bg-red-50/60 dark:border-red-900/50 dark:bg-red-950/20'
          : 'border-gray-200 bg-gray-50/70 dark:border-gray-700 dark:bg-gray-800/40'
      }`}
    >
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Sigma className="h-5 w-5 shrink-0 self-center text-red-600 dark:text-red-400" aria-hidden />
        <h4 className="text-base font-semibold text-gray-900 dark:text-gray-100">{titulo}</h4>
        <span className="inline-flex items-center gap-1.5 self-center rounded-full border border-red-200 bg-white px-2.5 py-0.5 text-sm font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden />
          Competência {competencia}
        </span>
        {subtitulo ? <span className="text-sm text-gray-500 dark:text-gray-400">{subtitulo}</span> : null}
        {preenchidos && preenchidos.total > 0 ? (
          <span
            className={`inline-flex items-center gap-1.5 self-center rounded-full border px-2.5 py-0.5 text-sm font-semibold ${
              preenchidos.feitos === preenchidos.total
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
            {preenchidos.feitos} de {preenchidos.total} centros de custo preenchidos
          </span>
        ) : null}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {perguntas.map((p) => {
          const total = p.numerica ? totalDaPergunta(p, relatorios) : null;
          return (
            <div
              key={p.key}
              className="flex min-h-[92px] flex-col justify-between rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-gray-700 dark:bg-gray-900/60"
            >
              <p className="text-sm leading-snug text-gray-600 dark:text-gray-300">{p.titulo}</p>
              <p className="mt-2 text-xl font-bold tabular-nums text-gray-900 dark:text-gray-50">
                {total ? formatarValor(total.valor, p.tipo) : <Vazio />}
                {total && p.tipo === 'percent' ? (
                  <span className="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">média</span>
                ) : null}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function TabelaRespostas({
  relatorio,
  perguntas,
  mostrarContrato,
}: {
  relatorio: Relatorio;
  perguntas: Pergunta[];
  mostrarContrato: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-l-xl border border-r-0 border-gray-200 dark:border-gray-700">
      {mostrarContrato ? (
        <div className="border-b border-gray-200 bg-gray-50 px-5 py-2.5 text-sm font-semibold uppercase tracking-wide text-gray-700 dark:border-gray-700 dark:bg-gray-800/60 dark:text-gray-200">
          {relatorio.contractName}
          {relatorio.contractNumber ? (
            <span className="ml-2 font-normal normal-case text-gray-500 dark:text-gray-400">nº {relatorio.contractNumber}</span>
          ) : null}
        </div>
      ) : null}
      <table className="w-full text-base">
        <tbody>
          {perguntas.map((p, i) => {
            const r = relatorio.respostas[p.key];
            return (
              <tr
                key={p.key}
                className={i % 2 === 1 ? 'bg-gray-50/70 dark:bg-gray-800/30' : 'bg-transparent'}
              >
                <td className="px-5 py-3 text-gray-700 dark:text-gray-200">{p.titulo}</td>
                <td className="px-5 py-3 text-right align-top">
                  <span
                    className={`font-semibold text-gray-900 dark:text-gray-50 ${
                      typeof r?.valor === 'number' ? 'whitespace-nowrap text-lg tabular-nums' : ''
                    }`}
                  >
                    {typeof r?.valor === 'number' ? formatarValor(r.valor, p.tipo) : r?.resposta || <Vazio />}
                  </span>
                  {r?.complemento ? (
                    <span className="mt-0.5 block text-sm font-normal text-gray-500 dark:text-gray-400">{r.complemento}</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="border-t border-gray-200 px-5 py-2.5 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
        Preenchido por <span className="font-medium text-gray-700 dark:text-gray-300">{relatorio.responsavel || '—'}</span>
      </div>
    </div>
  );
}

export const qtdRelatorios = (n: number) =>
  n === 0 ? 'sem relatório nesta competência' : `${n} ${n === 1 ? 'relatório' : 'relatórios'}`;

/** Previsão por centro de custo: totais de cada contrato no período e as respostas mês a mês. */
export function PrevisaoObraPorCc({
  grupos,
  perguntas,
  noPeriodo,
  competencia,
  abertos,
  alternar,
}: {
  grupos: GrupoCc[];
  perguntas: Pergunta[];
  /** Relatórios que entram nos totais (competência escolhida). */
  noPeriodo: (r: Relatorio) => boolean;
  competencia: string;
  abertos: Set<string>;
  alternar: (key: string) => void;
}) {
  return (
    <div className="space-y-2">
      {grupos.map((cc) => (
        <div key={cc.key} className="rounded-xl border border-gray-200 dark:border-gray-700">
          <button
            type="button"
            onClick={() => alternar(cc.key)}
            aria-expanded={abertos.has(cc.key)}
            className="flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60"
          >
            <ChevronRight
              className={`h-5 w-5 shrink-0 text-gray-500 transition-transform ${abertos.has(cc.key) ? 'rotate-90' : ''}`}
            />
            <span className="truncate text-lg font-semibold uppercase text-gray-900 dark:text-gray-100">
              {cc.label}
            </span>
            <span className="shrink-0 text-sm text-gray-500 dark:text-gray-400">
              {cc.meses.length} {cc.meses.length === 1 ? 'mês' : 'meses'}
              {cc.contratos.length > 1 ? ` · ${cc.contratos.length} contratos` : ''}
            </span>
            <span className="ml-auto pl-2">
              <SeloPreenchido preenchido={ccPreenchido(cc, noPeriodo)} competencia={competencia} />
            </span>
          </button>
          {abertos.has(cc.key) && (
            <div className="space-y-3 border-t border-gray-200 py-4 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
              <div className="space-y-3 pr-4">
                {cc.contratos.map((ct) => {
                  const doMes = ct.relatorios.filter(noPeriodo);
                  return (
                  <PainelTotais
                    key={ct.contractId}
                    titulo={
                      cc.contratos.length > 1
                        ? `Total do contrato ${ct.contractName}${ct.contractNumber ? ` nº ${ct.contractNumber}` : ''}`
                        : 'Total do contrato'
                    }
                    competencia={competencia}
                    subtitulo={qtdRelatorios(doMes.length)}
                    perguntas={perguntas}
                    relatorios={doMes}
                  />
                  );
                })}
              </div>
              {cc.meses.map((mes) => (
                <div key={mes.key} className="rounded-l-xl border border-r-0 border-gray-200 dark:border-gray-700">
                  <button
                    type="button"
                    onClick={() => alternar(mes.key)}
                    aria-expanded={abertos.has(mes.key)}
                    className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60"
                  >
                    <ChevronRight
                      className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${abertos.has(mes.key) ? 'rotate-90' : ''}`}
                    />
                    <span className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Competência
                    </span>
                    <span className="truncate text-base font-semibold text-gray-900 dark:text-gray-100">
                      {mes.label}
                    </span>
                  </button>
                  {abertos.has(mes.key) && (
                    <div className="space-y-3 border-t border-gray-200 py-3 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                      {mes.relatorios.map((r) => (
                        <TabelaRespostas
                          key={`${r.contractId}-${r.entryId}`}
                          relatorio={r}
                          perguntas={perguntas}
                          mostrarContrato={cc.contratos.length > 1}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
