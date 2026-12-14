'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { brl } from '@/components/gestao-os/GestaoOsAuthorizationPanel';

/**
 * Propostas da rede credenciada, dentro da aba Orçamento da OS (POC 1.5, req 14, 15 e 17):
 * pedir proposta às empresas, acompanhar as respostas e comparar.
 */

type Invite = {
  id: string;
  providerId: string;
  providerName: string;
  providerDocument: string | null;
  status: string;
  sentAt: string;
  viewedAt: string | null;
  viewedByName: string | null;
  answeredAt: string | null;
  answeredByName: string | null;
  dueAt: string;
  reopened: boolean;
  items: Array<{ position: number; description: string; unit: string; quantity: number; unitPrice: number; total: number }> | null;
  total: number | null;
  executionDays: number | null;
  validityDays: number | null;
  notes: string | null;
  declineReason: string | null;
  attachments: Array<{ url: string; name: string }>;
  previousAnswers: number;
};
type ProposalRequest = {
  id: string;
  code: string;
  budgetNumber: number | null;
  object: string;
  instructions: string | null;
  dueAt: string;
  status: string;
  createdByName: string | null;
  createdAt: string;
  cancelledByName: string | null;
  cancelReason: string | null;
  invites: Invite[];
  comparison: {
    criterion: string;
    answeredCount: number;
    ranking: Array<{ inviteId: string; providerName: string; total: number; position: number; differenceToBest: number; differencePercent: number }>;
    rows: Array<{
      position: number;
      description: string;
      unit: string;
      quantity: number;
      lowestUnitPrice: number | null;
      prices: Array<{ inviteId: string; unitPrice: number | null; total: number | null }>;
    }>;
  };
};
type Data = {
  requests: ProposalRequest[];
  canRequest: boolean;
  blockers: string[];
  reference: { budgetNumber: number; itemCount: number; suggestedObject: string } | null;
  category: string;
  providers: Array<{ id: string; name: string; specialties: string[]; hasLogin: boolean }>;
};

const card = 'rounded-lg border border-gray-200 p-3 dark:border-gray-700';
const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const btnPrimary = 'rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const day = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
const errMsg = (err: any, fallback: string) => err?.response?.data?.message ?? fallback;
const today = () => new Date().toLocaleDateString('en-CA');

const STATUS: Record<string, { label: string; className: string }> = {
  SENT: { label: 'Enviado', className: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300' },
  VIEWED: { label: 'Visualizado', className: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300' },
  ANSWERED: { label: 'Respondido', className: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300' },
  DECLINED: { label: 'Declinou', className: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300' },
};

export function GestaoOsProposalsPanel({ workOrderId }: { workOrderId: string }) {
  const queryClient = useQueryClient();
  // Começa por 'gestao-os-budgets' para atualizar junto quando o orçamento muda.
  const key = ['gestao-os-budgets', 'proposals', workOrderId];
  const { data } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/gestao-os/propostas/os/${workOrderId}`)).data?.data as Data,
    retry: false,
    refetchOnMount: 'always',
  });
  const [formOpen, setFormOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!data) return null;

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      await queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['gestao-os-timeline', workOrderId] });
      return true;
    } catch (err) {
      toast.error(errMsg(err, 'Não foi possível concluir'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 space-y-3 border-t border-gray-200 pt-4 dark:border-gray-700">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Propostas da rede credenciada</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Peça a cotação dos itens do orçamento às empresas e compare as respostas. Os preços internos não são enviados.
          </p>
        </div>
        {data.canRequest && !data.blockers.length && !formOpen ? (
          <button type="button" className={btnPrimary} onClick={() => setFormOpen(true)}>Solicitar propostas</button>
        ) : null}
      </div>

      {data.canRequest && data.blockers.length && !data.requests.some((r) => r.status === 'OPEN') ? (
        <ul className="list-disc pl-5 text-xs text-gray-600 dark:text-gray-400">
          {data.blockers.map((b) => <li key={b}>{b}</li>)}
        </ul>
      ) : null}

      {formOpen ? (
        <RequestForm
          data={data}
          busy={busy}
          onCancel={() => setFormOpen(false)}
          onSubmit={async (body) => {
            const ok = await run(() => api.post(`/gestao-os/propostas/os/${workOrderId}`, body), 'Pedido de proposta enviado');
            if (ok) setFormOpen(false);
          }}
        />
      ) : null}

      {data.requests.map((request) => (
        <RequestCard key={request.id} request={request} data={data} busy={busy} run={run} />
      ))}
    </div>
  );
}

function ProviderPicker({
  providers,
  category,
  selected,
  onChange,
}: {
  providers: Data['providers'];
  category: string;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const matches = (p: Data['providers'][number]) => p.specialties.some((s) => s.toLowerCase() === category.toLowerCase());
  const list = providers
    .filter((p) => !term || p.name.toLowerCase().includes(term) || p.specialties.some((s) => s.toLowerCase().includes(term)))
    .sort((a, b) => Number(matches(b)) - Number(matches(a)) || a.name.localeCompare(b.name));
  return (
    <div>
      <label className={labelClass}>Empresas destinatárias * ({selected.length} escolhida(s))</label>
      <input className={inputClass} placeholder="Buscar por empresa ou especialidade" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mt-2 max-h-44 space-y-1 overflow-y-auto">
        {list.length === 0 ? <p className="text-xs text-gray-500">Nenhuma empresa ativa encontrada.</p> : null}
        {list.map((p) => (
          <label key={p.id} className="flex items-start gap-2 text-xs text-gray-800 dark:text-gray-200">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={selected.includes(p.id)}
              onChange={(e) => onChange(e.target.checked ? [...selected, p.id] : selected.filter((id) => id !== p.id))}
            />
            <span>
              <strong>{p.name}</strong>
              {p.specialties.length ? ` · ${p.specialties.join(', ')}` : ''}
              {matches(p) ? <span className="text-green-600 dark:text-green-400"> · atende {category}</span> : null}
              {!p.hasLogin ? <span className="text-amber-600 dark:text-amber-400"> · sem acesso ao Portal</span> : null}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

function RequestForm({
  data,
  busy,
  onSubmit,
  onCancel,
}: {
  data: Data;
  busy: boolean;
  onSubmit: (body: unknown) => void;
  onCancel: () => void;
}) {
  const [object, setObject] = useState(data.reference?.suggestedObject ?? '');
  const [dueAt, setDueAt] = useState('');
  const [instructions, setInstructions] = useState('');
  const [providerIds, setProviderIds] = useState<string[]>([]);
  return (
    <div className={`${card} space-y-2`}>
      <p className="text-xs text-gray-600 dark:text-gray-400">
        Referência: orçamento nº {data.reference?.budgetNumber}, {data.reference?.itemCount} item(ns). Vão a descrição, a unidade e a quantidade.
      </p>
      <div>
        <label className={labelClass}>Serviço a cotar *</label>
        <textarea className={inputClass} rows={3} value={object} onChange={(e) => setObject(e.target.value)} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <label className={labelClass}>Responder até *</label>
          <input type="date" min={today()} className={inputClass} value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
        </div>
        <div>
          <label className={labelClass}>Orientações</label>
          <input className={inputClass} value={instructions} onChange={(e) => setInstructions(e.target.value)} />
        </div>
      </div>
      <ProviderPicker providers={data.providers} category={data.category} selected={providerIds} onChange={setProviderIds} />
      <div className="flex gap-2">
        <button
          type="button"
          className={btnPrimary}
          disabled={busy || !dueAt || !providerIds.length || object.trim().length < 5}
          onClick={() => onSubmit({ object, dueAt, instructions, providerIds })}
        >
          Enviar pedido
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  );
}

function RequestCard({
  request,
  data,
  busy,
  run,
}: {
  request: ProposalRequest;
  data: Data;
  busy: boolean;
  run: (action: () => Promise<unknown>, success: string) => Promise<boolean>;
}) {
  const open = request.status === 'OPEN';
  const [mode, setMode] = useState<null | 'invite' | 'cancel'>(null);
  const [reason, setReason] = useState('');
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  const [newDue, setNewDue] = useState('');
  const invited = new Set(request.invites.map((i) => i.providerId));
  const { comparison } = request;
  const names = new Map(request.invites.map((i) => [i.id, i.providerName]));
  const best = comparison.ranking.filter((r) => r.position === 1);

  return (
    <div className={`${card} space-y-3`}>
      <div>
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          {request.code} {open ? '' : '· Cancelado'}
        </p>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Enviado em {when(request.createdAt)} por {request.createdByName ?? '—'} · responder até {day(request.dueAt)}
          {request.budgetNumber ? ` · orçamento nº ${request.budgetNumber}` : ''}
        </p>
        <p className="mt-1 whitespace-pre-wrap text-xs text-gray-700 dark:text-gray-300">{request.object}</p>
        {!open ? <p className="text-xs text-amber-600 dark:text-amber-400">Motivo: {request.cancelReason}</p> : null}
      </div>

      <div className="space-y-2">
        {request.invites.map((invite) => {
          const status = STATUS[invite.status] ?? STATUS.SENT;
          const expired = !['ANSWERED', 'DECLINED'].includes(invite.status) && new Date(invite.dueAt).getTime() < Date.now();
          return (
            <div key={invite.id} className="rounded-lg border border-gray-200 p-2 dark:border-gray-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-gray-700 dark:text-gray-300">
                  <span className="text-sm font-semibold text-gray-900 dark:text-gray-100">{invite.providerName}</span>{' '}
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.className}`}>{status.label}</span>
                  {expired ? <span className="ml-1 text-amber-600 dark:text-amber-400">prazo encerrado</span> : null}
                  <p>
                    Enviado {when(invite.sentAt)}
                    {invite.viewedAt ? ` · visto ${when(invite.viewedAt)}` : ''}
                    {invite.answeredAt ? ` · respondido ${when(invite.answeredAt)} por ${invite.answeredByName ?? '—'}` : ''}
                    {invite.reopened ? ` · reaberto até ${day(invite.dueAt)}` : ''}
                  </p>
                  {invite.declineReason ? <p>Motivo: {invite.declineReason}</p> : null}
                </div>
                <div className="flex gap-2">
                  {invite.status === 'ANSWERED' ? (
                    <button type="button" className={btnSecondary} onClick={() => setViewing(viewing === invite.id ? null : invite.id)}>
                      {viewing === invite.id ? 'Fechar' : 'Ver proposta'}
                    </button>
                  ) : null}
                  {open && data.canRequest && (expired || ['ANSWERED', 'DECLINED'].includes(invite.status)) ? (
                    <button type="button" className={btnSecondary} onClick={() => { setReopening(invite.id); setReason(''); setNewDue(''); }}>
                      Reabrir
                    </button>
                  ) : null}
                </div>
              </div>

              {viewing === invite.id && invite.items ? (
                <div className="mt-2 space-y-1 text-xs text-gray-700 dark:text-gray-300">
                  <ul className="list-disc pl-5">
                    {invite.items.map((i) => (
                      <li key={i.position}>
                        {i.description}: {i.quantity} {i.unit} × {brl(i.unitPrice)} = {brl(i.total)}
                      </li>
                    ))}
                  </ul>
                  <p>
                    Total <strong>{invite.total === null ? '—' : brl(invite.total)}</strong> · execução em {invite.executionDays} dia(s) · válida por{' '}
                    {invite.validityDays} dia(s)
                  </p>
                  {invite.notes ? <p className="whitespace-pre-wrap">Observações: {invite.notes}</p> : null}
                  {invite.attachments.map((a) => (
                    <a key={a.url} className="block text-red-600 underline dark:text-red-400" href={resolveApiMediaUrl(a.url) ?? a.url} target="_blank" rel="noreferrer">
                      {a.name}
                    </a>
                  ))}
                  {invite.previousAnswers ? <p>{invite.previousAnswers} resposta(s) anterior(es) guardada(s).</p> : null}
                </div>
              ) : null}

              {reopening === invite.id ? (
                <div className="mt-2 grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
                  <input type="date" min={today()} aria-label="Novo prazo" className={inputClass} value={newDue} onChange={(e) => setNewDue(e.target.value)} />
                  <input placeholder="Motivo da reabertura" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={busy || !newDue || reason.trim().length < 5}
                      onClick={async () => {
                        if (await run(() => api.post(`/gestao-os/propostas/invites/${invite.id}/reopen`, { dueAt: newDue, reason }), 'Resposta reaberta')) {
                          setReopening(null);
                        }
                      }}
                    >
                      Confirmar
                    </button>
                    <button type="button" className={btnSecondary} onClick={() => setReopening(null)}>Voltar</button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {comparison.answeredCount > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Comparação · {comparison.answeredCount} proposta(s) · critério: {comparison.criterion.toLowerCase()}
          </p>
          {comparison.answeredCount < 3 ? (
            <p className="text-xs text-amber-600 dark:text-amber-400">Há menos de 3 propostas para comparar.</p>
          ) : null}
          <ol className="space-y-1 text-xs text-gray-700 dark:text-gray-300">
            {comparison.ranking.map((r) => (
              <li key={r.inviteId} className={r.position === 1 ? 'font-semibold text-green-700 dark:text-green-400' : ''}>
                {r.position}º {r.providerName}: {brl(r.total)}
                {r.position === 1 ? ' · mais vantajosa' : ` · +${brl(r.differenceToBest)} (${r.differencePercent.toLocaleString('pt-BR')}%)`}
              </li>
            ))}
          </ol>
          <div className="overflow-x-auto">
            <table className="min-w-full text-xs text-gray-700 dark:text-gray-300">
              <thead>
                <tr className="border-b border-gray-200 text-left dark:border-gray-700">
                  <th className="px-2 py-1">Item</th>
                  <th className="px-2 py-1">Qtd.</th>
                  {comparison.ranking.map((r) => (
                    <th key={r.inviteId} className="px-2 py-1 text-right">{names.get(r.inviteId)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((row) => (
                  <tr key={row.position} className="border-b border-gray-100 dark:border-gray-800">
                    <td className="px-2 py-1">{row.description}</td>
                    <td className="px-2 py-1 tabular-nums">{row.quantity} {row.unit}</td>
                    {comparison.ranking.map((r) => {
                      const price = row.prices.find((p) => p.inviteId === r.inviteId);
                      const lowest = price?.unitPrice != null && price.unitPrice === row.lowestUnitPrice;
                      return (
                        <td key={r.inviteId} className={`px-2 py-1 text-right tabular-nums ${lowest ? 'font-semibold text-green-700 dark:text-green-400' : ''}`}>
                          {price?.unitPrice != null ? brl(price.unitPrice) : '—'}
                          <span className="block text-[11px] font-normal text-gray-500">{price?.total != null ? brl(price.total) : ''}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="px-2 py-1" colSpan={2}>Total</td>
                  {comparison.ranking.map((r) => (
                    <td key={r.inviteId} className={`px-2 py-1 text-right tabular-nums ${best.some((b) => b.inviteId === r.inviteId) ? 'text-green-700 dark:text-green-400' : ''}`}>
                      {brl(r.total)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-gray-500">Em verde: menor preço de cada item e menor total.</p>
        </div>
      ) : null}

      {open && data.canRequest ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnSecondary} onClick={() => { setMode('invite'); setExtraIds([]); }}>Convidar mais empresas</button>
            <button type="button" className={btnSecondary} onClick={() => { setMode('cancel'); setReason(''); }}>Cancelar pedido</button>
          </div>
          {mode === 'invite' ? (
            <div className="space-y-2">
              <ProviderPicker providers={data.providers.filter((p) => !invited.has(p.id))} category={data.category} selected={extraIds} onChange={setExtraIds} />
              <div className="flex gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={busy || !extraIds.length}
                  onClick={async () => {
                    if (await run(() => api.post(`/gestao-os/propostas/${request.id}/invites`, { providerIds: extraIds }), 'Empresas convidadas')) setMode(null);
                  }}
                >
                  Enviar convite
                </button>
                <button type="button" className={btnSecondary} onClick={() => setMode(null)}>Voltar</button>
              </div>
            </div>
          ) : null}
          {mode === 'cancel' ? (
            <div className="flex flex-wrap gap-2">
              <input placeholder="Motivo do cancelamento" className={`${inputClass} sm:max-w-sm`} value={reason} onChange={(e) => setReason(e.target.value)} />
              <button
                type="button"
                className={btnPrimary}
                disabled={busy || reason.trim().length < 5}
                onClick={async () => {
                  if (await run(() => api.post(`/gestao-os/propostas/${request.id}/cancel`, { reason }), 'Pedido cancelado')) setMode(null);
                }}
              >
                Confirmar cancelamento
              </button>
              <button type="button" className={btnSecondary} onClick={() => setMode(null)}>Voltar</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
