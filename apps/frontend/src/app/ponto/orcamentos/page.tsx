'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BadgeCheck,
  CheckCircle,
  Calculator,
  Clock,
  FileEdit,
  Filter,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Upload,
  X,
  XCircle,
  FileSpreadsheet,
  Inbox,
  ChevronRight,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { CadastroListLoading } from '@/components/ui/CadastroListSummary';
import { ListPagination } from '@/components/ui/ListPagination';
import { AppTabButton } from '@/components/ui/AppTabButton';
import { TabCountBadge } from '@/components/ui/TabCountBadge';
import { Modal } from '@/components/ui/Modal';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import {
  RowActionMenuCell,
  RowActionMenuPortal,
  cadastroListClasses,
} from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import api from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useCadastroCrudPermissions } from '@/hooks/useCadastroCrudPermissions';
import {
  getListTableRowClassName,
  ListRowNavigableLabel,
} from '@/components/ui/listTableUi';
import { OrcamentoPageView } from '@/app/ponto/orcamento/OrcamentoPageView';
import { CaixaEntradaOrcamentosModal, CAIXA_ENTRADA_QUERY_KEY, type ItemCaixaEntrada } from './CaixaEntradaOrcamentosModal';
import { chaveNumeroOrcamento, buscarNumeracaoOrcamentos } from '@/lib/orcamentoNumeracao';
import {
  formatOrcamentoRevisao,
  OrcamentoRevisaoBadge,
} from '@/components/orcamento/OrcamentoRevisaoBadge';

type ContractRow = {
  id: string;
  name?: string;
  number?: string;
  costCenterId?: string | null;
  costCenter?: { code?: string | null; name?: string | null } | null;
  orcafascioClientId?: string | null;
};

type OrcamentoStatusAprovacao =
  | 'rascunho'
  | 'pronta'
  | 'aguardando_aprovacao'
  | 'aprovado'
  | 'em_correcao'
  | 'reprovado'
  | 'finalizado';

type OrcamentoListaRow = {
  id: string;
  criadoPorNome?: string;
  contratoId?: string;
  nome: string;
  updatedAt: string;
  statusAprovacao?: string;
  bdiPercentual?: number;
  totalComBdi?: number;
  osCodigo?: string;
  numeroPasta?: string;
  unidade?: string;
  localObra?: string;
  encargos?: string;
  descontoPercentual?: number;
  createdAt?: string;
  familiaId?: string;
  versao?: number;
  congelado?: boolean;
};

type OrcamentoListItem = {
  id: string;
  contractId: string;
  costCenterId: string;
  contractName: string;
  orcamentoId: string;
  nome: string;
  osCodigo: string;
  numeroPasta: string;
  unidade: string;
  localObra: string;
  numero?: number;
  codigo: string;
  criadoPorNome?: string;
  updatedAt: string;
  status: OrcamentoStatusAprovacao;
  bdiPercentual?: number;
  totalComBdi?: number;
  descontoPercentual?: number;
  /** Quando o orçamento foi criado (ISO). */
  createdAt: string;
  /** Dados → Encargos do orçamento. */
  encargos: 'onerado' | 'desonerado' | '';
  familiaId: string;
  versao: number;
  congelado: boolean;
};

const ITEMS_PER_PAGE = 20;

type StatusCard = 'all' | Exclude<OrcamentoStatusAprovacao, 'reprovado' | 'pronta'>;

const STAGE_TABS: { card: StatusCard; label: string }[] = [
  { card: 'all', label: 'Todos' },
  { card: 'rascunho', label: 'Em Elaboração' },
  { card: 'aguardando_aprovacao', label: 'Aguardando Aprovação' },
  { card: 'aprovado', label: 'Aprovado' },
  { card: 'em_correcao', label: 'Reprovado' },
  { card: 'finalizado', label: 'Finalizado' },
];

type ListHeaderInfo = { title: string; subtitle: string; Icon: React.ElementType; iconBg: string; iconColor: string };

const STATUS_LIST_HEADER: Record<StatusCard, ListHeaderInfo> = {
  all: {
    title: 'Orçamentos',
    subtitle: 'Crie, edite e exclua os orçamentos dos seus contratos',
    Icon: Layers,
    iconBg: 'bg-blue-100 dark:bg-blue-900/30',
    iconColor: 'text-blue-600 dark:text-blue-400',
  },
  rascunho: {
    title: 'Em Elaboração',
    subtitle: 'Orçamentos em montagem, antes de serem enviados para aprovação',
    Icon: FileEdit,
    iconBg: 'bg-amber-100 dark:bg-amber-900/30',
    iconColor: 'text-amber-600 dark:text-amber-400',
  },
  aguardando_aprovacao: {
    title: 'Aguardando Aprovação',
    subtitle: 'Orçamentos enviados e ainda sem aprovação',
    Icon: Clock,
    iconBg: 'bg-indigo-100 dark:bg-indigo-900/30',
    iconColor: 'text-indigo-600 dark:text-indigo-400',
  },
  em_correcao: {
    title: 'Reprovado',
    subtitle: 'Orçamentos reprovados e devolvidos para correção',
    Icon: RotateCcw,
    iconBg: 'bg-orange-100 dark:bg-orange-900/30',
    iconColor: 'text-orange-600 dark:text-orange-400',
  },
  aprovado: {
    title: 'Aprovado',
    subtitle: 'Orçamentos aprovados',
    Icon: BadgeCheck,
    iconBg: 'bg-teal-100 dark:bg-teal-900/30',
    iconColor: 'text-teal-600 dark:text-teal-400',
  },
  finalizado: {
    title: 'Finalizado',
    subtitle: 'Orçamentos finalizados',
    Icon: CheckCircle,
    iconBg: 'bg-emerald-100 dark:bg-emerald-900/30',
    iconColor: 'text-emerald-600 dark:text-emerald-400',
  },
};

function matchesStatusCard(status: OrcamentoStatusAprovacao, card: StatusCard): boolean {
  // "reprovado" é um status antigo, igual ao Reprovado (devolvida para correção): as duas ficam na mesma aba.
  if (card === 'em_correcao') return status === 'em_correcao' || status === 'reprovado';
  // "pronta" (FD pronta) é um status antigo que nada mais grava: conta como Em Elaboração.
  if (card === 'rascunho') return status === 'rascunho' || status === 'pronta';
  return card === 'all' || status === card;
}

const ORCAMENTO_STATUS_LABELS: Record<OrcamentoStatusAprovacao, string> = {
  rascunho: 'Em Elaboração',
  pronta: 'FD Pronta',
  aguardando_aprovacao: 'Aguardando Aprovação',
  aprovado: 'Aprovado',
  em_correcao: 'Reprovado',
  reprovado: 'Reprovado',
  finalizado: 'Finalizado',
};

function codigoFromNomeOrcamento(nome: string): string {
  const m = String(nome || '').match(/\(([^)]+)\)\s*$/);
  return m?.[1]?.trim() || '';
}

function nomeOrcamentoSemCodigo(nome: string): string {
  return (
    String(nome || '')
      .replace(/\s*\([^)]+\)\s*$/, '')
      .trim() || String(nome || '')
  );
}

function normalizarStatusAprovacao(raw: unknown): OrcamentoStatusAprovacao {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (
    s === 'pronta' ||
    s === 'aguardando_aprovacao' ||
    s === 'aprovado' ||
    s === 'em_correcao' ||
    s === 'reprovado' ||
    s === 'finalizado' ||
    s === 'rascunho'
  ) {
    return s;
  }
  return 'rascunho';
}

function orcamentoStatusBadgeClass(status: OrcamentoStatusAprovacao): string {
  const base =
    'inline-flex items-center justify-center rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap';
  switch (status) {
    case 'pronta':
      return `${base} bg-sky-100 text-sky-900 dark:bg-sky-900/30 dark:text-sky-200`;
    case 'aguardando_aprovacao':
      return `${base} bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200`;
    case 'aprovado':
      return `${base} bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-200`;
    case 'em_correcao':
      return `${base} bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200`;
    case 'reprovado':
      return `${base} bg-red-200 text-red-900 dark:bg-red-900/40 dark:text-red-200`;
    case 'finalizado':
      return `${base} bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-200`;
    default:
      return `${base} bg-slate-100 text-slate-800 dark:bg-slate-800/60 dark:text-slate-200`;
  }
}

function formatCurrencyBrl(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatBdiPct(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${value.toFixed(2).replace('.', ',')}%`;
}

type ColunaOrdem =
  | 'id' | 'os' | 'pasta' | 'descricao' | 'unidade' | 'local' | 'revisao' | 'contrato'
  | 'encargos' | 'status' | 'bdi' | 'desconto' | 'total' | 'criadopor' | 'atualizado';

/** `escolhida`: só mostra a seta depois que a pessoa clica num título. */
type Ordem = { coluna: ColunaOrdem; crescente: boolean; escolhida: boolean };

const ORDEM_PADRAO: Ordem = { coluna: 'id', crescente: false, escolhida: false };

const COLUNAS_DE_TEXTO: ColunaOrdem[] = ['os', 'pasta', 'descricao', 'unidade', 'local', 'contrato', 'encargos', 'status'];

function valorDaColuna(o: OrcamentoListItem, coluna: ColunaOrdem): string | number | undefined {
  switch (coluna) {
    case 'id': return o.numero;
    case 'os': return o.osCodigo || undefined;
    case 'pasta': return o.numeroPasta || undefined;
    case 'descricao': return o.nome || undefined;
    case 'unidade': return o.unidade || undefined;
    case 'local': return o.localObra || undefined;
    case 'revisao': return o.versao;
    case 'contrato': return o.contractName || undefined;
    case 'encargos': return o.encargos || undefined;
    case 'status': return ORCAMENTO_STATUS_LABELS[o.status];
    case 'bdi': return o.bdiPercentual;
    case 'desconto': return o.descontoPercentual;
    case 'total': return o.totalComBdi;
    case 'criadopor': return o.criadoPorNome || undefined;
    case 'atualizado': return o.updatedAt ? new Date(o.updatedAt).getTime() : undefined;
  }
}

/** Linhas sem valor ficam no fim nas duas direções; empate desempata pelo ID. */
function compararOrcamentos(a: OrcamentoListItem, b: OrcamentoListItem, coluna: ColunaOrdem, crescente: boolean) {
  const va = valorDaColuna(a, coluna);
  const vb = valorDaColuna(b, coluna);
  if (va === undefined || vb === undefined) {
    if (va !== vb) return va === undefined ? 1 : -1;
    return (b.numero ?? 0) - (a.numero ?? 0);
  }
  const r =
    typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : String(va).localeCompare(String(vb), 'pt-BR', { numeric: true, sensitivity: 'base' });
  if (r === 0) return (b.numero ?? 0) - (a.numero ?? 0);
  return crescente ? r : -r;
}

function TituloOrdenavel({
  coluna,
  ordem,
  onClick,
  className,
  children,
}: {
  coluna: ColunaOrdem;
  ordem: Ordem;
  onClick: (coluna: ColunaOrdem) => void;
  className: string;
  children: React.ReactNode;
}) {
  const ativa = ordem.escolhida && ordem.coluna === coluna;
  const Seta = ativa && ordem.crescente ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onClick(coluna)}
      className={`flex w-full items-center uppercase tracking-wider transition-colors hover:text-gray-900 dark:hover:text-gray-100 ${className} ${
        ativa ? 'text-gray-900 dark:text-gray-100' : ''
      }`}
    >
      {/* A seta fica por fora, para não empurrar o título para fora do alinhamento da coluna. */}
      <span className="relative">
        {children}
        {ativa ? <Seta className="absolute left-full top-1/2 ml-0.5 h-3 w-3 -translate-y-1/2" aria-hidden /> : null}
      </span>
    </button>
  );
}

/** Botão «Novo Orçamento» da lista: escondido por enquanto (orçamentos entram pela importação). */
const MOSTRAR_BOTAO_NOVO_ORCAMENTO = false;

/** Tira o "(86_OS XX/2026)" do fim do nome: a O.S. já aparece em outra coluna. */
function semParenteses(nome: string): string {
  return (nome || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
}

export default function OrcamentosPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const contratoFromUrl = (searchParams?.get('contrato') || '').trim();
  const [searchTerm, setSearchTerm] = useState('');
  const [contratoFiltro, setContratoFiltro] = useState(contratoFromUrl);
  /** Período de criação (AAAA-MM-DD, inclusive). */
  const [criadoDe, setCriadoDe] = useState('');
  const [criadoAte, setCriadoAte] = useState('');
  const [unidadeFiltro, setUnidadeFiltro] = useState('');
  const [localFiltro, setLocalFiltro] = useState('');
  const [isFiltersModalOpen, setIsFiltersModalOpen] = useState(false);
  const [contratoActionModal, setContratoActionModal] = useState<'novo' | null>(null);
  const [actionContratoId, setActionContratoId] = useState('');
  /** Janela de importação aberta: do Orçafascio ou de planilha. */
  const [importShell, setImportShell] = useState<'orcafascio' | 'planilha' | null>(null);
  const [escolhaImportAberta, setEscolhaImportAberta] = useState(false);
  /** Caixa de entrada: orçamentos enviados por outro sistema, esperando alguém completar e importar. */
  const [caixaAberta, setCaixaAberta] = useState(false);
  const [arquivoCaixa, setArquivoCaixa] = useState<{ arquivo: File; id: string } | null>(null);
  const { data: caixaPendentes } = useQuery<ItemCaixaEntrada[]>({
    queryKey: CAIXA_ENTRADA_QUERY_KEY,
    enabled: escolhaImportAberta,
    staleTime: 0,
    retry: false,
    queryFn: async () => (await api.get('/orcamento-caixa')).data.data as ItemCaixaEntrada[],
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [statusCard, setStatusCard] = useState<StatusCard>('all');
  const [deleteTarget, setDeleteTarget] = useState<OrcamentoListItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const {
    canAccessContractOrcamentoTab,
    isAdministrator,
    isLoading: loadingPermissions,
  } = usePermissions();
  const { canCreate: podeCriarOrcamento, canDelete: podeExcluirOrcamento } =
    useCadastroCrudPermissions('/ponto/orcamento');

  useEffect(() => {
    setContratoFiltro(contratoFromUrl);
    setCurrentPage(1);
  }, [contratoFromUrl]);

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

  const { data: contractsData, isLoading: loadingContracts } = useQuery({
    queryKey: ['contracts', 'orcamentos-all'],
    queryFn: async () => {
      const res = await api.get('/contracts', { params: { limit: 500 } });
      return res.data;
    },
    enabled: !loadingUser,
  });

  const contractsComOrcamento = useMemo(() => {
    const raw = contractsData?.data ?? contractsData;
    const list = Array.isArray(raw) ? (raw as ContractRow[]) : [];
    return list
      .filter((c) => {
        if (!c?.id || !c.costCenterId) return false;
        if (isAdministrator) return true;
        return canAccessContractOrcamentoTab(c.id);
      })
      .sort((a, b) =>
        (a.name || a.number || '').localeCompare(b.name || b.number || '', 'pt-BR', {
          sensitivity: 'base',
        })
      );
  }, [contractsData, isAdministrator, canAccessContractOrcamentoTab]);

  const contratoFilterOptions = useMemo(
    () =>
      labeledToSelectOptions(
        contractsComOrcamento.map((c) => ({
          value: c.id,
          label: (c.name || c.number || c.id).trim(),
        }))
      ),
    [contractsComOrcamento]
  );

  /** O orçamento pertence ao centro de custo: filtrar por contrato é filtrar pelo centro dele. */
  const ccDoContrato = useMemo(
    () => String(contractsComOrcamento.find((c) => c.id === contratoFiltro)?.costCenterId || ''),
    [contractsComOrcamento, contratoFiltro]
  );

  // Contrato do filtro que o usuário não pode ver é limpo.
  useEffect(() => {
    if (!contratoFiltro || loadingContracts || loadingPermissions) return;
    if (!contractsComOrcamento.some((c) => c.id === contratoFiltro)) setContratoFiltro('');
  }, [contratoFiltro, contractsComOrcamento, loadingContracts, loadingPermissions]);

  const hasActiveFilters = Boolean(criadoDe || criadoAte || unidadeFiltro || localFiltro);

  const contractsKey = contractsComOrcamento.map((c) => c.id).sort().join(',');

  const { data: orcamentosData, isLoading: loadingOrcamentos } = useQuery({
    queryKey: ['orcamentos-todos', contractsKey],
    queryFn: async () => {
      const settled = await Promise.allSettled(
        contractsComOrcamento.map(async (c) => {
          const res = await api.get(`/orcamento/${c.costCenterId}`, { timeout: 60000 });
          const orcs = (Array.isArray(res.data?.orcamentos)
            ? res.data.orcamentos
            : []) as OrcamentoListaRow[];
          const contratosDoCentro = contractsComOrcamento.filter(
            (x) => String(x.costCenterId) === String(c.costCenterId)
          );
          return orcs
            // Centro de custo com mais de um contrato: o orçamento fica no contrato escolhido ao criá-lo/importá-lo.
            .filter((o) => !o.contratoId || o.contratoId === c.id || !contratosDoCentro.some((x) => x.id === o.contratoId))
            .map((o): OrcamentoListItem => {
            const versaoRaw = Number(o.versao);
            const versao = Number.isFinite(versaoRaw) && versaoRaw >= 1 ? Math.floor(versaoRaw) : 1;
            const familiaId =
              typeof o.familiaId === 'string' && o.familiaId.trim() ? o.familiaId.trim() : o.id;
            return {
              id: `${c.id}-${o.id}`,
              contractId: c.id,
              costCenterId: String(c.costCenterId),
              contractName: (c.name || c.number || c.id).trim(),
              orcamentoId: o.id,
              nome: nomeOrcamentoSemCodigo(o.nome) || o.nome,
              osCodigo: typeof o.osCodigo === 'string' ? o.osCodigo.trim() : '',
              numeroPasta: typeof o.numeroPasta === 'string' ? o.numeroPasta.trim() : '',
              unidade: typeof o.unidade === 'string' ? o.unidade.trim() : '',
              localObra: typeof o.localObra === 'string' ? o.localObra.trim() : '',
              codigo: codigoFromNomeOrcamento(o.nome),
              criadoPorNome: typeof o.criadoPorNome === 'string' ? o.criadoPorNome.trim() : '',
              updatedAt: o.updatedAt || '',
              status: normalizarStatusAprovacao(o.statusAprovacao),
              bdiPercentual:
                typeof o.bdiPercentual === 'number' && Number.isFinite(o.bdiPercentual)
                  ? o.bdiPercentual
                  : undefined,
              totalComBdi:
                typeof o.totalComBdi === 'number' && Number.isFinite(o.totalComBdi)
                  ? o.totalComBdi
                  : undefined,
              descontoPercentual:
                typeof o.descontoPercentual === 'number' && Number.isFinite(o.descontoPercentual)
                  ? o.descontoPercentual
                  : undefined,
              createdAt: typeof o.createdAt === 'string' && o.createdAt ? o.createdAt : o.updatedAt || '',
              encargos: o.encargos === 'onerado' || o.encargos === 'desonerado' ? o.encargos : '',
              familiaId,
              versao,
              congelado: o.congelado === true,
            };
          });
        })
      );
      const items: OrcamentoListItem[] = [];
      for (const r of settled) {
        if (r.status === 'fulfilled') items.push(...r.value);
      }
      // Mesmo centro de custo em 2 contratos espelhava o mesmo orçamento duas vezes.
      const vistos = new Set<string>();
      const unicos: OrcamentoListItem[] = [];
      for (const item of items) {
        const chave = `${item.costCenterId}::${item.orcamentoId}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        unicos.push(item);
      }
      unicos.sort((a, b) => {
        const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return tb - ta;
      });
      const numeros = await buscarNumeracaoOrcamentos();
      return unicos.map((item) => ({
        ...item,
        numero: numeros.get(chaveNumeroOrcamento(item.costCenterId, item.familiaId)),
      }));
    },
    enabled: !loadingContracts && !loadingPermissions && contractsComOrcamento.length > 0,
    refetchOnMount: 'always',
  });

  const orcamentosFiltrados = useMemo(() => {
    const list = Array.isArray(orcamentosData) ? orcamentosData : [];
    const q = searchTerm.trim().toLowerCase();
    // Período de criação: compara pela data local (AAAA-MM-DD), com as duas pontas incluídas.
    const diaLocal = (iso: string) => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    return list.filter((o) => {
      if (ccDoContrato && o.costCenterId !== ccDoContrato) return false;
      if (unidadeFiltro && o.unidade !== unidadeFiltro) return false;
      if (localFiltro && o.localObra !== localFiltro) return false;
      if (criadoDe || criadoAte) {
        const dia = diaLocal(o.createdAt);
        if (!dia) return false;
        if (criadoDe && dia < criadoDe) return false;
        if (criadoAte && dia > criadoAte) return false;
      }
      if (!q) return true;
      const nome = (o.nome || '').toLowerCase();
      const os = (o.osCodigo || '').toLowerCase();
      const pasta = (o.numeroPasta || '').toLowerCase();
      const codigo = (o.codigo || '').toLowerCase();
      const contrato = (o.contractName || '').toLowerCase();
      const status = (ORCAMENTO_STATUS_LABELS[o.status] || '').toLowerCase();
      return (
        nome.includes(q) ||
        os.includes(q) ||
        pasta.includes(q) ||
        o.unidade.toLowerCase().includes(q) ||
        o.localObra.toLowerCase().includes(q) ||
        codigo.includes(q) ||
        contrato.includes(q) ||
        status.includes(q)
      );
    });
  }, [orcamentosData, searchTerm, ccDoContrato, criadoDe, criadoAte, unidadeFiltro, localFiltro]);

  /** Todas as revisões por família (seletor do badge; ignora busca textual). */
  const revisoesPorFamilia = useMemo(() => {
    const list = Array.isArray(orcamentosData) ? orcamentosData : [];
    const map = new Map<string, OrcamentoListItem[]>();
    for (const o of list) {
      if (ccDoContrato && o.costCenterId !== ccDoContrato) continue;
      const key = `${o.costCenterId}::${o.familiaId}`;
      const arr = map.get(key) ?? [];
      arr.push(o);
      map.set(key, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => b.versao - a.versao);
    }
    return map;
  }, [orcamentosData, ccDoContrato]);

  /** Uma linha por família — só a revisão atual (maior número). */
  const familiasAtuais = useMemo(() => {
    const rows: OrcamentoListItem[] = [];
    for (const versoes of revisoesPorFamilia.values()) {
      const atual = versoes[0];
      if (atual) rows.push(atual);
    }
    rows.sort((a, b) => {
      const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return tb - ta;
    });
    return rows;
  }, [revisoesPorFamilia]);

  /** Opções de unidade e local: só o que existe no contrato escolhido (local segue a unidade). */
  const { unidadeOptions, localOptions } = useMemo(() => {
    const distintos = (valores: string[]) =>
      [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return {
      unidadeOptions: distintos(familiasAtuais.map((o) => o.unidade)),
      localOptions: distintos(
        familiasAtuais
          .filter((o) => !unidadeFiltro || o.unidade === unidadeFiltro)
          .map((o) => o.localObra)
      ),
    };
  }, [familiasAtuais, unidadeFiltro]);

  // Padrão: pelo ID, do maior para o menor. O título da coluna muda a ordem.
  const [ordem, setOrdem] = useState<Ordem>(ORDEM_PADRAO);
  // Cada título tem três cliques: ordena, inverte e volta ao padrão.
  const ordenarPor = (coluna: ColunaOrdem) => {
    // Texto começa de A a Z; número e data, do maior para o menor.
    const primeira = COLUNAS_DE_TEXTO.includes(coluna);
    setOrdem((atual) => {
      if (!atual.escolhida || atual.coluna !== coluna) return { coluna, crescente: primeira, escolhida: true };
      if (atual.crescente === primeira) return { coluna, crescente: !primeira, escolhida: true };
      return ORDEM_PADRAO;
    });
    setCurrentPage(1);
  };

  const orcamentos = useMemo(() => {
    const idsBusca = new Set(orcamentosFiltrados.map((o) => o.id));
    return familiasAtuais
      .filter((o) => idsBusca.has(o.id) && matchesStatusCard(o.status, statusCard))
      .sort((a, b) => compararOrcamentos(a, b, ordem.coluna, ordem.crescente));
  }, [familiasAtuais, orcamentosFiltrados, statusCard, ordem]);

  const stats = useMemo(() => {
    const counts: Record<StatusCard, number> = {
      all: familiasAtuais.length,
      rascunho: 0,
      aguardando_aprovacao: 0,
      em_correcao: 0,
      aprovado: 0,
      finalizado: 0,
    };
    for (const o of familiasAtuais) counts[o.status === 'reprovado' ? 'em_correcao' : o.status === 'pronta' ? 'rascunho' : o.status] += 1;
    return counts;
  }, [familiasAtuais]);

  const listHeader = STATUS_LIST_HEADER[statusCard];
  const ListHeaderIcon = listHeader.Icon;

  const totalFiltered = orcamentos.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / ITEMS_PER_PAGE));
  const page = Math.min(currentPage, totalPages);
  const pageRows = orcamentos.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  const {
    rowActionMenu,
    rowForActionMenu,
    toggleRowActionMenu,
    closeRowActionMenu,
    isRowMenuOpen,
  } = useRowActionMenu(orcamentos);

  const isLoadingList =
    loadingContracts || loadingPermissions || (contractsComOrcamento.length > 0 && loadingOrcamentos);
  const isListEmpty = !isLoadingList && totalFiltered === 0;
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  const abrirOrcamento = (o: OrcamentoListItem) => {
    router.push(`/ponto/orcamentos/${o.contractId}/${o.orcamentoId}`);
  };

  const irParaNovoNoContrato = (contractId: string) => {
    // Cria no contrato, mas com origem na lista global para o breadcrumb/URL finais.
    router.push(`/ponto/contratos/${contractId}/orcamento?novo=1&origem=lista`);
  };

  const abrirFluxoImportar = (origem: 'orcafascio' | 'planilha') => {
    setEscolhaImportAberta(false);
    if (contractsComOrcamento.length === 0) {
      toast.error('Nenhum contrato com permissão de orçamento.');
      return;
    }
    setImportShell(origem);
  };

  const abrirFluxoNovoOrcamento = () => {
    if (contractsComOrcamento.length === 0) {
      toast.error('Nenhum contrato com permissão de orçamento.');
      return;
    }
    if (contratoFiltro && contractsComOrcamento.some((c) => c.id === contratoFiltro)) {
      irParaNovoNoContrato(contratoFiltro);
      return;
    }
    if (contractsComOrcamento.length === 1) {
      irParaNovoNoContrato(contractsComOrcamento[0].id);
      return;
    }
    setActionContratoId('');
    setContratoActionModal('novo');
  };

  const confirmarNovoComContrato = () => {
    const id = actionContratoId.trim();
    if (!id) {
      toast.error('Selecione o contrato.');
      return;
    }
    setContratoActionModal(null);
    irParaNovoNoContrato(id);
  };

  // Importação vai para o centro de custo do contrato escolhido.
  const importContractOptions = useMemo(
    () =>
      contractsComOrcamento
        .filter((c) => Boolean(c.costCenterId))
        .map((c) => ({
          id: c.id,
          costCenterId: String(c.costCenterId),
          label: (c.name || c.number || c.id).trim(),
          orcafascioClientId: c.orcafascioClientId?.trim() || null,
        })),
    [contractsComOrcamento]
  );

  const confirmarExclusao = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await api.delete(
        `/orcamento/${deleteTarget.costCenterId}/orcamentos/${deleteTarget.orcamentoId}`
      );
      toast.success('Orçamento excluído, com todas as revisões.');
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['orcamentos-todos'] });
    } catch (err) {
      const apiMsg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast.error(apiMsg || 'Não foi possível excluir o orçamento.');
    } finally {
      setIsDeleting(false);
    }
  };

  if (loadingUser) {
    return (
      <ProtectedRoute route="/ponto/orcamentos">
        <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute route="/ponto/orcamentos">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Orçamentos"
            description="Orçamentos dos contratos liberados para você."
          />

          <div id="secao-etapas-orcamentos" className="scroll-mt-4 bg-transparent px-2">
            <nav
              aria-label="Etapas dos orçamentos"
              className="flex flex-wrap justify-center gap-x-1 gap-y-2 overflow-visible py-3 sm:gap-x-2"
            >
              {STAGE_TABS.map((tab) => {
                const active = statusCard === tab.card;
                return (
                  <React.Fragment key={tab.card}>
                    <AppTabButton
                      active={active}
                      onClick={() => {
                        setStatusCard(tab.card);
                        setCurrentPage(1);
                      }}
                      className="flex items-center gap-2 whitespace-nowrap px-2 py-2 text-xs font-medium sm:px-3 sm:text-sm"
                    >
                      {tab.label}
                      <span className="app-tab__badge">
                        <TabCountBadge count={stats[tab.card] ?? 0} active={active} tone="red" />
                      </span>
                    </AppTabButton>
                    {tab.card === 'all' ? (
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
                      {listHeader.title}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">{listHeader.subtitle}</p>
                  </div>
                </div>
                <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:basis-auto sm:min-w-[240px] sm:w-[280px] sm:flex-none">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      placeholder="Buscar por orçamento, OS, pasta ou local"
                      value={searchTerm}
                      onChange={(e) => {
                        setSearchTerm(e.target.value);
                        setCurrentPage(1);
                      }}
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                    {searchTerm ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchTerm('');
                          setCurrentPage(1);
                        }}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <div className="w-full sm:w-56">
                    <StringSingleSelectDropdown
                      value={contratoFiltro}
                      onChange={(value) => {
                        setContratoFiltro(value);
                        setUnidadeFiltro('');
                        setLocalFiltro('');
                        setCurrentPage(1);
                      }}
                      options={contratoFilterOptions}
                      allowEmpty
                      emptyOptionLabel="Todos os contratos"
                      placeholder="Todos os contratos"
                      searchPlaceholder="Pesquisar contrato..."
                      emptyOptionsMessage="Nenhum contrato disponível."
                      className="w-full sm:w-56"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsFiltersModalOpen(true)}
                    className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      hasActiveFilters
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                    }`}
                    aria-label="Abrir filtro"
                    title={hasActiveFilters ? 'Filtro (ativo)' : 'Filtro'}
                  >
                    <Filter className="h-4 w-4" />
                    {hasActiveFilters ? (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                    ) : null}
                  </button>
                  {podeCriarOrcamento && (
                  <button
                    type="button"
                    onClick={() => setEscolhaImportAberta(true)}
                    disabled={isLoadingList || contractsComOrcamento.length === 0}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 active:bg-red-200/80 disabled:pointer-events-none disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40 dark:active:bg-red-900/55"
                    title="Importar orçamento"
                    aria-label="Importar orçamento"
                  >
                    <Upload className="h-4 w-4 shrink-0" aria-hidden />
                    Importar Orçamento
                  </button>
                  )}
                  {MOSTRAR_BOTAO_NOVO_ORCAMENTO && podeCriarOrcamento && (
                  <button
                    type="button"
                    onClick={abrirFluxoNovoOrcamento}
                    disabled={isLoadingList || contractsComOrcamento.length === 0}
                    className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 active:bg-red-200/80 disabled:pointer-events-none disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40 dark:active:bg-red-900/55"
                  >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden />
                    Novo Orçamento
                  </button>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {isLoadingList ? (
                <CadastroListLoading message="Carregando orçamentos..." />
              ) : isListEmpty ? (
                <div className="py-8 text-center">
                  <Calculator className="mx-auto mb-4 h-12 w-12 text-gray-400 dark:text-gray-500" />
                  <p className="text-gray-600 dark:text-gray-400">Nenhum orçamento encontrado</p>
                  <p className="mt-2 text-sm text-gray-500 dark:text-gray-500">
                    {searchTerm.trim() || hasActiveFilters
                      ? 'Tente ajustar os filtros'
                      : contractsComOrcamento.length === 0
                        ? 'Você não tem contratos com acesso a orçamento'
                        : 'Não há orçamentos nos contratos disponíveis'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="table-scroll">
                    <table className="w-full text-sm">
                      <thead className="border-b border-gray-200 dark:border-gray-700">
                        <tr>
                          <th className="w-[1%] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'id' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="id" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              ID
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[8%] whitespace-nowrap px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'pasta' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="pasta" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Pasta
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[9%] whitespace-nowrap px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'os' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="os" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              OS
                            </TituloOrdenavel>
                          </th>
                          <th className="min-w-[14rem] w-[28%] px-3 py-4 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'descricao' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="descricao" ordem={ordem} onClick={ordenarPor} className="justify-start">
                              Descrição
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[7%] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'revisao' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="revisao" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Revisão
                            </TituloOrdenavel>
                          </th>
                          <th className="min-w-[12rem] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'contrato' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="contrato" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Contrato
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[14%] whitespace-nowrap px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'unidade' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="unidade" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Unidade
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[8%] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'encargos' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="encargos" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Encargos
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[11%] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'status' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="status" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Status
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[7%] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'bdi' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="bdi" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              BDI
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[7%] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'desconto' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="desconto" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Desconto
                            </TituloOrdenavel>
                          </th>
                          <th className="w-[12%] px-3 py-4 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400 sm:px-4" aria-sort={ordem.coluna === 'total' ? (ordem.crescente ? 'ascending' : 'descending') : 'none'}>
                            <TituloOrdenavel coluna="total" ordem={ordem} onClick={ordenarPor} className="justify-center">
                              Total
                            </TituloOrdenavel>
                          </th>
                          <th className={cadastroListClasses.thRight}>Ações</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                        {pageRows.map((o) => (
                          <tr
                            key={o.id}
                            onClick={() => abrirOrcamento(o)}
                            className={getListTableRowClassName(true)}
                            aria-label={`Abrir orçamento ${o.nome} ${formatOrcamentoRevisao(o.versao)}`}
                          >
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100 sm:px-4">
                              {o.numero ?? '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm text-gray-900 dark:text-gray-100 sm:px-4">
                              {o.numeroPasta || '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm text-gray-900 dark:text-gray-100 sm:px-4">
                              {o.osCodigo || '—'}
                            </td>
                            <td className="min-w-[14rem] px-3 py-3 sm:px-4">
                              <ListRowNavigableLabel className="block font-medium whitespace-normal break-words">
                                {semParenteses(o.nome)}
                              </ListRowNavigableLabel>
                            </td>
                            <td
                              className="whitespace-nowrap px-3 py-3 text-center sm:px-4"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <OrcamentoRevisaoBadge versao={o.versao} />
                            </td>
                            <td className="min-w-[12rem] px-3 py-3 text-center sm:px-4">
                              <span className="block whitespace-normal break-words text-sm text-gray-700 dark:text-gray-300">
                                {o.contractName}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-center text-sm text-gray-700 dark:text-gray-300 sm:px-4">
                              {/* Unidade em cima e local embaixo; texto longo é cortado e aparece inteiro ao passar o mouse. */}
                              <span className="mx-auto block max-w-[14rem] truncate" title={o.unidade || undefined}>
                                {o.unidade || '—'}
                              </span>
                              <span
                                className="mx-auto block max-w-[14rem] truncate text-xs text-gray-500 dark:text-gray-400"
                                title={o.localObra || undefined}
                              >
                                {o.localObra || '—'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm text-gray-700 dark:text-gray-300 sm:px-4">
                              {o.encargos === 'desonerado' ? 'Desonerado' : o.encargos === 'onerado' ? 'Onerado' : '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-center sm:px-4">
                              <span className={orcamentoStatusBadgeClass(o.status)}>
                                {ORCAMENTO_STATUS_LABELS[o.status]}
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm tabular-nums text-gray-700 dark:text-gray-300 sm:px-4">
                              {formatBdiPct(o.bdiPercentual)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm tabular-nums text-gray-700 dark:text-gray-300 sm:px-4">
                              {formatBdiPct(o.descontoPercentual)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm tabular-nums font-medium text-gray-900 dark:text-gray-100 sm:px-4">
                              {formatCurrencyBrl(o.totalComBdi)}
                            </td>
                            <RowActionMenuCell
                              isOpen={isRowMenuOpen(o.id)}
                              onToggle={(e) => toggleRowActionMenu(o.id, e.currentTarget)}
                            />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {totalPages > 1 ? (
                    <div className="mt-4">
                      <ListPagination
                        currentPage={page}
                        totalPages={totalPages}
                        onPageChange={setCurrentPage}
                      />
                    </div>
                  ) : null}
                  {rowActionMenu && rowForActionMenu ? (
                    <RowActionMenuPortal
                      menu={rowActionMenu}
                      onClose={closeRowActionMenu}
                      onEdit={() => {
                        closeRowActionMenu();
                        abrirOrcamento(rowForActionMenu);
                      }}
                      onDelete={() => {
                        closeRowActionMenu();
                        // FD já lançada para aprovação: o orçamento não pode mais ser excluído.
                        if (
                          rowForActionMenu.status === 'aguardando_aprovacao' ||
                          rowForActionMenu.status === 'aprovado'
                        ) {
                          toast.error('Não é possível excluir o orçamento: a Ficha de Demanda já foi lançada para aprovação.');
                          return;
                        }
                        if (!podeExcluirOrcamento) {
                          toast.error('Você não tem permissão para excluir orçamentos.');
                          return;
                        }
                        setDeleteTarget(rowForActionMenu);
                      }}
                    />
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>

          <Modal
            isOpen={isFiltersModalOpen}
            onClose={() => setIsFiltersModalOpen(false)}
            title="Filtros"
            size="md"
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Unidade
                  </label>
                  <StringSingleSelectDropdown
                    value={unidadeFiltro}
                    onChange={(value) => {
                      setUnidadeFiltro(value);
                      setLocalFiltro('');
                      setCurrentPage(1);
                    }}
                    options={unidadeOptions}
                    allowEmpty
                    emptyOptionLabel="Todas as unidades"
                    placeholder="Todas as unidades"
                    searchPlaceholder="Pesquisar unidade..."
                    emptyOptionsMessage="Nenhuma unidade informada."
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Local
                  </label>
                  <StringSingleSelectDropdown
                    value={localFiltro}
                    onChange={(value) => {
                      setLocalFiltro(value);
                      setCurrentPage(1);
                    }}
                    options={localOptions}
                    allowEmpty
                    emptyOptionLabel="Todos os locais"
                    placeholder="Todos os locais"
                    searchPlaceholder="Pesquisar local..."
                    emptyOptionsMessage="Nenhum local informado."
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Criação (de)
                  </label>
                  <DatePickerField
                    value={criadoDe}
                    onChange={(value) => {
                      setCriadoDe(value);
                      if (value && criadoAte && value > criadoAte) setCriadoAte(value);
                      setCurrentPage(1);
                    }}
                    placeholder="dd/mm/aaaa"
                    noFocusRing
                    aria-label="Data inicial da criação"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Criação (até)
                  </label>
                  <DatePickerField
                    value={criadoAte}
                    onChange={(value) => {
                      setCriadoAte(value);
                      if (value && criadoDe && criadoDe > value) setCriadoDe(value);
                      setCurrentPage(1);
                    }}
                    placeholder="dd/mm/aaaa"
                    noFocusRing
                    aria-label="Data final da criação"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => {
                    setContratoFiltro('');
                    setCriadoDe('');
                    setCriadoAte('');
                    setUnidadeFiltro('');
                    setLocalFiltro('');
                    setCurrentPage(1);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Limpar filtros
                </button>
                <button
                  type="button"
                  onClick={() => setIsFiltersModalOpen(false)}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </Modal>

          <Modal
            isOpen={contratoActionModal != null}
            onClose={() => setContratoActionModal(null)}
            title="Novo Orçamento"
            size="md"
          >
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Selecione o contrato em que o orçamento será criado.
              </p>
              <div>
                <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                  Contrato
                </label>
                <StringSingleSelectDropdown
                  value={actionContratoId}
                  onChange={setActionContratoId}
                  options={contratoFilterOptions}
                  allowEmpty
                  emptyOptionLabel="Selecione…"
                  placeholder="Selecione o contrato"
                  searchPlaceholder="Pesquisar contrato..."
                  emptyOptionsMessage="Nenhum contrato disponível."
                  className="w-full"
                />
              </div>
              <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => setContratoActionModal(null)}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={confirmarNovoComContrato}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                >
                  Continuar
                </button>
              </div>
            </div>
          </Modal>

          {importShell ? (
            <OrcamentoPageView
              key={`import-shell-${importShell}-${contratoFiltro || 'all'}-${arquivoCaixa?.id ?? ''}`}
              importarDePlanilha={importShell === 'planilha'}
              arquivoInicialImport={arquivoCaixa?.arquivo ?? null}
              onImportPlanilhaConcluida={() => {
                const id = arquivoCaixa?.id;
                if (!id) return;
                void api
                  .post(`/orcamento-caixa/${encodeURIComponent(id)}/importado`)
                  .catch(() => undefined)
                  .finally(() => queryClient.invalidateQueries({ queryKey: CAIXA_ENTRADA_QUERY_KEY }));
              }}
              importShellOnly
              deferContractOnImport
              autoOpenImportOrcamento
              importContractOptions={importContractOptions}
              initialImportContractId={
                contratoFiltro && contractsComOrcamento.some((c) => c.id === contratoFiltro)
                  ? contratoFiltro
                  : contractsComOrcamento.length === 1
                    ? contractsComOrcamento[0].id
                    : null
              }
              onImportShellDismiss={() => {
                setImportShell(null);
                setArquivoCaixa(null);
                void queryClient.invalidateQueries({ queryKey: ['orcamentos-todos'] });
              }}
            />
          ) : null}

          <CaixaEntradaOrcamentosModal
            isOpen={caixaAberta}
            onClose={() => setCaixaAberta(false)}
            onEscolher={(arquivo, id) => {
              setCaixaAberta(false);
              if (contractsComOrcamento.length === 0) {
                toast.error('Nenhum contrato com permissão de orçamento.');
                return;
              }
              setArquivoCaixa({ arquivo, id });
              setImportShell('planilha');
            }}
          />

          <Modal
            isOpen={escolhaImportAberta}
            onClose={() => setEscolhaImportAberta(false)}
            title="Importar orçamento"
            size="md"
          >
            <div className="space-y-2.5">
              <p className="pb-1 text-sm text-gray-500 dark:text-gray-400">De onde vem o orçamento?</p>
              {(
                [
                  {
                    origem: 'orcafascio',
                    titulo: 'Orçafascio',
                    texto: 'Buscar um orçamento já feito no Orçafascio',
                    Icone: Upload,
                    fundo: 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400',
                    selo: null as number | null,
                  },
                  {
                    origem: 'planilha',
                    titulo: 'Planilha',
                    texto: 'Enviar um arquivo Excel (.xlsx, .xls ou .csv)',
                    Icone: FileSpreadsheet,
                    fundo: 'bg-green-50 text-green-600 dark:bg-green-950/40 dark:text-green-400',
                    selo: null as number | null,
                  },
                  {
                    origem: 'caixa',
                    titulo: 'Caixa de entrada',
                    texto: 'Orçamentos enviados por outro sistema, esperando você completar',
                    Icone: Inbox,
                    fundo: 'bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400',
                    selo: caixaPendentes?.filter((i) => i.situacao === 'PENDENTE').length ?? null,
                  },
                ] as const
              ).map(({ origem, titulo, texto, Icone, fundo, selo }) => (
                <button
                  key={origem}
                  type="button"
                  onClick={() => {
                    if (origem === 'caixa') {
                      setEscolhaImportAberta(false);
                      setCaixaAberta(true);
                      return;
                    }
                    abrirFluxoImportar(origem);
                  }}
                  className="group flex w-full items-center gap-4 rounded-xl border border-gray-200 bg-white p-4 text-left transition-all hover:border-red-300 hover:bg-red-50/40 hover:shadow-sm dark:border-gray-700 dark:bg-gray-800 dark:hover:border-red-700 dark:hover:bg-red-950/20"
                >
                  <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${fundo}`}>
                    <Icone className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">{titulo}</span>
                    <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">{texto}</span>
                  </span>
                  {selo ? (
                    <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-red-600 px-2 text-xs font-bold text-white">
                      {selo}
                    </span>
                  ) : null}
                  <ChevronRight className="h-5 w-5 shrink-0 text-gray-400 transition-transform group-hover:translate-x-0.5 group-hover:text-red-500" aria-hidden />
                </button>
              ))}
            </div>
          </Modal>

          <Modal
            isOpen={Boolean(deleteTarget)}
            onClose={() => {
              if (!isDeleting) setDeleteTarget(null);
            }}
            title="Excluir orçamento?"
            size="md"
          >
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Tem certeza que deseja excluir o orçamento{' '}
                <span className="font-semibold text-gray-900 dark:text-gray-100">
                  {deleteTarget?.nome}
                </span>
                ?{' '}
                {(() => {
                  const n = deleteTarget
                    ? (revisoesPorFamilia.get(`${deleteTarget.costCenterId}::${deleteTarget.familiaId}`)?.length ?? 1)
                    : 1;
                  return n > 1 ? `As ${n} revisões dele serão excluídas juntas. ` : '';
                })()}
                Esta ação não pode ser desfeita.
              </p>
              <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteTarget(null)}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void confirmarExclusao()}
                  className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-50"
                >
                  {isDeleting ? 'Excluindo…' : 'Excluir'}
                </button>
              </div>
            </div>
          </Modal>
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
