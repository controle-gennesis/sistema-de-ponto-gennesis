import dotenv from 'dotenv';
import path from 'path';

// Garantir que .env seja carregado antes de ler process.env (imports são avaliados antes do index)
dotenv.config({ path: path.join(__dirname, '../../.env') });

import axios, { AxiosError, type AxiosResponse } from 'axios';
import OAuth from 'oauth-1.0a';
import crypto from 'crypto';
import { AsyncLocalStorage } from 'async_hooks';
import {
  comOrigemFluig,
  registrarChamadaFluig,
  type TipoChamadaFluig,
} from '../lib/fluigRequestLog';

export interface FluigDatasetValues {
  content?: {
    values?: Record<string, unknown>[];
    columns?: string[];
  };
  message?: string | null;
}

interface DatasetCacheEntry {
  data: FluigDatasetValues;
  fetchedAt: number;
  refreshing: boolean;
  /** true quando a última resposta veio sem linhas (negative cache). */
  empty: boolean;
}

// Cache: dados com linhas ficam frescos 8 min / utilizáveis 25 min (SWR).
// Resposta vazia também é cacheada (TTL curto) para não martelar o Fluig em loop.
const CACHE_FRESH_TTL_MS = 8 * 60 * 1000;
const CACHE_STALE_TTL_MS = 25 * 60 * 1000;
const CACHE_EMPTY_TTL_MS = 3 * 60 * 1000;
const CACHE_ERROR_TTL_MS = 90 * 1000;

/**
 * Temporário: não buscar datasets BI/aprovação no Fluig (código permanece).
 * Espelha `apps/frontend/src/lib/fluigDisabledDatasets.ts`.
 * Para reativar: `false`.
 */
const FLUIG_DISABLE_ALL_DATASET_FETCHES = true;
const FLUIG_FETCH_ALWAYS_ALLOWED = new Set<string>(['DS_DownloadDocumento']);

function isFluigDatasetFetchDisabled(datasetId: string): boolean {
  if (FLUIG_FETCH_ALWAYS_ALLOWED.has(datasetId)) return false;
  return FLUIG_DISABLE_ALL_DATASET_FETCHES;
}

const EMPTY_FLUIG_DATASET: FluigDatasetValues = {
  content: { columns: [], values: [] },
  message: 'Dataset Fluig temporariamente desativado (fetch desligado).',
};

export interface FluigDatasetStructure {
  content?: {
    datasetId: string;
    fields: Array<{ fieldName: string; dataType: string }>;
    lastReset: number;
    lastUpdate: number;
  };
  message?: string | null;
}

/** Classifica a chamada para o registro (tipo e dataset, quando houver). */
function classificarChamadaFluig(
  path: string,
  body?: unknown
): { tipo: TipoChamadaFluig; datasetId?: string } {
  const b = (body ?? {}) as { name?: unknown; datasetId?: unknown };
  if (path.includes('/ecm/dataset/availableDatasets')) return { tipo: 'lista_datasets' };
  if (path.includes('/ecm/dataset/datasetStructure/')) {
    const id = decodeURIComponent(path.split('/ecm/dataset/datasetStructure/')[1] ?? '').split('?')[0];
    return { tipo: 'estrutura', datasetId: id || undefined };
  }
  if (path.includes('/ecm/dataset/search')) {
    return { tipo: 'busca', datasetId: typeof b.datasetId === 'string' ? b.datasetId : undefined };
  }
  if (path.includes('/ecm/dataset/datasets')) {
    return { tipo: 'dataset', datasetId: typeof b.name === 'string' ? b.name : undefined };
  }
  if (path.includes('/document')) return { tipo: 'documento_url' };
  return { tipo: 'outro' };
}

/**
 * Suspensão geral (desde 01/12/2026): com `true`, o Conecta não faz NENHUMA chamada ao Fluig —
 * nem as rotinas automáticas, nem ver/baixar anexo. As telas seguem com os dados já copiados.
 * Para voltar ao normal: `false`.
 */
export const FLUIG_CONSULTAS_SUSPENSAS = true;

/**
 * Exceção à suspensão (desde 10/12/2026): só os datasets da página «Fluig - Processos» (G3, G4 e G5)
 * voltam a ser copiados do Fluig. Todo o resto (outros datasets, ver/baixar anexo) segue suspenso.
 */
export const FLUIG_DATASETS_LIBERADOS_NA_SUSPENSAO: readonly string[] = [
  'DataSet_G3FollowUp',
  'DataSet_G4FollowUp',
  'G5-Relatorio-DF-GO-TODOS-SETORES',
];
const fluigLiberacao = new AsyncLocalStorage<boolean>();
/** Roda a consulta de um dataset liberado mesmo com a suspensão geral ligada. */
export function comFluigLiberado<T>(datasetId: string, fn: () => Promise<T>): Promise<T> {
  if (!FLUIG_DATASETS_LIBERADOS_NA_SUSPENSAO.includes(datasetId)) return fn();
  return fluigLiberacao.run(true, fn);
}
const fluigSuspensoAgora = () => FLUIG_CONSULTAS_SUSPENSAS && !fluigLiberacao.getStore();
const FLUIG_SUSPENSO_MENSAGEM = 'As consultas ao Fluig estão suspensas temporariamente.';

/**
 * O Fluig só é chamado pelo site no ar (produção com banco remoto). Em localhost nenhuma requisição sai para o Fluig:
 * quem roda o sistema no computador usa os dados já espelhados no banco local.
 */
export function fluigPermitidoNesteAmbiente(): boolean {
  if (fluigSuspensoAgora()) return false;
  if (process.env.NODE_ENV !== 'production') return false;
  return !/localhost|127\.0\.0\.1/i.test(process.env.DATABASE_URL || '');
}

let avisouFluigBloqueado = false;
function assertFluigPermitido(): void {
  if (fluigSuspensoAgora()) {
    throw Object.assign(new Error(FLUIG_SUSPENSO_MENSAGEM), { status: 503 });
  }
  if (fluigPermitidoNesteAmbiente()) return;
  if (!avisouFluigBloqueado) {
    avisouFluigBloqueado = true;
    console.warn('Fluig: chamadas desativadas fora do site no ar (localhost não acessa o Fluig).');
  }
  throw Object.assign(new Error('Fluig indisponível neste ambiente: só o site no ar acessa o Fluig.'), {
    status: 503,
  });
}

function isRetryableError(err: unknown): boolean {
  const axiosErr = err as AxiosError;
  const status = axiosErr?.response?.status;
  if (status === 404) return true;
  if (status === 500) {
    const data = axiosErr?.response?.data;
    if (data && typeof data === 'object' && 'code' in data) {
      const code = String((data as { code?: string }).code);
      return code.includes('NotFoundException') || code.includes('NotFound');
    }
    return true; // 500 sem detalhes - tentar path alternativo
  }
  return false;
}

/** Paths de API dataset do Fluig. /api/public + /ecm/dataset/ = /api/public/ecm/dataset/ (exige OAuth 1.0) */
const DATASET_BASE_PATHS = [
  '/api/public',       // path que responde; Bearer dá 401, OAuth 1.0 funciona
  '/portal/api/rest',
  '/api/public/2.0',
  '',
  '/webdesk/api/public',
];

/** Erros do próprio servidor do Fluig (fora do ar / gateway). */
function isFluigServerError(status?: number | null): boolean {
  return status === 502 || status === 503 || status === 504;
}

/** Quantas falhas de servidor seguidas bastam para desistir do download (evita 8 tentativas inúteis). */
const FLUIG_SERVER_ERRORS_BEFORE_GIVING_UP = 2;

export class FluigService {
  private baseUrl: string;
  private datasetBaseUrl: string;
  private datasetBasePaths: string[];
  private workingDatasetBase: string | null = null;
  private oauth: OAuth;
  private token: { key: string; secret: string };
  private datasetCache = new Map<string, DatasetCacheEntry>();

  constructor() {
    const domain = (process.env.FLUIG_BASE_URL || 'https://gennesisengenharia160516.fluig.cloudtotvs.com.br').replace(/\/$/, '');
    const apiPath = process.env.FLUIG_API_PATH || '/portal/api/rest';
    const datasetPath = process.env.FLUIG_DATASET_API_PATH;
    this.baseUrl = domain + apiPath;
    this.datasetBaseUrl = datasetPath ? domain + datasetPath : domain + apiPath;
    if (datasetPath) {
      this.datasetBasePaths = [this.datasetBaseUrl];
    } else {
      this.datasetBasePaths = DATASET_BASE_PATHS.map((p) => (p ? domain + p : domain));
    }
    const consumerKey = process.env.FLUIG_CONSUMER_KEY || '';
    const consumerSecret = process.env.FLUIG_CONSUMER_SECRET || '';
    const accessToken = process.env.FLUIG_ACCESS_TOKEN || '';
    const accessTokenSecret = process.env.FLUIG_ACCESS_TOKEN_SECRET || '';

    if (!consumerKey || !consumerSecret || !accessToken || !accessTokenSecret) {
      console.warn('Fluig: Configure as variáveis OAuth (FLUIG_CONSUMER_KEY, FLUIG_CONSUMER_SECRET, FLUIG_ACCESS_TOKEN, FLUIG_ACCESS_TOKEN_SECRET)');
    }

    this.oauth = new OAuth({
      consumer: { key: consumerKey, secret: consumerSecret },
      signature_method: 'HMAC-SHA1',
      hash_function: (baseString: string, key: string) =>
        crypto.createHmac('sha1', key).update(baseString).digest('base64'),
    });

    this.token = { key: accessToken, secret: accessTokenSecret };
  }

  /** Deduplica chamadas simultâneas ao mesmo dataset (evita storm no Fluig). */
  private inFlight = new Map<string, Promise<FluigDatasetValues>>();

  private getAuthHeaders(url: string, method: string, useOAuth?: boolean): Record<string, string> {
    const hasOAuth = !!(process.env.FLUIG_CONSUMER_KEY && process.env.FLUIG_ACCESS_TOKEN);
    // Importante: não enviar Authorization Bearer.
    // Alguns ambientes Fluig rejeitam Bearer (401) e funcionam apenas via OAuth 1.0.
    // Por isso sempre tentamos apenas OAuth quando disponível.
    if (hasOAuth) {
      const requestData = { url, method };
      const authData = this.oauth.authorize(requestData, this.token);
      return this.oauth.toHeader(authData) as unknown as Record<string, string>;
    }
    return {};
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    options?: {
      useDatasetBase?: boolean;
      timeout?: number;
      extraHeaders?: Record<string, string>;
    }
  ): Promise<T> {
    assertFluigPermitido();
    const bases = options?.useDatasetBase !== false
      ? (this.workingDatasetBase ? [this.workingDatasetBase] : this.datasetBasePaths)
      : [this.baseUrl];

    const hasOAuth = !!(process.env.FLUIG_CONSUMER_KEY && process.env.FLUIG_ACCESS_TOKEN);
    let lastErr: unknown;
    for (const base of bases) {
      const url = `${base}${path.startsWith('/') ? '' : '/'}${path}`;
      // Não tentar Bearer: vai direto para OAuth (quando existir).
      for (const useOAuth of [true] as const) {
        if (useOAuth && !hasOAuth) break;
        const headers = this.getAuthHeaders(url, method, useOAuth);
        const config: {
          method: 'GET' | 'POST';
          url: string;
          headers: Record<string, string>;
          timeout: number;
          data?: unknown;
        } = {
          method,
          url,
          headers: {
            ...headers,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(options?.extraHeaders || {}),
          },
          timeout: options?.timeout ?? 30000,
        };
        if (body && method === 'POST') config.data = body;

        const inicioChamada = Date.now();
        const classe = classificarChamadaFluig(path, body);
        try {
          const response = await axios.request<T>(config);
          registrarChamadaFluig({
            ...classe,
            metodo: method,
            url,
            status: response.status,
            ok: true,
            duracaoMs: Date.now() - inicioChamada,
          });
          if (options?.useDatasetBase !== false && !this.workingDatasetBase) {
            this.workingDatasetBase = base;
            console.log(`Fluig: Path funcionando: ${base} (auth: OAuth 1.0)`);
          }
          return response.data;
        } catch (err) {
          registrarChamadaFluig({
            ...classe,
            metodo: method,
            url,
            status: (err as AxiosError)?.response?.status ?? null,
            ok: false,
            duracaoMs: Date.now() - inicioChamada,
            erro: (err as Error)?.message,
          });
          lastErr = err;
          // Se falhar, tenta o próximo path/base.
          const status = (err as AxiosError)?.response?.status;
          if (isRetryableError(err) && bases.length > 1) {
            console.warn(`Fluig: Falha em ${url} (${status}), tentando próximo path...`);
            break;
          }
          throw err;
        }
      }
    }
    throw lastErr;
  }

  async getAvailableDatasets(): Promise<string[]> {
    const result = await this.request<string[]>('GET', '/ecm/dataset/availableDatasets');
    return Array.isArray(result) ? result : [];
  }

  async getDatasetStructure(datasetId: string): Promise<FluigDatasetStructure> {
    return this.request<FluigDatasetStructure>(
      'GET',
      '/ecm/dataset/datasetStructure/' + encodeURIComponent(datasetId)
    );
  }

  private datasetCacheKey(
    datasetId: string,
    options?: { fields?: string[]; constraints?: unknown[]; order?: string[] }
  ): string {
    if (!options?.fields?.length && !options?.constraints?.length && !options?.order?.length) {
      return `dataset:${datasetId}`;
    }
    return `dataset:${datasetId}:${JSON.stringify(options)}`;
  }

  private isEmptyDatasetPayload(data: FluigDatasetValues | null | undefined): boolean {
    const values = data?.content?.values;
    return !Array.isArray(values) || values.length === 0;
  }

  private async fetchDatasetDirect(
    datasetId: string,
    options?: {
      fields?: string[];
      constraints?: Array<{
        _field: string;
        _initialValue?: string;
        _finalValue?: string;
        _type?: number;
        _likeSearch?: boolean;
      }>;
      order?: string[];
    }
  ): Promise<FluigDatasetValues> {
    const body = {
      name: datasetId,
      fields: options?.fields || [],
      constraints: options?.constraints || [],
      order: options?.order || [],
    };
    const dataTimeout = Number(process.env.FLUIG_DATASET_TIMEOUT_MS) || 120000;
    return this.request<FluigDatasetValues>('POST', '/ecm/dataset/datasets', body, {
      timeout: dataTimeout,
    });
  }

  private storeDatasetCache(
    cacheKey: string,
    data: FluigDatasetValues,
    empty: boolean
  ): void {
    this.datasetCache.set(cacheKey, {
      data,
      fetchedAt: Date.now(),
      refreshing: false,
      empty,
    });
  }

  private refreshDatasetInBackground(
    datasetId: string,
    cacheKey: string,
    options?: {
      fields?: string[];
      constraints?: Array<{
        _field: string;
        _initialValue?: string;
        _finalValue?: string;
        _type?: number;
        _likeSearch?: boolean;
      }>;
      order?: string[];
    }
  ): void {
    const cached = this.datasetCache.get(cacheKey);
    if (!cached || cached.refreshing) return;
    cached.refreshing = true;
    this.fetchDatasetDirect(datasetId, options)
      .then((data) => {
        const empty = this.isEmptyDatasetPayload(data);
        if (empty && !cached.empty) {
          // Mantém dados anteriores bons; só marca fim do refresh.
          cached.refreshing = false;
          console.warn(
            `⚠️  Fluig refresh BG retornou vazio (${datasetId}); mantendo cache anterior`
          );
          return;
        }
        this.storeDatasetCache(cacheKey, data, empty);
        const rowCount = data.content?.values?.length ?? 0;
        console.log(
          empty
            ? `⚠️  Fluig cache BG vazio: ${datasetId} (TTL ${CACHE_EMPTY_TTL_MS / 1000}s)`
            : `✅ Fluig cache atualizado em BG: ${datasetId} (${rowCount} rows)`
        );
      })
      .catch((err) => {
        cached.refreshing = false;
        console.warn(
          `⚠️  Fluig cache BG refresh falhou (${datasetId}):`,
          (err as Error).message
        );
      });
  }

  private fetchDatasetDeduped(
    datasetId: string,
    cacheKey: string,
    options?: {
      fields?: string[];
      constraints?: Array<{
        _field: string;
        _initialValue?: string;
        _finalValue?: string;
        _type?: number;
        _likeSearch?: boolean;
      }>;
      order?: string[];
    }
  ): Promise<FluigDatasetValues> {
    const existing = this.inFlight.get(cacheKey);
    if (existing) return existing;

    const promise = this.fetchDatasetDirect(datasetId, options)
      .then((data) => {
        const empty = this.isEmptyDatasetPayload(data);
        this.storeDatasetCache(cacheKey, data, empty);
        const rowCount = data.content?.values?.length ?? 0;
        if (empty) {
          console.warn(
            `⚠️  Fluig dataset ${datasetId} retornou 0 registros — cache negativo ${CACHE_EMPTY_TTL_MS / 1000}s`
          );
        } else {
          console.log(`✅ Fluig dataset ${datasetId}: ${rowCount} registro(s) em cache`);
        }
        return data;
      })
      .catch((err) => {
        // Negative cache curto em erro: evita retry storm quando o Fluig cai.
        const emptyPayload: FluigDatasetValues = {
          content: { values: [], columns: [] },
          message: (err as Error)?.message || 'Erro ao consultar Fluig',
        };
        this.storeDatasetCache(cacheKey, emptyPayload, true);
        // Ajusta fetchedAt para TTL de erro (mais curto que empty normal).
        const entry = this.datasetCache.get(cacheKey);
        if (entry) {
          entry.fetchedAt = Date.now() - (CACHE_EMPTY_TTL_MS - CACHE_ERROR_TTL_MS);
        }
        throw err;
      })
      .finally(() => {
        this.inFlight.delete(cacheKey);
      });

    this.inFlight.set(cacheKey, promise);
    return promise;
  }

  /**
   * Busca direta no Fluig (sem cache / sem flag de disable).
   * Usado pelo espelho Postgres (job de sync).
   */
  async fetchDatasetUncached(
    datasetId: string,
    options?: {
      fields?: string[];
      constraints?: Array<{
        _field: string;
        _initialValue?: string;
        _finalValue?: string;
        _type?: number;
        _likeSearch?: boolean;
      }>;
      order?: string[];
    }
  ): Promise<FluigDatasetValues> {
    return this.fetchDatasetDirect(datasetId, options);
  }

  async getDatasetData(
    datasetId: string,
    options?: {
      fields?: string[];
      constraints?: Array<{
        _field: string;
        _initialValue?: string;
        _finalValue?: string;
        _type?: number;
        _likeSearch?: boolean;
      }>;
      order?: string[];
    }
  ): Promise<FluigDatasetValues> {
    if (isFluigDatasetFetchDisabled(datasetId)) {
      return EMPTY_FLUIG_DATASET;
    }

    const cacheKey = this.datasetCacheKey(datasetId, options);
    const cached = this.datasetCache.get(cacheKey);

    if (cached) {
      const age = Date.now() - cached.fetchedAt;
      const ttl = cached.empty ? CACHE_EMPTY_TTL_MS : CACHE_STALE_TTL_MS;

      if (age <= ttl) {
        // Empty: só serve o negative cache; sem SWR (não martela o Fluig).
        if (!cached.empty && age > CACHE_FRESH_TTL_MS) {
          this.refreshDatasetInBackground(datasetId, cacheKey, options);
        }
        return cached.data;
      }
    }

    const inFlight = this.inFlight.get(cacheKey);
    if (inFlight) return inFlight;

    return this.fetchDatasetDeduped(datasetId, cacheKey, options);
  }

  /** Pré-aquece o cache dos datasets informados (executar após subir o servidor). */
  async warmupDatasets(datasetIds: string[]): Promise<void> {
    const active = datasetIds.filter((id) => !isFluigDatasetFetchDisabled(id));
    if (active.length === 0) {
      console.log('⏸️  Fluig: warmup ignorado (fetch de datasets desativado).');
      return;
    }
    console.log(`🔥 Fluig: pré-carregando ${active.length} dataset(s) em background...`);
    await Promise.allSettled(
      active.map((id) =>
        this.getDatasetData(id)
          .then(() => console.log(`✅ Fluig cache warm: ${id}`))
          .catch((err) =>
            console.warn(`⚠️  Fluig warmup ${id} falhou:`, (err as Error).message)
          )
      )
    );
  }

  /**
   * Refresh periódico só para datasets já em cache com dados.
   * Datasets vazios usam o TTL negativo e não são reconsultados a cada tick.
   */
  startPeriodicRefresh(
    datasetIds: string[],
    intervalMs = 15 * 60 * 1000
  ): ReturnType<typeof setInterval> {
    const active = datasetIds.filter((id) => !isFluigDatasetFetchDisabled(id));
    if (active.length === 0) {
      console.log('⏸️  Fluig: refresh periódico ignorado (fetch de datasets desativado).');
      return setInterval(() => {}, intervalMs);
    }
    return setInterval(() => comOrigemFluig({ origem: 'aquecimento_automatico', detalhe: 'refresh periódico' }, () => {
      for (const id of active) {
        const cacheKey = this.datasetCacheKey(id);
        const entry = this.datasetCache.get(cacheKey);
        if (!entry) continue;
        if (entry.empty) continue;
        if (entry.refreshing) continue;
        const age = Date.now() - entry.fetchedAt;
        if (age < CACHE_FRESH_TTL_MS) continue;
        this.refreshDatasetInBackground(id, cacheKey);
      }
    }), intervalMs);
  }

  async searchDataset(
    datasetId: string,
    options?: {
      searchField?: string;
      searchValue?: string;
      filterFields?: string[];
      resultFields?: string[];
      likeField?: string;
      likeValue?: string;
      limit?: number;
      orderBy?: string;
    }
  ): Promise<FluigDatasetValues> {
    const body = {
      datasetId,
      searchField: options?.searchField || '',
      searchValue: options?.searchValue || '',
      filterFields: options?.filterFields || [],
      resultFields: options?.resultFields || [],
      likeField: options?.likeField || '',
      likeValue: options?.likeValue || '',
      limit: String(options?.limit || 100),
      orderBy: options?.orderBy || '',
    };
    const dataTimeout = Number(process.env.FLUIG_DATASET_TIMEOUT_MS) || 120000;
    return this.request<FluigDatasetValues>('POST', '/ecm/dataset/search', body, {
      timeout: dataTimeout,
    });
  }

  private domainBase(): string {
    return (process.env.FLUIG_BASE_URL || 'https://gennesisengenharia160516.fluig.cloudtotvs.com.br').replace(
      /\/$/,
      ''
    );
  }

  /** Aceita URL absoluta ou caminho relativo do Fluig (`/portal/...`, `/webdesk/...`). */
  private normalizeFluigFileUrl(raw: string | null | undefined): string | null {
    const t = String(raw ?? '').trim();
    if (!t) return null;
    if (/^https?:\/\//i.test(t)) return t;
    if (t.startsWith('/')) return `${this.domainBase()}${t}`;
    return null;
  }

  private extractDownloadUrl(payload: unknown): string | null {
    if (typeof payload === 'string') {
      return this.normalizeFluigFileUrl(payload);
    }
    if (!payload || typeof payload !== 'object') return null;
    const obj = payload as Record<string, unknown>;
    const content = obj.content;
    if (typeof content === 'string') {
      const fromContent = this.normalizeFluigFileUrl(content);
      if (fromContent) return fromContent;
    }
    if (content && typeof content === 'object') {
      const nested = content as Record<string, unknown>;
      for (const key of ['downloadURL', 'downloadUrl', 'url', 'content']) {
        const fromNested = this.normalizeFluigFileUrl(
          typeof nested[key] === 'string' ? (nested[key] as string) : null
        );
        if (fromNested) return fromNested;
      }
    }
    for (const key of ['downloadURL', 'downloadUrl', 'url']) {
      const fromObj = this.normalizeFluigFileUrl(
        typeof obj[key] === 'string' ? (obj[key] as string) : null
      );
      if (fromObj) return fromObj;
    }
    return null;
  }

  private fluigCompanyIdHeader(): Record<string, string> {
    const companyId = String(process.env.FLUIG_COMPANY_ID || '1').trim() || '1';
    return {
      companyId,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  /** Resolve URL temporária de download do documento no Fluig (GED). */
  async getDocumentDownloadUrl(
    documentId: string,
    ctx?: { serverErrors: number }
  ): Promise<string | null> {
    const id = String(documentId || '').trim();
    if (!/^\d+$/.test(id)) return null;

    const paths = [
      `/ecm/document/downloadURL/${encodeURIComponent(id)}`,
      `/2.0/documents/getDownloadURL/${encodeURIComponent(id)}`,
      `/ecm/document/liveurl/${encodeURIComponent(id)}`,
    ];

    for (const path of paths) {
      try {
        const data = await this.request<unknown>('GET', path, undefined, {
          useDatasetBase: true,
          timeout: 60000,
          extraHeaders: this.fluigCompanyIdHeader(),
        });
        const url = this.extractDownloadUrl(data);
        if (url) return url;
      } catch (err) {
        const status = (err as AxiosError)?.response?.status;
        console.warn(`Fluig: downloadURL falhou em ${path} (${status ?? 'erro'})`);
        // Fluig fora do ar (502/503/504): insistir em outros endereços só repete a falha.
        if (ctx && isFluigServerError(status)) {
          ctx.serverErrors += 1;
          if (ctx.serverErrors >= FLUIG_SERVER_ERRORS_BEFORE_GIVING_UP) break;
        }
      }
    }
    return null;
  }

  private getBearerAuthHeaders(): Record<string, string> | null {
    const bearer = (process.env.FLUIG_BEARER_TOKEN || '').trim();
    if (!bearer) return null;
    return { Authorization: `Bearer ${bearer}` };
  }

  /** Fluig às vezes responde 200 com texto de erro no corpo (não é o arquivo). */
  private assertFluigFileBuffer(
    buffer: Buffer,
    contentType: string | null
  ): void {
    if (!buffer.length) {
      throw Object.assign(new Error('Arquivo vazio retornado pelo Fluig'), { status: 502 });
    }

    const ct = (contentType || '').toLowerCase();
    const looksBinary =
      ct.includes('pdf') ||
      ct.includes('image/') ||
      ct.includes('octet-stream') ||
      ct.includes('spreadsheet') ||
      ct.includes('msword') ||
      ct.includes('officedocument') ||
      ct.includes('zip') ||
      ct.includes('excel');

    // PDF / ZIP / Office começam com assinaturas binárias conhecidas.
    const head = buffer.subarray(0, Math.min(buffer.length, 8));
    const isPdf = head.length >= 4 && head.toString('utf8', 0, 4) === '%PDF';
    const isZip = head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b; // xlsx/docx
    if (isPdf || isZip) return;
    if (looksBinary && buffer.length > 512) return;

    const sample = buffer
      .subarray(0, Math.min(buffer.length, 400))
      .toString('utf8')
      .replace(/\u0000/g, '')
      .trim();
    const lower = sample.toLowerCase();
    if (
      lower.includes('not allowed') ||
      lower.includes('não possui permissão') ||
      lower.includes('nao possui permissao') ||
      lower.includes('sem permissão') ||
      lower.includes('sem permissao') ||
      lower.includes('user not allowed') ||
      lower.includes('access denied') ||
      lower.includes('forbidden')
    ) {
      throw Object.assign(
        new Error(
          'O usuário da integração Fluig não tem permissão para ver este anexo no GED. No Fluig, libere leitura/download de documentos para o usuário OAuth (PowerBI) ou use um usuário com papel admin.'
        ),
        { status: 403 }
      );
    }

    // Redirect HTML de login (/portal/home) = API de stream sem sessão válida.
    if (
      lower.includes('window.location') ||
      lower.includes('/portal/home') ||
      lower.includes('<html')
    ) {
      throw Object.assign(
        new Error(
          'Fluig devolveu a tela de login em vez do arquivo. Confirme que o dataset DS_DownloadDocumento está publicado e, no Fluig, teste-o com a constraint documentId = ID do anexo. Depois tente Ver/Baixar de novo.'
        ),
        { status: 502 }
      );
    }

    // Corpo curto em texto/html provavelmente é página de erro.
    if (
      buffer.length < 2048 &&
      (ct.includes('text/') || ct.includes('html') || ct.includes('json') || !ct)
    ) {
      throw Object.assign(
        new Error('Fluig recusou o download do arquivo'),
        { status: 502 }
      );
    }
  }

  private async fetchBinaryFromUrl(
    url: string,
    auth: 'none' | 'oauth' | 'bearer'
  ): Promise<{ buffer: Buffer; contentType: string | null }> {
    assertFluigPermitido();
    let headers: Record<string, string> = {};
    if (auth === 'oauth') headers = this.getAuthHeaders(url, 'GET');
    if (auth === 'bearer') {
      const bearerHeaders = this.getBearerAuthHeaders();
      if (!bearerHeaders) {
        throw Object.assign(new Error('FLUIG_BEARER_TOKEN não configurado'), { status: 500 });
      }
      headers = bearerHeaders;
    }
    const inicioDownload = Date.now();
    let response: AxiosResponse<ArrayBuffer>;
    try {
      response = await axios.get<ArrayBuffer>(url, {
        headers,
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: 80 * 1024 * 1024,
        maxBodyLength: 80 * 1024 * 1024,
        validateStatus: (s) => s >= 200 && s < 400,
      });
    } catch (err) {
      registrarChamadaFluig({
        tipo: 'download_arquivo',
        metodo: 'GET',
        url,
        status: (err as AxiosError)?.response?.status ?? null,
        ok: false,
        duracaoMs: Date.now() - inicioDownload,
        erro: (err as Error)?.message,
      });
      throw err;
    }
    registrarChamadaFluig({
      tipo: 'download_arquivo',
      metodo: 'GET',
      url,
      status: response.status,
      ok: true,
      duracaoMs: Date.now() - inicioDownload,
    });
    const contentType =
      typeof response.headers['content-type'] === 'string'
        ? response.headers['content-type']
        : null;
    const buffer = Buffer.from(response.data);
    this.assertFluigFileBuffer(buffer, contentType);
    return { buffer, contentType };
  }

  /**
   * Dataset Fluig opcional que gera URL com `fluigAPI.getDocumentService().getDownloadURL`.
   * Env: FLUIG_DOCUMENT_URL_DATASET (padrão: DS_DownloadDocumento).
   */
  private async getDocumentDownloadUrlViaDataset(
    documentId: string,
    ctx?: { serverErrors: number }
  ): Promise<string | null> {
    const datasetId = (process.env.FLUIG_DOCUMENT_URL_DATASET || 'DS_DownloadDocumento').trim();
    if (!datasetId) return null;
    try {
      const data = await this.fetchDatasetDirect(datasetId, {
        constraints: [
          {
            _field: 'documentId',
            _initialValue: documentId,
            _finalValue: documentId,
            _type: 1,
            _likeSearch: false,
          },
        ],
      });
      const rows = data?.content?.values;
      if (!Array.isArray(rows) || rows.length === 0) {
        console.warn(`Fluig: dataset ${datasetId} sem linhas para documentId=${documentId}`);
        return null;
      }
      const row = rows[0] as Record<string, unknown>;
      const erro =
        String(row.erro ?? row.ERRO ?? row.error ?? row.ERROR ?? '').trim();
      if (erro && !/^ok$/i.test(erro)) {
        console.warn(`Fluig: dataset ${datasetId} retornou erro: ${erro}`);
      }
      for (const key of Object.keys(row)) {
        if (/url|download|link/i.test(key)) {
          const fromKey = this.normalizeFluigFileUrl(String(row[key] ?? ''));
          if (fromKey) return fromKey;
        }
      }
      for (const v of Object.values(row)) {
        const fromVal = this.normalizeFluigFileUrl(String(v ?? ''));
        if (fromVal) return fromVal;
      }
    } catch (err) {
      const status = (err as AxiosError)?.response?.status;
      if (ctx && isFluigServerError(status)) ctx.serverErrors += 1;
      // Dataset ainda não publicado → 404/500; seguimos para os fallbacks.
      console.warn(
        `Fluig: dataset ${datasetId} para download falhou (${status ?? 'erro'}). ` +
          'Confirme se está publicado (não só salvo) com o código exato DS_DownloadDocumento.'
      );
    }
    return null;
  }

  /**
   * Baixa o binário do documento Fluig para proxy no nosso backend
   * (visualizar/baixar no sistema sem abrir o portal).
   */
  /** Decodifica segmentos base64 de `/volume/stream/...` e devolve o mapa de query. */
  private parseFluigVolumeUrlParams(url: string): URLSearchParams | null {
    try {
      const u = new URL(url);
      const marker = '/volume/stream/';
      const idx = u.pathname.indexOf(marker);
      if (idx < 0) return null;
      const segments = u.pathname
        .slice(idx + marker.length)
        .split('/')
        .filter(Boolean)
        .map((s) => decodeURIComponent(s));
      for (const seg of segments) {
        let decoded = '';
        try {
          decoded = Buffer.from(seg, 'base64').toString('utf8');
        } catch {
          continue;
        }
        if (!decoded.includes('id=') && !decoded.includes('file=') && !decoded.includes('size=')) {
          continue;
        }
        return new URLSearchParams(decoded.replace(/^\?/, ''));
      }
      return null;
    } catch {
      return null;
    }
  }

  private extractFilenameFromFluigVolumeUrl(url: string): string | null {
    const params = this.parseFluigVolumeUrlParams(url);
    if (!params) return null;
    const raw = String(params.get('file') || '').trim();
    if (!raw) return null;
    try {
      return decodeURIComponent(raw.replace(/\+/g, ' ')).trim() || null;
    } catch {
      return raw.replace(/\+/g, ' ').trim() || null;
    }
  }

  /**
   * Metadados leves do anexo (nome real no GED + se está vazio),
   * sem baixar o binário — usado para corrigir ordem nomes/ids do dataset.
   */
  async getDocumentFileMeta(documentId: string): Promise<{
    documentId: string;
    filename: string | null;
    empty: boolean;
    /** Link já resolvido; passar para `downloadDocumentFile` evita buscar de novo. */
    url: string | null;
  }> {
    const id = String(documentId || '').trim();
    if (!/^\d+$/.test(id)) {
      return { documentId: id, filename: null, empty: true, url: null };
    }
    const fromDataset = await this.getDocumentDownloadUrlViaDataset(id);
    const fromApi = fromDataset ? null : await this.getDocumentDownloadUrl(id);
    const url = fromDataset || fromApi;
    if (!url) {
      return { documentId: id, filename: null, empty: false, url: null };
    }
    if (this.isEmptyFluigVolumeUrl(url)) {
      return { documentId: id, filename: null, empty: true, url };
    }
    return {
      documentId: id,
      filename: this.extractFilenameFromFluigVolumeUrl(url),
      empty: false,
      url,
    };
  }

  /**
   * Metadados de VÁRIOS anexos numa única consulta ao dataset (documentId = "101,102,103").
   * Só funciona com a versão do DS_DownloadDocumento que aceita lista; com a versão antiga (um id
   * por vez) devolve null e o chamador consulta um por um, como antes.
   * - metas: o que veio resolvido (com link). Ids sem link ou com erro ficam de fora (o chamador refaz).
   * - unavailable: o Fluig respondeu erro de servidor (502/503/504); não adianta consultar um por um.
   */
  async getDocumentFileMetasBatch(documentIds: string[]): Promise<{
    metas: Map<string, { documentId: string; filename: string | null; empty: boolean; url: string | null }>;
    unavailable: boolean;
  } | null> {
    const ids = Array.from(new Set(documentIds.map((v) => String(v || '').trim()).filter((v) => /^\d+$/.test(v)))).slice(0, 40);
    if (ids.length < 2) return null;
    if (Date.now() < FluigService.batchDatasetUnsupportedUntil) return null;

    const datasetId = (process.env.FLUIG_DOCUMENT_URL_DATASET || 'DS_DownloadDocumento').trim();
    if (!datasetId) return null;
    const lista = ids.join(',');
    let data: Awaited<ReturnType<FluigService['fetchDatasetDirect']>>;
    try {
      data = await this.fetchDatasetDirect(datasetId, {
        constraints: [{ _field: 'documentId', _initialValue: lista, _finalValue: lista, _type: 1, _likeSearch: false }],
      });
    } catch (err) {
      const status = (err as AxiosError)?.response?.status;
      if (isFluigServerError(status)) return { metas: new Map(), unavailable: true };
      return null;
    }

    const rows = data?.content?.values;
    if (!Array.isArray(rows)) return null;
    const wanted = new Set(ids);
    const metas = new Map<string, { documentId: string; filename: string | null; empty: boolean; url: string | null }>();
    let recognized = 0;
    for (const raw of rows) {
      const row = raw as Record<string, unknown>;
      const docId = String(row.documentId ?? row.DOCUMENTID ?? row.documentid ?? '').trim();
      if (!wanted.has(docId)) continue;
      recognized += 1;
      let url: string | null = null;
      for (const key of Object.keys(row)) {
        if (/url|download|link/i.test(key)) {
          url = this.normalizeFluigFileUrl(String(row[key] ?? ''));
          if (url) break;
        }
      }
      if (!url) continue; // erro ou sem link: o chamador consulta esse id sozinho
      if (this.isEmptyFluigVolumeUrl(url)) {
        metas.set(docId, { documentId: docId, filename: null, empty: true, url });
      } else {
        metas.set(docId, { documentId: docId, filename: this.extractFilenameFromFluigVolumeUrl(url), empty: false, url });
      }
    }
    if (recognized === 0) {
      // Dataset antigo (não entende lista): não insiste por 10 minutos.
      FluigService.batchDatasetUnsupportedUntil = Date.now() + 10 * 60 * 1000;
      return null;
    }
    return { metas, unavailable: false };
  }

  /**
   * Dados atuais de solicitações de pagamento (processo G5) pelo número, direto do Fluig (dataset DS_SolicitacaoPorNumero).
   * Não depende do espelho: acha solicitação criada hoje, de qualquer setor ou CPF/CNPJ, e inclusive cancelada.
   * Número que não existe no Fluig simplesmente não volta na lista. Lança erro se o Fluig não responder.
   */
  async getSolicitacoesPorNumero(numeros: string[]): Promise<Array<Record<string, unknown>>> {
    const ids = Array.from(new Set(numeros.map((v) => String(v || '').replace(/\D/g, '')).filter(Boolean))).slice(0, 40);
    if (ids.length === 0) return [];
    const datasetId = (process.env.FLUIG_SOLICITACAO_DATASET || 'DS_SolicitacaoPorNumero').trim();
    const lista = ids.join(',');
    const data = await this.fetchDatasetDirect(datasetId, {
      constraints: [{ _field: 'numProces', _initialValue: lista, _finalValue: lista, _type: 1, _likeSearch: false }],
    });
    const rows = data?.content?.values;
    if (!Array.isArray(rows)) throw new Error('Resposta inesperada do Fluig ao consultar a solicitação');
    const out: Array<Record<string, unknown>> = [];
    for (const raw of rows) {
      const row = raw as Record<string, unknown>;
      const erro = String(row.erro ?? '').trim();
      if (erro) throw new Error(`Fluig: ${erro}`);
      out.push(row);
    }
    return out;
  }

  /** Enquanto o dataset do Fluig não aceitar lista, não tenta a consulta em lote (ms desde 1970). */
  private static batchDatasetUnsupportedUntil = 0;

  /** URLs do volume Fluig com size=0 / file vazio = documento sem conteúdo baixável. */
  private isEmptyFluigVolumeUrl(url: string): boolean {
    const params = this.parseFluigVolumeUrlParams(url);
    if (params) {
      const size = String(params.get('size') || '').trim();
      const file = String(params.get('file') || '').trim();
      if (size === '0' || size === '0.0' || size === '0.00') return true;
      if (!file && Number(size || '0') === 0) return true;
      return false;
    }
    return /[?&]size=0(\.0+)?(?:&|$)/i.test(url) && /[?&]file=(?:&|$)/i.test(url);
  }

  /** Tenta cada URL com as autenticações conhecidas. Devolve null se nenhuma baixar. */
  private async downloadFirstWorking(urls: string[]): Promise<{
    file: { buffer: Buffer; contentType: string } | null;
  }> {
    const authModes: Array<'none' | 'oauth' | 'bearer'> = ['none', 'oauth'];
    if (this.getBearerAuthHeaders()) authModes.push('bearer');
    for (const url of urls) {
      for (const auth of authModes) {
        try {
          const file = await this.fetchBinaryFromUrl(url, auth);
          return {
            file: {
              buffer: file.buffer,
              contentType: file.contentType || 'application/octet-stream',
            },
          };
        } catch (err) {
          const e = err as Error;
          console.warn(`Fluig: download falhou (${auth}) ${url.slice(0, 80)}…`, e.message);
        }
      }
    }
    return { file: null };
  }

  async downloadDocumentFile(
    documentId: string,
    options: { url?: string | null } = {}
  ): Promise<{
    buffer: Buffer;
    contentType: string;
  }> {
    const id = String(documentId || '').trim();
    if (!/^\d+$/.test(id)) {
      throw Object.assign(new Error('ID de documento inválido'), { status: 400 });
    }

    // Avisa logo, antes de tentar os vários caminhos de download.
    assertFluigPermitido();

    const conhecida = options.url?.trim() || '';
    if (conhecida) {
      if (this.isEmptyFluigVolumeUrl(conhecida)) {
        throw Object.assign(
          new Error(
            'Este anexo não tem arquivo no Fluig (documento vazio ou só pasta). Tente o PDF/Excel da lista.'
          ),
          { status: 404 }
        );
      }
      const reused = await this.downloadFirstWorking([conhecida]);
      if (reused.file) return reused.file;
    }

    // Conta falhas de servidor do Fluig (502/503/504). Com 2 delas, para de tentar os outros caminhos.
    const ctx = { serverErrors: 0 };
    const fluigIndisponivel = () =>
      Object.assign(
        new Error('O Fluig está indisponível no momento (erro do servidor dele). Tente novamente em instantes.'),
        { status: 502 }
      );
    const urlCandidates: string[] = [];
    const fromDataset = await this.getDocumentDownloadUrlViaDataset(id, ctx);
    if (fromDataset) urlCandidates.push(fromDataset);
    const fromApi =
      ctx.serverErrors >= FLUIG_SERVER_ERRORS_BEFORE_GIVING_UP ? null : await this.getDocumentDownloadUrl(id, ctx);
    if (fromApi && !urlCandidates.includes(fromApi)) urlCandidates.push(fromApi);

    for (const u of urlCandidates) {
      if (this.isEmptyFluigVolumeUrl(u)) {
        throw Object.assign(
          new Error(
            'Este anexo não tem arquivo no Fluig (documento vazio ou só pasta). Tente o PDF/Excel da lista.'
          ),
          { status: 404 }
        );
      }
    }

    if (urlCandidates.length === 0 && ctx.serverErrors >= FLUIG_SERVER_ERRORS_BEFORE_GIVING_UP) {
      throw fluigIndisponivel();
    }

    urlCandidates.push(
      `${this.domainBase()}/webdesk/streamcontrol/${encodeURIComponent(id)}/1000/${encodeURIComponent(id)}`
    );

    const authModes: Array<'none' | 'oauth' | 'bearer'> = ['none', 'oauth'];
    if (this.getBearerAuthHeaders()) authModes.push('bearer');

    let lastPermissionError: Error | null = null;
    let lastError: Error | null = null;
    let hadDatasetOrApiUrl = Boolean(fromDataset || fromApi);

    tentativas: for (const url of urlCandidates) {
      for (const auth of authModes) {
        try {
          const file = await this.fetchBinaryFromUrl(url, auth);
          return {
            buffer: file.buffer,
            contentType: file.contentType || 'application/octet-stream',
          };
        } catch (err) {
          const e = err as Error & { status?: number };
          lastError = e;
          if (e.status === 403 || /permiss/i.test(e.message || '')) {
            lastPermissionError = e;
          } else {
            console.warn(
              `Fluig: download falhou (${auth}) ${url.slice(0, 80)}…`,
              e.message
            );
          }
          if (isFluigServerError((err as AxiosError)?.response?.status ?? e.status)) {
            ctx.serverErrors += 1;
            if (ctx.serverErrors >= FLUIG_SERVER_ERRORS_BEFORE_GIVING_UP) break tentativas;
          }
        }
      }
    }

    if (lastPermissionError) {
      throw lastPermissionError;
    }
    if (ctx.serverErrors >= FLUIG_SERVER_ERRORS_BEFORE_GIVING_UP) {
      throw fluigIndisponivel();
    }
    if (hadDatasetOrApiUrl) {
      throw Object.assign(
        new Error(
          'O Fluig gerou o link do anexo, mas o arquivo não baixou (documento vazio ou indisponível). Tente outro anexo da lista.'
        ),
        { status: 502 }
      );
    }
    throw Object.assign(
      lastError || new Error('Não foi possível obter o arquivo no Fluig'),
      { status: (lastError as { status?: number })?.status || 502 }
    );
  }
}
