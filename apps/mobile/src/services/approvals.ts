import api from './api';
import { readApiData } from './http';
import type { DpRequest } from './dpRequests';

export type ApprovalPhase = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';

export type ApprovalNotificationCounts = {
  dp: number;
  fd: number;
  fuel: number;
  oc: number;
  rm: number;
  espelhoMirrors?: number;
  total: number;
};

export type FuelApprovalRow = {
  id: string;
  displayNumber?: number | null;
  requestedAt?: string;
  refuelDate?: string;
  route?: string;
  driverName?: string;
  vehiclePlate?: string;
  vehicleDescription?: string | null;
  observations?: string | null;
  status: string;
  costCenter?: string | null;
  requester?: { id: string; name: string; email?: string } | null;
  contract?: { id: string; name?: string; number?: string } | null;
};

export type FdApprovalRow = {
  id: string;
  status: string;
  createdAt?: string;
  displayNumber?: number | null;
  codFichaDemanda?: string | null;
  codigoPedido?: string | null;
  solicitanteNome?: string | null;
  solicitante?: { id: string; name: string } | null;
  contratoNome?: string | null;
  contrato?: { id: string; name?: string; number?: string } | null;
  obra?: string | null;
  polo?: string | null;
  numMovRm?: string | null;
  idMovRm?: string | null;
  scNumero?: string | null;
  scId?: string | null;
  ocId?: string | null;
  faturamentoEstimado?: number | string | null;
  custoEstimado?: number | string | null;
  observacao?: string | null;
  dataHora?: string | null;
  /** Origem no orçamento e aprovador: a FD lançada pelo orçamento não passa por aprovação. */
  /** Etapa de compras depois de aprovada: QUOTATION, PURCHASE_REQUEST, SUPPLIES, FINISHED, CANCELLED… */
  purchaseStatus?: string | null;
  orcamentoId?: string | null;
  managerApproverNome?: string | null;
  managerRejectionComment?: string | null;
  /** Arquivos da FD (orçamento, ficha, ordem de compra e outros). */
  anexos?: Array<{ id?: string; name?: string; url?: string; kind?: string; descricao?: string }> | null;
};

export type RmApprovalRow = {
  id: string;
  displayNumber?: number | null;
  status: string;
  createdAt?: string;
  urgency?: string | null;
  requester?: { id: string; name: string } | null;
  costCenter?: { id: string; name?: string; code?: string | null } | null;
  contract?: { id: string; name?: string; number?: string } | null;
  itemsCount?: number | null;
};

export type OcApprovalRow = {
  id: string;
  displayNumber?: number | null;
  status: string;
  createdAt?: string;
  supplierName?: string | null;
  totalValue?: number | null;
  materialRequest?: {
    costCenter?: { id: string; name?: string } | null;
    requester?: { id: string; name: string } | null;
  } | null;
};

export type MedicaoApprovalRow = {
  id: string;
  displayNumber?: number | null;
  empreiteiroId: string;
  status: string;
  measurementDate?: string | null;
  executedAmount?: number | null;
  approvedBy?: string | null;
  contratoNome?: string | null;
  empreiteiro?: {
    id?: string;
    name?: string;
    contratoNome?: string | null;
  } | null;
  notes?: string | null;
  /** Dia da entrega (YYYY-MM-DD). */
  workDate?: string | null;
  description?: string | null;
  confirmedBy?: string | null;
  /** Contrato do sistema (obra). */
  obraContratoNome?: string | null;
  centroCustoNome?: string | null;
  workers?: Array<{ id: string; name: string }>;
  photos?: Array<{ url: string; name?: string }>;
  teamPhoto?: { url?: string } | null;
  serviceFinance?: {
    contractValue: number;
    executedTotal: number;
    paidTotal: number;
    installmentsCount: number;
    installmentsPaid: number;
  } | null;
};

export type AditivoApprovalRow = {
  id: string;
  number: number;
  status: string;
  reason?: string | null;
  effectiveDate?: string | null;
  amount?: number | null;
  servicesAdded?: string | null;
  servicesRemoved?: string | null;
  createdAt?: string | null;
  createdByName?: string | null;
  empreiteiroId: string;
  empreiteiroContractId: string;
  serviceName?: string | null;
  empreiteiro?: { id?: string; name?: string; specialty?: string | null } | null;
  /** Contrato do sistema (obra). */
  obraContratoNome?: string | null;
  centroCustoNome?: string | null;
  files?: Array<{ url: string; name?: string }>;
  paymentMode?: 'new' | 'redistribute';
  installments?: number[];
};

function phaseQuery(phase: ApprovalPhase): string {
  return `phase=${encodeURIComponent(phase)}`;
}

/** Pendentes que aparecem na folha de Aprovações (RM, OC e Medições seguem só pela web). */
export function approvalsPendingTotal(counts?: Partial<ApprovalNotificationCounts> | null): number {
  if (!counts) return 0;
  return (
    Number(counts.dp || 0) + Number(counts.fd || 0) + Number(counts.fuel || 0)
  );
}

export async function fetchApprovalNotificationCounts(): Promise<ApprovalNotificationCounts> {
  const res = await api.get('/api/approvals/notification-counts');
  const data = await readApiData<ApprovalNotificationCounts>(res);
  return (
    data ?? {
      dp: 0,
      fd: 0,
      fuel: 0,
      oc: 0,
      rm: 0,
      total: 0,
    }
  );
}

export async function fetchDpApprovals(phase: ApprovalPhase = 'PENDING'): Promise<DpRequest[]> {
  const res = await api.get(`/api/solicitacoes-dp/aprovacoes?${phaseQuery(phase)}`);
  return (await readApiData<DpRequest[]>(res)) || [];
}

export async function approveDpRequest(id: string, comment = ''): Promise<void> {
  const res = await api.put(`/api/solicitacoes-dp/${id}/manager-approve`, { comment });
  await readApiData(res);
}

export async function rejectDpRequest(id: string, comment: string): Promise<void> {
  const res = await api.put(`/api/solicitacoes-dp/${id}/manager-reject`, { comment });
  await readApiData(res);
}

export async function fetchFuelApprovals(phase: ApprovalPhase = 'PENDING'): Promise<FuelApprovalRow[]> {
  const res = await api.get(`/api/fuel-refuel-requests/aprovacoes?${phaseQuery(phase)}`);
  return (await readApiData<FuelApprovalRow[]>(res)) || [];
}

export async function approveFuelRequest(id: string, comment = ''): Promise<void> {
  const res = await api.put(`/api/fuel-refuel-requests/${id}/manager-approve`, { comment });
  await readApiData(res);
}

export async function rejectFuelRequest(id: string, comment: string): Promise<void> {
  const res = await api.put(`/api/fuel-refuel-requests/${id}/manager-reject`, { reason: comment, comment });
  await readApiData(res);
}

/** Lista de Fichas de Demanda (as mesmas do site, só as dos contratos que a pessoa pode ver). */
export async function fetchFdList(params: { search?: string; status?: string } = {}): Promise<FdApprovalRow[]> {
  // resumo=1: o servidor pula as contas por ficha que só o site usa (custo real, OS/pasta, total pago).
  const q = new URLSearchParams({ resumo: '1' });
  if (params.search?.trim()) q.set('search', params.search.trim());
  if (params.status && params.status !== 'ALL') q.set('status', params.status);
  const qs = q.toString();
  const res = await api.get(`/api/demand-sheet-approvals${qs ? `?${qs}` : ''}`);
  return (await readApiData<FdApprovalRow[]>(res)) || [];
}

export async function fetchFdApprovals(phase: ApprovalPhase = 'PENDING'): Promise<FdApprovalRow[]> {
  const res = await api.get(`/api/demand-sheet-approvals/aprovacoes?${phaseQuery(phase)}`);
  return (await readApiData<FdApprovalRow[]>(res)) || [];
}

export async function approveFdRequest(id: string, comment = ''): Promise<void> {
  const res = await api.put(`/api/demand-sheet-approvals/${id}/manager-approve`, { comment });
  await readApiData(res);
}

export async function rejectFdRequest(id: string, comment: string): Promise<void> {
  const res = await api.put(`/api/demand-sheet-approvals/${id}/manager-reject`, { comment });
  await readApiData(res);
}

export async function fetchRmApprovals(status = 'PENDING'): Promise<RmApprovalRow[]> {
  const q = new URLSearchParams({ status, summary: '1', limit: '200' });
  const res = await api.get(`/api/material-requests?${q.toString()}`);
  const data = await readApiData<RmApprovalRow[] | { items?: RmApprovalRow[] }>(res);
  if (Array.isArray(data)) return data;
  return data?.items || [];
}

export async function approveRmRequest(id: string): Promise<void> {
  const res = await api.patch(`/api/material-requests/${id}/status`, { status: 'APPROVED' });
  await readApiData(res);
}

export async function rejectRmRequest(id: string, comment: string): Promise<void> {
  const res = await api.patch(`/api/material-requests/${id}/status`, {
    status: 'CANCELLED',
    comment,
  });
  await readApiData(res);
}

export async function fetchOcApprovals(): Promise<OcApprovalRow[]> {
  const res = await api.get('/api/purchase-orders?limit=500&summary=1');
  const data = await readApiData<OcApprovalRow[] | { items?: OcApprovalRow[] }>(res);
  if (Array.isArray(data)) return data;
  return data?.items || [];
}

export async function approveOcRequest(id: string, nextStatus: string): Promise<void> {
  const res = await api.patch(`/api/purchase-orders/${id}/status`, { status: nextStatus });
  await readApiData(res);
}

export async function rejectOcRequest(id: string, comment: string): Promise<void> {
  const res = await api.patch(`/api/purchase-orders/${id}/status`, {
    status: 'CANCELLED',
    comment,
  });
  await readApiData(res);
}

export async function fetchMedicaoApprovals(): Promise<MedicaoApprovalRow[]> {
  const res = await api.get('/api/empreiteiros/daily-measurements/pending?includeReviewed=1');
  return (await readApiData<MedicaoApprovalRow[]>(res)) || [];
}

export async function approveMedicao(
  empreiteiroId: string,
  id: string,
  amount: number,
): Promise<void> {
  const res = await api.post(
    `/api/empreiteiros/${empreiteiroId}/daily-measurements/${id}/approve`,
    { amount },
  );
  await readApiData(res);
}

export async function returnMedicao(
  empreiteiroId: string,
  id: string,
  note: string,
): Promise<void> {
  const res = await api.post(
    `/api/empreiteiros/${empreiteiroId}/daily-measurements/${id}/return`,
    { note },
  );
  await readApiData(res);
}

export async function fetchAditivoApprovals(): Promise<AditivoApprovalRow[]> {
  const res = await api.get('/api/empreiteiros/addenda/pending');
  return (await readApiData<AditivoApprovalRow[]>(res)) || [];
}

export async function approveAditivo(
  empreiteiroId: string,
  linkId: string,
  addendumId: string,
): Promise<void> {
  const res = await api.post(
    `/api/empreiteiros/${empreiteiroId}/contracts/${linkId}/addenda/${addendumId}/approve`,
    {},
  );
  await readApiData(res);
}

export async function returnAditivo(
  empreiteiroId: string,
  linkId: string,
  addendumId: string,
  note: string,
): Promise<void> {
  const res = await api.post(
    `/api/empreiteiros/${empreiteiroId}/contracts/${linkId}/addenda/${addendumId}/return`,
    { note },
  );
  await readApiData(res);
}

/** Quantas medições e aditivos de empreita aguardam o aprovador (a API já filtra pelo escopo dele). */
export async function fetchEmpreiteiroPendingCount(): Promise<number> {
  const [medicoes, aditivos] = await Promise.all([
    fetchMedicaoApprovals().catch(() => [] as MedicaoApprovalRow[]),
    fetchAditivoApprovals().catch(() => [] as AditivoApprovalRow[]),
  ]);
  const pendingMedicoes = medicoes.filter(
    (m) => m.status !== 'APPROVED' && m.status !== 'CORRECTION',
  ).length;
  return pendingMedicoes + aditivos.length;
}

export function ocPendingStatusesForUser(opts: {
  canCompras: boolean;
  canGestor: boolean;
  canDiretoria: boolean;
}): string[] {
  const out: string[] = [];
  if (opts.canCompras) out.push('PENDING_COMPRAS', 'DRAFT');
  if (opts.canGestor) out.push('PENDING');
  if (opts.canDiretoria) out.push('PENDING_DIRETORIA');
  return out;
}

export function nextOcApproveStatus(status: string): string | null {
  if (status === 'DRAFT' || status === 'PENDING_COMPRAS') return 'PENDING';
  if (status === 'PENDING') return 'PENDING_DIRETORIA';
  if (status === 'PENDING_DIRETORIA') return 'APPROVED';
  return null;
}
