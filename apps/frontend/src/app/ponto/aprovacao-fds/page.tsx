'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import type { LucideIcon } from 'lucide-react';
import {
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Edit,
  Eye,
  FileCheck2,
  Filter,
  Hourglass,
  List,
  ListTree,
  RotateCcw,
  MoreVertical,
  Plus,
  Search,
  Timer,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { MainLayout } from '@/components/layout/MainLayout';
import { Button } from '@/components/ui/Button';
import { usePermissions } from '@/hooks/usePermissions';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { CadastroListLoading } from '@/components/ui/CadastroListSummary';
import { FichaDemandaApprovalFormModal } from '@/components/engenharia/FichaDemandaApprovalFormModal';
import { FichaDemandaDetailModal } from '@/components/engenharia/FichaDemandaDetailModal';
import { FichaDemandaImportModal } from '@/components/engenharia/FichaDemandaImportModal';
import { FdStatusBadges } from '@/components/engenharia/FdStatusBadges';
import api from '@/lib/api';
import { createPortal } from 'react-dom';
import { ActionMenuOverlay } from '@/components/ui/ActionMenuOverlay';
import {
  getListTableRowClassName,
  ListRowNavigableLabel,
  listTableRowClasses,
  rowActionMenuButtonClass,
} from '@/components/ui/listTableUi';
import {
  formatCurrencyDisplay,
  formToApiPayload,
  type FichaDemandaApprovalFormState,
  type FichaDemandaApprovalRecord,
  idMovRmExibicao,
} from '@/lib/fichaDemandaApproval';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Modal } from '@/components/ui/Modal';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { AppTabButton } from '@/components/ui/AppTabButton';
import { ListPagination } from '@/components/ui/ListPagination';
import { TabCountBadge } from '@/components/ui/TabCountBadge';

const ROW_ACTION_MENU_WIDTH_PX = 224;
const ITEMS_PER_PAGE = 20;

type CardFilter = 'ALL' | 'IN_APPROVAL' | 'PENDING' | 'QUOTATION' | 'FINISHED' | 'CANCELLED';

/** A Engenharia edita a ficha enquanto aguarda aprovação e também na Fila (aprovada, antes da Cotação). */
function canEditFicha(r: FichaDemandaApprovalRecord): boolean {
  return r.status === 'WAITING_MANAGER' || (r.status === 'APPROVED' && !r.purchaseStatus);
}

/** Aguardando Aprovação = aguardando o gestor. Fila/Cotação/Finalizadas = status de compras da ficha já aprovada. */
function matchesCard(r: FichaDemandaApprovalRecord, card: CardFilter): boolean {
  switch (card) {
    case 'ALL':
      // Canceladas ficam só no card "Canceladas".
      return !(r.status === 'CANCELLED' || r.purchaseStatus === 'CANCELLED');
    case 'IN_APPROVAL':
      return r.status === 'WAITING_MANAGER';
    case 'PENDING':
      return r.status === 'APPROVED' && !r.purchaseStatus;
    case 'QUOTATION':
      return (
        r.status === 'APPROVED' &&
        (r.purchaseStatus === 'QUOTATION' ||
          r.purchaseStatus === 'PURCHASE_REQUEST' ||
          r.purchaseStatus === 'SUPPLIES')
      );
    case 'FINISHED':
      return r.purchaseStatus === 'FINISHED';
    case 'CANCELLED':
      return r.status === 'CANCELLED' || r.purchaseStatus === 'CANCELLED';
  }
}

const CARD_STYLE: Record<
  CardFilter,
  { label: string; subtitle: string; Icon: LucideIcon; iconBg: string; iconColor: string }
> = {
  ALL: {
    label: 'Todas',
    subtitle: 'Todas as fichas de demanda, exceto as canceladas',
    Icon: ClipboardList,
    iconBg: 'bg-blue-100 dark:bg-blue-900/30',
    iconColor: 'text-blue-600 dark:text-blue-400',
  },
  IN_APPROVAL: {
    label: 'Aguardando Aprovação',
    subtitle: 'Fichas aguardando a aprovação do gestor',
    Icon: FileCheck2,
    iconBg: 'bg-violet-100 dark:bg-violet-900/30',
    iconColor: 'text-violet-600 dark:text-violet-400',
  },
  PENDING: {
    label: 'Em Fila',
    subtitle: 'Fichas aprovadas aguardando a criação da solicitação de compra',
    Icon: Hourglass,
    iconBg: 'bg-amber-100 dark:bg-amber-900/30',
    iconColor: 'text-amber-600 dark:text-amber-400',
  },
  QUOTATION: {
    label: 'Em Cotação',
    subtitle: 'Fichas em cotação, com uma ou mais ordens de compra',
    Icon: Timer,
    iconBg: 'bg-indigo-100 dark:bg-indigo-900/30',
    iconColor: 'text-indigo-600 dark:text-indigo-400',
  },
  FINISHED: {
    label: 'Finalizadas',
    subtitle: 'Fichas com a compra finalizada',
    Icon: CheckCircle2,
    iconBg: 'bg-emerald-100 dark:bg-emerald-900/30',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
  },
  CANCELLED: {
    label: 'Canceladas',
    subtitle: 'Fichas canceladas',
    Icon: XCircle,
    iconBg: 'bg-red-100 dark:bg-red-900/30',
    iconColor: 'text-red-600 dark:text-red-400',
  },
};

const CARD_ORDER: CardFilter[] = [
  'ALL',
  'IN_APPROVAL',
  'PENDING',
  'QUOTATION',
  'FINISHED',
  'CANCELLED',
];

/** Resultado somado de um nível (FD, OS, obra ou centro de custo). */
type ResultadoFd = { faturamento: number; custoEstimado: number; custoReal: number; pagoOcs: number; empreitas: number };

/** FD cancelada não entra nas somas (aparece só para consulta). */
function fdCancelada(r: FichaDemandaApprovalRecord): boolean {
  return r.status === 'CANCELLED' || r.purchaseStatus === 'CANCELLED';
}

function somarResultado(rows: FichaDemandaApprovalRecord[]): ResultadoFd {
  return rows.reduce<ResultadoFd>(
    (acc, r) =>
      fdCancelada(r)
        ? acc
        : {
            faturamento: acc.faturamento + (Number(r.faturamentoEstimado) || 0),
            custoEstimado: acc.custoEstimado + (Number(r.custoEstimado) || 0),
            custoReal: acc.custoReal + (Number(r.custoReal) || 0),
            pagoOcs: acc.pagoOcs + (Number(r.totalPagoOcs) || 0),
            empreitas: acc.empreitas + (Number(r.gastoEmpreita) || 0),
          },
    { faturamento: 0, custoEstimado: 0, custoReal: 0, pagoOcs: 0, empreitas: 0 }
  );
}

type NivelOs = { key: string; label: string; rows: FichaDemandaApprovalRecord[]; resultado: ResultadoFd };
type NivelObra = { key: string; label: string; oss: NivelOs[]; total: number; resultado: ResultadoFd };
type NivelCc = { key: string; label: string; obras: NivelObra[]; total: number; resultado: ResultadoFd };

const SEM_CC = 'Sem centro de custo';
const SEM_OBRA = 'Sem obra';
const SEM_OS = 'Sem OS';

const porNome = (a: { label: string }, b: { label: string }) =>
  a.label.localeCompare(b.label, 'pt-BR', { numeric: true, sensitivity: 'base' });

/**
 * Grupo de OS da FD. Sempre inclui o contrato: o mesmo código de OS em outro contrato é outra OS.
 * OS definitiva junta as FDs do contrato com o mesmo código e pasta; OS temporária fica só com o próprio orçamento.
 */
function grupoOsDaFd(r: FichaDemandaApprovalRecord): { chave: string; label: string } {
  const os = r.osNumeroPasta?.trim() || '';
  const contrato = r.contratoId || '';
  if (!os) return { chave: `${contrato}|${SEM_OS}`, label: SEM_OS };
  const grupo = r.osGrupoChave?.trim() || `os:${os.replace(/\s+/g, '').toUpperCase()}`;
  return { chave: `${contrato}|${grupo}`, label: r.osTemporaria ? `${os} (temporária)` : os };
}

/** Centro de custo → obra → OS/pasta (por contrato) → FDs, em ordem alfabética, com o resultado somado em cada nível. */
function agruparFds(rows: FichaDemandaApprovalRecord[]): NivelCc[] {
  type GrupoOs = { label: string; contratoNome: string; rows: FichaDemandaApprovalRecord[] };
  const ccs = new Map<string, Map<string, Map<string, GrupoOs>>>();
  for (const r of rows) {
    const cc = r.centroCustoNome?.trim() || SEM_CC;
    const obra = r.obra?.trim().toUpperCase() || SEM_OBRA;
    const { chave, label } = grupoOsDaFd(r);
    const obras = ccs.get(cc) ?? new Map<string, Map<string, GrupoOs>>();
    const oss = obras.get(obra) ?? new Map<string, GrupoOs>();
    const grupo = oss.get(chave) ?? { label, contratoNome: r.contratoNome?.trim() || '', rows: [] };
    grupo.rows.push(r);
    oss.set(chave, grupo);
    obras.set(obra, oss);
    ccs.set(cc, obras);
  }
  return [...ccs]
    .map(([cc, obras]) => {
      const niveisObra = [...obras]
        .map(([obra, oss]) => {
          // Mesmo rótulo de OS em contratos diferentes (mesmo centro de custo e obra): mostra o contrato junto.
          const porLabel = new Map<string, number>();
          for (const g of oss.values()) porLabel.set(g.label, (porLabel.get(g.label) ?? 0) + 1);
          const niveisOs = [...oss]
            .map(([chave, g]) => ({
              key: `${cc}|${obra}|${chave}`,
              label: (porLabel.get(g.label) ?? 0) > 1 && g.contratoNome ? `${g.label} · ${g.contratoNome}` : g.label,
              rows: g.rows,
              resultado: somarResultado(g.rows),
            }))
            .sort(porNome);
          const todas = niveisOs.flatMap((o) => o.rows);
          return { key: `${cc}|${obra}`, label: obra, oss: niveisOs, total: todas.length, resultado: somarResultado(todas) };
        })
        .sort(porNome);
      const todas = niveisObra.flatMap((o) => o.oss.flatMap((x) => x.rows));
      return { key: cc, label: cc, obras: niveisObra, total: todas.length, resultado: somarResultado(todas) };
    })
    .sort(porNome);
}

/**
 * Colunas fixas do resultado: as quatro de valor e a de Ação têm a mesma largura em todos os níveis
 * (geral, centro de custo, obra, OS) e na tabela das FDs, para os valores ficarem alinhados.
 */
const COL_VALOR = 'w-[11rem] min-w-[11rem] max-w-[11rem] px-3 text-right';
const COL_ACAO = 'w-16 min-w-[4rem] max-w-[4rem]';
/** Coluna Ação oculta por enquanto (ficou espremida); o clique na linha continua abrindo os detalhes. */
const MOSTRAR_COLUNA_ACAO = false;

/** Resultado do nível: faturamento estimado, custo estimado (40%), custo real e total pago em OCs. */
function ResultadoNivel({ resultado }: { resultado: ResultadoFd }) {
  const acimaEstimado = resultado.custoReal > resultado.custoEstimado && resultado.custoReal > 0;
  const item = (rotulo: string, valor: number, cls = 'text-gray-900 dark:text-gray-100') => (
    <div className={COL_VALOR}>
      <p className="whitespace-nowrap text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{rotulo}</p>
      <p className={`text-sm font-semibold tabular-nums ${cls}`}>{formatCurrencyDisplay(valor)}</p>
    </div>
  );
  return (
    <div className="flex shrink-0 items-center self-end lg:self-auto">
      {item('Faturamento estimado', resultado.faturamento)}
      {item('Custo estimado (40%)', resultado.custoEstimado, 'text-amber-600 dark:text-amber-400')}
      {item(
        'Custo real',
        resultado.custoReal,
        acimaEstimado ? 'text-red-600 dark:text-red-400' : 'text-blue-600 dark:text-blue-400'
      )}
      {item('Pago em OCs', resultado.pagoOcs, 'text-emerald-700 dark:text-emerald-400')}
      {item('Empreitas', resultado.empreitas, 'text-indigo-600 dark:text-indigo-400')}
      {/* Mesma largura da coluna Ação da tabela das FDs. */}
      {MOSTRAR_COLUNA_ACAO ? <div className={COL_ACAO} aria-hidden /> : null}
    </div>
  );
}

export default function AprovacaoFdsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contratoFiltro = (searchParams?.get('contrato') || '').trim();
  const queryClient = useQueryClient();
  const { isAdministrator } = usePermissions();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<CardFilter>('ALL');
  const [modoLista, setModoLista] = useState<'agrupada' | 'direta'>('agrupada');
  const [paginaAtual, setPaginaAtual] = useState(1);
  useEffect(() => {
    try {
      if (window.localStorage.getItem('fds-modo-lista') === 'direta') setModoLista('direta');
    } catch {
      /* sem storage: fica no agrupado */
    }
  }, []);
  const alternarModoLista = () =>
    setModoLista((atual) => {
      const proximo = atual === 'agrupada' ? 'direta' : 'agrupada';
      try {
        window.localStorage.setItem('fds-modo-lista', proximo);
      } catch {
        /* sem storage */
      }
      return proximo;
    });
  const [contratoFilter, setContratoFilter] = useState(contratoFiltro || 'ALL');
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  /** Níveis abertos (centro de custo, obra e OS), pela chave do nível. */
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editingRecord, setEditingRecord] = useState<FichaDemandaApprovalRecord | null>(null);
  const [detailRecord, setDetailRecord] = useState<FichaDemandaApprovalRecord | null>(null);
  /** Desfazer cancelamento (só administrador): FD alvo e status de compras para onde volta. */
  const [desfazerAlvo, setDesfazerAlvo] = useState<FichaDemandaApprovalRecord | null>(null);
  const [desfazerPara, setDesfazerPara] = useState<'NONE' | 'QUOTATION'>('NONE');
  const desfazerMutation = useMutation({
    mutationFn: async ({ id, para }: { id: string; para: 'NONE' | 'QUOTATION' }) =>
      (await api.post(`/demand-sheet-approvals/${id}/desfazer-cancelamento`, { purchaseStatus: para })).data,
    onSuccess: (res) => {
      toast.success('Cancelamento desfeito.');
      setDesfazerAlvo(null);
      if (res?.data && detailRecord && res.data.id === detailRecord.id) setDetailRecord(res.data);
      void queryClient.invalidateQueries({ queryKey: ['demand-sheet-approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['fd-notification-counts'] });
    },
    onError: (err: unknown) => {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || 'Não foi possível desfazer o cancelamento.');
    },
  });
  /** Cancelada em compras ou no fluxo antigo de aprovação. */
  const fdEstaCancelada = (r: FichaDemandaApprovalRecord) => r.status === 'CANCELLED' || r.purchaseStatus === 'CANCELLED';
  const abrirDesfazer = (r: FichaDemandaApprovalRecord) => {
    // Sugestão: já tem pedidos de material → Em Cotação; senão → Em Fila.
    setDesfazerPara(Array.isArray(r.itensPedidos) && r.itensPedidos.length > 0 ? 'QUOTATION' : 'NONE');
    setDesfazerAlvo(r);
  };
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [rowActionMenu, setRowActionMenu] = useState<{
    rowId: string;
    top: number;
    left: number;
  } | null>(null);

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    },
  });

  const { data: listData, isLoading: loadingList } = useQuery({
    queryKey: ['demand-sheet-approvals', searchTerm, contratoFilter],
    queryFn: async () => {
      const res = await api.get('/demand-sheet-approvals', {
        params: {
          search: searchTerm || undefined,
          contratoId: contratoFilter !== 'ALL' ? contratoFilter : undefined,
        },
      });
      return (res.data?.data || []) as FichaDemandaApprovalRecord[];
    },
    enabled: !loadingUser,
  });

  const { data: contratosData } = useQuery({
    queryKey: ['fd-approval-contrato-options'],
    queryFn: async () => {
      const res = await api.get('/demand-sheet-approvals/options/contratos');
      return (res.data?.data ?? []) as Array<{ id: string; name: string; number?: string }>;
    },
    enabled: !loadingUser,
  });
  const contratoOptions = useMemo(
    () =>
      labeledToSelectOptions([
        { value: 'ALL', label: 'Todos' },
        ...(contratosData ?? []).map((c) => ({ value: c.id, label: c.name })),
      ]),
    [contratosData]
  );
  const hasActiveFilter = contratoFilter !== 'ALL';

  // Só informação real: FD cujo orçamento de origem foi excluído não aparece na página.
  const allRecords = useMemo(() => (listData || []).filter((r) => r.orcamentoExiste !== false), [listData]);
  const statusCounts = useMemo(
    () =>
      Object.fromEntries(
        CARD_ORDER.map((card) => [card, allRecords.filter((r) => matchesCard(r, card)).length])
      ) as Record<CardFilter, number>,
    [allRecords]
  );
  const records = useMemo(
    () => allRecords.filter((r) => matchesCard(r, statusFilter)),
    [allRecords, statusFilter]
  );
  const listHeader = CARD_STYLE[statusFilter];
  const ListHeaderIcon = listHeader.Icon;
  const totalFiltered = records.length;
  const isListEmpty = !loadingList && totalFiltered === 0;
  const totalPaginas = Math.max(1, Math.ceil(totalFiltered / ITEMS_PER_PAGE));
  const inicioPagina = (paginaAtual - 1) * ITEMS_PER_PAGE;
  const linhasDaPagina = records.slice(inicioPagina, inicioPagina + ITEMS_PER_PAGE);
  const itemInicial = totalFiltered === 0 ? 0 : inicioPagina + 1;
  const itemFinal = Math.min(inicioPagina + ITEMS_PER_PAGE, totalFiltered);
  useEffect(() => {
    setPaginaAtual(1);
  }, [searchTerm, statusFilter, contratoFilter, modoLista]);
  useEffect(() => {
    if (paginaAtual > totalPaginas) setPaginaAtual(totalPaginas);
  }, [paginaAtual, totalPaginas]);
  const niveis = useMemo(() => agruparFds(records), [records]);
  const resultadoGeral = useMemo(() => somarResultado(records), [records]);
  // Com busca, abre todos os níveis até as FDs encontradas.
  const buscando = searchTerm.trim() !== '';
  const estaAberto = (key: string) => buscando || abertos.has(key);
  const alternar = (key: string) =>
    setAbertos((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** Tabela de FDs (a mesma na lista agrupada e na lista direta). */
  const renderTabelaFds = (rows: typeof records, semBorda = false) => (
    <div className={semBorda ? 'table-scroll' : 'table-scroll border-t border-gray-200 dark:border-gray-700'}>
                                            <table className="w-full text-sm">
                                    <thead className="border-b border-gray-200 dark:border-gray-700">
                                      <tr>
                                        <th className="px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          ID
                                        </th>
                                        <th className="px-3 py-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          Código da FD
                                        </th>
                                        <th className="px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          ID / Nº Mov.
                                        </th>
                                        <th className="px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          Pedido
                                        </th>
                                        <th className="px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          Contrato
                                        </th>
                                        <th className="px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          Solicitante
                                        </th>
                                        <th className="px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          Polo
                                        </th>
                                        <th className="px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-6">
                                          Status
                                        </th>
                                        <th className={`${COL_VALOR} py-4 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`}>
                                          Faturamento estimado
                                        </th>
                                        <th className={`${COL_VALOR} py-4 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`}>
                                          Custo estimado (40%)
                                        </th>
                                        <th className={`${COL_VALOR} py-4 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`} title="Custo real da FD (espelho da Ficha de Demanda)">
                                          Custo real
                                        </th>
                                        <th className={`${COL_VALOR} py-4 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`} title="OCs pagas (validadas pelo compras no G4), pelo total de cada OC">
                                          Pago em OCs
                                        </th>
                                        <th className={`${COL_VALOR} py-4 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`} title="Gasto com empreita: fornecedores escolhidos na aba Cotação Empreita do orçamento">
                                          Empreitas
                                        </th>
                                        {MOSTRAR_COLUNA_ACAO ? (
                                          <th className={`${listTableRowClasses.actionTh} ${COL_ACAO} !px-0 text-center`}>
                                            Ação
                                          </th>
                                        ) : null}
                                      </tr>
                                    </thead>
                                              <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                                                {rows.map((row) => (
                                        <tr
                                          key={row.id}
                                          onClick={() => openDetail(row)}
                                          onKeyDown={(event) => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                              event.preventDefault();
                                              openDetail(row);
                                            }
                                          }}
                                          tabIndex={0}
                                          role="button"
                                          className={getListTableRowClassName(true, listTableRowClasses.tr)}
                                        >
                                          <td className="whitespace-nowrap px-3 py-4 text-center text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 sm:px-6">
                                            {row.displayNumber ?? '—'}
                                          </td>
                                          <td className="px-3 py-4 text-left sm:px-6">
                                            <ListRowNavigableLabel className="text-sm font-medium">
                                              {row.codFichaDemanda}
                                            </ListRowNavigableLabel>
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-4 text-center tabular-nums sm:px-6">
                                            <p className="text-gray-900 dark:text-gray-100">
                                              {idMovRmExibicao(row.idMovRm) || '—'}
                                            </p>
                                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                              {row.numMovRm?.trim() || '—'}
                                            </p>
                                          </td>
                                          <td className="px-3 py-4 text-center text-gray-900 dark:text-gray-100 sm:px-6">
                                            {row.codigoPedido}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-4 text-center uppercase text-gray-900 dark:text-gray-100 sm:px-6">
                                            {row.contratoNome}
                                          </td>
                                          <td className="px-3 py-4 text-center text-gray-900 dark:text-gray-100 sm:px-6">
                                            {row.solicitanteNome}
                                          </td>
                                          <td className="px-3 py-4 text-center text-sm text-gray-900 dark:text-gray-100 sm:px-6">
                                            {row.polo}
                                          </td>
                                          <td className="px-3 py-4 text-center sm:px-6">
                                            <FdStatusBadges record={row} />
                                          </td>
                                          <td className={`${COL_VALOR} whitespace-nowrap py-4 tabular-nums text-gray-900 dark:text-gray-100`}>
                                            {formatCurrencyDisplay(row.faturamentoEstimado)}
                                          </td>
                                          <td className={`${COL_VALOR} whitespace-nowrap py-4 tabular-nums text-amber-600 dark:text-amber-400`}>
                                            {formatCurrencyDisplay(row.custoEstimado)}
                                          </td>
                                          <td className={`${COL_VALOR} whitespace-nowrap py-4 tabular-nums`}>
                                            {row.custoReal != null && row.custoReal > 0 ? (
                                              <span
                                                className={
                                                  row.custoReal > Number(row.custoEstimado)
                                                    ? 'font-medium text-red-600 dark:text-red-400'
                                                    : 'font-medium text-blue-600 dark:text-blue-400'
                                                }
                                              >
                                                {formatCurrencyDisplay(row.custoReal)}
                                              </span>
                                            ) : (
                                              <span className="text-gray-400 dark:text-gray-500">—</span>
                                            )}
                                          </td>
                                          <td className={`${COL_VALOR} whitespace-nowrap py-4 tabular-nums`}>
                                            {row.totalPagoOcs ? (
                                              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                                {formatCurrencyDisplay(row.totalPagoOcs)}
                                              </span>
                                            ) : (
                                              <span className="text-gray-400 dark:text-gray-500">—</span>
                                            )}
                                          </td>
                                          <td className={`${COL_VALOR} whitespace-nowrap py-4 tabular-nums`}>
                                            {row.gastoEmpreita ? (
                                              <span className="font-medium text-indigo-600 dark:text-indigo-400">
                                                {formatCurrencyDisplay(row.gastoEmpreita)}
                                              </span>
                                            ) : (
                                              <span className="text-gray-400 dark:text-gray-500">—</span>
                                            )}
                                          </td>
                                          {MOSTRAR_COLUNA_ACAO ? (
                                          <td
                                            className={`${listTableRowClasses.actionTd} ${COL_ACAO} !px-0 text-center`}
                                            onClick={(e) => e.stopPropagation()}
                                          >
                                            <div className="flex justify-center">
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  const rect = (e.currentTarget as HTMLButtonElement).getBoundingClientRect();
                                                  setRowActionMenu((prev) => {
                                                    if (prev?.rowId === row.id) return null;
                                                    let left = rect.right - ROW_ACTION_MENU_WIDTH_PX;
                                                    left = Math.max(
                                                      8,
                                                      Math.min(left, window.innerWidth - ROW_ACTION_MENU_WIDTH_PX - 8)
                                                    );
                                                    return { rowId: row.id, top: rect.bottom + 4, left };
                                                  });
                                                }}
                                                className={rowActionMenuButtonClass(rowActionMenu?.rowId === row.id)}
                                                aria-label="Menu de ações"
                                              >
                                                <MoreVertical className="h-4 w-4" />
                                              </button>
                                            </div>
                                          </td>
                                          ) : null}
                                        </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
  );

  const rowForActionMenu = rowActionMenu
    ? records.find((r) => r.id === rowActionMenu.rowId) ?? null
    : null;

  useEffect(() => {
    if (!rowActionMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRowActionMenu(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rowActionMenu]);

  useEffect(() => {
    if (rowActionMenu && !records.some((r) => r.id === rowActionMenu.rowId)) {
      setRowActionMenu(null);
    }
  }, [rowActionMenu, records]);

  const modalOpen = showForm || deleteId != null || detailRecord != null;

  useEffect(() => {
    if (!modalOpen) return;
    document.body.classList.add('modal-open');
    return () => {
      document.body.classList.remove('modal-open');
    };
  }, [modalOpen]);

  const createMutation = useMutation({
    mutationFn: async (form: FichaDemandaApprovalFormState) => {
      const res = await api.post('/demand-sheet-approvals', formToApiPayload(form));
      return res.data;
    },
    onSuccess: () => {
      toast.success('Ficha registrada. Aguardando aprovação.');
      void queryClient.invalidateQueries({ queryKey: ['demand-sheet-approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['fd-notification-counts'] });
      setShowForm(false);
      setEditingRecord(null);
    },
    onError: (err: { response?: { data?: { error?: string } } }) => {
      toast.error(err.response?.data?.error || 'Erro ao salvar ficha');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      form,
    }: {
      id: string;
      form: FichaDemandaApprovalFormState;
    }) => {
      const res = await api.patch(`/demand-sheet-approvals/${id}`, formToApiPayload(form));
      return res.data;
    },
    onSuccess: () => {
      toast.success('Ficha atualizada.');
      void queryClient.invalidateQueries({ queryKey: ['demand-sheet-approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['fd-notification-counts'] });
      setShowForm(false);
      setEditingRecord(null);
    },
    onError: (err: { response?: { data?: { error?: string } } }) => {
      toast.error(err.response?.data?.error || 'Erro ao atualizar ficha');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/demand-sheet-approvals/${id}`);
    },
    onSuccess: () => {
      toast.success('Registro excluído.');
      void queryClient.invalidateQueries({ queryKey: ['demand-sheet-approvals'] });
      void queryClient.invalidateQueries({ queryKey: ['fd-notification-counts'] });
      setDeleteId(null);
      setDetailRecord(null);
    },
    onError: (err: { response?: { data?: { error?: string } } }) => {
      toast.error(err.response?.data?.error || 'Erro ao excluir');
    },
  });

  const handleSave = (form: FichaDemandaApprovalFormState) => {
    if (editingRecord) {
      updateMutation.mutate({ id: editingRecord.id, form });
    } else {
      createMutation.mutate(form);
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  const openCreate = () => {
    setEditingRecord(null);
    setShowForm(true);
  };

  const openDetail = (row: FichaDemandaApprovalRecord) => {
    setDetailRecord(row);
  };

  const openEdit = (row: FichaDemandaApprovalRecord) => {
    if (!canEditFicha(row)) {
      toast.error('A ficha só pode ser editada até a etapa Fila.');
      return;
    }
    setEditingRecord(row);
    setShowForm(true);
  };

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  if (loadingUser) {
    return (
      <ProtectedRoute route="/ponto/aprovacao-fds">
        <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute route="/ponto/aprovacao-fds">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Fichas de Demanda"
            description="Cadastre e acompanhe as fichas de demanda."
          />

          <div id="secao-etapas-fichas" className="scroll-mt-4 bg-transparent px-2">
            <nav
              aria-label="Etapas das fichas de demanda"
              className="flex flex-wrap justify-center gap-x-1 gap-y-2 overflow-visible py-3 sm:gap-x-2"
            >
              {CARD_ORDER.map((card) => {
                const active = statusFilter === card;
                return (
                  <React.Fragment key={card}>
                    <AppTabButton
                      active={active}
                      onClick={() => setStatusFilter(card)}
                      className="flex items-center gap-2 whitespace-nowrap px-2 py-2 text-xs font-medium sm:px-3 sm:text-sm"
                    >
                      {CARD_STYLE[card].label}
                      <span className="app-tab__badge">
                        <TabCountBadge count={statusCounts[card] ?? 0} active={active} tone="red" />
                      </span>
                    </AppTabButton>
                    {card === 'ALL' ? (
                      <span
                        aria-hidden
                        className="mx-0.5 inline-flex select-none items-center self-center text-sm font-light text-gray-300 dark:text-gray-600 sm:mx-1"
                      >
                        |
                      </span>
                    ) : null}
                  </React.Fragment>
                );
              })}
            </nav>
          </div>

          <Card className="w-full">
            <CardHeader className="border-b-0 pb-1">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center space-x-3">
                  <div className={`rounded-lg p-2 sm:p-3 ${listHeader.iconBg}`}>
                    <ListHeaderIcon className={`h-5 w-5 sm:h-6 sm:w-6 ${listHeader.iconColor}`} />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                      {statusFilter === 'ALL' ? 'Fichas de Demanda' : listHeader.label}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {statusFilter === 'ALL'
                        ? 'Gerencie as fichas de demanda cadastradas'
                        : listHeader.subtitle}
                    </p>
                  </div>
                </div>
                <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  <div className="relative min-w-[240px] flex-1 sm:w-[320px] sm:flex-none">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      placeholder="Buscar por código FD, pedido, contrato..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                    {searchTerm ? (
                      <button
                        type="button"
                        onClick={() => setSearchTerm('')}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsFiltersOpen(true)}
                    className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      hasActiveFilter
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                    }`}
                    aria-label="Abrir filtro"
                    title={hasActiveFilter ? 'Filtro (contrato ativo)' : 'Filtro'}
                  >
                    <Filter className="h-4 w-4" />
                    {hasActiveFilter ? (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                    ) : null}
                  </button>
                  <button
                    type="button"
                    onClick={alternarModoLista}
                    className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      modoLista === 'direta'
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                    }`}
                    aria-label={modoLista === 'direta' ? 'Mostrar lista agrupada' : 'Mostrar lista direta'}
                    title={modoLista === 'direta' ? 'Voltar para a lista agrupada' : 'Lista direta, sem agrupar'}
                    aria-pressed={modoLista === 'direta'}
                  >
                    {modoLista === 'direta' ? <ListTree className="h-4 w-4" /> : <List className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowImport(true)}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                    aria-label="Importar"
                    title="Importar"
                  >
                    <Upload className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={openCreate}
                    className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>Nova Ficha de Demanda</span>
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {loadingList ? (
                <CadastroListLoading message="Carregando fichas..." />
              ) : isListEmpty ? (
                <div className="py-8 text-center">
                  <ClipboardCheck className="mx-auto mb-4 h-12 w-12 text-gray-400 dark:text-gray-500" />
                  <p className="text-gray-600 dark:text-gray-400">Nenhuma ficha de demanda encontrada</p>
                  <p className="mt-2 text-sm text-gray-500 dark:text-gray-500">
                    {searchTerm.trim()
                      ? 'Tente ajustar a busca'
                      : 'Cadastre uma nova ficha para começar'}
                  </p>
                </div>
              ) : (
                <>
                  {modoLista === 'agrupada' ? (
                  <div className="mb-3 flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 py-3 pl-4 pr-0 dark:border-gray-700 dark:bg-gray-900/40 lg:flex-row lg:items-center lg:justify-between">
                    <span className="text-sm text-gray-700 dark:text-gray-300">
                      <strong>Resultado geral</strong> · {totalFiltered} {totalFiltered === 1 ? 'ficha' : 'fichas'}
                    </span>
                    <ResultadoNivel resultado={resultadoGeral} />
                  </div>
                  ) : null}
                  {modoLista === 'direta' ? (
                    <>
                      <div className="mb-2 flex flex-col gap-1 text-sm text-gray-600 dark:text-gray-400 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                        <span>
                          Mostrando {itemInicial} a {itemFinal} de {totalFiltered}{' '}
                          {totalFiltered === 1 ? 'ficha' : 'fichas'}
                        </span>
                        <span>
                          Página {paginaAtual} de {totalPaginas}
                        </span>
                      </div>
                      {renderTabelaFds(linhasDaPagina, true)}
                      <ListPagination
                        currentPage={paginaAtual}
                        totalPages={totalPaginas}
                        onPageChange={setPaginaAtual}
                      />
                    </>
                  ) : (
                  <div className="space-y-2">
                    {niveis.map((cc) => (
                      <div key={cc.key} className="rounded-lg border border-gray-200 dark:border-gray-700">
                        <button
                          type="button"
                          onClick={() => alternar(cc.key)}
                          aria-expanded={estaAberto(cc.key)}
                          className="flex w-full flex-col gap-2 rounded-lg py-3 pl-4 pr-0 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ChevronRight
                              className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${estaAberto(cc.key) ? 'rotate-90' : ''}`}
                            />
                            <span className="truncate text-base font-semibold uppercase text-gray-900 dark:text-gray-100">
                              {cc.label}
                            </span>
                            <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{cc.obras.length} {cc.obras.length === 1 ? 'obra' : 'obras'} · {cc.total}{' '}
                              {cc.total === 1 ? 'FD' : 'FDs'}</span>
                          </span>
                          <ResultadoNivel resultado={cc.resultado} />
                        </button>
                        {estaAberto(cc.key) && (
                          <div className="space-y-2 border-t border-gray-200 py-3 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                            {cc.obras.map((obra) => (
                              <div key={obra.key} className="rounded-l-lg border border-r-0 border-gray-200 dark:border-gray-700">
                                <button
                          type="button"
                          onClick={() => alternar(obra.key)}
                          aria-expanded={estaAberto(obra.key)}
                          className="flex w-full flex-col gap-2 rounded-lg py-2.5 pl-4 pr-0 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ChevronRight
                              className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${estaAberto(obra.key) ? 'rotate-90' : ''}`}
                            />
                            <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              Obra
                            </span>
                            <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                              {obra.label}
                            </span>
                            <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{obra.oss.length} {obra.oss.length === 1 ? 'OS' : 'OSs'} · {obra.total}{' '}
                              {obra.total === 1 ? 'FD' : 'FDs'}</span>
                          </span>
                          <ResultadoNivel resultado={obra.resultado} />
                        </button>
                                {estaAberto(obra.key) && (
                                  <div className="space-y-2 border-t border-gray-200 py-3 pl-3 pr-0 dark:border-gray-700 sm:pl-8">
                                    {obra.oss.map((os) => (
                                      <div key={os.key} className="rounded-l-lg border border-r-0 border-gray-200 dark:border-gray-700">
                                        <button
                          type="button"
                          onClick={() => alternar(os.key)}
                          aria-expanded={estaAberto(os.key)}
                          className="flex w-full flex-col gap-2 rounded-lg py-2.5 pl-4 pr-0 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60 lg:flex-row lg:items-center lg:justify-between"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <ChevronRight
                              className={`h-4 w-4 shrink-0 text-gray-500 transition-transform ${estaAberto(os.key) ? 'rotate-90' : ''}`}
                            />
                            <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              OS
                            </span>
                            <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                              {os.label}
                            </span>
                            <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{os.rows.length} {os.rows.length === 1 ? 'FD' : 'FDs'}</span>
                          </span>
                          <ResultadoNivel resultado={os.resultado} />
                        </button>
                                        {estaAberto(os.key) && renderTabelaFds(os.rows)}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  )}

                  {rowActionMenu && rowForActionMenu && (
                    <ActionMenuOverlay
                      open
                      onClose={() => setRowActionMenu(null)}
                      top={rowActionMenu.top}
                      left={rowActionMenu.left}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRowActionMenu(null);
                          openDetail(rowForActionMenu);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-700"
                      >
                        <Eye className="h-4 w-4 shrink-0 text-gray-600 dark:text-gray-300" />
                        <span>Ver detalhes</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRowActionMenu(null);
                          openEdit(rowForActionMenu);
                        }}
                        disabled={!canEditFicha(rowForActionMenu)}
                        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-700"
                      >
                        <Edit className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        <span>Editar</span>
                      </button>
                      {isAdministrator && fdEstaCancelada(rowForActionMenu) ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRowActionMenu(null);
                            abrirDesfazer(rowForActionMenu);
                          }}
                          className="flex w-full items-center gap-2 border-t border-gray-200 px-3 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-700"
                        >
                          <RotateCcw className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span>Desfazer cancelamento</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRowActionMenu(null);
                          if (!isAdministrator && rowForActionMenu.status !== 'WAITING_MANAGER') {
                            toast.error('Somente fichas aguardando aprovação podem ser excluídas.');
                            return;
                          }
                          setDeleteId(rowForActionMenu.id);
                        }}
                        disabled={!isAdministrator && rowForActionMenu.status !== 'WAITING_MANAGER'}
                        className="flex w-full items-center gap-2 border-t border-gray-200 px-3 py-2.5 text-left text-sm hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-700"
                      >
                        <Trash2 className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                        <span>Excluir</span>
                      </button>
                    </ActionMenuOverlay>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </PageStack>

        <FichaDemandaDetailModal
          isOpen={detailRecord != null}
          record={detailRecord}
          onClose={() => setDetailRecord(null)}
          onRecordUpdated={(updated) => setDetailRecord(updated)}
          footer={
            isAdministrator && detailRecord ? (
              // Administrador exclui a FD em qualquer etapa (ex.: FDs de teste).
              <div className="flex w-full items-center justify-end gap-2">
                {fdEstaCancelada(detailRecord) ? (
                  <Button type="button" variant="outline" onClick={() => abrirDesfazer(detailRecord)}>
                    Desfazer cancelamento
                  </Button>
                ) : null}
                <Button type="button" variant="outline" onClick={() => setDeleteId(detailRecord.id)}>
                  Excluir FD
                </Button>
                <Button type="button" variant="outline" onClick={() => setDetailRecord(null)}>
                  Fechar
                </Button>
              </div>
            ) : undefined
          }
        />

        {desfazerAlvo && typeof document !== 'undefined' ? createPortal(
          <div
            className="app-modal-overlay fixed inset-0 z-[2300] flex items-center justify-center bg-black/50 p-4"
            onClick={() => !desfazerMutation.isPending && setDesfazerAlvo(null)}
          >
            <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800" onClick={(e) => e.stopPropagation()}>
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/30">
                <RotateCcw className="h-6 w-6 text-amber-700 dark:text-amber-300" aria-hidden />
              </div>
              <h3 className="mb-1 text-center text-lg font-semibold text-gray-900 dark:text-gray-100">Desfazer cancelamento?</h3>
              <p className="mb-4 text-center text-sm text-gray-600 dark:text-gray-400">
                {desfazerAlvo.codFichaDemanda}
                {desfazerAlvo.purchaseCancellationNote ? ` · motivo do cancelamento: "${desfazerAlvo.purchaseCancellationNote}"` : ''}
              </p>
              {desfazerAlvo.purchaseStatus === 'CANCELLED' ? (
                <div className="mb-5 space-y-2">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Voltar para qual status de compras?</p>
                  {(
                    [
                      { id: 'NONE', titulo: 'Em Fila', texto: 'Aguardando a criação da solicitação de compra.' },
                      { id: 'QUOTATION', titulo: 'Em Cotação', texto: 'Já tem pedidos de material ou ordens de compra em andamento.' },
                    ] as const
                  ).map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => setDesfazerPara(op.id)}
                      className={`w-full rounded-lg border-2 p-3 text-left transition-colors ${
                        desfazerPara === op.id
                          ? 'border-amber-500 bg-amber-50 dark:border-amber-500 dark:bg-amber-900/20'
                          : 'border-gray-200 hover:border-gray-300 dark:border-gray-600 dark:hover:border-gray-500'
                      }`}
                    >
                      <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">{op.titulo}</span>
                      <span className="block text-xs text-gray-600 dark:text-gray-400">{op.texto}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mb-5 text-sm text-gray-600 dark:text-gray-400">
                  Esta FD foi cancelada na aprovação: ela volta para {desfazerAlvo.managerApproverNome ? 'Aprovada' : 'Aguardando aprovação'}.
                </p>
              )}
              <div className="flex justify-center gap-3">
                <Button type="button" variant="outline" onClick={() => setDesfazerAlvo(null)} disabled={desfazerMutation.isPending}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  onClick={() => desfazerMutation.mutate({ id: desfazerAlvo.id, para: desfazerPara })}
                  disabled={desfazerMutation.isPending}
                >
                  {desfazerMutation.isPending ? 'Desfazendo…' : 'Desfazer cancelamento'}
                </Button>
              </div>
            </div>
          </div>,
          document.body
        ) : null}

        <FichaDemandaApprovalFormModal
          isOpen={showForm}
          onClose={() => {
            if (!isSaving) {
              setShowForm(false);
              setEditingRecord(null);
            }
          }}
          editingRecord={editingRecord}
          onSave={handleSave}
          isSaving={isSaving}
        />

        <FichaDemandaImportModal
          isOpen={showImport}
          onClose={() => setShowImport(false)}
          onImported={() => {
            queryClient.invalidateQueries({ queryKey: ['demand-sheet-approvals'] });
          }}
        />

        {deleteId ? (
          <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2100] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50" aria-hidden onClick={() => setDeleteId(null)} />
            <div className="relative z-[1101] w-full max-w-sm rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800">
              <p className="mb-1 text-gray-900 dark:text-gray-100">Excluir ficha de demanda?</p>
              <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
                Esta ação não pode ser desfeita.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteId(null)}
                  className="rounded-lg bg-gray-100 px-4 py-2 dark:bg-gray-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => deleteId && deleteMutation.mutate(deleteId)}
                  disabled={deleteMutation.isPending}
                  className="rounded-lg bg-red-600 px-4 py-2 text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {deleteMutation.isPending ? 'Excluindo…' : 'Excluir'}
                </button>
              </div>
            </div>
          </AppModalOverlay>
        ) : null}
        <Modal
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          title="Filtros — Fichas de Demanda"
          size="md"
        >
          <div className="space-y-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                Contrato
              </label>
              <StringSingleSelectDropdown
                value={contratoFilter}
                onChange={setContratoFilter}
                options={contratoOptions}
                allowEmpty={false}
                searchPlaceholder="Pesquisar contrato..."
                className="w-full"
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setContratoFilter('ALL')}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Limpar filtros
              </button>
              <button
                type="button"
                onClick={() => setIsFiltersOpen(false)}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
              >
                Aplicar
              </button>
            </div>
          </div>
        </Modal>
      </MainLayout>
    </ProtectedRoute>
  );
}
