import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { GestaoOsAccessContext, isGestaoOsManager, workOrderVisibilityWhere } from './gestaoOsAccess';
import { parseMeasurements } from './gestaoOsSchedule';

/**
 * API de dados para BI (POC E2, req 45). Tabelas planas, com identificadores que ligam uma à outra,
 * tipos fixos (texto, número, data e hora, lógico) e a mesma abrangência do usuário dono do token.
 * Somente leitura. O catálogo (GET /v1) descreve campos, tipos e relacionamentos.
 */

export type BiType = 'text' | 'number' | 'datetime' | 'boolean';
export type BiField = { name: string; type: BiType; description: string; references?: string };
export type BiTable = { id: string; label: string; description: string; fields: BiField[] };
type Row = Record<string, string | number | boolean | null>;

const f = (name: string, type: BiType, description: string, references?: string): BiField => ({ name, type, description, ...(references ? { references } : {}) });
const UPDATED = f('atualizado_em', 'datetime', 'Última alteração do registro (use em ?atualizadoDesde= para atualizar só o que mudou)');

export const BI_TABLES: BiTable[] = [
  {
    id: 'ordens-servico',
    label: 'Ordens de serviço',
    description: 'Uma linha por chamado/OS, com situação, valores aprovados e chaves para as outras tabelas.',
    fields: [
      f('id', 'text', 'Identificador da OS'),
      f('numero_chamado', 'number', 'Número do chamado'),
      f('numero_os', 'number', 'Número da OS (após a primeira análise)'),
      f('origem', 'text', 'Canal de entrada'),
      f('situacao', 'text', 'Situação atual'),
      f('prioridade', 'text', 'Prioridade'),
      f('tipo_manutencao', 'text', 'Corretiva, preventiva ou preditiva'),
      f('tipo_servico', 'text', 'Tipo de intervenção (categoria)'),
      f('descricao', 'text', 'Descrição'),
      f('imovel_id', 'text', 'Imóvel', 'imoveis.id'),
      f('unidade_id', 'text', 'Unidade do imóvel', 'imoveis.unidade_id'),
      f('centro_custo_id', 'text', 'Centro de custo do imóvel', 'centros-custo.id'),
      f('credenciada_id', 'text', 'Empresa executora', 'credenciadas.id'),
      f('empenho_numero', 'text', 'Empenho vinculado'),
      f('aberta_em', 'datetime', 'Abertura'),
      f('prazo_em', 'datetime', 'Prazo (SLA)'),
      f('concluida_em', 'datetime', 'Conclusão'),
      f('encerrada_em', 'datetime', 'Encerramento'),
      f('valor_orcado_aprovado', 'number', 'Soma dos orçamentos aprovados (R$)'),
      f('valor_medido_aprovado', 'number', 'Soma das medições aprovadas (R$)'),
      UPDATED
    ]
  },
  {
    id: 'prazos',
    label: 'Prazos',
    description: 'Controle de prazo de cada OS: previsto, realizado e atraso.',
    fields: [
      f('os_id', 'text', 'OS', 'ordens-servico.id'),
      f('numero_chamado', 'number', 'Número do chamado'),
      f('situacao', 'text', 'Situação atual'),
      f('aberta_em', 'datetime', 'Abertura'),
      f('prazo_em', 'datetime', 'Prazo previsto'),
      f('concluida_em', 'datetime', 'Conclusão'),
      f('encerrada_em', 'datetime', 'Encerramento'),
      f('em_andamento', 'boolean', 'Ainda não concluída nem cancelada'),
      f('atrasada', 'boolean', 'Prazo vencido sem conclusão, ou concluída depois do prazo'),
      f('dias_atraso', 'number', 'Dias de atraso (0 quando no prazo)'),
      UPDATED
    ]
  },
  {
    id: 'medicoes',
    label: 'Medições',
    description: 'Uma linha por medição lançada (boletim), com valor, situação e chaves da OS.',
    fields: [
      f('id', 'text', 'Identificador da medição'),
      f('os_id', 'text', 'OS', 'ordens-servico.id'),
      f('numero', 'number', 'Número da medição na OS'),
      f('imovel_id', 'text', 'Imóvel', 'imoveis.id'),
      f('credenciada_id', 'text', 'Empresa executora', 'credenciadas.id'),
      f('periodo_inicio', 'datetime', 'Início do período medido'),
      f('periodo_fim', 'datetime', 'Fim do período medido'),
      f('situacao', 'text', 'Aguardando aprovação, aprovada ou rejeitada'),
      f('valor', 'number', 'Valor da medição (R$)'),
      f('empenho_numero', 'text', 'Empenho que pagou a medição aprovada'),
      f('lancada_em', 'datetime', 'Lançamento'),
      f('decidida_em', 'datetime', 'Aprovação ou rejeição'),
      UPDATED
    ]
  },
  {
    id: 'despesas',
    label: 'Despesas',
    description: 'Valores aprovados: orçamentos aprovados e medições aprovadas ou pendentes, uma linha por lançamento.',
    fields: [
      f('id', 'text', 'Identificador do lançamento'),
      f('tipo', 'text', 'ORCAMENTO_APROVADO, MEDICAO_APROVADA ou MEDICAO_PENDENTE'),
      f('os_id', 'text', 'OS', 'ordens-servico.id'),
      f('imovel_id', 'text', 'Imóvel', 'imoveis.id'),
      f('centro_custo_id', 'text', 'Centro de custo', 'centros-custo.id'),
      f('credenciada_id', 'text', 'Empresa executora', 'credenciadas.id'),
      f('contrato_id', 'text', 'Contrato (quando o orçamento aponta um)'),
      f('empenho_numero', 'text', 'Empenho'),
      f('valor', 'number', 'Valor (R$)'),
      f('data', 'datetime', 'Data do lançamento'),
      UPDATED
    ]
  },
  {
    id: 'imoveis',
    label: 'Imóveis',
    description: 'Cadastro de imóveis (prédios) dentro da abrangência do token.',
    fields: [
      f('id', 'text', 'Identificador do imóvel'),
      f('nome', 'text', 'Nome'),
      f('codigo', 'text', 'Código'),
      f('unidade_id', 'text', 'Unidade'),
      f('unidade', 'text', 'Nome da unidade'),
      f('centro_custo_id', 'text', 'Centro de custo', 'centros-custo.id'),
      f('tipo_posse', 'text', 'Próprio, alugado, cedido ou outro'),
      f('area_m2', 'number', 'Área construída (m²)'),
      f('endereco', 'text', 'Endereço'),
      f('latitude', 'number', 'Latitude'),
      f('longitude', 'number', 'Longitude'),
      UPDATED
    ]
  },
  {
    id: 'centros-custo',
    label: 'Centros de custo',
    description: 'Centros de custo ligados aos imóveis da abrangência.',
    fields: [f('id', 'text', 'Identificador'), f('codigo', 'text', 'Código'), f('nome', 'text', 'Nome'), f('ativo', 'boolean', 'Ativo'), UPDATED]
  },
  {
    id: 'credenciadas',
    label: 'Empresas credenciadas',
    description: 'Empresas da rede credenciada (executoras).',
    fields: [
      f('id', 'text', 'Identificador'),
      f('nome', 'text', 'Razão social'),
      f('nome_fantasia', 'text', 'Nome fantasia'),
      f('documento', 'text', 'CNPJ/CPF'),
      f('cidade', 'text', 'Cidade'),
      f('uf', 'text', 'UF'),
      f('ativa', 'boolean', 'Ativa'),
      UPDATED
    ]
  }
];

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const round2 = (n: number) => Math.round(n * 100) / 100;
const OPEN = ['OPEN', 'UNDER_REVIEW', 'APPROVED', 'SAFETY_CHECK', 'IN_PROGRESS', 'WAITING_PARTS', 'REWORK'];
const MEASURE: Record<string, string> = { PENDING: 'AGUARDANDO_APROVACAO', APPROVED: 'APROVADA', REJECTED: 'REJEITADA' };
const MAX_ORDERS = 20000;

/** Mesma regra do acervo: gestão vê as OS da abrangência; os demais, só as suas. */
export function ordersWhere(access: GestaoOsAccessContext): Prisma.GestaoOsWorkOrderWhereInput {
  const scope = workOrderVisibilityWhere(access);
  if (access.isAdmin || access.canViewAll || isGestaoOsManager(access)) return scope;
  const own: Prisma.GestaoOsWorkOrderWhereInput[] = [
    { requesterId: access.userId },
    { assigneeId: access.userId },
    { teamUserIds: { array_contains: [access.userId] } }
  ];
  if (access.executorProviderId) own.push({ providerId: access.executorProviderId });
  return { AND: [scope, { OR: own }] };
}

async function loadOrders(access: GestaoOsAccessContext) {
  return prisma.gestaoOsWorkOrder.findMany({
    where: ordersWhere(access),
    select: {
      id: true,
      displayNumber: true,
      osNumber: true,
      origin: true,
      status: true,
      priority: true,
      maintenanceType: true,
      category: true,
      description: true,
      buildingId: true,
      providerId: true,
      commitmentId: true,
      openedAt: true,
      dueAt: true,
      completedAt: true,
      closedAt: true,
      updatedAt: true,
      measurements: true,
      building: { select: { id: true, branchId: true, costCenterId: true } }
    },
    orderBy: { openedAt: 'asc' },
    take: MAX_ORDERS
  });
}
type OrderRow = Awaited<ReturnType<typeof loadOrders>>[number];

async function loadBudgets(orderIds: string[]) {
  if (!orderIds.length) return [];
  return prisma.gestaoOsBudget.findMany({
    where: { workOrderId: { in: orderIds }, status: 'APPROVED' },
    select: { id: true, workOrderId: true, total: true, costCenterId: true, contractId: true, commitmentId: true, approvedAt: true, updatedAt: true, createdAt: true }
  });
}

async function commitmentNumbers(ids: Array<string | null | undefined>) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map<string, string>();
  const rows = await prisma.contractCommitment.findMany({ where: { id: { in: list } }, select: { id: true, number: true } });
  return new Map(rows.map((r) => [r.id, r.number]));
}

function measurementRows(o: OrderRow) {
  return parseMeasurements(o.measurements);
}

export async function buildBiTable(table: string, access: GestaoOsAccessContext): Promise<Row[] | null> {
  switch (table) {
    case 'ordens-servico':
    case 'prazos':
    case 'medicoes':
    case 'despesas': {
      const orders = await loadOrders(access);
      const budgets = await loadBudgets(orders.map((o) => o.id));
      const emp = await commitmentNumbers([...orders.map((o) => o.commitmentId), ...budgets.map((b) => b.commitmentId)]);
      const budgetSum = new Map<string, number>();
      for (const b of budgets) budgetSum.set(b.workOrderId, (budgetSum.get(b.workOrderId) ?? 0) + Number(b.total));
      const approvedMeasured = (o: OrderRow) =>
        round2(measurementRows(o).filter((m) => m.status === 'APPROVED').reduce((s, m) => s + (Number(m.total) || 0), 0));

      if (table === 'ordens-servico') {
        return orders.map((o) => ({
          id: o.id,
          numero_chamado: o.displayNumber,
          numero_os: o.osNumber,
          origem: o.origin,
          situacao: o.status,
          prioridade: o.priority,
          tipo_manutencao: o.maintenanceType ?? null,
          tipo_servico: o.category,
          descricao: o.description,
          imovel_id: o.buildingId,
          unidade_id: o.building?.branchId ?? null,
          centro_custo_id: o.building?.costCenterId ?? null,
          credenciada_id: o.providerId,
          empenho_numero: o.commitmentId ? emp.get(o.commitmentId) ?? null : null,
          aberta_em: iso(o.openedAt),
          prazo_em: iso(o.dueAt),
          concluida_em: iso(o.completedAt),
          encerrada_em: iso(o.closedAt),
          valor_orcado_aprovado: round2(budgetSum.get(o.id) ?? 0),
          valor_medido_aprovado: approvedMeasured(o),
          atualizado_em: iso(o.updatedAt)
        }));
      }
      if (table === 'prazos') {
        const now = Date.now();
        return orders.map((o) => {
          const finished = o.completedAt ?? o.closedAt;
          const end = finished ? finished.getTime() : now;
          const late = !!o.dueAt && end > o.dueAt.getTime() && o.status !== 'CANCELLED';
          return {
            os_id: o.id,
            numero_chamado: o.displayNumber,
            situacao: o.status,
            aberta_em: iso(o.openedAt),
            prazo_em: iso(o.dueAt),
            concluida_em: iso(o.completedAt),
            encerrada_em: iso(o.closedAt),
            em_andamento: OPEN.includes(o.status),
            atrasada: late,
            dias_atraso: late && o.dueAt ? Math.ceil((end - o.dueAt.getTime()) / 86400000) : 0,
            atualizado_em: iso(o.updatedAt)
          };
        });
      }
      if (table === 'medicoes') {
        const rows: Row[] = [];
        for (const o of orders) {
          for (const m of measurementRows(o)) {
            rows.push({
              id: m.id,
              os_id: o.id,
              numero: m.number,
              imovel_id: o.buildingId,
              credenciada_id: o.providerId,
              periodo_inicio: iso(m.periodStart),
              periodo_fim: iso(m.periodEnd),
              situacao: MEASURE[m.status] ?? m.status,
              valor: round2(Number(m.total) || 0),
              empenho_numero: m.commitmentNumber ?? null,
              lancada_em: iso(m.createdAt),
              decidida_em: iso(m.decidedAt),
              atualizado_em: iso(m.decidedAt ?? m.createdAt)
            });
          }
        }
        return rows;
      }
      // despesas
      const byId = new Map(orders.map((o) => [o.id, o]));
      const rows: Row[] = [];
      for (const b of budgets) {
        const o = byId.get(b.workOrderId);
        if (!o) continue;
        rows.push({
          id: `orcamento:${b.id}`,
          tipo: 'ORCAMENTO_APROVADO',
          os_id: o.id,
          imovel_id: o.buildingId,
          centro_custo_id: b.costCenterId ?? o.building?.costCenterId ?? null,
          credenciada_id: o.providerId,
          contrato_id: b.contractId ?? null,
          empenho_numero: b.commitmentId ? emp.get(b.commitmentId) ?? null : null,
          valor: round2(Number(b.total)),
          data: iso(b.approvedAt ?? b.createdAt),
          atualizado_em: iso(b.updatedAt)
        });
      }
      for (const o of orders) {
        for (const m of measurementRows(o)) {
          if (m.status === 'REJECTED') continue;
          rows.push({
            id: `medicao:${m.id}`,
            tipo: m.status === 'APPROVED' ? 'MEDICAO_APROVADA' : 'MEDICAO_PENDENTE',
            os_id: o.id,
            imovel_id: o.buildingId,
            centro_custo_id: o.building?.costCenterId ?? null,
            credenciada_id: o.providerId,
            contrato_id: null,
            empenho_numero: m.commitmentNumber ?? null,
            valor: round2(Number(m.total) || 0),
            data: iso(m.decidedAt ?? m.createdAt),
            atualizado_em: iso(m.decidedAt ?? m.createdAt)
          });
        }
      }
      return rows;
    }
    case 'imoveis': {
      const buildings = await prisma.gestaoOsBuilding.findMany({
        where: access.scopeBuildingIds ? { id: { in: access.scopeBuildingIds } } : {},
        select: { id: true, name: true, code: true, branchId: true, costCenterId: true, propertyType: true, areaM2: true, address: true, latitude: true, longitude: true, updatedAt: true, branch: { select: { name: true } } },
        orderBy: { name: 'asc' }
      });
      return buildings.map((b) => ({
        id: b.id,
        nome: b.name,
        codigo: b.code,
        unidade_id: b.branchId,
        unidade: b.branch?.name ?? null,
        centro_custo_id: b.costCenterId,
        tipo_posse: b.propertyType,
        area_m2: num(b.areaM2),
        endereco: b.address,
        latitude: b.latitude,
        longitude: b.longitude,
        atualizado_em: iso(b.updatedAt)
      }));
    }
    case 'centros-custo': {
      const buildings = await prisma.gestaoOsBuilding.findMany({
        where: { ...(access.scopeBuildingIds ? { id: { in: access.scopeBuildingIds } } : {}), costCenterId: { not: null } },
        select: { costCenterId: true }
      });
      const ids = [...new Set(buildings.map((b) => b.costCenterId!))];
      const rows = ids.length ? await prisma.costCenter.findMany({ where: { id: { in: ids } }, orderBy: { code: 'asc' } }) : [];
      return rows.map((c) => ({ id: c.id, codigo: c.code, nome: c.name, ativo: c.isActive, atualizado_em: iso((c as { updatedAt?: Date }).updatedAt ?? null) }));
    }
    case 'credenciadas': {
      let where: Prisma.GestaoOsProviderWhereInput = {};
      if (!access.isAdmin && !(access.canViewAll || isGestaoOsManager(access))) {
        const orders = await loadOrders(access);
        where = { id: { in: [...new Set(orders.map((o) => o.providerId).filter((x): x is string => !!x))] } };
      }
      const rows = await prisma.gestaoOsProvider.findMany({ where, orderBy: { name: 'asc' } });
      return rows.map((p) => ({
        id: p.id,
        nome: p.name,
        nome_fantasia: p.tradeName,
        documento: p.document,
        cidade: p.city,
        uf: p.state,
        ativa: p.isActive,
        atualizado_em: iso(p.updatedAt)
      }));
    }
    default:
      return null;
  }
}

export async function pageBiTable(
  table: string,
  access: GestaoOsAccessContext,
  opts: { since?: Date | null; page: number; pageSize: number }
) {
  const all = await buildBiTable(table, access);
  if (!all) return null;
  const rows = opts.since ? all.filter((r) => !r.atualizado_em || new Date(String(r.atualizado_em)) >= opts.since!) : all;
  const total = rows.length;
  const pageSize = Math.min(5000, Math.max(1, opts.pageSize));
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, opts.page), pages);
  return {
    data: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total,
    pages,
    hasMore: page < pages,
    generatedAt: new Date().toISOString()
  };
}
