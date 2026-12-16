import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { isS3NoSuchKey, s3BodyToString } from '../lib/awsS3Compat';
import { prisma } from '../lib/prisma';

export interface FotoItem {
  id: string;
  src: string | null;
  titulo: string;
  desc: string;
}

export interface RelatorioFotograficoData {
  campos: {
    contrato: string;
    os: string;
    unidade: string;
    tipo: string;
    solicitante: string;
    os2: string;
    lote: string;
    descricao?: string;
    /** Solicitação Emergencial (SE). */
    se?: string;
    /** Local da obra/serviço (nos relatórios de orçamento vem do orçamento). */
    local?: string;
    /** Número da pasta do orçamento. */
    pasta?: string;
    /** Fotos por linha, na tela e no PDF (1, 2 ou 3). */
    colunas?: number;
  };
  logo: string | null;
  croqui: string | null;
  localizacao: string | null;
  fotos: FotoItem[];
}

export type RelatorioCamposData = RelatorioFotograficoData['campos'];

/** Dados resumidos do relatório guardados no índice (evita abrir cada relatório para listar). */
export interface RelatorioResumo {
  os: string;
  unidade: string;
  solicitante: string;
  fotos: number;
  local?: string;
  pasta?: string;
}

export interface RelatorioIndexEntry {
  id: string;
  /** ID que aparece na lista: gravado na criação e nunca reaproveitado, mesmo se o relatório for apagado. */
  numero?: number;
  titulo: string;
  createdAt: string;
  updatedAt: string;
  resumo?: RelatorioResumo;
  /** Relatório criado junto com um orçamento (revisões compartilham o mesmo). */
  orcamentoFamiliaId?: string;
  fase?: 'RVI' | 'RVF';
  /** Quando e por quem o relatório foi marcado como finalizado (ausente = não finalizado). */
  finalizadoEm?: string;
  finalizadoPor?: string;
  /** O que o sistema preencheu, para não passar por cima do que alguém mudar. */
  automatico?: { titulo: string; os: string; unidade: string; local?: string; pasta?: string };
}

function resumoDoRelatorio(
  data: Pick<RelatorioFotograficoData, 'campos'> & { fotos?: FotoItem[] }
): RelatorioResumo {
  return {
    os: String(data.campos?.os ?? '').trim(),
    unidade: String(data.campos?.unidade ?? '').trim(),
    solicitante: String(data.campos?.solicitante ?? '').trim(),
    local: String(data.campos?.local ?? '').trim(),
    pasta: String(data.campos?.pasta ?? '').trim(),
    fotos: Array.isArray(data.fotos) ? data.fotos.filter((f) => f?.src).length : 0,
  };
}

export interface RelatorioIndex {
  relatorios: RelatorioIndexEntry[];
}

const EMPTY_DATA: RelatorioFotograficoData = {
  campos: {
    contrato: '',
    os: '',
    unidade: '',
    tipo: '',
    solicitante: '',
    os2: '',
    lote: '',
    descricao: '',
  },
  logo: null,
  croqui: null,
  localizacao: null,
  fotos: [],
};

export class RelatorioFotograficoService {
  private s3: S3Client | null;
  private bucketName: string;
  private useLocal: boolean;
  private localBasePath: string;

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
          region: process.env.AWS_REGION || 'us-east-1',
        });

    this.bucketName = process.env.AWS_S3_BUCKET || 'sistema-ponto-fotos';
    this.localBasePath = path.join(process.cwd(), 'uploads', 'relatorios-fotograficos');
  }

  private getIndexKey(contractId: string): string {
    return `relatorios-fotograficos/${contractId}/index.json`;
  }

  private getRelatorioKey(contractId: string, relatorioId: string): string {
    return `relatorios-fotograficos/${contractId}/${relatorioId}.json`;
  }

  private async readJson<T>(key: string): Promise<T | null> {
    if (this.useLocal) {
      const filePath = path.join(this.localBasePath, ...key.split('/').slice(1));
      if (!fs.existsSync(filePath)) return null;
      const content = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(content) as T;
    }
    try {
      const result = await this.s3!.send(new GetObjectCommand({ Bucket: this.bucketName, Key: key }));
      return JSON.parse(await s3BodyToString(result.Body)) as T;
    } catch (err: unknown) {
      if (isS3NoSuchKey(err)) return null;
      throw err;
    }
  }

  private async writeJson(key: string, data: unknown): Promise<void> {
    const json = JSON.stringify(data);
    if (this.useLocal) {
      const filePath = path.join(this.localBasePath, ...key.split('/').slice(1));
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, json, 'utf-8');
      return;
    }
    await this.s3!.send(
      new PutObjectCommand({ Bucket: this.bucketName, Key: key, Body: json, ContentType: 'application/json' })
    );
  }

  private async deleteKey(key: string): Promise<void> {
    if (this.useLocal) {
      const filePath = path.join(this.localBasePath, ...key.split('/').slice(1));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return;
    }
    await this.s3!.send(new DeleteObjectCommand({ Bucket: this.bucketName, Key: key }));
  }

  private travaDoContador: Promise<unknown> = Promise.resolve();

  private comContador<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.travaDoContador.then(fn, fn);
    this.travaDoContador = run.catch(() => undefined);
    return run;
  }

  /**
   * Contador único de todos os relatórios (arquivo no mesmo armazenamento dos relatórios).
   * Na primeira vez, os relatórios que já existiam recebem o número da ordem de criação.
   */
  private async lerContador(): Promise<{ proximo: number }> {
    const chave = 'relatorios-fotograficos/_contador.json';
    const atual = await this.readJson<{ proximo?: number }>(chave);
    if (atual && Number.isFinite(atual.proximo)) return { proximo: Number(atual.proximo) };

    const contratos = await prisma.contract.findMany({ select: { id: true } });
    const indices = new Map<string, RelatorioIndex>();
    const todos: Array<{ contractId: string; entry: RelatorioIndexEntry; criado: number }> = [];
    for (const c of contratos) {
      const idx = await this.getIndex(c.id);
      indices.set(c.id, idx);
      for (const entry of idx.relatorios) {
        const lido = new Date(entry.createdAt || entry.updatedAt || '').getTime();
        todos.push({ contractId: c.id, entry, criado: Number.isNaN(lido) ? Number.MAX_SAFE_INTEGER : lido });
      }
    }
    todos.sort((a, b) => a.criado - b.criado || a.entry.id.localeCompare(b.entry.id));
    let n = todos.reduce((m, t) => Math.max(m, t.entry.numero ?? 0), 0);
    const mudados = new Set<string>();
    for (const t of todos) {
      if (t.entry.numero) continue;
      t.entry.numero = ++n;
      mudados.add(t.contractId);
    }
    for (const contractId of mudados) await this.writeJson(this.getIndexKey(contractId), indices.get(contractId));
    await this.writeJson(chave, { proximo: n + 1 });
    return { proximo: n + 1 };
  }

  /** Numera os relatórios antigos (uma vez) e deixa o contador pronto. */
  garantirNumeracao(): Promise<void> {
    return this.comContador(async () => {
      await this.lerContador();
    });
  }

  private reservarNumero(): Promise<number> {
    return this.comContador(async () => {
      const { proximo } = await this.lerContador();
      await this.writeJson('relatorios-fotograficos/_contador.json', { proximo: proximo + 1 });
      return proximo;
    });
  }

  async getIndex(contractId: string): Promise<RelatorioIndex> {
    const idx = await this.readJson<RelatorioIndex>(this.getIndexKey(contractId));
    return idx ?? { relatorios: [] };
  }

  /** Índice com o resumo de cada relatório; relatórios antigos (sem resumo) são completados uma vez. */
  async getIndexComResumo(contractId: string): Promise<RelatorioIndex> {
    const idx = await this.getIndex(contractId);
    const faltando = idx.relatorios.filter((r) => !r.resumo || r.resumo.local === undefined || r.resumo.pasta === undefined);
    if (faltando.length === 0) return idx;
    for (const entry of faltando) {
      const data = await this.getRelatorio(contractId, entry.id);
      entry.resumo = resumoDoRelatorio(data ?? EMPTY_DATA);
    }
    await this.writeJson(this.getIndexKey(contractId), idx);
    return idx;
  }

  async createRelatorio(
    contractId: string,
    titulo: string,
    initialCampos?: Partial<RelatorioCamposData>,
    vinculo?: Pick<RelatorioIndexEntry, 'orcamentoFamiliaId' | 'fase' | 'automatico'>
  ): Promise<RelatorioIndexEntry> {
    const id = randomUUID();
    const now = new Date().toISOString();
    const numero = await this.reservarNumero();
    const data: RelatorioFotograficoData = {
      ...EMPTY_DATA,
      campos: {
        ...EMPTY_DATA.campos,
        ...(initialCampos ?? {}),
      },
    };
    const entry: RelatorioIndexEntry = {
      id,
      numero,
      titulo,
      createdAt: now,
      updatedAt: now,
      resumo: resumoDoRelatorio(data),
      ...(vinculo ?? {}),
    };

    const idx = await this.getIndex(contractId);
    idx.relatorios.push(entry);
    await this.writeJson(this.getIndexKey(contractId), idx);
    await this.writeJson(this.getRelatorioKey(contractId, id), data);

    return entry;
  }

  async getRelatorio(contractId: string, relatorioId: string): Promise<RelatorioFotograficoData | null> {
    return this.readJson<RelatorioFotograficoData>(this.getRelatorioKey(contractId, relatorioId));
  }

  async saveRelatorio(
    contractId: string,
    relatorioId: string,
    data: RelatorioFotograficoData,
    titulo?: string,
    automatico?: RelatorioIndexEntry['automatico']
  ): Promise<void> {
    await this.writeJson(this.getRelatorioKey(contractId, relatorioId), data);

    const idx = await this.getIndex(contractId);
    const entry = idx.relatorios.find((r) => r.id === relatorioId);
    if (entry) {
      entry.updatedAt = new Date().toISOString();
      entry.resumo = resumoDoRelatorio(data);
      if (titulo !== undefined) entry.titulo = titulo;
      if (automatico) entry.automatico = automatico;
      await this.writeJson(this.getIndexKey(contractId), idx);
    }
  }

  async setFinalizado(contractId: string, relatorioId: string, finalizado: boolean, por?: string): Promise<boolean> {
    const idx = await this.getIndex(contractId);
    const entry = idx.relatorios.find((r) => r.id === relatorioId);
    if (!entry) return false;
    if (finalizado) {
      entry.finalizadoEm = new Date().toISOString();
      entry.finalizadoPor = por;
    } else {
      delete entry.finalizadoEm;
      delete entry.finalizadoPor;
    }
    await this.writeJson(this.getIndexKey(contractId), idx);
    return true;
  }

  async renameRelatorio(contractId: string, relatorioId: string, titulo: string): Promise<void> {
    const idx = await this.getIndex(contractId);
    const entry = idx.relatorios.find((r) => r.id === relatorioId);
    if (entry) {
      entry.titulo = titulo;
      entry.updatedAt = new Date().toISOString();
      await this.writeJson(this.getIndexKey(contractId), idx);
    }
  }

  async deleteRelatorio(contractId: string, relatorioId: string): Promise<void> {
    await this.deleteKey(this.getRelatorioKey(contractId, relatorioId));

    const idx = await this.getIndex(contractId);
    idx.relatorios = idx.relatorios.filter((r) => r.id !== relatorioId);
    await this.writeJson(this.getIndexKey(contractId), idx);
  }
}
