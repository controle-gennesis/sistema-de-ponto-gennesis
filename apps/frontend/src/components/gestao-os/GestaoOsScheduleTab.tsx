'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import type { GestaoOsWorkOrder } from '@/app/ponto/sistema-gestao-os/gestaoOsTypes';

/** Cronograma, evolução física e medições da OS (requisito 29). */
type StageProgress = { at: string; byName?: string; executedQty: number; note?: string };
type Stage = {
  id: string;
  name: string;
  unit: string;
  plannedQty: number;
  unitPrice: number;
  plannedStart: string;
  plannedEnd: string;
  milestone: boolean;
  baseline?: { plannedQty: number; unitPrice: number; plannedStart: string; plannedEnd: string };
  progress?: StageProgress[];
};
type Schedule = { baselineAt?: string; baselineByName?: string; stages: Stage[] };
type MeasurementItem = {
  stageId: string;
  stageName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  amount: number;
};
type Measurement = {
  id: string;
  number: number;
  periodStart: string;
  periodEnd: string;
  note?: string;
  items: MeasurementItem[];
  total: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  createdById: string;
  createdByName?: string;
  decidedAt?: string;
  decidedByName?: string;
  rejectReason?: string;
  commitmentNumber?: string;
};
type LogEntry = {
  id: string;
  at: string;
  byName?: string;
  kind: string;
  title: string;
  detail?: string;
  reason?: string;
  changes?: Array<{ stage: string; label: string; from: string; to: string }>;
};

type DetailWithSchedule = GestaoOsWorkOrder & {
  schedule?: Schedule | null;
  scheduleLog?: LogEntry[] | null;
  measurements?: Measurement[] | null;
  canEditSchedule?: boolean;
  canMeasure?: boolean;
  canDecideMeasurement?: boolean;
  viewerId?: string;
  viewerIsAdmin?: boolean;
};

type DraftStage = {
  id: string;
  name: string;
  unit: string;
  plannedQty: string;
  unitPrice: string;
  plannedStart: string;
  plannedEnd: string;
  milestone: boolean;
};

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
const pct = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString('pt-BR')}%`;
const dateBr = (iso?: string) => {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const toNumber = (v: string) => Number(String(v).replace(/\./g, '').replace(',', '.'));
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const executedOf = (s: Stage) => (s.progress?.length ? s.progress[s.progress.length - 1].executedQty : 0);

/** Fração do prazo da etapa já decorrida até hoje (0 a 1), para o físico previsto. */
function plannedFraction(start: string, end: string, today: string) {
  if (today < start) return 0;
  if (today >= end) return 1;
  const a = new Date(`${start}T12:00:00`).getTime();
  const b = new Date(`${end}T12:00:00`).getTime();
  const t = new Date(`${today}T12:00:00`).getTime();
  const days = (b - a) / 86400000 + 1;
  return Math.min(1, Math.max(0, ((t - a) / 86400000 + 1) / days));
}

const inputCls =
  'w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnPrimary =
  'rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
const card = 'rounded-xl border border-gray-200 p-4 dark:border-gray-700';
const th = 'px-2 py-1.5 text-left text-[11px] font-semibold uppercase text-gray-500 dark:text-gray-400';
const td = 'px-2 py-1.5 align-top text-sm text-gray-800 dark:text-gray-200';

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'Medida · pendente', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200' },
  APPROVED: { label: 'Aprovada', cls: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200' },
  REJECTED: { label: 'Rejeitada', cls: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200' },
};

export function GestaoOsScheduleTab({ detail: rawDetail }: { detail: GestaoOsWorkOrder }) {
  const detail = rawDetail as DetailWithSchedule;
  const queryClient = useQueryClient();
  const schedule: Schedule = detail.schedule && Array.isArray(detail.schedule.stages) ? detail.schedule : { stages: [] };
  const stages = schedule.stages;
  const measurements = Array.isArray(detail.measurements) ? detail.measurements : [];
  const log = Array.isArray(detail.scheduleLog) ? detail.scheduleLog : [];
  const closed = detail.status === 'CLOSED' || detail.status === 'CANCELLED';
  const suspended = (detail.suspensions ?? []).some((s) => !s.resumedAt);
  const running = detail.status === 'IN_PROGRESS' || detail.status === 'WAITING_PARTS';
  const hasBaseline = Boolean(schedule.baselineAt);
  const today = todayIso();

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DraftStage[]>([]);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [progStage, setProgStage] = useState('');
  const [progQty, setProgQty] = useState('');
  const [progNote, setProgNote] = useState('');
  const [measuring, setMeasuring] = useState(false);
  const [mStart, setMStart] = useState(today);
  const [mEnd, setMEnd] = useState(today);
  const [mNote, setMNote] = useState('');
  const [mQty, setMQty] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [openMeasurement, setOpenMeasurement] = useState<string | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['gestao-os-commitment', detail.id] });
    await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', detail.id] });
    await queryClient.invalidateQueries({ queryKey: ['gestao-os-timeline', detail.id] });
  };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setSaving(true);
    try {
      await fn();
      toast.success(ok);
      await refresh();
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível salvar', { duration: 7000 });
      // Medição acima da alçada: o servidor registra o encaminhamento no histórico.
      if (err?.response?.status === 403) await refresh();
      return false;
    } finally {
      setSaving(false);
    }
  };

  const measuredBy = useMemo(() => {
    const map = new Map<string, { pending: number; approved: number; rejected: number }>();
    for (const m of measurements) {
      for (const it of m.items) {
        const cur = map.get(it.stageId) ?? { pending: 0, approved: 0, rejected: 0 };
        if (m.status === 'PENDING') cur.pending += it.quantity;
        else if (m.status === 'APPROVED') cur.approved += it.quantity;
        else cur.rejected += it.quantity;
        map.set(it.stageId, cur);
      }
    }
    return map;
  }, [measurements]);

  const totals = useMemo(() => {
    const planned = stages.reduce((a, s) => a + s.plannedQty * s.unitPrice, 0);
    const baselineTotal = stages.reduce(
      (a, s) => a + (s.baseline ? s.baseline.plannedQty * s.baseline.unitPrice : 0),
      0
    );
    const executed = stages.reduce((a, s) => a + executedOf(s) * s.unitPrice, 0);
    const plannedToDate = stages.reduce(
      (a, s) => a + s.plannedQty * s.unitPrice * plannedFraction(s.plannedStart, s.plannedEnd, today),
      0
    );
    const baselineToDate = stages.reduce(
      (a, s) =>
        a +
        (s.baseline
          ? s.baseline.plannedQty * s.baseline.unitPrice * plannedFraction(s.baseline.plannedStart, s.baseline.plannedEnd, today)
          : 0),
      0
    );
    const sum = (st: Measurement['status']) => measurements.filter((m) => m.status === st).reduce((a, m) => a + m.total, 0);
    const approved = sum('APPROVED');
    const pending = sum('PENDING');
    return {
      planned,
      baselineTotal,
      executed,
      physicalPct: planned > 0 ? (executed / planned) * 100 : 0,
      plannedPct: planned > 0 ? (plannedToDate / planned) * 100 : 0,
      baselinePct: baselineTotal > 0 ? (baselineToDate / baselineTotal) * 100 : 0,
      approved,
      pending,
      rejected: sum('REJECTED'),
      toMeasure: Math.max(0, planned - approved - pending),
    };
  }, [stages, measurements, today]);

  const startEdit = () => {
    setDraft(
      (stages.length
        ? stages
        : [{ id: '', name: '', unit: '', plannedQty: 0, unitPrice: 0, plannedStart: today, plannedEnd: today, milestone: false }]
      ).map((s) => ({
        id: s.id,
        name: s.name,
        unit: s.unit,
        plannedQty: s.plannedQty ? String(s.plannedQty).replace('.', ',') : '',
        unitPrice: s.unitPrice ? String(s.unitPrice).replace('.', ',') : '',
        plannedStart: s.plannedStart,
        plannedEnd: s.plannedEnd,
        milestone: s.milestone,
      }))
    );
    setReason('');
    setEditing(true);
  };
  const setDraftField = (i: number, key: keyof DraftStage, value: string | boolean) =>
    setDraft((prev) => prev.map((row, idx) => (idx === i ? { ...row, [key]: value } : row)));
  const saveDraft = async () => {
    const ok = await run(
      () =>
        api.put(`/gestao-os/${detail.id}/schedule`, {
          reason,
          stages: draft.map((d) => ({
            id: d.id || undefined,
            name: d.name,
            unit: d.unit,
            plannedQty: toNumber(d.plannedQty),
            unitPrice: toNumber(d.unitPrice),
            plannedStart: d.plannedStart,
            plannedEnd: d.plannedEnd,
            milestone: d.milestone,
          })),
        }),
      hasBaseline ? 'Cronograma reprogramado' : 'Etapas salvas'
    );
    if (ok) setEditing(false);
  };
  const draftTotal = draft.reduce((a, d) => a + (toNumber(d.plannedQty) || 0) * (toNumber(d.unitPrice) || 0), 0);

  const saveProgress = async () => {
    const ok = await run(
      () =>
        api.post(`/gestao-os/${detail.id}/schedule/progress`, {
          stageId: progStage,
          executedQty: toNumber(progQty),
          note: progNote,
        }),
      'Evolução registrada'
    );
    if (ok) {
      setProgQty('');
      setProgNote('');
    }
  };

  const measurementPreview = stages
    .map((s) => {
      const q = toNumber(mQty[s.id] ?? '');
      return { stage: s, qty: Number.isFinite(q) && q > 0 ? q : 0 };
    })
    .filter((r) => r.qty > 0);
  const measurementTotal = measurementPreview.reduce((a, r) => a + Math.round(r.qty * r.stage.unitPrice * 100) / 100, 0);
  const saveMeasurement = async () => {
    const ok = await run(
      () =>
        api.post(`/gestao-os/${detail.id}/measurements`, {
          periodStart: mStart,
          periodEnd: mEnd,
          note: mNote,
          items: measurementPreview.map((r) => ({ stageId: r.stage.id, quantity: r.qty })),
        }),
      'Medição lançada; aguardando aprovação'
    );
    if (ok) {
      setMeasuring(false);
      setMQty({});
      setMNote('');
    }
  };
  const decide = async (measurementId: string, decision: 'APPROVE' | 'REJECT') => {
    const ok = await run(
      () =>
        api.post(`/gestao-os/${detail.id}/measurements/decision`, {
          measurementId,
          decision,
          reason: decision === 'REJECT' ? rejectReason : undefined,
        }),
      decision === 'APPROVE' ? 'Medição aprovada' : 'Medição rejeitada'
    );
    if (ok) {
      setRejecting(null);
      setRejectReason('');
    }
  };

  // Histórico do cronograma: reprogramações, evolução, medições e paralisações (suspensões).
  const history = [
    ...log.map((e) => ({ ...e, sortAt: e.at })),
    ...(detail.suspensions ?? []).flatMap((s) => [
      { id: `susp-${s.id}`, at: s.at, sortAt: s.at, byName: s.byName, kind: 'SUSPENSION', title: 'Paralisação (OS suspensa)', reason: s.reason } as LogEntry & { sortAt: string },
      ...(s.resumedAt
        ? [{ id: `res-${s.id}`, at: s.resumedAt, sortAt: s.resumedAt, byName: s.resumedByName, kind: 'RESUME', title: 'OS retomada após paralisação' } as LogEntry & { sortAt: string }]
        : []),
    ]),
  ].sort((a, b) => (a.sortAt < b.sortAt ? 1 : -1));

  return (
    <div className="space-y-4">
      {/* Resumo */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {[
          { label: 'Valor previsto', value: money(totals.planned), hint: hasBaseline && totals.baselineTotal !== totals.planned ? `Inicial: ${money(totals.baselineTotal)}` : undefined },
          { label: 'Físico previsto até hoje', value: pct(totals.plannedPct), hint: hasBaseline ? `Planejamento inicial: ${pct(totals.baselinePct)}` : undefined },
          { label: 'Físico executado', value: pct(totals.physicalPct), hint: money(totals.executed) },
          { label: 'Medido e aprovado', value: money(totals.approved) },
          { label: 'Medido pendente', value: money(totals.pending) },
          { label: 'Previsto a medir (saldo)', value: money(totals.toMeasure) },
        ].map((c) => (
          <div key={c.label} className="rounded-lg border border-gray-200 p-2.5 dark:border-gray-700">
            <p className="text-[11px] text-gray-500 dark:text-gray-400">{c.label}</p>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">{c.value}</p>
            {c.hint ? <p className="text-[11px] text-gray-500 dark:text-gray-400">{c.hint}</p> : null}
          </div>
        ))}
      </div>

      {/* Cronograma */}
      <div className={card}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Cronograma</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {hasBaseline
                ? `Planejamento inicial fechado em ${when(schedule.baselineAt!)}${schedule.baselineByName ? ` por ${schedule.baselineByName}` : ''}. Preços unitários aprovados; mudanças só por reprogramação com justificativa.`
                : 'Planejamento em montagem. Ao fechar, ele vira o planejamento inicial e os preços ficam travados.'}
            </p>
          </div>
          {detail.canEditSchedule && !closed && !editing ? (
            <div className="flex gap-2">
              <button type="button" className={btnSecondary} onClick={startEdit}>
                {stages.length === 0 ? 'Montar cronograma' : hasBaseline ? 'Reprogramar' : 'Editar etapas'}
              </button>
              {!hasBaseline && stages.length > 0 ? (
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={saving}
                  onClick={() => run(() => api.post(`/gestao-os/${detail.id}/schedule/baseline`), 'Planejamento inicial fechado')}
                >
                  Fechar planejamento inicial
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {editing ? (
          <div className="space-y-2">
            <div className="overflow-x-auto">
              <table className="min-w-[860px] w-full">
                <thead>
                  <tr>
                    <th className={th}>Etapa / serviço</th>
                    <th className={th}>Un.</th>
                    <th className={th}>Qtd prevista</th>
                    <th className={th}>Preço unit. (R$)</th>
                    <th className={th}>Início</th>
                    <th className={th}>Fim</th>
                    <th className={th}>Marco</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {draft.map((d, i) => (
                    <tr key={d.id || `new-${i}`}>
                      <td className={td}><input className={inputCls} value={d.name} onChange={(e) => setDraftField(i, 'name', e.target.value)} /></td>
                      <td className={`${td} w-20`}><input className={inputCls} value={d.unit} placeholder="m²" onChange={(e) => setDraftField(i, 'unit', e.target.value)} /></td>
                      <td className={`${td} w-28`}><input className={inputCls} inputMode="decimal" value={d.plannedQty} onChange={(e) => setDraftField(i, 'plannedQty', e.target.value)} /></td>
                      <td className={`${td} w-32`}><input className={inputCls} inputMode="decimal" value={d.unitPrice} onChange={(e) => setDraftField(i, 'unitPrice', e.target.value)} /></td>
                      <td className={`${td} w-36`}><input type="date" className={inputCls} value={d.plannedStart} onChange={(e) => setDraftField(i, 'plannedStart', e.target.value)} /></td>
                      <td className={`${td} w-36`}><input type="date" className={inputCls} value={d.plannedEnd} onChange={(e) => setDraftField(i, 'plannedEnd', e.target.value)} /></td>
                      <td className={`${td} w-16 text-center`}><input type="checkbox" checked={d.milestone} onChange={(e) => setDraftField(i, 'milestone', e.target.checked)} /></td>
                      <td className={`${td} w-16`}>
                        <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => setDraft((prev) => prev.filter((_, idx) => idx !== i))}>
                          Retirar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className={btnSecondary}
                onClick={() =>
                  setDraft((prev) => [
                    ...prev,
                    { id: '', name: '', unit: '', plannedQty: '', unitPrice: '', plannedStart: today, plannedEnd: today, milestone: false },
                  ])
                }
              >
                + Etapa
              </button>
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Total previsto: {money(draftTotal)}</p>
            </div>
            {hasBaseline ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300">Justificativa da reprogramação *</label>
                <textarea className={inputCls} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: prazo estendido por chuva; quantidade revista após vistoria" />
              </div>
            ) : null}
            <div className="flex gap-2">
              <button type="button" className={btnPrimary} disabled={saving} onClick={saveDraft}>{saving ? 'Salvando...' : 'Salvar'}</button>
              <button type="button" className={btnSecondary} disabled={saving} onClick={() => setEditing(false)}>Cancelar</button>
            </div>
          </div>
        ) : stages.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma etapa cadastrada.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[920px] w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead>
                <tr>
                  <th className={th}>Etapa</th>
                  <th className={th}>Previsto</th>
                  <th className={th}>Preço unit.</th>
                  <th className={th}>Valor</th>
                  <th className={th}>% programado</th>
                  <th className={th}>Prazo</th>
                  <th className={th}>Previsto até hoje</th>
                  <th className={th}>Executado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {stages.map((s) => {
                  const value = s.plannedQty * s.unitPrice;
                  const exec = executedOf(s);
                  const b = s.baseline;
                  const changed =
                    b && (b.plannedQty !== s.plannedQty || b.unitPrice !== s.unitPrice || b.plannedStart !== s.plannedStart || b.plannedEnd !== s.plannedEnd);
                  return (
                    <tr key={s.id}>
                      <td className={td}>
                        <span className="font-medium">{s.name}</span>
                        {s.milestone ? (
                          <span className="ml-1.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">Marco</span>
                        ) : null}
                        {changed ? <p className="text-[11px] text-amber-700 dark:text-amber-300">Reprogramada · inicial: {num(b!.plannedQty)} {s.unit}, {dateBr(b!.plannedStart)} a {dateBr(b!.plannedEnd)}</p> : null}
                      </td>
                      <td className={td}>{num(s.plannedQty)} {s.unit}</td>
                      <td className={td}>{money(s.unitPrice)}</td>
                      <td className={td}>{money(value)}</td>
                      <td className={td}>{pct(totals.planned > 0 ? (value / totals.planned) * 100 : 0)}</td>
                      <td className={td}>{dateBr(s.plannedStart)} a {dateBr(s.plannedEnd)}</td>
                      <td className={td}>{pct(plannedFraction(s.plannedStart, s.plannedEnd, today) * 100)}</td>
                      <td className={td}>
                        {num(exec)} {s.unit} ({pct(s.plannedQty > 0 ? (exec / s.plannedQty) * 100 : 0)})
                        <div className="mt-1 h-1.5 w-24 rounded bg-gray-200 dark:bg-gray-700">
                          <div className="h-1.5 rounded bg-green-600" style={{ width: `${Math.min(100, s.plannedQty > 0 ? (exec / s.plannedQty) * 100 : 0)}%` }} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Evolução física */}
      {hasBaseline ? (
        <div className={card}>
          <p className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-50">Registrar evolução física</p>
          {detail.canMeasure && running && !suspended ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <select className={inputCls} value={progStage} onChange={(e) => setProgStage(e.target.value)}>
                <option value="">Etapa</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (feito {num(executedOf(s))} de {num(s.plannedQty)} {s.unit})
                  </option>
                ))}
              </select>
              <input className={inputCls} inputMode="decimal" placeholder="Qtd executada acumulada" value={progQty} onChange={(e) => setProgQty(e.target.value)} />
              <input className={inputCls} placeholder="Observação (opcional)" value={progNote} onChange={(e) => setProgNote(e.target.value)} />
              <button type="button" className={btnPrimary} disabled={saving || !progStage || !progQty} onClick={saveProgress}>Registrar</button>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 sm:col-span-4">
                Informe o total já executado da etapa (acumulado). O registro também aparece na aba Andamento.
              </p>
            </div>
          ) : (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {suspended
                ? 'OS suspensa (paralisação): retome a OS para registrar a evolução.'
                : !running
                  ? 'A evolução é registrada com a OS em execução ou aguardando peça.'
                  : 'Só o técnico, a equipe ou o gestor registram a evolução.'}
            </p>
          )}
        </div>
      ) : null}

      {/* Empenho que paga as medições (req 09/10) */}
      <GestaoOsCommitmentCard workOrderId={detail.id} pendingTotal={totals.pending} />

      {/* Medições */}
      {hasBaseline ? (
        <div className={card}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Medições</p>
            {detail.canMeasure && !closed && !suspended && !measuring ? (
              <button type="button" className={btnPrimary} onClick={() => setMeasuring(true)}>Nova medição</button>
            ) : null}
          </div>

          <div className="mb-3 overflow-x-auto">
            <table className="min-w-[720px] w-full divide-y divide-gray-200 dark:divide-gray-700">
              <thead>
                <tr>
                  <th className={th}>Etapa</th>
                  <th className={th}>Prevista</th>
                  <th className={th}>Medida · pendente</th>
                  <th className={th}>Aprovada</th>
                  <th className={th}>Rejeitada</th>
                  <th className={th}>Prevista a medir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {stages.map((s) => {
                  const m = measuredBy.get(s.id) ?? { pending: 0, approved: 0, rejected: 0 };
                  const saldo = Math.max(0, s.plannedQty - m.pending - m.approved);
                  return (
                    <tr key={s.id}>
                      <td className={td}>{s.name}</td>
                      <td className={td}>{num(s.plannedQty)} {s.unit}<br /><span className="text-xs text-gray-500">{money(s.plannedQty * s.unitPrice)}</span></td>
                      <td className={td}>{num(m.pending)}<br /><span className="text-xs text-gray-500">{money(m.pending * s.unitPrice)}</span></td>
                      <td className={td}>{num(m.approved)}<br /><span className="text-xs text-gray-500">{money(m.approved * s.unitPrice)}</span></td>
                      <td className={td}>{num(m.rejected)}<br /><span className="text-xs text-gray-500">{money(m.rejected * s.unitPrice)}</span></td>
                      <td className={td}>{num(saldo)}<br /><span className="text-xs text-gray-500">{money(saldo * s.unitPrice)}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {measuring ? (
            <div className="mb-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 dark:border-amber-800 dark:bg-amber-950/20">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs text-gray-600 dark:text-gray-300">Período de</label>
                  <input type="date" className={inputCls} value={mStart} onChange={(e) => setMStart(e.target.value)} />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-gray-600 dark:text-gray-300">até</label>
                  <input type="date" className={inputCls} value={mEnd} onChange={(e) => setMEnd(e.target.value)} />
                </div>
                <div className="col-span-2">
                  <label className="mb-1 block text-xs text-gray-600 dark:text-gray-300">Observação</label>
                  <input className={inputCls} value={mNote} onChange={(e) => setMNote(e.target.value)} />
                </div>
              </div>
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={th}>Etapa</th>
                    <th className={th}>Saldo a medir</th>
                    <th className={th}>Qtd medida</th>
                    <th className={th}>× Preço unit.</th>
                    <th className={th}>= Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {stages.map((s) => {
                    const m = measuredBy.get(s.id) ?? { pending: 0, approved: 0, rejected: 0 };
                    const saldo = Math.max(0, s.plannedQty - m.pending - m.approved);
                    const q = toNumber(mQty[s.id] ?? '');
                    return (
                      <tr key={s.id}>
                        <td className={td}>{s.name}</td>
                        <td className={td}>{num(saldo)} {s.unit}</td>
                        <td className={`${td} w-32`}>
                          <input className={inputCls} inputMode="decimal" disabled={saldo <= 0} value={mQty[s.id] ?? ''} onChange={(e) => setMQty((prev) => ({ ...prev, [s.id]: e.target.value }))} />
                        </td>
                        <td className={td}>{money(s.unitPrice)}</td>
                        <td className={td}>{Number.isFinite(q) && q > 0 ? money(Math.round(q * s.unitPrice * 100) / 100) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Total da medição: {money(measurementTotal)}</p>
                <div className="flex gap-2">
                  <button type="button" className={btnPrimary} disabled={saving || measurementPreview.length === 0} onClick={saveMeasurement}>Lançar medição</button>
                  <button type="button" className={btnSecondary} disabled={saving} onClick={() => setMeasuring(false)}>Cancelar</button>
                </div>
              </div>
            </div>
          ) : null}

          {measurements.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma medição registrada.</p>
          ) : (
            <ul className="space-y-2">
              {[...measurements].reverse().map((m) => {
                const badge = STATUS_BADGE[m.status];
                const own = m.createdById === detail.viewerId && !detail.viewerIsAdmin;
                return (
                  <li key={m.id} className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button type="button" className="text-left" onClick={() => setOpenMeasurement((prev) => (prev === m.id ? null : m.id))}>
                        <span className="text-sm font-semibold text-gray-900 dark:text-gray-50">Medição nº {m.number}</span>
                        <span className="ml-2 text-xs text-gray-500">{dateBr(m.periodStart)} a {dateBr(m.periodEnd)} · {money(m.total)}</span>
                      </button>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge.cls}`}>{badge.label}</span>
                    </div>
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Lançada por {m.createdByName ?? 'usuário'} em {when(m.createdAt)}
                      {m.decidedAt ? ` · ${m.status === 'APPROVED' ? 'Aprovada' : 'Rejeitada'} por ${m.decidedByName ?? 'usuário'} em ${when(m.decidedAt)}` : ''}
                      {m.rejectReason ? ` · Motivo: ${m.rejectReason}` : ''}
                      {m.commitmentNumber ? ` · Paga pelo empenho ${m.commitmentNumber}` : ''}
                    </p>
                    {openMeasurement === m.id ? (
                      <table className="mt-2 w-full">
                        <tbody>
                          {m.items.map((it) => (
                            <tr key={it.stageId}>
                              <td className={td}>{it.stageName}</td>
                              <td className={td}>{num(it.quantity)} {it.unit} × {money(it.unitPrice)}</td>
                              <td className={`${td} text-right font-medium`}>{money(it.amount)}</td>
                            </tr>
                          ))}
                          {m.note ? (
                            <tr><td colSpan={3} className="px-2 py-1 text-xs text-gray-500">Obs.: {m.note}</td></tr>
                          ) : null}
                        </tbody>
                      </table>
                    ) : null}
                    {m.status === 'PENDING' && detail.canDecideMeasurement && !closed ? (
                      own ? (
                        <p className="mt-2 text-xs text-gray-500">Você lançou esta medição; outro gestor aprova ou rejeita.</p>
                      ) : rejecting === m.id ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <input className={`${inputCls} max-w-md`} placeholder="Motivo da rejeição" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                          <button type="button" className={btnPrimary} disabled={saving || rejectReason.trim().length < 5} onClick={() => decide(m.id, 'REJECT')}>Confirmar rejeição</button>
                          <button type="button" className={btnSecondary} onClick={() => setRejecting(null)}>Cancelar</button>
                        </div>
                      ) : (
                        <div className="mt-2 flex gap-2">
                          <button type="button" className={btnPrimary} disabled={saving} onClick={() => decide(m.id, 'APPROVE')}>Aprovar</button>
                          <button type="button" className={btnSecondary} disabled={saving} onClick={() => { setRejecting(m.id); setRejectReason(''); }}>Rejeitar</button>
                        </div>
                      )
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {/* Histórico */}
      <div className={card}>
        <p className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-50">Histórico do cronograma</p>
        {history.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">Nada registrado ainda.</p>
        ) : (
          <ul className="space-y-2">
            {history.map((h) => (
              <li key={h.id} className="border-l-2 border-gray-200 pl-3 dark:border-gray-700">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-50">{h.title}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{when(h.at)} · {h.byName ?? 'usuário'}</p>
                {h.detail ? <p className="text-xs text-gray-700 dark:text-gray-300">{h.detail}</p> : null}
                {(h.changes ?? []).map((c, i) => (
                  <p key={i} className="text-xs text-gray-700 dark:text-gray-300">
                    {c.stage}: {c.label} de “{c.from}” para “{c.to}”
                  </p>
                ))}
                {h.reason ? <p className="text-xs text-gray-700 dark:text-gray-300">Justificativa: {h.reason}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

type CommitmentSummary = {
  id: string;
  number: string;
  contractId: string;
  contractNumber: string;
  contractName: string;
  contractStatus: string;
  termExpired: boolean;
  current: number;
  used: number;
  balance: number;
};
type CommitmentInfo = {
  selected: CommitmentSummary | null;
  options: CommitmentSummary[];
  filteredByCostCenter: boolean;
  canSet: boolean;
};

/** Empenho da OS: de onde sai o dinheiro das medições aprovadas; sem saldo, a aprovação é bloqueada. */
function GestaoOsCommitmentCard({ workOrderId, pendingTotal }: { workOrderId: string; pendingTotal: number }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['gestao-os-commitment', workOrderId],
    queryFn: async () => (await api.get(`/gestao-os/${workOrderId}/commitment`)).data.data as CommitmentInfo,
  });
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState('');
  const [saving, setSaving] = useState(false);
  if (!data) return null;
  const sel = data.selected;
  const save = async () => {
    setSaving(true);
    try {
      const res = await api.post(`/gestao-os/${workOrderId}/commitment`, { commitmentId: choice || null });
      queryClient.setQueryData(['gestao-os-commitment', workOrderId], res.data.data);
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', workOrderId] });
      toast.success(choice ? 'Empenho vinculado à OS' : 'Empenho retirado da OS');
      setEditing(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível salvar');
    } finally {
      setSaving(false);
    }
  };
  const short = sel && pendingTotal > sel.balance;
  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Empenho da OS</p>
          {sel ? (
            <>
              <p className="text-sm text-gray-800 dark:text-gray-200">
                <a className="font-semibold text-red-700 hover:underline dark:text-red-400" href={`/ponto/contratos/${sel.contractId}`}>{sel.number}</a>
                {' · '}contrato {sel.contractNumber} ({sel.contractName})
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                Empenhado {money(sel.current)} · usado {money(sel.used)} ·{' '}
                <strong className={sel.balance <= 0 ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}>saldo {money(sel.balance)}</strong>
              </p>
              {short ? (
                <p className="mt-1 text-xs font-medium text-red-700 dark:text-red-300">
                  Medições pendentes somam {money(pendingTotal)}, acima do saldo: a aprovação será bloqueada até o reforço do empenho.
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Nenhum empenho vinculado: as medições são aprovadas sem controle de saldo.
            </p>
          )}
        </div>
        {data.canSet && !editing ? (
          <button type="button" className={btnSecondary} onClick={() => { setChoice(sel?.id ?? ''); setEditing(true); }}>
            {sel ? 'Trocar empenho' : 'Vincular empenho'}
          </button>
        ) : null}
      </div>
      {editing ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <select className={`${inputCls} max-w-xl`} value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Sem empenho</option>
            {data.options.map((o) => {
              const blocked = o.contractStatus !== 'VIGENTE' || o.termExpired;
              return (
                <option key={o.id} value={o.id} disabled={blocked && o.id !== sel?.id}>
                  {o.number} · contrato {o.contractNumber} · saldo {money(o.balance)}{blocked ? ' (contrato não vigente)' : ''}
                </option>
              );
            })}
          </select>
          <button type="button" className={btnPrimary} disabled={saving} onClick={save}>Salvar</button>
          <button type="button" className={btnSecondary} onClick={() => setEditing(false)}>Cancelar</button>
          {data.options.length === 0 ? (
            <p className="w-full text-xs text-gray-500">
              {data.filteredByCostCenter
                ? 'Nenhum empenho nos contratos do centro de custo do prédio desta OS.'
                : 'Nenhum empenho cadastrado.'}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
