import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { prisma } from './prisma';
import { createError } from '../middleware/errorHandler';

/**
 * Bases de preço de referência (SINAPI, SBC e outras), importadas de planilha, e a conferência
 * do preço de cada item do orçamento contra elas (POC 2.3, req 16).
 */

export const DEFAULT_REFERENCE_UF = 'RN';
export const DEFAULT_REFERENCE_BASE = 'SINAPI';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export const normBase = (v: unknown) => String(v ?? '').trim().toUpperCase().slice(0, 30);
export const normUf = (v: unknown) => String(v ?? '').trim().toUpperCase().slice(0, 2);
export const normCode = (v: unknown) => String(v ?? '').trim().slice(0, 40);
const num = (v: unknown) => Number(v ?? 0) || 0;
const round2 = (n: number) => Math.round(n * 100) / 100;

const fold = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

function parsePrice(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let s = String(raw ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseCode(raw: unknown): string {
  if (typeof raw === 'number') return Number.isInteger(raw) ? String(raw) : String(raw);
  return normCode(raw);
}

export type ParsedReference = { code: string; description: string; unit: string | null; price: number };

/** Código da célula; nas composições do SINAPI ele é uma fórmula HYPERLINK cujo valor guardado é 0 e o código real é o último argumento. */
function cellCode(ws: XLSX.WorkSheet, r: number, c: number, value: unknown): string {
  const cell = ws[XLSX.utils.encode_cell({ r, c })] as { f?: string } | undefined;
  if (cell?.f && /^HYPERLINK/i.test(cell.f)) {
    const m = cell.f.match(/,\s*"?([\w.-]+)"?\s*\)\s*$/);
    if (m) return m[1];
  }
  return parseCode(value);
}

/** Acha a linha de títulos («Código» e «Descrição») e devolve os preços da coluna da UF (ou «Preço/Custo/Valor»). */
function parseSheet(ws: XLSX.WorkSheet, uf: string): ParsedReference[] | null {
  const startRow = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']).s.r : 0;
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
  for (let r = 0; r < Math.min(rows.length, 60); r++) {
    const cells = rows[r].map(fold);
    const codeCol = cells.findIndex((c) => c.startsWith('codigo'));
    const descCol = cells.findIndex((c) => c.startsWith('descri'));
    if (codeCol < 0 || descCol < 0) continue;
    const unitCol = cells.findIndex((c) => c.startsWith('unid'));
    let priceCol = -1;
    for (const rr of [r, r + 1, r - 1]) {
      if (rr < 0 || !rows[rr]) continue;
      const c = rows[rr].findIndex((cell) => String(cell ?? '').trim().toUpperCase() === uf);
      if (c >= 0) {
        priceCol = c;
        break;
      }
    }
    if (priceCol < 0) priceCol = cells.findIndex((c) => /^(preco|custo|valor)/.test(c));
    if (priceCol < 0) continue;

    const byCode = new Map<string, ParsedReference>();
    for (let i = r + 1; i < rows.length; i++) {
      const row = rows[i];
      const code = cellCode(ws, startRow + i, codeCol, row[codeCol]);
      const price = parsePrice(row[priceCol]);
      const description = String(row[descCol] ?? '').trim();
      if (!code || code === '0' || !description || price === null || price <= 0) continue;
      byCode.set(code, {
        code,
        description: description.slice(0, 500),
        unit: unitCol >= 0 ? String(row[unitCol] ?? '').trim().slice(0, 20) || null : null,
        price
      });
    }
    if (byCode.size) return Array.from(byCode.values());
  }
  return null;
}

/** Regimes de encargos da planilha SINAPI da Caixa: abas de insumos (I..) e de composições (C..). */
export const SINAPI_REGIMES: Record<string, string> = { SD: 'Sem desoneração', CD: 'Com desoneração', SE: 'Sem encargos sociais' };

/**
 * Lê a planilha (xlsx ou csv). Na planilha do SINAPI da Caixa (abas ISD/ICD/ISE e CSD/CCD/CSE, uma coluna por UF),
 * junta insumos e composições do regime escolhido (padrão: sem desoneração). Nas demais, usa a primeira aba com preços.
 */
export function parseReferenceFile(buffer: Buffer, fileName: string, uf: string, sheetName?: string, regime?: string) {
  const isCsv = /\.(csv|txt)$/i.test(fileName);
  let wb: XLSX.WorkBook;
  try {
    wb = isCsv ? XLSX.read(buffer.toString('utf8'), { type: 'string', raw: true }) : XLSX.read(buffer, { type: 'buffer' });
  } catch {
    throw createError('Não consegui abrir a planilha. Envie um arquivo .xlsx ou .csv', 400);
  }
  const has = (n: string) => wb.SheetNames.includes(n);
  const reg = regime && SINAPI_REGIMES[regime] ? regime : has('ISD') && has('CSD') ? 'SD' : null;
  if (!sheetName && reg && has(`I${reg}`) && has(`C${reg}`)) {
    const merged = new Map<string, ParsedReference>();
    for (const n of [`I${reg}`, `C${reg}`]) for (const it of parseSheet(wb.Sheets[n], uf) ?? []) merged.set(it.code, it);
    if (merged.size) return { sheet: `${SINAPI_REGIMES[reg]} (I${reg} + C${reg})`, items: Array.from(merged.values()) };
    throw createError(`Não há preços para a UF ${uf} nas abas I${reg} e C${reg} da planilha.`, 400);
  }

  const names = sheetName ? wb.SheetNames.filter((n) => n === sheetName) : wb.SheetNames;
  if (!names.length) throw createError(`A planilha não tem a aba «${sheetName}»`, 400);
  for (const name of names) {
    const items = parseSheet(wb.Sheets[name], uf);
    if (items) return { sheet: name, items };
  }
  throw createError(
    `Não achei os preços na planilha. Ela precisa ter as colunas «Código», «Descrição», «Unidade» e o preço (uma coluna «Preço» ou a coluna da UF ${uf}).`,
    400
  );
}

export async function importReference(input: {
  base: unknown;
  refMonth: unknown;
  uf: unknown;
  file: { buffer: Buffer; originalname: string };
  sheet?: unknown;
  regime?: unknown;
  user: { id: string; name: string | null };
}) {
  const base = normBase(input.base);
  const uf = normUf(input.uf) || DEFAULT_REFERENCE_UF;
  const refMonth = String(input.refMonth ?? '').trim();
  if (base.length < 2) throw createError('Informe a base (ex.: SINAPI ou SBC)', 400);
  if (!MONTH.test(refMonth)) throw createError('Informe o mês de referência no formato AAAA-MM', 400);
  if (uf.length !== 2) throw createError('Informe a UF com 2 letras', 400);
  const parsed = parseReferenceFile(input.file.buffer, input.file.originalname, uf, input.sheet ? String(input.sheet) : undefined, input.regime ? String(input.regime) : undefined);

  await prisma.$transaction(
    async (tx) => {
      await tx.priceReference.deleteMany({ where: { base, refMonth, uf } });
      for (let i = 0; i < parsed.items.length; i += 2000) {
        await tx.priceReference.createMany({
          data: parsed.items.slice(i, i + 2000).map((it) => ({
            base,
            refMonth,
            uf,
            code: it.code,
            description: it.description,
            unit: it.unit,
            price: new Prisma.Decimal(it.price)
          }))
        });
      }
      await tx.priceReferenceImport.upsert({
        where: { base_refMonth_uf: { base, refMonth, uf } },
        create: {
          base,
          refMonth,
          uf,
          fileName: input.file.originalname.slice(0, 200),
          sheet: parsed.sheet.slice(0, 100),
          rowCount: parsed.items.length,
          createdById: input.user.id,
          createdByName: input.user.name
        },
        update: {
          fileName: input.file.originalname.slice(0, 200),
          sheet: parsed.sheet.slice(0, 100),
          rowCount: parsed.items.length,
          createdById: input.user.id,
          createdByName: input.user.name,
          createdAt: new Date()
        }
      });
    },
    { timeout: 180000, maxWait: 20000 }
  );
  return { base, refMonth, uf, sheet: parsed.sheet, rowCount: parsed.items.length };
}

export async function listImports() {
  const rows = await prisma.priceReferenceImport.findMany({ orderBy: [{ base: 'asc' }, { refMonth: 'desc' }, { uf: 'asc' }] });
  return rows.map((r) => ({
    id: r.id,
    base: r.base,
    refMonth: r.refMonth,
    uf: r.uf,
    fileName: r.fileName,
    sheet: r.sheet,
    rowCount: r.rowCount,
    createdByName: r.createdByName,
    createdAt: r.createdAt.toISOString()
  }));
}

const shape = (r: { base: string; refMonth: string; uf: string; code: string; description: string; unit: string | null; price: Prisma.Decimal }) => ({
  base: r.base,
  refMonth: r.refMonth,
  uf: r.uf,
  code: r.code,
  description: r.description,
  unit: r.unit,
  price: num(r.price)
});

/** Mês mais recente importado para a base e a UF. */
async function latestMonth(base: string, uf: string): Promise<string | null> {
  const row = await prisma.priceReferenceImport.findFirst({ where: { base, uf }, orderBy: { refMonth: 'desc' }, select: { refMonth: true } });
  return row?.refMonth ?? null;
}

export async function lookupReference(baseRaw: unknown, ufRaw: unknown, codeRaw: unknown) {
  const base = normBase(baseRaw) || DEFAULT_REFERENCE_BASE;
  const uf = normUf(ufRaw) || DEFAULT_REFERENCE_UF;
  const code = normCode(codeRaw);
  if (!code) return null;
  const row = await prisma.priceReference.findFirst({ where: { base, uf, code }, orderBy: { refMonth: 'desc' } });
  return row ? shape(row) : null;
}

export async function searchReferences(baseRaw: unknown, ufRaw: unknown, textRaw: unknown) {
  const base = normBase(baseRaw) || DEFAULT_REFERENCE_BASE;
  const uf = normUf(ufRaw) || DEFAULT_REFERENCE_UF;
  const text = String(textRaw ?? '').trim();
  if (text.length < 2) return [];
  const month = await latestMonth(base, uf);
  if (!month) return [];
  const rows = await prisma.priceReference.findMany({
    where: {
      base,
      uf,
      refMonth: month,
      OR: [{ code: { startsWith: text } }, { description: { contains: text, mode: 'insensitive' } }]
    },
    orderBy: { code: 'asc' },
    take: 20
  });
  return rows.map(shape);
}

type RefInput = { referenceCode: string | null; referenceBase?: unknown; referenceUf?: unknown };

/**
 * Para cada item com código de referência, guarda base, mês, UF e o preço da referência.
 * Se a base já foi importada e o código não existe nela, recusa; se a base ainda não foi importada, salva sem conferir.
 */
export async function attachReferences<T extends RefInput & { position: number }>(items: T[]) {
  const out: Array<
    Omit<T, 'referenceBase' | 'referenceUf'> & {
      referenceBase: string | null;
      referenceMonth: string | null;
      referenceUf: string | null;
      referencePrice: Prisma.Decimal | null;
    }
  > = [];
  for (const it of items) {
    const { referenceBase: _b, referenceUf: _u, ...rest } = it;
    if (!it.referenceCode) {
      out.push({ ...rest, referenceBase: null, referenceMonth: null, referenceUf: null, referencePrice: null });
      continue;
    }
    const base = normBase(it.referenceBase) || DEFAULT_REFERENCE_BASE;
    const uf = normUf(it.referenceUf) || DEFAULT_REFERENCE_UF;
    const found = await lookupReference(base, uf, it.referenceCode);
    if (!found) {
      if (await latestMonth(base, uf)) {
        throw createError(`Item ${it.position}: o código «${it.referenceCode}» não existe na base ${base} (${uf}). Corrija o código ou deixe-o em branco.`, 400);
      }
      out.push({ ...rest, referenceBase: base, referenceMonth: null, referenceUf: uf, referencePrice: null });
      continue;
    }
    out.push({ ...rest, referenceBase: base, referenceMonth: found.refMonth, referenceUf: uf, referencePrice: new Prisma.Decimal(found.price) });
  }
  return out;
}

export type ItemWithReference = {
  position: number;
  description: string;
  unitPrice: unknown;
  referencePrice: unknown;
  referenceBase: string | null;
  referenceMonth: string | null;
};

/** Itens cujo preço unitário passa do preço máximo da referência. */
export function itemsAboveReference<T extends ItemWithReference>(items: T[]) {
  return items
    .filter((it) => it.referencePrice !== null && it.referencePrice !== undefined && num(it.unitPrice) > num(it.referencePrice) + 0.00001)
    .map((it) => ({
      position: it.position,
      description: it.description,
      base: it.referenceBase,
      month: it.referenceMonth,
      unitPrice: num(it.unitPrice),
      referencePrice: num(it.referencePrice),
      overBy: round2(num(it.unitPrice) - num(it.referencePrice))
    }));
}

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function aboveReferenceMessage(over: ReturnType<typeof itemsAboveReference>) {
  const first = over
    .slice(0, 3)
    .map(
      (o) =>
        `item ${o.position} «${o.description.slice(0, 40)}»: ${money(o.unitPrice)} contra o máximo de ${money(o.referencePrice)} (${o.base} ${o.month ?? ''})`
    )
    .join('; ');
  return `Aprovação bloqueada: ${over.length === 1 ? '1 item está' : `${over.length} itens estão`} acima do preço de referência. ${first}${over.length > 3 ? '; ...' : ''}. Peça a correção do orçamento.`;
}
