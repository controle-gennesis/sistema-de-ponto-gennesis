'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';

/**
 * Autorização eletrônica de execução à credenciada (POC 1.4, req 25).
 * Fica abaixo do quadro Empresa executora na janela da OS.
 */
export type OsAuthorization = {
  id: string;
  number: number;
  code: string;
  workOrderNumber: number | null;
  providerId: string;
  providerName: string;
  providerDocument: string | null;
  object: string;
  location: string | null;
  amount: number | null;
  budgetNumber: number | null;
  deadlineAt: string | null;
  notes: string | null;
  status: 'ACTIVE' | 'REVOKED';
  authorizedByName: string | null;
  authorizedByRole: string | null;
  authorizedAt: string;
  revokedByName: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  firstViewedAt: string | null;
  firstViewedByName: string | null;
};
type Payload = {
  items: OsAuthorization[];
  canAuthorize: boolean;
  requirements: {
    workOrder: { providerId: string | null };
    provider: { id: string; name: string; tradeName: string | null } | null;
    budget: { number: number; total: number } | null;
    hasBudget: boolean;
    suggestedObject: string;
    location: string | null;
    blockers: string[];
  } | null;
};

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const btnPrimary = 'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';

export const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const whenBr = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

/** Abre o PDF numa aba nova (a rota exige o token, por isso vem como arquivo). */
export async function openPdf(url: string) {
  const res = await api.get(url, { responseType: 'blob' });
  const blobUrl = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
  window.open(blobUrl, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

/** Dados da autorização (usado na janela da OS e no portal). */
export function AuthorizationDetails({ a }: { a: OsAuthorization }) {
  return (
    <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
      <div className="sm:col-span-2">
        <dt className="text-gray-500">Objeto autorizado</dt>
        <dd className="whitespace-pre-wrap text-gray-900 dark:text-gray-100">{a.object}</dd>
      </div>
      <div><dt className="text-gray-500">Empresa executora</dt><dd>{a.providerName}</dd></div>
      <div><dt className="text-gray-500">Local de execução</dt><dd>{a.location ?? '—'}</dd></div>
      <div>
        <dt className="text-gray-500">Valor autorizado</dt>
        <dd>{a.amount == null ? 'Sem orçamento' : `${brl(a.amount)}${a.budgetNumber ? ` (orçamento nº ${a.budgetNumber})` : ''}`}</dd>
      </div>
      <div><dt className="text-gray-500">Prazo</dt><dd>{a.deadlineAt ? whenBr(a.deadlineAt).slice(0, 10) : 'Conforme o prazo da OS'}</dd></div>
      <div>
        <dt className="text-gray-500">Autorizado por</dt>
        <dd>{a.authorizedByName ?? '—'}{a.authorizedByRole ? ` (${a.authorizedByRole})` : ''} · {whenBr(a.authorizedAt)}</dd>
      </div>
      <div>
        <dt className="text-gray-500">Ciência da credenciada</dt>
        <dd>{a.firstViewedAt ? `${whenBr(a.firstViewedAt)} · ${a.firstViewedByName ?? ''}` : 'Ainda não abriu'}</dd>
      </div>
      {a.notes ? (
        <div className="sm:col-span-2"><dt className="text-gray-500">Observações</dt><dd className="whitespace-pre-wrap">{a.notes}</dd></div>
      ) : null}
    </dl>
  );
}

export function GestaoOsAuthorizationPanel({ workOrderId, providerId }: { workOrderId: string; providerId?: string | null }) {
  const queryClient = useQueryClient();
  // A empresa executora entra na chave: ao trocar a empresa, o quadro busca de novo.
  const key = ['gestao-os-authorizations', workOrderId, providerId ?? null];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/gestao-os/autorizacoes/os/${workOrderId}`)).data?.data as Payload,
    retry: false,
    refetchOnMount: 'always',
  });
  const [formOpen, setFormOpen] = useState(false);
  const [object, setObject] = useState('');
  const [deadline, setDeadline] = useState('');
  const [notes, setNotes] = useState('');
  const [revokeFor, setRevokeFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (!data) return null;
  const reqs = data.requirements;
  const active = data.items.find((a) => a.status === 'ACTIVE') ?? null;
  const history = data.items.filter((a) => a !== active);
  // Nada a mostrar em OS sem empresa executora e sem histórico de autorização.
  if (!reqs?.provider && data.items.length === 0) return null;
  const providerChanged = !!active && reqs?.workOrder.providerId !== active.providerId;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: key });
    await queryClient.invalidateQueries({ queryKey: ['gestao-os-timeline', workOrderId] });
  };

  const authorize = async () => {
    setBusy(true);
    try {
      await api.post(`/gestao-os/autorizacoes/os/${workOrderId}`, { object, deadlineAt: deadline || null, notes });
      toast.success('Execução autorizada. A credenciada já vê no portal.');
      setFormOpen(false);
      await refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível autorizar');
    } finally {
      setBusy(false);
    }
  };
  const revoke = async () => {
    if (!revokeFor) return;
    setBusy(true);
    try {
      await api.post(`/gestao-os/autorizacoes/${revokeFor}/revoke`, { reason });
      toast.success('Autorização revogada');
      setRevokeFor(null);
      setReason('');
      await refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível revogar');
    } finally {
      setBusy(false);
    }
  };
  const pdf = async (id: string) => {
    try {
      await openPdf(`/gestao-os/autorizacoes/${id}/pdf`);
    } catch {
      toast.error('Não foi possível abrir o PDF');
    }
  };

  return (
    <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Autorização de execução</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Ato formal que libera a empresa executora para começar. Ela vê a autorização no Portal da Credenciada.
          </p>
        </div>
        {active ? (
          <span className="inline-flex rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-200">
            {active.code} · Autorizada
          </span>
        ) : (
          <span className="inline-flex rounded-full bg-gray-200 px-2.5 py-1 text-xs font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
            Não autorizada
          </span>
        )}
      </div>

      {active ? (
        <div className="mt-3 space-y-3">
          {providerChanged ? (
            <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              A empresa executora da OS mudou depois desta autorização. Revogue e autorize a nova empresa.
            </p>
          ) : null}
          <AuthorizationDetails a={active} />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnSecondary} onClick={() => pdf(active.id)}>Ver PDF</button>
            {data.canAuthorize ? (
              <button type="button" className={btnSecondary} onClick={() => { setRevokeFor(active.id); setReason(''); }}>
                Revogar
              </button>
            ) : null}
          </div>
          {revokeFor === active.id ? (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-800 dark:bg-amber-950/20">
              <label className={labelClass}>Motivo da revogação *</label>
              <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex gap-2">
                <button type="button" className={btnPrimary} disabled={busy || reason.trim().length < 5} onClick={revoke}>
                  Confirmar revogação
                </button>
                <button type="button" className={btnSecondary} onClick={() => setRevokeFor(null)}>Cancelar</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : data.canAuthorize && reqs ? (
        <div className="mt-3 space-y-3">
          {reqs.blockers.length ? (
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-gray-600 dark:text-gray-300">
              {reqs.blockers.map((b) => <li key={b}>{b}</li>)}
            </ul>
          ) : !formOpen ? (
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                setObject(reqs.suggestedObject);
                setDeadline('');
                setNotes('');
                setFormOpen(true);
              }}
            >
              Autorizar execução
            </button>
          ) : (
            <div className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <p className="text-xs text-gray-600 dark:text-gray-300">
                Empresa: <b>{reqs.provider?.tradeName || reqs.provider?.name}</b> · Local: {reqs.location ?? '—'} · Valor:{' '}
                {reqs.budget ? `${brl(reqs.budget.total)} (orçamento nº ${reqs.budget.number})` : 'sem orçamento'}
              </p>
              <div>
                <label className={labelClass}>Objeto autorizado *</label>
                <textarea className={inputClass} rows={4} value={object} onChange={(e) => setObject(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelClass}>Prazo para execução</label>
                  <input type="date" className={inputClass} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass}>Observações</label>
                  <input className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" className={btnPrimary} disabled={busy || object.trim().length < 5} onClick={authorize}>
                  {busy ? 'Autorizando...' : 'Confirmar autorização'}
                </button>
                <button type="button" className={btnSecondary} disabled={busy} onClick={() => setFormOpen(false)}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {history.length ? (
        <div className="mt-3 border-t border-gray-200 pt-2 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-300">
          <p className="mb-1 font-semibold">Autorizações anteriores</p>
          <ul className="space-y-0.5">
            {history.map((a) => (
              <li key={a.id}>
                {a.code} · {a.providerName} · autorizada em {whenBr(a.authorizedAt)} por {a.authorizedByName ?? '—'}
                {a.revokedAt ? ` · revogada em ${whenBr(a.revokedAt)} por ${a.revokedByName ?? '—'}: ${a.revokeReason ?? ''}` : ''}{' '}
                <button type="button" className="text-red-600 hover:underline dark:text-red-400" onClick={() => pdf(a.id)}>PDF</button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
