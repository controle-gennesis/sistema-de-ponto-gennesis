import { prisma } from '../lib/prisma';
import { agendarSincronizacaoTotvs } from '../lib/totvsSyncSchedule';
import { comOrigemTotvs } from '../lib/totvsRequestLog';
import { ensureStockLocationsTable } from '../lib/ensureProductionSchema';
import { fetchRmConsultaRows, pickRmField } from '../lib/totvsRmConsulta';

export type StockLocationSyncResult = {
  created: number;
  updated: number;
  skipped: number;
  total: number;
  syncedAt: string;
};

const SUPPORTED_FILIAIS = new Set([1, 5]);
const MIN_INTERVAL_MS = 60_000;

let inFlight: Promise<StockLocationSyncResult> | null = null;
let lastResult: StockLocationSyncResult | null = null;
let lastRunAt = 0;

const pick = pickRmField;

function parseActive(value: string): boolean {
  if (!value) return true;
  const v = value.trim().toUpperCase();
  return !(v === '0' || v === 'F' || v === 'FALSE' || v === 'N' || v === 'NAO' || v === 'NÃO');
}

function normalizarCodigo(value: string): string {
  return value.trim().toUpperCase();
}

function newId(): string {
  return `sl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

async function runSync(): Promise<StockLocationSyncResult> {
  await ensureStockLocationsTable(prisma);
  const rows = await comOrigemTotvs({ origem: 'locais_estoque' }, () =>
    fetchRmConsultaRows('LOCAISESTOQUE', 'TOTVS_RM_LOCAISESTOQUE_PATH')
  );

  // Centro de custo vem do RM (CENTRO_CUSTO) e é ligado ao cadastro do Conecta pelo código.
  const centros = await prisma.costCenter.findMany({ select: { id: true, code: true } });
  const centroPorCodigo = new Map(centros.map((c) => [normalizarCodigo(c.code), c.id]));
  const semCentroNoConecta = new Set<string>();

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const row of rows) {
    const code = pick(row, 'ID', 'CODLOC', 'CODIGO');
    const name = pick(row, 'NOME', 'DESCRICAO');
    const filial = Number(pick(row, 'FILIAL', 'CODFILIAL'));
    if (!code || !name || !SUPPORTED_FILIAIS.has(filial)) {
      skipped += 1;
      continue;
    }
    const isActive = parseActive(pick(row, 'ATIVO'));
    const now = new Date();

    // Se o RM não informa centro de custo (ou ele não existe no Conecta), mantém o que já estava.
    const codigoCentro = pick(row, 'CENTRO_CUSTO', 'CODCCUSTO');
    let costCenterId: string | null = null;
    if (codigoCentro) {
      costCenterId = centroPorCodigo.get(normalizarCodigo(codigoCentro)) ?? null;
      if (!costCenterId) semCentroNoConecta.add(codigoCentro);
    }

    const existing = await prisma.$queryRaw<
      Array<{ id: string; name: string; isActive: boolean; costCenterId: string | null }>
    >`
      SELECT id, name, "isActive", "costCenterId" FROM stock_locations WHERE filial = ${filial} AND code = ${code} LIMIT 1
    `;
    const current = existing[0];
    if (!current) {
      await prisma.$executeRaw`
        INSERT INTO stock_locations (id, code, name, polo, filial, "costCenterId", "isActive", "createdAt", "updatedAt")
        VALUES (${newId()}, ${code}, ${name}, ${null}, ${filial}, ${costCenterId}, ${isActive}, ${now}, ${now})
        ON CONFLICT (filial, code) DO NOTHING
      `;
      created += 1;
    } else if (
      current.name !== name ||
      current.isActive !== isActive ||
      (costCenterId !== null && current.costCenterId !== costCenterId)
    ) {
      const proximoCentro = costCenterId ?? current.costCenterId;
      await prisma.$executeRaw`
        UPDATE stock_locations
        SET name = ${name}, "isActive" = ${isActive}, "costCenterId" = ${proximoCentro}, "updatedAt" = ${now}
        WHERE id = ${current.id}
      `;
      updated += 1;
    }
  }

  if (semCentroNoConecta.size > 0) {
    console.warn(
      `[stock-locations-sync] ${semCentroNoConecta.size} centro(s) de custo do RM sem cadastro no Conecta: ${[...semCentroNoConecta].slice(0, 10).join(', ')}`
    );
  }

  return { created, updated, skipped, total: rows.length, syncedAt: new Date().toISOString() };
}

/** Lê LOCAISESTOQUE do RM e cria/atualiza stock_locations, inclusive o centro de custo (polo é mantido, pois não existe no RM). */
export async function syncStockLocationsFromTotvs(options: { force?: boolean } = {}): Promise<StockLocationSyncResult> {
  if (inFlight) return inFlight;
  if (!options.force && lastResult && Date.now() - lastRunAt < MIN_INTERVAL_MS) {
    return { ...lastResult, created: 0, updated: 0 };
  }
  inFlight = runSync()
    .then((result) => {
      lastResult = result;
      lastRunAt = Date.now();
      if (result.created > 0 || result.updated > 0) {
        console.log(
          `[stock-locations-sync] ${result.created} criado(s), ${result.updated} atualizado(s) de ${result.total}`
        );
      }
      return result;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

/** Sincroniza nos horários de `SYNC_TOTVS_HORARIOS` (e na subida só se a lista estiver vazia). */
export function startStockLocationTotvsSyncScheduler(): void {
  const run = () => {
    void syncStockLocationsFromTotvs({ force: true }).catch((err) => {
      console.error('[stock-locations-sync] falha:', err instanceof Error ? err.message : err);
    });
  };
  agendarSincronizacaoTotvs('stock-locations-sync', run);
  void prisma.stockLocation
    .count()
    .then((total) => {
      if (total === 0) run();
    })
    .catch(() => {
      /* tabela ainda não pronta — o próprio sync cria; fica para o próximo horário */
    });
}
