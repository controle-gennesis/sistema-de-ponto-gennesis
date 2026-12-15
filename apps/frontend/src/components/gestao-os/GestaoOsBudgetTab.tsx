'use client';

import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { formatUnitPriceBr, maskUnitPriceInputBr, parseUnitPriceInputBr } from '@/lib/maskCurrencyBr';

/** Orçamento da OS (req 13) com validação técnica e aprovação por pessoas diferentes (req 18). */

export type BudgetStatus =
  | 'DRAFT'
  | 'IN_ANALYSIS'
  | 'NEEDS_COMPLEMENT'
  | 'CONTESTED'
  | 'VALIDATED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

type BudgetItem = {
  id?: string;
  kind: 'SERVICO' | 'MATERIAL';
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  total: number;
  referenceCode?: string | null;
  referenceBase?: string | null;
  referenceMonth?: string | null;
  referencePrice?: number | null;
  aboveReference?: boolean;
};
type Attachment = { url: string; name: string; mimeType?: string };
type BudgetEvent = {
  id: string;
  action: string;
  label: string;
  fromLabel: string | null;
  toLabel: string | null;
  reason: string | null;
  detail: string | null;
  role: string | null;
  byName: string | null;
  byCpf: string | null;
  byRegistration: string | null;
  at: string;
};
export type Budget = {
  id: string;
  number: number;
  workOrderId: string;
  osNumber: number | null;
  displayNumber: number | null;
  osTitle: string | null;
  status: BudgetStatus;
  statusLabel: string;
  scope: string | null;
  total: number;
  servicesTotal: number;
  materialsTotal: number;
  buildingName: string | null;
  unitLabel: string | null;
  contract: { id: string; number: string | null; name: string | null } | null;
  commitment: { id: string; number: string; balance: number } | null;
  attachments: Attachment[];
  createdById: string;
  createdByName: string | null;
  validatedById: string | null;
  validatedByName: string | null;
  validatedAt: string | null;
  approvedById: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  scheduleGeneratedAt: string | null;
  createdAt: string;
  items: BudgetItem[];
  itemsAboveReference?: Array<{ position: number; description: string; base: string | null; month: string | null; unitPrice: number; referencePrice: number; overBy: number }>;
  events: BudgetEvent[];
};
export type BudgetRights = {
  canValidate: boolean;
  canApprove: boolean;
  /** Req 07: alçada de quem está vendo (null = não aprova). */
  approvalLimit?: { limit: number | null; source: 'USUARIO' | 'CARGO' | null; label: string } | null;
  canElaborate: boolean;
  isManager: boolean;
  viewerId: string;
  viewerIsAdmin: boolean;
  osClosed?: boolean;
};

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const qtyFmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const maskCpf = (cpf: string | null) => {
  const d = String(cpf ?? '').replace(/\D/g, '');
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : null;
};
const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const inputCls =
  'w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnPrimary =
  'rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
const btnGreen =
  'rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50';
const card = 'rounded-xl border border-gray-200 p-4 dark:border-gray-700';
const th = 'px-2 py-1.5 text-left text-[11px] font-semibold uppercase text-gray-500 dark:text-gray-400';
const td = 'px-2 py-1.5 align-top text-sm text-gray-800 dark:text-gray-200';

export const BUDGET_BADGE: Record<BudgetStatus, string> = {
  DRAFT: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  IN_ANALYSIS: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200',
  NEEDS_COMPLEMENT: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  CONTESTED: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-200',
  VALIDATED: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-200',
  APPROVED: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  CANCELLED: 'bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
};

export function BudgetBadge({ status, label }: { status: BudgetStatus; label: string }) {
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${BUDGET_BADGE[status]}`}>{label}</span>;
}

/* ---------- editor ---------- */

type RefInfo = { base: string; refMonth: string; code: string; description: string; unit: string | null; price: number };
type DraftItem = {
  kind: 'SERVICO' | 'MATERIAL';
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  referenceCode: string;
  referenceBase: string;
  /** Referência conferida: dados da base, 'none' se o código não existe, null se ainda não conferida. */
  ref: RefInfo | 'none' | null;
};
const BASES = ['SINAPI', 'SBC'];
const REF_UF = 'RN';
const monthLabel = (m?: string | null) => (m ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : '');
const UNIDADES = ['un', 'm', 'm²', 'm³', 'kg', 't', 'L', 'h', 'dia', 'mês', 'vb', 'cj', 'pç', 'km'];
const emptyItem = (): DraftItem => ({ kind: 'SERVICO', description: '', unit: '', quantity: '', unitPrice: '', referenceCode: '', referenceBase: 'SINAPI', ref: null });
const parseQty = (v: string) => {
  const n = Number(String(v).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

function BudgetEditor({
  initial,
  onCancel,
  onSave,
  saving
}: {
  initial?: Budget | null;
  onCancel: () => void;
  onSave: (payload: { scope: string; items: unknown[]; attachments: Attachment[] }) => void;
  saving: boolean;
}) {
  const [scope, setScope] = useState(initial?.scope ?? '');
  const [items, setItems] = useState<DraftItem[]>(
    initial?.items.length
      ? initial.items.map((it) => ({
          kind: it.kind,
          description: it.description,
          unit: it.unit,
          quantity: qtyFmt(it.quantity),
          unitPrice: formatUnitPriceBr(it.unitPrice),
          referenceCode: it.referenceCode ?? '',
          referenceBase: it.referenceBase || 'SINAPI',
          ref:
            it.referencePrice != null && it.referenceCode
              ? { base: it.referenceBase || 'SINAPI', refMonth: it.referenceMonth ?? '', code: it.referenceCode, description: '', unit: null, price: it.referencePrice }
              : null
        }))
      : [emptyItem()]
  );
  const [attachments, setAttachments] = useState<Attachment[]>(initial?.attachments ?? []);
  const [uploading, setUploading] = useState(false);
  const set = (i: number, k: keyof DraftItem, v: string) =>
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, [k]: v, ...(k === 'referenceCode' || k === 'referenceBase' ? { ref: null } : {}) } : it)));
  const [searchFor, setSearchFor] = useState<number | null>(null);
  const [searchText, setSearchText] = useState('');
  const [searchRes, setSearchRes] = useState<RefInfo[]>([]);
  const applyRef = (i: number, r: RefInfo) =>
    setItems((prev) =>
      prev.map((it, idx) =>
        idx === i
          ? {
              ...it,
              referenceCode: r.code,
              referenceBase: r.base,
              ref: r,
              description: it.description || r.description,
              unit: it.unit || r.unit || '',
              unitPrice: it.unitPrice || formatUnitPriceBr(r.price)
            }
          : it
      )
    );
  const lookup = async (i: number) => {
    const it = items[i];
    const code = it.referenceCode.trim();
    if (!code) return;
    try {
      const res = await api.get('/gestao-os/referencias/lookup', { params: { base: it.referenceBase, uf: REF_UF, code } });
      const d = res.data?.data as RefInfo | null;
      if (d) applyRef(i, d);
      else setItems((prev) => prev.map((x, idx) => (idx === i ? { ...x, ref: 'none' } : x)));
    } catch {
      /* sem conferência agora; o servidor confere ao salvar */
    }
  };
  const runSearch = async (i: number, q: string) => {
    setSearchText(q);
    if (q.trim().length < 2) return setSearchRes([]);
    try {
      const res = await api.get('/gestao-os/referencias/search', { params: { base: items[i].referenceBase, uf: REF_UF, q } });
      setSearchRes((res.data?.data ?? []) as RefInfo[]);
    } catch {
      setSearchRes([]);
    }
  };
  const refPrice = (it: DraftItem) => (it.ref && it.ref !== 'none' ? it.ref.price : null);
  const isAbove = (it: DraftItem) => {
    const r = refPrice(it);
    return r !== null && (parseUnitPriceInputBr(it.unitPrice) ?? 0) > r + 0.00001;
  };
  const aboveCount = items.filter(isAbove).length;
  const lineTotal = (it: DraftItem) => Math.round(parseQty(it.quantity) * (parseUnitPriceInputBr(it.unitPrice) ?? 0) * 100) / 100;
  const total = items.reduce((a, it) => a + lineTotal(it), 0);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api.post('/gestao-os/upload-attachment', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      const d = res.data?.data;
      if (d?.url) setAttachments((prev) => [...prev, { url: d.url, name: d.name, mimeType: d.mimeType }]);
    } catch (e) {
      toast.error(errMsg(e, 'Falha no envio do arquivo'));
    } finally {
      setUploading(false);
    }
  };

  const submit = () => {
    onSave({
      scope,
      attachments,
      items: items.map((it) => ({
        kind: it.kind,
        description: it.description,
        unit: it.unit,
        quantity: parseQty(it.quantity),
        unitPrice: parseUnitPriceInputBr(it.unitPrice) ?? 0,
        referenceCode: it.referenceCode,
        referenceBase: it.referenceBase,
        referenceUf: REF_UF
      }))
    });
  };

  return (
    <div className={`${card} space-y-3`}>
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Escopo do serviço *</label>
        <textarea
          className={inputCls}
          rows={3}
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          placeholder="Ex.: troca do forro e da iluminação da sala 12, com retirada do material antigo"
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead>
            <tr>
              <th className={th}>Tipo</th>
              <th className={th}>Descrição</th>
              <th className={th}>Cód. ref.</th>
              <th className={th}>Un.</th>
              <th className={th}>Qtd</th>
              <th className={th}>Preço unit. (R$)</th>
              <th className={th}>Total</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td className={`${td} w-32`}>
                  <select className={inputCls} value={it.kind} onChange={(e) => set(i, 'kind', e.target.value)}>
                    <option value="SERVICO">Serviço</option>
                    <option value="MATERIAL">Material</option>
                  </select>
                </td>
                <td className={td}><input className={inputCls} value={it.description} onChange={(e) => set(i, 'description', e.target.value)} /></td>
                <td className={`${td} w-52`}>
                  <div className="flex gap-1">
                    <select className={`${inputCls} w-24`} value={it.referenceBase} onChange={(e) => set(i, 'referenceBase', e.target.value)}>
                      {BASES.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <input
                      className={inputCls}
                      value={it.referenceCode}
                      placeholder="Código"
                      onChange={(e) => set(i, 'referenceCode', e.target.value)}
                      onBlur={() => it.ref === null && void lookup(i)}
                    />
                  </div>
                  <button type="button" className="mt-1 text-[11px] text-blue-600 hover:underline dark:text-blue-400" onClick={() => { setSearchFor(searchFor === i ? null : i); setSearchText(''); setSearchRes([]); }}>
                    Buscar na base
                  </button>
                  {it.ref === 'none' ? (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">Código não encontrado na base {it.referenceBase}.</p>
                  ) : it.ref ? (
                    <p className={`text-[11px] ${isAbove(it) ? 'font-semibold text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`}>
                      {isAbove(it) ? 'Acima do máximo' : 'Dentro da referência'}: {money(it.ref.price)} ({it.ref.base} {monthLabel(it.ref.refMonth)})
                    </p>
                  ) : null}
                </td>
                <td className={`${td} w-24`}>
                  <select className={inputCls} value={it.unit} onChange={(e) => set(i, 'unit', e.target.value)}>
                    <option value="">—</option>
                    {(UNIDADES.includes(it.unit) || !it.unit ? UNIDADES : [it.unit, ...UNIDADES]).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </td>
                <td className={`${td} w-24`}><input className={inputCls} inputMode="decimal" value={it.quantity} onChange={(e) => set(i, 'quantity', e.target.value)} /></td>
                <td className={`${td} w-32`}>
                  <input className={inputCls} inputMode="decimal" value={it.unitPrice} placeholder="0,00" onChange={(e) => set(i, 'unitPrice', maskUnitPriceInputBr(e.target.value, 4))} />
                </td>
                <td className={`${td} w-28 whitespace-nowrap font-medium`}>{money(lineTotal(it))}</td>
                <td className={`${td} w-16`}>
                  {items.length > 1 ? (
                    <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}>
                      Remover
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {searchFor !== null && items[searchFor] ? (
        <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 dark:border-blue-900 dark:bg-blue-950/30">
          <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">
            Buscar na base {items[searchFor].referenceBase} ({REF_UF}) para o item {searchFor + 1}: digite o código ou parte da descrição
          </label>
          <input className={inputCls} autoFocus value={searchText} onChange={(e) => void runSearch(searchFor, e.target.value)} placeholder="Ex.: porta de madeira" />
          {searchRes.length ? (
            <ul className="mt-2 max-h-48 divide-y divide-gray-200 overflow-y-auto rounded border border-gray-200 bg-white text-xs dark:divide-gray-700 dark:border-gray-700 dark:bg-gray-900">
              {searchRes.map((r) => (
                <li key={r.code}>
                  <button type="button" className="flex w-full items-center justify-between gap-3 px-2 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800" onClick={() => { applyRef(searchFor, r); setSearchFor(null); }}>
                    <span>
                      <b>{r.code}</b> · {r.description}
                    </span>
                    <span className="whitespace-nowrap font-medium">{money(r.price)} / {r.unit || 'un'}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : searchText.trim().length >= 2 ? (
            <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">Nada encontrado. A base pode ainda não ter sido importada (Central de Chamados › Bases de preço).</p>
          ) : null}
        </div>
      ) : null}
      {aboveCount ? (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {aboveCount === 1 ? '1 item está' : `${aboveCount} itens estão`} acima do preço máximo da referência. O orçamento pode ser salvo e enviado, mas a aprovação fica bloqueada até a correção.
        </div>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={btnSecondary} onClick={() => setItems((prev) => [...prev, emptyItem()])}>
          + Item
        </button>
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Total: {money(total)}</p>
      </div>
      <div>
        <p className="mb-1 text-xs font-medium text-gray-700 dark:text-gray-300">Anexos (planilha, memorial, fotos)</p>
        <div className="flex flex-wrap items-center gap-2">
          {attachments.map((a, i) => (
            <span key={a.url} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs dark:bg-gray-800">
              {a.name}
              <button type="button" className="text-red-600" onClick={() => setAttachments((prev) => prev.filter((_, idx) => idx !== i))}>
                ×
              </button>
            </span>
          ))}
          <label className={`${btnSecondary} cursor-pointer`}>
            {uploading ? 'Enviando...' : 'Anexar arquivo'}
            <input
              type="file"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className={btnSecondary} onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button type="button" className={btnPrimary} onClick={submit} disabled={saving || uploading}>
          {saving ? 'Salvando...' : 'Salvar orçamento'}
        </button>
      </div>
    </div>
  );
}

/* ---------- visualização + decisões ---------- */

type ActionDef = { action: string; label: string; cls: string; reason?: 'required' | 'optional'; reasonHint?: string };

function availableActions(b: Budget, r: BudgetRights, isActive: boolean): ActionDef[] {
  const me = r.viewerId;
  const creator = b.createdById === me;
  const out: ActionDef[] = [];
  if (!isActive) {
    if (b.status === 'REJECTED' && r.canElaborate) {
      out.push({ action: 'CONTEST', label: 'Contestar rejeição', cls: btnSecondary, reason: 'required', reasonHint: 'Explique por que o orçamento deve ser reconsiderado' });
    }
    return out;
  }
  if ((b.status === 'DRAFT' || b.status === 'NEEDS_COMPLEMENT') && r.canElaborate) {
    out.push({ action: 'SUBMIT', label: 'Enviar para validação técnica', cls: btnPrimary, reason: 'optional', reasonHint: 'Observação (opcional)' });
  }
  if (b.status === 'NEEDS_COMPLEMENT' && r.canElaborate) {
    out.push({ action: 'CONTEST', label: 'Contestar correção', cls: btnSecondary, reason: 'required', reasonHint: 'Explique por que discorda da correção pedida' });
  }
  if ((b.status === 'IN_ANALYSIS' || b.status === 'CONTESTED') && r.canValidate && !creator) {
    out.push({ action: 'VALIDATE', label: 'Validar tecnicamente', cls: btnGreen, reason: 'optional', reasonHint: 'Ressalvas (opcional)' });
    out.push({ action: 'REQUEST_COMPLEMENT', label: 'Pedir correção', cls: btnSecondary, reason: 'required', reasonHint: 'O que precisa ser corrigido' });
    out.push({ action: 'REJECT', label: 'Rejeitar', cls: btnSecondary, reason: 'required', reasonHint: 'Motivo da rejeição' });
  }
  if (b.status === 'VALIDATED' && r.canApprove && !creator && b.validatedById !== me) {
    out.push({ action: 'APPROVE', label: 'Aprovar orçamento', cls: btnGreen, reason: 'optional', reasonHint: 'Observação (opcional)' });
    out.push({ action: 'REJECT', label: 'Rejeitar', cls: btnSecondary, reason: 'required', reasonHint: 'Motivo da rejeição' });
  }
  if (b.status !== 'APPROVED' && (r.canElaborate || r.isManager)) {
    out.push({ action: 'CANCEL', label: 'Cancelar orçamento', cls: btnSecondary, reason: 'required', reasonHint: 'Motivo do cancelamento' });
  }
  return out;
}

/** Por que o usuário não vê botões de decisão (ajuda a mostrar a segregação de funções). */
function waitingHint(b: Budget, r: BudgetRights): string | null {
  const me = r.viewerId;
  if (b.status === 'IN_ANALYSIS' || b.status === 'CONTESTED') {
    if (b.createdById === me && r.canValidate) return 'Você elaborou este orçamento: a validação técnica tem de ser feita por outra pessoa.';
    return 'Aguardando a validação técnica.';
  }
  if (b.status === 'VALIDATED') {
    if ((b.createdById === me || b.validatedById === me) && r.canApprove) {
      return 'Você elaborou ou validou este orçamento: a aprovação tem de ser feita por outra pessoa.';
    }
    const lim = r.canApprove ? r.approvalLimit : null;
    if (lim && lim.limit != null && b.total > lim.limit + 0.005) {
      return `Sua alçada para aprovar orçamento é ${lim.label}. Este orçamento (${money(b.total)}) está acima dela: se você aprovar, não conclui e o pedido segue para quem tem alçada maior.`;
    }
    if (lim) return `Validado tecnicamente. Sua alçada: ${lim.label}.`;
    return 'Validado tecnicamente. Aguardando a aprovação.';
  }
  if (b.status === 'NEEDS_COMPLEMENT') return 'Correção pedida pelo validador. Quem elaborou deve ajustar e reenviar.';
  return null;
}

export function GestaoOsBudgetView({
  budget,
  rights,
  isActive,
  onChanged,
  onEdit
}: {
  budget: Budget;
  rights: BudgetRights;
  isActive: boolean;
  onChanged: () => void;
  onEdit?: () => void;
}) {
  const [pending, setPending] = useState<ActionDef | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const actions = availableActions(budget, rights, isActive);
  const hint = isActive ? waitingHint(budget, rights) : null;
  const canEdit = isActive && rights.canElaborate && (budget.status === 'DRAFT' || budget.status === 'NEEDS_COMPLEMENT');

  const run = async (a: ActionDef) => {
    if (a.reason === 'required' && reason.trim().length < 5) {
      toast.error('Informe a justificativa');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/gestao-os/budgets/${budget.id}/action`, { action: a.action, reason });
      toast.success(`${a.label}: feito`);
      setPending(null);
      setReason('');
      onChanged();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível concluir'), { duration: 7000 });
      // Acima da alçada o servidor registra o encaminhamento: recarrega para mostrar na tramitação.
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  const generateSchedule = async () => {
    setBusy(true);
    try {
      await api.post(`/gestao-os/budgets/${budget.id}/generate-schedule`);
      toast.success('Cronograma gerado. Ajuste as datas na aba Cronograma.');
      onChanged();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível gerar o cronograma'));
    } finally {
      setBusy(false);
    }
  };

  const links: Array<{ label: string; value: string }> = [
    {
      label: 'Chamado / OS',
      value: [budget.displayNumber != null ? `Chamado #${budget.displayNumber}` : null, budget.osNumber != null ? `OS #${budget.osNumber}` : null]
        .filter(Boolean)
        .join(' · ') || '—'
    },
    { label: 'Imóvel', value: budget.buildingName || '—' },
    { label: 'Unidade / centro de custo', value: budget.unitLabel || '—' },
    { label: 'Contrato', value: budget.contract ? [budget.contract.number, budget.contract.name].filter(Boolean).join(' - ') : '—' },
    { label: 'Empenho', value: budget.commitment ? `${budget.commitment.number} (saldo ${money(budget.commitment.balance)})` : '—' },
    { label: 'Elaborado por', value: budget.createdByName || '—' },
    { label: 'Validação técnica', value: budget.validatedByName ? `${budget.validatedByName} em ${when(budget.validatedAt!)}` : '—' },
    { label: 'Aprovação', value: budget.approvedByName ? `${budget.approvedByName} em ${when(budget.approvedAt!)}` : '—' }
  ];

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Orçamento nº {budget.number}</p>
            <BudgetBadge status={budget.status} label={budget.statusLabel} />
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">Criado em {when(budget.createdAt)}</p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {links.map((l) => (
            <div key={l.label} className="rounded-lg bg-gray-50 p-2 dark:bg-gray-800/60">
              <p className="text-[11px] text-gray-500 dark:text-gray-400">{l.label}</p>
              <p className="text-sm text-gray-900 dark:text-gray-100">{l.value}</p>
            </div>
          ))}
        </div>
        {budget.scope ? (
          <div className="mt-3">
            <p className="text-[11px] font-semibold uppercase text-gray-500 dark:text-gray-400">Escopo</p>
            <p className="whitespace-pre-wrap text-sm text-gray-800 dark:text-gray-200">{budget.scope}</p>
          </div>
        ) : null}
      </div>

      {isActive && budget.itemsAboveReference?.length ? (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <p className="font-semibold">Aprovação bloqueada: preço acima da referência</p>
          <ul className="mt-1 list-disc pl-5">
            {budget.itemsAboveReference.map((o) => (
              <li key={o.position}>
                Item {o.position} «{o.description}»: {money(o.unitPrice)} contra o máximo de {money(o.referencePrice)} ({o.base} {monthLabel(o.month)}), {money(o.overBy)} acima.
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs">Quem elabora precisa corrigir o preço ou a referência para o orçamento poder ser aprovado.</p>
        </div>
      ) : null}

      <div className={card}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr>
                <th className={th}>#</th>
                <th className={th}>Tipo</th>
                <th className={th}>Descrição</th>
                <th className={th}>Referência</th>
                <th className={th}>Un.</th>
                <th className={th}>Qtd</th>
                <th className={th}>Preço unit.</th>
                <th className={th}>Total</th>
              </tr>
            </thead>
            <tbody>
              {budget.items.map((it, i) => (
                <tr key={it.id ?? i} className="border-t border-gray-100 dark:border-gray-800">
                  <td className={td}>{i + 1}</td>
                  <td className={td}>{it.kind === 'MATERIAL' ? 'Material' : 'Serviço'}</td>
                  <td className={td}>{it.description}</td>
                  <td className={td}>
                    {it.referenceCode ? (
                      <>
                        <span>{it.referenceBase ? `${it.referenceBase} ` : ''}{it.referenceCode}</span>
                        {it.referencePrice != null ? (
                          <p className={`text-[11px] ${it.aboveReference ? 'font-semibold text-red-600 dark:text-red-400' : 'text-green-700 dark:text-green-400'}`}>
                            {it.aboveReference ? 'Acima do máximo' : 'Dentro da referência'}: {money(it.referencePrice)} ({monthLabel(it.referenceMonth)})
                          </p>
                        ) : (
                          <p className="text-[11px] text-gray-500">Não conferido (base não importada)</p>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={td}>{it.unit}</td>
                  <td className={td}>{qtyFmt(it.quantity)}</td>
                  <td className={`${td} whitespace-nowrap`}>{money(it.unitPrice)}</td>
                  <td className={`${td} whitespace-nowrap font-medium`}>{money(it.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-4 text-sm">
          <span className="text-gray-600 dark:text-gray-300">Serviços: {money(budget.servicesTotal)}</span>
          <span className="text-gray-600 dark:text-gray-300">Materiais: {money(budget.materialsTotal)}</span>
          <span className="font-semibold text-gray-900 dark:text-gray-50">Total: {money(budget.total)}</span>
        </div>
        {budget.attachments.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {budget.attachments.map((a) => (
              <a key={a.url} href={resolveApiMediaUrl(a.url) || a.url} target="_blank" rel="noreferrer" className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-blue-700 hover:underline dark:bg-gray-800 dark:text-blue-300">
                📎 {a.name}
              </a>
            ))}
          </div>
        ) : null}
      </div>

      {hint || actions.length || canEdit || (budget.status === 'APPROVED' && rights.isManager && !budget.scheduleGeneratedAt) ? (
        <div className={card}>
          {hint ? <p className="mb-2 text-xs text-gray-600 dark:text-gray-300">{hint}</p> : null}
          <div className="flex flex-wrap gap-2">
            {canEdit && onEdit ? (
              <button type="button" className={btnSecondary} onClick={onEdit} disabled={busy}>
                Editar orçamento
              </button>
            ) : null}
            {actions.map((a) => (
              <button
                key={a.action + a.label}
                type="button"
                className={a.cls}
                disabled={busy}
                onClick={() => {
                  setPending(a);
                  setReason('');
                }}
              >
                {a.label}
              </button>
            ))}
            {budget.status === 'APPROVED' && rights.isManager && !budget.scheduleGeneratedAt ? (
              <button type="button" className={btnSecondary} disabled={busy} onClick={generateSchedule}>
                Gerar cronograma a partir do orçamento
              </button>
            ) : null}
          </div>
          {pending ? (
            <div className="mt-3 space-y-2 rounded-lg bg-gray-50 p-3 dark:bg-gray-800/60">
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">{pending.label}</p>
              <textarea
                className={inputCls}
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={pending.reasonHint + (pending.reason === 'required' ? ' *' : '')}
              />
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                Fica registrado com seu nome, CPF, matrícula, data e hora.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" className={btnSecondary} onClick={() => setPending(null)} disabled={busy}>
                  Voltar
                </button>
                <button type="button" className={pending.cls === btnSecondary ? btnPrimary : pending.cls} onClick={() => run(pending)} disabled={busy}>
                  {busy ? 'Salvando...' : 'Confirmar'}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className={card}>
        <p className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-50">Tramitação</p>
        <ol className="space-y-2">
          {[...budget.events].reverse().map((e) => {
            const cpf = maskCpf(e.byCpf);
            return (
              <li key={e.id} className="rounded-lg border border-gray-100 p-2 text-sm dark:border-gray-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-gray-900 dark:text-gray-100">{e.label}</span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">{when(e.at)}</span>
                </div>
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  {e.byName || '—'}
                  {e.role ? ` · ${e.role}` : ''}
                  {e.byRegistration ? ` · Matrícula ${e.byRegistration}` : ''}
                  {cpf ? ` · CPF ${cpf}` : ''}
                </p>
                {e.fromLabel || e.toLabel ? (
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {e.fromLabel ? `${e.fromLabel} → ` : ''}
                    {e.toLabel}
                  </p>
                ) : null}
                {e.reason ? <p className="mt-1 text-xs text-gray-800 dark:text-gray-200">Justificativa: {e.reason}</p> : null}
                {e.detail ? <p className="text-xs text-gray-500 dark:text-gray-400">{e.detail}</p> : null}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

/* ---------- aba da OS ---------- */

type TabData = { active: Budget | null; history: Budget[]; rights: BudgetRights };

export function GestaoOsBudgetTab({ workOrderId }: { workOrderId: string }) {
  const queryClient = useQueryClient();
  const key = ['gestao-os-budget', workOrderId];
  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/gestao-os/budgets/by-os/${workOrderId}`)).data?.data as TabData,
    retry: false
  });
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null);
  const [saving, setSaving] = useState(false);
  const [openHistory, setOpenHistory] = useState<string | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budgets'] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-budget-inbox'] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', workOrderId] });
    void queryClient.invalidateQueries({ queryKey: ['gestao-os-timeline', workOrderId] });
  };

  if (isLoading) return <p className="text-sm text-gray-500">Carregando orçamento...</p>;
  if (error || !data) return <p className="text-sm text-red-600">{errMsg(error, 'Não foi possível carregar o orçamento')}</p>;
  const { active, history, rights } = data;

  const save = async (payload: { scope: string; items: unknown[]; attachments: Attachment[] }) => {
    setSaving(true);
    try {
      if (editing === 'edit' && active) await api.put(`/gestao-os/budgets/${active.id}`, payload);
      else await api.post(`/gestao-os/budgets/by-os/${workOrderId}`, payload);
      toast.success('Orçamento salvo');
      setEditing(null);
      refresh();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível salvar'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {editing ? (
        <BudgetEditor initial={editing === 'edit' ? active : null} onCancel={() => setEditing(null)} onSave={save} saving={saving} />
      ) : active ? (
        <GestaoOsBudgetView budget={active} rights={rights} isActive onChanged={refresh} onEdit={() => setEditing('edit')} />
      ) : (
        <div className={`${card} text-center`}>
          <p className="text-sm text-gray-600 dark:text-gray-300">Esta OS ainda não tem orçamento em andamento.</p>
          {rights.canElaborate && !rights.osClosed ? (
            <button type="button" className={`${btnPrimary} mt-3`} onClick={() => setEditing('new')}>
              Novo orçamento
            </button>
          ) : null}
        </div>
      )}

      {history.length ? (
        <div className={card}>
          <p className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-50">Orçamentos anteriores</p>
          <div className="space-y-2">
            {history.map((h) => (
              <div key={h.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-left text-sm dark:bg-gray-800/60"
                  onClick={() => setOpenHistory(openHistory === h.id ? null : h.id)}
                >
                  <span className="flex items-center gap-2">
                    Nº {h.number} <BudgetBadge status={h.status} label={h.statusLabel} />
                  </span>
                  <span>{money(h.total)}</span>
                </button>
                {openHistory === h.id ? (
                  <div className="mt-2">
                    <GestaoOsBudgetView budget={h} rights={rights} isActive={false} onChanged={refresh} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
