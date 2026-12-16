'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ClipboardList, Search } from 'lucide-react';
import {
  gradeTableCls,
  gradeTableRowTrCls,
  gradeTableViewportCls,
  gradeThStickyCls,
  gradeTituloSubtituloRowTrCls,
} from './orcamentoGradeCellClasses';
import { rotuloBoletim, type ItemMedivel, type MedicoesOrcamento } from './OrcamentoMedicoesBoletimPainel';

const EPS = 1e-6;
const num = (n: number, casas = 4) => n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas });
const pct = (n: number) => `${(n * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function Moeda({ valor, className }: { valor: number; className?: string }) {
  return (
    <div className={`flex w-full items-baseline justify-between gap-1.5 px-0.5 tabular-nums ${className ?? ''}`}>
      <span className="shrink-0 opacity-80">R$</span>
      <span className="shrink-0 whitespace-nowrap text-right">
        {r2(valor).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </span>
    </div>
  );
}

type Props = {
  itens: ItemMedivel[];
  medicoes: MedicoesOrcamento;
  /** Cores das linhas de serviço (título) e subtítulo — as mesmas da aba Orçamento. */
  estiloTitulo?: { className: string; style?: React.CSSProperties };
  estiloSubtitulo?: { className: string; style?: React.CSSProperties };
};

/**
 * Memória de cálculo das medições: cada item do orçamento com o que foi medido em CADA boletim
 * (quantidade, % e valor), o acumulado e o saldo. Só leitura — os lançamentos ficam na aba Medições.
 */
export function OrcamentoMedicoesMemorialPainel({ itens, medicoes, estiloTitulo, estiloSubtitulo }: Props) {
  const boletins = medicoes.boletins;
  const [busca, setBusca] = useState('');
  const [fechados, setFechados] = useState<Set<string>>(new Set());

  const linhas = useMemo(
    () =>
      itens.map((it) => {
        const porBm = boletins.map((b) => medicoes.qtd[it.key]?.[b.id] ?? 0);
        const acumulado = porBm.reduce((s, q) => s + q, 0);
        const saldo = it.qtd - acumulado;
        return { it, porBm, acumulado, saldo, excedeu: acumulado - it.qtd > EPS };
      }),
    [itens, medicoes, boletins]
  );

  const grupos = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const filtradas = linhas.filter(
      (l) =>
        !termo ||
        l.it.numero.toLowerCase().includes(termo) ||
        l.it.descricao.toLowerCase().includes(termo) ||
        l.it.codigo.toLowerCase().includes(termo)
    );
    type Soma = { contrato: number; acum: number; porBm: number[] };
    const nova = (): Soma => ({ contrato: 0, acum: 0, porBm: boletins.map(() => 0) });
    const somar = (x: Soma, l: (typeof linhas)[number]) => {
      x.contrato += l.it.qtd * l.it.puBdiDesc;
      x.acum += l.acumulado * l.it.puBdiDesc;
      l.porBm.forEach((q, i) => {
        x.porBm[i] += q * l.it.puBdiDesc;
      });
    };
    type Sub = Soma & { numero: string; nome: string; linhas: typeof linhas };
    type Serv = Soma & { servico: string; servicoNumero: string; subs: Sub[] };
    const mapa = new Map<string, Serv>();
    for (const l of filtradas) {
      const k = `${l.it.servicoNumero}|${l.it.servico}`;
      let g = mapa.get(k);
      if (!g) {
        g = { servico: l.it.servico, servicoNumero: l.it.servicoNumero, subs: [], ...nova() };
        mapa.set(k, g);
      }
      let sb = g.subs.find((x) => x.numero === l.it.subtituloNumero && x.nome === l.it.subtitulo);
      if (!sb) {
        sb = { numero: l.it.subtituloNumero, nome: l.it.subtitulo, linhas: [], ...nova() };
        g.subs.push(sb);
      }
      sb.linhas.push(l);
      somar(g, l);
      somar(sb, l);
    }
    return Array.from(mapa.values());
  }, [linhas, busca, boletins]);

  const alternar = (k: string) =>
    setFechados((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  if (boletins.length === 0) {
    return (
      <div className="flex h-full min-h-[60vh] w-full flex-1 items-center justify-center p-3 sm:p-4">
        <div role="status" className="flex flex-col items-center justify-center px-5 py-12 text-center">
          <div className="mb-5 flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-red-600/[0.12] ring-1 ring-red-600/20 dark:bg-red-500/15 dark:ring-red-500/25">
            <ClipboardList className="h-7 w-7 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
          </div>
          <h3 className="text-base font-semibold tracking-tight text-gray-900 dark:text-gray-50">Nenhuma medição criada</h3>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-gray-600 dark:text-gray-400">
            Crie um boletim na aba Medições. Cada boletim ganha aqui as suas colunas de quantidade, % e valor.
          </p>
        </div>
      </div>
    );
  }

  const thBase = `${gradeThStickyCls} w-[1%] min-w-[6rem] max-w-[10rem] whitespace-normal break-words px-2 py-1.5 text-center text-[11px] font-semibold uppercase leading-tight tracking-wide`;
  const thLinha = '!shadow-[inset_1px_0_0_0_rgb(209_213_219),inset_0_-1px_0_0_rgb(209_213_219)] dark:!shadow-[inset_1px_0_0_0_rgb(75_85_99),inset_0_-1px_0_0_rgb(75_85_99)]';
  const thSemLinhaEsq = '!shadow-[inset_0_-1px_0_0_rgb(209_213_219)] dark:!shadow-[inset_0_-1px_0_0_rgb(75_85_99)]';
  const th = `${thBase} ${thLinha}`;
  const thItem = `${thBase} ${thSemLinhaEsq}`;
  /** Segunda linha do cabeçalho: fica logo abaixo da primeira ao rolar (2rem). */
  const thSub = `${th} !top-8`;
  const tdBase = 'px-3 py-2.5 align-middle text-sm tabular-nums whitespace-nowrap text-gray-900 dark:text-gray-100';
  const bTitulo = 'border-l border-red-500/30 dark:border-red-900/40';
  const bSub = 'border-l border-gray-200 dark:border-gray-700';
  /** Colunas à direita do título/subtítulo: por boletim (qtd, %, valor), acumulado (qtd, %) e saldo (qtd, R$). */
  const resumoGrupo = (x: { contrato: number; acum: number; porBm: number[] }, cls: string, bl: string) => (
    <>
      {boletins.map((b, i) => (
        <React.Fragment key={`g-${b.id}`}>
          <td className={`${bl} px-2 py-2.5`} />
          <td className={`${bl} px-2 py-2.5 text-center text-sm font-semibold tabular-nums ${cls}`}>
            {pct(x.contrato > 0 ? x.porBm[i] / x.contrato : 0)}
          </td>
          <td className={`${bl} px-2 py-2.5 text-sm`}>
            <Moeda valor={x.porBm[i]} className={`font-semibold ${cls}`} />
          </td>
        </React.Fragment>
      ))}
      <td className={`${bl} px-2 py-2.5`} />
      <td className={`${bl} px-2 py-2.5 text-center text-sm font-semibold tabular-nums ${cls}`}>
        {pct(x.contrato > 0 ? x.acum / x.contrato : 0)}
      </td>
      <td className={`${bl} px-2 py-2.5`} />
      <td className={`${bl} px-2 py-2.5 text-sm`}>
        <Moeda valor={x.contrato - x.acum} className={`font-semibold ${cls}`} />
      </td>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar item"
            className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-50"
          />
        </div>
        <span className="text-xs text-gray-500 dark:text-gray-400">
          {boletins.length} {boletins.length === 1 ? 'medição' : 'medições'}. Os lançamentos são feitos na aba Medições.
        </span>
      </div>

      <div className={gradeTableViewportCls}>
        <table className={`${gradeTableCls} min-w-full border-collapse bg-white dark:bg-gray-900`}>
          <thead>
            <tr className={`${gradeTableRowTrCls} [&>th]:!h-8 [&>th]:!min-h-0`}>
              <th rowSpan={2} className={`${thItem} w-[6.5rem] min-w-[6.5rem]`}>Item</th>
              <th rowSpan={2} className={`${th} min-w-[260px] text-left`}>Descrição</th>
              <th rowSpan={2} className={th}>Unidade</th>
              <th rowSpan={2} className={th}>Quantidade</th>
              {boletins.map((b) => (
                <th key={`h-${b.id}`} colSpan={3} className={`${th} max-w-none`}>
                  {rotuloBoletim(b)}
                </th>
              ))}
              <th colSpan={2} className={`${th} max-w-none`}>Acumulado</th>
              <th colSpan={2} className={`${th} max-w-none`}>Saldo</th>
            </tr>
            <tr className={`${gradeTableRowTrCls} [&>th]:!h-8 [&>th]:!min-h-0`}>
              {boletins.map((b) => (
                <React.Fragment key={`h2-${b.id}`}>
                  <th className={thSub}>Quantidade</th>
                  <th className={thSub}>Porcentagem</th>
                  <th className={thSub}>Valor</th>
                </React.Fragment>
              ))}
              <th className={thSub}>Quantidade</th>
              <th className={thSub}>Porcentagem</th>
              <th className={thSub}>Quantidade</th>
              <th className={thSub}>Valor (R$)</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const kS = `s:${g.servicoNumero}|${g.servico}`;
              const servicoAberto = !fechados.has(kS);
              return (
                <React.Fragment key={kS}>
                  <tr
                    className={`${estiloTitulo?.className ?? 'bg-red-600 dark:bg-red-950/90'} ${gradeTableRowTrCls} ${gradeTituloSubtituloRowTrCls} cursor-pointer`}
                    style={estiloTitulo?.style}
                    onClick={() => alternar(kS)}
                  >
                    <td className="px-3 py-2.5 text-center text-sm font-bold tabular-nums text-white">{g.servicoNumero}</td>
                    <td colSpan={3} className={`px-3 py-2.5 ${bTitulo}`}>
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-white">
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 transition-transform duration-200 ${servicoAberto ? 'rotate-0' : '-rotate-90'}`}
                          aria-hidden
                        />
                        {g.servico}
                      </span>
                    </td>
                    {resumoGrupo(g, 'text-white', bTitulo)}
                  </tr>
                  {servicoAberto &&
                    g.subs.map((sb, sbIdx) => {
                      const kB = `b:${g.servicoNumero}|${sb.numero}|${sb.nome}`;
                      const subAberto = !fechados.has(kB);
                      return (
                        <React.Fragment key={kB}>
                          <tr
                            className={`${estiloSubtitulo?.className ?? 'border-b border-gray-200/90 bg-slate-200/90 dark:border-gray-800 dark:bg-gray-900'} ${sbIdx === 0 ? '!border-t-0 [&>td]:!border-t-0' : ''} ${gradeTableRowTrCls} ${gradeTituloSubtituloRowTrCls} cursor-pointer`}
                            style={estiloSubtitulo?.style}
                            onClick={() => alternar(kB)}
                          >
                            <td className="px-3 py-2.5 text-center text-xs font-semibold tabular-nums text-gray-800 dark:text-gray-200">
                              {sb.numero}
                            </td>
                            <td colSpan={3} className={`px-3 py-2.5 ${bSub}`}>
                              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-800 sm:text-xs dark:text-gray-200">
                                <ChevronDown
                                  className={`h-4 w-4 shrink-0 transition-transform duration-200 ${subAberto ? 'rotate-0' : '-rotate-90'}`}
                                  aria-hidden
                                />
                                {sb.nome}
                              </span>
                            </td>
                            {resumoGrupo(sb, 'text-gray-900 dark:text-gray-100', bSub)}
                          </tr>
                          {subAberto &&
                            sb.linhas.map((l) => (
                              <tr
                                key={l.it.key}
                                className={`border-b border-gray-100/90 hover:bg-gray-50/90 dark:border-gray-700/90 dark:hover:bg-gray-800/95 [&>td]:border-b [&>td]:border-gray-200 dark:[&>td]:border-gray-700 ${gradeTableRowTrCls} ${
                                  l.excedeu ? 'bg-red-50 dark:bg-red-950/40' : 'bg-white dark:bg-gray-800'
                                }`}
                              >
                                <td className={`${tdBase} text-center font-medium`}>{l.it.numero}</td>
                                <td
                                  className={`${tdBase} ${bSub} min-w-[260px] max-w-[min(520px,55vw)] truncate`}
                                  title={l.it.descricao}
                                >
                                  {l.it.descricao}
                                </td>
                                <td className={`${tdBase} ${bSub} text-center`}>{l.it.und}</td>
                                <td className={`${tdBase} ${bSub} text-center`}>{num(l.it.qtd)}</td>
                                {boletins.map((b, i) => {
                                  const q = l.porBm[i];
                                  return (
                                    <React.Fragment key={`c-${l.it.key}-${b.id}`}>
                                      <td className={`${tdBase} ${bSub} text-center`}>{q ? num(q) : '0,00'}</td>
                                      <td className={`${tdBase} ${bSub} text-center`}>
                                        {q && l.it.qtd > 0 ? pct(q / l.it.qtd) : '0,00%'}
                                      </td>
                                      <td className={`${tdBase} ${bSub}`}>
                                        <Moeda valor={q * l.it.puBdiDesc} />
                                      </td>
                                    </React.Fragment>
                                  );
                                })}
                                <td className={`${tdBase} ${bSub} text-center font-semibold`}>{num(l.acumulado)}</td>
                                <td
                                  className={`${tdBase} ${bSub} text-center ${l.excedeu ? 'font-bold text-red-700 dark:text-red-300' : ''}`}
                                >
                                  {l.it.qtd > 0 ? pct(l.acumulado / l.it.qtd) : '0,00%'}
                                </td>
                                <td
                                  className={`${tdBase} ${bSub} text-center ${l.saldo < -EPS ? 'text-red-700 dark:text-red-300' : ''}`}
                                >
                                  {num(l.saldo)}
                                </td>
                                <td className={`${tdBase} ${bSub}`}>
                                  <Moeda valor={l.saldo * l.it.puBdiDesc} />
                                </td>
                              </tr>
                            ))}
                        </React.Fragment>
                      );
                    })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
