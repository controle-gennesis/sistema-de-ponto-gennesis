import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';
import { canOpenGestaoOsFile, normalizeGestaoOsFileUrl } from './gestaoOsFileAccess';
import { assertCanManageCadastros, type GestaoOsAccessContext } from './gestaoOsAccess';
import { hashStoredFile } from './gestaoOsAssinatura';
import { lookupReference } from './precoReferencia';
import { gestaoOsBudgetService } from '../services/GestaoOsBudgetService';

/**
 * Levantamento de quantitativos extraído de projetos (POC 2.11, req 44).
 * A extração roda na tela (IFC, DXF e DWG convertido); aqui o resultado é guardado vinculado ao arquivo de origem
 * (URL + SHA-256 calculado no servidor), fica PRELIMINAR até um responsável conferir, e só então pode virar itens
 * do orçamento de uma OS. Se o arquivo mudar depois da extração, o levantamento avisa e não pode ser incorporado.
 */

const REF_UF = 'RN';
const MEASURES = ['length', 'area', 'perimeter', 'volume', 'weight', 'count'] as const;
const UNITS = ['m', 'm²', 'm³', 'kg', 'un'] as const;
const KINDS = ['IFC', 'DXF', 'DWG'] as const;
const STATUS_LABEL = { PRELIMINAR: 'Preliminar (exige conferência)', CONFERIDO: 'Conferido', INCORPORADO: 'Incorporado ao orçamento' } as const;

type Actor = { id: string; isAdmin: boolean };
const num = (d: Prisma.Decimal | number | null | undefined) => Number(d ?? 0);
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

function normUnit(u: string) {
  const s = u.toLowerCase().replace(/\s+/g, '').replace('m2', 'm²').replace('m3', 'm³');
  return /^(und?|unid|unidade|pc|pç)$/.test(s) ? 'un' : s;
}

async function assertCanOpen(actor: Actor, url: string) {
  if (actor.isAdmin) return;
  if (!(await canOpenGestaoOsFile(actor.id, url))) throw createError('Você não tem acesso a este arquivo.', 403);
}

async function who(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true } });
  if (!u) throw createError('Usuário não encontrado', 404);
  return u;
}

async function load(id: string) {
  const l = await prisma.gestaoOsLevantamento.findUnique({ where: { id } });
  if (!l) throw createError('Levantamento não encontrado', 404);
  return l;
}

async function serialize(l: Awaited<ReturnType<typeof load>>, hashCache: Map<string, string | null>) {
  const items = await prisma.gestaoOsLevantamentoItem.findMany({ where: { levantamentoId: l.id }, orderBy: { position: 'asc' } });
  if (!hashCache.has(l.fileUrl)) hashCache.set(l.fileUrl, await hashStoredFile(l.fileUrl).catch(() => null));
  const current = hashCache.get(l.fileUrl) ?? null;
  return {
    id: l.id,
    fileUrl: l.fileUrl,
    fileName: l.fileName,
    fileKind: l.fileKind,
    fileSha256: l.fileSha256,
    fileChanged: current !== null && current !== l.fileSha256,
    fileUnavailable: current === null,
    status: l.status,
    statusLabel: STATUS_LABEL[l.status as keyof typeof STATUS_LABEL] ?? l.status,
    warnings: Array.isArray(l.warnings) ? l.warnings : [],
    details: Array.isArray(l.details) ? l.details : [],
    createdByName: l.createdByName,
    createdAt: l.createdAt,
    checkedByName: l.checkedByName,
    checkedAt: l.checkedAt,
    checkNote: l.checkNote,
    workOrderId: l.workOrderId,
    budgetId: l.budgetId,
    incorporatedAt: l.incorporatedAt,
    items: items.map((it) => ({
      id: it.id,
      position: it.position,
      element: it.element,
      measure: it.measure,
      unit: it.unit,
      extractedQuantity: num(it.extractedQuantity),
      quantity: num(it.quantity),
      adjusted: round4(num(it.extractedQuantity)) !== round4(num(it.quantity)),
      note: it.note,
      included: it.included,
      referenceCode: it.referenceCode,
      referenceBase: it.referenceBase,
      referenceDesc: it.referenceDesc,
      referenceUnit: it.referenceUnit
    }))
  };
}

export async function listLevantamentos(actor: Actor, input: { url?: unknown }) {
  const url = input.url ? normalizeGestaoOsFileUrl(input.url) : null;
  if (input.url && !url) throw createError('Arquivo inválido', 400);
  if (url) await assertCanOpen(actor, url);
  const rows = await prisma.gestaoOsLevantamento.findMany({
    where: url ? { fileUrl: url } : actor.isAdmin ? {} : { createdById: actor.id },
    orderBy: { createdAt: 'desc' },
    take: 30
  });
  const cache = new Map<string, string | null>();
  return Promise.all(rows.map((r) => serialize(r, cache)));
}

export async function getLevantamento(actor: Actor, id: string) {
  const l = await load(id);
  await assertCanOpen(actor, l.fileUrl);
  return serialize(l, new Map());
}

type ItemIn = { element?: unknown; measure?: unknown; unit?: unknown; quantity?: unknown; note?: unknown; include?: unknown; included?: unknown };

export async function createLevantamento(
  actor: Actor,
  input: { url?: unknown; fileName?: unknown; kind?: unknown; items?: unknown; warnings?: unknown; details?: unknown }
) {
  const url = normalizeGestaoOsFileUrl(input.url);
  if (!url) throw createError('Arquivo inválido. Use um arquivo da Gestão de OS.', 400);
  await assertCanOpen(actor, url);
  const kind = String(input.kind ?? '').toUpperCase();
  if (!(KINDS as readonly string[]).includes(kind)) throw createError('Formato não suportado. Use IFC, DXF ou DWG.', 400);
  const raw = Array.isArray(input.items) ? (input.items as ItemIn[]) : [];
  if (raw.length > 300) throw createError('Máximo de 300 linhas por levantamento', 400);
  const items = raw.map((it, i) => {
    const measure = String(it.measure ?? '');
    const unit = String(it.unit ?? '');
    const q = Number(it.quantity);
    if (!(MEASURES as readonly string[]).includes(measure) || !(UNITS as readonly string[]).includes(unit)) throw createError(`Linha ${i + 1}: medida inválida`, 400);
    if (!Number.isFinite(q) || q < 0) throw createError(`Linha ${i + 1}: quantidade inválida`, 400);
    const element = str(it.element, 200);
    if (!element) throw createError(`Linha ${i + 1}: informe o elemento`, 400);
    return { position: i + 1, element, measure, unit, quantity: round4(q), note: str(it.note, 400) || null, included: it.include !== false };
  });
  const sha256 = await hashStoredFile(url);
  if (!sha256) throw createError('Não foi possível ler o arquivo no servidor. Tente novamente.', 409);
  const user = await who(actor.id);
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 400)).filter(Boolean).slice(0, 20) : []);
  const created = await prisma.$transaction(async (tx) => {
    const l = await tx.gestaoOsLevantamento.create({
      data: {
        fileUrl: url,
        fileName: str(input.fileName, 200) || null,
        fileKind: kind,
        fileSha256: sha256,
        warnings: list(input.warnings) as unknown as Prisma.InputJsonValue,
        details: list(input.details) as unknown as Prisma.InputJsonValue,
        createdById: user.id,
        createdByName: user.name
      }
    });
    if (items.length)
      await tx.gestaoOsLevantamentoItem.createMany({
        data: items.map((it) => ({
          levantamentoId: l.id,
          position: it.position,
          element: it.element,
          measure: it.measure,
          unit: it.unit,
          extractedQuantity: new Prisma.Decimal(it.quantity),
          quantity: new Prisma.Decimal(it.quantity),
          note: it.note,
          included: it.included
        }))
      });
    return l;
  });
  return serialize(created, new Map());
}

/** Ajusta quantidade, inclusão e a composição associada de cada linha. Só enquanto está preliminar. */
export async function updateItems(
  actor: Actor,
  id: string,
  input: { items?: unknown }
) {
  const l = await load(id);
  await assertCanOpen(actor, l.fileUrl);
  if (l.status !== 'PRELIMINAR') throw createError('Reabra o levantamento para alterar as linhas.', 400);
  const raw = Array.isArray(input.items)
    ? (input.items as Array<{ id?: unknown; quantity?: unknown; included?: unknown; referenceCode?: unknown; referenceBase?: unknown }>)
    : [];
  const current = await prisma.gestaoOsLevantamentoItem.findMany({ where: { levantamentoId: id } });
  const byId = new Map(current.map((c) => [c.id, c]));
  for (const it of raw) {
    const row = byId.get(String(it.id ?? ''));
    if (!row) throw createError('Linha não encontrada neste levantamento', 400);
    const data: Prisma.GestaoOsLevantamentoItemUpdateInput = {};
    if (it.quantity !== undefined) {
      const q = Number(it.quantity);
      if (!Number.isFinite(q) || q < 0) throw createError(`"${row.element}": quantidade inválida`, 400);
      data.quantity = new Prisma.Decimal(round4(q));
    }
    if (it.included !== undefined) data.included = !!it.included;
    if (it.referenceCode !== undefined) {
      const code = str(it.referenceCode, 40);
      if (!code) {
        data.referenceCode = null;
        data.referenceBase = null;
        data.referenceDesc = null;
        data.referenceUnit = null;
      } else {
        const ref = await lookupReference(it.referenceBase, REF_UF, code);
        if (!ref) throw createError(`Código ${code} não encontrado na base de preços (${REF_UF}).`, 400);
        data.referenceCode = ref.code;
        data.referenceBase = ref.base;
        data.referenceDesc = String(ref.description ?? '').slice(0, 500);
        data.referenceUnit = ref.unit ? String(ref.unit).slice(0, 20) : null;
      }
    }
    await prisma.gestaoOsLevantamentoItem.update({ where: { id: row.id }, data });
  }
  return getLevantamento(actor, id);
}

export async function conferir(access: GestaoOsAccessContext, actor: Actor, id: string, input: { note?: unknown }) {
  assertCanManageCadastros(access);
  const l = await load(id);
  await assertCanOpen(actor, l.fileUrl);
  if (l.status !== 'PRELIMINAR') throw createError('Este levantamento já foi conferido.', 400);
  const included = await prisma.gestaoOsLevantamentoItem.count({ where: { levantamentoId: id, included: true } });
  if (!included) throw createError('Marque ao menos uma linha para conferir.', 400);
  const sha = await hashStoredFile(l.fileUrl);
  if (sha && sha !== l.fileSha256) throw createError('O arquivo mudou depois da extração. Extraia o levantamento de novo.', 409);
  const user = await who(actor.id);
  await prisma.gestaoOsLevantamento.update({
    where: { id },
    data: { status: 'CONFERIDO', checkedById: user.id, checkedByName: user.name, checkedAt: new Date(), checkNote: str(input.note, 1000) || null }
  });
  return getLevantamento(actor, id);
}

export async function reabrir(access: GestaoOsAccessContext, actor: Actor, id: string) {
  assertCanManageCadastros(access);
  const l = await load(id);
  if (l.status === 'INCORPORADO') throw createError('Este levantamento já foi incorporado a um orçamento.', 400);
  await prisma.gestaoOsLevantamento.update({ where: { id }, data: { status: 'PRELIMINAR', checkedById: null, checkedByName: null, checkedAt: null, checkNote: null } });
  return getLevantamento(actor, id);
}

export async function descartar(actor: Actor, id: string) {
  const l = await load(id);
  if (l.status === 'INCORPORADO') throw createError('Este levantamento já foi incorporado a um orçamento.', 400);
  if (!actor.isAdmin && l.createdById !== actor.id) throw createError('Só quem criou o levantamento pode descartá-lo.', 403);
  await prisma.$transaction([
    prisma.gestaoOsLevantamentoItem.deleteMany({ where: { levantamentoId: id } }),
    prisma.gestaoOsLevantamento.delete({ where: { id } })
  ]);
  return { ok: true };
}

const OPEN_BUDGET = ['DRAFT', 'IN_ANALYSIS', 'NEEDS_COMPLEMENT', 'CONTESTED', 'VALIDATED', 'APPROVED'];

/** Cria os itens no orçamento da OS (novo rascunho, ou acrescenta ao rascunho em elaboração). Só depois de conferido. */
export async function incorporar(access: GestaoOsAccessContext, actor: Actor, id: string, input: { workOrderId?: unknown }) {
  const l = await load(id);
  await assertCanOpen(actor, l.fileUrl);
  if (l.status !== 'CONFERIDO') throw createError('Só um levantamento conferido pode ir para o orçamento.', 400);
  const sha = await hashStoredFile(l.fileUrl);
  if (sha && sha !== l.fileSha256) throw createError('O arquivo mudou depois da extração. Extraia o levantamento de novo.', 409);
  const workOrderId = str(input.workOrderId, 60);
  const os = workOrderId ? await prisma.gestaoOsWorkOrder.findUnique({ where: { id: workOrderId }, select: { id: true } }) : null;
  if (!os) throw createError('Escolha a OS que receberá os itens.', 400);

  const rows = await prisma.gestaoOsLevantamentoItem.findMany({ where: { levantamentoId: id, included: true }, orderBy: { position: 'asc' } });
  if (!rows.length) throw createError('Nenhuma linha marcada para incorporar.', 400);
  const newItems: Array<Record<string, unknown>> = [];
  for (const r of rows) {
    if (!r.referenceCode || !r.referenceBase) throw createError(`"${r.element}": associe uma composição ou material da base de preços antes de incorporar.`, 400);
    const ref = await lookupReference(r.referenceBase, REF_UF, r.referenceCode);
    if (!ref || !(Number(ref.price) > 0)) throw createError(`"${r.element}": a composição ${r.referenceCode} não tem preço na base.`, 400);
    if (ref.unit && normUnit(String(ref.unit)) !== normUnit(r.unit))
      throw createError(`"${r.element}": a composição ${r.referenceCode} é em ${ref.unit}, mas a medida é em ${r.unit}. Escolha outra composição ou ajuste.`, 400);
    if (num(r.quantity) <= 0) throw createError(`"${r.element}": quantidade zerada. Desmarque a linha ou ajuste.`, 400);
    newItems.push({
      kind: 'SERVICO',
      description: `${ref.description} — ${r.element}`.slice(0, 500),
      unit: String(ref.unit ?? r.unit).slice(0, 20),
      quantity: num(r.quantity),
      unitPrice: Number(ref.price),
      referenceCode: r.referenceCode,
      referenceBase: r.referenceBase,
      referenceUf: REF_UF
    });
  }

  const open = await prisma.gestaoOsBudget.findFirst({
    where: { workOrderId, status: { in: OPEN_BUDGET as never } },
    include: { items: { orderBy: { position: 'asc' } } }
  });
  const attachment = { url: l.fileUrl, name: l.fileName ?? 'projeto', mimeType: '' };
  let budgetId: string;
  if (open) {
    if (open.status !== 'DRAFT' && open.status !== 'NEEDS_COMPLEMENT')
      throw createError(`A OS já tem o orçamento nº ${open.number} em andamento e ele não pode receber itens agora.`, 400);
    const prev = open.items.map((it) => ({
      kind: it.kind,
      description: it.description,
      unit: it.unit,
      quantity: num(it.quantity),
      unitPrice: num(it.unitPrice),
      referenceCode: it.referenceCode,
      referenceBase: it.referenceBase,
      referenceUf: REF_UF
    }));
    const atts = Array.isArray(open.attachments) ? (open.attachments as Array<{ url: string }>) : [];
    const attachments = atts.some((a) => a.url === l.fileUrl) ? atts : [...atts, attachment];
    await gestaoOsBudgetService.update(open.id, access, { scope: open.scope, items: [...prev, ...newItems], attachments });
    budgetId = open.id;
  } else {
    const created = (await gestaoOsBudgetService.create(workOrderId, access, {
      scope: `Quantitativos levantados do projeto ${l.fileName ?? ''} e conferidos por ${l.checkedByName ?? 'responsável técnico'}.`,
      items: newItems,
      attachments: [attachment]
    })) as { id?: string };
    if (!created?.id) throw createError('Não foi possível criar o orçamento.', 500);
    budgetId = created.id;
  }
  await prisma.gestaoOsLevantamento.update({ where: { id }, data: { status: 'INCORPORADO', workOrderId, budgetId, incorporatedAt: new Date() } });
  const budget = await prisma.gestaoOsBudget.findUnique({ where: { id: budgetId }, select: { number: true } });
  return { levantamento: await getLevantamento(actor, id), budgetId, budgetNumber: budget?.number ?? null };
}
