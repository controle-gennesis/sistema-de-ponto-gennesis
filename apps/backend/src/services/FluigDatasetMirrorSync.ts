import cron from 'node-cron';
import { prisma } from '../lib/prisma';
import { ensureFluigDatasetMirrorSchema } from '../lib/ensureFluigDatasetMirrorSchema';
import {
  FLUIG_CONSULTAS_SUSPENSAS,
  FLUIG_DATASETS_LIBERADOS_NA_SUSPENSAO,
  FluigService,
  comFluigLiberado,
  type FluigDatasetValues,
} from './FluigService';
import { comOrigemFluig } from '../lib/fluigRequestLog';

const fluigForMirror = new FluigService();

/** Datasets espelhados no Postgres e servidos pela API sem hit no Fluig a cada request. */
const FLUIG_MIRROR_DATASETS_G3 = [
  'Processos_Workflow_Aprovacao_G3',
  'DataSet_G3FollowUp',
] as const;

const FLUIG_MIRROR_DATASETS_G4 = ['DataSet_G4FollowUp'] as const;

const FLUIG_MIRROR_DATASETS_G5 = [
  'Processos_Workflow_Aprovacao_G5',
  'G5-Relatorio-DF-GO-TODOS-SETORES',
  'G5-Relatorio-DF-GO-DP',
  'G5-Relatorio-DF-GO-JURIDICO',
] as const;

export const FLUIG_MIRRORED_DATASET_IDS = [
  ...FLUIG_MIRROR_DATASETS_G3,
  ...FLUIG_MIRROR_DATASETS_G4,
  ...FLUIG_MIRROR_DATASETS_G5,
] as const;

export type FluigMirroredDatasetId = (typeof FLUIG_MIRRORED_DATASET_IDS)[number];

export type FluigDatasetMirrorSyncResult = {
  datasetId: string;
  rowCount: number;
  syncedAt: string;
  skipped?: boolean;
  error?: string;
};

const MIN_INTERVAL_MS = 60_000;
const BATCH_SIZE = 400;

const inFlightByDataset = new Map<string, Promise<FluigDatasetMirrorSyncResult>>();
const lastRunAtByDataset = new Map<string, number>();

export function isFluigMirroredDataset(datasetId: string): boolean {
  return (FLUIG_MIRRORED_DATASET_IDS as readonly string[]).includes(datasetId);
}

function cellToKeyPart(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    const v = o.display ?? o.displayValue ?? o.internalValue ?? o.value ?? '';
    return String(v ?? '').trim();
  }
  return String(value).trim();
}

function pickExternalKey(row: Record<string, unknown>, index: number): string {
  const keys = Object.keys(row);
  const prefer =
    keys.find((k) => /^num_proces$/i.test(k.trim())) ||
    keys.find((k) => k.replace(/[_\s]+/g, '').toLowerCase() === 'idmov') ||
    keys.find((k) => {
      const n = k
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .toLowerCase();
      return n.includes('numero') && n.includes('processo') && !n.includes('sequencia');
    });
  if (prefer) {
    const part = cellToKeyPart(row[prefer]);
    if (part) return `${prefer}:${part}`;
  }
  return `row:${index}`;
}

function normalizeColumns(
  columns: string[] | undefined,
  values: Record<string, unknown>[]
): string[] {
  if (Array.isArray(columns) && columns.length > 0) {
    return columns.map((c) => String(c));
  }
  const set = new Set<string>();
  for (const row of values) {
    for (const k of Object.keys(row || {})) set.add(k);
  }
  return [...set];
}

/** Postgres JSON/text não aceita \u0000 — remove de strings no payload. */
function sanitizeJsonForPostgres(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.includes('\u0000') ? value.replace(/\u0000/g, '') : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonForPostgres(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeJsonForPostgres(v);
    }
    return out;
  }
  return value;
}

async function replaceMirrorSnapshot(
  datasetId: string,
  data: FluigDatasetValues
): Promise<FluigDatasetMirrorSyncResult> {
  const rawValues = Array.isArray(data.content?.values)
    ? (data.content!.values as Record<string, unknown>[])
    : [];
  const values = rawValues.map(
    (row) => sanitizeJsonForPostgres(row) as Record<string, unknown>
  );
  const columns = normalizeColumns(data.content?.columns, values);
  const syncedAt = new Date();

  await prisma.$transaction(
    async (tx) => {
      await tx.fluigDatasetMirrorRow.deleteMany({ where: { datasetId } });

      for (let i = 0; i < values.length; i += BATCH_SIZE) {
        const slice = values.slice(i, i + BATCH_SIZE);
        await tx.fluigDatasetMirrorRow.createMany({
          data: slice.map((row, offset) => ({
            datasetId,
            externalKey: String(pickExternalKey(row, i + offset)).replace(/\u0000/g, ''),
            payload: row as object,
            syncedAt,
          })),
          skipDuplicates: true,
        });
      }

      await tx.fluigDatasetMirrorMeta.upsert({
        where: { datasetId },
        create: {
          datasetId,
          columns,
          rowCount: values.length,
          syncedAt,
        },
        update: {
          columns,
          rowCount: values.length,
          syncedAt,
        },
      });
    },
    { timeout: 180_000, maxWait: 30_000 }
  );

  return {
    datasetId,
    rowCount: values.length,
    syncedAt: syncedAt.toISOString(),
  };
}

export async function syncFluigDatasetMirror(
  datasetId: string,
  options: { force?: boolean } = {}
): Promise<FluigDatasetMirrorSyncResult> {
  if (!isFluigMirroredDataset(datasetId)) {
    return {
      datasetId,
      rowCount: 0,
      syncedAt: new Date().toISOString(),
      skipped: true,
      error: 'Dataset não configurado para espelho',
    };
  }

  const existing = inFlightByDataset.get(datasetId);
  if (existing) return existing;

  const last = lastRunAtByDataset.get(datasetId) || 0;
  if (!options.force && Date.now() - last < MIN_INTERVAL_MS) {
    const meta = await prisma.fluigDatasetMirrorMeta.findUnique({ where: { datasetId } });
    return {
      datasetId,
      rowCount: meta?.rowCount ?? 0,
      syncedAt: (meta?.syncedAt ?? new Date()).toISOString(),
      skipped: true,
    };
  }

  const promise = (async (): Promise<FluigDatasetMirrorSyncResult> => {
    await ensureFluigDatasetMirrorSchema(prisma);
    const data = await comFluigLiberado(datasetId, () => fluigForMirror.fetchDatasetUncached(datasetId));
    const result = await replaceMirrorSnapshot(datasetId, data);
    lastRunAtByDataset.set(datasetId, Date.now());
    console.log(
      `[fluig-mirror] ${datasetId}: ${result.rowCount} linha(s) em ${result.syncedAt}`
    );
    return result;
  })()
    .catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[fluig-mirror] falha ${datasetId}:`, message);
      return {
        datasetId,
        rowCount: 0,
        syncedAt: new Date().toISOString(),
        error: message,
      } satisfies FluigDatasetMirrorSyncResult;
    })
    .finally(() => {
      inFlightByDataset.delete(datasetId);
    });

  inFlightByDataset.set(datasetId, promise);
  return promise;
}

async function syncFluigDatasetIds(
  ids: readonly string[],
  options: { force?: boolean } = {}
): Promise<FluigDatasetMirrorSyncResult[]> {
  const out: FluigDatasetMirrorSyncResult[] = [];
  for (const id of ids) {
    out.push(await syncFluigDatasetMirror(id, options));
  }
  return out;
}

export async function syncAllFluigDatasetMirrors(
  options: { force?: boolean } = {}
): Promise<FluigDatasetMirrorSyncResult[]> {
  return syncFluigDatasetIds(FLUIG_MIRRORED_DATASET_IDS, options);
}

export async function getFluigDatasetMirrorPayload(
  datasetId: string
): Promise<{
  data: FluigDatasetValues;
  syncedAt: string | null;
  fromMirror: boolean;
} | null> {
  if (!isFluigMirroredDataset(datasetId)) return null;

  await ensureFluigDatasetMirrorSchema(prisma);

  const meta = await prisma.fluigDatasetMirrorMeta.findUnique({ where: { datasetId } });
  if (!meta) {
    return {
      data: { content: { columns: [], values: [] }, message: 'Espelho ainda não sincronizado.' },
      syncedAt: null,
      fromMirror: true,
    };
  }

  const rows = await prisma.fluigDatasetMirrorRow.findMany({
    where: { datasetId },
    select: { payload: true },
    orderBy: { externalKey: 'asc' },
  });

  const columns = Array.isArray(meta.columns)
    ? (meta.columns as unknown[]).map((c) => String(c))
    : [];

  return {
    data: {
      content: {
        columns,
        values: rows.map((r) => r.payload as Record<string, unknown>),
      },
      message: null,
    },
    syncedAt: meta.syncedAt.toISOString(),
    fromMirror: true,
  };
}

/** Horário automático só no site no ar. Localhost não busca o Fluig sozinho. */
function shouldScheduleFluigMirror(): boolean {
  if (FLUIG_CONSULTAS_SUSPENSAS && FLUIG_DATASETS_LIBERADOS_NA_SUSPENSAO.length === 0) return false;
  if (process.env.NODE_ENV !== 'production') return false;
  const db = process.env.DATABASE_URL || '';
  if (/localhost|127\.0\.0\.1/i.test(db)) return false;
  return true;
}

/** Madrugada: G3 2:00, G4 3:00, G5 4:00. Às 12:30 busca os 7. Sem busca na subida. */
export function startFluigDatasetMirrorScheduler(): void {
  if (!shouldScheduleFluigMirror()) {
    console.log('[fluig-mirror] horário automático desligado neste ambiente (só no site no ar)');
    return;
  }

  const tz = process.env.TZ || 'America/Sao_Paulo';

  const run = (reason: string, allIds: readonly string[]) => {
    // Com a suspensão ligada, só os datasets liberados (página Fluig - Processos) são copiados.
    const ids = FLUIG_CONSULTAS_SUSPENSAS
      ? allIds.filter((id) => FLUIG_DATASETS_LIBERADOS_NA_SUSPENSAO.includes(id))
      : allIds;
    if (ids.length === 0) return;
    void comOrigemFluig({ origem: 'espelho_diario', detalhe: reason }, () =>
      syncFluigDatasetIds(ids, { force: true })
    )
      .then((results) => {
        const ok = results.filter((r) => !r.error).length;
        console.log(`[fluig-mirror] ${reason}: ${ok}/${results.length} dataset(s) ok`);
      })
      .catch((err) => {
        console.error('[fluig-mirror] scheduler falhou:', err);
      });
  };

  cron.schedule('0 2 * * *', () => run('cron-2h-g3', FLUIG_MIRROR_DATASETS_G3), { timezone: tz });
  cron.schedule('0 3 * * *', () => run('cron-3h-g4', FLUIG_MIRROR_DATASETS_G4), { timezone: tz });
  cron.schedule('0 4 * * *', () => run('cron-4h-g5', FLUIG_MIRROR_DATASETS_G5), { timezone: tz });
  cron.schedule('30 12 * * *', () => run('cron-12h30', FLUIG_MIRRORED_DATASET_IDS), { timezone: tz });

  console.log('[fluig-mirror] agendado: G3 2:00, G4 3:00, G5 4:00 e todos às 12:30 (sem busca na subida)');
}
