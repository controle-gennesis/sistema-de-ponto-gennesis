'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { maskCurrencyInputBrOrEmpty, parseCurrencyInputBr } from '@/lib/maskCurrencyBr';

/** Empenhos, vigência e situação do contrato (POC 2.1, req 09) e saldo usado pelas OS (req 10). */
type Movement = {
  id: string;
  kind: 'REFORCO' | 'ANULACAO' | 'CONSUMO';
  kindLabel: string;
  amount: number;
  reason: string | null;
  sourceLabel: string | null;
  workOrderId: string | null;
  byName: string | null;
  createdAt: string;
};
type Commitment = {
  id: string;
  number: string;
  issueDate: string;
  description: string | null;
  createdByName: string | null;
  original: number;
  reinforced: number;
  annulled: number;
  current: number;
  used: number;
  balance: number;
  movements: Movement[];
};
type StatusLog = { at: string; byName?: string; from: string; to: string; reason: string };
type Overview = {
  contract: {
    id: string;
    number: string;
    name: string;
    startDate: string;
    endDate: string;
    status: 'VIGENTE' | 'SUSPENSO' | 'ENCERRADO';
    statusLabel: string;
    termExpired: boolean;
    statusLog: StatusLog[];
  };
  totals: { contractValue: number; committed: number; toCommit: number; used: number; balance: number };
  commitments: Commitment[];
  canManage: boolean;
};

const STATUS_LABEL: Record<string, string> = { VIGENTE: 'Vigente', SUSPENSO: 'Suspenso', ENCERRADO: 'Encerrado' };
const STATUS_CLS: Record<string, string> = {
  VIGENTE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  SUSPENSO: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
  ENCERRADO: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};
const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateBr = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const inputCls =
  'w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnPrimary =
  'rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900';
const th = 'px-2 py-1.5 text-left text-[11px] font-semibold uppercase text-gray-500 dark:text-gray-400';
const td = 'px-2 py-1.5 align-top text-sm text-gray-800 dark:text-gray-200';

export function ContratoEmpenhosTab({ contractId }: { contractId: string }) {
  const queryClient = useQueryClient();
  const key = ['contract-commitments', contractId];
  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/contracts/${contractId}/commitments`)).data.data as Overview,
  });

  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [nNumber, setNNumber] = useState('');
  const [nDate, setNDate] = useState(todayIso());
  const [nValue, setNValue] = useState('');
  const [nDesc, setNDesc] = useState('');
  const [adjusting, setAdjusting] = useState<{ id: string; kind: 'REFORCO' | 'ANULACAO' } | null>(null);
  const [aValue, setAValue] = useState('');
  const [aReason, setAReason] = useState('');
  const [statusEdit, setStatusEdit] = useState(false);
  const [newStatus, setNewStatus] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const run = async (fn: () => Promise<{ data: { data: Overview } }>, ok: string) => {
    setSaving(true);
    try {
      const res = await fn();
      queryClient.setQueryData(key, res.data.data);
      toast.success(ok);
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível salvar');
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <p className="p-4 text-sm text-gray-500">Carregando empenhos...</p>;
  if (error || !data) {
    return (
      <p className="p-4 text-sm text-red-600">
        {(error as any)?.response?.data?.message ?? 'Não foi possível carregar os empenhos.'}
      </p>
    );
  }
  const { contract, totals, commitments, canManage } = data;
  const operational = contract.status === 'VIGENTE' && !contract.termExpired;

  return (
    <div className="space-y-4">
      {/* Contrato: vigência e situação */}
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">
              Contrato {contract.number}
              <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_CLS[contract.status]}`}>
                {contract.statusLabel}
              </span>
              {contract.termExpired ? (
                <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-900/30 dark:text-red-300">
                  Vigência vencida
                </span>
              ) : null}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Vigência de {dateBr(contract.startDate)} a {dateBr(contract.endDate)}
            </p>
            {!operational ? (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                Com o contrato fora de vigência ou não vigente, não é possível cadastrar empenho nem usar saldo.
              </p>
            ) : null}
          </div>
          {canManage && !statusEdit ? (
            <button type="button" className={btnSecondary} onClick={() => { setStatusEdit(true); setNewStatus(''); setStatusReason(''); }}>
              Mudar situação
            </button>
          ) : null}
        </div>
        {statusEdit ? (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
            <select className={inputCls} value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
              <option value="">Nova situação</option>
              {Object.entries(STATUS_LABEL)
                .filter(([k]) => k !== contract.status)
                .map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
            </select>
            <input className={`${inputCls} sm:col-span-2`} placeholder="Motivo" value={statusReason} onChange={(e) => setStatusReason(e.target.value)} />
            <div className="flex gap-2">
              <button
                type="button"
                className={btnPrimary}
                disabled={saving || !newStatus || statusReason.trim().length < 5}
                onClick={async () => {
                  const ok = await run(() => api.post(`/contracts/${contractId}/status`, { status: newStatus, reason: statusReason }), 'Situação alterada');
                  if (ok) setStatusEdit(false);
                }}
              >
                Salvar
              </button>
              <button type="button" className={btnSecondary} onClick={() => setStatusEdit(false)}>Cancelar</button>
            </div>
          </div>
        ) : null}
        {contract.statusLog.length ? (
          <ul className="mt-3 space-y-1 border-t border-gray-100 pt-2 dark:border-gray-800">
            {[...contract.statusLog].reverse().map((s, i) => (
              <li key={i} className="text-xs text-gray-600 dark:text-gray-300">
                {when(s.at)} · {s.byName ?? 'usuário'}: {STATUS_LABEL[s.from]} → <strong>{STATUS_LABEL[s.to]}</strong>. Motivo: {s.reason}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {/* Totais */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[
          { label: 'Valor do contrato (com aditivos)', value: totals.contractValue },
          { label: 'Total empenhado', value: totals.committed },
          { label: 'A empenhar', value: totals.toCommit },
          { label: 'Usado (consumido)', value: totals.used },
          { label: 'Saldo disponível', value: totals.balance, strong: true },
        ].map((c) => (
          <div key={c.label} className="rounded-lg border border-gray-200 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-900">
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{c.label}</p>
            <p className={`text-sm font-semibold ${c.strong ? 'text-emerald-700 dark:text-emerald-300' : 'text-gray-900 dark:text-gray-50'}`}>{money(c.value)}</p>
          </div>
        ))}
      </div>

      {/* Empenhos */}
      <div className={card}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Empenhos</p>
          {canManage && operational && !creating ? (
            <button type="button" className={btnPrimary} onClick={() => setCreating(true)}>Novo empenho</button>
          ) : null}
        </div>

        {creating ? (
          <div className="mb-3 grid grid-cols-1 gap-2 rounded-lg border border-gray-200 p-3 sm:grid-cols-5 dark:border-gray-700">
            <input className={inputCls} placeholder="Nº (ex.: 2026NE000123)" value={nNumber} onChange={(e) => setNNumber(e.target.value)} />
            <input type="date" className={inputCls} value={nDate} onChange={(e) => setNDate(e.target.value)} />
            <input className={inputCls} inputMode="decimal" placeholder="R$ 0,00" value={nValue} onChange={(e) => setNValue(maskCurrencyInputBrOrEmpty(e.target.value))} />
            <input className={inputCls} placeholder="Descrição / natureza (opcional)" value={nDesc} onChange={(e) => setNDesc(e.target.value)} />
            <div className="flex gap-2">
              <button
                type="button"
                className={btnPrimary}
                disabled={saving || !nNumber || !nValue}
                onClick={async () => {
                  const ok = await run(
                    () => api.post(`/contracts/${contractId}/commitments`, { number: nNumber, issueDate: nDate, originalValue: parseCurrencyInputBr(nValue) ?? 0, description: nDesc }),
                    'Empenho cadastrado'
                  );
                  if (ok) { setCreating(false); setNNumber(''); setNValue(''); setNDesc(''); }
                }}
              >
                Salvar
              </button>
              <button type="button" className={btnSecondary} onClick={() => setCreating(false)}>Cancelar</button>
            </div>
            <p className="text-[11px] text-gray-500 sm:col-span-5">Disponível para empenhar neste contrato: {money(totals.toCommit)}</p>
          </div>
        ) : null}

        {commitments.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhum empenho cadastrado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[860px] w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead>
                <tr>
                  <th className={th}>Empenho</th>
                  <th className={th}>Emissão</th>
                  <th className={th}>Valor original</th>
                  <th className={th}>Reforços / anulações</th>
                  <th className={th}>Usado</th>
                  <th className={th}>Saldo</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {commitments.map((c) => {
                  const pctUsed = c.current > 0 ? Math.min(100, (c.used / c.current) * 100) : 0;
                  return (
                    <React.Fragment key={c.id}>
                      <tr>
                        <td className={td}>
                          <button type="button" className="font-semibold text-red-700 hover:underline dark:text-red-400" onClick={() => setOpen((p) => (p === c.id ? null : c.id))}>
                            {c.number}
                          </button>
                          {c.description ? <p className="text-xs text-gray-500">{c.description}</p> : null}
                        </td>
                        <td className={td}>{dateBr(c.issueDate)}</td>
                        <td className={td}>{money(c.original)}</td>
                        <td className={td}>
                          {c.reinforced ? <span className="text-emerald-700 dark:text-emerald-300">+{money(c.reinforced)}</span> : null}
                          {c.reinforced && c.annulled ? ' / ' : null}
                          {c.annulled ? <span className="text-red-700 dark:text-red-300">−{money(c.annulled)}</span> : null}
                          {!c.reinforced && !c.annulled ? '—' : null}
                        </td>
                        <td className={td}>
                          {money(c.used)}
                          <div className="mt-1 h-1.5 w-28 rounded bg-gray-200 dark:bg-gray-700">
                            <div className={`h-1.5 rounded ${pctUsed >= 90 ? 'bg-red-600' : 'bg-emerald-600'}`} style={{ width: `${pctUsed}%` }} />
                          </div>
                        </td>
                        <td className={`${td} font-semibold`}>{money(c.balance)}</td>
                        <td className={`${td} whitespace-nowrap text-right`}>
                          {canManage ? (
                            <>
                              {operational ? (
                                <button type="button" className="mr-2 text-xs text-emerald-700 hover:underline" onClick={() => { setAdjusting({ id: c.id, kind: 'REFORCO' }); setAValue(''); setAReason(''); }}>
                                  Reforço
                                </button>
                              ) : null}
                              <button type="button" className="text-xs text-red-700 hover:underline" onClick={() => { setAdjusting({ id: c.id, kind: 'ANULACAO' }); setAValue(''); setAReason(''); }}>
                                Anulação
                              </button>
                            </>
                          ) : null}
                        </td>
                      </tr>
                      {adjusting?.id === c.id ? (
                        <tr>
                          <td colSpan={7} className="px-2 pb-3">
                            <div className="grid grid-cols-1 gap-2 rounded-lg bg-gray-50 p-2 sm:grid-cols-4 dark:bg-gray-800/50">
                              <span className="self-center text-xs font-semibold">{adjusting.kind === 'REFORCO' ? 'Reforço do empenho' : 'Anulação (parcial) do empenho'}</span>
                              <input className={inputCls} inputMode="decimal" placeholder="R$ 0,00" value={aValue} onChange={(e) => setAValue(maskCurrencyInputBrOrEmpty(e.target.value))} />
                              <input className={inputCls} placeholder="Justificativa" value={aReason} onChange={(e) => setAReason(e.target.value)} />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  className={btnPrimary}
                                  disabled={saving || !aValue || aReason.trim().length < 5}
                                  onClick={async () => {
                                    const ok = await run(
                                      () => api.post(`/contracts/${contractId}/commitments/${c.id}/movements`, { kind: adjusting.kind, amount: parseCurrencyInputBr(aValue) ?? 0, reason: aReason }),
                                      adjusting.kind === 'REFORCO' ? 'Reforço registrado' : 'Anulação registrada'
                                    );
                                    if (ok) setAdjusting(null);
                                  }}
                                >
                                  Salvar
                                </button>
                                <button type="button" className={btnSecondary} onClick={() => setAdjusting(null)}>Cancelar</button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                      {open === c.id ? (
                        <tr>
                          <td colSpan={7} className="px-2 pb-3">
                            <p className="mb-1 text-xs font-semibold text-gray-700 dark:text-gray-300">Extrato do empenho {c.number}</p>
                            <table className="w-full rounded-lg bg-gray-50 dark:bg-gray-800/50">
                              <tbody>
                                <tr>
                                  <td className={td}>{dateBr(c.issueDate)}</td>
                                  <td className={td}>Emissão</td>
                                  <td className={td}>{c.createdByName ?? '—'}</td>
                                  <td className={td}>Valor original</td>
                                  <td className={`${td} text-right text-emerald-700 dark:text-emerald-300`}>+{money(c.original)}</td>
                                </tr>
                                {c.movements.map((m) => (
                                  <tr key={m.id}>
                                    <td className={td}>{when(m.createdAt)}</td>
                                    <td className={td}>{m.kindLabel}</td>
                                    <td className={td}>{m.byName ?? '—'}</td>
                                    <td className={td}>
                                      {m.sourceLabel ? (
                                        m.workOrderId ? (
                                          <Link className="text-red-700 hover:underline dark:text-red-400" href={`/ponto/sistema-gestao-os?id=${m.workOrderId}`}>{m.sourceLabel}</Link>
                                        ) : (
                                          m.sourceLabel
                                        )
                                      ) : null}
                                      {m.reason ? <span className="block text-xs text-gray-500">{m.reason}</span> : null}
                                    </td>
                                    <td className={`${td} text-right ${m.kind === 'REFORCO' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}`}>
                                      {m.kind === 'REFORCO' ? '+' : '−'}{money(m.amount)}
                                    </td>
                                  </tr>
                                ))}
                                <tr>
                                  <td colSpan={4} className={`${td} text-right font-semibold`}>Saldo</td>
                                  <td className={`${td} text-right font-semibold`}>{money(c.balance)}</td>
                                </tr>
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
