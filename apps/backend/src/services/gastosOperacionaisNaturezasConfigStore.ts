import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { prisma } from '../lib/prisma';
import { normalizeGastosOperacionaisNaturezaKey } from '../constants/gastosOperacionaisDfcBlocks';

/**
 * Catálogo de naturezas de Gastos Operacionais.
 * Fica no banco (tabela gastos_operacionais_naturezas_config, linha 'default'). Antes ficava só num arquivo
 * JSON dentro do servidor, que no Railway voltava ao original a cada deploy/reinício — e as naturezas
 * incluídas no catálogo "saíam" sozinhas. O arquivo agora só serve de semente na primeira carga.
 * Os cálculos leem a cópia em memória (síncrona), recarregada do banco nas rotas do catálogo e dos totais.
 */

export type GastosNaturezaCustomMapping = {
  id: string;
  totvsLabel: string;
  blockId: string;
  targetCanonicalLabel: string;
  asAlias: boolean;
  sumAsPositiveCredit?: boolean;
  createdAt: string;
};

export type GastosNaturezaCustomBlock = {
  id: string;
  code: string;
  label: string;
  parentLabels: string[];
  createdAt: string;
};

export type GastosNaturezasConfigStore = {
  mappings: GastosNaturezaCustomMapping[];
  customBlocks: GastosNaturezaCustomBlock[];
  dismissedTotvsKeys: string[];
  acknowledgedTotvsKeys: string[];
  unlinkedConfiguredKeys: string[];
};

const EMPTY_STORE: GastosNaturezasConfigStore = {
  mappings: [],
  customBlocks: [],
  dismissedTotvsKeys: [],
  acknowledgedTotvsKeys: [],
  unlinkedConfiguredKeys: []
};

const CONFIG_PATH = path.join(
  __dirname,
  '../../data/gastos-operacionais-naturezas-config.json'
);

let memoryCache: GastosNaturezasConfigStore | null = null;

const TABELA = 'gastos_operacionais_naturezas_config';
const ROW_ID = 'default';

function isCustomBlock(item: unknown): item is GastosNaturezaCustomBlock {
  if (!item || typeof item !== 'object') return false;
  const block = item as GastosNaturezaCustomBlock;
  return (
    typeof block.id === 'string' &&
    typeof block.code === 'string' &&
    typeof block.label === 'string' &&
    Array.isArray(block.parentLabels) &&
    block.parentLabels.every((label) => typeof label === 'string') &&
    typeof block.createdAt === 'string'
  );
}

function sanitizeStore(parsed: Partial<GastosNaturezasConfigStore> | null | undefined): GastosNaturezasConfigStore {
  if (!parsed || typeof parsed !== 'object') return { ...EMPTY_STORE, customBlocks: [] };

  return {
    mappings: Array.isArray(parsed.mappings)
      ? parsed.mappings.filter(
          (item): item is GastosNaturezaCustomMapping =>
            !!item &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.totvsLabel === 'string' &&
            typeof item.blockId === 'string' &&
            typeof item.targetCanonicalLabel === 'string' &&
            typeof item.createdAt === 'string'
        )
      : [],
    customBlocks: Array.isArray(parsed.customBlocks) ? parsed.customBlocks.filter(isCustomBlock) : [],
    dismissedTotvsKeys: Array.isArray(parsed.dismissedTotvsKeys)
      ? parsed.dismissedTotvsKeys.filter((key): key is string => typeof key === 'string')
      : [],
    acknowledgedTotvsKeys: Array.isArray(parsed.acknowledgedTotvsKeys)
      ? parsed.acknowledgedTotvsKeys.filter((key): key is string => typeof key === 'string')
      : [],
    unlinkedConfiguredKeys: Array.isArray(parsed.unlinkedConfiguredKeys)
      ? parsed.unlinkedConfiguredKeys.filter((key): key is string => typeof key === 'string')
      : []
  };
}

function loadSeedFromFile(): GastosNaturezasConfigStore {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return { ...EMPTY_STORE, customBlocks: [] };
    return sanitizeStore(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')) as Partial<GastosNaturezasConfigStore>);
  } catch {
    return { ...EMPTY_STORE, customBlocks: [] };
  }
}

async function writeToDb(store: GastosNaturezasConfigStore): Promise<void> {
  await prisma.$executeRawUnsafe(
    `INSERT INTO "${TABELA}" ("id", "data", "updatedAt") VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT ("id") DO UPDATE SET "data" = EXCLUDED."data", "updatedAt" = NOW()`,
    ROW_ID,
    JSON.stringify(store)
  );
}

/**
 * Recarrega o catálogo do banco para a memória. Na primeira vez (tabela vazia) grava a semente do arquivo.
 * Se o banco falhar, mantém a cópia em memória (ou a do arquivo) para os totais não pararem.
 */
export async function refreshGastosNaturezasConfigFromDb(): Promise<GastosNaturezasConfigStore> {
  try {
    const rows = await prisma.$queryRawUnsafe<{ data: unknown }[]>(
      `SELECT "data" FROM "${TABELA}" WHERE "id" = $1`,
      ROW_ID
    );
    if (rows[0]) {
      memoryCache = sanitizeStore(rows[0].data as Partial<GastosNaturezasConfigStore>);
      return memoryCache;
    }
    const seed = loadSeedFromFile();
    await writeToDb(seed);
    memoryCache = seed;
    return seed;
  } catch (error) {
    console.warn(
      '[gastos-operacionais] Catálogo de naturezas: falha ao ler do banco, usando a cópia em memória:',
      error instanceof Error ? error.message : error
    );
    return loadGastosNaturezasConfigStore();
  }
}

export function loadGastosNaturezasConfigStore(): GastosNaturezasConfigStore {
  if (memoryCache) return memoryCache;

  try {
    if (!fs.existsSync(CONFIG_PATH)) {
      memoryCache = { ...EMPTY_STORE };
      return memoryCache;
    }
    const raw = fs.readFileSync(CONFIG_PATH, 'utf-8');
    memoryCache = sanitizeStore(JSON.parse(raw) as Partial<GastosNaturezasConfigStore>);
    return memoryCache;
  } catch {
    memoryCache = { ...EMPTY_STORE };
    return memoryCache;
  }
}

// Uma gravação por vez: cada uma relê o banco, aplica as alterações e grava (sem perder a de outra pessoa).
let filaGravacao: Promise<unknown> = Promise.resolve();

function naFila<T>(fn: () => Promise<T>): Promise<T> {
  const run = filaGravacao.then(fn, fn);
  filaGravacao = run.catch(() => undefined);
  return run;
}

const mappingKey = (m: GastosNaturezaCustomMapping) => normalizeGastosOperacionaisNaturezaKey(m.totvsLabel);
const mappingSig = (m: GastosNaturezaCustomMapping) =>
  JSON.stringify([m.blockId, m.targetCanonicalLabel, m.asAlias, Boolean(m.sumAsPositiveCredit)]);
const blockSig = (b: GastosNaturezaCustomBlock) => JSON.stringify([b.code, b.label, b.parentLabels]);

/** Aplica em `server` o que mudou de `baseline` para `local` (incluídos, alterados e retirados). */
function mergeByKey<T>(
  server: T[],
  local: T[],
  baseline: T[],
  keyOf: (item: T) => string,
  sigOf: (item: T) => string,
  allowRemovals: boolean
): T[] {
  const result = new Map(server.map((item) => [keyOf(item), item] as const));
  const baseMap = new Map(baseline.map((item) => [keyOf(item), item] as const));
  const localMap = new Map(local.map((item) => [keyOf(item), item] as const));
  for (const [key, item] of localMap) {
    const base = baseMap.get(key);
    if (!key) continue;
    if (!base || sigOf(base) !== sigOf(item)) result.set(key, item);
  }
  if (allowRemovals) {
    for (const key of baseMap.keys()) if (!localMap.has(key)) result.delete(key);
  }
  return [...result.values()];
}

function mergeKeys(server: string[], local: string[], baseline: string[], allowRemovals: boolean): string[] {
  const result = new Set(server);
  const base = new Set(baseline);
  const loc = new Set(local);
  for (const key of loc) if (!base.has(key)) result.add(key);
  if (allowRemovals) for (const key of base) if (!loc.has(key)) result.delete(key);
  return [...result];
}

/**
 * Grava as alterações feitas num navegador sem apagar as dos outros.
 * - Com `baseline` (a última cópia do servidor que aquele navegador recebeu): aplica só o que ele mudou
 *   desde então — inclusões, alterações e as retiradas que o usuário fez (desvincular/ignorar).
 * - Sem `baseline` (primeira sincronização ou tela antiga): só SOMA inclusões, blocos e vistas;
 *   nada é retirado e desvínculos/ignorados antigos não são reaplicados.
 * Uma natureza incluída só sai do catálogo quando alguém der o comando de retirar.
 */
export async function mergeGastosNaturezasConfigChanges(
  localRaw: Partial<GastosNaturezasConfigStore> | null | undefined,
  baselineRaw: Partial<GastosNaturezasConfigStore> | null | undefined
): Promise<GastosNaturezasConfigStore> {
  return naFila(async () => {
    const server = await refreshGastosNaturezasConfigFromDb();
    const local = sanitizeStore(localRaw);
    const temBase = !!baselineRaw && typeof baselineRaw === 'object';
    const baseline = temBase ? sanitizeStore(baselineRaw) : { ...EMPTY_STORE, customBlocks: [] };

    const next: GastosNaturezasConfigStore = {
      mappings: mergeByKey(server.mappings, local.mappings, baseline.mappings, mappingKey, mappingSig, temBase),
      customBlocks: mergeByKey(server.customBlocks, local.customBlocks, baseline.customBlocks, (b) => b.id, blockSig, temBase),
      acknowledgedTotvsKeys: mergeKeys(server.acknowledgedTotvsKeys, local.acknowledgedTotvsKeys, baseline.acknowledgedTotvsKeys, temBase),
      dismissedTotvsKeys: temBase
        ? mergeKeys(server.dismissedTotvsKeys, local.dismissedTotvsKeys, baseline.dismissedTotvsKeys, true)
        : server.dismissedTotvsKeys,
      unlinkedConfiguredKeys: temBase
        ? mergeKeys(server.unlinkedConfiguredKeys, local.unlinkedConfiguredKeys, baseline.unlinkedConfiguredKeys, true)
        : server.unlinkedConfiguredKeys,
    };
    const saved = sanitizeStore(next);
    await writeToDb(saved);
    memoryCache = saved;
    return saved;
  });
}

/**
 * Impressão digital da parte da configuração que muda os totais (mapeamentos, blocos e desvinculadas).
 * O frontend compara com a do cache para descartar dados calculados com uma configuração antiga.
 */
export function getGastosNaturezasConfigHash(
  store: GastosNaturezasConfigStore = loadGastosNaturezasConfigStore()
): string {
  const payload = JSON.stringify({
    mappings: [...store.mappings]
      .map((m) => [m.totvsLabel, m.blockId, m.targetCanonicalLabel, m.asAlias, Boolean(m.sumAsPositiveCredit)])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    customBlocks: [...store.customBlocks]
      .map((b) => [b.id, b.code, b.label, b.parentLabels])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    unlinked: [...store.unlinkedConfiguredKeys].sort()
  });
  return crypto.createHash('sha1').update(payload).digest('hex').slice(0, 16);
}

export function getCustomAllowedNaturezaKeys(
  store: GastosNaturezasConfigStore = loadGastosNaturezasConfigStore()
): Set<string> {
  const keys = new Set<string>();
  for (const mapping of store.mappings) {
    const key = normalizeGastosOperacionaisNaturezaKey(mapping.totvsLabel);
    if (key) keys.add(key);
    const canonicalKey = normalizeGastosOperacionaisNaturezaKey(mapping.targetCanonicalLabel);
    if (canonicalKey && !mapping.asAlias) keys.add(canonicalKey);
  }
  return keys;
}

export function findNaturezaMapping(
  natureza: string,
  store: GastosNaturezasConfigStore = loadGastosNaturezasConfigStore()
): GastosNaturezaCustomMapping | null {
  const key = normalizeGastosOperacionaisNaturezaKey(natureza);
  if (!key) return null;
  return (
    store.mappings.find(
      (mapping) => normalizeGastosOperacionaisNaturezaKey(mapping.totvsLabel) === key
    ) ?? null
  );
}

export function isUnlinkedConfiguredNatureza(
  natureza: string,
  store: GastosNaturezasConfigStore = loadGastosNaturezasConfigStore()
): boolean {
  const key = normalizeGastosOperacionaisNaturezaKey(natureza);
  if (!key) return false;
  if (store.unlinkedConfiguredKeys.includes(key)) return true;

  const mapping = findNaturezaMapping(natureza, store);
  if (mapping) {
    const canonicalKey = normalizeGastosOperacionaisNaturezaKey(mapping.targetCanonicalLabel);
    if (canonicalKey && store.unlinkedConfiguredKeys.includes(canonicalKey)) return true;
  }

  return false;
}
