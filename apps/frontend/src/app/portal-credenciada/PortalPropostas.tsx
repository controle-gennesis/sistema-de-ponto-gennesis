'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { brl } from '@/components/gestao-os/GestaoOsAuthorizationPanel';

/** Pedidos de proposta no Portal da Credenciada (POC 1.5, req 14 e 15). */

type Proposal = {
  id: string;
  code: string;
  workOrderNumber: number | null;
  object: string;
  location: string | null;
  instructions: string | null;
  status: string;
  createdAt: string;
  dueAt: string;
  cancelled: boolean;
  cancelReason: string | null;
  blocker: string | null;
  requestItems: Array<{ position: number; description: string; unit: string; quantity: number; referenceCode: string | null }>;
  items: Array<{ position: number; unitPrice: number; total: number }> | null;
  total: number | null;
  executionDays: number | null;
  validityDays: number | null;
  notes: string | null;
  declineReason: string | null;
  answeredAt: string | null;
  answeredByName: string | null;
  attachments: Array<{ url: string; name: string }>;
};
type Uploaded = { url: string; name: string; mimeType?: string };

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const btnPrimary = 'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
const card = 'rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
const errMsg = (err: any, fallback: string) => err?.response?.data?.message ?? fallback;
/** Aceita "1.234,56" e "1234.56". */
const toNumber = (text: string) => {
  const t = text.trim();
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
};

function statusLabel(p: Proposal) {
  if (p.cancelled) return 'Cancelado';
  if (p.status === 'ANSWERED') return 'Proposta enviada';
  if (p.status === 'DECLINED') return 'Declinado';
  if (p.blocker) return 'Prazo encerrado';
  return 'Aguardando resposta';
}

export function PortalPropostas({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string | null) => void }) {
  const { data: list = [] } = useQuery({
    queryKey: ['portal-credenciada', 'propostas'],
    queryFn: async () => ((await api.get('/gestao-os-portal/propostas')).data?.data ?? []) as Proposal[],
    refetchOnMount: 'always',
  });

  if (selectedId) return <ProposalDetail id={selectedId} onBack={() => onSelect(null)} />;
  if (!list.length) return null;
  const pending = list.filter((p) => !p.blocker).length;

  return (
    <div className={card}>
      <h2 className="text-lg font-bold">
        Pedidos de proposta{' '}
        {pending ? <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-semibold text-white">{pending} aguardando</span> : null}
      </h2>
      <div className="mt-2 divide-y divide-gray-200 dark:divide-gray-700">
        {list.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <div>
              <span className="font-semibold">{p.code}</span> · OS #{p.workOrderNumber}
              <div className="line-clamp-2 text-xs text-gray-500">{p.object}</div>
              <div className="text-xs text-gray-500">
                {statusLabel(p)} · responder até {day(p.dueAt)}
              </div>
            </div>
            <button type="button" className={btnSecondary} onClick={() => onSelect(p.id)}>Abrir</button>
          </div>
        ))}
      </div>
    </div>
  );
}

function ProposalDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const queryClient = useQueryClient();
  const key = ['portal-credenciada', 'propostas', id];
  const { data: p, isLoading } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/gestao-os-portal/propostas/${id}`)).data?.data as Proposal,
    refetchOnMount: 'always',
  });
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [executionDays, setExecutionDays] = useState('');
  const [validityDays, setValidityDays] = useState('30');
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<Uploaded[]>([]);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (isLoading || !p) return <div className={card}>Carregando...</div>;

  const canAnswer = !p.blocker;
  const total = p.requestItems.reduce((sum, item) => {
    const value = toNumber(prices[item.position] ?? '');
    return Number.isFinite(value) && value > 0 ? sum + Math.round(value * item.quantity * 100) / 100 : sum;
  }, 0);
  const complete =
    p.requestItems.every((i) => toNumber(prices[i.position] ?? '') > 0) && Number(executionDays) >= 1 && Number(validityDays) >= 1;

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      await queryClient.invalidateQueries({ queryKey: ['portal-credenciada', 'propostas'] });
    } catch (err) {
      toast.error(errMsg(err, 'Não foi possível concluir'));
    } finally {
      setBusy(false);
    }
  };

  const attach = async (list: FileList | null) => {
    setBusy(true);
    try {
      for (const file of Array.from(list ?? [])) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await api.post('/gestao-os-portal/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        setFiles((current) => [...current, res.data?.data]);
      }
    } catch (err) {
      toast.error(errMsg(err, 'Erro no upload'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <button type="button" className={btnSecondary} onClick={onBack}>← Voltar</button>
      <div className={card}>
        <h1 className="text-lg font-bold">Pedido de proposta {p.code}</h1>
        <p className="text-xs text-gray-500">
          OS #{p.workOrderNumber} · recebido em {when(p.createdAt)} · responder até {day(p.dueAt)}
        </p>
        <p className="mt-2 whitespace-pre-wrap text-sm">{p.object}</p>
        {p.location ? <p className="mt-1 text-xs text-gray-500">Local: {p.location}</p> : null}
        {p.instructions ? <p className="mt-1 whitespace-pre-wrap text-xs text-gray-500">Orientações: {p.instructions}</p> : null}
        {p.cancelled ? <p className="mt-2 text-sm text-amber-600">Pedido cancelado: {p.cancelReason}</p> : null}
        {p.status === 'DECLINED' ? <p className="mt-2 text-sm">Declinado em {when(p.answeredAt)}: {p.declineReason}</p> : null}
        {p.status === 'ANSWERED' ? (
          <p className="mt-2 text-sm font-semibold text-green-600">
            Proposta enviada em {when(p.answeredAt)} por {p.answeredByName}
          </p>
        ) : null}
        {!canAnswer && !p.cancelled && !['ANSWERED', 'DECLINED'].includes(p.status) ? (
          <p className="mt-2 text-sm text-amber-600">{p.blocker}</p>
        ) : null}
      </div>

      <div className={card}>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs font-semibold uppercase text-gray-500">
              <tr>
                <th className="px-2 py-2">Item</th>
                <th className="px-2 py-2">Qtd.</th>
                <th className="px-2 py-2">Preço unitário (R$)</th>
                <th className="px-2 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {p.requestItems.map((item) => {
                const sent = p.items?.find((i) => i.position === item.position);
                const typed = toNumber(prices[item.position] ?? '');
                const lineTotal = sent ? sent.total : typed > 0 ? Math.round(typed * item.quantity * 100) / 100 : null;
                return (
                  <tr key={item.position}>
                    <td className="px-2 py-2">
                      {item.description}
                      {item.referenceCode ? <span className="text-xs text-gray-500"> · ref. {item.referenceCode}</span> : null}
                    </td>
                    <td className="px-2 py-2 tabular-nums">{item.quantity} {item.unit}</td>
                    <td className="px-2 py-2">
                      {canAnswer ? (
                        <input
                          inputMode="decimal"
                          aria-label={`Preço unitário do item ${item.position}`}
                          className={`${inputClass} max-w-[10rem]`}
                          value={prices[item.position] ?? ''}
                          onChange={(e) => setPrices((c) => ({ ...c, [item.position]: e.target.value }))}
                        />
                      ) : sent ? brl(sent.unitPrice) : '—'}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{lineTotal === null ? '—' : brl(lineTotal)}</td>
                  </tr>
                );
              })}
              <tr className="font-bold">
                <td className="px-2 py-2" colSpan={3}>Total da proposta</td>
                <td className="px-2 py-2 text-right tabular-nums">{p.total !== null ? brl(p.total) : brl(total)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {p.status === 'ANSWERED' ? (
          <div className="mt-3 space-y-1 text-sm">
            <p>Execução em {p.executionDays} dia(s) · válida por {p.validityDays} dia(s)</p>
            {p.notes ? <p className="whitespace-pre-wrap">Observações: {p.notes}</p> : null}
            {p.attachments.map((a) => <p key={a.url} className="text-xs text-gray-500">Anexo: {a.name}</p>)}
          </div>
        ) : null}

        {canAnswer ? (
          <div className="mt-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Prazo de execução (dias) *</label>
                <input type="number" min={1} className={inputClass} value={executionDays} onChange={(e) => setExecutionDays(e.target.value)} />
              </div>
              <div>
                <label className={labelClass}>Validade da proposta (dias) *</label>
                <input type="number" min={1} max={365} className={inputClass} value={validityDays} onChange={(e) => setValidityDays(e.target.value)} />
              </div>
            </div>
            <div>
              <label className={labelClass}>Observações</label>
              <textarea className={inputClass} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <div>
              <label className={labelClass}>Documentos (proposta assinada, catálogos)</label>
              <input type="file" multiple className="text-xs" disabled={busy} onChange={(e) => { void attach(e.target.files); e.target.value = ''; }} />
              {files.map((f) => (
                <p key={f.url} className="text-xs text-gray-500">
                  {f.name}{' '}
                  <button type="button" className="text-red-600 underline" onClick={() => setFiles((c) => c.filter((x) => x.url !== f.url))}>
                    remover
                  </button>
                </p>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={btnPrimary}
                disabled={busy || !complete}
                onClick={() =>
                  run(
                    () =>
                      api.post(`/gestao-os-portal/propostas/${id}/responder`, {
                        prices: p.requestItems.map((i) => ({ position: i.position, unitPrice: toNumber(prices[i.position] ?? '') })),
                        executionDays: Number(executionDays),
                        validityDays: Number(validityDays),
                        notes,
                        attachments: files,
                      }),
                    'Proposta enviada'
                  )
                }
              >
                Enviar proposta
              </button>
              <button type="button" className={btnSecondary} onClick={() => setDeclining((v) => !v)}>Não vou apresentar proposta</button>
            </div>
            <p className="text-xs text-gray-500">Depois de enviada, a proposta só muda se a gerenciadora reabrir.</p>
            {declining ? (
              <div className="flex flex-wrap gap-2">
                <input placeholder="Motivo" className={`${inputClass} sm:max-w-sm`} value={reason} onChange={(e) => setReason(e.target.value)} />
                <button
                  type="button"
                  className={btnSecondary}
                  disabled={busy || reason.trim().length < 5}
                  onClick={() => run(() => api.post(`/gestao-os-portal/propostas/${id}/declinar`, { reason }), 'Resposta registrada')}
                >
                  Confirmar
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
