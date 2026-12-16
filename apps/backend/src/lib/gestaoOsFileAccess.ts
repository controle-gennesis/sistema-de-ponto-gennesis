import { prisma } from './prisma';
import { loadUserScopeBuildingIds } from './gestaoOsScope';
import { isGestaoOsManager, resolveGestaoOsAccessAllowPersonal } from './gestaoOsAccess';

/**
 * Nível de acesso por arquivo (POC 1.10, req 32).
 * Sem registro, quem vê a OS/imóvel abre o arquivo (como antes). Restrito: só abre quem foi liberado
 * (usuário, cargo ou unidade), quem restringiu, quem enviou o arquivo, o administrador e o gestor.
 */

export const GESTAO_OS_FILE_PREFIX = '/uploads/gestao-os/';
export const RESTRICTED_FILE_MESSAGE =
  'Documento restrito. Você não tem permissão para abrir este arquivo. Peça a quem restringiu o acesso para liberar.';

export type FileAccessRecord = {
  fileUrl: string;
  restricted: boolean;
  allowedUserIds: string[];
  allowedPositions: string[];
  allowedBranchIds: string[];
  createdById: string | null;
  createdByName: string | null;
  history: Array<{ at: string; byId: string | null; byName: string | null; action: string; summary: string }>;
};

/** Aceita endereço completo ou só o caminho e devolve /uploads/gestao-os/...; null se não for arquivo da Gestão de OS. */
export function normalizeGestaoOsFileUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;
  const q = value.search(/[?#]/);
  if (q >= 0) value = value.slice(0, q);
  const idx = value.indexOf('/uploads/');
  if (idx < 0) return null;
  value = value.slice(idx);
  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }
  if (value.includes('..') || value.includes('\\')) return null;
  return value.startsWith(GESTAO_OS_FILE_PREFIX) ? value : null;
}

const asStrings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : [];

// Caches curtos: uma tela abre vários arquivos de uma vez.
const recordCache = new Map<string, { value: FileAccessRecord | null; until: number }>();
const RECORD_CACHE_MS = 5_000;
const viewerCache = new Map<
  string,
  { value: Viewer | null; until: number }
>();
const VIEWER_CACHE_MS = 30_000;
const branchBuildingsCache = new Map<string, { ids: string[]; until: number }>();

export function clearGestaoOsFileAccessCache(url?: string) {
  if (url) recordCache.delete(url);
  else recordCache.clear();
}

export async function loadFileAccessRecord(url: string): Promise<FileAccessRecord | null> {
  const now = Date.now();
  const hit = recordCache.get(url);
  if (hit && hit.until > now) return hit.value;
  const row = await prisma.gestaoOsFileAccess.findUnique({ where: { fileUrl: url } });
  const value: FileAccessRecord | null = row
    ? {
        fileUrl: row.fileUrl,
        restricted: row.restricted,
        allowedUserIds: asStrings(row.allowedUserIds),
        allowedPositions: asStrings(row.allowedPositions),
        allowedBranchIds: asStrings(row.allowedBranchIds),
        createdById: row.createdById,
        createdByName: row.createdByName,
        history: Array.isArray(row.history) ? (row.history as FileAccessRecord['history']) : []
      }
    : null;
  recordCache.set(url, { value, until: now + RECORD_CACHE_MS });
  if (recordCache.size > 5000) recordCache.clear();
  return value;
}

type Viewer = {
  id: string;
  isAdmin: boolean;
  isManager: boolean;
  position: string;
  scopeBuildingIds: string[] | null;
};

async function loadViewer(userId: string): Promise<Viewer | null> {
  const now = Date.now();
  const hit = viewerCache.get(userId);
  if (hit && hit.until > now) return hit.value;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, employee: { select: { position: true } } }
  });
  let value: Viewer | null = null;
  if (user?.isActive) {
    const position = (user.employee?.position || '').trim().toLowerCase();
    const isAdmin = position === 'administrador';
    let isManager = isAdmin;
    if (!isAdmin) {
      try {
        isManager = isGestaoOsManager(await resolveGestaoOsAccessAllowPersonal({ userId, isAdmin: false }));
      } catch {
        isManager = false;
      }
    }
    value = {
      id: user.id,
      isAdmin,
      isManager,
      position,
      scopeBuildingIds: await loadUserScopeBuildingIds(userId)
    };
  }
  viewerCache.set(userId, { value, until: now + VIEWER_CACHE_MS });
  if (viewerCache.size > 2000) viewerCache.clear();
  return value;
}

async function buildingIdsOfBranches(branchIds: string[]): Promise<string[]> {
  if (!branchIds.length) return [];
  const key = [...branchIds].sort().join(',');
  const now = Date.now();
  const hit = branchBuildingsCache.get(key);
  if (hit && hit.until > now) return hit.ids;
  const rows = await prisma.gestaoOsBuilding.findMany({
    where: { branchId: { in: branchIds } },
    select: { id: true }
  });
  const ids = rows.map((r) => r.id);
  branchBuildingsCache.set(key, { ids, until: now + 60_000 });
  if (branchBuildingsCache.size > 500) branchBuildingsCache.clear();
  return ids;
}

/** Quem enviou o arquivo (documento do imóvel ou anexo da OS); null se não achar. */
export async function findFileUploaderId(url: string): Promise<string | null> {
  const doc = await prisma.gestaoOsDocument.findFirst({
    where: { fileUrl: url },
    select: { uploadedById: true }
  });
  if (doc?.uploadedById) return doc.uploadedById;
  const wo = await prisma.gestaoOsWorkOrder.findFirst({
    where: { attachments: { array_contains: [{ url }] } },
    select: { attachments: true }
  });
  if (wo && Array.isArray(wo.attachments)) {
    const hit = (wo.attachments as Array<{ url?: string; uploadedById?: string | null }>).find(
      (a) => a?.url === url
    );
    if (hit?.uploadedById) return hit.uploadedById;
  }
  return null;
}

/** Arquivo com nível de acesso: pode abrir? */
export async function canOpenGestaoOsFile(userId: string, url: string): Promise<boolean> {
  const rec = await loadFileAccessRecord(url);
  if (!rec || !rec.restricted) return true;
  const viewer = await loadViewer(userId);
  if (!viewer) return false;
  if (viewer.isAdmin || viewer.isManager) return true;
  if (rec.createdById === userId) return true;
  if (rec.allowedUserIds.includes(userId)) return true;
  if (
    viewer.position &&
    rec.allowedPositions.map((p) => p.trim().toLowerCase()).includes(viewer.position)
  ) {
    return true;
  }
  if (rec.allowedBranchIds.length && viewer.scopeBuildingIds?.length) {
    const unitBuildings = await buildingIdsOfBranches(rec.allowedBranchIds);
    if (unitBuildings.some((b) => viewer.scopeBuildingIds!.includes(b))) return true;
  }
  return (await findFileUploaderId(url)) === userId;
}

/** Pode mudar o nível de acesso: quem enviou, quem restringiu, o administrador e o gestor. */
export async function canManageGestaoOsFile(userId: string, url: string): Promise<boolean> {
  const viewer = await loadViewer(userId);
  if (!viewer) return false;
  if (viewer.isAdmin || viewer.isManager) return true;
  const rec = await loadFileAccessRecord(url);
  if (rec?.createdById === userId) return true;
  return (await findFileUploaderId(url)) === userId;
}

export type SaveFileAccessInput = {
  url: string;
  restricted: boolean;
  userIds: string[];
  positions: string[];
  branchIds: string[];
};

function unique(list: string[]): string[] {
  return [...new Set(list.map((x) => x.trim()).filter(Boolean))];
}

export async function saveFileAccess(actor: { id: string; name: string }, input: SaveFileAccessInput) {
  const userIds = unique(input.userIds);
  const positions = unique(input.positions);
  const branchIds = unique(input.branchIds);
  const existing = await prisma.gestaoOsFileAccess.findUnique({ where: { fileUrl: input.url } });
  const history = Array.isArray(existing?.history)
    ? (existing!.history as FileAccessRecord['history'])
    : [];
  const stamp = new Date().toISOString();

  if (!input.restricted) {
    if (existing) {
      await prisma.gestaoOsFileAccess.update({
        where: { fileUrl: input.url },
        data: {
          restricted: false,
          allowedUserIds: [],
          allowedPositions: [],
          allowedBranchIds: [],
          history: [
            ...history,
            { at: stamp, byId: actor.id, byName: actor.name, action: 'LIBERADO', summary: 'Acesso restrito removido' }
          ].slice(-50) as never
        }
      });
    }
    clearGestaoOsFileAccessCache(input.url);
    return;
  }

  const parts: string[] = [];
  if (userIds.length) parts.push(`${userIds.length} usuário(s)`);
  if (positions.length) parts.push(`${positions.length} cargo(s)`);
  if (branchIds.length) parts.push(`${branchIds.length} unidade(s)`);
  const summary = parts.length ? `Liberado para ${parts.join(', ')}` : 'Restrito (só quem enviou, administrador e gestor)';
  const entry = {
    at: stamp,
    byId: actor.id,
    byName: actor.name,
    action: existing?.restricted ? 'ALTERADO' : 'RESTRITO',
    summary
  };
  await prisma.gestaoOsFileAccess.upsert({
    where: { fileUrl: input.url },
    create: {
      fileUrl: input.url,
      restricted: true,
      allowedUserIds: userIds,
      allowedPositions: positions,
      allowedBranchIds: branchIds,
      createdById: actor.id,
      createdByName: actor.name,
      history: [entry] as never
    },
    update: {
      restricted: true,
      allowedUserIds: userIds,
      allowedPositions: positions,
      allowedBranchIds: branchIds,
      history: [...history, entry].slice(-50) as never
    }
  });
  clearGestaoOsFileAccessCache(input.url);
}
