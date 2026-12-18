import { gastoComEmpreita, preservarCotacaoEmpreitaFinalizada } from '../lib/cotacaoEmpreita';
import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { isS3NoSuchKey, s3BodyToString } from '../lib/awsS3Compat';
import {
  impedirTrancarPelaTela,
  orcamentoTrancado,
  preservarConteudoTrancado,
  statusDaSessao,
} from '../lib/orcamentoTrava';

export interface OrcamentoData {
  servicos: unknown[];
  composicoes: unknown[];
  imports: unknown[];
  /** Rascunho da aba Orçamento (itens no orçamento, quantidades, dimensões, itens ocultos). */
  sessaoOrcamento?: unknown;
  /** Contador de salvamentos do orçamento (detecta edição simultânea por outra pessoa). */
  revisao?: number;
  /** Quem salvou por último e quando. */
  ultimaAlteracao?: { userId: string; userName: string; em: string };
}

export interface OrcamentoIndexEntry {
  id: string;
  nome: string;
  updatedAt: string;
  /** Quando o orçamento (ou a revisão) foi criado no Conecta (ISO). Antigos: preenchido pelo histórico. */
  createdAt?: string;
  /** Gasto com empreita (aba Cotação Empreita): soma dos fornecedores escolhidos. */
  gastoEmpreita?: number;
  /** Espelha sessao.meta.statusAprovacao para a lista sem abrir o detalhe. */
  statusAprovacao?: string;
  /** Progresso da ficha de demanda (0–100), espelhado da meta. */
  fichaDemandaPct?: number;
  /** BDI em pontos percentuais (ex.: 28.35), espelhado da meta. */
  bdiPercentual?: number;
  /** Total com BDI (R$), espelhado da meta. */
  totalComBdi?: number;
  /** Desconto em pontos percentuais (ex.: 10), espelhado da meta.descontoPercentual. */
  descontoPercentual?: number;
  /** OS do orçamento, espelhada da meta. */
  osCodigo?: string;
  /** Número da pasta, espelhado da meta. */
  numeroPasta?: string;
  /** OS temporária (código genérico até a OS verdadeira existir), espelhada da meta. Ausente = definitiva. */
  osTemporaria?: boolean;
  /** Obra informada ao iniciar/importar o orçamento, espelhada da meta. */
  obra?: string;
  /** Unidade e Local dos dados do orçamento, espelhados da meta (colunas da lista). */
  unidade?: string;
  localObra?: string;
  /** Encargos do orçamento (Dados → Encargos): espelha meta.orcafascioDados.exempt. '' = não informado. */
  encargos?: 'onerado' | 'desonerado' | '';
  /** Progresso físico do cronograma (%), espelhado de meta.cronogramaResumo. */
  cronogramaProgressoFisico?: number;
  /** Etapas concluídas no cronograma. */
  cronogramaConcluido?: number;
  /** Total de etapas no cronograma. */
  cronogramaTotalEtapas?: number;
  /** Etapas atrasadas no cronograma. */
  cronogramaAtrasado?: number;
  /** Id da 1ª versão da linhagem (orçamentos antigos: igual ao próprio id). */
  familiaId?: string;
  /** Número da versão (1, 2, 3…). */
  versao?: number;
  /** Versões anteriores ficam congeladas (somente leitura). */
  congelado?: boolean;
  /** Id da versão de onde esta foi clonada. */
  origemVersaoId?: string;
  /** Contrato escolhido ao criar/importar (o centro de custo pode ter mais de um contrato). */
  contratoId?: string;
  /** Nome de quem criou o orçamento (coluna «Criado por» da lista). */
  criadoPorNome?: string;
}

/** Normaliza campos de versão no índice (compat com orçamentos antigos). */
export function normalizeOrcamentoVersionFields(entry: OrcamentoIndexEntry): OrcamentoIndexEntry {
  const familiaId =
    typeof entry.familiaId === 'string' && entry.familiaId.trim()
      ? entry.familiaId.trim()
      : entry.id;
  const versaoRaw = Number(entry.versao);
  const versao = Number.isFinite(versaoRaw) && versaoRaw >= 1 ? Math.floor(versaoRaw) : 1;
  const congelado = entry.congelado === true;
  const origemVersaoId =
    typeof entry.origemVersaoId === 'string' && entry.origemVersaoId.trim()
      ? entry.origemVersaoId.trim()
      : undefined;
  return {
    ...entry,
    familiaId,
    versao,
    congelado,
    ...(origemVersaoId ? { origemVersaoId } : {}),
  };
}

export interface OrcamentoIndex {
  ultimoOrcamentoId?: string;
  orcamentos: OrcamentoIndexEntry[];
  /** 2+ = total da lista não usa mais totaisOrcafascio (só rodapé). */
  listaFinVersion?: number;
}

/** Serviços padrão + histórico de importações — compartilhado por todos os orçamentos do contrato. */
export interface ServicosPadraoData {
  servicos: unknown[];
  imports: unknown[];
}

const EMPTY_DATA: OrcamentoData = {
  servicos: [],
  composicoes: [],
  imports: []
};

const gravacaoFilaCompartilhada = new Map<string, Promise<unknown>>();

/**
 * Fila do índice de cada centro de custo. O índice é um arquivo único com todos os orçamentos: ler, alterar
 * e gravar sem esta fila faz duas gravações simultâneas (ex.: salvar um orçamento e criar uma revisão)
 * sobrescreverem uma à outra, e a revisão nova ou a alteração some do índice.
 */
const indiceFilaCompartilhada = new Map<string, Promise<unknown>>();

/** Falha de rede passageira (DNS fora do ar, conexão caída, timeout): vale tentar de novo. */
export function isTransientNetworkError(err: unknown): boolean {
  const e = err as { code?: string; name?: string; message?: string; cause?: { code?: string } } | null;
  const text = `${e?.code ?? ''} ${e?.cause?.code ?? ''} ${e?.name ?? ''} ${e?.message ?? ''}`;
  return /ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENETUNREACH|socket hang up|TimeoutError|NetworkingError/i.test(
    text
  );
}

function isUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}

/** Converte "28,35" / "28.35" / 28.35 → pontos percentuais. */
function parseBdiPercentualPoints(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return undefined;
  const limpo = raw.replace('%', '').trim();
  if (!limpo) return undefined;
  const n = limpo.includes(',')
    ? Number(limpo.replace(/\./g, '').replace(',', '.'))
    : Number(limpo);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Data de criação para orçamentos antigos (o índice não guardava): 1º movimento de importação do histórico,
 * senão o movimento mais antigo; sem histórico, a última atualização.
 */
function extractCriadoEmFromMeta(meta: Record<string, unknown> | undefined, fallback: string): string {
  const movs = Array.isArray(meta?.historicoMovimentos) ? (meta!.historicoMovimentos as unknown[]) : [];
  const datas: { tipo: string; em: number; raw: string }[] = [];
  for (const m of movs) {
    if (!m || typeof m !== 'object') continue;
    const raw = String((m as { em?: unknown }).em ?? '').trim();
    const t = Date.parse(raw);
    if (!raw || !Number.isFinite(t)) continue;
    datas.push({ tipo: String((m as { tipo?: unknown }).tipo ?? ''), em: t, raw });
  }
  const imp = datas.filter((d) => d.tipo === 'importacao').sort((a, b) => a.em - b.em)[0];
  if (imp) return new Date(imp.em).toISOString();
  const primeiro = datas.sort((a, b) => a.em - b.em)[0];
  if (primeiro) return new Date(primeiro.em).toISOString();
  return fallback;
}

/** Quem criou, nos orçamentos antigos (o índice não guardava): usuário do 1º movimento de importação, senão do mais antigo. */
function extractCriadoPorFromMeta(meta: Record<string, unknown> | undefined): string {
  const movs = Array.isArray(meta?.historicoMovimentos) ? (meta!.historicoMovimentos as unknown[]) : [];
  const itens: { tipo: string; em: number; usuario: string }[] = [];
  for (const m of movs) {
    if (!m || typeof m !== 'object') continue;
    const usuario = String((m as { usuario?: unknown }).usuario ?? '').trim();
    const em = Date.parse(String((m as { em?: unknown }).em ?? ''));
    if (!usuario || !Number.isFinite(em)) continue;
    itens.push({ tipo: String((m as { tipo?: unknown }).tipo ?? ''), em, usuario });
  }
  const imp = itens.filter((d) => d.tipo === 'importacao').sort((a, b) => a.em - b.em)[0];
  return (imp ?? itens.sort((a, b) => a.em - b.em)[0])?.usuario ?? '';
}

/** Encargos do orçamento (campo "Encargos" em Dados): desonerado quando o OrçaFascio marca `exempt`. */
function extractEncargosFromMeta(meta: Record<string, unknown> | undefined): 'onerado' | 'desonerado' | '' {
  const dados = meta?.orcafascioDados;
  const exempt = dados && typeof dados === 'object' ? (dados as { exempt?: unknown }).exempt : undefined;
  if (typeof exempt === 'boolean') return exempt ? 'desonerado' : 'onerado';
  // Orçamento importado de planilha (ex.: caixa de entrada): vem do cabeçalho "ENCARGOS SOCIAIS".
  const daPlanilha = meta?.encargosPlanilha;
  return daPlanilha === 'onerado' || daPlanilha === 'desonerado' ? daPlanilha : '';
}

function extractListaFinanceiroFromMeta(meta: Record<string, unknown> | undefined): {
  bdiPercentual?: number;
  totalComBdi?: number;
} {
  if (!meta) return {};
  const bdiPercentual = parseBdiPercentualPoints(meta.bdiPercentual);
  // Só meta.totalComBdi (espelho do rodapé). Não usa totaisOrcafascio — divergem da montagem.
  const totalDirect = Number(meta.totalComBdi);
  if (Number.isFinite(totalDirect) && totalDirect > 0) {
    return { ...(bdiPercentual !== undefined ? { bdiPercentual } : {}), totalComBdi: totalDirect };
  }
  return bdiPercentual !== undefined ? { bdiPercentual } : {};
}

function extractUnidadeLocalFromMeta(meta: Record<string, unknown> | undefined): {
  unidade: string;
  localObra: string;
} {
  return {
    unidade: typeof meta?.unidade === 'string' ? meta.unidade.trim() : '',
    localObra: typeof meta?.localObra === 'string' ? meta.localObra.trim() : ''
  };
}

function extractOsPastaFromMeta(meta: Record<string, unknown> | undefined): {
  obra: string;
  osCodigo: string;
  numeroPasta: string;
  osTemporaria: boolean;
} {
  const osCodigo = typeof meta?.osCodigo === 'string' ? meta.osCodigo.trim() : '';
  const numeroPasta = typeof meta?.numeroPasta === 'string' ? meta.numeroPasta.trim() : '';
  const obra = typeof meta?.obra === 'string' ? meta.obra.trim() : '';
  return { osCodigo, numeroPasta, obra, osTemporaria: meta?.osTemporaria === true };
}

function extractCronogramaResumoFromMeta(meta: Record<string, unknown> | undefined): {
  cronogramaProgressoFisico?: number;
  cronogramaConcluido?: number;
  cronogramaTotalEtapas?: number;
  cronogramaAtrasado?: number;
} {
  if (!meta) return {};
  const raw = meta.cronogramaResumo;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  const progressoFisico = Number(o.progressoFisico);
  const concluido = Number(o.concluido);
  const totalEtapas = Number(o.totalEtapas);
  const atrasado = Number(o.atrasado);
  if (![progressoFisico, concluido, totalEtapas, atrasado].every(n => Number.isFinite(n))) {
    return {};
  }
  return {
    cronogramaProgressoFisico: Math.max(0, Math.min(100, progressoFisico)),
    cronogramaConcluido: Math.max(0, Math.round(concluido)),
    cronogramaTotalEtapas: Math.max(0, Math.round(totalEtapas)),
    cronogramaAtrasado: Math.max(0, Math.round(atrasado))
  };
}

export class OrcamentoService {
  private s3: S3Client | null;
  private bucketName: string;
  private useLocal: boolean;
  private localBasePath: string;

  /** Migração legado já feita neste processo (evita N× getObject por request). */
  private migratedCentros = new Set<string>();

  /** Cache SWR do detalhe (padrão Fluig): fresco ~5 min, servível ~20 min. */
  private static readonly DETAIL_FRESH_MS = 5 * 60 * 1000;
  private static readonly DETAIL_STALE_MS = 20 * 60 * 1000;
  private orcamentoDetailCache = new Map<
    string,
    { data: OrcamentoData; fetchedAt: number; refreshing: boolean }
  >();
  private padraoCache = new Map<
    string,
    { data: ServicosPadraoData; fetchedAt: number; refreshing: boolean }
  >();

  constructor() {
    this.useLocal =
      (process.env.STORAGE_PROVIDER || '').toLowerCase() === 'local' ||
      !process.env.AWS_ACCESS_KEY_ID ||
      !process.env.AWS_SECRET_ACCESS_KEY;

    this.s3 = this.useLocal
      ? null
      : new S3Client({
          credentials: {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
          },
          region: process.env.AWS_REGION || 'us-east-1'
        });

    this.bucketName = process.env.AWS_S3_BUCKET || 'sistema-ponto-fotos';
    this.localBasePath = path.join(process.cwd(), 'uploads', 'orcamentos');
  }

  /** Chamada ao S3 com nova tentativa quando a rede falha por um instante (ex.: queda de DNS). */
  private async sendS3(command: any): Promise<any> {
    const esperas = [400, 1200, 2500];
    for (let tentativa = 0; ; tentativa++) {
      try {
        return await this.s3!.send(command);
      } catch (err) {
        if (!isTransientNetworkError(err) || tentativa >= esperas.length) throw err;
        await new Promise((resolve) => setTimeout(resolve, esperas[tentativa]));
      }
    }
  }

  private getLegacyDataKey(centroCustoId: string): string {
    return 'orcamentos/' + centroCustoId + '/data.json';
  }

  private getIndexKey(centroCustoId: string): string {
    return 'orcamentos/' + centroCustoId + '/index.json';
  }

  private getOrcamentoDataKey(centroCustoId: string, orcamentoId: string): string {
    return 'orcamentos/' + centroCustoId + '/' + orcamentoId + '.json';
  }

  private getServicosPadraoKey(centroCustoId: string): string {
    return 'orcamentos/' + centroCustoId + '/servicos-padrao.json';
  }

  private localServicosPadraoPath(centroCustoId: string): string {
    return path.join(this.localDir(centroCustoId), 'servicos-padrao.json');
  }

  private getComposicoesGeralKey(): string {
    return 'orcamentos/composicoes-geral/data.json';
  }

  private localDir(centroCustoId: string): string {
    return path.join(this.localBasePath, centroCustoId);
  }

  private localLegacyPath(centroCustoId: string): string {
    return path.join(this.localDir(centroCustoId), 'data.json');
  }

  private localIndexPath(centroCustoId: string): string {
    return path.join(this.localDir(centroCustoId), 'index.json');
  }

  private localOrcamentoPath(centroCustoId: string, orcamentoId: string): string {
    return path.join(this.localDir(centroCustoId), `${orcamentoId}.json`);
  }

  private hasOrcamentoPerfeitoImport(imports: unknown[]): boolean {
    if (!Array.isArray(imports) || imports.length === 0) return false;
    return imports.some((imp) => {
      if (!imp || typeof imp !== 'object') return false;
      const origem = (imp as { origem?: unknown }).origem;
      return origem === 'orcamento-perfeito';
    });
  }

  async migrateLegacyIfNeeded(centroCustoId: string): Promise<void> {
    if (this.migratedCentros.has(centroCustoId)) return;
    const indexPath = this.localIndexPath(centroCustoId);
    const legacyPath = this.localLegacyPath(centroCustoId);

    if (this.useLocal || !this.s3) {
      if (!fs.existsSync(legacyPath)) {
        this.migratedCentros.add(centroCustoId);
        return;
      }
      if (fs.existsSync(indexPath)) {
        try {
          const raw = fs.readFileSync(indexPath, 'utf-8');
          const idx = JSON.parse(raw) as OrcamentoIndex;
          if (idx?.orcamentos?.length) {
            this.migratedCentros.add(centroCustoId);
            return;
          }
        } catch {
          /* continua migração */
        }
      }
      let rawLegacy: string;
      try {
        rawLegacy = fs.readFileSync(legacyPath, 'utf-8');
      } catch {
        this.migratedCentros.add(centroCustoId);
        return;
      }
      let legacy: OrcamentoData;
      try {
        legacy = JSON.parse(rawLegacy) as OrcamentoData;
      } catch {
        this.migratedCentros.add(centroCustoId);
        return;
      }
      const id = randomUUID();
      const nome = 'Orçamento (importado)';
      const updatedAt = new Date().toISOString();
      const dir = this.localDir(centroCustoId);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      await this.saveServicosPadrao(centroCustoId, {
        servicos: legacy.servicos || [],
        imports: legacy.imports || []
      });
      fs.writeFileSync(
        this.localOrcamentoPath(centroCustoId, id),
        JSON.stringify({ sessaoOrcamento: legacy.sessaoOrcamento }),
        'utf-8'
      );
      const index: OrcamentoIndex = {
        ultimoOrcamentoId: id,
        orcamentos: [{ id, nome, updatedAt }]
      };
      fs.writeFileSync(indexPath, JSON.stringify(index, null, 0), 'utf-8');
      try {
        fs.renameSync(legacyPath, legacyPath + '.migrated.bak');
      } catch {
        /* ok */
      }
      this.migratedCentros.add(centroCustoId);
      return;
    }

    // S3: migra só se não houver índice com orçamentos
    try {
      const idxObj = await this.sendS3(
        new GetObjectCommand({ Bucket: this.bucketName, Key: this.getIndexKey(centroCustoId) })
      );
      const rawIdx = idxObj.Body ? await s3BodyToString(idxObj.Body) : '';
      if (rawIdx) {
        const idx = JSON.parse(rawIdx) as OrcamentoIndex;
        if (idx?.orcamentos?.length) {
          this.migratedCentros.add(centroCustoId);
          return;
        }
      }
    } catch (err: unknown) {
      if (!isS3NoSuchKey(err)) throw err;
    }

    let legacyBody: string | undefined;
    try {
      const r = await this.sendS3(
        new GetObjectCommand({ Bucket: this.bucketName, Key: this.getLegacyDataKey(centroCustoId) })
      );
      legacyBody = r.Body ? await s3BodyToString(r.Body) : undefined;
    } catch (err: unknown) {
      if (isS3NoSuchKey(err)) {
        this.migratedCentros.add(centroCustoId);
        return;
      }
      throw err;
    }
    if (!legacyBody) {
      this.migratedCentros.add(centroCustoId);
      return;
    }
    let legacy: OrcamentoData;
    try {
      legacy = JSON.parse(legacyBody) as OrcamentoData;
    } catch {
      this.migratedCentros.add(centroCustoId);
      return;
    }
    const id = randomUUID();
    const nome = 'Orçamento (importado)';
    const updatedAt = new Date().toISOString();
    await this.saveServicosPadrao(centroCustoId, {
      servicos: legacy.servicos || [],
      imports: legacy.imports || []
    });
    await this.sendS3(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: this.getOrcamentoDataKey(centroCustoId, id),
        Body: JSON.stringify({ sessaoOrcamento: legacy.sessaoOrcamento }),
        ContentType: 'application/json'
      })
    );
    const index: OrcamentoIndex = {
      ultimoOrcamentoId: id,
      orcamentos: [{ id, nome, updatedAt }]
    };
    await this.sendS3(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: this.getIndexKey(centroCustoId),
        Body: JSON.stringify(index),
        ContentType: 'application/json'
      })
    );
    this.migratedCentros.add(centroCustoId);
  }

  private async readIndexRaw(centroCustoId: string): Promise<OrcamentoIndex | null> {
    try {
      if (this.useLocal || !this.s3) {
        const p = this.localIndexPath(centroCustoId);
        if (!fs.existsSync(p)) return null;
        const raw = fs.readFileSync(p, 'utf-8');
        const idx = JSON.parse(raw) as OrcamentoIndex;
        const orcamentos = (Array.isArray(idx.orcamentos) ? idx.orcamentos : []).map(
          normalizeOrcamentoVersionFields
        );
        return {
          ultimoOrcamentoId: idx.ultimoOrcamentoId,
          orcamentos,
          ...(typeof idx.listaFinVersion === 'number' ? { listaFinVersion: idx.listaFinVersion } : {})
        };
      }
      const result = await this.sendS3(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: this.getIndexKey(centroCustoId)
        })
      );
      if (!result.Body) return null;
      const body = await s3BodyToString(result.Body);
      const idx = JSON.parse(body) as OrcamentoIndex;
      const orcamentos = (Array.isArray(idx.orcamentos) ? idx.orcamentos : []).map(
        normalizeOrcamentoVersionFields
      );
      return {
        ultimoOrcamentoId: idx.ultimoOrcamentoId,
        orcamentos,
        ...(typeof idx.listaFinVersion === 'number' ? { listaFinVersion: idx.listaFinVersion } : {})
      };
    } catch (err: unknown) {
      if (isS3NoSuchKey(err)) return null;
      if (this.useLocal) return null;
      throw err;
    }
  }

  async getIndex(centroCustoId: string): Promise<OrcamentoIndex> {
    // 1 leitura: se já tem índice, não chama migrate (antes eram 2× getObject no S3).
    const existing = await this.readIndexRaw(centroCustoId);
    if (existing && existing.orcamentos.length > 0) {
      return this.enrichIndexListaFinanceiro(centroCustoId, existing);
    }

    await this.migrateLegacyIfNeeded(centroCustoId);
    const after = await this.readIndexRaw(centroCustoId);
    const base = after ?? { orcamentos: [] };
    if (base.orcamentos.length === 0) return base;
    return this.enrichIndexListaFinanceiro(centroCustoId, base);
  }

  /** Preenche BDI % no índice; remove Total semeado do Orçafascio (vira 0 até o rodapé sincronizar). */
  private async enrichIndexListaFinanceiro(
    centroCustoId: string,
    index: OrcamentoIndex
  ): Promise<OrcamentoIndex> {
    // v5: encargos; v6: desconto %; v7: data de criação; v8: gasto com empreita; v9: unidade e local — nos orçamentos já existentes.
    const LISTA_FIN_VERSION = 9;
    const needsBdiFill = index.orcamentos.some(o => o.bdiPercentual == null);
    const needsOrcafascioScrub = (index.listaFinVersion ?? 0) < 2;
    const needsOsFill = (index.listaFinVersion ?? 0) < LISTA_FIN_VERSION;
    if (!needsBdiFill && !needsOrcafascioScrub && !needsOsFill) return index;

    let changed = needsOrcafascioScrub || needsOsFill;
    const orcamentos: OrcamentoIndexEntry[] = [];

    for (const o of index.orcamentos) {
      if (o.bdiPercentual != null && !needsOrcafascioScrub && !needsOsFill) {
        orcamentos.push(o);
        continue;
      }

      try {
        const file = await this.readOrcamentoFile(centroCustoId, o.id);
        const metaRaw = (file?.sessaoOrcamento as { meta?: Record<string, unknown> } | undefined)?.meta;
        const fin = extractListaFinanceiroFromMeta(metaRaw);
        const osPasta = extractOsPastaFromMeta(metaRaw);
        const statusArquivo =
          typeof metaRaw?.statusAprovacao === 'string' && metaRaw.statusAprovacao.trim()
            ? metaRaw.statusAprovacao.trim()
            : undefined;
        const orcaComBdi = Number(
          metaRaw?.totaisOrcafascio && typeof metaRaw.totaisOrcafascio === 'object'
            ? (metaRaw.totaisOrcafascio as { comBdi?: unknown }).comBdi
            : undefined
        );
        const totalEhOrcafascio =
          needsOrcafascioScrub &&
          o.totalComBdi != null &&
          Number.isFinite(orcaComBdi) &&
          Math.abs((o.totalComBdi ?? 0) - orcaComBdi) < 0.02;

        const next: OrcamentoIndexEntry = {
          ...o,
          bdiPercentual:
            o.bdiPercentual != null && o.bdiPercentual > 0
              ? o.bdiPercentual
              : fin.bdiPercentual ?? o.bdiPercentual ?? 0,
          totalComBdi: totalEhOrcafascio
            ? 0
            : o.totalComBdi != null && o.totalComBdi > 0
              ? o.totalComBdi
              : fin.totalComBdi ?? o.totalComBdi ?? 0,
          osCodigo: osPasta.osCodigo,
          numeroPasta: osPasta.numeroPasta,
          osTemporaria: osPasta.osTemporaria,
          ...(statusArquivo ? { statusAprovacao: statusArquivo } : {}),
          obra: osPasta.obra,
          ...extractUnidadeLocalFromMeta(metaRaw),
          encargos: extractEncargosFromMeta(metaRaw),
          descontoPercentual: parseBdiPercentualPoints(metaRaw?.descontoPercentual) ?? 0,
          createdAt: o.createdAt || extractCriadoEmFromMeta(metaRaw, o.updatedAt),
          ...((o.criadoPorNome || extractCriadoPorFromMeta(metaRaw))
            ? { criadoPorNome: o.criadoPorNome || extractCriadoPorFromMeta(metaRaw) }
            : {}),
          gastoEmpreita: gastoComEmpreita(file?.sessaoOrcamento),
        };
        if (
          next.bdiPercentual !== o.bdiPercentual ||
          next.totalComBdi !== o.totalComBdi ||
          next.osCodigo !== o.osCodigo ||
          next.numeroPasta !== o.numeroPasta ||
          next.criadoPorNome !== o.criadoPorNome ||
          (statusArquivo !== undefined && statusArquivo !== o.statusAprovacao)
        ) {
          changed = true;
        }
        orcamentos.push(next);
      } catch {
        orcamentos.push({
          ...o,
          bdiPercentual: o.bdiPercentual ?? 0,
          totalComBdi: o.totalComBdi ?? 0,
          osCodigo: o.osCodigo ?? '',
          numeroPasta: o.numeroPasta ?? '',
        });
        if (o.bdiPercentual == null || o.osCodigo == null) changed = true;
      }
    }

    if (!changed && (index.listaFinVersion ?? 0) >= LISTA_FIN_VERSION) return index;
    const latest = (await this.readIndexRaw(centroCustoId)) ?? index;
    const latestById = new Map(latest.orcamentos.map(o => [o.id, o]));
    const orcamentosMesclados = orcamentos.map(enriched => {
      const atual = latestById.get(enriched.id);
      if (!atual) return enriched;
      const atualEm = Date.parse(atual.updatedAt || '') || 0;
      const baseEm = Date.parse(enriched.updatedAt || '') || 0;
      if (atualEm > baseEm) {
        return {
          ...enriched,
          ...atual,
          bdiPercentual: atual.bdiPercentual ?? enriched.bdiPercentual,
          totalComBdi: atual.totalComBdi ?? enriched.totalComBdi,
          osCodigo: atual.osCodigo || enriched.osCodigo,
          numeroPasta: atual.numeroPasta || enriched.numeroPasta,
          statusAprovacao: atual.statusAprovacao || enriched.statusAprovacao,
          encargos: atual.encargos ?? enriched.encargos,
          unidade: atual.unidade ?? enriched.unidade,
          localObra: atual.localObra ?? enriched.localObra,
          descontoPercentual: atual.descontoPercentual ?? enriched.descontoPercentual,
          createdAt: atual.createdAt ?? enriched.createdAt,
          gastoEmpreita: atual.gastoEmpreita ?? enriched.gastoEmpreita,
        };
      }
      return enriched;
    });
    const nextIndex: OrcamentoIndex = {
      ...latest,
      orcamentos: orcamentosMesclados,
      listaFinVersion: LISTA_FIN_VERSION
    };
    try {
      await this.writeIndex(centroCustoId, nextIndex);
    } catch {
      /* leitura ok mesmo se persistir falhar */
    }
    return nextIndex;
  }

  /** Executa `fn` com exclusividade sobre o índice deste centro de custo (leitura + gravação juntas). */
  private async comTravaIndice<T>(centroCustoId: string, fn: () => Promise<T>): Promise<T> {
    const anterior = indiceFilaCompartilhada.get(centroCustoId) ?? Promise.resolve();
    const atual = anterior.catch(() => undefined).then(fn);
    indiceFilaCompartilhada.set(centroCustoId, atual);
    try {
      return await atual;
    } finally {
      if (indiceFilaCompartilhada.get(centroCustoId) === atual) indiceFilaCompartilhada.delete(centroCustoId);
    }
  }

  private async writeIndex(centroCustoId: string, index: OrcamentoIndex): Promise<void> {
    const body = JSON.stringify(index);
    if (this.useLocal || !this.s3) {
      const dir = this.localDir(centroCustoId);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.localIndexPath(centroCustoId), body, 'utf-8');
      return;
    }
    await this.sendS3(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: this.getIndexKey(centroCustoId),
        Body: body,
        ContentType: 'application/json'
      })
    );
  }

  private async writeOrcamentoFileRaw(
    centroCustoId: string,
    orcamentoId: string,
    data: OrcamentoData | Record<string, unknown>
  ): Promise<void> {
    const body = JSON.stringify(data);
    if (this.useLocal || !this.s3) {
      const dir = this.localDir(centroCustoId);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.localOrcamentoPath(centroCustoId, orcamentoId), body, 'utf-8');
      return;
    }
    await this.sendS3(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: this.getOrcamentoDataKey(centroCustoId, orcamentoId),
        Body: body,
        ContentType: 'application/json',
      })
    );
  }

  private isOrcamentoCongelado(
    indexEntry: OrcamentoIndexEntry | undefined,
    file: Partial<OrcamentoData> | null | undefined
  ): boolean {
    if (indexEntry?.congelado === true) return true;
    const meta = (file?.sessaoOrcamento as { meta?: Record<string, unknown> } | undefined)?.meta;
    return meta?.congelado === true;
  }

  /** Lê arquivo JSON do orçamento (sem merge com serviços do contrato). */
  async readOrcamentoFile(centroCustoId: string, orcamentoId: string): Promise<OrcamentoData | null> {
    if (!isUuid(orcamentoId)) return null;
    await this.migrateLegacyIfNeeded(centroCustoId);
    try {
      if (this.useLocal || !this.s3) {
        const p = this.localOrcamentoPath(centroCustoId, orcamentoId);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf-8')) as OrcamentoData;
      }
      const result = await this.sendS3(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: this.getOrcamentoDataKey(centroCustoId, orcamentoId)
        })
      );
      if (!result.Body) return null;
      const body = await s3BodyToString(result.Body);
      return JSON.parse(body) as OrcamentoData;
    } catch (err: unknown) {
      if (isS3NoSuchKey(err)) return null;
      if (this.useLocal) return null;
      throw err;
    }
  }

  async readServicosPadraoFile(centroCustoId: string): Promise<ServicosPadraoData | null> {
    try {
      if (this.useLocal || !this.s3) {
        const p = this.localServicosPadraoPath(centroCustoId);
        if (!fs.existsSync(p)) return null;
        return JSON.parse(fs.readFileSync(p, 'utf-8')) as ServicosPadraoData;
      }
      const result = await this.sendS3(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: this.getServicosPadraoKey(centroCustoId)
        })
      );
      if (!result.Body) return null;
      const body = await s3BodyToString(result.Body);
      return JSON.parse(body) as ServicosPadraoData;
    } catch (err: unknown) {
      if (isS3NoSuchKey(err)) return null;
      if (this.useLocal) return null;
      throw err;
    }
  }

  /**
   * Se existir orçamento antigo com serviços só no arquivo por ID, copia para servicos-padrao.json uma vez.
   */
  async migrateServicosPadraoFromOrcamentosIfNeeded(centroCustoId: string): Promise<void> {
    const existing = await this.readServicosPadraoFile(centroCustoId);
    const hasPadrao =
      existing &&
      Array.isArray(existing.servicos) &&
      existing.servicos.length > 0;
    if (hasPadrao) return;

    const index = await this.getIndex(centroCustoId);
    for (const o of index.orcamentos) {
      const raw = await this.readOrcamentoFile(centroCustoId, o.id);
      if (!raw) continue;
      const servicos = raw.servicos;
      if (Array.isArray(servicos) && servicos.length > 0) {
        await this.saveServicosPadrao(centroCustoId, {
          servicos,
          imports: Array.isArray(raw.imports) ? raw.imports : []
        });
        return;
      }
    }
  }

  async saveServicosPadrao(centroCustoId: string, data: ServicosPadraoData): Promise<void> {
    const servicos = Array.isArray(data.servicos) ? data.servicos : [];
    const imports = Array.isArray(data.imports) ? data.imports : [];
    const shouldDelete = servicos.length === 0 && imports.length === 0;

    if (shouldDelete) {
      if (this.useLocal || !this.s3) {
        const p = this.localServicosPadraoPath(centroCustoId);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } else {
        await this.sendS3(
          new DeleteObjectCommand({
            Bucket: this.bucketName,
            Key: this.getServicosPadraoKey(centroCustoId)
          })
        );
      }
      this.invalidatePadraoCache(centroCustoId);
      this.invalidateOrcamentoCache(centroCustoId);
      return;
    }

    const body = JSON.stringify({
      servicos,
      imports
    });
    if (this.useLocal || !this.s3) {
      const dir = this.localDir(centroCustoId);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(this.localServicosPadraoPath(centroCustoId), body, 'utf-8');
    } else {
      await this.sendS3(
        new PutObjectCommand({
          Bucket: this.bucketName,
          Key: this.getServicosPadraoKey(centroCustoId),
          Body: body,
          ContentType: 'application/json'
        })
      );
    }
    this.invalidatePadraoCache(centroCustoId);
    this.invalidateOrcamentoCache(centroCustoId);
  }

  private detailCacheKey(centroCustoId: string, orcamentoId: string): string {
    return `${centroCustoId}::${orcamentoId}`;
  }

  private invalidatePadraoCache(centroCustoId: string): void {
    this.padraoCache.delete(centroCustoId);
  }

  private invalidateOrcamentoCache(centroCustoId: string, orcamentoId?: string): void {
    if (orcamentoId) {
      this.orcamentoDetailCache.delete(this.detailCacheKey(centroCustoId, orcamentoId));
      return;
    }
    const prefix = `${centroCustoId}::`;
    for (const key of this.orcamentoDetailCache.keys()) {
      if (key.startsWith(prefix)) this.orcamentoDetailCache.delete(key);
    }
  }

  private async fetchOrcamentoDirect(
    centroCustoId: string,
    orcamentoId: string
  ): Promise<OrcamentoData | null> {
    const raw = await this.readOrcamentoFile(centroCustoId, orcamentoId);
    if (!raw) return null;
    const rawObj = raw as unknown as Record<string, unknown>;
    const docTemServicos = Object.prototype.hasOwnProperty.call(rawObj, 'servicos');
    // Documento importado já traz a árvore — não espera o catálogo do contrato (outro GET no S3).
    if (docTemServicos && Array.isArray(rawObj.servicos)) {
      return {
        servicos: rawObj.servicos,
        imports: Array.isArray(rawObj.imports) ? rawObj.imports : [],
        composicoes: [],
        sessaoOrcamento: raw.sessaoOrcamento,
        revisao: typeof raw.revisao === 'number' ? raw.revisao : 0,
        ultimaAlteracao: raw.ultimaAlteracao
      };
    }
    const padrao = await this.getServicosPadrao(centroCustoId);
    return {
      servicos: padrao.servicos,
      imports: padrao.imports,
      composicoes: [],
      sessaoOrcamento: raw.sessaoOrcamento,
      revisao: typeof raw.revisao === 'number' ? raw.revisao : 0,
      ultimaAlteracao: raw.ultimaAlteracao
    };
  }

  private async fetchServicosPadraoDirect(centroCustoId: string): Promise<ServicosPadraoData> {
    await this.migrateLegacyIfNeeded(centroCustoId);
    await this.migrateServicosPadraoFromOrcamentosIfNeeded(centroCustoId);
    const f = await this.readServicosPadraoFile(centroCustoId);
    return {
      servicos: Array.isArray(f?.servicos) ? f!.servicos : [],
      imports: Array.isArray(f?.imports) ? f!.imports : []
    };
  }

  /** Serviços padrão do contrato (compartilhado entre todos os orçamentos). */
  async getServicosPadrao(centroCustoId: string): Promise<ServicosPadraoData> {
    const cached = this.padraoCache.get(centroCustoId);
    if (cached) {
      const age = Date.now() - cached.fetchedAt;
      if (age <= OrcamentoService.DETAIL_STALE_MS) {
        if (age > OrcamentoService.DETAIL_FRESH_MS && !cached.refreshing) {
          cached.refreshing = true;
          this.fetchServicosPadraoDirect(centroCustoId)
            .then((data) => {
              this.padraoCache.set(centroCustoId, {
                data,
                fetchedAt: Date.now(),
                refreshing: false
              });
            })
            .catch(() => {
              cached.refreshing = false;
            });
        }
        return cached.data;
      }
    }

    let data: ServicosPadraoData;
    try {
      data = await this.fetchServicosPadraoDirect(centroCustoId);
    } catch (err) {
      if (cached && isTransientNetworkError(err)) {
        console.warn('[orcamento] S3 indisponível; servindo serviços padrão em cache de', centroCustoId);
        return cached.data;
      }
      throw err;
    }
    this.padraoCache.set(centroCustoId, {
      data,
      fetchedAt: Date.now(),
      refreshing: false
    });
    return data;
  }

  /**
   * Resposta da API: serviços/imports do contrato + sessão só deste orçamento.
   * Árvore `servicos` editada na montagem fica no arquivo do orçamento; `servicos-padrao` é só o catálogo (import).
   */
  async getOrcamento(centroCustoId: string, orcamentoId: string): Promise<OrcamentoData | null> {
    if (!isUuid(orcamentoId)) return null;
    const cacheKey = this.detailCacheKey(centroCustoId, orcamentoId);
    const cached = this.orcamentoDetailCache.get(cacheKey);

    if (cached) {
      const age = Date.now() - cached.fetchedAt;
      if (age <= OrcamentoService.DETAIL_STALE_MS) {
        if (age > OrcamentoService.DETAIL_FRESH_MS && !cached.refreshing) {
          cached.refreshing = true;
          this.fetchOrcamentoDirect(centroCustoId, orcamentoId)
            .then((data) => {
              if (!data) {
                cached.refreshing = false;
                return;
              }
              this.orcamentoDetailCache.set(cacheKey, {
                data,
                fetchedAt: Date.now(),
                refreshing: false
              });
            })
            .catch(() => {
              cached.refreshing = false;
            });
        }
        return cached.data;
      }
    }

    let data: OrcamentoData | null;
    try {
      data = await this.fetchOrcamentoDirect(centroCustoId, orcamentoId);
    } catch (err) {
      // Rede fora do ar por instantes: devolve a última cópia conhecida em vez de erro 500.
      if (cached && isTransientNetworkError(err)) {
        console.warn('[orcamento] S3 indisponível; servindo cópia em cache de', orcamentoId);
        return cached.data;
      }
      throw err;
    }
    if (data) {
      this.orcamentoDetailCache.set(cacheKey, {
        data,
        fetchedAt: Date.now(),
        refreshing: false
      });
    }
    return data;
  }

  /**
   * Mescla sessão e/ou árvore de serviços no JSON do orçamento sem apagar o que não veio no patch.
   */
  /**
   * Fila de gravações por orçamento: duas pessoas salvando juntas não se atropelam.
   * Compartilhada entre as instâncias do serviço (a FD também troca o status do orçamento).
   */
  private readonly gravacaoFila = gravacaoFilaCompartilhada;

  /**
   * Salva com checagem de revisão: se `baseRevisao` não bate com a atual, outra pessoa salvou antes
   * e nada é gravado (devolve `conflito`). Sem `baseRevisao` (ou com `force`) grava direto.
   */
  async salvarOrcamentoComRevisao(
    centroCustoId: string,
    orcamentoId: string,
    patch: { sessaoOrcamento?: unknown; servicos?: unknown[] },
    opts: {
      baseRevisao?: number;
      force?: boolean;
      autor?: { id: string; nome: string };
      /** Chamado assim que o arquivo novo foi gravado (antes das demais atualizações do índice). */
      aoGravarArquivo?: (revisao: number) => void;
      /** Gravação da tela: respeita a trava do orçamento/FD (conteúdo protegido não muda). */
      respeitarTrava?: boolean;
      /** Quem só acessa Cronogramas: grava o cronograma e mantém todo o resto. */
      somenteCronograma?: boolean;
      /** Cotação Empreita finalizada: só gestor do contrato / administrador altera (false = preserva a gravada). */
      podeEditarCotacaoFinalizada?: boolean;
      /** Trancado: OS definitiva só muda por administrador / gestor do contrato. */
      podeEditarOsDefinitiva?: boolean;
    } = {}
  ): Promise<
    | { ok: true; revisao: number }
    | { ok: false; conflito: true; revisaoAtual: number; ultimaAlteracao?: OrcamentoData['ultimaAlteracao'] }
  > {
    const chave = `${centroCustoId}:${orcamentoId}`;
    const anterior = this.gravacaoFila.get(chave) ?? Promise.resolve();
    const atual = anterior
      .catch(() => undefined)
      .then(async () => {
        const arquivo = await this.readOrcamentoFile(centroCustoId, orcamentoId);
        const revisaoAtual = typeof arquivo?.revisao === 'number' ? arquivo.revisao : 0;
        if (
          typeof opts.baseRevisao === 'number' &&
          !opts.force &&
          opts.baseRevisao !== revisaoAtual
        ) {
          return {
            ok: false as const,
            conflito: true as const,
            revisaoAtual,
            ultimaAlteracao: arquivo?.ultimaAlteracao,
          };
        }
        let patchFinal = patch;
        if (opts.somenteCronograma) {
          const atualSessao = (arquivo?.sessaoOrcamento ?? {}) as Record<string, unknown>;
          const cronograma = (patch.sessaoOrcamento as Record<string, unknown> | undefined)?.cronograma;
          patchFinal = {
            sessaoOrcamento: cronograma === undefined ? atualSessao : { ...atualSessao, cronograma },
          };
        }
        if (opts.respeitarTrava) {
          const gravado = { sessaoOrcamento: arquivo?.sessaoOrcamento };
          patchFinal = orcamentoTrancado(statusDaSessao(gravado.sessaoOrcamento))
            ? preservarConteudoTrancado(gravado, patchFinal, { podeEditarOsDefinitiva: opts.podeEditarOsDefinitiva === true })
            : impedirTrancarPelaTela(gravado, patchFinal);
          patchFinal = preservarCotacaoEmpreitaFinalizada(
            gravado.sessaoOrcamento,
            patchFinal,
            opts.podeEditarCotacaoFinalizada === true
          );
        }
        const { revisao } = await this.mergeOrcamentoArquivo(
          centroCustoId,
          orcamentoId,
          patchFinal,
          opts.autor,
          { existing: arquivo ?? undefined, aoGravarArquivo: opts.aoGravarArquivo }
        );
        return { ok: true as const, revisao };
      });
    this.gravacaoFila.set(chave, atual);
    try {
      return await atual;
    } finally {
      if (this.gravacaoFila.get(chave) === atual) this.gravacaoFila.delete(chave);
    }
  }

  async mergeOrcamentoArquivo(
    centroCustoId: string,
    orcamentoId: string,
    patch: { sessaoOrcamento?: unknown; servicos?: unknown[] },
    autor?: { id: string; nome: string },
    extra?: { existing?: Partial<OrcamentoData>; aoGravarArquivo?: (revisao: number) => void }
  ): Promise<{ revisao: number }> {
    if (!isUuid(orcamentoId)) throw new Error('ID de orçamento inválido');
    const index = await this.getIndex(centroCustoId);
    const indexEntry = index.orcamentos.find(o => o.id === orcamentoId);
    if (!indexEntry) throw new Error('Orçamento não encontrado no índice');

    const existing: Partial<OrcamentoData> =
      extra?.existing ?? (await this.readOrcamentoFile(centroCustoId, orcamentoId)) ?? {};
    const indexNorm = normalizeOrcamentoVersionFields(indexEntry);
    if (this.isOrcamentoCongelado(indexNorm, existing)) {
      throw new Error('Orçamento congelado: crie uma nova versão para editar');
    }
    let nextSessao =
      patch.sessaoOrcamento !== undefined ? patch.sessaoOrcamento : existing.sessaoOrcamento;
    const nextServicos = patch.servicos !== undefined ? patch.servicos : existing.servicos;

    // Garante que família/versão não se percam se o cliente omitir os campos na meta.
    if (nextSessao && typeof nextSessao === 'object' && !Array.isArray(nextSessao)) {
      const sessaoObj = { ...(nextSessao as Record<string, unknown>) };
      const metaObj =
        sessaoObj.meta && typeof sessaoObj.meta === 'object' && !Array.isArray(sessaoObj.meta)
          ? { ...(sessaoObj.meta as Record<string, unknown>) }
          : {};
      metaObj.familiaId = indexNorm.familiaId;
      metaObj.versao = indexNorm.versao;
      metaObj.congelado = false;
      if (indexNorm.origemVersaoId) metaObj.origemVersaoId = indexNorm.origemVersaoId;
      sessaoObj.meta = metaObj;
      nextSessao = sessaoObj;
    }

    const payload: Record<string, unknown> = {};
    if (nextSessao !== undefined) payload.sessaoOrcamento = nextSessao;
    if (nextServicos !== undefined) payload.servicos = nextServicos;
    const revisao = (typeof existing.revisao === 'number' ? existing.revisao : 0) + 1;
    payload.revisao = revisao;
    payload.ultimaAlteracao = {
      userId: autor?.id ?? existing.ultimaAlteracao?.userId ?? '',
      userName: autor?.nome ?? existing.ultimaAlteracao?.userName ?? '',
      em: new Date().toISOString(),
    };

    await this.writeOrcamentoFileRaw(centroCustoId, orcamentoId, payload);
    // O arquivo novo já vale para quem ler: libera o cache e avisa os outros antes de mexer no índice.
    this.invalidateOrcamentoCache(centroCustoId, orcamentoId);
    extra?.aoGravarArquivo?.(revisao);
    const updatedAt = new Date().toISOString();
    const meta = (nextSessao as { meta?: Record<string, unknown> } | undefined)?.meta;
    await this.comTravaIndice(centroCustoId, async () => {
    const latestIndex = (await this.readIndexRaw(centroCustoId)) ?? index;
    const statusFromMeta = (() => {
      const s = meta?.statusAprovacao;
      return typeof s === 'string' && s.trim() ? s.trim() : undefined;
    })();
    const fdPctFromMeta = (() => {
      const n = Number(meta?.fichaDemandaPct);
      return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : undefined;
    })();
    const finFromMeta = extractListaFinanceiroFromMeta(
      meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : undefined
    );
    const osPastaFromMeta = extractOsPastaFromMeta(
      meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : undefined
    );
    const cronoFromMeta = extractCronogramaResumoFromMeta(
      meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : undefined
    );
    const next: OrcamentoIndex = {
      ultimoOrcamentoId: orcamentoId,
      ...(typeof latestIndex.listaFinVersion === 'number'
        ? { listaFinVersion: latestIndex.listaFinVersion }
        : {}),
      orcamentos: latestIndex.orcamentos.map(o =>
        o.id === orcamentoId
          ? {
              ...o,
              updatedAt,
              ...(statusFromMeta !== undefined ? { statusAprovacao: statusFromMeta } : {}),
              ...(fdPctFromMeta !== undefined ? { fichaDemandaPct: fdPctFromMeta } : {}),
              ...(finFromMeta.bdiPercentual !== undefined
                ? { bdiPercentual: finFromMeta.bdiPercentual }
                : {}),
              ...(finFromMeta.totalComBdi !== undefined ? { totalComBdi: finFromMeta.totalComBdi } : {}),
              osCodigo: osPastaFromMeta.osCodigo,
              numeroPasta: osPastaFromMeta.numeroPasta,
              osTemporaria: osPastaFromMeta.osTemporaria,
              obra: osPastaFromMeta.obra,
              ...extractUnidadeLocalFromMeta(
                meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : undefined
              ),
              gastoEmpreita: gastoComEmpreita(nextSessao),
              encargos: extractEncargosFromMeta(
                meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : undefined
              ),
              descontoPercentual:
                parseBdiPercentualPoints(
                  meta && typeof meta === 'object' ? (meta as Record<string, unknown>).descontoPercentual : undefined
                ) ?? 0,
              ...(cronoFromMeta.cronogramaProgressoFisico !== undefined
                ? {
                    cronogramaProgressoFisico: cronoFromMeta.cronogramaProgressoFisico,
                    cronogramaConcluido: cronoFromMeta.cronogramaConcluido,
                    cronogramaTotalEtapas: cronoFromMeta.cronogramaTotalEtapas,
                    cronogramaAtrasado: cronoFromMeta.cronogramaAtrasado
                  }
                : {})
            }
          : o
      )
    };
    await this.writeIndex(centroCustoId, next);
    });
    this.invalidateOrcamentoCache(centroCustoId, orcamentoId);
    return { revisao };
  }

  async saveOrcamentoSessao(centroCustoId: string, orcamentoId: string, sessaoOrcamento: unknown): Promise<void> {
    await this.mergeOrcamentoArquivo(centroCustoId, orcamentoId, { sessaoOrcamento });
  }

  /** Atualiza só o status de aprovação na meta da sessão (ex.: retorno de FD). */
  async updateStatusAprovacao(
    centroCustoId: string,
    orcamentoId: string,
    statusAprovacao: string,
    fichaDemandaApprovalId?: string,
    /** Registra no histórico de movimentos do orçamento (ex.: trancamento / destrancamento). */
    movimento?: { tipo: string; usuario: string }
  ): Promise<void> {
    if (!isUuid(orcamentoId)) throw new Error('ID de orçamento inválido');
    // Mesma fila das gravações da tela: uma gravação em andamento não desfaz a troca de status.
    const chave = `${centroCustoId}:${orcamentoId}`;
    const anterior = this.gravacaoFila.get(chave) ?? Promise.resolve();
    const atual = anterior
      .catch(() => undefined)
      .then(() =>
        this.gravarStatusAprovacao(centroCustoId, orcamentoId, statusAprovacao, fichaDemandaApprovalId, movimento)
      );
    this.gravacaoFila.set(chave, atual);
    try {
      await atual;
    } finally {
      if (this.gravacaoFila.get(chave) === atual) this.gravacaoFila.delete(chave);
    }
  }

  private async gravarStatusAprovacao(
    centroCustoId: string,
    orcamentoId: string,
    statusAprovacao: string,
    fichaDemandaApprovalId?: string,
    movimento?: { tipo: string; usuario: string }
  ): Promise<void> {
    const existing: Partial<OrcamentoData> =
      (await this.readOrcamentoFile(centroCustoId, orcamentoId)) ?? {};
    const sessaoRaw =
      existing.sessaoOrcamento && typeof existing.sessaoOrcamento === 'object'
        ? (existing.sessaoOrcamento as Record<string, unknown>)
        : {};
    const metaRaw =
      sessaoRaw.meta && typeof sessaoRaw.meta === 'object' && !Array.isArray(sessaoRaw.meta)
        ? (sessaoRaw.meta as Record<string, unknown>)
        : {};
    await this.mergeOrcamentoArquivo(centroCustoId, orcamentoId, {
      sessaoOrcamento: {
        ...sessaoRaw,
        meta: {
          ...metaRaw,
          statusAprovacao,
          ...(fichaDemandaApprovalId ? { fichaDemandaApprovalId } : {}),
          ...(movimento
            ? {
                historicoMovimentos: [
                  ...(Array.isArray(metaRaw.historicoMovimentos) ? metaRaw.historicoMovimentos : []),
                  { tipo: movimento.tipo, em: new Date().toISOString(), usuario: movimento.usuario || 'Usuário' },
                ],
              }
            : {}),
        },
      },
    });
  }

  /**
   * OS vinculada ao orçamento pela tela da OS: grava OS e pasta na revisão mais recente do orçamento.
   * Só quando o orçamento ainda não tem OS ou tem a temporária — OS definitiva nunca é trocada daqui.
   * Devolve o que fez, para log.
   */
  async gravarOsVinculada(
    centroCustoId: string,
    orcamentoId: string,
    os: { osCodigo: string; numeroPasta: string; pleitoId: string; contractId: string }
  ): Promise<'gravada' | 'ja-tinha' | 'sem-os' | 'nao-encontrado'> {
    const osCodigo = os.osCodigo.trim();
    const numeroPasta = os.numeroPasta.trim();
    if (!osCodigo) return 'sem-os';
    if (!isUuid(orcamentoId)) return 'nao-encontrado';
    const index = await this.getIndex(centroCustoId);
    const escolhido = index.orcamentos.find((o) => o.id === orcamentoId);
    if (!escolhido) return 'nao-encontrado';
    // Revisão mais recente da mesma família (as anteriores ficam congeladas).
    const familia = normalizeOrcamentoVersionFields(escolhido).familiaId;
    const alvo = index.orcamentos
      .map((o) => normalizeOrcamentoVersionFields(o))
      .filter((o) => o.familiaId === familia && !o.congelado)
      .sort((a, b) => (b.versao ?? 1) - (a.versao ?? 1))[0];
    if (!alvo) return 'nao-encontrado';

    const chave = `${centroCustoId}:${alvo.id}`;
    const anterior = this.gravacaoFila.get(chave) ?? Promise.resolve();
    const atual = anterior
      .catch(() => undefined)
      .then(async (): Promise<'gravada' | 'ja-tinha'> => {
        const existing: Partial<OrcamentoData> = (await this.readOrcamentoFile(centroCustoId, alvo.id)) ?? {};
        if (this.isOrcamentoCongelado(alvo, existing)) return 'ja-tinha';
        const sessaoRaw =
          existing.sessaoOrcamento && typeof existing.sessaoOrcamento === 'object'
            ? (existing.sessaoOrcamento as Record<string, unknown>)
            : {};
        const metaRaw =
          sessaoRaw.meta && typeof sessaoRaw.meta === 'object' && !Array.isArray(sessaoRaw.meta)
            ? (sessaoRaw.meta as Record<string, unknown>)
            : {};
        const atualOs = extractOsPastaFromMeta(metaRaw);
        const temDefinitiva = !!atualOs.osCodigo && !atualOs.osTemporaria;
        if (temDefinitiva) return 'ja-tinha';
        await this.mergeOrcamentoArquivo(centroCustoId, alvo.id, {
          sessaoOrcamento: {
            ...sessaoRaw,
            meta: {
              ...metaRaw,
              osCodigo,
              numeroPasta,
              // Mesmo formato da tela do orçamento (composeOsNumeroPasta).
              osNumeroPasta: osCodigo && numeroPasta ? `${osCodigo} - Nº${numeroPasta}` : osCodigo,
              osTemporaria: false,
              linkedPleitoId: os.pleitoId,
              linkedContractId: os.contractId,
            },
          },
        });
        return 'gravada';
      });
    this.gravacaoFila.set(chave, atual);
    try {
      return await atual;
    } finally {
      if (this.gravacaoFila.get(chave) === atual) this.gravacaoFila.delete(chave);
    }
  }

  /** Grava serviços do contrato + sessão do orçamento (compat com clientes que enviam o payload completo). */
  async saveOrcamento(centroCustoId: string, orcamentoId: string, data: OrcamentoData): Promise<void> {
    if (!isUuid(orcamentoId)) throw new Error('ID de orçamento inválido');
    const index = await this.getIndex(centroCustoId);
    const exists = index.orcamentos.some(o => o.id === orcamentoId);
    if (!exists) throw new Error('Orçamento não encontrado no índice');
    await this.mergeOrcamentoArquivo(centroCustoId, orcamentoId, {
      sessaoOrcamento: data.sessaoOrcamento,
      servicos: Array.isArray(data.servicos) ? data.servicos : undefined
    });
    const imports = Array.isArray(data.imports) ? data.imports : [];
    if (imports.length > 0 && this.hasOrcamentoPerfeitoImport(imports)) {
      const current = await this.getServicosPadrao(centroCustoId);
      await this.saveServicosPadrao(centroCustoId, {
        servicos: current.servicos,
        imports
      });
    }
  }

  /**
   * ID mostrado nas listas: uma sequência só para todos os centros de custo, pela ordem de criação
   * (o mais antigo é o 1). A revisão mantém o número da família. Chave: `centroCustoId::familiaId`.
   */
  async numeracaoGeral(centroCustoIds: string[]): Promise<Record<string, number>> {
    const run = this.travaDaNumeracao.then(
      () => this.numeracaoGeralSemTrava(centroCustoIds),
      () => this.numeracaoGeralSemTrava(centroCustoIds)
    );
    this.travaDaNumeracao = run.catch(() => undefined);
    return run;
  }

  private travaDaNumeracao: Promise<unknown> = Promise.resolve();

  private async lerNumeracaoGravada(): Promise<{ proximo: number; numeros: Record<string, number> } | null> {
    try {
      let body: string;
      if (this.useLocal || !this.s3) {
        const filePath = path.join(this.localBasePath, 'numeracao-geral', 'data.json');
        if (!fs.existsSync(filePath)) return null;
        body = fs.readFileSync(filePath, 'utf-8');
      } else {
        const result = await this.sendS3(
          new GetObjectCommand({ Bucket: this.bucketName, Key: 'orcamentos/numeracao-geral/data.json' })
        );
        if (!result.Body) return null;
        body = await s3BodyToString(result.Body);
      }
      const dados = JSON.parse(body) as { proximo?: number; numeros?: Record<string, number> };
      if (!dados || typeof dados.numeros !== 'object' || !Number.isFinite(dados.proximo)) return null;
      return { proximo: Number(dados.proximo), numeros: dados.numeros as Record<string, number> };
    } catch (err: unknown) {
      if (isS3NoSuchKey(err)) return null;
      // Falha de leitura não pode virar «arquivo não existe»: renumeraria tudo.
      throw err;
    }
  }

  private async gravarNumeracao(dados: { proximo: number; numeros: Record<string, number> }): Promise<void> {
    const body = JSON.stringify(dados);
    if (this.useLocal || !this.s3) {
      const dir = path.join(this.localBasePath, 'numeracao-geral');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'data.json'), body, 'utf-8');
      return;
    }
    await this.sendS3(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: 'orcamentos/numeracao-geral/data.json',
        Body: body,
        ContentType: 'application/json'
      })
    );
  }

  private async numeracaoGeralSemTrava(centroCustoIds: string[]): Promise<Record<string, number>> {
    const criacao = new Map<string, number>();
    for (let i = 0; i < centroCustoIds.length; i += 10) {
      await Promise.all(
        centroCustoIds.slice(i, i + 10).map(async (centroCustoId) => {
          const index = await this.readIndexRaw(centroCustoId);
          for (const o of index?.orcamentos ?? []) {
            const chave = `${centroCustoId}::${(o.familiaId || '').trim() || o.id}`;
            const lido = new Date(o.createdAt || o.updatedAt || '').getTime();
            const time = Number.isNaN(lido) ? Number.MAX_SAFE_INTEGER : lido;
            const atual = criacao.get(chave);
            if (atual === undefined || time < atual) criacao.set(chave, time);
          }
        })
      );
    }
    // O número fica gravado e nunca é reaproveitado: apagar um orçamento não muda o ID dos outros.
    const gravada = (await this.lerNumeracaoGravada()) ?? { proximo: 1, numeros: {} };
    const novas = Array.from(criacao.entries())
      .filter(([chave]) => gravada.numeros[chave] === undefined)
      .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));
    if (novas.length > 0) {
      for (const [chave] of novas) gravada.numeros[chave] = gravada.proximo++;
      await this.gravarNumeracao(gravada);
    }
    const resultado: Record<string, number> = {};
    for (const chave of criacao.keys()) resultado[chave] = gravada.numeros[chave];
    return resultado;
  }

  async createOrcamento(
    centroCustoId: string,
    nome?: string,
    contratoId?: string,
    criadoPorNome?: string
  ): Promise<OrcamentoIndexEntry> {
    await this.migrateLegacyIfNeeded(centroCustoId);
    const id = randomUUID();
    const index = await this.getIndex(centroCustoId);
    const n = (nome && nome.trim()) || `Orçamento ${index.orcamentos.length + 1}`;
    const updatedAt = new Date().toISOString();
    const entry = normalizeOrcamentoVersionFields({
      id,
      nome: n,
      updatedAt,
      createdAt: updatedAt,
      familiaId: id,
      versao: 1,
      congelado: false,
      statusAprovacao: 'rascunho',
      ...(contratoId ? { contratoId } : {}),
      ...(criadoPorNome ? { criadoPorNome } : {}),
    });
    await this.writeOrcamentoFileRaw(centroCustoId, id, {
      sessaoOrcamento: {
        meta: {
          familiaId: id,
          versao: 1,
          congelado: false,
          revisaoCount: 1,
          statusAprovacao: 'rascunho',
        },
      },
    });
    await this.comTravaIndice(centroCustoId, async () => {
      const indiceAtual = (await this.readIndexRaw(centroCustoId)) ?? index;
      await this.writeIndex(centroCustoId, {
        ultimoOrcamentoId: id,
        orcamentos: [entry, ...indiceAtual.orcamentos.map(normalizeOrcamentoVersionFields)],
        ...(typeof indiceAtual.listaFinVersion === 'number'
          ? { listaFinVersion: indiceAtual.listaFinVersion }
          : {}),
      });
    });
    return entry;
  }

  /**
   * Congela a versão atual e cria uma cópia editável (V+1) na mesma família.
   */
  async createVersao(centroCustoId: string, orcamentoId: string): Promise<OrcamentoIndexEntry> {
    if (!isUuid(orcamentoId)) throw new Error('ID de orçamento inválido');
    // Mesma fila das gravações da tela: um salvamento em andamento termina antes de a revisão ser clonada
    // (senão a revisão nova saía sem as últimas alterações) e nenhum salvamento entra no meio do congelamento.
    const chave = `${centroCustoId}:${orcamentoId}`;
    const anterior = this.gravacaoFila.get(chave) ?? Promise.resolve();
    const atual = anterior.catch(() => undefined).then(() => this.criarVersaoSerializada(centroCustoId, orcamentoId));
    this.gravacaoFila.set(chave, atual);
    try {
      return await atual;
    } finally {
      if (this.gravacaoFila.get(chave) === atual) this.gravacaoFila.delete(chave);
    }
  }

  private async criarVersaoSerializada(centroCustoId: string, orcamentoId: string): Promise<OrcamentoIndexEntry> {
    const index = await this.getIndex(centroCustoId);
    const origem = index.orcamentos.find((o) => o.id === orcamentoId);
    if (!origem) throw new Error('Orçamento não encontrado');

    const origemNorm = normalizeOrcamentoVersionFields(origem);
    if (origemNorm.congelado) {
      throw new Error('Esta versão já está congelada. Abra a versão atual da família para criar outra.');
    }

    const familiaId = origemNorm.familiaId || origemNorm.id;
    const irmaos = index.orcamentos
      .map(normalizeOrcamentoVersionFields)
      .filter((o) => (o.familiaId || o.id) === familiaId);
    const maxVersao = irmaos.reduce((m, o) => Math.max(m, o.versao ?? 1), 1);
    if ((origemNorm.versao ?? 1) < maxVersao) {
      throw new Error('Só é possível versionar a versão atual (mais recente) da família.');
    }

    const arquivoOrigem = await this.readOrcamentoFile(centroCustoId, orcamentoId);
    if (orcamentoTrancado(statusDaSessao(arquivoOrigem?.sessaoOrcamento))) {
      throw new Error('Orçamento trancado: peça para destrancar antes de criar uma nova revisão.');
    }
    const sourceFile = arquivoOrigem ?? {
      servicos: [],
      composicoes: [],
      imports: [],
    };
    const sourceSessao =
      sourceFile.sessaoOrcamento && typeof sourceFile.sessaoOrcamento === 'object'
        ? ({ ...(sourceFile.sessaoOrcamento as Record<string, unknown>) } as Record<string, unknown>)
        : {};
    const sourceMeta =
      sourceSessao.meta && typeof sourceSessao.meta === 'object' && !Array.isArray(sourceSessao.meta)
        ? ({ ...(sourceSessao.meta as Record<string, unknown>) } as Record<string, unknown>)
        : {};

    const statusOrigem =
      typeof sourceMeta.statusAprovacao === 'string' ? sourceMeta.statusAprovacao.trim() : '';
    const statusNova = statusOrigem === 'em_correcao' ? 'em_correcao' : 'rascunho';
    const novaVersao = maxVersao + 1;
    const newId = randomUUID();
    const updatedAt = new Date().toISOString();

    // Congela origem (arquivo + índice)
    const origemSessaoCongelada = {
      ...sourceSessao,
      meta: {
        ...sourceMeta,
        familiaId,
        versao: origemNorm.versao ?? 1,
        congelado: true,
        origemVersaoId: origemNorm.origemVersaoId,
        revisaoCount: origemNorm.versao ?? 1,
      },
    };
    await this.writeOrcamentoFileRaw(centroCustoId, orcamentoId, {
      servicos: Array.isArray(sourceFile.servicos) ? sourceFile.servicos : [],
      composicoes: Array.isArray(sourceFile.composicoes) ? sourceFile.composicoes : [],
      imports: Array.isArray(sourceFile.imports) ? sourceFile.imports : [],
      sessaoOrcamento: origemSessaoCongelada,
      // Antes a revisão e o autor eram apagados aqui. Agora a revisão avança, então quem ainda está editando
      // esta versão recebe o aviso de "alterado por outra pessoa" em vez de gravar em silêncio num arquivo congelado.
      revisao: (typeof sourceFile.revisao === 'number' ? sourceFile.revisao : 0) + 1,
      ...(sourceFile.ultimaAlteracao ? { ultimaAlteracao: sourceFile.ultimaAlteracao } : {}),
    });

    const novaSessao = {
      ...sourceSessao,
      meta: {
        ...sourceMeta,
        familiaId,
        versao: novaVersao,
        congelado: false,
        origemVersaoId: orcamentoId,
        revisaoCount: novaVersao,
        statusAprovacao: statusNova,
        fichaDemandaApprovalId: undefined,
      },
    };
    // Remove id de FD pendente de vez (undefined no spread pode persistir)
    delete (novaSessao.meta as Record<string, unknown>).fichaDemandaApprovalId;

    await this.writeOrcamentoFileRaw(centroCustoId, newId, {
      servicos: Array.isArray(sourceFile.servicos)
        ? JSON.parse(JSON.stringify(sourceFile.servicos))
        : [],
      composicoes: Array.isArray(sourceFile.composicoes)
        ? JSON.parse(JSON.stringify(sourceFile.composicoes))
        : [],
      imports: Array.isArray(sourceFile.imports)
        ? JSON.parse(JSON.stringify(sourceFile.imports))
        : [],
      sessaoOrcamento: JSON.parse(JSON.stringify(novaSessao)),
    });

    const newEntry = normalizeOrcamentoVersionFields({
      id: newId,
      nome: origemNorm.nome,
      updatedAt,
      createdAt: updatedAt,
      familiaId,
      versao: novaVersao,
      congelado: false,
      origemVersaoId: orcamentoId,
      ...(origemNorm.contratoId ? { contratoId: origemNorm.contratoId } : {}),
      ...(origemNorm.criadoPorNome ? { criadoPorNome: origemNorm.criadoPorNome } : {}),
      statusAprovacao: statusNova,
      fichaDemandaPct: origemNorm.fichaDemandaPct,
      bdiPercentual: origemNorm.bdiPercentual,
      totalComBdi: origemNorm.totalComBdi,
      osCodigo: origemNorm.osCodigo,
      numeroPasta: origemNorm.numeroPasta,
      osTemporaria: origemNorm.osTemporaria,
      obra: origemNorm.obra,
      unidade: origemNorm.unidade,
      localObra: origemNorm.localObra,
      cronogramaProgressoFisico: origemNorm.cronogramaProgressoFisico,
      cronogramaConcluido: origemNorm.cronogramaConcluido,
      cronogramaTotalEtapas: origemNorm.cronogramaTotalEtapas,
      cronogramaAtrasado: origemNorm.cronogramaAtrasado,
    });

    // Índice fresco dentro da trava: salvamentos de outros orçamentos do mesmo contrato, feitos enquanto a
    // revisão era criada, não são desfeitos, e a revisão nova não se perde do índice.
    await this.comTravaIndice(centroCustoId, async () => {
      const indiceAtual = (await this.readIndexRaw(centroCustoId)) ?? index;
      const nextOrcamentos = [
        newEntry,
        ...indiceAtual.orcamentos
          .filter((o) => o.id !== newId)
          .map((o) => {
            const n = normalizeOrcamentoVersionFields(o);
            if (n.id === orcamentoId) {
              return {
                ...n,
                congelado: true,
                familiaId,
                versao: origemNorm.versao ?? 1,
                updatedAt,
              };
            }
            return n;
          }),
      ];
      await this.writeIndex(centroCustoId, {
        ultimoOrcamentoId: newId,
        orcamentos: nextOrcamentos,
        ...(typeof indiceAtual.listaFinVersion === 'number'
          ? { listaFinVersion: indiceAtual.listaFinVersion }
          : {}),
      });
    });
    this.invalidateOrcamentoCache(centroCustoId, orcamentoId);
    this.invalidateOrcamentoCache(centroCustoId, newId);
    return newEntry;
  }

  async renameOrcamento(centroCustoId: string, orcamentoId: string, nome: string): Promise<void> {
    if (!isUuid(orcamentoId)) throw new Error('ID de orçamento inválido');
    await this.comTravaIndice(centroCustoId, async () => {
      const index = (await this.readIndexRaw(centroCustoId)) ?? (await this.getIndex(centroCustoId));
      const updatedAt = new Date().toISOString();
      const next: OrcamentoIndex = {
        ...index,
        orcamentos: index.orcamentos.map(o =>
          o.id === orcamentoId ? { ...o, nome: nome.trim() || o.nome, updatedAt } : o
        )
      };
      if (!next.orcamentos.some(o => o.id === orcamentoId)) throw new Error('Orçamento não encontrado');
      await this.writeIndex(centroCustoId, next);
    });
  }

  async deleteOrcamento(centroCustoId: string, orcamentoId: string): Promise<void> {
    if (!isUuid(orcamentoId)) throw new Error('ID de orçamento inválido');
    const index = await this.getIndex(centroCustoId);
    const filtered = index.orcamentos.filter(o => o.id !== orcamentoId);
    if (filtered.length === index.orcamentos.length) throw new Error('Orçamento não encontrado');

    if (this.useLocal || !this.s3) {
      const p = this.localOrcamentoPath(centroCustoId, orcamentoId);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } else {
      try {
        await this.sendS3(
          new DeleteObjectCommand({
            Bucket: this.bucketName,
            Key: this.getOrcamentoDataKey(centroCustoId, orcamentoId)
          })
        );
      } catch {
        /* ok */
      }
    }

    await this.comTravaIndice(centroCustoId, async () => {
      const indiceAtual = (await this.readIndexRaw(centroCustoId)) ?? index;
      const restantes = indiceAtual.orcamentos.filter(o => o.id !== orcamentoId);
      let ultimo = indiceAtual.ultimoOrcamentoId;
      if (ultimo === orcamentoId) {
        ultimo = restantes[0]?.id;
      }
      await this.writeIndex(centroCustoId, {
        ultimoOrcamentoId: ultimo,
        orcamentos: restantes,
        ...(typeof indiceAtual.listaFinVersion === 'number'
          ? { listaFinVersion: indiceAtual.listaFinVersion }
          : {}),
      });
    });
    this.invalidateOrcamentoCache(centroCustoId, orcamentoId);
  }

  /** Compat: salva no primeiro orçamento ou cria um se não houver índice (legado). */
  async saveLegacy(centroCustoId: string, data: OrcamentoData): Promise<void> {
    await this.migrateLegacyIfNeeded(centroCustoId);
    let index = await this.getIndex(centroCustoId);
    let targetId = index.ultimoOrcamentoId || index.orcamentos[0]?.id;
    if (!targetId) {
      const created = await this.createOrcamento(centroCustoId, 'Orçamento 1');
      targetId = created.id;
      index = await this.getIndex(centroCustoId);
    }
    await this.saveServicosPadrao(centroCustoId, {
      servicos: data.servicos || [],
      imports: data.imports || []
    });
    await this.saveOrcamentoSessao(centroCustoId, targetId, data.sessaoOrcamento);
  }

  /** @deprecated usar getIndex + getOrcamento */
  async save(centroCustoId: string, data: OrcamentoData): Promise<void> {
    await this.saveLegacy(centroCustoId, data);
  }

  /** @deprecated usar getIndex + getOrcamento */
  async get(centroCustoId: string): Promise<OrcamentoData | null> {
    await this.migrateLegacyIfNeeded(centroCustoId);
    const index = await this.getIndex(centroCustoId);
    const id = index.ultimoOrcamentoId || index.orcamentos[0]?.id;
    if (!id) return null;
    return this.getOrcamento(centroCustoId, id);
  }

  async getComposicoesGeral(): Promise<unknown[] | null> {
    try {
      if (this.useLocal || !this.s3) {
        const filePath = path.join(this.localBasePath, 'composicoes-geral', 'data.json');
        if (!fs.existsSync(filePath)) return null;
        const raw = fs.readFileSync(filePath, 'utf-8');
        return JSON.parse(raw) as unknown[];
      }
      const result = await this.sendS3(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: this.getComposicoesGeralKey()
        })
      );
      if (!result.Body) return null;
      const body = await s3BodyToString(result.Body);
      return JSON.parse(body) as unknown[];
    } catch (err: unknown) {
      if (isS3NoSuchKey(err)) return null;
      if (this.useLocal) return null;
      throw err;
    }
  }

  async saveComposicoesGeral(items: unknown[]): Promise<void> {
    const body = JSON.stringify(items);
    if (this.useLocal || !this.s3) {
      const dir = path.join(this.localBasePath, 'composicoes-geral');
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'data.json'), body, 'utf-8');
      return;
    }
    await this.sendS3(
      new PutObjectCommand({
        Bucket: this.bucketName,
        Key: this.getComposicoesGeralKey(),
        Body: body,
        ContentType: 'application/json'
      })
    );
  }
}
