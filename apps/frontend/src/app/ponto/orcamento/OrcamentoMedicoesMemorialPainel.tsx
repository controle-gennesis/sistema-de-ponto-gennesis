'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ClipboardList, Plus } from 'lucide-react';
import {
  gradeTableCls,
  gradeTableRowTrCls,
  gradeTableViewportCls,
  gradeThStickyCls,
  gradeTituloSubtituloRowTrCls,
} from './orcamentoGradeCellClasses';
import { rotuloBoletim, type ItemMedivel, type MedicoesOrcamento } from './OrcamentoMedicoesBoletimPainel';
import { qtdPorLinhaDoItem, type LinhaMemorialMedicao } from './orcamentoMedicaoMemoria';
import { inputGradeCls } from './orcamentoGradeCellClasses';
import { OrcamentoBarraBoletins } from './OrcamentoBarraBoletins';
import api from '@/lib/api';

function lerNumero(txt: string): number | null {
  const t = txt.trim().replace(/\./g, '').replace(',', '.');
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

const EPS = 1e-6;
const num = (n: number, casas = 4) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: casas });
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
  /** Linhas do memorial de cálculo de cada item (esta aba é uma cópia delas, com as colunas dos boletins). */
  linhasPorItem: Record<string, LinhaMemorialMedicao[]>;
  /** Lança a quantidade medida de uma linha em um boletim (`null` apaga). */
  onLancar: (itemKey: string, idx: number, bmId: string, valor: number | null) => boolean;
  somenteLeitura?: boolean;
  /** Boletins (criar, editar, fechar, excluir) mudam aqui. */
  onChange: (next: MedicoesOrcamento) => void;
  usuarioNome?: string;
  /** Quando informado, os boletins (BM, período e valor com BDI) vão sozinhos para a aba Medição do contrato. */
  sincronizarContrato?: { contractId: string; orcamentoId: string; orcamentoNome: string; obra?: string } | null;
  /** Cores das linhas de serviço (título) e subtítulo — as mesmas da aba Orçamento. */
  estiloTitulo?: { className: string; style?: React.CSSProperties };
  estiloSubtitulo?: { className: string; style?: React.CSSProperties };
};

/**
 * Memória de Medições: cópia da memória de cálculo. Cada item mostra as suas linhas (ex.: «Engenheiro civil -
 * execução») e, em cada boletim, a quantidade medida de cada linha é digitada aqui. A aba Medições mostra a soma.
 */
export function OrcamentoMedicoesMemorialPainel({
  itens,
  medicoes,
  linhasPorItem,
  onLancar,
  somenteLeitura,
  onChange,
  usuarioNome,
  sincronizarContrato,
  estiloTitulo,
  estiloSubtitulo,
}: Props) {
  /** Célula em digitação: mantém o texto como a pessoa escreveu até sair do campo. */
  const [edicao, setEdicao] = useState<{ chave: string; texto: string } | null>(null);
  const boletins = medicoes.boletins;
  const busca = '';
  const [ativoId, setAtivoId] = useState<string | null>(null);
  /** Boletim em destaque na barra de cima (o último, se nenhum foi escolhido): só nele se digita. */
  const ativo = boletins.find((x) => x.id === ativoId) ?? boletins[boletins.length - 1] ?? null;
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

  // Manda os boletins para a aba Medição do contrato (só quem pode editar; espera 1,5 s depois da última mudança).
  const ultimoEnvio = useRef<string>('');
  useEffect(() => {
    if (!sincronizarContrato || somenteLeitura) return;
    const { contractId, orcamentoId, orcamentoNome, obra } = sincronizarContrato;
    const lista = boletins.map((b, i) => ({
      id: b.id,
      code: rotuloBoletim(b),
      periodStart: b.periodoInicio || null,
      periodEnd: b.periodoFim || null,
      value: r2(linhas.reduce((s, l) => s + (l.porBm[i] ?? 0) * l.it.puBdiDesc, 0)),
    }));
    const corpo = { orcamentoId, orcamentoNome, obra: obra ?? '', boletins: lista };
    const chave = `${contractId}|${JSON.stringify(corpo)}`;
    if (chave === ultimoEnvio.current) return;
    const t = setTimeout(() => {
      api
        .post(`/contracts/${contractId}/measurements/sync-from-orcamento`, corpo)
        .then(() => {
          ultimoEnvio.current = chave;
        })
        .catch((e) => console.warn('[Medições] Não foi possível enviar os boletins para o contrato:', e?.response?.data?.message ?? e));
    }, 1500);
    return () => clearTimeout(t);
  }, [sincronizarContrato, somenteLeitura, boletins, linhas]);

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
            Crie o primeiro boletim. Cada boletim ganha aqui as suas colunas de quantidade, % e valor.
          </p>
          {!somenteLeitura && (
            <button
              type="button"
              onClick={() => {
                const id = `bm-${Date.now().toString(36)}`;
                onChange({ ...medicoes, boletins: [{ id, numero: 1, periodo: '' }] });
                setAtivoId(id);
              }}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-red-900/15 transition hover:bg-red-700"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              Criar BM 1
            </button>
          )}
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
      <td className={`${bl} px-2 py-2.5 text-sm`}>
        <Moeda valor={x.acum} className={`font-semibold ${cls}`} />
      </td>
      <td className={`${bl} px-2 py-2.5`} />
      <td className={`${bl} px-2 py-2.5 text-sm`}>
        <Moeda valor={x.contrato - x.acum} className={`font-semibold ${cls}`} />
      </td>
    </>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <OrcamentoBarraBoletins
        medicoes={medicoes}
        onChange={onChange}
        ativoId={ativoId}
        onAtivar={setAtivoId}
        somenteLeitura={somenteLeitura}
        usuarioNome={usuarioNome}
      />

      <div className={gradeTableViewportCls}>
        <table className={`${gradeTableCls} min-w-full border-collapse bg-white dark:bg-gray-900`}>
          <thead>
            <tr className={`${gradeTableRowTrCls} [&>th]:!h-8 [&>th]:!min-h-0`}>
              <th rowSpan={2} className={`${thItem} w-[6.5rem] min-w-[6.5rem]`}>Item</th>
              {/* w-full: o espaço que sobra na tela vai para a Descrição; as outras colunas (Item incluído) ficam do tamanho do conteúdo. */}
              <th rowSpan={2} className={`${th} min-w-[260px] !w-full text-left`}>Descrição</th>
              <th rowSpan={2} className={th}>Unidade</th>
              <th rowSpan={2} className={th}>Quantidade</th>
              {boletins.map((b) => (
                <th key={`h-${b.id}`} colSpan={3} className={`${th} max-w-none`}>
                  {b.periodo?.trim() ? `${rotuloBoletim(b)} - ${b.periodo.trim()}` : rotuloBoletim(b)}
                </th>
              ))}
              <th colSpan={3} className={`${th} max-w-none`}>Acumulado</th>
              <th colSpan={2} className={`${th} max-w-none`}>Saldo</th>
            </tr>
            <tr className={`${gradeTableRowTrCls} [&>th]:!h-8 [&>th]:!min-h-0`}>
              {boletins.map((b) => (
                <React.Fragment key={`h2-${b.id}`}>
                  <th className={thSub}>Quantidade</th>
                  <th className={thSub}>Peso %</th>
                  <th className={thSub}>Valor (R$)</th>
                </React.Fragment>
              ))}
              <th className={thSub}>Quantidade</th>
              <th className={thSub}>Porcentagem</th>
              <th className={thSub}>Valor (R$)</th>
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
                            sb.linhas.map((l) => {
                              const linhasMem = linhasPorItem[l.it.key] ?? [];
                              const porLinha = qtdPorLinhaDoItem(l.it.key, linhasMem, medicoes);
                              const kM = `m:${l.it.key}`;
                              const memAberto = !fechados.has(kM);
                              return (
                                <React.Fragment key={l.it.key}>
                                  {/* Composição: peso, unidade e total medido de cada boletim (faixa cinza, como no Excel). */}
                                  <tr
                                    className={`font-semibold [&>td]:border-b [&>td]:border-gray-200 dark:[&>td]:border-gray-700 ${
                                      l.excedeu ? 'bg-red-50 dark:bg-red-950/40' : 'bg-gray-100 dark:bg-gray-800'
                                    }`}
                                  >
                                    <td className={`${tdBase} text-center font-semibold`}>{l.it.numero}</td>
                                    <td
                                      className={`${tdBase} ${bSub} min-w-[260px] max-w-[min(520px,55vw)] truncate font-semibold`}
                                      title={l.it.descricao}
                                    >
                                      <span className="flex items-center gap-1.5">
                                        {linhasMem.length > 0 ? (
                                          <button
                                            type="button"
                                            onClick={() => alternar(kM)}
                                            className="-mx-0.5 shrink-0 rounded p-0.5 text-gray-600 hover:bg-gray-200 dark:text-gray-300 dark:hover:bg-gray-700"
                                            aria-label={memAberto ? 'Recolher linhas do memorial' : 'Mostrar linhas do memorial'}
                                            aria-expanded={memAberto}
                                            title={memAberto ? 'Recolher linhas do memorial' : 'Mostrar linhas do memorial'}
                                          >
                                            <ChevronDown
                                              className={`h-4 w-4 transition-transform duration-200 ${memAberto ? 'rotate-0' : '-rotate-90'}`}
                                              aria-hidden
                                            />
                                          </button>
                                        ) : (
                                          <span className="inline-block h-4 w-4 shrink-0" aria-hidden />
                                        )}
                                        <span className="truncate">{l.it.descricao}</span>
                                      </span>
                                    </td>
                                    <td className={`${tdBase} ${bSub} text-center`}>{l.it.und}</td>
                                    <td className={`${tdBase} ${bSub} text-center`}>{num(l.it.qtd)}</td>
                                    {boletins.map((b, i) => {
                                      const q = l.porBm[i];
                                      return (
                                        <React.Fragment key={`c-${l.it.key}-${b.id}`}>
                                          <td className={`${tdBase} ${bSub} text-center`}>{num(q)}</td>
                                          <td className={`${tdBase} ${bSub} text-center`}>
                                            {q && l.it.qtd > 0 ? pct(q / l.it.qtd) : '0%'}
                                          </td>
                                          <td className={`${tdBase} ${bSub}`}>
                                            <Moeda valor={q * l.it.puBdiDesc} />
                                          </td>
                                        </React.Fragment>
                                      );
                                    })}
                                    <td className={`${tdBase} ${bSub} text-center font-semibold`}>{num(l.acumulado)}</td>
                                    <td
                                      className={`${tdBase} ${bSub} text-center ${l.excedeu ? 'font-bold text-red-700 dark:text-red-300' : l.acumulado > 0 && l.acumulado >= l.it.qtd - 1e-9 ? 'bg-green-100 font-bold text-green-700 dark:bg-green-900/40 dark:text-green-300' : ''}`}
                                    >
                                      {l.it.qtd > 0 ? pct(l.acumulado / l.it.qtd) : '0,00%'}
                                    </td>
                                    <td className={`${tdBase} ${bSub}`}>
                                      <Moeda valor={l.acumulado * l.it.puBdiDesc} />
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
                                  {/* Linhas do memorial de cálculo, logo abaixo da composição: aqui se digita a medição. */}
                                  {memAberto && linhasMem.map((ln) => {
                                    const porBmLinha = boletins.map((b) => porLinha[String(ln.idx)]?.[b.id] ?? 0);
                                    const acumLinha = porBmLinha.reduce((s, q) => s + q, 0);
                                    const saldoLinha = ln.qtd - acumLinha;
                                    return (
                                      <tr
                                        key={`ln-${l.it.key}-${ln.idx}`}
                                        className="bg-white [&>td]:border-b [&>td]:border-gray-200 dark:bg-gray-900 dark:[&>td]:border-gray-700"
                                      >
                                        <td
                                          className={`${tdBase} max-w-[8rem] truncate text-center`}
                                          title={ln.detalhes || undefined}
                                        >
                                          {ln.detalhes}
                                        </td>
                                        <td
                                          className={`${tdBase} ${bSub} min-w-[260px] max-w-[min(520px,55vw)] truncate pl-8`}
                                          title={ln.descricao}
                                        >
                                          {ln.descricao || <span className="text-gray-400">(linha sem descrição)</span>}
                                        </td>
                                        <td className={`${tdBase} ${bSub} text-center`}>{l.it.und}</td>
                                        <td className={`${tdBase} ${bSub} text-center`}>{num(ln.qtd)}</td>
                                        {boletins.map((b, i) => {
                                          const q = porBmLinha[i];
                                          const chave = `${l.it.key}|${ln.idx}|${b.id}`;
                                          // Linha já 100% medida (somando os boletins): nada mais a lançar nela, a não ser reduzir o que este boletim já tem.
                                          const completa = !q && acumLinha >= ln.qtd - 1e-9;
                                          const travado = !!somenteLeitura || !!b.fechado || ln.qtd <= 0 || b.id !== ativo?.id || completa;
                                          return (
                                            <React.Fragment key={`lc-${chave}`}>
                                              <td className={`p-0 ${bSub}`}>
                                                <input
                                                  value={edicao?.chave === chave ? edicao.texto : q ? num(q) : travado ? '0,00' : ''}
                                                  disabled={travado}
                                                  inputMode="decimal"
                                                  title={
                                                    ln.qtd <= 0
                                                      ? 'Esta linha não tem quantidade no memorial de cálculo'
                                                      : b.fechado
                                                        ? 'Boletim fechado'
                                                        : completa
                                                          ? 'Esta linha já foi totalmente medida'
                                                        : b.id !== ativo?.id
                                                          ? `Selecione o ${rotuloBoletim(b)} na barra de cima para lançar`
                                                          : undefined
                                                  }
                                                  onFocus={() => setEdicao({ chave, texto: q ? num(q) : '' })}
                                                  onChange={(e) => {
                                                    const texto = e.target.value;
                                                    const valor = lerNumero(texto);
                                                    // Letras e símbolos não entram; valor que passa do limite também não.
                                                    if (texto.trim() !== '' && valor == null) return;
                                                    if (onLancar(l.it.key, ln.idx, b.id, valor)) setEdicao({ chave, texto });
                                                  }}
                                                  onBlur={() => setEdicao(null)}
                                                  className={`${inputGradeCls} min-w-[6.5rem] text-center tabular-nums text-gray-900 disabled:cursor-not-allowed disabled:opacity-100 disabled:[-webkit-text-fill-color:currentColor] dark:text-gray-100`}
                                                />
                                              </td>
                                              <td className={`${tdBase} ${bSub} text-center`}>
                                                {q && ln.qtd > 0 ? pct(q / ln.qtd) : '0%'}
                                              </td>
                                              <td className={`${tdBase} ${bSub}`}>
                                                <Moeda valor={q * l.it.puBdiDesc} />
                                              </td>
                                            </React.Fragment>
                                          );
                                        })}
                                        <td className={`${tdBase} ${bSub} text-center`}>{num(acumLinha)}</td>
                                        <td className={`${tdBase} ${bSub} text-center ${acumLinha > 0 && acumLinha >= ln.qtd - 1e-9 ? 'bg-green-100 font-bold text-green-700 dark:bg-green-900/40 dark:text-green-300' : ''}`}>
                                          {ln.qtd > 0 ? pct(acumLinha / ln.qtd) : '0,00%'}
                                        </td>
                                        <td className={`${tdBase} ${bSub}`}>
                                          <Moeda valor={acumLinha * l.it.puBdiDesc} />
                                        </td>
                                        <td className={`${tdBase} ${bSub} text-center`}>{num(saldoLinha)}</td>
                                        <td className={`${tdBase} ${bSub}`}>
                                          <Moeda valor={saldoLinha * l.it.puBdiDesc} />
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </React.Fragment>
                              );
                            })}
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
