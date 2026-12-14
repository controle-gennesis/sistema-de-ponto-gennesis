import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import type { GestaoOsAuthorization } from '@prisma/client';
import { prisma } from './prisma';

/**
 * Autorização eletrônica de execução à credenciada (POC 1.4, req 25).
 * Ato formal da Administração/gerenciadora ligado à OS e à empresa executora; não se apaga
 * (revoga com justificativa). A credenciada vê no portal e só registra andamento em OS autorizada.
 */

export const authorizationCode = (n: number) => `AUT-${String(n).padStart(4, '0')}`;

const BUDGET_DEAD = new Set(['REJECTED', 'CANCELLED']);

/** Autorização ativa da OS (a mais recente). */
export async function activeAuthorizationOf(workOrderId: string) {
  return prisma.gestaoOsAuthorization.findFirst({
    where: { workOrderId, status: 'ACTIVE' },
    orderBy: { authorizedAt: 'desc' },
  });
}

/** Local legível da OS: prédio › setor › local. */
export function workOrderLocation(row: {
  building?: { name: string } | null;
  sector?: { name: string } | null;
  place?: { name: string } | null;
  locationLabel?: string | null;
}): string | null {
  return [row.building?.name, row.sector?.name, row.place?.name].filter(Boolean).join(' › ') || row.locationLabel || null;
}

/**
 * O que a OS precisa para ser autorizada. Orçamento: só exigido quando a OS tem orçamento
 * (não cancelado/rejeitado); nesse caso precisa estar aprovado.
 */
export async function authorizationRequirements(workOrderId: string) {
  const wo = await prisma.gestaoOsWorkOrder.findUnique({
    where: { id: workOrderId },
    select: {
      id: true,
      displayNumber: true,
      osNumber: true,
      status: true,
      description: true,
      locationLabel: true,
      providerId: true,
      building: { select: { name: true } },
      sector: { select: { name: true } },
      place: { select: { name: true } },
    },
  });
  if (!wo) return null;
  const provider = wo.providerId
    ? await prisma.gestaoOsProvider.findUnique({
        where: { id: wo.providerId },
        select: { id: true, name: true, tradeName: true, document: true, status: true },
      })
    : null;
  const budgets = await prisma.gestaoOsBudget.findMany({
    where: { workOrderId },
    select: { id: true, number: true, status: true, scope: true, total: true, approvedAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const liveBudgets = budgets.filter((b) => !BUDGET_DEAD.has(b.status));
  const approved = liveBudgets.find((b) => b.status === 'APPROVED') ?? null;
  const active = await activeAuthorizationOf(workOrderId);

  const blockers: string[] = [];
  if (wo.status === 'CLOSED' || wo.status === 'CANCELLED') blockers.push('A OS está encerrada ou cancelada.');
  if (!provider) blockers.push('Escolha a empresa executora da OS (quadro Empresa executora).');
  else if (provider.status !== 'ACTIVE') blockers.push('A empresa executora não está ativa na Rede Credenciada.');
  if (liveBudgets.length > 0 && !approved) blockers.push('O orçamento da OS ainda não foi aprovado.');
  if (active) blockers.push(`A OS já tem a autorização ${authorizationCode(active.number)} em vigor.`);

  const number = wo.osNumber ?? wo.displayNumber;
  return {
    workOrder: { id: wo.id, number, status: wo.status, providerId: wo.providerId },
    provider,
    budget: approved
      ? { id: approved.id, number: approved.number, total: Number(approved.total), scope: approved.scope }
      : null,
    hasBudget: liveBudgets.length > 0,
    suggestedObject: [wo.description, approved?.scope].filter((v) => v && String(v).trim()).join('\n\n'),
    location: workOrderLocation(wo),
    blockers,
  };
}

export function serializeAuthorization(a: GestaoOsAuthorization) {
  return {
    id: a.id,
    number: a.number,
    code: authorizationCode(a.number),
    workOrderId: a.workOrderId,
    workOrderNumber: a.workOrderNumber,
    providerId: a.providerId,
    providerName: a.providerName,
    providerDocument: a.providerDocument,
    object: a.object,
    location: a.location,
    amount: a.amount == null ? null : Number(a.amount),
    budgetNumber: a.budgetNumber,
    deadlineAt: a.deadlineAt,
    notes: a.notes,
    status: a.status,
    authorizedByName: a.authorizedByName,
    authorizedByRole: a.authorizedByRole,
    authorizedAt: a.authorizedAt,
    revokedByName: a.revokedByName,
    revokedAt: a.revokedAt,
    revokeReason: a.revokeReason,
    firstViewedAt: a.firstViewedAt,
    firstViewedByName: a.firstViewedByName,
  };
}

// ---------- PDF ----------
const LOGO_PATH = path.resolve(__dirname, '../../assets/contratos/logo-gennesis.jpg');
const RED = '#ce3736';
const DARK = '#111827';
const MUTED = '#6b7280';
const LINE = '#e5e7eb';
const M = 50;
const W = 595.28 - M * 2;

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (d: Date | null | undefined) =>
  d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—';
const cnpj = (v: string | null | undefined) => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d || '—';
};

export function authorizationPdf(a: GestaoOsAuthorization): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 50, bottom: 50, left: M, right: M },
      info: { Title: `Autorização de execução ${authorizationCode(a.number)}`, Author: 'Gennesis Engenharia' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    if (fs.existsSync(LOGO_PATH)) doc.image(LOGO_PATH, M, 40, { height: 40 });
    doc.fillColor(MUTED).font('Helvetica').fontSize(8).text('Gennesis Engenharia e Consultoria', M, 48, { width: W, align: 'right' });
    doc.text('Gestão de Ordens de Serviço', M, 60, { width: W, align: 'right' });
    doc.moveTo(M, 92).lineTo(M + W, 92).lineWidth(1.2).strokeColor(RED).stroke();

    doc.y = 108;
    doc.fillColor(DARK).font('Helvetica-Bold').fontSize(16).text('AUTORIZAÇÃO DE EXECUÇÃO DE SERVIÇO', M, doc.y, { width: W, align: 'center' });
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(11).fillColor(MUTED).text(`${authorizationCode(a.number)} · OS nº ${a.workOrderNumber ?? '—'}`, { width: W, align: 'center' });

    if (a.status === 'REVOKED') {
      doc.moveDown(0.6);
      doc.font('Helvetica-Bold').fontSize(12).fillColor(RED).text(`REVOGADA em ${dt(a.revokedAt)} por ${a.revokedByName ?? '—'}`, { width: W, align: 'center' });
      doc.font('Helvetica').fontSize(10).text(`Motivo: ${a.revokeReason ?? '—'}`, { width: W, align: 'center' });
    }

    const field = (label: string, value: string) => {
      doc.moveDown(0.7);
      doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED).text(label.toUpperCase(), M, doc.y, { width: W });
      doc.font('Helvetica').fontSize(11).fillColor(DARK).text(value || '—', M, doc.y + 2, { width: W });
    };
    doc.moveDown(1);
    field('Empresa executora (rede credenciada)', `${a.providerName} · CNPJ ${cnpj(a.providerDocument)}`);
    field('Ordem de Serviço', `OS nº ${a.workOrderNumber ?? '—'}`);
    field('Objeto autorizado', a.object);
    field('Local de execução', a.location ?? '—');
    field(
      'Valor autorizado',
      a.amount == null ? 'Sem orçamento vinculado' : `${brl(Number(a.amount))}${a.budgetNumber ? ` (orçamento nº ${a.budgetNumber}, aprovado)` : ''}`
    );
    field('Prazo para execução', a.deadlineAt ? dt(a.deadlineAt).slice(0, 10) : 'Conforme o prazo da OS');
    if (a.notes) field('Observações', a.notes);

    doc.moveDown(1.2);
    doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.moveDown(0.6);
    doc.font('Helvetica').fontSize(10).fillColor(DARK).text(
      `Fica a empresa acima autorizada a iniciar a execução do serviço descrito, vinculado à Ordem de Serviço indicada.`,
      M,
      doc.y,
      { width: W }
    );
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(10).text(`Autorizado por: ${a.authorizedByName ?? '—'}${a.authorizedByRole ? ` (${a.authorizedByRole})` : ''}`);
    doc.font('Helvetica').text(`Data e hora: ${dt(a.authorizedAt)}`);
    doc.text(`Registro eletrônico: ${a.id}`);
    if (a.firstViewedAt) doc.text(`Ciência da credenciada: ${dt(a.firstViewedAt)} (${a.firstViewedByName ?? '—'})`);

    doc.fillColor(MUTED).fontSize(7.5).text(
      `Documento gerado pelo Gennesis Conecta em ${dt(new Date())}. O ato está registrado na plataforma e na trilha de auditoria.`,
      M,
      780,
      { width: W, align: 'center' }
    );
    doc.end();
  });
}
