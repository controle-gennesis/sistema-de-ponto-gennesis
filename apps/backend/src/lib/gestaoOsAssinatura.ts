import { createHash } from 'crypto';
import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';
import { comparePassword } from './passwordHash';
import { readPersistentUpload } from './persistentUpload';
import {
  canOpenGestaoOsFile,
  loadFileAccessRecord,
  normalizeGestaoOsFileUrl,
  saveFileAccess
} from './gestaoOsFileAccess';
import { assertCanManageCadastros, type GestaoOsAccessContext } from './gestaoOsAccess';

/**
 * Assinatura eletrônica de documentos (POC 2.10, req 35).
 * Mecanismo nativo: o usuário confirma a própria senha, e o sistema grava quem assinou, quando, a finalidade e o
 * hash SHA-256 do arquivo naquele momento. Registro imutável (não há rota para editar ou apagar).
 * A verificação recalcula o hash do arquivo a cada consulta: se o arquivo mudou, ou se o documento recebeu uma
 * versão nova, a assinatura aparece como INVALIDADA, e é preciso assinar de novo a versão vigente.
 */

export const SIGN_PURPOSES = {
  ELABORACAO: 'Elaboração',
  CONFERENCIA: 'Conferência',
  APROVACAO: 'Aprovação',
  VALIDACAO: 'Validação',
  HOMOLOGACAO: 'Homologação'
} as const;
export type SignPurpose = keyof typeof SIGN_PURPOSES;

export type SignatureStatus = 'VALIDA' | 'INVALIDADA_VERSAO' | 'INVALIDADA_ALTERADO' | 'ARQUIVO_INDISPONIVEL';

export async function hashStoredFile(url: string): Promise<string | null> {
  const buf = await readPersistentUpload(url);
  return buf ? createHash('sha256').update(buf).digest('hex') : null;
}

async function currentVersionOf(documentId: string): Promise<number> {
  const last = await prisma.gestaoOsDocumentVersion.findFirst({
    where: { documentId },
    orderBy: { version: 'desc' },
    select: { version: true }
  });
  return last?.version ?? 1;
}

function mustNormalize(raw: unknown): string {
  const url = normalizeGestaoOsFileUrl(raw);
  if (!url) throw createError('Arquivo inválido. Só é possível assinar arquivos da Gestão de OS.', 400);
  return url;
}

async function assertCanOpen(userId: string, isAdmin: boolean, url: string) {
  if (isAdmin) return;
  if (!(await canOpenGestaoOsFile(userId, url))) throw createError('Você não tem acesso a este documento.', 403);
}

/** Assinaturas de um arquivo (ou das versões de um documento), cada uma com a situação recalculada agora. */
export async function listSignatures(
  actor: { id: string; isAdmin: boolean },
  input: { url?: unknown; documentId?: unknown }
) {
  const documentId = typeof input.documentId === 'string' && input.documentId ? input.documentId : null;
  const doc = documentId ? await prisma.gestaoOsDocument.findUnique({ where: { id: documentId } }) : null;
  if (documentId && !doc) throw createError('Documento não encontrado', 404);
  const url = mustNormalize(doc ? doc.fileUrl : input.url);
  await assertCanOpen(actor.id, actor.isAdmin, url);

  const versions = doc
    ? await prisma.gestaoOsDocumentVersion.findMany({ where: { documentId: doc.id }, orderBy: { version: 'asc' } })
    : [];
  const currentVersion = doc ? (versions.length ? versions[versions.length - 1].version : 1) : null;

  const rows = await prisma.gestaoOsAssinatura.findMany({
    where: doc ? { documentId: doc.id } : { fileUrl: url },
    orderBy: { signedAt: 'desc' },
    take: 200
  });

  const hashCache = new Map<string, string | null>();
  const hashOf = async (u: string) => {
    if (!hashCache.has(u)) hashCache.set(u, await hashStoredFile(u));
    return hashCache.get(u)!;
  };
  const currentHash = await hashOf(url);

  const signatures = await Promise.all(
    rows.map(async (s) => {
      let status: SignatureStatus = 'VALIDA';
      let reason = 'O arquivo é exatamente o que foi assinado.';
      if (doc && s.fileUrl !== url) {
        status = 'INVALIDADA_VERSAO';
        reason = `O documento recebeu a versão ${currentVersion} depois desta assinatura (versão ${s.documentVersion}). É preciso assinar de novo a versão atual.`;
      } else {
        const h = s.fileUrl === url ? currentHash : await hashOf(s.fileUrl);
        if (h === null) {
          status = 'ARQUIVO_INDISPONIVEL';
          reason = 'O arquivo não foi encontrado para conferir a assinatura.';
        } else if (h !== s.sha256) {
          status = 'INVALIDADA_ALTERADO';
          reason = 'O conteúdo do arquivo mudou depois da assinatura. É preciso assinar de novo.';
        }
      }
      return {
        id: s.id,
        purpose: s.purpose,
        purposeLabel: SIGN_PURPOSES[s.purpose as SignPurpose] ?? s.purpose,
        comment: s.comment,
        signerName: s.signerName,
        signerPosition: s.signerPosition,
        signedAt: s.signedAt.toISOString(),
        documentVersion: doc ? s.documentVersion : null,
        sha256: s.sha256,
        fileName: s.fileName,
        status,
        reason
      };
    })
  );

  return {
    url,
    documentId: doc?.id ?? null,
    title: doc?.title ?? null,
    currentVersion,
    currentSha256: currentHash,
    versions: versions.map((v) => ({
      version: v.version,
      fileName: v.fileName,
      createdAt: v.createdAt.toISOString(),
      createdByName: v.createdByName,
      note: v.note,
      current: v.version === currentVersion
    })),
    purposes: Object.entries(SIGN_PURPOSES).map(([value, label]) => ({ value, label })),
    signatures,
    validCount: signatures.filter((s) => s.status === 'VALIDA').length
  };
}

export async function signFile(
  actor: { id: string; isAdmin: boolean },
  input: { url?: unknown; documentId?: unknown; purpose?: unknown; comment?: unknown; password?: unknown }
) {
  const purpose = String(input.purpose ?? '').toUpperCase() as SignPurpose;
  if (!(purpose in SIGN_PURPOSES)) throw createError('Escolha a finalidade da assinatura.', 400);
  const password = typeof input.password === 'string' ? input.password : '';
  if (!password) throw createError('Informe sua senha para assinar.', 400);

  const user = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { id: true, name: true, password: true, isActive: true, employee: { select: { position: true } } }
  } as never) as null | { id: string; name: string; password: string | null; isActive?: boolean; employee: { position: string | null } | null };
  if (!user || user.isActive === false || !user.password) throw createError('Usuário não pode assinar.', 403);
  // 400 (e não 401) para a tela não tratar como sessão expirada.
  if (!(await comparePassword(password, user.password))) throw createError('Senha incorreta. A assinatura não foi registrada.', 400);

  const documentId = typeof input.documentId === 'string' && input.documentId ? input.documentId : null;
  const doc = documentId ? await prisma.gestaoOsDocument.findUnique({ where: { id: documentId } }) : null;
  if (documentId && !doc) throw createError('Documento não encontrado', 404);
  const url = mustNormalize(doc ? doc.fileUrl : input.url);
  await assertCanOpen(actor.id, actor.isAdmin, url);

  const sha256 = await hashStoredFile(url);
  if (!sha256) throw createError('Não foi possível ler o arquivo para assinar. Tente novamente.', 409);
  const version = doc ? await currentVersionOf(doc.id) : 1;

  const dup = await prisma.gestaoOsAssinatura.findFirst({
    where: { signerId: user.id, purpose, sha256, ...(doc ? { documentId: doc.id } : { fileUrl: url }) }
  });
  if (dup) throw createError('Você já assinou esta versão com esta finalidade.', 409);

  const created = await prisma.gestaoOsAssinatura.create({
    data: {
      fileUrl: url,
      documentId: doc?.id ?? null,
      documentVersion: version,
      fileName: doc?.fileName ?? doc?.title ?? url.split('/').pop() ?? null,
      sha256,
      purpose,
      comment: typeof input.comment === 'string' && input.comment.trim() ? input.comment.trim().slice(0, 1000) : null,
      signerId: user.id,
      signerName: user.name,
      signerPosition: user.employee?.position ?? null
    }
  });
  return { id: created.id, signedAt: created.signedAt.toISOString() };
}

/** Quantas assinaturas cada arquivo tem (sem ler os arquivos), para o selo no acervo. */
export async function signatureCounts(urls: unknown[]) {
  const list = [...new Set(urls.map((u) => normalizeGestaoOsFileUrl(u)).filter((u): u is string => !!u))].slice(0, 500);
  if (!list.length) return {} as Record<string, number>;
  const groups = await prisma.gestaoOsAssinatura.groupBy({ by: ['fileUrl'], where: { fileUrl: { in: list } }, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.fileUrl, g._count._all]));
}

/** Envia uma nova versão de um documento de imóvel/ativo. As assinaturas da versão anterior ficam invalidadas. */
export async function addDocumentVersion(
  access: GestaoOsAccessContext,
  actorRef: { id: string },
  documentId: string,
  input: { fileUrl?: unknown; fileName?: unknown; mimeType?: unknown; note?: unknown }
) {
  assertCanManageCadastros(access);
  const actorUser = await prisma.user.findUnique({ where: { id: actorRef.id }, select: { id: true, name: true } });
  if (!actorUser) throw createError('Usuário não encontrado', 404);
  const actor = { id: actorUser.id, name: actorUser.name };
  const doc = await prisma.gestaoOsDocument.findUnique({ where: { id: documentId } });
  if (!doc) throw createError('Documento não encontrado', 404);
  const newUrl = mustNormalize(input.fileUrl);
  if (newUrl === normalizeGestaoOsFileUrl(doc.fileUrl)) throw createError('Envie um arquivo diferente do atual.', 400);

  const oldRecord = await loadFileAccessRecord(mustNormalize(doc.fileUrl));
  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.gestaoOsDocumentVersion.count({ where: { documentId } });
    if (existing === 0) {
      await tx.gestaoOsDocumentVersion.create({
        data: {
          documentId,
          version: 1,
          fileUrl: doc.fileUrl,
          fileName: doc.fileName,
          mimeType: doc.mimeType,
          createdById: doc.uploadedById,
          createdAt: doc.createdAt
        }
      });
    }
    const last = await tx.gestaoOsDocumentVersion.findFirst({ where: { documentId }, orderBy: { version: 'desc' } });
    const version = (last?.version ?? 1) + 1;
    await tx.gestaoOsDocumentVersion.create({
      data: {
        documentId,
        version,
        fileUrl: newUrl,
        fileName: typeof input.fileName === 'string' ? input.fileName : null,
        mimeType: typeof input.mimeType === 'string' ? input.mimeType : null,
        note: typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 500) : null,
        createdById: actor.id,
        createdByName: actor.name
      }
    });
    await tx.gestaoOsDocument.update({
      where: { id: documentId },
      data: {
        fileUrl: newUrl,
        fileName: typeof input.fileName === 'string' ? input.fileName : doc.fileName,
        mimeType: typeof input.mimeType === 'string' ? input.mimeType : doc.mimeType
      }
    });
    return version;
  });

  // A versão nova herda o nível de acesso do arquivo anterior (não pode virar público sem querer).
  if (oldRecord?.restricted) {
    await saveFileAccess(actor, {
      url: newUrl,
      restricted: true,
      userIds: oldRecord.allowedUserIds,
      positions: oldRecord.allowedPositions,
      branchIds: oldRecord.allowedBranchIds
    });
  }
  return { version: result };
}
