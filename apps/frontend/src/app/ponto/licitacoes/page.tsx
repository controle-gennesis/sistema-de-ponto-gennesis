'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useDeferredValue } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import {
  Archive,
  ChevronDown,
  ClipboardList,
  Download,
  ExternalLink,
  FileText,
  Hand,
  Loader2,
  Info,
  Save,
  Search,
  Trash2,
  User,
  UserCheck,
  Upload,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { AppUnderlineTabButton, AppUnderlineTabList } from '@/components/ui/AppTabButton';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import api from '@/lib/api';
import { exportLicitacaoAnalisePdf, exportLicitacaoChecklistParaIaPdf } from '@/lib/exportLicitacaoAnalisePdf';
import {
  codigosChecklistParaIa,
  extrairTextoPdf,
  lerRespostasChecklist,
  type RespostaImportada,
} from './licitacaoChecklistImportIa';
import { LicitacaoChecklistImportModal } from './LicitacaoChecklistImportModal';
import { exportLicitacaoAnalisePreliminarPdf } from '@/lib/exportLicitacaoAnalisePreliminarPdf';
import { LicitacaoChecklistEditor } from './LicitacaoChecklistEditor';
import { LicitacaoChecklistResumo } from './LicitacaoChecklistResumo';
import { LicitacaoAnalisePreliminarForm } from './LicitacaoAnalisePreliminarForm';
import { LicitacaoAnalisesCarregadas } from './LicitacaoAnalisesCarregadas';
import { LicitacaoAnaliseClaudePanel, type AnaliseClaudeData } from './LicitacaoAnaliseClaudePanel';
import { LicitacaoRevisaoTecnicaPanel } from './LicitacaoRevisaoTecnicaPanel';
import { LicitacaoAnaliseClaudeResumo } from './LicitacaoAnaliseClaudeResumo';
import {
  emptyAnalisePreliminar,
  parseAnalisePreliminar,
  type AnalisePreliminarData,
} from './licitacaoAnalisePreliminar';
import {
  LicitacaoNaoSeHabilitaPanel,
  type NaoSeHabilitaItem,
} from './LicitacaoNaoSeHabilitaPanel';
import { LicitacoesRegiaoPanel } from './LicitacoesRegiaoPanel';
import { BancoCatsPanel } from './BancoCatsPanel';
import { LicitacaoOrcamentoPanel } from './LicitacaoOrcamentoPanel';
import { LicitacaoArquivoPanel } from './LicitacaoArquivoPanel';
import { LicitacaoHabilitacaoPendentePanel } from './LicitacaoHabilitacaoPendentePanel';
import { buildLicitacaoTituloDisplay } from './licitacaoDisplay';
import {
  emptyChecklistState,
  mergeChecklistFromSaved,
  serializeChecklistForSave,
  createUniqueChecklistItemId,
  buildChecklistResumo,
  buildChecklistExportSections,
  LICITACAO_CHECKLIST,
  type ChecklistItemState,
  type ChecklistSectionDef,
} from './licitacaoChecklist';

const NOTEBOOK_LM_URL = 'https://notebooklm.google.com/';
const DRIVE_CATS_URL =
  'https://drive.google.com/drive/u/2/folders/16NH0gVAwbBV4_EMSCNUKiAE5pgKjZ9OW';
const NOTEBOOK_LM_LOGIN_EMAIL = 'contratos.licitacoesgennesis@gmail.com';

const LICITACAO_SELECTED_ID_KEY = 'licitacoes:selectedId';
const LICITACAO_SELECTED_ID_PRELIMINAR_KEY = 'licitacoes:selectedId:preliminar';
const LICITACAO_VIEW_MODE_KEY = 'licitacoes:viewMode';
const AUTO_SAVE_MS = 60_000;

const BRASIL_UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

type LicitacaoViewMode =
  | 'analise'
  | 'claude'
  | 'revisao'
  | 'preliminar'
  | 'arquivadas'
  | 'orcamento'
  | 'arquivo'
  | 'regioes'
  | 'banco-cats'
  | 'consulta-rapida-cats'
  | 'habilitacao-pendente';

type LicitacaoAnaliseEtapa = 'claude' | 'revisao_tecnica' | 'preliminar' | 'em_analise';

function resolveAnaliseEtapa(value: unknown): LicitacaoAnaliseEtapa {
  return value === 'claude' || value === 'revisao_tecnica' || value === 'preliminar' ? value : 'em_analise';
}

type LicitacaoArquivadaMotivo =
  | 'suspensa'
  | 'declinada'
  | 'encerrada'
  | 'em_andamento'
  | 'vencidas'
  | 'aguardando_aprovacao'
  | 'orcamento';

const ARQUIVADA_MOTIVO_OPTIONS: Array<{
  value: LicitacaoArquivadaMotivo;
  label: string;
  singular: string;
  confirm: string;
}> = [
  { value: 'aguardando_aprovacao', label: 'Análise diretoria', singular: 'Análise diretoria', confirm: 'análise diretoria' },
  { value: 'orcamento', label: 'Orçamento', singular: 'Orçamento', confirm: 'orçamento' },
  { value: 'suspensa', label: 'Suspensas', singular: 'Suspensa', confirm: 'suspensa' },
  { value: 'declinada', label: 'Declinadas', singular: 'Declinada', confirm: 'declinada' },
  { value: 'encerrada', label: 'Encerradas', singular: 'Encerrada', confirm: 'encerrada' },
  { value: 'em_andamento', label: 'Em andamento', singular: 'Em andamento', confirm: 'em andamento' },
  { value: 'vencidas', label: 'Vencidas', singular: 'Vencida', confirm: 'vencida' },
];

/** Status permitidos para enviar à aba Arquivo. */
const STATUS_ARQUIVO_PERMITIDOS: LicitacaoArquivadaMotivo[] = [
  'suspensa',
  'declinada',
  'encerrada',
  'em_andamento',
  'vencidas',
];

function isStatusArquivoPermitido(value: unknown): value is LicitacaoArquivadaMotivo {
  return (
    typeof value === 'string' &&
    (STATUS_ARQUIVO_PERMITIDOS as readonly string[]).includes(value)
  );
}
/** Status que permanecem na lista de Análise Diretoria (Orçamento tem aba própria). */
const ANALISE_FINAL_MOTIVO_OPTIONS = ARQUIVADA_MOTIVO_OPTIONS.filter(
  (item) => item.value !== 'orcamento'
);

function isArquivadaMotivoValue(value: unknown): value is LicitacaoArquivadaMotivo {
  return ARQUIVADA_MOTIVO_OPTIONS.some((item) => item.value === value);
}

function resolveArquivadaMotivo(
  lic: Pick<Licitacao, 'arquivadaMotivo' | 'analiseJson'>
): LicitacaoArquivadaMotivo | null {
  if (isArquivadaMotivoValue(lic.arquivadaMotivo)) return lic.arquivadaMotivo;
  const fromJson = lic.analiseJson?.arquivadaMotivo;
  if (isArquivadaMotivoValue(fromJson)) return fromJson;
  return null;
}

function resolveStatusSelecionado(
  lic: Pick<Licitacao, 'analiseJson'> | null | undefined
): LicitacaoArquivadaMotivo | null {
  const raw = lic?.analiseJson?.statusSelecionado;
  if (isArquivadaMotivoValue(raw) && isStatusArquivoPermitido(raw)) return raw;
  return null;
}

/** Status a usar no Arquivar: seleção pendente ou status já definido (ex.: Diretoria). */
function resolveStatusParaArquivar(
  lic: Pick<Licitacao, 'arquivadaMotivo' | 'analiseJson'> | null | undefined
): LicitacaoArquivadaMotivo | null {
  if (!lic) return null;
  return resolveStatusSelecionado(lic) ?? resolveArquivadaMotivo(lic);
}

function arquivadaMotivoLabel(motivo?: LicitacaoArquivadaMotivo | null): string {
  const found = ARQUIVADA_MOTIVO_OPTIONS.find((item) => item.value === motivo);
  return found?.singular ?? 'Sem status';
}

function arquivadaMotivoConfirmLabel(motivo: LicitacaoArquivadaMotivo): string {
  const found = ARQUIVADA_MOTIVO_OPTIONS.find((item) => item.value === motivo);
  return found?.confirm ?? 'arquivada';
}

type LicitacaoDecisaoAnaliseFinal = 'participar' | 'participar_consorcio' | 'nao_participar';

const DECISAO_ANALISE_FINAL_OPTIONS: Array<{
  value: LicitacaoDecisaoAnaliseFinal;
  label: string;
}> = [
  { value: 'participar', label: 'Participar' },
  { value: 'participar_consorcio', label: 'Participar em consórcio' },
  { value: 'nao_participar', label: 'Não participar' },
];

function isDecisaoAnaliseFinalValue(value: unknown): value is LicitacaoDecisaoAnaliseFinal {
  return DECISAO_ANALISE_FINAL_OPTIONS.some((item) => item.value === value);
}

function decisaoAnaliseFinalButtonClass(
  value: LicitacaoDecisaoAnaliseFinal,
  active: boolean
): string {
  const base =
    'rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50';
  if (!active) {
    return `${base} border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800`;
  }
  switch (value) {
    case 'participar':
      return `${base} border-emerald-600 bg-emerald-600 text-white`;
    case 'participar_consorcio':
      return `${base} border-sky-600 bg-sky-600 text-white`;
    case 'nao_participar':
      return `${base} border-rose-600 bg-rose-600 text-white`;
  }
}

function resolveDecisaoAnaliseFinal(
  lic: Pick<Licitacao, 'analiseJson'>
): LicitacaoDecisaoAnaliseFinal | null {
  const fromJson = lic.analiseJson?.decisaoAnaliseFinal;
  return isDecisaoAnaliseFinalValue(fromJson) ? fromJson : null;
}

function decisaoAnaliseFinalLabel(decisao?: LicitacaoDecisaoAnaliseFinal | null): string | null {
  if (!decisao) return null;
  const found = DECISAO_ANALISE_FINAL_OPTIONS.find((item) => item.value === decisao);
  return found?.label ?? null;
}

function decisaoAnaliseFinalBadgeClass(
  decisao: LicitacaoDecisaoAnaliseFinal,
  active: boolean
): string {
  if (active) {
    switch (decisao) {
      case 'participar':
        return 'bg-emerald-400/30 text-white';
      case 'participar_consorcio':
        return 'bg-sky-400/30 text-white';
      case 'nao_participar':
        return 'bg-rose-400/30 text-white';
    }
  }
  switch (decisao) {
    case 'participar':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300';
    case 'participar_consorcio':
      return 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300';
    case 'nao_participar':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300';
  }
}

type LicitacaoRegiaoTab = {
  key: string;
  label: string;
  sheetName: string;
  count?: number;
};

type LicitacaoDocumento = {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  url?: string;
  storagePath?: string;
  createdAt: string;
};

type LicitacaoConversa = {
  pergunta: string;
  resposta: string;
  em: string;
};

type LicitacaoAnaliseJson = {
  analiseClaude?: AnaliseClaudeData | null;
  ultimaExtracao?: Record<string, unknown> | null;
  historicoExtracoes?: Array<Record<string, unknown>>;
  conversas?: LicitacaoConversa[];
  resumoDocumentos?: string | null;
  analisePronta?: boolean;
  analiseProntaEm?: string | null;
  responsavelAnalise?: string | null;
  responsavelAnaliseId?: string | null;
  responsavelAnaliseEm?: string | null;
  analiseUsuario?: string | null;
  analiseUsuarioAtualizadaEm?: string | null;
  checklistAnalise?: Record<string, { checked: boolean; comentario: string }>;
  analisePreliminar?: AnalisePreliminarData | null;
  linkNotebookLm?: string | null;
  linkPastaDrive?: string | null;
  naoSeHabilita?: boolean;
  naoSeHabilitaItens?: NaoSeHabilitaItem[];
  indiceDocumentos?: Array<{ documentoId: string; nome: string }>;
  analiseManualFinalizada?: boolean;
  analiseManualFinalizadaEm?: string | null;
  arquivadaMotivo?: string | null;
  decisaoAnaliseFinal?: LicitacaoDecisaoAnaliseFinal | null;
  analiseFinalTexto?: string | null;
  emArquivo?: boolean;
  emArquivoEm?: string | null;
  statusSelecionado?: string | null;
  origemRegiao?: {
    regiaoKey?: string | null;
    regiaoLabel?: string | null;
    estado?: string | null;
    rowSnapshot?: Record<string, string> | null;
  } | null;
};

type Licitacao = {
  id: string;
  titulo: string;
  tituloExibicao?: string | null;
  numeroProcesso: string | null;
  orgao: string | null;
  modalidade: string | null;
  status: string;
  objeto: string | null;
  valorEstimado: string | null;
  estado?: string | null;
  regiaoKey?: string | null;
  regiaoLabel?: string | null;
  vigenciaContrato: string | null;
  analiseJson: LicitacaoAnaliseJson | null;
  arquivada?: boolean;
  arquivadaEm?: string | null;
  arquivadaMotivo?: LicitacaoArquivadaMotivo | null;
  analiseEtapa?: LicitacaoAnaliseEtapa | null;
  documentos: LicitacaoDocumento[];
  creator?: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
};

/** Referência estável: `data = []` no useQuery cria um array novo a cada render. */
const EMPTY_LICITACAO_LIST: Licitacao[] = [];

function formatDateOnly(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('pt-BR');
  } catch {
    return iso;
  }
}

function isAnaliseManualFinalizada(lic: Licitacao): boolean {
  return lic.analiseJson?.analiseManualFinalizada === true;
}

function parseResponsavelAnaliseIds(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of raw.split(/[,;|]/)) {
    const id = part.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

function isAnaliseManualAssumida(lic: Licitacao): boolean {
  return parseResponsavelAnaliseIds(lic.analiseJson?.responsavelAnaliseId).length > 0;
}

function isLicitacaoEmAnaliseFinal(lic: Licitacao, inAnaliseFinalView = false): boolean {
  return lic.arquivada === true || inAnaliseFinalView;
}

function licitacaoStatusLabel(lic: Licitacao, inAnaliseFinalView = false): string {
  if (isLicitacaoEmAnaliseFinal(lic, inAnaliseFinalView)) {
    return arquivadaMotivoLabel(resolveArquivadaMotivo(lic));
  }
  if (isAnaliseManualFinalizada(lic)) return 'Análise finalizada';
  return isAnaliseManualAssumida(lic) ? 'Em análise' : 'Pendente análise';
}

function licitacaoStatusBadgeClass(
  lic: Licitacao,
  active: boolean,
  inAnaliseFinalView = false
): string {
  if (isLicitacaoEmAnaliseFinal(lic, inAnaliseFinalView)) {
    if (active) {
      return 'bg-white/20 text-white';
    }
    switch (resolveArquivadaMotivo(lic)) {
      case 'suspensa':
        return 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
      case 'declinada':
        return 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300';
      case 'encerrada':
        return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
      case 'em_andamento':
        return 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300';
      case 'vencidas':
        return 'bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300';
      case 'aguardando_aprovacao':
        return 'bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300';
      case 'orcamento':
        return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300';
      default:
        return 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400';
    }
  }
  const finalizada = isAnaliseManualFinalizada(lic);
  const assumida = isAnaliseManualAssumida(lic);
  if (active) {
    return finalizada || assumida
      ? 'bg-white/20 text-white'
      : 'bg-white/15 text-red-50';
  }
  if (finalizada) {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300';
  }
  if (assumida) {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300';
  }
  return 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400';
}

function tituloParaExibicao(lic: Licitacao | null | undefined, list: Licitacao[]): string {
  if (!lic) return '';
  const fromList = list.find((item) => item.id === lic.id);
  return buildLicitacaoTituloDisplay(fromList ?? lic);
}

function normalizeNotebookLmUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function isValidNotebookLmUrl(value: string): boolean {
  const normalized = normalizeNotebookLmUrl(value);
  if (!normalized) return false;
  try {
    const url = new URL(normalized);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function LicitacoesPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const loadedForLicitacaoIdRef = useRef<string | null>(null);
  const hasUserEditedRef = useRef(false);
  const prevChecklistSectionIdsKeyRef = useRef<string | null>(null);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [searchPreliminar, setSearchPreliminar] = useState('');
  const deferredSearchPreliminar = useDeferredValue(searchPreliminar);
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [regiaoKey, setRegiaoKey] = useState('');
  const [planilhaRegiaoKey, setPlanilhaRegiaoKey] = useState('centro-oeste');
  const [estado, setEstado] = useState('');
  const [dataInicioPreliminar, setDataInicioPreliminar] = useState('');
  const [dataFimPreliminar, setDataFimPreliminar] = useState('');
  const [regiaoKeyPreliminar, setRegiaoKeyPreliminar] = useState('');
  const [estadoPreliminar, setEstadoPreliminar] = useState('');
  const [arquivadaMotivoFilter, setArquivadaMotivoFilter] = useState<LicitacaoArquivadaMotivo | ''>(
    ''
  );
  const [decisaoAnaliseFinalFilter, setDecisaoAnaliseFinalFilter] = useState<
    LicitacaoDecisaoAnaliseFinal | ''
  >('');
  const [listPanelExpanded, setListPanelExpanded] = useState(false);
  const [selectedIdAnalise, setSelectedIdAnaliseState] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem(LICITACAO_SELECTED_ID_KEY);
  });
  const [selectedIdPreliminar, setSelectedIdPreliminarState] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem(LICITACAO_SELECTED_ID_PRELIMINAR_KEY);
  });
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  /**
   * Link do Notebook LM já preenchido quando a licitação foi aberta (vem da Análise Preliminar):
   * nas fases seguintes ele só é mostrado; o campo para preencher aparece apenas se estiver vazio.
   */
  const [notebookJaPreenchido, setNotebookJaPreenchido] = useState(false);
  /** Link da pasta da licitação no Drive: mesma regra do Notebook LM. */
  const [linkPastaDrive, setLinkPastaDrive] = useState('');
  const linkPastaDriveRef = useRef('');
  const [driveJaPreenchido, setDriveJaPreenchido] = useState(false);
  /** Arquivar: janela que pede o status final antes de enviar ao Arquivo. */
  const [arquivarModalAberto, setArquivarModalAberto] = useState(false);
  const [arquivarStatus, setArquivarStatus] = useState<LicitacaoArquivadaMotivo | ''>('');
  /** Importação do checklist respondido pela IA (PDF): prévia antes de preencher. */
  const [importRespostas, setImportRespostas] = useState<RespostaImportada[] | null>(null);
  const [importNomeArquivo, setImportNomeArquivo] = useState('');
  const [importandoChecklist, setImportandoChecklist] = useState(false);
  const importChecklistInputRef = useRef<HTMLInputElement>(null);
  const [statusSelectHighlight, setStatusSelectHighlight] = useState(false);
  const statusSelectRef = useRef<HTMLSelectElement | null>(null);
  const [responsavelAnalise, setResponsavelAnalise] = useState('');
  const [linkNotebookLm, setLinkNotebookLm] = useState('');
  const [naoSeHabilita, setNaoSeHabilita] = useState(false);
  const [naoSeHabilitaItens, setNaoSeHabilitaItens] = useState<NaoSeHabilitaItem[]>([]);
  const [analiseUsuario, setAnaliseUsuario] = useState('');
  const [decisaoAnaliseFinal, setDecisaoAnaliseFinal] =
    useState<LicitacaoDecisaoAnaliseFinal | null>(null);
  const [analiseFinalTexto, setAnaliseFinalTexto] = useState('');
  const [checklistState, setChecklistState] = useState<Record<string, ChecklistItemState>>(
    () => emptyChecklistState()
  );
  const [analisePreliminar, setAnalisePreliminar] = useState<AnalisePreliminarData>(() =>
    emptyAnalisePreliminar()
  );
  const [viewMode, setViewModeState] = useState<LicitacaoViewMode>(() => {
    if (typeof window === 'undefined') return 'analise';
    const saved = sessionStorage.getItem(LICITACAO_VIEW_MODE_KEY);
    if (
      saved === 'regioes' ||
      saved === 'arquivadas' ||
      saved === 'claude' ||
      saved === 'revisao' ||
      saved === 'preliminar' ||
      saved === 'banco-cats' ||
      saved === 'consulta-rapida-cats' ||
      saved === 'orcamento' ||
      saved === 'arquivo' ||
      saved === 'habilitacao-pendente'
    ) {
      return saved;
    }
    return 'analise';
  });
  const [mountedCatsPanels, setMountedCatsPanels] = useState<{
    banco: boolean;
    rapida: boolean;
  }>(() => {
    if (typeof window === 'undefined') return { banco: false, rapida: false };
    const saved = sessionStorage.getItem(LICITACAO_VIEW_MODE_KEY);
    return {
      banco: saved === 'banco-cats',
      rapida: saved === 'consulta-rapida-cats',
    };
  });

  const setViewMode = useCallback((mode: LicitacaoViewMode) => {
    setViewModeState(mode);
    setListPanelExpanded(false);
    if (typeof window === 'undefined') return;
    sessionStorage.setItem(LICITACAO_VIEW_MODE_KEY, mode);
  }, []);

  const isArquivadasView = viewMode === 'arquivadas';
  const isPreliminarView = viewMode === 'preliminar';
  const showAnaliseLayout =
    viewMode === 'analise' || viewMode === 'arquivadas' || viewMode === 'preliminar';
  const isCatsView = viewMode === 'banco-cats' || viewMode === 'consulta-rapida-cats';

  const selectedId = isPreliminarView ? selectedIdPreliminar : selectedIdAnalise;
  const listSearch = isPreliminarView ? searchPreliminar : search;
  const listDeferredSearch = isPreliminarView ? deferredSearchPreliminar : deferredSearch;
  const listDataInicio = isPreliminarView ? dataInicioPreliminar : dataInicio;
  const listDataFim = isPreliminarView ? dataFimPreliminar : dataFim;
  const listRegiaoKey = isPreliminarView ? regiaoKeyPreliminar : regiaoKey;
  const listEstado = isPreliminarView ? estadoPreliminar : estado;

  const setSelectedId = useCallback(
    (id: string | null) => {
      const persist = (key: string, value: string | null) => {
        if (typeof window === 'undefined') return;
        if (value) sessionStorage.setItem(key, value);
        else sessionStorage.removeItem(key);
      };
      if (isPreliminarView) {
        setSelectedIdPreliminarState(id);
        persist(LICITACAO_SELECTED_ID_PRELIMINAR_KEY, id);
        return;
      }
      setSelectedIdAnaliseState(id);
      persist(LICITACAO_SELECTED_ID_KEY, id);
    },
    [isPreliminarView]
  );

  useEffect(() => {
    if (viewMode === 'banco-cats') {
      setMountedCatsPanels((prev) => (prev.banco ? prev : { ...prev, banco: true }));
      return;
    }
    if (viewMode === 'consulta-rapida-cats') {
      setMountedCatsPanels((prev) => (prev.rapida ? prev : { ...prev, rapida: true }));
      return;
    }
    setMountedCatsPanels({ banco: false, rapida: false });
  }, [viewMode]);

  useEffect(() => {
    if (!listPanelExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setListPanelExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [listPanelExpanded]);

  const analiseManualRef = useRef({
    responsavelAnalise: '',
    linkNotebookLm: '',
    analiseUsuario: '',
    decisaoAnaliseFinal: null as LicitacaoDecisaoAnaliseFinal | null,
    analiseFinalTexto: '',
    checklistState: {} as Record<string, ChecklistItemState>,
    analisePreliminar: emptyAnalisePreliminar(),
    naoSeHabilita: false,
    naoSeHabilitaItens: [] as NaoSeHabilitaItem[],
  });
  const selectedIdRef = useRef<string | null>(selectedId);

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    },
  });

  const { data: checklistTemplateQuery } = useQuery({
    queryKey: ['licitacao-checklist-template'],
    queryFn: async () => {
      try {
        const res = await api.get('/licitacoes/checklist-template');
        return {
          sections: (res.data?.data ?? LICITACAO_CHECKLIST) as ChecklistSectionDef[],
          canManage: Boolean(res.data?.canManage),
        };
      } catch {
        return {
          sections: LICITACAO_CHECKLIST,
          canManage: false,
        };
      }
    },
    retry: false,
  });

  const checklistSections = useMemo(
    () => checklistTemplateQuery?.sections ?? LICITACAO_CHECKLIST,
    [checklistTemplateQuery?.sections]
  );
  const checklistSectionIdsKey = useMemo(
    () => checklistSections.map((s) => s.id).join('|'),
    [checklistSections]
  );
  const canManageChecklistItems = checklistTemplateQuery?.canManage ?? false;

  const checklistResumo = useMemo(
    () => buildChecklistResumo(checklistSections, checklistState),
    [checklistSections, checklistState]
  );

  const { data: regiaoTabs = [], isLoading: loadingRegiaoTabs } = useQuery({
    queryKey: ['licitacoes-planilha-regioes'],
    queryFn: async () => {
      const res = await api.get('/licitacoes/planilha-regioes');
      return (res.data?.data ?? []) as LicitacaoRegiaoTab[];
    },
    staleTime: 30_000,
    refetchInterval: viewMode === 'regioes' ? 30_000 : false,
  });

  const listAnaliseEtapa: LicitacaoAnaliseEtapa | undefined = isArquivadasView
    ? undefined
    : isPreliminarView
      ? 'preliminar'
      : 'em_analise';

  const { data: listRaw = EMPTY_LICITACAO_LIST, isLoading: loadingList } = useQuery({
    queryKey: [
      'licitacoes',
      isArquivadasView ? 'arquivadas' : listAnaliseEtapa ?? 'ativas',
      listDeferredSearch,
      listDataInicio,
      listDataFim,
      listRegiaoKey,
      listEstado,
      isArquivadasView ? arquivadaMotivoFilter : '',
    ],
    queryFn: async () => {
      const params: Record<string, string> = {
        arquivada: isArquivadasView ? 'true' : 'false',
      };
      if (listDeferredSearch.trim()) params.search = listDeferredSearch.trim();
      if (listDataInicio) params.dataInicio = listDataInicio;
      if (listDataFim) params.dataFim = listDataFim;
      if (listRegiaoKey) params.regiaoKey = listRegiaoKey;
      if (listEstado) params.estado = listEstado;
      if (listAnaliseEtapa) params.analiseEtapa = listAnaliseEtapa;
      if (isArquivadasView && arquivadaMotivoFilter) {
        params.arquivadaMotivo = arquivadaMotivoFilter;
      }
      const res = await api.get('/licitacoes', { params });
      return (res.data?.data ?? []) as Licitacao[];
    },
    staleTime: 0,
    // Mantém a última lista por 10 min: ao voltar ao módulo ela aparece na hora e é atualizada em seguida.
    gcTime: 10 * 60_000,
    refetchOnMount: 'always',
    enabled: showAnaliseLayout,
  });

  // Análise Diretoria: arquivadas, exceto as enviadas para a aba Orçamento.
  // Em Análise / Análise Preliminar: listas separadas por etapa.
  const list = useMemo(
    () =>
      listRaw.filter((item) => {
        if (item.analiseJson?.emArquivo === true) return false;
        if (isArquivadasView) {
          if (item.arquivada !== true) return false;
          if (resolveArquivadaMotivo(item) === 'orcamento') return false;
          if (arquivadaMotivoFilter && resolveArquivadaMotivo(item) !== arquivadaMotivoFilter) {
            return false;
          }
          if (
            decisaoAnaliseFinalFilter &&
            resolveDecisaoAnaliseFinal(item) !== decisaoAnaliseFinalFilter
          ) {
            return false;
          }
          return true;
        }
        if (item.arquivada === true) return false;
        const etapa = resolveAnaliseEtapa(item.analiseEtapa);
        return isPreliminarView ? etapa === 'preliminar' : etapa === 'em_analise';
      }),
    [
      arquivadaMotivoFilter,
      decisaoAnaliseFinalFilter,
      isArquivadasView,
      isPreliminarView,
      listRaw,
    ]
  );

  useEffect(() => {
    if (!showAnaliseLayout || !selectedId || loadingList) return;
    if (list.some((item) => item.id === selectedId)) return;
    setSelectedId(null);
  }, [list, loadingList, selectedId, setSelectedId, showAnaliseLayout]);

  const hasActiveFilters = Boolean(
    listDataInicio ||
      listDataFim ||
      listRegiaoKey ||
      listEstado ||
      arquivadaMotivoFilter ||
      decisaoAnaliseFinalFilter
  );
  const hasSearchOrFilters = Boolean(listSearch.trim() || hasActiveFilters);

  const { data: selected, isLoading: loadingSelected } = useQuery({
    queryKey: ['licitacao', selectedId],
    queryFn: async () => {
      const res = await api.get(`/licitacoes/${selectedId}`);
      return res.data?.data as Licitacao;
    },
    enabled: !!selectedId,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });

  const display = useMemo(() => {
    if (!selected) return null;
    const fromList = list.find((item) => item.id === selected.id);
    if (!fromList) return selected;
    return {
      ...fromList,
      ...selected,
      estado: selected.estado ?? fromList.estado,
      regiaoKey: selected.regiaoKey ?? fromList.regiaoKey,
      regiaoLabel: selected.regiaoLabel ?? fromList.regiaoLabel,
      valorEstimado: selected.valorEstimado ?? fromList.valorEstimado,
      arquivadaMotivo: selected.arquivadaMotivo ?? fromList.arquivadaMotivo,
      analiseJson: {
        ...(fromList.analiseJson ?? {}),
        ...(selected.analiseJson ?? {}),
        origemRegiao:
          selected.analiseJson?.origemRegiao ?? fromList.analiseJson?.origemRegiao ?? null,
      },
    };
  }, [selected, list]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    if (!selectedId) {
      loadedForLicitacaoIdRef.current = null;
      prevChecklistSectionIdsKeyRef.current = null;
    }
  }, [selectedId]);

  useEffect(() => {
    analiseManualRef.current = {
      responsavelAnalise,
      linkNotebookLm,
      analiseUsuario,
      decisaoAnaliseFinal,
      analiseFinalTexto,
      checklistState,
      analisePreliminar,
      naoSeHabilita,
      naoSeHabilitaItens,
    };
  }, [
    responsavelAnalise,
    linkNotebookLm,
    analiseUsuario,
    decisaoAnaliseFinal,
    analiseFinalTexto,
    checklistState,
    analisePreliminar,
    naoSeHabilita,
    naoSeHabilitaItens,
  ]);

  useEffect(() => {
    // Fora da análise a query da lista fica desligada. Sem este retorno, o efeito
    // disparava setState em todo render e a página não respondia ao menu.
    if (!showAnaliseLayout) return;
    if (!selectedId) {
      hasUserEditedRef.current = false;
      setHasUnsavedChanges(false);
      setResponsavelAnalise('');
      setLinkNotebookLm('');
      setNotebookJaPreenchido(false);
      setLinkPastaDrive('');
      linkPastaDriveRef.current = '';
      setDriveJaPreenchido(false);
      setNaoSeHabilita(false);
      setNaoSeHabilitaItens([]);
      setAnaliseUsuario('');
      setDecisaoAnaliseFinal(null);
      setAnaliseFinalTexto('');
      setChecklistState(emptyChecklistState(checklistSections));
      setAnalisePreliminar(emptyAnalisePreliminar());
      return;
    }
    if (!selected || selected.id !== selectedId) return;
    if (loadedForLicitacaoIdRef.current === selectedId) return;

    loadedForLicitacaoIdRef.current = selectedId;
    hasUserEditedRef.current = false;
    setHasUnsavedChanges(false);
    setSaveStatus('idle');

    const savedResponsavelId = selected.analiseJson?.responsavelAnaliseId?.trim() ?? '';
    const savedResponsavel = selected.analiseJson?.responsavelAnalise?.trim() ?? '';
    // Só considera assumida se houver ID (clique em Assumir). Nome legado sozinho não trava.
    setResponsavelAnalise(savedResponsavelId ? savedResponsavel : '');
    analiseManualRef.current = {
      ...analiseManualRef.current,
      responsavelAnalise: savedResponsavelId ? savedResponsavel : '',
    };
    setLinkNotebookLm(selected.analiseJson?.linkNotebookLm ?? '');
    setNotebookJaPreenchido(Boolean(selected.analiseJson?.linkNotebookLm?.trim()));
    setLinkPastaDrive(selected.analiseJson?.linkPastaDrive ?? '');
    linkPastaDriveRef.current = selected.analiseJson?.linkPastaDrive ?? '';
    setDriveJaPreenchido(Boolean(selected.analiseJson?.linkPastaDrive?.trim()));
    setNaoSeHabilita(selected.analiseJson?.naoSeHabilita === true);
    setNaoSeHabilitaItens(
      Array.isArray(selected.analiseJson?.naoSeHabilitaItens)
        ? selected.analiseJson.naoSeHabilitaItens
            .filter(
              (item): item is NaoSeHabilitaItem =>
                Boolean(item) &&
                typeof item.id === 'string' &&
                typeof item.title === 'string'
            )
            .map((item) => ({
              id: item.id,
              title: item.title,
              isDone: item.isDone === true,
            }))
        : []
    );
    setAnaliseUsuario(selected.analiseJson?.analiseUsuario ?? '');
    setDecisaoAnaliseFinal(
      isDecisaoAnaliseFinalValue(selected.analiseJson?.decisaoAnaliseFinal)
        ? selected.analiseJson.decisaoAnaliseFinal
        : null
    );
    setAnaliseFinalTexto(selected.analiseJson?.analiseFinalTexto ?? '');
    setChecklistState(
      mergeChecklistFromSaved(selected.analiseJson?.checklistAnalise, checklistSections)
    );
    const fallbackCabecalho = tituloParaExibicao(selected, list);
    setAnalisePreliminar(
      parseAnalisePreliminar(selected.analiseJson?.analisePreliminar, fallbackCabecalho)
    );
  }, [showAnaliseLayout, selectedId, selected, checklistSections, list]);

  useEffect(() => {
    if (!selectedId) {
      prevChecklistSectionIdsKeyRef.current = null;
      return;
    }
    if (prevChecklistSectionIdsKeyRef.current === null) {
      prevChecklistSectionIdsKeyRef.current = checklistSectionIdsKey;
      return;
    }
    if (prevChecklistSectionIdsKeyRef.current === checklistSectionIdsKey) return;
    prevChecklistSectionIdsKeyRef.current = checklistSectionIdsKey;

    setChecklistState((prev) => {
      const next = emptyChecklistState(checklistSections);
      let changed = false;
      for (const key of Object.keys(next)) {
        if (prev[key]) {
          next[key] = prev[key];
        } else {
          changed = true;
        }
      }
      if (!changed) return prev;
      return next;
    });
  }, [selectedId, checklistSectionIdsKey, checklistSections]);

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    if (selectedId) void queryClient.invalidateQueries({ queryKey: ['licitacao', selectedId] });
  }, [queryClient, selectedId]);

  const updateChecklistTemplateMutation = useMutation({
    mutationFn: async (sections: ChecklistSectionDef[]) => {
      const res = await api.put('/licitacoes/checklist-template', { sections });
      return res.data?.data as ChecklistSectionDef[];
    },
    onSuccess: (sections) => {
      queryClient.setQueryData(['licitacao-checklist-template'], {
        sections,
        canManage: canManageChecklistItems,
      });
      setChecklistState((prev) => {
        const next = emptyChecklistState(sections);
        for (const key of Object.keys(next)) {
          if (prev[key]) next[key] = prev[key];
        }
        return next;
      });
      toast.success('Checklist atualizado');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao atualizar checklist');
    },
  });

  const handleAddChecklistItem = useCallback(
    async (sectionId: string, label: string) => {
      const trimmed = label.trim();
      if (!trimmed) return;
      const next = checklistSections.map((section) => {
        if (section.id !== sectionId) return section;
        return {
          ...section,
          items: [
            ...section.items,
            { id: createUniqueChecklistItemId(section, trimmed), label: trimmed },
          ],
        };
      });
      await updateChecklistTemplateMutation.mutateAsync(next);
    },
    [checklistSections, updateChecklistTemplateMutation]
  );

  const handleRemoveChecklistItem = useCallback(
    async (sectionId: string, itemId: string) => {
      const section = checklistSections.find((s) => s.id === sectionId);
      const item = section?.items.find((i) => i.id === itemId);
      if (!item) return;
      if (!window.confirm(`Excluir o item «${item.label}»?`)) return;
      const next = checklistSections.map((s) =>
        s.id !== sectionId ? s : { ...s, items: s.items.filter((i) => i.id !== itemId) }
      );
      await updateChecklistTemplateMutation.mutateAsync(next);
    },
    [checklistSections, updateChecklistTemplateMutation]
  );

  /** Muda a posição de um item dentro da seção do checklist (vale para todas as licitações). */
  const handleMoveChecklistItem = useCallback(
    async (sectionId: string, fromIndex: number, toIndex: number) => {
      const next = checklistSections.map((s) => {
        if (s.id !== sectionId) return s;
        const items = [...s.items];
        const [movido] = items.splice(fromIndex, 1);
        if (!movido) return s;
        items.splice(Math.max(0, Math.min(toIndex, items.length)), 0, movido);
        return { ...s, items };
      });
      await updateChecklistTemplateMutation.mutateAsync(next);
    },
    [checklistSections, updateChecklistTemplateMutation]
  );

  const saveAnaliseMutation = useMutation({
    mutationFn: async (opts?: { silent?: boolean }) => {
      const id = selectedIdRef.current;
      if (!id) throw new Error('Nenhuma licitação selecionada');
      const payload = analiseManualRef.current;
      const res = await api.patch(`/licitacoes/${id}/analise-manual`, {
        linkNotebookLm: payload.linkNotebookLm,
        linkPastaDrive: linkPastaDriveRef.current,
        analiseUsuario: payload.analiseUsuario,
        decisaoAnaliseFinal: payload.decisaoAnaliseFinal,
        analiseFinalTexto: payload.analiseFinalTexto,
        checklistAnalise: serializeChecklistForSave(payload.checklistState),
        analisePreliminar: payload.analisePreliminar,
        naoSeHabilita: payload.naoSeHabilita,
        naoSeHabilitaItens: payload.naoSeHabilitaItens,
      });
      return { licitacao: res.data?.data as Licitacao, silent: opts?.silent ?? false, id };
    },
    onMutate: () => {
      setSaveStatus('saving');
    },
    onSuccess: ({ licitacao, silent, id }) => {
      queryClient.setQueryData(['licitacao', id], licitacao);
      hasUserEditedRef.current = false;
      setHasUnsavedChanges(false);
      setSaveStatus('saved');
      if (!silent) toast.success('Checklist e análise salvos');
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      setSaveStatus('error');
      toast.error(err.response?.data?.message ?? 'Erro ao salvar checklist');
    },
  });

  const saveAnaliseRef = useRef(saveAnaliseMutation.mutate);
  saveAnaliseRef.current = saveAnaliseMutation.mutate;
  const saveAnaliseAsyncRef = useRef(saveAnaliseMutation.mutateAsync);
  saveAnaliseAsyncRef.current = saveAnaliseMutation.mutateAsync;

  /**
   * Salva o que o usuário editou e ainda não foi gravado (o salvamento automático espera até 60s)
   * antes de mudar a fase, arquivar ou trocar de aba. Retorna false se não conseguiu salvar.
   */
  const salvarPendencias = useCallback(async (): Promise<boolean> => {
    if (!selectedIdRef.current || !hasUserEditedRef.current) return true;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    try {
      await saveAnaliseAsyncRef.current({ silent: true });
      return true;
    } catch {
      toast.error('Não foi possível salvar as alterações. Tente salvar antes de continuar.');
      return false;
    }
  }, []);

  const triggerSave = useCallback(() => {
    if (!selectedIdRef.current || !hasUserEditedRef.current) return;
    // Não reinicia o timer a cada tecla — salva no máximo a cada 60s.
    if (autoSaveTimerRef.current) return;
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (!selectedIdRef.current || !hasUserEditedRef.current) return;
      saveAnaliseRef.current({ silent: true });
    }, AUTO_SAVE_MS);
  }, []);

  const handleSaveAnaliseNow = useCallback(() => {
    if (!selectedIdRef.current) return;
    hasUserEditedRef.current = true;
    analiseManualRef.current = {
      responsavelAnalise,
      linkNotebookLm,
      analiseUsuario,
      decisaoAnaliseFinal,
      analiseFinalTexto,
      checklistState,
      analisePreliminar,
      naoSeHabilita,
      naoSeHabilitaItens,
    };
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    saveAnaliseMutation.mutate({ silent: false });
  }, [
    saveAnaliseMutation,
    responsavelAnalise,
    linkNotebookLm,
    analiseUsuario,
    decisaoAnaliseFinal,
    analiseFinalTexto,
    checklistState,
    analisePreliminar,
    naoSeHabilita,
    naoSeHabilitaItens,
  ]);

  const finalizarAnaliseMutation = useMutation({
    mutationFn: async () => {
      const id = selectedIdRef.current;
      if (!id) throw new Error('Nenhuma licitação selecionada');

      analiseManualRef.current = {
        responsavelAnalise,
        linkNotebookLm,
        analiseUsuario,
        decisaoAnaliseFinal,
        analiseFinalTexto,
        checklistState,
        analisePreliminar,
        naoSeHabilita,
        naoSeHabilitaItens,
      };
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (hasUserEditedRef.current) {
        await saveAnaliseMutation.mutateAsync({ silent: true });
        hasUserEditedRef.current = false;
      }

      const res = await api.patch(`/licitacoes/${id}/finalizar-analise`);
      return res.data?.data as Licitacao;
    },
    onSuccess: (licitacao) => {
      if (selectedId) {
        queryClient.setQueryData(['licitacao', selectedId], licitacao);
      }
      toast.success('Análise finalizada.');
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao finalizar análise');
    },
  });

  const handleFinalizarAnalise = useCallback(() => {
    if (!selectedId || finalizarAnaliseMutation.isPending) return;
    if (!isValidNotebookLmUrl(linkNotebookLm)) {
      toast.error('Informe o link do caderno no Notebook LM para finalizar a análise.');
      return;
    }
    if (!isValidNotebookLmUrl(linkPastaDrive)) {
      toast.error('Informe o link da pasta no Drive para finalizar a análise.');
      return;
    }
    if (
      !window.confirm(
        'Finalizar a análise desta licitação? Você ainda poderá editar depois; o status voltará para "Em análise".'
      )
    ) {
      return;
    }
    finalizarAnaliseMutation.mutate();
  }, [finalizarAnaliseMutation, linkNotebookLm, linkPastaDrive, selectedId]);

  const handleExportChecklistPdf = useCallback(async () => {
    if (!selected) return;
    setExportingPdf(true);
    try {
      // Checklist em branco (sem marcações nem comentários), com códigos [1.1]… para a IA responder.
      await exportLicitacaoChecklistParaIaPdf({
        titulo: tituloParaExibicao(display ?? selected, list),
        sections: codigosChecklistParaIa(checklistSections).map((sec) => ({
          codigo: sec.codigo,
          title: sec.title,
          items: sec.items.map((it) => ({ codigo: it.codigo, label: it.label })),
        })),
      });
      toast.success('Checklist em branco exportado. Envie para a IA e importe o PDF respondido.');
    } catch {
      toast.error('Erro ao gerar o PDF. Tente novamente.');
    } finally {
      setExportingPdf(false);
    }
  }, [checklistSections, display, list, selected]);

  /** Limpa todo o checklist desta licitação (marcações e comentários), após confirmação. */
  const handleLimparChecklist = useCallback(() => {
    if (!selected) return;
    if (
      !window.confirm(
        'Tem certeza que deseja limpar todo o checklist desta licitação? Todas as marcações e comentários serão apagados.'
      )
    ) {
      return;
    }
    hasUserEditedRef.current = true;
    const vazio = emptyChecklistState(checklistSections);
    setChecklistState(vazio);
    analiseManualRef.current = { ...analiseManualRef.current, checklistState: vazio };
    triggerSave();
    toast.success('Checklist limpo.');
  }, [checklistSections, selected, triggerSave]);

  /** Lê o PDF devolvido pela IA e abre a prévia das respostas encontradas. */
  const handleImportChecklistFile = useCallback(
    async (file: File) => {
      setImportandoChecklist(true);
      try {
        const texto = await extrairTextoPdf(file);
        if (!texto.trim()) {
          toast.error('Este PDF não tem texto para ler (parece escaneado). Peça o PDF em texto à IA.');
          return;
        }
        setImportNomeArquivo(file.name);
        setImportRespostas(lerRespostasChecklist(texto, checklistSections));
      } catch {
        toast.error('Não foi possível ler o PDF. Confira o arquivo e tente de novo.');
      } finally {
        setImportandoChecklist(false);
      }
    },
    [checklistSections]
  );

  /** Preenche o checklist com as respostas confirmadas: marca o item e grava a resposta no comentário. */
  const aplicarChecklistImportado = useCallback(
    (respondidas: RespostaImportada[]) => {
      if (respondidas.length === 0) return;
      hasUserEditedRef.current = true;
      setChecklistState((prev) => {
        const next = { ...prev };
        for (const r of respondidas) {
          next[r.key] = { ...(prev[r.key] ?? { checked: false, comentario: '' }), checked: true, comentario: r.resposta };
        }
        analiseManualRef.current = { ...analiseManualRef.current, checklistState: next };
        return next;
      });
      triggerSave();
      setImportRespostas(null);
      toast.success(`${respondidas.length} item(ns) do checklist preenchido(s).`);
    },
    [triggerSave]
  );

  const handleExportAnalisePdf = useCallback(async () => {
    if (!selected) return;

    setExportingPdf(true);
    try {
      const manual = analiseManualRef.current;
      // Análise completa: análise preliminar no início e o checklist preenchido (todos os itens).
      const sections = buildChecklistExportSections(checklistSections, manual.checklistState);
      const responsavel =
        manual.responsavelAnalise.trim() || userData?.data?.name?.trim() || '';

      await exportLicitacaoAnalisePdf({
        titulo: tituloParaExibicao(display ?? selected, list),
        sectionTitle: 'Checklist preenchido',
        analisePreliminar: manual.analisePreliminar ?? null,
        fileBaseName: 'licitacao-analise',
        responsavelAnalise: responsavel,
        linkNotebookLm: manual.linkNotebookLm,
        linkPastaDrive: linkPastaDriveRef.current,
        analiseUsuario: manual.analiseUsuario,
        naoSeHabilita: manual.naoSeHabilita,
        naoSeHabilitaItens: manual.naoSeHabilitaItens.map((item) => ({
          title: item.title,
          isDone: item.isDone,
        })),
        sections: sections.map((section) => ({
          title: section.title,
          items: section.items.map((item) => ({
            label: item.label,
            checked: item.checked,
            comentario: item.comentario,
          })),
        })),
      });

      toast.success('Análise de viabilidade exportada em PDF.');
    } catch {
      toast.error('Erro ao gerar o PDF. Tente novamente.');
    } finally {
      setExportingPdf(false);
    }
  }, [checklistSections, display, list, selected, userData?.data?.name]);

  const updateChecklistItem = useCallback(
    (key: string, patch: Partial<ChecklistItemState>) => {
      hasUserEditedRef.current = true;
      setChecklistState((prev) => {
        const next = {
          ...prev,
          [key]: { ...(prev[key] ?? { checked: false, comentario: '' }), ...patch },
        };
        analiseManualRef.current = { ...analiseManualRef.current, checklistState: next };
        return next;
      });
      triggerSave();
    },
    [triggerSave]
  );

  const handleAnalisePreliminarChange = useCallback(
    (next: AnalisePreliminarData) => {
      hasUserEditedRef.current = true;
      setHasUnsavedChanges(true);
      setAnalisePreliminar(next);
      analiseManualRef.current = { ...analiseManualRef.current, analisePreliminar: next };
      triggerSave();
    },
    [triggerSave]
  );

  const handleExportPreliminarPdf = useCallback(async () => {
    setExportingPdf(true);
    try {
      const manual = analiseManualRef.current;
      await exportLicitacaoAnalisePreliminarPdf({
        data: manual.analisePreliminar,
        titulo: tituloParaExibicao(display ?? selected, list),
        responsavelAnalise:
          manual.responsavelAnalise.trim() || userData?.data?.name?.trim() || '',
        linkNotebookLm: manual.linkNotebookLm,
        linkPastaDrive: linkPastaDriveRef.current,
      });
      toast.success('Análise preliminar exportada em PDF.');
    } catch {
      toast.error('Erro ao gerar o PDF. Tente novamente.');
    } finally {
      setExportingPdf(false);
    }
  }, [display, list, selected, userData?.data?.name]);

  const assumirAnaliseMutation = useMutation({
    mutationFn: async () => {
      const id = selectedIdRef.current;
      if (!id) throw new Error('Nenhuma licitação selecionada');
      const res = await api.patch(`/licitacoes/${id}/assumir-analise`);
      return {
        licitacao: res.data?.data as Licitacao,
        id,
        message: res.data?.message as string | undefined,
      };
    },
    onSuccess: ({ licitacao, id, message }) => {
      queryClient.setQueryData(['licitacao', id], licitacao);
      setResponsavelAnalise(licitacao.analiseJson?.responsavelAnalise?.trim() ?? '');
      analiseManualRef.current = {
        ...analiseManualRef.current,
        responsavelAnalise: licitacao.analiseJson?.responsavelAnalise?.trim() ?? '',
      };
      toast.success(message ?? 'Análise assumida com sucesso.');
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Não foi possível assumir a análise.');
      void queryClient.invalidateQueries({ queryKey: ['licitacao', selectedId] });
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
  });

  const liberarAnaliseMutation = useMutation({
    mutationFn: async () => {
      const id = selectedIdRef.current;
      if (!id) throw new Error('Nenhuma licitação selecionada');
      const res = await api.patch(`/licitacoes/${id}/liberar-analise`);
      return {
        licitacao: res.data?.data as Licitacao,
        id,
        message: res.data?.message as string | undefined,
      };
    },
    onSuccess: ({ licitacao, id, message }) => {
      queryClient.setQueryData(['licitacao', id], licitacao);
      setResponsavelAnalise('');
      analiseManualRef.current = { ...analiseManualRef.current, responsavelAnalise: '' };
      toast.success(message ?? 'Análise liberada.');
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Não foi possível liberar a análise.');
    },
  });

  const handleLinkNotebookLmChange = useCallback(
    (value: string) => {
      hasUserEditedRef.current = true;
      setHasUnsavedChanges(true);
      setLinkNotebookLm(value);
      analiseManualRef.current = { ...analiseManualRef.current, linkNotebookLm: value };
      triggerSave();
    },
    [triggerSave]
  );

  const handleLinkPastaDriveChange = useCallback(
    (value: string) => {
      hasUserEditedRef.current = true;
      setHasUnsavedChanges(true);
      setLinkPastaDrive(value);
      linkPastaDriveRef.current = value;
      triggerSave();
    },
    [triggerSave]
  );

  const handleNaoSeHabilitaChange = useCallback(
    (enabled: boolean) => {
      hasUserEditedRef.current = true;
      setNaoSeHabilita(enabled);
      analiseManualRef.current = { ...analiseManualRef.current, naoSeHabilita: enabled };
      triggerSave();
    },
    [triggerSave]
  );

  const handleNaoSeHabilitaItensChange = useCallback(
    (items: NaoSeHabilitaItem[]) => {
      hasUserEditedRef.current = true;
      setNaoSeHabilitaItens(items);
      analiseManualRef.current = { ...analiseManualRef.current, naoSeHabilitaItens: items };
      triggerSave();
    },
    [triggerSave]
  );

  const handleAnaliseUsuarioChange = useCallback(
    (value: string) => {
      hasUserEditedRef.current = true;
      setAnaliseUsuario(value);
      analiseManualRef.current = { ...analiseManualRef.current, analiseUsuario: value };
      triggerSave();
    },
    [triggerSave]
  );

  const handleDecisaoAnaliseFinal = useCallback((value: LicitacaoDecisaoAnaliseFinal) => {
    setDecisaoAnaliseFinal(value);
    analiseManualRef.current = { ...analiseManualRef.current, decisaoAnaliseFinal: value };
  }, []);

  const handleAnaliseFinalTextoChange = useCallback((value: string) => {
    setAnaliseFinalTexto(value);
    analiseManualRef.current = { ...analiseManualRef.current, analiseFinalTexto: value };
  }, []);

  const decisaoSalva = display ? resolveDecisaoAnaliseFinal(display) : null;
  const analiseFinalTextoSalva = display?.analiseJson?.analiseFinalTexto ?? '';
  const decisaoFinalDirty =
    decisaoAnaliseFinal !== decisaoSalva || analiseFinalTexto !== analiseFinalTextoSalva;

  const saveDecisaoFinalMutation = useMutation({
    mutationFn: async () => {
      const id = selectedIdRef.current;
      if (!id) throw new Error('Nenhuma licitação selecionada');
      if (!decisaoAnaliseFinal) throw new Error('Selecione uma decisão antes de salvar');
      const res = await api.patch(`/licitacoes/${id}/analise-manual`, {
        decisaoAnaliseFinal,
        analiseFinalTexto,
      });
      return { licitacao: res.data?.data as Licitacao, id };
    },
    onSuccess: ({ licitacao, id }) => {
      queryClient.setQueryData(['licitacao', id], licitacao);
      queryClient.setQueriesData<Licitacao[]>({ queryKey: ['licitacoes'] }, (old) => {
        if (!old) return old;
        return old.map((item) =>
          item.id === id
            ? {
                ...item,
                analiseJson: {
                  ...(item.analiseJson ?? {}),
                  ...(licitacao.analiseJson ?? {}),
                },
              }
            : item
        );
      });
      toast.success('Decisão salva com sucesso');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao salvar decisão');
    },
  });

  const handleSalvarDecisaoFinal = useCallback(() => {
    if (!selectedIdRef.current || !decisaoAnaliseFinal || !decisaoFinalDirty) return;
    saveDecisaoFinalMutation.mutate();
  }, [decisaoAnaliseFinal, decisaoFinalDirty, saveDecisaoFinalMutation]);

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/licitacoes/${id}`);
      return id;
    },
    onSuccess: (id) => {
      toast.success('Processo excluído da análise');
      if (selectedId === id) setSelectedId(null);
      queryClient.removeQueries({ queryKey: ['licitacao', id] });
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
      void queryClient.invalidateQueries({ queryKey: ['licitacoes-planilha-regioes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao excluir');
    },
  });

  const arquivarMutation = useMutation({
    mutationFn: async ({
      id,
      motivo,
    }: {
      id: string;
      motivo: LicitacaoArquivadaMotivo;
    }) => {
      const res = await api.patch(`/licitacoes/${id}/arquivar`, { motivo });
      return {
        licitacao: res.data?.data as Licitacao,
        message: (res.data?.message as string | undefined) ?? 'Análise arquivada.',
      };
    },
    onSuccess: ({ licitacao, message }, variables) => {
      toast.success(
        variables.motivo === 'orcamento'
          ? 'Enviada para a aba Orçamento.'
          : message
      );
      if (selectedId === licitacao.id && (!isArquivadasView || variables.motivo === 'orcamento')) {
        setSelectedId(null);
      }
      queryClient.removeQueries({ queryKey: ['licitacao', licitacao.id] });
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao arquivar análise');
    },
  });

  const desarquivarMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.patch(`/licitacoes/${id}/desarquivar`);
      return res.data?.data as Licitacao;
    },
    onSuccess: (licitacao) => {
      toast.success('Análise restaurada para a fila de processos.');
      if (selectedId === licitacao.id) setSelectedId(null);
      queryClient.removeQueries({ queryKey: ['licitacao', licitacao.id] });
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao desarquivar análise');
    },
  });

  const enviarArquivoMutation = useMutation({
    mutationFn: async ({
      id,
      motivo,
    }: {
      id: string;
      motivo?: LicitacaoArquivadaMotivo;
    }) => {
      const res = await api.patch(`/licitacoes/${id}/enviar-arquivo`, {
        ...(motivo ? { motivo } : {}),
      });
      return res.data?.data as Licitacao;
    },
    onSuccess: (licitacao) => {
      toast.success('Licitação enviada para o Arquivo.');
      if (selectedId === licitacao.id) setSelectedId(null);
      queryClient.removeQueries({ queryKey: ['licitacao', licitacao.id] });
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao enviar para o Arquivo');
    },
  });

  const setStatusSelecionadoMutation = useMutation({
    mutationFn: async ({
      id,
      motivo,
    }: {
      id: string;
      motivo: LicitacaoArquivadaMotivo;
    }) => {
      const res = await api.patch(`/licitacoes/${id}/status-selecionado`, { motivo });
      return {
        licitacao: res.data?.data as Licitacao,
        message:
          (res.data?.message as string | undefined) ??
          'Status selecionado. Clique em Arquivar para enviar ao Arquivo.',
      };
    },
    onSuccess: ({ licitacao, message }) => {
      toast.success(message);
      setStatusSelectHighlight(false);
      queryClient.setQueryData(['licitacao', licitacao.id], licitacao);
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao selecionar status');
    },
  });

  /** Arquivar: pede para atualizar o status final e só depois arquiva. */
  const handleEnviarParaArquivo = useCallback(() => {
    if (!selectedId || enviarArquivoMutation.isPending) return;
    const atual = display ? resolveStatusParaArquivar(display) : null;
    setArquivarStatus(atual && isStatusArquivoPermitido(atual) ? atual : '');
    setArquivarModalAberto(true);
  }, [display, enviarArquivoMutation.isPending, selectedId]);

  const confirmarArquivar = useCallback(async () => {
    if (!selectedId || !arquivarStatus || !isStatusArquivoPermitido(arquivarStatus)) return;
    setStatusSelectHighlight(false);
    setArquivarModalAberto(false);
    if (!(await salvarPendencias())) return;
    enviarArquivoMutation.mutate({ id: selectedId, motivo: arquivarStatus });
  }, [arquivarStatus, enviarArquivoMutation, salvarPendencias, selectedId]);

  const setAnaliseEtapaMutation = useMutation({
    mutationFn: async ({
      id,
      etapa,
    }: {
      id: string;
      etapa: LicitacaoAnaliseEtapa;
    }) => {
      const res = await api.patch(`/licitacoes/${id}/analise-etapa`, { etapa });
      return {
        licitacao: res.data?.data as Licitacao,
        message:
          (res.data?.message as string | undefined) ??
          (etapa === 'em_analise'
            ? 'Enviada para a aba Em Análise.'
            : 'Enviada para a aba Análise Preliminar.'),
      };
    },
    onSuccess: ({ licitacao, message }) => {
      toast.success(message);
      if (selectedId === licitacao.id) setSelectedId(null);
      queryClient.removeQueries({ queryKey: ['licitacao', licitacao.id] });
      void queryClient.invalidateQueries({ queryKey: ['licitacoes'] });
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast.error(err.response?.data?.message ?? 'Erro ao alterar etapa da análise');
    },
  });

  const handleAtualizarStatusAnalise = useCallback(
    (motivo: LicitacaoArquivadaMotivo) => {
      if (!selectedId || arquivarMutation.isPending) return;
      const atual = display ? resolveArquivadaMotivo(display) : null;
      if (atual === motivo) return;
      const confirmMessage =
        motivo === 'orcamento'
          ? 'Enviar para Orçamento? A análise ficará disponível na aba Orçamento.'
          : motivo === 'aguardando_aprovacao'
            ? isArquivadasView
              ? 'Alterar status para Análise diretoria?'
              : 'Enviar para Análise Diretoria? A análise sairá da lista atual e ficará disponível na aba Análise Diretoria.'
            : isArquivadasView
              ? `Alterar status para ${arquivadaMotivoConfirmLabel(motivo)}?`
              : `Definir status como ${arquivadaMotivoConfirmLabel(motivo)}?`;
      if (!window.confirm(confirmMessage)) return;
      arquivarMutation.mutate({ id: selectedId, motivo });
    },
    [arquivarMutation, display, isArquivadasView, selectedId]
  );

  const handleStatusSelect = useCallback(
    (motivo: LicitacaoArquivadaMotivo) => {
      if (!selectedId) return;
      // Em Preliminar / Em Análise: status de arquivo só seleciona; Arquivar envia depois.
      if (!isArquivadasView && isStatusArquivoPermitido(motivo)) {
        const atual = display ? resolveStatusSelecionado(display) : null;
        if (atual === motivo) return;
        setStatusSelecionadoMutation.mutate({ id: selectedId, motivo });
        return;
      }
      // Análise diretoria / Orçamento (ou troca de status já na Diretoria)
      handleAtualizarStatusAnalise(motivo);
    },
    [
      display,
      handleAtualizarStatusAnalise,
      isArquivadasView,
      selectedId,
      setStatusSelecionadoMutation,
    ]
  );

  /** Fase atual do processo aberto. */
  const faseAtual: 'preliminar' | 'em_analise' | 'diretoria' = isPreliminarView
    ? 'preliminar'
    : isArquivadasView
      ? 'diretoria'
      : 'em_analise';

  /** Botão Fase: só muda de fase (as mesmas ações de antes). */
  const handleFaseSelect = useCallback(
    async (fase: string) => {
      if (!selectedId || fase === faseAtual) return;
      // Salva automaticamente o que estiver pendente antes de mudar de fase.
      if (!(await salvarPendencias())) return;
      if (fase === 'claude' || fase === 'preliminar' || fase === 'em_analise') {
        const nome =
          fase === 'claude' ? 'Análise Claude' : fase === 'preliminar' ? 'Análise Preliminar' : 'Em Análise';
        if (!window.confirm(`Enviar para ${nome}? O processo sairá da lista atual e ficará na aba ${nome}.`)) return;
        setAnaliseEtapaMutation.mutate({ id: selectedId, etapa: fase });
        return;
      }
      if (fase === 'diretoria') handleAtualizarStatusAnalise('aguardando_aprovacao');
      else if (fase === 'orcamento') handleAtualizarStatusAnalise('orcamento');
    },
    [faseAtual, handleAtualizarStatusAnalise, salvarPendencias, selectedId, setAnaliseEtapaMutation]
  );

  /** Botão Status: só classifica (não move o processo). */
  const handleStatusClassificar = useCallback(
    (motivo: LicitacaoArquivadaMotivo) => {
      if (!selectedId || !isStatusArquivoPermitido(motivo)) return;
      const atual = display ? resolveStatusSelecionado(display) : null;
      if (atual === motivo) return;
      setStatusSelecionadoMutation.mutate({ id: selectedId, motivo });
    },
    [display, selectedId, setStatusSelecionadoMutation]
  );

  useEffect(() => {
    setStatusSelectHighlight(false);
  }, [selectedId]);

  const handleEnviarParaEmAnalise = useCallback(() => {
    if (!selectedId || setAnaliseEtapaMutation.isPending) return;
    if (
      !window.confirm(
        'Enviar para Em Análise? O processo sairá da Análise Preliminar e ficará disponível na aba Em Análise.'
      )
    ) {
      return;
    }
    setAnaliseEtapaMutation.mutate({ id: selectedId, etapa: 'em_analise' });
  }, [selectedId, setAnaliseEtapaMutation]);

  const handleEnviarParaAnalisePreliminar = useCallback(() => {
    if (!selectedId || setAnaliseEtapaMutation.isPending) return;
    if (
      !window.confirm(
        'Voltar para Análise Preliminar? O processo sairá de Em Análise e ficará disponível na aba Análise Preliminar.'
      )
    ) {
      return;
    }
    setAnaliseEtapaMutation.mutate({ id: selectedId, etapa: 'preliminar' });
  }, [selectedId, setAnaliseEtapaMutation]);

  const handleDesarquivarAnalise = useCallback(() => {
    if (!selectedId || desarquivarMutation.isPending) return;
    if (
      !window.confirm(
        'Restaurar esta análise para a lista de processos a serem analisados?'
      )
    ) {
      return;
    }
    desarquivarMutation.mutate(selectedId);
  }, [desarquivarMutation, selectedId]);

  useEffect(() => {
    const flushPendingSave = () => {
      if (!selectedIdRef.current || !hasUserEditedRef.current) return;
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      saveAnaliseRef.current({ silent: true });
    };
    window.addEventListener('beforeunload', flushPendingSave);
    return () => window.removeEventListener('beforeunload', flushPendingSave);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };
  const currentUserId =
    typeof userData?.data?.id === 'string' ? userData.data.id : '';
  const isAdminUser =
    Boolean(userData?.data?.isAdmin) ||
    String(userData?.data?.employee?.position ?? '').toLowerCase() === 'administrador';

  const claimedIds = parseResponsavelAnaliseIds(display?.analiseJson?.responsavelAnaliseId);
  const claimedByName = claimedIds.length
    ? display?.analiseJson?.responsavelAnalise?.trim() || responsavelAnalise.trim() || ''
    : '';
  // Assumida somente após clique em «Assumir tarefa» (grava responsavelAnaliseId).
  const isClaimed = claimedIds.length > 0;
  const isClaimedByMe = Boolean(
    currentUserId && claimedIds.includes(currentUserId)
  );
  const isClaimedByOther = Boolean(isClaimed && !isClaimedByMe);
  const canEditAnaliseManual =
    !isArquivadasView &&
    !(display && isAnaliseManualFinalizada(display)) &&
    (isClaimedByMe || (isAdminUser && isClaimed));
  const canLiberarAnalise = isClaimed && (isClaimedByMe || isAdminUser);

  const filterFieldClassName =
    'h-10 w-full rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100';
  const filterLabelClassName =
    'mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400';

  const clearListFilters = () => {
    if (isPreliminarView) {
      setSearchPreliminar('');
      setDataInicioPreliminar('');
      setDataFimPreliminar('');
      setRegiaoKeyPreliminar('');
      setEstadoPreliminar('');
    } else {
      setSearch('');
      setDataInicio('');
      setDataFim('');
      setRegiaoKey('');
      setEstado('');
    }
    setArquivadaMotivoFilter('');
    setDecisaoAnaliseFinalFilter('');
  };

  const renderLicitacaoListToolbar = () => (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-gray-500 dark:text-gray-400">
        Use a lista para localizar e abrir um processo.
        {hasActiveFilters || listSearch.trim() ? (
          <span className="ml-1 text-xs text-red-600 dark:text-red-400">
            ({list.length} filtrada{list.length === 1 ? '' : 's'})
          </span>
        ) : null}
      </p>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        {showAnaliseLayout && !isPreliminarView && selected ? (
          <button
            type="button"
            onClick={() => void handleExportAnalisePdf()}
            disabled={exportingPdf}
            title="PDF com a análise preliminar e o checklist preenchido"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-400 px-4 text-sm font-semibold text-amber-950 shadow-sm transition-colors hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {exportingPdf ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Download className="h-4 w-4" aria-hidden />
            )}
            {exportingPdf ? 'Gerando PDF…' : 'Exportar Análise'}
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setListPanelExpanded(true)}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700"
        >
          <ClipboardList className="h-4 w-4" />
          Licitações
          <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
            {list.length}
          </span>
        </button>
      </div>
    </div>
  );

  const renderLicitacaoListModal = () => (
    <>
      <CardHeader className="shrink-0 space-y-3 border-b border-gray-100 px-4 pb-3 pt-4 dark:border-gray-800">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500">
              Licitações
            </h2>
            <p className="mt-0.5 text-xs text-gray-400">
              {list.length} {list.length === 1 ? 'licitação' : 'licitações'}
              {hasActiveFilters || listSearch.trim() ? ' (filtradas)' : ''}
            </p>
          </div>
          <button
            type="button"
            title="Fechar"
            aria-label="Fechar lista"
            onClick={() => setListPanelExpanded(false)}
            className="rounded-md p-1.5 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-gray-800 dark:hover:text-gray-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          <div className="relative min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar órgão, processo ou título..."
              value={listSearch}
              onChange={(e) =>
                isPreliminarView
                  ? setSearchPreliminar(e.target.value)
                  : setSearch(e.target.value)
              }
              className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
            />
          </div>

          <div
            className={`grid grid-cols-2 gap-2 ${
              isArquivadasView ? 'md:grid-cols-3 xl:grid-cols-6' : 'md:grid-cols-4'
            }`}
          >
            <label className="min-w-0">
              <span className={filterLabelClassName}>De</span>
              <input
                type="date"
                aria-label="De"
                value={listDataInicio}
                onChange={(e) =>
                  isPreliminarView
                    ? setDataInicioPreliminar(e.target.value)
                    : setDataInicio(e.target.value)
                }
                className={filterFieldClassName}
              />
            </label>
            <label className="min-w-0">
              <span className={filterLabelClassName}>Até</span>
              <input
                type="date"
                aria-label="Até"
                value={listDataFim}
                min={listDataInicio || undefined}
                onChange={(e) =>
                  isPreliminarView
                    ? setDataFimPreliminar(e.target.value)
                    : setDataFim(e.target.value)
                }
                className={filterFieldClassName}
              />
            </label>
            <label className="min-w-0">
              <span className={filterLabelClassName}>Região</span>
              <select
                aria-label="Região"
                value={listRegiaoKey}
                onChange={(e) =>
                  isPreliminarView
                    ? setRegiaoKeyPreliminar(e.target.value)
                    : setRegiaoKey(e.target.value)
                }
                className={filterFieldClassName}
              >
                <option value="">Todas</option>
                {regiaoTabs.map((tab) => (
                  <option key={tab.key} value={tab.key}>
                    {tab.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0">
              <span className={filterLabelClassName}>Estado</span>
              <select
                aria-label="Estado"
                value={listEstado}
                onChange={(e) =>
                  isPreliminarView
                    ? setEstadoPreliminar(e.target.value)
                    : setEstado(e.target.value)
                }
                className={filterFieldClassName}
              >
                <option value="">Todos</option>
                {BRASIL_UFS.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </label>
            {isArquivadasView ? (
              <label className="min-w-0">
                <span className={filterLabelClassName}>Categoria</span>
                <select
                  aria-label="Categoria do arquivamento"
                  value={arquivadaMotivoFilter}
                  onChange={(e) =>
                    setArquivadaMotivoFilter(e.target.value as LicitacaoArquivadaMotivo | '')
                  }
                  className={filterFieldClassName}
                >
                  <option value="">Todas</option>
                  {ANALISE_FINAL_MOTIVO_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {isArquivadasView ? (
              <label className="min-w-0">
                <span className={filterLabelClassName}>Decisão</span>
                <select
                  aria-label="Decisão de participação"
                  value={decisaoAnaliseFinalFilter}
                  onChange={(e) =>
                    setDecisaoAnaliseFinalFilter(
                      e.target.value as LicitacaoDecisaoAnaliseFinal | ''
                    )
                  }
                  className={filterFieldClassName}
                >
                  <option value="">Todas</option>
                  {DECISAO_ANALISE_FINAL_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {hasActiveFilters || listSearch.trim() ? (
            <button
              type="button"
              onClick={clearListFilters}
              className="w-fit text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400"
            >
              Limpar filtros
            </button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-3 pt-2">
        {loadingList ? (
          <div className="flex flex-1 items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-red-600" />
          </div>
        ) : list.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500">
            {hasSearchOrFilters
              ? 'Nenhum resultado.'
              : isArquivadasView
                ? arquivadaMotivoFilter || decisaoAnaliseFinalFilter
                  ? 'Nenhuma análise com os filtros selecionados.'
                  : 'Nenhuma análise em Análise Diretoria.'
                : isPreliminarView
                  ? 'Nenhum processo na Análise Preliminar. Envie processos pela aba Análise Claude.'
                  : 'Nenhum processo em Em Análise. Envie processos pela Análise Preliminar (Status → Em Análise).'}
          </p>
        ) : (
          <ul
            className="min-h-0 flex-1 divide-y divide-gray-200 overflow-y-auto pr-0.5 dark:divide-gray-700"
            role="listbox"
            aria-label="Licitações"
          >
            {list.map((item) => {
              const active = selectedId === item.id;
              const statusLabel = licitacaoStatusLabel(item, isArquivadasView);
              const decisao = isArquivadasView ? resolveDecisaoAnaliseFinal(item) : null;
              const decisaoLabel = decisaoAnaliseFinalLabel(decisao);
              const statusDate =
                isArquivadasView && item.arquivadaEm
                  ? formatDateOnly(item.arquivadaEm)
                  : formatDateOnly(item.createdAt);
              const titulo = tituloParaExibicao(item, list);
              const responsavelLabel =
                !isArquivadasView && item.analiseJson?.responsavelAnaliseId?.trim()
                  ? item.analiseJson.responsavelAnalise?.trim() || 'Assumida'
                  : !isArquivadasView
                    ? 'Disponível'
                    : null;
              return (
                <li key={item.id} className="group relative py-0.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      setSelectedId(item.id);
                      setListPanelExpanded(false);
                    }}
                    className={`w-full rounded-lg px-4 py-3 pr-10 text-left transition-colors ${
                      active
                        ? 'bg-red-600 text-white shadow-sm'
                        : 'hover:bg-gray-100 dark:hover:bg-gray-800'
                    }`}
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <p
                        className="min-w-0 whitespace-normal break-words text-sm font-medium"
                        title={titulo}
                      >
                        {titulo}
                      </p>
                      <div className="flex shrink-0 flex-row flex-wrap items-center gap-1">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium leading-tight ${licitacaoStatusBadgeClass(item, active, isArquivadasView)}`}
                        >
                          {statusLabel}
                        </span>
                        {decisaoLabel ? (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium leading-tight ${decisaoAnaliseFinalBadgeClass(decisao!, active)}`}
                          >
                            {decisaoLabel}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <p className={`mt-1 text-xs ${active ? 'text-red-100' : 'text-gray-500'}`}>
                      <span>{statusDate}</span>
                      {item.estado ? (
                        <>
                          {' · '}
                          <span>{item.estado}</span>
                        </>
                      ) : null}
                      {item.regiaoKey ? (
                        <>
                          {' · '}
                          <span>
                            {regiaoTabs.find((t) => t.key === item.regiaoKey)?.label ??
                              item.regiaoKey}
                          </span>
                        </>
                      ) : null}
                      {responsavelLabel ? (
                        <>
                          {' · '}
                          <span>{responsavelLabel}</span>
                        </>
                      ) : null}
                    </p>
                  </button>
                  <button
                    type="button"
                    title="Excluir processo"
                    disabled={deleteMutation.isPending}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (
                        window.confirm(
                          'Excluir este processo da análise? O aceite na planilha será mantido.'
                        )
                      ) {
                        deleteMutation.mutate(item.id);
                      }
                    }}
                    className={`absolute right-1.5 top-1.5 rounded-md p-1.5 opacity-80 transition-opacity hover:opacity-100 disabled:opacity-40 ${
                      active
                        ? 'text-white hover:bg-white/20'
                        : 'text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </>
  );


  if (loadingUser) {
    return (
      <ProtectedRoute route="/ponto/licitacoes">
        <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute route="/ponto/licitacoes">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <div className="space-y-5">
          <header className="flex flex-col gap-4">
            <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              {/* Fases de apoio: separadas das fases do processo, no canto superior esquerdo. */}
              <nav
                aria-label="Fases de apoio"
                className="flex flex-wrap items-center justify-center gap-1.5 lg:col-start-1 lg:row-start-1 lg:justify-start lg:self-start"
              >
                <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  Apoio
                </span>
                {(
                  [
                    { id: 'habilitacao-pendente' as const, label: 'Habilitação Pendente' },
                    { id: 'consulta-rapida-cats' as const, label: 'Consulta Rápida - CATs' },
                    { id: 'banco-cats' as const, label: 'Banco CATs' },
                  ] as const
                ).map((tab) => {
                  const active = viewMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={async () => {
                        if (tab.id !== viewMode && !(await salvarPendencias())) return;
                        setViewMode(tab.id);
                      }}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex h-9 items-center whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors ${
                        active
                          ? 'border-red-600 bg-red-600 text-white shadow-sm'
                          : 'border-gray-300 bg-white text-gray-700 hover:border-red-300 hover:text-red-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-red-700 dark:hover:text-red-300'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </nav>
              <div className="text-center lg:col-start-2">
                <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">
                  Licitações
                </h1>
                <p className="mt-2 text-sm sm:text-base text-gray-600 dark:text-gray-400">
                  Processos, checklist de análise manual e licitações por região.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 lg:col-start-3 lg:row-start-1 lg:justify-end">
                <span className="group/notebook-info relative shrink-0">
                  <button
                    type="button"
                    aria-describedby="notebook-lm-login-hint"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200"
                  >
                    <Info className="h-4 w-4" aria-hidden />
                  </button>
                  <span
                    id="notebook-lm-login-hint"
                    role="tooltip"
                    className="pointer-events-none absolute right-0 top-full z-30 mt-2 w-max max-w-[16rem] rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-left text-xs font-normal leading-relaxed text-gray-700 opacity-0 shadow-lg transition-opacity duration-150 invisible group-hover/notebook-info:visible group-hover/notebook-info:opacity-100 group-focus-within/notebook-info:visible group-focus-within/notebook-info:opacity-100 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                  >
                    Acesse com o e-mail {NOTEBOOK_LM_LOGIN_EMAIL}.
                  </span>
                </span>
                <a
                  href={NOTEBOOK_LM_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-700"
                >
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
                  Abrir Notebook LM
                </a>
              </div>
            </div>
          </header>

          {arquivarModalAberto ? (
            <AppModalOverlay className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/50 p-4">
              <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700">
                  <Archive className="h-6 w-6 text-gray-700 dark:text-gray-200" aria-hidden />
                </div>
                <h3 className="text-center text-lg font-semibold text-gray-900 dark:text-gray-100">Arquivar licitação</h3>
                <p className="mt-1 text-center text-sm text-gray-600 dark:text-gray-400">
                  Atualize o status final antes de arquivar. A licitação vai para o Arquivo com esse status.
                </p>
                <div className="mt-5 space-y-2">
                  {ARQUIVADA_MOTIVO_OPTIONS.filter((o) => isStatusArquivoPermitido(o.value)).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setArquivarStatus(option.value)}
                      className={`flex w-full items-center justify-between rounded-lg border-2 px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                        arquivarStatus === option.value
                          ? 'border-red-500 bg-red-50 text-red-800 dark:border-red-500 dark:bg-red-950/30 dark:text-red-200'
                          : 'border-gray-200 text-gray-800 hover:border-gray-300 dark:border-gray-600 dark:text-gray-100 dark:hover:border-gray-500'
                      }`}
                    >
                      {option.singular}
                      {arquivarStatus === option.value ? <span className="text-xs font-semibold">Selecionado</span> : null}
                    </button>
                  ))}
                </div>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setArquivarModalAberto(false)}
                    className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!arquivarStatus}
                    onClick={confirmarArquivar}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Archive className="h-4 w-4" aria-hidden />
                    Arquivar
                  </button>
                </div>
              </div>
            </AppModalOverlay>
          ) : null}

          <LicitacaoChecklistImportModal
            respostas={importRespostas}
            nomeArquivo={importNomeArquivo}
            onClose={() => setImportRespostas(null)}
            onConfirmar={aplicarChecklistImportado}
          />

          <AppUnderlineTabList aria-label="Seções do módulo">
            {(
              [
                { id: 'arquivo' as const, label: 'Arquivo' },
                { id: 'regioes' as const, label: 'Por Região' },
                { id: 'claude' as const, label: 'Análise Claude' },
                { id: 'revisao' as const, label: 'Revisão Técnica' },
                { id: 'preliminar' as const, label: 'Análise Preliminar' },
                { id: 'analise' as const, label: 'Em Análise' },
                { id: 'arquivadas' as const, label: 'Análise Diretoria' },
                { id: 'orcamento' as const, label: 'Orçamento' },
              ] as const
            ).map((tab) => {
              const active = viewMode === tab.id;
              return (
                <AppUnderlineTabButton
                  key={tab.id}
                  active={active}
                  onClick={async () => {
                    if (tab.id !== viewMode && !(await salvarPendencias())) return;
                    if (tab.id === 'arquivadas') setSelectedId(null);
                    setViewMode(tab.id);
                  }}
                  className="inline-flex items-center whitespace-nowrap px-2.5 py-3 text-sm font-medium sm:px-4 sm:text-base"
                >
                  {tab.label}
                </AppUnderlineTabButton>
              );
            })}
          </AppUnderlineTabList>

          {isCatsView ? (
            <div
              role="note"
              className="flex flex-col gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800/60 dark:bg-amber-950/30 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 gap-2.5">
                <Info
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                  aria-hidden
                />
                <div className="min-w-0 space-y-1.5">
                  <p className="text-sm leading-relaxed text-amber-950 dark:text-amber-100">
                    A consulta de habilitação técnica é baseada no banco de dados das CAT&apos;s.
                    Caso sua busca não retorne o resultado desejado, complemente sua pesquisa nos
                    PDFs disponíveis no drive do setor de contratos.
                  </p>
                  <p className="text-sm leading-relaxed text-amber-950 dark:text-amber-100">
                    Atente-se para grafia de sua pesquisa, teste diferentes combinações de
                    palavras-chave.
                  </p>
                </div>
              </div>
              <a
                href={DRIVE_CATS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-50 dark:hover:bg-amber-950/80"
              >
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden />
                Abrir drive das CATs
              </a>
            </div>
          ) : null}

          {viewMode === 'regioes' ? (
            <AppUnderlineTabList aria-label="Regiões">
              {(loadingRegiaoTabs && regiaoTabs.length === 0
                ? [
                    { key: 'centro-oeste', label: 'Região Centro-Oeste' },
                    { key: 'sudeste', label: 'Região Sudeste' },
                    { key: 'nordeste', label: 'Região Nordeste' },
                    { key: 'sul', label: 'Região Sul' },
                    { key: 'norte', label: 'Região Norte' },
                  ]
                : regiaoTabs
              ).map((tab) => {
                const active = tab.key === planilhaRegiaoKey;
                const count =
                  typeof (tab as LicitacaoRegiaoTab).count === 'number'
                    ? (tab as LicitacaoRegiaoTab).count
                    : null;
                return (
                  <AppUnderlineTabButton
                    key={tab.key}
                    active={active}
                    onClick={() => setPlanilhaRegiaoKey(tab.key)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-2.5 text-xs sm:px-3 sm:text-sm"
                  >
                    <span>{tab.label.replace(/^Região\s+/i, '')}</span>
                    {count != null ? (
                      <span
                        className={`inline-flex min-w-[1.25rem] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                          active
                            ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'
                            : 'bg-gray-200/80 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                        }`}
                      >
                        {count}
                      </span>
                    ) : null}
                  </AppUnderlineTabButton>
                );
              })}
            </AppUnderlineTabList>
          ) : null}

          {viewMode === 'regioes' ? (
            <LicitacoesRegiaoPanel regiaoKey={planilhaRegiaoKey} />
          ) : viewMode === 'claude' ? (
            <LicitacaoAnaliseClaudePanel />
          ) : viewMode === 'revisao' ? (
            <LicitacaoRevisaoTecnicaPanel />
          ) : viewMode === 'arquivo' ? (
            <LicitacaoArquivoPanel />
          ) : isCatsView ? (
            <>
              {mountedCatsPanels.banco ? (
                <div
                  hidden={viewMode !== 'banco-cats'}
                  aria-hidden={viewMode !== 'banco-cats'}
                >
                  <BancoCatsPanel instanceId="banco-cats" />
                </div>
              ) : null}
              {mountedCatsPanels.rapida ? (
                <div
                  hidden={viewMode !== 'consulta-rapida-cats'}
                  aria-hidden={viewMode !== 'consulta-rapida-cats'}
                >
                  <BancoCatsPanel instanceId="consulta-rapida-cats" />
                </div>
              ) : null}
            </>
          ) : viewMode === 'orcamento' ? (
            <LicitacaoOrcamentoPanel />
          ) : viewMode === 'habilitacao-pendente' ? (
            <LicitacaoHabilitacaoPendentePanel />
          ) : (
            <div className="space-y-5">
            {renderLicitacaoListToolbar()}
            {listPanelExpanded ? (
              <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2100] flex items-center justify-center p-3">
                <div
                  className="absolute inset-0 bg-black/50"
                  onClick={() => setListPanelExpanded(false)}
                  aria-hidden
                />
                <aside
                  className="relative z-10 w-[min(100%,56rem)]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Card
                    padding="none"
                    className="flex h-[min(900px,92vh)] flex-col overflow-hidden shadow-2xl"
                  >
                    {renderLicitacaoListModal()}
                  </Card>
                </aside>
              </AppModalOverlay>
            ) : null}

            <main className="min-w-0 space-y-5">
              {!selectedId ? (
                loadingList ? (
                  <Card className="border-dashed">
                    <CardContent className="flex flex-col items-center justify-center py-20 text-center">
                      <Loader2 className="mb-3 h-7 w-7 animate-spin text-red-600" aria-hidden />
                      <p className="font-medium text-gray-900 dark:text-gray-100">Carregando licitações…</p>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        Buscando os processos desta etapa. Só um instante.
                      </p>
                    </CardContent>
                  </Card>
                ) : list.length > 0 ? (
                  <Card>
                    <CardContent className="p-0">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-5 py-4 dark:border-gray-700">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-10 min-w-[2.5rem] items-center justify-center rounded-xl bg-red-600 px-2 text-lg font-bold tabular-nums text-white">
                            {list.length}
                          </span>
                          <div>
                            <p className="font-semibold text-gray-900 dark:text-gray-100">
                              {isArquivadasView
                                ? 'análise(s) na Diretoria'
                                : isPreliminarView
                                  ? 'processo(s) na Análise Preliminar'
                                  : 'processo(s) em análise'}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-gray-400">Escolha um processo para abrir.</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setListPanelExpanded(true)}
                          className="inline-flex h-9 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                        >
                          <ClipboardList className="h-4 w-4" />
                          Ver todos e filtrar
                        </button>
                      </div>
                      <ul className="divide-y divide-gray-100 dark:divide-gray-700/70">
                        {list.slice(0, 8).map((item) => {
                          const titulo = tituloParaExibicao(item, list);
                          const responsavel =
                            !isArquivadasView && item.analiseJson?.responsavelAnaliseId?.trim()
                              ? item.analiseJson.responsavelAnalise?.trim() || 'Assumida'
                              : !isArquivadasView
                                ? 'Disponível'
                                : null;
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                onClick={() => setSelectedId(item.id)}
                                className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60"
                              >
                                <span className="min-w-0">
                                  <span className="block break-words text-sm font-medium text-gray-900 dark:text-gray-100">
                                    {titulo}
                                  </span>
                                  <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                                    {formatDateOnly(
                                      isArquivadasView && item.arquivadaEm ? item.arquivadaEm : item.createdAt
                                    )}
                                    {item.estado ? ` · ${item.estado}` : ''}
                                    {responsavel ? ` · ${responsavel}` : ''}
                                  </span>
                                </span>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium leading-tight ${licitacaoStatusBadgeClass(item, false, isArquivadasView)}`}
                                >
                                  {licitacaoStatusLabel(item, isArquivadasView)}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {list.length > 8 ? (
                        <button
                          type="button"
                          onClick={() => setListPanelExpanded(true)}
                          className="w-full border-t border-gray-200 px-5 py-2.5 text-center text-sm font-medium text-red-600 hover:bg-red-50 dark:border-gray-700 dark:text-red-400 dark:hover:bg-red-950/30"
                        >
                          Ver os outros {list.length - 8} processo(s)
                        </button>
                      ) : null}
                    </CardContent>
                  </Card>
                ) : (
                <Card className="border-dashed">
                  <CardContent className="flex flex-col items-center justify-center py-20 text-center">
                    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 dark:bg-red-950/40">
                      <FileText className="h-6 w-6 text-red-600 dark:text-red-400" />
                    </div>
                    <p className="font-medium text-gray-900 dark:text-gray-100">
                      Selecione um processo na lista
                    </p>
                    <p className="mt-1 max-w-sm text-sm text-gray-500 dark:text-gray-400">
                      {isArquivadasView
                        ? 'Abra a lista de licitações para consultar as análises da Diretoria.'
                        : isPreliminarView
                          ? 'Abra a lista de licitações para escolher um processo. Eles chegam pela aba Análise Claude.'
                          : 'Abra a lista de licitações para escolher um processo. Eles chegam aqui ao enviar da Análise Preliminar.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setListPanelExpanded(true)}
                      className="mt-5 inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-red-700"
                    >
                      <ClipboardList className="h-4 w-4" />
                      Abrir lista de licitações
                    </button>
                  </CardContent>
                </Card>
                )
              ) : loadingSelected || !display ? (
                <Card>
                  <CardContent className="flex justify-center py-20">
                    <Loader2 className="h-8 w-8 animate-spin text-red-600" />
                  </CardContent>
                </Card>
              ) : (
                <>
                  <Card padding="none">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-4 dark:border-gray-800">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2
                            className="text-lg font-semibold text-gray-900 dark:text-gray-100"
                            title={tituloParaExibicao(display, list)}
                          >
                            {tituloParaExibicao(display, list)}
                          </h2>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${licitacaoStatusBadgeClass(display, false, isArquivadasView)}`}
                          >
                            {licitacaoStatusLabel(display, isArquivadasView)}
                          </span>
                          {isArquivadasView &&
                          decisaoAnaliseFinalLabel(resolveDecisaoAnaliseFinal(display)) ? (
                            <span
                              className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${decisaoAnaliseFinalBadgeClass(resolveDecisaoAnaliseFinal(display)!, false)}`}
                            >
                              {decisaoAnaliseFinalLabel(resolveDecisaoAnaliseFinal(display))}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          {isArquivadasView && display.arquivadaEm
                            ? formatDateOnly(display.arquivadaEm)
                            : formatDateOnly(display.createdAt)}
                          {display.creator?.name ? ` · ${display.creator.name}` : ''}
                          {display.estado ? ` · ${display.estado}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setListPanelExpanded(true)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800"
                        >
                          <ClipboardList className="h-4 w-4" />
                          Lista
                        </button>
                        <label className="relative inline-flex items-center" title="Mudar a fase do processo">
                          <ChevronDown
                            className="pointer-events-none absolute right-2.5 h-4 w-4 text-gray-400"
                            aria-hidden
                          />
                          <select
                            aria-label="Fase"
                            disabled={
                              saveAnaliseMutation.isPending ||
                              arquivarMutation.isPending ||
                              desarquivarMutation.isPending ||
                              finalizarAnaliseMutation.isPending ||
                              setAnaliseEtapaMutation.isPending ||
                              enviarArquivoMutation.isPending ||
                              setStatusSelecionadoMutation.isPending
                            }
                            value={faseAtual}
                            onChange={(e) => handleFaseSelect(e.target.value)}
                            className={`inline-flex h-9 appearance-none rounded-lg border bg-white py-1.5 pl-3 pr-8 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800 border-gray-300 dark:border-gray-600`}
                          >
                            <option value="claude">Fase: Análise Claude</option>
                            <option value="preliminar">Fase: Análise Preliminar</option>
                            <option value="em_analise">Fase: Em Análise</option>
                            <option value="diretoria">Fase: Análise Diretoria</option>
                            <option value="orcamento">Fase: Orçamento</option>
                          </select>
                        </label>
                        <label className="relative inline-flex items-center" title="Classificar o processo (não muda a fase)">
                          <ChevronDown
                            className="pointer-events-none absolute right-2.5 h-4 w-4 text-gray-400"
                            aria-hidden
                          />
                          <select
                            ref={statusSelectRef}
                            aria-label="Status"
                            disabled={
                              saveAnaliseMutation.isPending ||
                              arquivarMutation.isPending ||
                              desarquivarMutation.isPending ||
                              finalizarAnaliseMutation.isPending ||
                              setAnaliseEtapaMutation.isPending ||
                              enviarArquivoMutation.isPending ||
                              setStatusSelecionadoMutation.isPending
                            }
                            value={display ? resolveStatusSelecionado(display) ?? '' : ''}
                            onChange={(e) => {
                              const motivo = e.target.value as LicitacaoArquivadaMotivo | '';
                              if (!motivo) return;
                              setStatusSelectHighlight(false);
                              handleStatusClassificar(motivo);
                            }}
                            className={`inline-flex h-9 appearance-none rounded-lg border bg-white py-1.5 pl-3 pr-8 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:bg-gray-900 dark:text-gray-100 dark:hover:bg-gray-800 ${
                              statusSelectHighlight
                                ? 'border-red-500 ring-2 ring-red-500/40 dark:border-red-400'
                                : 'border-gray-300 dark:border-gray-600'
                            }`}
                          >
                            <option value="" disabled>
                              {setStatusSelecionadoMutation.isPending ? 'Salvando…' : 'Status'}
                            </option>
                            {ARQUIVADA_MOTIVO_OPTIONS.filter((o) => isStatusArquivoPermitido(o.value)).map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.singular}
                              </option>
                            ))}
                          </select>
                        </label>
                        {isArquivadasView ? (
                          <button
                            type="button"
                            disabled={desarquivarMutation.isPending || enviarArquivoMutation.isPending}
                            onClick={handleDesarquivarAnalise}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
                          >
                            {desarquivarMutation.isPending ? (
                              <span className="inline-flex items-center gap-1.5">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Restaurando…
                              </span>
                            ) : (
                              'Reabrir análise'
                            )}
                          </button>
                        ) : null}
                        {isArquivadasView || !display.arquivada ? (
                          <button
                            type="button"
                            disabled={enviarArquivoMutation.isPending || arquivarMutation.isPending}
                            onClick={handleEnviarParaArquivo}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
                          >
                            {enviarArquivoMutation.isPending ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Archive className="h-4 w-4" />
                            )}
                            Arquivar
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                'Excluir este processo da análise? O aceite na planilha será mantido.'
                              )
                            ) {
                              deleteMutation.mutate(display.id);
                            }
                          }}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30"
                          title="Excluir"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </Card>

                  {isArquivadasView ? (
                    <Card padding="none" className="shadow-sm">
                      <CardContent className="space-y-4 px-5 py-4">
                        <div>
                          <span className="mb-2 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Decisão
                          </span>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-2">
                              {DECISAO_ANALISE_FINAL_OPTIONS.map((option) => (
                                <button
                                  key={option.value}
                                  type="button"
                                  disabled={
                                    saveAnaliseMutation.isPending ||
                                    saveDecisaoFinalMutation.isPending
                                  }
                                  onClick={() => handleDecisaoAnaliseFinal(option.value)}
                                  className={decisaoAnaliseFinalButtonClass(
                                    option.value,
                                    decisaoAnaliseFinal === option.value
                                  )}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={handleSalvarDecisaoFinal}
                              disabled={
                                !decisaoAnaliseFinal ||
                                !decisaoFinalDirty ||
                                saveDecisaoFinalMutation.isPending
                              }
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {saveDecisaoFinalMutation.isPending ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                              ) : (
                                <Save className="h-4 w-4" aria-hidden />
                              )}
                              Salvar decisão
                            </button>
                          </div>
                        </div>
                        <label className="block">
                          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                            Análise final
                          </span>
                          <textarea
                            value={analiseFinalTexto}
                            onChange={(e) => handleAnaliseFinalTextoChange(e.target.value)}
                            rows={5}
                            placeholder="Registre a conclusão da análise final, observações e recomendações…"
                            disabled={
                              saveAnaliseMutation.isPending || saveDecisaoFinalMutation.isPending
                            }
                            className="w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm leading-relaxed text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
                          />
                        </label>
                      </CardContent>
                    </Card>
                  ) : null}

                  {isPreliminarView ? (
                    <LicitacaoAnaliseClaudeResumo analise={display?.analiseJson?.analiseClaude} />
                  ) : null}

                  {!isPreliminarView && !isArquivadasView ? (
                    <LicitacaoAnalisesCarregadas
                      analiseClaude={display?.analiseJson?.analiseClaude}
                      titulo={display ? buildLicitacaoTituloDisplay(display) : undefined}
                      showPreliminar
                      analisePreliminar={analisePreliminar}
                      showNotebook={notebookJaPreenchido}
                      linkNotebookLm={linkNotebookLm}
                      showDrive={driveJaPreenchido}
                      linkPastaDrive={linkPastaDrive}
                      showEmAnaliseResumo={false}
                    />
                  ) : null}

                  {isArquivadasView ? (
                    <LicitacaoAnalisesCarregadas
                      analiseClaude={display?.analiseJson?.analiseClaude}
                      titulo={display ? buildLicitacaoTituloDisplay(display) : undefined}
                      showPreliminar
                      analisePreliminar={analisePreliminar}
                      showNotebook
                      linkNotebookLm={linkNotebookLm}
                      showDrive
                      linkPastaDrive={linkPastaDrive}
                      showEmAnaliseResumo
                      analiseUsuario={analiseUsuario}
                      responsavelAnalise={responsavelAnalise}
                      viabilidadeSections={checklistResumo}
                      naoSeHabilita={naoSeHabilita}
                      naoSeHabilitaItens={naoSeHabilitaItens}
                    />
                  ) : null}

                  {!isArquivadasView &&
                  (isPreliminarView || !notebookJaPreenchido || !driveJaPreenchido) ? (
                  <Card padding="none" className="shadow-sm">
                    <CardContent className="px-5 py-3">
                      <div
                        className={`grid grid-cols-1 gap-4 ${
                          isPreliminarView || (!notebookJaPreenchido && !driveJaPreenchido) ? 'lg:grid-cols-2' : ''
                        }`}
                      >
                      {isPreliminarView || !notebookJaPreenchido ? (
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          Link do caderno no Notebook LM
                          {!isPreliminarView ? (
                            <span className="ml-0.5 text-red-600" aria-hidden="true">
                              *
                            </span>
                          ) : null}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="url"
                            value={linkNotebookLm}
                            onChange={(e) => handleLinkNotebookLmChange(e.target.value)}
                            placeholder="https://notebooklm.google.com/..."
                            disabled={!canEditAnaliseManual || saveAnaliseMutation.isPending}
                            className="h-9 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:opacity-70 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:disabled:bg-gray-950"
                          />
                          {isValidNotebookLmUrl(linkNotebookLm) ? (
                            <a
                              href={normalizeNotebookLmUrl(linkNotebookLm)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                            >
                              <ExternalLink className="h-4 w-4" />
                              Abrir
                            </a>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          {isPreliminarView
                            ? 'O link será incluído no PDF da análise preliminar.'
                            : 'Obrigatório para finalizar a análise.'}
                        </p>
                      </label>
                      ) : null}
                      {isPreliminarView || !driveJaPreenchido ? (
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                          Link da pasta no Drive
                          {!isPreliminarView ? (
                            <span className="ml-0.5 text-red-600" aria-hidden="true">
                              *
                            </span>
                          ) : null}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="url"
                            value={linkPastaDrive}
                            onChange={(e) => handleLinkPastaDriveChange(e.target.value)}
                            placeholder="https://drive.google.com/..."
                            disabled={!canEditAnaliseManual || saveAnaliseMutation.isPending}
                            className="h-9 min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-900 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:opacity-70 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:disabled:bg-gray-950"
                          />
                          {isValidNotebookLmUrl(linkPastaDrive) ? (
                            <a
                              href={normalizeNotebookLmUrl(linkPastaDrive)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                            >
                              <ExternalLink className="h-4 w-4" />
                              Abrir
                            </a>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                          {isPreliminarView
                            ? 'Segue para as próximas fases.'
                            : 'Obrigatório para finalizar a análise.'}
                        </p>
                      </label>
                      ) : null}
                      </div>
                    </CardContent>
                  </Card>
                  ) : null}

                  {!isPreliminarView && !isArquivadasView ? (
                    <LicitacaoNaoSeHabilitaPanel
                      enabled={naoSeHabilita}
                      onEnabledChange={handleNaoSeHabilitaChange}
                      items={naoSeHabilitaItens}
                      onItemsChange={handleNaoSeHabilitaItensChange}
                      disabled={!canEditAnaliseManual || saveAnaliseMutation.isPending}
                    />
                  ) : null}

                  {!isArquivadasView ? (
                  <Card padding="none" className="flex flex-col overflow-hidden shadow-sm">
                    <CardHeader className="shrink-0 border-b border-gray-100 px-5 py-3 dark:border-gray-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ClipboardList className="h-5 w-5 text-red-600" />
                          <h3 className="font-semibold text-gray-900 dark:text-gray-100">
                            {isPreliminarView ? 'Análise Preliminar' : 'Checklist'}
                          </h3>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                          {isPreliminarView &&
                          (hasUnsavedChanges || saveStatus !== 'saved') ? (
                            <p className="whitespace-nowrap text-xs text-amber-700 dark:text-amber-300">
                              Salve a análise para liberar a exportação do PDF.
                            </p>
                          ) : null}
                          <button
                            type="button"
                            onClick={() =>
                              void (isPreliminarView
                                ? handleExportPreliminarPdf()
                                : handleExportChecklistPdf())
                            }
                            disabled={
                              exportingPdf ||
                              !selected ||
                              (isPreliminarView &&
                                (hasUnsavedChanges ||
                                  saveStatus !== 'saved' ||
                                  saveAnaliseMutation.isPending))
                            }
                            title={
                              isPreliminarView &&
                              (hasUnsavedChanges || saveStatus !== 'saved')
                                ? 'Salve a análise antes de exportar'
                                : undefined
                            }
                            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
                          >
                            {exportingPdf ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            ) : (
                              <Download className="h-4 w-4" aria-hidden />
                            )}
                            {exportingPdf
                              ? 'Gerando PDF…'
                              : isPreliminarView
                                ? 'Exportar PDF'
                                : 'Exportar Checklist'}
                          </button>
                          {!isPreliminarView ? (
                            <>
                              <button
                                type="button"
                                onClick={handleLimparChecklist}
                                disabled={!selected || !canEditAnaliseManual || saveAnaliseMutation.isPending}
                                title="Apagar todas as marcações e comentários do checklist"
                                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-red-800 dark:hover:bg-red-950/30 dark:hover:text-red-300"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden />
                                Limpar checklist
                              </button>
                              <input
                                ref={importChecklistInputRef}
                                type="file"
                                accept="application/pdf,.pdf"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  e.target.value = '';
                                  if (file) void handleImportChecklistFile(file);
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => importChecklistInputRef.current?.click()}
                                disabled={importandoChecklist || !selected}
                                title="Importar o PDF do checklist respondido pela IA e preencher automaticamente"
                                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 text-sm font-medium text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                              >
                                {importandoChecklist ? (
                                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                ) : (
                                  <Upload className="h-4 w-4" aria-hidden />
                                )}
                                {importandoChecklist ? 'Lendo PDF…' : 'Importar checklist respondido'}
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3 px-5 py-4">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="min-w-0 flex-1">
                            <span className="mb-0.5 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                              Responsável pela análise
                            </span>
                            <input
                              type="text"
                              value={responsavelAnalise}
                              readOnly
                              placeholder="Ninguém assumiu ainda"
                              className="h-9 w-full rounded-lg border border-gray-300 bg-gray-50 px-3 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-100"
                            />
                          </label>
                          {!isArquivadasView && !isAnaliseManualFinalizada(display) ? (
                            <>
                              {!isClaimedByMe ? (
                                <button
                                  type="button"
                                  disabled={
                                    assumirAnaliseMutation.isPending ||
                                    liberarAnaliseMutation.isPending
                                  }
                                  onClick={() => assumirAnaliseMutation.mutate()}
                                  title={
                                    isClaimed
                                      ? 'Entrar nesta análise junto com os responsáveis atuais'
                                      : 'Assumir esta análise'
                                  }
                                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {assumirAnaliseMutation.isPending ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                  ) : (
                                    <Hand className="h-4 w-4" aria-hidden />
                                  )}
                                  {isClaimed ? 'Entrar na análise' : 'Assumir tarefa'}
                                </button>
                              ) : null}
                              {canLiberarAnalise ? (
                                <button
                                  type="button"
                                  disabled={
                                    assumirAnaliseMutation.isPending ||
                                    liberarAnaliseMutation.isPending
                                  }
                                  onClick={() => {
                                    const confirmMsg = isClaimedByMe
                                      ? claimedIds.length > 1
                                        ? 'Remover seu nome desta análise? Os demais responsáveis continuam.'
                                        : 'Liberar esta análise para que outro usuário possa assumi-la?'
                                      : 'Liberar todos os responsáveis desta análise?';
                                    if (window.confirm(confirmMsg)) {
                                      liberarAnaliseMutation.mutate();
                                    }
                                  }}
                                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
                                >
                                  {liberarAnaliseMutation.isPending ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                  ) : (
                                    <UserCheck className="h-4 w-4" aria-hidden />
                                  )}
                                  Liberar
                                </button>
                              ) : null}
                            </>
                          ) : null}
                        </div>
                        {isClaimedByOther && !isArquivadasView ? (
                          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                            Esta análise está com <strong>{claimedByName}</strong>. Clique em{' '}
                            <strong>Entrar na análise</strong> para participar e editar, ou peça a
                            liberação.
                            {isAdminUser ? ' Como administrador, você também pode liberar a tarefa.' : ''}
                          </p>
                        ) : null}
                        {isClaimedByMe && !isArquivadasView ? (
                          <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                            {claimedIds.length > 1
                              ? `Você e outros estão nesta análise (${claimedByName}).`
                              : 'Você assumiu esta análise. Outros usuários podem entrar para analisar junto.'}
                          </p>
                        ) : null}
                        {!isClaimed && !isArquivadasView && !isAnaliseManualFinalizada(display) ? (
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            Clique em <strong>Assumir tarefa</strong> antes de analisar. Mais de uma
                            pessoa pode assumir a mesma solicitação.
                          </p>
                        ) : null}
                      </div>
                      {isPreliminarView ? (
                        <div className="space-y-3">
                          <LicitacaoAnalisePreliminarForm
                            key={selectedId}
                            value={analisePreliminar}
                            onChange={handleAnalisePreliminarChange}
                            disabled={
                              saveAnaliseMutation.isPending ||
                              finalizarAnaliseMutation.isPending ||
                              !canEditAnaliseManual
                            }
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
                            <span className="text-xs text-gray-500">
                              {saveAnaliseMutation.isPending || saveStatus === 'saving'
                                ? 'Salvando…'
                                : saveStatus === 'saved'
                                  ? 'Salvo'
                                  : saveStatus === 'error'
                                    ? 'Erro ao salvar'
                                    : !isClaimed
                                      ? 'Assuma a tarefa para editar'
                                      : 'Salva automaticamente'}
                            </span>
                            {!isArquivadasView ? (
                              <button
                                type="button"
                                disabled={
                                  !canEditAnaliseManual ||
                                  saveAnaliseMutation.isPending ||
                                  finalizarAnaliseMutation.isPending ||
                                  arquivarMutation.isPending
                                }
                                onClick={handleSaveAnaliseNow}
                                className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                              >
                                Salvar agora
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                      <div className="rounded-lg border border-gray-200 bg-gray-50/50 px-3 py-3 dark:border-gray-700 dark:bg-gray-950/30">
                        <LicitacaoChecklistEditor
                          key={selectedId}
                          sections={checklistSections}
                          state={checklistState}
                          onChange={updateChecklistItem}
                          disabled={
                            saveAnaliseMutation.isPending ||
                            finalizarAnaliseMutation.isPending ||
                            !canEditAnaliseManual
                          }
                          canManageItems={canManageChecklistItems}
                          onAddItem={handleAddChecklistItem}
                          onRemoveItem={handleRemoveChecklistItem}
                          onMoveItem={handleMoveChecklistItem}
                          managingItems={updateChecklistTemplateMutation.isPending}
                        />
                      </div>
                      )}
                    </CardContent>
                  </Card>
                  ) : null}

                  {!isPreliminarView && !isArquivadasView ? (
                  <Card padding="none" className="flex flex-col overflow-hidden shadow-sm">
                    <CardHeader className="shrink-0 border-b border-gray-100 px-5 py-3 dark:border-gray-800">
                      <div className="flex items-center gap-2">
                        <User className="h-5 w-5 text-red-600" />
                        <h3 className="font-semibold text-gray-900 dark:text-gray-100">
                          Sua análise
                        </h3>
                      </div>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3 px-5 py-4">
                      <textarea
                        value={analiseUsuario}
                        onChange={(e) => handleAnaliseUsuarioChange(e.target.value)}
                        rows={12}
                        placeholder="Descreva sua análise: riscos, oportunidades, recomendações, observações gerais…"
                        disabled={saveAnaliseMutation.isPending || !canEditAnaliseManual}
                        className="min-h-[240px] w-full resize-y rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm leading-relaxed text-gray-900 disabled:cursor-not-allowed disabled:bg-gray-50 disabled:opacity-70 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:disabled:bg-gray-950"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-gray-800">
                        <span className="text-xs text-gray-500">
                          {saveAnaliseMutation.isPending || saveStatus === 'saving'
                            ? 'Salvando…'
                            : saveStatus === 'saved'
                              ? 'Salvo'
                              : saveStatus === 'error'
                                ? 'Erro ao salvar'
                                : display && isAnaliseManualFinalizada(display)
                                  ? 'Análise finalizada'
                                  : !isClaimed
                                    ? 'Assuma a tarefa para editar'
                                    : 'Salva automaticamente'}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {display && !isArquivadasView && !isAnaliseManualFinalizada(display) ? (
                            <button
                              type="button"
                              disabled={
                                !canEditAnaliseManual ||
                                saveAnaliseMutation.isPending ||
                                finalizarAnaliseMutation.isPending ||
                                !isValidNotebookLmUrl(linkNotebookLm) ||
                                !isValidNotebookLmUrl(linkPastaDrive)
                              }
                              title={
                                !isValidNotebookLmUrl(linkNotebookLm)
                                  ? 'Informe o link do caderno no Notebook LM'
                                  : !isValidNotebookLmUrl(linkPastaDrive)
                                    ? 'Informe o link da pasta no Drive'
                                    : undefined
                              }
                              onClick={handleFinalizarAnalise}
                              className="rounded-lg border border-emerald-600 px-3 py-1.5 text-sm font-medium text-emerald-700 transition-colors hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-500 dark:text-emerald-300 dark:hover:bg-emerald-950/30"
                            >
                              {finalizarAnaliseMutation.isPending ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  Finalizando…
                                </span>
                              ) : (
                                'Finalizar Análise'
                              )}
                            </button>
                          ) : null}
                          {!isArquivadasView ? (
                            <button
                              type="button"
                              disabled={
                                !canEditAnaliseManual ||
                                saveAnaliseMutation.isPending ||
                                finalizarAnaliseMutation.isPending ||
                                arquivarMutation.isPending
                              }
                              onClick={handleSaveAnaliseNow}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              Salvar agora
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  ) : null}

                  {!isPreliminarView ? (
                  <Card padding="none" className="shadow-sm">
                    <CardHeader className="border-b border-gray-100 px-5 py-4 dark:border-gray-800">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <ClipboardList className="h-5 w-5 text-red-600" />
                          <h3 className="font-semibold text-gray-900 dark:text-gray-100">
                            Análise de Viabilidade
                          </h3>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="px-5 pb-5">
                      <LicitacaoChecklistResumo
                        sections={checklistResumo}
                        responsavelAnalise={
                          responsavelAnalise.trim() || userData?.data?.name?.trim() || ''
                        }
                        linkNotebookLm={linkNotebookLm}
                        selectedTitulo={tituloParaExibicao(display, list)}
                        analiseUsuario={analiseUsuario}
                      />
                    </CardContent>
                  </Card>
                  ) : null}
                </>
              )}
            </main>
            </div>
          )}
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
