'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { Loading } from '@/components/ui/Loading';

/** Previsões (POC E2, req 45): análise preditiva de demanda e custo das OS, com margem de incerteza. Fica em Relatórios e Análises. */

type Opt = { value: string; label: string };
type Prev = {
  ok: boolean;
  reason?: string;
  objeto: string;
  medida: 'qtd' | 'custo' | 'material';
  generatedAt: string;
  warnings: string[];
  options: { tipos: Opt[]; imoveis: Opt[] };
  periodoProjetado?: { de: string; ate: string };
  dadosUsados?: { meses: number; de: string; ate: string; ordens: number; orcamentosAprovados: number };
  metodo?: {
    nome: string;
    descricao: string;
    tendenciaPorMes: number;
    sazonalidade: { mes: string; indice: number }[] | null;
    mesPico: { mes: string; indice: number } | null;
    mesVale: { mes: string; indice: number } | null;
  };
  confianca?: { nivel: 'alta' | 'media' | 'baixa'; erroConferencia: number | null; mesesConferidos: number };
  correlacaoQtdCusto?: number | null;
  historico?: { mes: string; label: string; valor: number; ajustado: number }[];
  previsao?: { mes: string; label: string; previsto: number; minimo: number; maximo: number }[];
  totalPrevisto?: number;
  recorrencias?: { imovel: string; tipo: string; ocorrencias: number; intervaloMedioDias: number; ultima: string; proximaEstimada: string; vencida: boolean }[];
  materiais?: { descricao: string; unidade: string; quantidade: number; valor: number }[];
  prazos?: { tipo: string; concluidas: number; diasMedios: number; dentroDoPrazo: number | null }[];
  aviso?: string;
};

const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800';
const inputClass =
  'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const th = 'px-2 py-1.5 text-left text-xs font-semibold text-gray-600 dark:text-gray-300';
const td = 'px-2 py-1.5 text-sm text-gray-800 dark:text-gray-100';
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
const NIVEL = { alta: 'Alta', media: 'Média', baixa: 'Baixa' } as const;
const NIVEL_COR = {
  alta: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  media: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  baixa: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
} as const;

function Chart({ d }: { d: Prev }) {
  const hist = d.historico ?? [];
  const prev = d.previsao ?? [];
  const money = d.medida !== 'qtd';
  const fmt = (n: number) => (money ? brl(n) : n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
  const W = 860;
  const H = 280;
  const L = money ? 78 : 44;
  const R = 16;
  const T = 14;
  const B = 34;
  const all = [...hist.map((h) => h.valor), ...prev.map((p) => p.maximo)];
  const max = Math.max(1, ...all) * 1.08;
  const n = hist.length + prev.length;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, n - 1);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const histPath = hist.map((h, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(h.valor).toFixed(1)}`).join(' ');
  const off = hist.length;
  const lastH = hist[hist.length - 1];
  const prevPath = [`M${x(off - 1).toFixed(1)},${y(lastH.valor).toFixed(1)}`, ...prev.map((p, i) => `L${x(off + i).toFixed(1)},${y(p.previsto).toFixed(1)}`)].join(' ');
  const band =
    prev.map((p, i) => `${i ? 'L' : 'M'}${x(off + i).toFixed(1)},${y(p.maximo).toFixed(1)}`).join(' ') +
    ' ' +
    [...prev].reverse().map((p, i) => `L${x(off + prev.length - 1 - i).toFixed(1)},${y(p.minimo).toFixed(1)}`).join(' ') +
    ' Z';
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const step = Math.ceil(n / 10);
  const [hover, setHover] = useState<number | null>(null);
  const items = [...hist.map((h) => ({ label: h.label, txt: `${h.label}: ${fmt(h.valor)} (real)` })), ...prev.map((p) => ({ label: p.label, txt: `${p.label}: ${fmt(p.previsto)} (previsto, de ${fmt(p.minimo)} a ${fmt(p.maximo)})` }))];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Gráfico de ${d.medida === 'qtd' ? 'quantidade' : d.medida === 'custo' ? 'custo' : 'materiais'} por mês, histórico e previsão`} data-prev-chart>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="stroke-gray-200 dark:stroke-gray-700" strokeWidth={1} />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" className="fill-gray-500 text-[10px]">{money ? brl(t) : Math.round(t)}</text>
          </g>
        ))}
        {[...hist, ...prev].map((p, i) =>
          i % step === 0 || i === n - 1 ? (
            <text key={p.mes} x={x(i)} y={H - 12} textAnchor="middle" className="fill-gray-500 text-[10px]">{p.label}</text>
          ) : null
        )}
        <line x1={x(off - 0.5)} x2={x(off - 0.5)} y1={T} y2={H - B} className="stroke-gray-300 dark:stroke-gray-600" strokeDasharray="3 3" />
        <path d={band} className="fill-blue-500/15" />
        <path d={histPath} fill="none" className="stroke-gray-700 dark:stroke-gray-200" strokeWidth={2} strokeLinejoin="round" />
        <path d={prevPath} fill="none" className="stroke-blue-600" strokeWidth={2} strokeDasharray="6 4" />
        {prev.map((p, i) => (
          <circle key={p.mes} cx={x(off + i)} cy={y(p.previsto)} r={3.5} className="fill-blue-600 stroke-white dark:stroke-gray-800" strokeWidth={2} />
        ))}
        {items.map((it, i) => (
          <rect key={i} x={x(i) - (W - L - R) / Math.max(1, n - 1) / 2} y={T} width={(W - L - R) / Math.max(1, n - 1)} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="stroke-gray-400" strokeWidth={1} />}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-gray-600 dark:text-gray-300">
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-5 bg-gray-700 dark:bg-gray-200" />Histórico</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-blue-600" />Previsão</span>
        <span className="inline-flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-sm bg-blue-500/20" />Margem de 95%</span>
        <span className="ml-auto min-h-[1rem] font-medium text-gray-800 dark:text-gray-100" aria-live="polite">{hover !== null ? items[hover].txt : ''}</span>
      </div>
    </div>
  );
}

export function GestaoOsPrevisoes() {
  const [medida, setMedida] = useState<'qtd' | 'custo' | 'material'>('qtd');
  const [agrupar, setAgrupar] = useState<'geral' | 'tipo' | 'imovel'>('geral');
  const [alvo, setAlvo] = useState('');
  const [horizonte, setHorizonte] = useState(6);
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['gestao-os-previsao', medida, agrupar, alvo, horizonte],
    queryFn: async () =>
      (await api.get('/gestao-os/previsao', { params: { medida, agrupar, alvo: agrupar === 'geral' ? undefined : alvo || undefined, horizonte } })).data.data as Prev,
    placeholderData: (prev) => prev,
  });
  const d = data;
  const money = medida !== 'qtd';
  const fmt = (n: number) => (money ? brl(n) : n.toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
  const options = agrupar === 'tipo' ? d?.options.tipos : agrupar === 'imovel' ? d?.options.imoveis : [];
  return (
    <section className="space-y-4" data-previsoes>
      <div>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Previsões de demanda e custo</h2>
        <p className="text-sm text-gray-600 dark:text-gray-400">Projeção com base no histórico das OS: tendência, sazonalidade, recorrência e margem de incerteza.</p>
      </div>
      <section className={`${card} flex flex-wrap items-end gap-3`}>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">O que projetar</span>
          <select className={inputClass} aria-label="O que projetar" value={medida} onChange={(e) => setMedida(e.target.value as 'qtd' | 'custo' | 'material')}>
            <option value="qtd">Demanda (quantidade de OS)</option>
            <option value="custo">Custo (orçamentos aprovados)</option>
            <option value="material">Materiais consumidos (R$)</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Recorte</span>
          <select className={inputClass} aria-label="Recorte" value={agrupar} onChange={(e) => { setAgrupar(e.target.value as 'geral' | 'tipo' | 'imovel'); setAlvo(''); }}>
            <option value="geral">Todas as OS</option>
            <option value="tipo">Por tipo de serviço</option>
            <option value="imovel">Por imóvel</option>
          </select>
        </label>
        {agrupar !== 'geral' && (
          <label className="text-sm">
            <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">{agrupar === 'tipo' ? 'Tipo' : 'Imóvel'}</span>
            <select className={inputClass} aria-label="Item do recorte" value={alvo} onChange={(e) => setAlvo(e.target.value)}>
              <option value="">Escolha…</option>
              {(options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
        )}
        <label className="text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Meses à frente</span>
          <select className={inputClass} aria-label="Meses à frente" value={horizonte} onChange={(e) => setHorizonte(Number(e.target.value))}>
            {[3, 6, 9, 12].map((m) => <option key={m} value={m}>{m} meses</option>)}
          </select>
        </label>
        {isFetching && <span className="pb-2 text-xs text-gray-500">Calculando…</span>}
      </section>

      {isLoading || !d ? (
        <Loading message="Calculando previsão..." size="md" />
      ) : !d.ok ? (
        <section className={`${card} text-sm text-gray-700 dark:text-gray-200`} data-prev-erro>{d.reason}</section>
      ) : (
        <>
          <section className={`${card} space-y-3`} data-prev-resultado>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">{d.objeto}</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {medida === 'custo' ? 'Custo mensal' : medida === 'material' ? 'Gasto mensal com materiais' : 'Quantidade mensal de OS'} · previsão de <b>{d.previsao![0].label}</b> a <b>{d.previsao![d.previsao!.length - 1].label}</b>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-sm">
                <span className={`rounded-full px-3 py-1 font-semibold ${NIVEL_COR[d.confianca!.nivel]}`} data-prev-confianca>Confiança {NIVEL[d.confianca!.nivel]}</span>
                <span className="rounded-full bg-gray-100 px-3 py-1 font-semibold text-gray-800 dark:bg-gray-700 dark:text-gray-100">Total previsto: {fmt(d.totalPrevisto!)}</span>
              </div>
            </div>
            <Chart d={d} />
            {d.warnings.map((w) => (
              <p key={w} className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">{w}</p>
            ))}
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead><tr className="border-b border-gray-200 dark:border-gray-700"><th className={th}>Mês</th><th className={th}>Previsto</th><th className={th}>Mínimo (95%)</th><th className={th}>Máximo (95%)</th></tr></thead>
                <tbody>
                  {d.previsao!.map((p) => (
                    <tr key={p.mes} className="border-b border-gray-100 dark:border-gray-700/60">
                      <td className={td}>{p.label}</td><td className={`${td} font-semibold`}>{fmt(p.previsto)}</td><td className={td}>{fmt(p.minimo)}</td><td className={td}>{fmt(p.maximo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className={`${card} grid gap-4 md:grid-cols-2`}>
            <div className="space-y-1 text-sm text-gray-700 dark:text-gray-200">
              <h4 className="font-semibold text-gray-900 dark:text-gray-100">Dados usados</h4>
              <p>{d.dadosUsados!.ordens} OS e {d.dadosUsados!.orcamentosAprovados} orçamentos aprovados, de {d.dadosUsados!.de} a {d.dadosUsados!.ate} ({d.dadosUsados!.meses} meses completos).</p>
              <p>OS canceladas ficam de fora. O mês em andamento não entra, porque ainda está incompleto.</p>
              {d.correlacaoQtdCusto !== null && d.correlacaoQtdCusto !== undefined && (
                <p>Relação entre quantidade e custo no histórico: <b>{d.correlacaoQtdCusto.toLocaleString('pt-BR')}</b> (de −1 a 1; quanto mais perto de 1, mais o custo acompanha a demanda).</p>
              )}
            </div>
            <div className="space-y-1 text-sm text-gray-700 dark:text-gray-200">
              <h4 className="font-semibold text-gray-900 dark:text-gray-100">Como foi calculado</h4>
              <p><b>{d.metodo!.nome}.</b> {d.metodo!.descricao}</p>
              <p>Tendência: {d.metodo!.tendenciaPorMes >= 0 ? '+' : ''}{d.metodo!.tendenciaPorMes.toLocaleString('pt-BR')} por mês.</p>
              {d.metodo!.mesPico && d.metodo!.mesVale && (
                <p>Sazonalidade: mês mais alto é <b>{d.metodo!.mesPico.mes}</b> (índice {d.metodo!.mesPico.indice.toLocaleString('pt-BR')}) e o mais baixo é <b>{d.metodo!.mesVale.mes}</b> (índice {d.metodo!.mesVale.indice.toLocaleString('pt-BR')}).</p>
              )}
              <p>
                Conferência: o modelo foi testado "prevendo" os últimos {d.confianca!.mesesConferidos} meses já conhecidos
                {d.confianca!.erroConferencia !== null ? <> e errou em média <b>{d.confianca!.erroConferencia.toLocaleString('pt-BR')}%</b>.</> : <>, mas o histórico é curto demais para medir o erro.</>}
              </p>
            </div>
          </section>

          {d.metodo!.sazonalidade && (
            <section className={card}>
              <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Sazonalidade por mês (1,00 = mês médio)</h4>
              <div className="grid grid-cols-6 gap-2 md:grid-cols-12">
                {d.metodo!.sazonalidade.map((s) => (
                  <div key={s.mes} className="rounded-lg border border-gray-200 p-2 text-center text-xs dark:border-gray-700">
                    <div className="text-gray-500">{s.mes}</div>
                    <div className={`text-sm font-semibold ${s.indice >= 1.15 ? 'text-red-600' : s.indice <= 0.85 ? 'text-blue-600' : 'text-gray-800 dark:text-gray-100'}`}>{s.indice.toLocaleString('pt-BR')}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className={card}>
            <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Recorrência: mesmo serviço repetido no mesmo imóvel (3 vezes ou mais)</h4>
            {d.recorrencias!.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-gray-400">Nenhuma recorrência encontrada neste recorte.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead><tr className="border-b border-gray-200 dark:border-gray-700"><th className={th}>Imóvel</th><th className={th}>Serviço</th><th className={th}>Vezes</th><th className={th}>A cada (dias)</th><th className={th}>Última</th><th className={th}>Próxima estimada</th></tr></thead>
                  <tbody>
                    {d.recorrencias!.map((r) => (
                      <tr key={`${r.imovel}-${r.tipo}`} className="border-b border-gray-100 dark:border-gray-700/60">
                        <td className={td}>{r.imovel}</td><td className={td}>{r.tipo}</td><td className={td}>{r.ocorrencias}</td><td className={td}>{r.intervaloMedioDias}</td><td className={td}>{day(r.ultima)}</td>
                        <td className={td}>{day(r.proximaEstimada)}{r.vencida ? <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">já passou</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={card} data-prev-materiais>
            <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Materiais mais consumidos no histórico (orçamentos aprovados)</h4>
            {d.materiais!.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-gray-400">Nenhum material lançado nos orçamentos aprovados deste recorte.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full">
                  <thead><tr className="border-b border-gray-200 dark:border-gray-700"><th className={th}>Material</th><th className={th}>Unidade</th><th className={th}>Quantidade total</th><th className={th}>Valor total</th></tr></thead>
                  <tbody>
                    {d.materiais!.map((m) => (
                      <tr key={`${m.descricao}-${m.unidade}`} className="border-b border-gray-100 dark:border-gray-700/60">
                        <td className={td}>{m.descricao}</td><td className={td}>{m.unidade}</td><td className={td}>{m.quantidade.toLocaleString('pt-BR')}</td><td className={td}>{brl(m.valor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={card}>
            <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Prazos por tipo de serviço (OS concluídas)</h4>
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead><tr className="border-b border-gray-200 dark:border-gray-700"><th className={th}>Serviço</th><th className={th}>Concluídas</th><th className={th}>Tempo médio (dias)</th><th className={th}>Dentro do prazo</th></tr></thead>
                <tbody>
                  {d.prazos!.map((p) => (
                    <tr key={p.tipo} className="border-b border-gray-100 dark:border-gray-700/60">
                      <td className={td}>{p.tipo}</td><td className={td}>{p.concluidas}</td><td className={td}>{p.diasMedios.toLocaleString('pt-BR')}</td><td className={td}>{p.dentroDoPrazo === null ? '—' : `${p.dentroDoPrazo}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <p className="rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-400" data-prev-aviso>
            {d.aviso} Calculado em {new Date(d.generatedAt).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza' })}.
          </p>
        </>
      )}
    </section>
  );
}
