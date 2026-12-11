import { createError } from '../middleware/errorHandler';
import type { GestaoOsAccessContext } from './gestaoOsAccess';

/** Monta, reprograma o cronograma e decide medições: administrador ou «Analisar OS». */
export function isScheduleManager(access: GestaoOsAccessContext): boolean {
  return access.isAdmin || access.canAnalisar;
}

/** Cronograma da OS (requisito 29). Datas no formato AAAA-MM-DD. */
export type GestaoOsStageProgress = {
  at: string;
  byId: string;
  byName?: string;
  /** Quantidade executada acumulada da etapa. */
  executedQty: number;
  note?: string;
};

export type GestaoOsStageBaseline = {
  plannedQty: number;
  unitPrice: number;
  plannedStart: string;
  plannedEnd: string;
};

export type GestaoOsStage = {
  id: string;
  name: string;
  unit: string;
  plannedQty: number;
  unitPrice: number;
  plannedStart: string;
  plannedEnd: string;
  milestone: boolean;
  baseline?: GestaoOsStageBaseline;
  progress?: GestaoOsStageProgress[];
};

export type GestaoOsSchedule = {
  baselineAt?: string;
  baselineById?: string;
  baselineByName?: string;
  stages: GestaoOsStage[];
};

export type GestaoOsScheduleLogEntry = {
  id: string;
  at: string;
  byId: string;
  byName?: string;
  kind:
    | 'STAGES_SAVED'
    | 'BASELINE'
    | 'REPROGRAM'
    | 'PROGRESS'
    | 'MEASUREMENT'
    | 'MEASUREMENT_APPROVED'
    | 'MEASUREMENT_REJECTED'
    | 'MEASUREMENT_FORWARDED';
  title: string;
  detail?: string;
  reason?: string;
  changes?: Array<{ stage: string; label: string; from: string; to: string }>;
};

export type GestaoOsMeasurementItem = {
  stageId: string;
  stageName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  amount: number;
};

export type GestaoOsMeasurement = {
  id: string;
  number: number;
  periodStart: string;
  periodEnd: string;
  note?: string;
  items: GestaoOsMeasurementItem[];
  total: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  createdById: string;
  createdByName?: string;
  decidedAt?: string;
  decidedById?: string;
  decidedByName?: string;
  rejectReason?: string;
  /** Empenho que pagou a medição aprovada (req 09/10). */
  commitmentNumber?: string;
};

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const round4 = (n: number) => Math.round(n * 10000) / 10000;

export function parseSchedule(value: unknown): GestaoOsSchedule {
  if (value && typeof value === 'object' && Array.isArray((value as GestaoOsSchedule).stages)) {
    return value as GestaoOsSchedule;
  }
  return { stages: [] };
}

export function parseMeasurements(value: unknown): GestaoOsMeasurement[] {
  return Array.isArray(value) ? (value as GestaoOsMeasurement[]) : [];
}

export function parseScheduleLog(value: unknown): GestaoOsScheduleLogEntry[] {
  return Array.isArray(value) ? (value as GestaoOsScheduleLogEntry[]) : [];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseIsoDate(value: unknown, label: string): string {
  const text = String(value ?? '').trim().slice(0, 10);
  if (!DATE_RE.test(text) || Number.isNaN(new Date(`${text}T12:00:00Z`).getTime())) {
    throw createError(`Data inválida em ${label}`, 400);
  }
  return text;
}

function positiveNumber(value: unknown, label: string): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) {
    throw createError(`Informe ${label} maior que zero`, 400);
  }
  if (n > 1e12) throw createError(`Valor muito alto em ${label}`, 400);
  return n;
}

/** Valida as etapas enviadas pela tela (sem progresso nem baseline, que o servidor mantém). */
export function normalizeStageInput(raw: unknown, index: number) {
  const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const label = `etapa ${index + 1}`;
  const name = String(row.name ?? '').trim();
  if (name.length < 2) throw createError(`Informe a descrição da ${label}`, 400);
  if (name.length > 200) throw createError(`Descrição muito longa na ${label}`, 400);
  const unit = String(row.unit ?? '').trim().slice(0, 20);
  if (!unit) throw createError(`Informe a unidade da ${label}`, 400);
  const plannedQty = round4(positiveNumber(row.plannedQty, `a quantidade prevista da ${label}`));
  const unitPrice = round2(positiveNumber(row.unitPrice, `o preço unitário da ${label}`));
  const plannedStart = parseIsoDate(row.plannedStart, `início da ${label}`);
  const plannedEnd = parseIsoDate(row.plannedEnd, `fim da ${label}`);
  if (plannedEnd < plannedStart) throw createError(`O fim da ${label} é antes do início`, 400);
  return {
    id: typeof row.id === 'string' && row.id.trim() ? row.id.trim().slice(0, 40) : '',
    name,
    unit,
    plannedQty,
    unitPrice,
    plannedStart,
    plannedEnd,
    milestone: row.milestone === true
  };
}

export function stageExecutedQty(stage: GestaoOsStage): number {
  const list = stage.progress ?? [];
  return list.length ? list[list.length - 1].executedQty : 0;
}

/** Quantidade já medida (aprovada + pendente) por etapa. */
export function measuredQtyByStage(measurements: GestaoOsMeasurement[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of measurements) {
    if (m.status === 'REJECTED') continue;
    for (const item of m.items) map.set(item.stageId, round4((map.get(item.stageId) ?? 0) + item.quantity));
  }
  return map;
}

export const fmtNum = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
export const fmtMoney = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
};
