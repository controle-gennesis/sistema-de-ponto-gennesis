'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CalendarClock, FileText, MapPin, Paperclip, Send, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { brl } from '@/components/gestao-os/GestaoOsAuthorizationPanel';
import {
  Pill,
  Req,
  SectionCard,
  btnPrimary,
  btnSecondary,
  btnSoft,
  cardClass,
  day,
  errMsg,
  inputClass,
  labelClass,
  when,
  type PillTone,
} from './portalUi';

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
function statusTone(p: Proposal): PillTone {
  if (p.cancelled) return 'gray';
  if (p.status === 'ANSWERED') return 'green';
  if (p.status === 'DECLINED') return 'gray';
  if (p.blocker) return 'red';
  return 'amber';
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
    <SectionCard
      icon={FileText}
      title="Pedidos de Proposta"
      subtitle={`${list.length} ${list.length === 1 ? 'pedido' : 'pedidos'}`}
      right={pending ? <Pill tone="red">{pending} aguardando</Pill> : null}
      bodyClassName="p-0"
    >
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {list.map((p) => (
          <li
            key={p.id}
            onClick={() => onSelect(p.id)}
            className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{p.code}</span>
                <span className="text-sm text-gray-500 dark:text-gray-400">OS #{p.workOrderNumber}</span>
                <Pill tone={statusTone(p)}>{statusLabel(p)}</Pill>
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-gray-600 dark:text-gray-300">{p.object}</p>
              <p className="mt-1 flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                <CalendarClock className="h-3.5 w-3.5" />
                Responder até {day(p.dueAt)}
              </p>
            </div>
            <button
              type="button"
              className={btnSoft}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(p.id);
              }}
            >
              Abrir
            </button>
          </li>
        ))}
      </ul>
    </SectionCard>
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

  if (isLoading || !p) return <div className={`${cardClass} p-6 text-sm text-gray-500`}>Carregando...</div>;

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
    <div className="space-y-6">
      <button type="button" className={btnSecondary} onClick={onBack}>
        <ArrowLeft className="h-4 w-4" />
        Voltar
      </button>

      <section className={`${cardClass} p-6`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">Pedido de proposta</p>
            <h1 className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-50">{p.code}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500 dark:text-gray-400">
              <span>OS #{p.workOrderNumber}</span>
              <span>Recebido em {when(p.createdAt)}</span>
              <span className="flex items-center gap-1">
                <CalendarClock className="h-4 w-4" />
                Responder até {day(p.dueAt)}
              </span>
            </p>
          </div>
          <Pill tone={statusTone(p)}>{statusLabel(p)}</Pill>
        </div>
        <p className="mt-4 whitespace-pre-wrap rounded-lg bg-gray-50 p-4 text-sm text-gray-800 dark:bg-gray-800/60 dark:text-gray-200">
          {p.object}
        </p>
        {p.location ? (
          <p className="mt-3 flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-300">
            <MapPin className="h-4 w-4" />
            {p.location}
          </p>
        ) : null}
        {p.instructions ? (
          <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300">
            <span className="font-semibold">Orientações:</span> {p.instructions}
          </p>
        ) : null}
        {p.cancelled ? (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            Pedido cancelado: {p.cancelReason}
          </p>
        ) : null}
        {p.status === 'DECLINED' ? (
          <p className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-700 dark:bg-gray-800/60 dark:text-gray-200">
            Declinado em {when(p.answeredAt)}: {p.declineReason}
          </p>
        ) : null}
        {p.status === 'ANSWERED' ? (
          <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
            Proposta enviada em {when(p.answeredAt)} por {p.answeredByName}
          </p>
        ) : null}
        {!canAnswer && !p.cancelled && !['ANSWERED', 'DECLINED'].includes(p.status) ? (
          <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{p.blocker}</p>
        ) : null}
      </section>

      <SectionCard icon={FileText} title="Itens e preços" bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50/70 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:bg-gray-800/50 dark:text-gray-400">
              <tr>
                <th className="px-5 py-3">Item</th>
                <th className="px-3 py-3">Qtd.</th>
                <th className="px-3 py-3">Preço unitário (R$)</th>
                <th className="px-5 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {p.requestItems.map((item) => {
                const sent = p.items?.find((i) => i.position === item.position);
                const typed = toNumber(prices[item.position] ?? '');
                const lineTotal = sent ? sent.total : typed > 0 ? Math.round(typed * item.quantity * 100) / 100 : null;
                return (
                  <tr key={item.position}>
                    <td className="px-5 py-3 text-gray-900 dark:text-gray-100">
                      {item.description}
                      {item.referenceCode ? <span className="text-xs text-gray-500"> · ref. {item.referenceCode}</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums text-gray-700 dark:text-gray-300">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="px-3 py-3">
                      {canAnswer ? (
                        <input
                          inputMode="decimal"
                          placeholder="0,00"
                          aria-label={`Preço unitário do item ${item.position}`}
                          className={`${inputClass} max-w-[10rem]`}
                          value={prices[item.position] ?? ''}
                          onChange={(e) => setPrices((c) => ({ ...c, [item.position]: e.target.value }))}
                        />
                      ) : sent ? (
                        brl(sent.unitPrice)
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-gray-900 dark:text-gray-100">
                      {lineTotal === null ? '-' : brl(lineTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-gray-200 bg-gray-50/70 dark:border-gray-700 dark:bg-gray-800/50">
              <tr className="font-bold text-gray-900 dark:text-gray-100">
                <td className="px-5 py-3" colSpan={3}>Total da proposta</td>
                <td className="px-5 py-3 text-right tabular-nums">{p.total !== null ? brl(p.total) : brl(total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        {p.status === 'ANSWERED' ? (
          <div className="space-y-1 border-t border-gray-100 p-5 text-sm text-gray-700 dark:border-gray-800 dark:text-gray-300">
            <p>Execução em {p.executionDays} dia(s) · válida por {p.validityDays} dia(s)</p>
            {p.notes ? <p className="whitespace-pre-wrap">Observações: {p.notes}</p> : null}
            {p.attachments.map((a) => (
              <p key={a.url} className="flex items-center gap-1.5 text-xs text-gray-500">
                <Paperclip className="h-3.5 w-3.5" />
                {a.name}
              </p>
            ))}
          </div>
        ) : null}

        {canAnswer ? (
          <div className="space-y-4 border-t border-gray-100 p-5 dark:border-gray-800">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass}>
                  Prazo de execução (dias) <Req />
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="Ex.: 15"
                  className={inputClass}
                  value={executionDays}
                  onChange={(e) => setExecutionDays(e.target.value)}
                />
              </div>
              <div>
                <label className={labelClass}>
                  Validade da proposta (dias) <Req />
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Ex.: 30"
                  className={inputClass}
                  value={validityDays}
                  onChange={(e) => setValidityDays(e.target.value)}
                />
              </div>
            </div>
            <div>
              <label className={labelClass}>Observações</label>
              <textarea
                className={inputClass}
                rows={2}
                placeholder="Condições, prazos de pagamento ou outras informações"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
            <div>
              <label className={labelClass}>Documentos (proposta assinada, catálogos)</label>
              <input
                type="file"
                multiple
                className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border file:border-gray-300 file:bg-white file:px-3 file:py-2 file:text-sm file:font-semibold file:text-gray-700 hover:file:bg-gray-50 dark:text-gray-300"
                disabled={busy}
                onChange={(e) => {
                  void attach(e.target.files);
                  e.target.value = '';
                }}
              />
              {files.map((f) => (
                <p key={f.url} className="mt-2 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                  <Paperclip className="h-4 w-4 text-gray-400" />
                  {f.name}
                  <button
                    type="button"
                    aria-label={`Remover ${f.name}`}
                    className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-700"
                    onClick={() => setFiles((c) => c.filter((x) => x.url !== f.url))}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </p>
              ))}
            </div>
            <div className="flex flex-wrap gap-3">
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
                <Send className="h-4 w-4" />
                Enviar proposta
              </button>
              <button type="button" className={btnSecondary} onClick={() => setDeclining((v) => !v)}>
                Não vou apresentar proposta
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Depois de enviada, a proposta só muda se a gerenciadora reabrir.
            </p>
            {declining ? (
              <div className="flex flex-wrap gap-3">
                <input
                  placeholder="Motivo (mínimo de 5 caracteres)"
                  className={`${inputClass} sm:max-w-sm`}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <button
                  type="button"
                  className={btnSoft}
                  disabled={busy || reason.trim().length < 5}
                  onClick={() => run(() => api.post(`/gestao-os-portal/propostas/${id}/declinar`, { reason }), 'Resposta registrada')}
                >
                  Confirmar
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </SectionCard>
    </div>
  );
}
