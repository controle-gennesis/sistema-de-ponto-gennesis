import { PERMISSION_ACCESS_ACTION, pathToModuleKey } from '@sistema-ponto/permission-modules';
import { prisma } from './prisma';
import { metaWhatsApp } from '../services/MetaWhatsAppService';
import { sendPushToUsers } from '../services/PushNotificationService';
import { DP_APPROVE_MODULE_KEY } from './dpApprovalAccess';
import { isDfAdmLocalLabel, sanitizeDpApprovalSectors, sectorSolicitanteMatches } from './dpApprovalSectors';
import { OC_APPROVE_COMPRAS_MODULE_KEY, OC_APPROVE_DIRETORIA_MODULE_KEY } from './ocApprovalAccess';
import { RM_APPROVE_MODULE_KEY } from './rmApprovalAccess';
import { CONTRACTS_MODULE_KEY } from './contractAccess';
import { getGestorUserIdsForCostCenter } from './contractGestorApprovalAccess';
import { MAPA_COTACAO_MODULE_KEY } from './rmApprovalAccess';
import { assertCostCenterAllowedForOcRmUser } from './unbCostCenterScope';

/** Igual ao gate de acesso da página Fila de Abastecimento (usePermissions.ts). */
const FUEL_SUPPLIES_QUEUE_MODULE_KEY = pathToModuleKey('/ponto/solicitacoes-combustivel');

/** Idioma cadastrado nos templates no Meta Business Manager. */
const TEMPLATE_LANGUAGE = 'pt_BR';

/**
 * Templates aprovados no Meta Business Manager (WhatsApp Manager > Modelos de mensagem).
 * Usar template — em vez de texto livre — é o que permite avisar alguém que nunca
 * conversou com o bot, ou que não fala há mais de 24h (fora dessa janela, a Meta bloqueia
 * mensagem de texto livre iniciada pela empresa).
 */
type ApprovalTemplateName =
  | 'nova_solicitacao_pendente'
  | 'solicitacao_aprovada'
  | 'solicitacao_rejeitada'
  | 'solicitacao_cancelada';

/**
 * Avisos de aprovação por WhatsApp (nova_solicitacao_pendente, solicitacao_aprovada,
 * solicitacao_rejeitada, solicitacao_cancelada) estão DESLIGADOS.
 * Para religar, defina WHATSAPP_APPROVAL_NOTIFICATIONS=on no ambiente do backend.
 */
function approvalWhatsAppEnabled(): boolean {
  return (process.env.WHATSAPP_APPROVAL_NOTIFICATIONS || '').trim().toLowerCase() === 'on';
}

/** Envia sem lançar — falha de WhatsApp nunca deve derrubar a criação/decisão da solicitação. */
async function sendApprovalTemplate(
  phone: string,
  template: ApprovalTemplateName,
  bodyParams: string[]
): Promise<void> {
  if (!approvalWhatsAppEnabled()) return;
  try {
    await metaWhatsApp.sendTemplate(phone, template, TEMPLATE_LANGUAGE, bodyParams);
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao enviar WhatsApp:', err);
  }
}

/** Telefones (Employee.phone) únicos e não vazios de uma lista de userIds. */
async function resolvePhonesForUserIds(userIds: string[]): Promise<string[]> {
  if (!approvalWhatsAppEnabled()) return [];
  const uniqueIds = [...new Set(userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const employees = await prisma.employee.findMany({
    where: { userId: { in: uniqueIds }, phone: { not: null } },
    select: { phone: true },
  });
  return [...new Set(employees.map((e) => e.phone!.trim()).filter(Boolean))];
}

/** Nome de exibição do ator (aprovador/rejeitador), pra usar em mensagens de broadcast. */
export async function resolveActorName(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return user?.name?.trim() || 'alguém';
}

/**
 * Linha "Aprovada por Fulano." — ou "Você aprovou esta solicitação." quando o aprovador é o
 * próprio solicitante (ex.: admin que aprova o próprio pedido).
 */
export async function buildApprovedByLine(
  requesterUserId: string,
  approverUserId: string
): Promise<string> {
  if (approverUserId === requesterUserId) return 'Você aprovou esta solicitação.';
  const approver = await prisma.user.findUnique({
    where: { id: approverUserId },
    select: { name: true },
  });
  const name = approver?.name?.trim();
  return name ? `Aprovada por ${name}.` : 'Solicitação aprovada.';
}

/**
 * Linha "Cancelada por Fulano." — ou "Você cancelou esta solicitação." quando quem cancelou
 * é o próprio solicitante.
 */
async function buildCancelledByLine(requesterUserId: string, actorUserId: string): Promise<string> {
  if (actorUserId === requesterUserId) return 'Você cancelou esta solicitação.';
  const actor = await prisma.user.findUnique({
    where: { id: actorUserId },
    select: { name: true },
  });
  const name = actor?.name?.trim();
  return name ? `Cancelada por ${name}.` : 'Solicitação cancelada.';
}

/** Avisa o solicitante original (Employee.phone) que a solicitação dele foi aprovada. Nunca lança. */
export async function notifyRequesterApprovedWhatsApp(params: {
  requesterUserId: string;
  approverUserId: string;
  subjectLine: string;
}): Promise<void> {
  try {
    const employee = await prisma.employee.findFirst({
      where: { userId: params.requesterUserId, phone: { not: null } },
      select: { phone: true },
    });
    const phone = employee?.phone?.trim();
    if (!phone) return;
    const approvedLine = await buildApprovedByLine(params.requesterUserId, params.approverUserId);
    await sendApprovalTemplate(phone, 'solicitacao_aprovada', [params.subjectLine, approvedLine]);
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao notificar aprovação ao solicitante:', err);
  }
}

/** Avisa o solicitante original (Employee.phone) que a solicitação dele foi cancelada. Nunca lança. */
export async function notifyRequesterCancelledWhatsApp(params: {
  requesterUserId: string;
  actorUserId: string;
  subjectLine: string;
}): Promise<void> {
  try {
    const employee = await prisma.employee.findFirst({
      where: { userId: params.requesterUserId, phone: { not: null } },
      select: { phone: true },
    });
    const phone = employee?.phone?.trim();
    if (!phone) return;
    const cancelledLine = await buildCancelledByLine(params.requesterUserId, params.actorUserId);
    await sendApprovalTemplate(phone, 'solicitacao_cancelada', [params.subjectLine, cancelledLine]);
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao notificar cancelamento ao solicitante:', err);
  }
}

/** «OC-2026-0042» / «REQ-2026-0042» → «#42»: só o número sequencial, sem prefixo nem ano. */
export function shortSeqNumber(code: string | null | undefined): string {
  const raw = String(code ?? '').trim();
  const digits = raw.match(/(\d+)\s*$/)?.[1];
  if (!digits) return raw || '—';
  return `#${digits.replace(/^0+(?=\d)/, '')}`;
}

/** «Pedido de ferramentas #84» → tipo «Pedido de ferramentas» e número «#84». */
function splitTypeAndNumber(firstPart: string): { type: string; number: string } | null {
  const m = firstPart.match(/^(.*?)\s+(#\S.*)$/);
  return m ? { type: m[1].trim(), number: m[2].trim() } : null;
}

/**
 * Texto do push em linhas. «Pedido de ferramentas #84 · Solicitante: Fulano · Contrato: X» vira:
 *   Solicitação #84
 *   Fulano
 *   X
 * O tipo vai no título da notificação (ver pushTitleFromSubjectLine).
 */
function pushBodyFromSubjectLine(subjectLine: string): string {
  const parts = subjectLine
    .split(/\s+[·—–]\s+/)
    .map((part) => part.replace(/^(Motorista|Solicitante|Obra|Fornecedor|Contrato):\s*/i, '').trim())
    .filter(Boolean);
  const head = parts.length ? splitTypeAndNumber(parts[0]) : null;
  if (head) parts[0] = `Solicitação ${head.number}`;
  return parts.join('\n');
}

/** Título padrão quando quem chama não define um: «Pedido de ferramentas para aprovar». */
function pushTitleFromSubjectLine(subjectLine: string): string {
  const first = subjectLine.split(/\s+[·—–]\s+/)[0]?.trim() ?? '';
  const head = splitTypeAndNumber(first);
  return head ? `${head.type} para aprovar` : 'Nova solicitação para aprovar';
}

/**
 * Avisa os aprovadores de uma nova pendência: push no celular (app) sempre; WhatsApp
 * (template «nova_solicitacao_pendente») só se estiver ligado e houver telefone cadastrado. Nunca lança.
 */
export async function notifyNewPendingApprovalWhatsApp(
  userIds: string[],
  subjectLine: string,
  options?: { title?: string }
): Promise<void> {
  // Push no app: independe do interruptor do WhatsApp.
  void sendPushToUsers(userIds, {
    title: options?.title ?? pushTitleFromSubjectLine(subjectLine),
    body: pushBodyFromSubjectLine(subjectLine),
    data: { kind: 'approval-pending' },
  });
  try {
    const phones = await resolvePhonesForUserIds(userIds);
    if (phones.length === 0) return;
    await Promise.allSettled(
      phones.map((phone) => sendApprovalTemplate(phone, 'nova_solicitacao_pendente', [subjectLine]))
    );
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao resolver aprovadores (nova pendência):', err);
  }
}

/**
 * Avisa (template «solicitacao_aprovada» ou «solicitacao_rejeitada») todo mundo com telefone
 * cadastrado nos userIds dados sobre a decisão tomada. Nunca lança.
 */
export async function notifyApprovalDecisionWhatsApp(
  userIds: string[],
  subjectLine: string,
  decisionLine: string,
  approved: boolean
): Promise<void> {
  try {
    const phones = await resolvePhonesForUserIds(userIds);
    if (phones.length === 0) return;
    const template: ApprovalTemplateName = approved ? 'solicitacao_aprovada' : 'solicitacao_rejeitada';
    await Promise.allSettled(
      phones.map((phone) => sendApprovalTemplate(phone, template, [subjectLine, decisionLine]))
    );
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao resolver aprovadores (decisão):', err);
  }
}

async function userIdsWithModule(module: string): Promise<string[]> {
  const rows = await prisma.userPermission.findMany({
    where: { module, action: PERMISSION_ACCESS_ACTION, allowed: true },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

/** Aprovadores da fila «Solicitações Internas» (DP) para o contrato/CC e tipo da nova solicitação. */
export async function getDpApprovalNotifyUserIds(params: {
  contractId: string | null;
  costCenterId: string;
  isSensitive: boolean;
  sectorSolicitante: string | null;
}): Promise<string[]> {
  if (params.isSensitive) {
    const rows = await prisma.userRestrictedDpApprovalCostCenter.findMany({
      where: { costCenterId: params.costCenterId },
      select: {
        userId: true,
        allowedSectors: true,
        costCenter: { select: { name: true, code: true } },
      },
    });
    return rows
      .filter((row) => {
        const isDfAdmLocal = isDfAdmLocalLabel(row.costCenter?.name, row.costCenter?.code);
        const allowedSectors = sanitizeDpApprovalSectors(row.allowedSectors);
        if (!isDfAdmLocal || allowedSectors.length === 0) return true;
        return sectorSolicitanteMatches(allowedSectors, params.sectorSolicitante);
      })
      .map((row) => row.userId);
  }

  const [approveIds, contractsModuleIds] = await Promise.all([
    userIdsWithModule(DP_APPROVE_MODULE_KEY),
    userIdsWithModule(CONTRACTS_MODULE_KEY),
  ]);
  const eligible = new Set(approveIds.filter((id) => contractsModuleIds.includes(id)));
  if (eligible.size === 0) return [];

  const contracts = await prisma.contract.findMany({
    where: { costCenterId: params.costCenterId },
    select: { id: true },
  });
  const contractIds = new Set(contracts.map((c) => c.id));
  if (params.contractId) contractIds.add(params.contractId);
  if (contractIds.size === 0) return [];

  const rows = await prisma.userContractPermission.findMany({
    // Só quem tem o contrato Liberado: a linha de permissão pode existir sem isso (ex.: só Comprador).
    where: { userId: { in: [...eligible] }, contractId: { in: [...contractIds] }, accessLiberado: true },
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}

/** Aprovadores da fila «Fichas de Demanda» para o contrato. */
export async function getFdApprovalNotifyUserIds(contractId: string): Promise<string[]> {
  const rows = await prisma.userFdApprovalContract.findMany({
    where: { contractId },
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}

/** Aprovadores da fila «Requisições de Materiais» para o centro de custo. */
export async function getRmApprovalNotifyUserIds(costCenterId: string): Promise<string[]> {
  const [fullAccessIds, gestorIds] = await Promise.all([
    userIdsWithModule(RM_APPROVE_MODULE_KEY),
    getGestorUserIdsForCostCenter(costCenterId),
  ]);
  return [...new Set([...fullAccessIds, ...gestorIds])];
}

/** Aprovadores da fila «Ordens de Compra» na fase indicada. */
export async function getOcApprovalNotifyUserIds(params: {
  phase: 'compras' | 'gestor' | 'diretoria';
  costCenterId?: string | null;
}): Promise<string[]> {
  if (params.phase === 'compras') return userIdsWithModule(OC_APPROVE_COMPRAS_MODULE_KEY);
  if (params.phase === 'diretoria') return userIdsWithModule(OC_APPROVE_DIRETORIA_MODULE_KEY);

  if (!params.costCenterId) return [];
  return getGestorUserIdsForCostCenter(params.costCenterId);
}

/** Aprovadores da fila «Abastecimento» (fase gestor) para o contrato. */
export async function getFuelApprovalNotifyUserIds(contractId: string): Promise<string[]> {
  const rows = await prisma.userFuelApprovalContract.findMany({
    where: { contractId },
    select: { userId: true },
  });
  return [...new Set(rows.map((r) => r.userId))];
}

/** Todo mundo com acesso a uma página de fila do Suprimentos/Frota: quem tem o módulo + administradores. */
async function getQueueAccessUserIds(moduleKey: string): Promise<string[]> {
  const [permitted, admins] = await Promise.all([
    userIdsWithModule(moduleKey),
    prisma.employee.findMany({
      where: { position: { equals: 'administrador', mode: 'insensitive' } },
      select: { userId: true },
    }),
  ]);
  return [...new Set([...permitted, ...admins.map((a) => a.userId)])];
}

/** Aviso no celular de quem gerencia a fila: pedido novo esperando análise (Suprimentos / Frota). */
async function notifyQueueManagers(moduleKey: string, title: string, subjectLine: string): Promise<void> {
  try {
    const ids = await getQueueAccessUserIds(moduleKey);
    if (ids.length === 0) return;
    await notifyNewPendingApprovalWhatsApp(ids, subjectLine, { title });
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao avisar a fila de gerenciamento:', err);
  }
}

/** Pessoa pediu atendimento humano no WhatsApp: avisa quem tem acesso à Central de Atendimentos. */
export async function notifyCentralWaiting(subjectLine: string): Promise<void> {
  try {
    const rows = await prisma.employee.findMany({
      where: { department: { contains: 'projetos', mode: 'insensitive' } },
      select: { userId: true },
    });
    const ids = [...new Set(rows.map((r) => r.userId))];
    if (ids.length === 0) return;
    await notifyNewPendingApprovalWhatsApp(ids, subjectLine, { title: 'Atendimento pendente' });
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao avisar a Central de Atendimentos:', err);
  }
}

/** Ficha de demanda aprovada, esperando o Suprimentos gerenciar (página Fichas de Demanda). */
export function notifyFdWaitingSupplies(subjectLine: string): Promise<void> {
  return notifyQueueManagers(
    pathToModuleKey('/ponto/fds-aprovadas'),
    'Nova ficha de demanda pendente',
    subjectLine
  );
}

/** Pedido de ferramentas novo na fila do Suprimentos. */
export function notifyToolRentalWaitingSupplies(subjectLine: string): Promise<void> {
  return notifyQueueManagers(
    pathToModuleKey('/ponto/solicitacoes-ferramentas'),
    'Pedido de ferramentas pendente',
    subjectLine
  );
}

/** Reserva de veículo nova na fila da Gestão da Frota. */
export function notifyFleetReservationWaiting(subjectLine: string): Promise<void> {
  return notifyQueueManagers(
    pathToModuleKey('/ponto/solicitacoes-reserva-veiculos'),
    'Nova reserva de veículo pendente',
    subjectLine
  );
}

/** Todo mundo com acesso à página Fila de Abastecimento (mesmo gate de usePermissions.ts). */
export async function getFuelSuppliesQueueAccessUserIds(): Promise<string[]> {
  const [permitted, admins] = await Promise.all([
    userIdsWithModule(FUEL_SUPPLIES_QUEUE_MODULE_KEY),
    prisma.employee.findMany({
      where: { position: { equals: 'administrador', mode: 'insensitive' } },
      select: { userId: true },
    }),
  ]);
  return [...new Set([...permitted, ...admins.map((a) => a.userId)])];
}

/**
 * Avisa (app e navegador, sem WhatsApp) quem trabalha no Mapa de Cotação do contrato da RM
 * que um item foi devolvido ou cancelado. Quem fez a ação não é avisado. Nunca lança.
 */
export async function notifyMapaCotacaoItemReturned(params: {
  costCenterId: string | null | undefined;
  actorUserId: string;
  cancelled: boolean;
  subjectLine: string;
}): Promise<void> {
  try {
    if (!params.costCenterId) return;
    const [permitted, compradores] = await Promise.all([
      userIdsWithModule(MAPA_COTACAO_MODULE_KEY),
      prisma.userContractPermission.findMany({
        where: { accessComprador: true },
        select: { userId: true },
      }),
    ]);
    const candidates = [...new Set([...permitted, ...compradores.map((c) => c.userId)])].filter(
      (id) => id !== params.actorUserId,
    );
    const recipients: string[] = [];
    for (const id of candidates) {
      try {
        await assertCostCenterAllowedForOcRmUser(id, false, params.costCenterId, {
          paraMapaCotacao: true,
        });
        recipients.push(id);
      } catch {
        // fora do contrato: não avisa
      }
    }
    if (recipients.length === 0) return;
    void sendPushToUsers(recipients, {
      title: params.cancelled ? 'Mapa de Cotação: item cancelado' : 'Mapa de Cotação: item devolvido',
      body: pushBodyFromSubjectLine(params.subjectLine),
      data: { kind: 'mapa-cotacao-devolucao' },
    });
  } catch (err) {
    console.error('[ApprovalWhatsAppNotify] Falha ao avisar o Mapa de Cotação:', err);
  }
}
