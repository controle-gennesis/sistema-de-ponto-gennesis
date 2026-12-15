'use client';

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  KanbanCommentText,
  KanbanMentionTextarea,
  mentionedIdsInText,
  useKanbanMentionUsers,
} from './KanbanMention';
import {
  Loader2,
  ListChecks,
  Trash2,
  Plus,
  Tag,
  Clock,
  Maximize2,
  Package,
  Paperclip,
  Pencil,
  ChevronLeft,
  Sparkles,
  Check,
  Palette,
  Copy,
} from 'lucide-react';
import { clsx } from 'clsx';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { CheckboxIndicator } from '@/components/ui/Checkbox';
import {
  originFromElement,
  useCelebratePulse,
  usePaperConfetti,
} from '@/components/ui/PaperConfettiBurst';
import {
  type Priority,
  type KanbanCardLabel,
  type KanbanCardMember,
  type KanbanCard,
  type KanbanCardDetail,
  type KanbanCardComment,
  type KanbanBoardCardChecklistPatch,
  boardCardToDetailPlaceholder,
  fetchKanbanCard,
  fetchKanbanCardMaterials,
  type KanbanCardMaterial,
  isOptimisticKanbanCardId,
  stashPendingKanbanCardEdits,
  isOptimisticKanbanChecklistItemId,
  kanbanCardQueryKey,
  kanbanDetailToBoardCard,
  normalizeKanbanCardDetail,
  createKanbanCard,
  buildOptimisticNewCard,
  updateKanbanCard,
  addKanbanCardMember,
  removeKanbanCardMember,
  createChecklistItem,
  updateChecklistItem,
  deleteChecklistItem,
  uploadKanbanAttachments,
  addKanbanLinkAttachment,
  createKanbanComment,
  deleteKanbanComment,
  type KanbanChecklistItem,
  type KanbanCardActivity,
  uploadKanbanCardCover,
  removeKanbanCardCover,
} from '@/lib/kanban';
import { KanbanCardCostModal } from './KanbanCardCostModal';
import { KanbanCardMaterialsModal } from './KanbanCardMaterialsModal';
import { KanbanCardMaterialsViewModal } from './KanbanCardMaterialsViewModal';
import {
  kanbanLabel,
  kanbanInput,
  kanbanTextarea,
} from './kanbanFormStyles';
import { KanbanPriorityPicker } from './KanbanPriorityPicker';
import { KanbanCardActionButton } from './KanbanCardActionButton';
import { KanbanCardDatesPanel } from './KanbanCardDatesPopover';
import { KanbanCardLabelsPanel, KanbanLabelChips } from './KanbanCardLabelsPopover';
import { KanbanCardCoverPanel } from './KanbanCardCoverPanel';
import { coverHex, normalizeCoverSize, prepareCoverImages, type KanbanCoverSize } from './kanbanCover';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { getKanbanLabelNameForColor, type KanbanLabelPreset } from './kanbanLabels';
import {
  LicitacaoCommentEditor,
  LicitacaoCommentFormatted,
} from '@/app/ponto/licitacoes/LicitacaoCommentEditor';
import { KanbanMemberPickerModal, type KanbanPickerUser } from './KanbanMemberPickerModal';
import { KanbanMemberChip } from './KanbanMemberChip';
import {
  KanbanAttachmentsModal,
  type KanbanDraftAttachment,
  type KanbanDraftLink,
} from './KanbanAttachmentsModal';
import { KanbanCardAttachmentsInline } from './KanbanCardAttachmentsInline';
import { KanbanChecklistTaskRow } from './KanbanChecklistTaskRow';
import { formatKanbanDateRange } from './kanbanDateTime';
import { kanbanAvatarColorForKey } from './kanbanAvatar';
import { KanbanUserAvatar } from './KanbanUserAvatar';

type OpenMenu = 'labels' | 'dates' | 'cover' | null;

interface DraftChecklistTask {
  id: string;
  title: string;
  isDone: boolean;
}

function pickerUserToMember(user: KanbanPickerUser): KanbanCardMember {
  return {
    userId: user.id,
    name: user.name,
    profilePhotoUrl: user.profilePhotoUrl ?? null,
    avatarColor: kanbanAvatarColorForKey(user.id),
  };
}

function formatRelativeTime(iso: string): string {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `há ${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `há ${days} dia${days > 1 ? 's' : ''}`;
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Formato por extenso para o badge de última atualização (ex.: há 11 minutos). */
function formatRelativeTimeLong(iso: string): string {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} minuto${mins > 1 ? 's' : ''}`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `há ${hours} hora${hours > 1 ? 's' : ''}`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `há ${days} dia${days > 1 ? 's' : ''}`;
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type CardTimelineItem =
  | {
      kind: 'comment';
      id: string;
      createdAt: string;
      comment: KanbanCardComment;
    }
  | {
      kind: 'activity';
      id: string;
      createdAt: string;
      text: string;
      icon: ActivityIconKind;
      /** Quem fez a ação (nome em destaque antes do texto). */
      actor?: string;
      actorUser?: {
        id: string;
        name: string;
        profilePhotoUrl: string | null;
        avatarColor: string;
      } | null;
    };

type ActivityIconKind =
  | 'created'
  | 'attachment'
  | 'move'
  | 'check'
  | 'archive'
  | 'edit'
  | 'member'
  | 'label'
  | 'trash';

const ACTIVITY_PRIORITY_LABEL: Record<string, string> = {
  LOW: 'Baixa',
  MEDIUM: 'Média',
  HIGH: 'Alta',
  CRITICAL: 'Crítica',
};

function activityDay(value: unknown): string {
  const raw = typeof value === 'string' ? value : '';
  const [y, m, d] = raw.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : '';
}

/** Texto (sem o nome de quem fez) e ícone de cada tipo de atividade registrada no card. */
function describeCardActivity(
  a: KanbanCardActivity,
  labelPresets?: KanbanLabelPreset[],
): { text: string; icon: ActivityIconKind } {
  const d = a.data ?? {};
  const str = (key: string) => (typeof d[key] === 'string' ? (d[key] as string) : '');
  const isSelf = !!a.user && str('userId') === a.user.id;
  switch (a.type) {
    case 'MOVED':
      return {
        text: `moveu este cartão de ${str('fromColumn') || '—'} para ${str('toColumn') || '—'}`,
        icon: 'move',
      };
    case 'COMPLETED':
      return { text: 'marcou este cartão como concluído', icon: 'check' };
    case 'REOPENED':
      return { text: 'reabriu este cartão', icon: 'check' };
    case 'ARCHIVED':
      return { text: 'arquivou este cartão', icon: 'archive' };
    case 'RESTORED':
      return { text: 'restaurou este cartão', icon: 'archive' };
    case 'TITLE_CHANGED':
      return {
        text: `alterou o título de “${str('from')}” para “${str('to')}”`,
        icon: 'edit',
      };
    case 'DESCRIPTION_CHANGED':
      return { text: 'alterou a descrição deste cartão', icon: 'edit' };
    case 'PRIORITY_CHANGED':
      return {
        text: `alterou a prioridade de ${ACTIVITY_PRIORITY_LABEL[str('from')] ?? str('from')} para ${
          ACTIVITY_PRIORITY_LABEL[str('to')] ?? str('to')
        }`,
        icon: 'edit',
      };
    case 'DATES_CHANGED': {
      const parts: string[] = [];
      if ('startTo' in d) {
        const v = activityDay(d.startTo);
        parts.push(v ? `definiu a data de início para ${v}` : 'removeu a data de início');
      }
      if ('dueTo' in d) {
        const v = activityDay(d.dueTo);
        parts.push(v ? `definiu o prazo para ${v}` : 'removeu o prazo');
      }
      return { text: parts.join(' e ') || 'alterou as datas do cartão', icon: 'edit' };
    }
    case 'LABELS_CHANGED': {
      // Registros antigos guardaram a cor (#RRGGBB) no lugar do nome: troca pelo nome do preset.
      const labelName = (n: string) =>
        /^#[0-9a-f]{6}$/i.test(n.trim())
          ? getKanbanLabelNameForColor(n, labelPresets) ?? 'Etiqueta sem nome'
          : n;
      const added = (Array.isArray(d.added) ? (d.added as string[]) : []).map(labelName);
      const removed = (Array.isArray(d.removed) ? (d.removed as string[]) : []).map(labelName);
      const parts: string[] = [];
      if (added.length) parts.push(`adicionou ${added.length > 1 ? 'as etiquetas' : 'a etiqueta'} ${added.map((n) => `“${n}”`).join(', ')}`);
      if (removed.length) parts.push(`removeu ${removed.length > 1 ? 'as etiquetas' : 'a etiqueta'} ${removed.map((n) => `“${n}”`).join(', ')}`);
      return { text: parts.join(' e ') || 'alterou as etiquetas', icon: 'label' };
    }
    case 'MEMBER_ADDED':
      return {
        text: isSelf ? 'entrou neste cartão' : `adicionou ${str('name') || 'alguém'} a este cartão`,
        icon: 'member',
      };
    case 'MEMBER_REMOVED':
      return {
        text: isSelf ? 'saiu deste cartão' : `removeu ${str('name') || 'alguém'} deste cartão`,
        icon: 'member',
      };
    case 'CHECKLIST_ADDED':
      return { text: `adicionou a tarefa “${str('title')}”`, icon: 'check' };
    case 'CHECKLIST_DONE':
      return {
        text: d.isDone ? `concluiu a tarefa “${str('title')}”` : `reabriu a tarefa “${str('title')}”`,
        icon: 'check',
      };
    case 'CHECKLIST_REMOVED':
      return { text: `removeu a tarefa “${str('title')}”`, icon: 'trash' };
    case 'ATTACHMENT_ADDED':
      return {
        text: d.isLink ? `adicionou o link “${str('fileName')}”` : `adicionou o anexo “${str('fileName')}”`,
        icon: 'attachment',
      };
    case 'ATTACHMENT_REMOVED':
      return {
        text: d.isLink ? `removeu o link “${str('fileName')}”` : `excluiu o anexo “${str('fileName')}”`,
        icon: 'trash',
      };
    case 'MATERIALS_CHANGED': {
      const names = Array.isArray(d.names) ? (d.names as string[]) : [];
      return {
        text: `adicionou ${names.length > 1 ? 'os materiais' : 'o material'} ${names.join(', ')}`,
        icon: 'attachment',
      };
    }
    case 'MATERIAL_REMOVED':
      return { text: `removeu o material “${str('name')}”`, icon: 'trash' };
    default:
      return { text: 'fez uma alteração neste cartão', icon: 'edit' };
  }
}

function buildCardTimeline(
  card: KanbanCardDetail,
  labelPresets?: KanbanLabelPreset[],
): CardTimelineItem[] {
  const items: CardTimelineItem[] = [];

  for (const activity of card.activitiesList ?? []) {
    const { text, icon } = describeCardActivity(activity, labelPresets);
    items.push({
      kind: 'activity',
      id: `activity-${activity.id}`,
      createdAt: activity.createdAt,
      text,
      icon,
      actor: activity.user?.name?.trim() || 'Alguém',
      actorUser: activity.user,
    });
  }

  if (card.createdAt) {
    items.push({
      kind: 'activity',
      id: `activity-created-${card.id}`,
      createdAt: card.createdAt,
      text: 'Card criado',
      icon: 'created',
    });
  }

  for (const attachment of card.attachmentsList ?? []) {
    const who = attachment.uploader?.name?.trim() || 'Alguém';
    items.push({
      kind: 'activity',
      id: `activity-attachment-${attachment.id}`,
      createdAt: attachment.createdAt,
      text: `${who} anexou “${attachment.fileName}”`,
      icon: 'attachment',
    });
  }

  for (const comment of card.commentsList ?? []) {
    items.push({
      kind: 'comment',
      id: comment.id,
      createdAt: comment.createdAt,
      comment,
    });
  }

  return items.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
}

function removeDraft(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignora */
  }
}

export interface KanbanCardModalCurrentUser {
  id: string;
  name: string;
  email?: string;
  profilePhotoUrl?: string | null;
}

export interface KanbanCardModalProps {
  mode: 'create' | 'detail';
  cardId?: string;
  columnId: string;
  /** Resumo do card no board — exibe a modal na hora enquanto os detalhes carregam. */
  initialCard?: KanbanCard;
  initialColumn?: { title: string; color: string };
  currentUserId?: string;
  currentUser?: KanbanCardModalCurrentUser | null;
  canViewKanbanValues?: boolean;
  labelPresets?: KanbanLabelPreset[];
  /** Persiste etiquetas do setor ao criar/editar pelo card. */
  onLabelPresetsChange?: (
    presets: KanbanLabelPreset[],
    options?: { colorRemaps?: Array<{ from: string; to: string }> },
  ) => void | Promise<void>;
  createInsertAt?: 'top' | 'bottom';
  onClose: () => void;
  onBoardRefresh: () => void;
  /** Atualiza o cache do quadro sem refetch completo. */
  onBoardCardCreated?: (
    card: KanbanCard,
    options: {
      columnId: string;
      insertAt: 'top' | 'bottom';
      replaceTempId?: string;
      removeTempId?: string;
    },
  ) => void;
  /** Atualiza só o card no board (contadores de checklist) sem refetch da página. */
  onBoardCardPatch?: (cardId: string, patch: KanbanBoardCardChecklistPatch) => void;
  /** Sincroniza card completo no cache do quadro sem refetch. */
  onBoardCardSync?: (card: KanbanCard, columnId: string) => void;
  /** Abre o card em modo detalhe logo após criar (otimista). */
  onCreateOpenDetail?: (card: KanbanCard, columnId: string) => void;
  /** Mostra o check estilo Trello antes do título (modo checklist do board). */
  showCompleteCheck?: boolean;
  /** Impede marcar concluído (quadro só leitura). */
  completeCheckDisabled?: boolean;
  /** Permite remover anexos de outros usuários (quadro com escrita). */
  canDeleteAttachments?: boolean;
  /** Mostra «Copiar» no topo do card aberto (o mesmo do menu do card no quadro). */
  onCopyCard?: () => void;
}

/** Capa do cartão. Se o arquivo não carregar (apagado ou ausente), some em vez de mostrar a imagem quebrada. */
function CapaDoCartao({ src }: { src: string }) {
  const [falhou, setFalhou] = useState(false);
  if (falhou) return null;
  // A foto aparece inteira; as sobras laterais são a própria foto desfocada.
  return (
    <div className="relative h-28 overflow-hidden bg-gray-100 dark:bg-gray-900 sm:h-40">
      <img
        src={src}
        alt=""
        aria-hidden
        className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-2xl"
      />
      <img
        src={src}
        alt="Capa do cartão"
        onError={() => setFalhou(true)}
        className="relative h-full w-full object-contain"
      />
    </div>
  );
}

export function KanbanCardModal({
  mode: initialMode,
  cardId: initialCardId,
  columnId: initialColumnId,
  initialCard,
  initialColumn,
  currentUserId,
  currentUser,
  canViewKanbanValues = false,
  labelPresets,
  onLabelPresetsChange,
  createInsertAt = 'top',
  onClose,
  onBoardRefresh,
  onBoardCardCreated,
  onBoardCardPatch,
  onBoardCardSync,
  onCreateOpenDetail,
  showCompleteCheck = false,
  completeCheckDisabled = false,
  canDeleteAttachments = true,
  onCopyCard,
}: KanbanCardModalProps) {
  const queryClient = useQueryClient();
  const { fire: firePaperConfetti, host: paperConfettiHost } = usePaperConfetti();
  const { celebrating, trigger: triggerCelebrate } = useCelebratePulse();
  const completeCheckRef = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<'create' | 'detail'>(initialMode);
  const [cardId, setCardId] = useState<string | undefined>(initialCardId);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [coverColor, setCoverColor] = useState<string | null>(null);
  const [coverSize, setCoverSize] = useState<KanbanCoverSize>('NORMAL');
  const [coverImageUrl, setCoverImageUrl] = useState<string | null>(null);
  const [coverThumbUrl, setCoverThumbUrl] = useState<string | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [members, setMembers] = useState<KanbanCardMember[]>([]);
  const [columnId, setColumnId] = useState(initialColumnId);
  const [showMemberPicker, setShowMemberPicker] = useState(false);
  const [hoveringMemberId, setHoveringMemberId] = useState<string | null>(null);
  const [labels, setLabels] = useState<KanbanCardLabel[]>([]);
  const labelsLiveRef = useRef<KanbanCardLabel[]>([]);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [labelsModalHeader, setLabelsModalHeader] = useState<{
    title: string;
    showBack: boolean;
    onBack?: () => void;
  }>({ title: 'Etiquetas', showBack: false });
  const [checklistEnabled, setChecklistEnabled] = useState(
    () => Boolean(initialCard?.checklistEnabled),
  );
  const [showAttachmentsModal, setShowAttachmentsModal] = useState(false);
  const [showCostModal, setShowCostModal] = useState(false);
  const [showMaterialsModal, setShowMaterialsModal] = useState(false);
  const [showMaterialsView, setShowMaterialsView] = useState(false);

  const [newTask, setNewTask] = useState('');
  const [commentText, setCommentText] = useState('');
  /** Pessoas marcadas (@) no comentário em edição: id -> nome. */
  const mentionPickedRef = useRef<Map<string, string>>(new Map());
  const mentionUsers = useKanbanMentionUsers(true, cardId && !isOptimisticKanbanCardId(cardId) ? cardId : undefined);
  const commentsScrollRef = useRef<HTMLDivElement>(null);
  const [hideDone, setHideDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null);
  const [postingComment, setPostingComment] = useState(false);
  const [draftTasks, setDraftTasks] = useState<DraftChecklistTask[]>([]);
  const [editingDraftTaskId, setEditingDraftTaskId] = useState<string | null>(null);
  const [draftFiles, setDraftFiles] = useState<KanbanDraftAttachment[]>([]);
  const [draftLinks, setDraftLinks] = useState<KanbanDraftLink[]>([]);
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const mainColumnRef = useRef<HTMLDivElement>(null);
  const descriptionSectionRef = useRef<HTMLDivElement>(null);

  /** Envia a imagem colocada na descrição e devolve a URL que fica gravada no texto. */
  const uploadDescriptionImage = useCallback(async (file: File): Promise<string> => {
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await api.post('/kanban/description-image', body);
      const url = res.data?.data?.url as string | undefined;
      if (!url) throw new Error('sem url');
      return url;
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Não foi possível enviar a imagem');
      return '';
    }
  }, []);
  const descriptionBeforeEditRef = useRef('');
  const attachmentsSectionRef = useRef<HTMLDivElement>(null);
  /** Evita que um fetch antigo do card sobrescreva membros após atribuir/remover. */
  const memberMutationInFlight = useRef(0);
  /** Evita que fetch/resposta antiga reverta etiquetas durante save otimista. */
  const labelsMutationInFlight = useRef(0);
  /** Snapshot para reverter save otimista de metadados se a API falhar. */
  const metaSaveSnapshotRef = useRef<{
    board: KanbanCard;
    detail?: KanbanCardDetail;
    columnId: string;
  } | null>(null);
  const titleSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedTitleRef = useRef<string | null>(null);
  const titleSaveGenRef = useRef(0);
  const metaSaveGenRef = useRef(0);
  const titleFocusedRef = useRef(false);
  const titleTextareaRef = useRef<HTMLTextAreaElement>(null);

  // O título quebra em quantas linhas precisar: a caixa cresce junto, sem cortar o texto.
  useLayoutEffect(() => {
    const el = titleTextareaRef.current;
    if (!el) return;
    const ajustar = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    ajustar();
    // Remede quando a largura muda (o cartão ainda está abrindo ou a janela mudou de tamanho):
    // medido estreito, o título ocuparia várias linhas e a caixa ficaria alta demais.
    const pai = el.parentElement;
    let larguraAntes = pai?.clientWidth ?? 0;
    const observador =
      typeof ResizeObserver !== 'undefined' && pai
        ? new ResizeObserver(() => {
            if (pai.clientWidth === larguraAntes) return;
            larguraAntes = pai.clientWidth;
            ajustar();
          })
        : null;
    if (pai) observador?.observe(pai);
    window.addEventListener('resize', ajustar);
    return () => {
      observador?.disconnect();
      window.removeEventListener('resize', ajustar);
    };
  });
  const titleLiveRef = useRef('');
  const checklistToggleSeqRef = useRef<Record<string, number>>({});
  /** Criações otimistas de checklist ainda sem ID real da API. */
  const pendingChecklistCreatesRef = useRef<
    Map<
      string,
      {
        cancelled: boolean;
        pendingDone?: boolean;
        pendingTitle?: string;
        pendingDueDate?: string | null;
        pendingAssigneeUserId?: string | null;
      }
    >
  >(new Map());
  const hydratedCardIdRef = useRef<string | undefined>(undefined);
  /**
   * Card recém-criado ainda sem id do servidor: o que a pessoa muda nele fica guardado aqui e vai para o
   * servidor quando o id chega. Antes ficava só na tela e sumia quando o card era trocado pelo do servidor.
   */
  const pendingMetaRef = useRef<MetaPartial>({});
  /** A troca do id provisório pelo do servidor não é "abrir outro card": nada é zerado nela. */
  const swappedFromTempRef = useRef(false);
  const [commentsPanelHeight, setCommentsPanelHeight] = useState<number | undefined>(undefined);
  const isCreate = mode === 'create';
  const isDetail = mode === 'detail' && !!cardId;

  const cardPlaceholder =
    initialCard && cardId === initialCard.id
      ? boardCardToDetailPlaceholder(initialCard, initialColumnId, initialColumn)
      : undefined;

  const { data: fetchedCard, isLoading, isFetching, isPlaceholderData } = useQuery({
    queryKey: kanbanCardQueryKey(cardId!),
    queryFn: () => fetchKanbanCard(cardId!),
    enabled: isDetail && !!cardId && !isOptimisticKanbanCardId(cardId),
    placeholderData: cardPlaceholder,
    staleTime: 3 * 60 * 1000,
  });

  const card = fetchedCard ?? cardPlaceholder;

  useLayoutEffect(() => {
    if (!initialCard || initialCard.id !== cardId) return;
    // Hidrata só na abertura do card — sync contínuo vem do `card` (query).
    if (hydratedCardIdRef.current === cardId) return;
    hydratedCardIdRef.current = cardId;
    setTitle(initialCard.title);
    titleLiveRef.current = initialCard.title;
    lastSavedTitleRef.current = initialCard.title.trim();
    setDescription(initialCard.description);
    setPriority(initialCard.priority);
    setStartDate(initialCard.startDate ?? '');
    setEndDate(initialCard.endDate ?? '');
    setCoverColor(initialCard.coverColor ?? null);
    setCoverSize(normalizeCoverSize(initialCard.coverSize));
    setCoverImageUrl(initialCard.coverImageUrl ?? null);
    setCoverThumbUrl(initialCard.coverThumbUrl ?? null);
    setMembers(Array.isArray(initialCard.members) ? initialCard.members : []);
    setLabels(Array.isArray(initialCard.labels) ? initialCard.labels : []);
    labelsLiveRef.current = Array.isArray(initialCard.labels) ? initialCard.labels : [];
    setChecklistEnabled(initialCard.checklistEnabled ?? false);
  }, [initialCard, cardId]);

  // O quadro avisa o id do servidor: a mesma janela segue aberta, com o que já foi digitado.
  useEffect(() => {
    if (!initialCardId || !cardId || initialCardId === cardId) return;
    if (!isOptimisticKanbanCardId(cardId) || isOptimisticKanbanCardId(initialCardId)) return;
    hydratedCardIdRef.current = initialCardId;
    swappedFromTempRef.current = true;
    setCardId(initialCardId);
  }, [initialCardId, cardId]);

  useEffect(() => {
    if (swappedFromTempRef.current) {
      swappedFromTempRef.current = false;
      return;
    }
    setOpenMenu(null);
    setShowAttachmentsModal(false);
    setShowCostModal(false);
    setShowMaterialsModal(false);
    setShowMaterialsView(false);
    setIsEditingDescription(false);
    labelsMutationInFlight.current = 0;
    metaSaveGenRef.current = 0;
    if (initialMode === 'create' && !initialCardId) {
      setDraftTasks([]);
      setDraftFiles([]);
    }
  }, [cardId, initialMode, initialCardId]);

  useEffect(() => {
    return () => {
      if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!card || card.id !== cardId) return;
    // Mudanças do card provisório ainda não foram ao servidor: a versão dele não pode apagá-las.
    if (Object.keys(pendingMetaRef.current).length > 0) return;
    setTitle((prev) => {
      // Enquanto edita, nunca sobrescreve o que o usuário digitou/apagou.
      if (titleFocusedRef.current) return prev;
      if (prev === card.title) return prev;
      const live = titleLiveRef.current.trim();
      const saved = lastSavedTitleRef.current?.trim() ?? '';
      if (live !== saved && live !== card.title.trim()) return prev;
      lastSavedTitleRef.current = card.title.trim();
      return card.title;
    });
    if (!isEditingDescription) {
      setDescription((prev) => (prev === card.description ? prev : card.description));
    }
    setPriority((prev) => (prev === card.priority ? prev : card.priority));
    setStartDate((prev) => {
      const next = card.startDate ?? '';
      return prev === next ? prev : next;
    });
    setEndDate((prev) => {
      const next = card.endDate ?? '';
      return prev === next ? prev : next;
    });
    setCoverColor((prev) => {
      const next = card.coverColor ?? null;
      return prev === next ? prev : next;
    });
    setCoverSize((prev) => {
      const next = normalizeCoverSize(card.coverSize);
      return prev === next ? prev : next;
    });
    setCoverImageUrl(card.coverImageUrl ?? null);
    setCoverThumbUrl(card.coverThumbUrl ?? null);
    if (memberMutationInFlight.current === 0) {
      setMembers((prev) => {
        const next = Array.isArray(card.members) ? card.members : [];
        if (
          prev.length === next.length &&
          prev.every((m, i) => m.userId === next[i]?.userId)
        ) {
          return prev;
        }
        const nextIds = new Set(next.map((m) => m.userId));
        const prevOnly = prev.filter((m) => !nextIds.has(m.userId));
        if (prevOnly.length > 0 && next.length < prev.length) {
          return prev;
        }
        return next;
      });
    }
    setChecklistEnabled((prev) => {
      const next = card.checklistEnabled ?? false;
      return prev === next ? prev : next;
    });
    // columnId local vem da abertura no board — não sobrescreve com detalhe stale da API
    // (senão rename/sync devolve o card para a coluna antiga).
    if (labelsMutationInFlight.current === 0) {
      setLabels((prev) => {
        const next = Array.isArray(card.labels) ? card.labels : [];
        if (
          prev.length === next.length &&
          prev.every((l, i) => l.color === next[i]?.color && l.text === next[i]?.text)
        ) {
          return prev;
        }
        labelsLiveRef.current = next;
        return next;
      });
    }
  }, [card, cardId]);

  const applyCardDetail = useCallback(
    (detail: KanbanCardDetail) => {
      if (!cardId) return;
      queryClient.setQueryData(kanbanCardQueryKey(cardId), normalizeKanbanCardDetail(detail));
    },
    [cardId, queryClient],
  );

  const syncCardFromApi = useCallback(
    (updated: KanbanCard, targetColumnId: string) => {
      onBoardCardSync?.(updated, targetColumnId);
      if (!cardId) return;
      queryClient.setQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId), (old) => {
        const base =
          old ??
          (initialCard && initialCard.id === cardId
            ? boardCardToDetailPlaceholder(initialCard, targetColumnId, initialColumn)
            : null);
        if (!base) {
          return normalizeKanbanCardDetail({
            ...updated,
            columnId: targetColumnId,
            columnTitle: '',
            columnColor: '',
            checklistItems: [],
            commentsList: [],
            attachmentsList: [],
          });
        }
        return normalizeKanbanCardDetail({
          ...base,
          ...updated,
          columnId: targetColumnId,
        });
      });
      setColumnId((prev) => (prev === targetColumnId ? prev : targetColumnId));
    },
    [cardId, initialCard, initialColumn, onBoardCardSync, queryClient],
  );

  const syncDetailFromApi = useCallback(
    (detail: KanbanCardDetail) => {
      const normalized = normalizeKanbanCardDetail(detail);
      applyCardDetail(normalized);
      onBoardCardSync?.(
        kanbanDetailToBoardCard(normalized),
        normalized.columnId ?? columnId,
      );
    },
    [applyCardDetail, columnId, onBoardCardSync],
  );

  const patchBoardCard = useCallback(
    (detail: KanbanCardDetail) => {
      if (!onBoardCardPatch) return;
      onBoardCardPatch(detail.id, {
        completedTasks: detail.completedTasks,
        totalTasks: detail.totalTasks,
        progress: detail.progress,
        checklistEnabled: detail.checklistEnabled,
        checklistItems: detail.checklistItems,
      });
    },
    [onBoardCardPatch],
  );

  const handleToggleCardComplete = useCallback(async () => {
    if (!card || !cardId || completeCheckDisabled || isOptimisticKanbanCardId(cardId)) return;
    const previousCompletedAt = card.completedAt ?? null;
    const nextCompletedAt = previousCompletedAt ? null : new Date().toISOString();
    const optimistic = { ...kanbanDetailToBoardCard(card), completedAt: nextCompletedAt };
    syncCardFromApi(optimistic, columnId);
    try {
      const updated = await updateKanbanCard(cardId, { completedAt: nextCompletedAt });
      syncCardFromApi(
        { ...updated, completedAt: updated.completedAt ?? nextCompletedAt },
        columnId,
      );
    } catch {
      syncCardFromApi(
        { ...kanbanDetailToBoardCard(card), completedAt: previousCompletedAt },
        columnId,
      );
      toast.error('Erro ao atualizar conclusão do card');
    }
  }, [card, cardId, columnId, completeCheckDisabled, syncCardFromApi]);

  const activityRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (activityRefreshTimerRef.current) clearTimeout(activityRefreshTimerRef.current);
    },
    [],
  );

  const syncChecklistFromApi = useCallback(
    (detail: KanbanCardDetail) => {
      const local = cardId
        ? queryClient.getQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId))
        : undefined;
      const pendingOptimistic =
        local?.checklistItems.filter(
          (item) =>
            isOptimisticKanbanChecklistItemId(item.id) &&
            pendingChecklistCreatesRef.current.has(item.id) &&
            !pendingChecklistCreatesRef.current.get(item.id)?.cancelled,
        ) ?? [];
      const base: KanbanCardDetail = {
        ...detail,
        // Respostas leves de checklist vêm com comentários/anexos VAZIOS (não são o dado real):
        // o que já está na tela tem prioridade, senão os anexos somem ao marcar uma tarefa.
        commentsList: local?.commentsList ?? detail.commentsList ?? [],
        attachmentsList: local?.attachmentsList ?? detail.attachmentsList ?? [],
        activitiesList: local?.activitiesList ?? detail.activitiesList ?? [],
      };
      const merged: KanbanCardDetail =
        pendingOptimistic.length === 0
          ? base
          : (() => {
              const checklistItems = [...base.checklistItems, ...pendingOptimistic];
              const totalTasks = checklistItems.length;
              const completedTasks = checklistItems.filter((i) => i.isDone).length;
              return {
                ...base,
                checklistItems,
                totalTasks,
                completedTasks,
                progress:
                  totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
                checklistEnabled: true,
              };
            })();
      applyCardDetail(merged);
      patchBoardCard(merged);

      // Atualiza só o histórico de atividades (a ação acabou de ser registrada no servidor),
      // sem mexer no resto do card. Agrupa cliques seguidos num único pedido.
      if (cardId) {
        if (activityRefreshTimerRef.current) clearTimeout(activityRefreshTimerRef.current);
        activityRefreshTimerRef.current = setTimeout(() => {
          void fetchKanbanCard(cardId)
            .then((full) => {
              queryClient.setQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId), (old) =>
                old ? { ...old, activitiesList: full.activitiesList ?? old.activitiesList } : old,
              );
            })
            .catch(() => undefined);
        }, 700);
      }
    },
    [applyCardDetail, cardId, patchBoardCard, queryClient],
  );

  function recalcChecklistCounts(items: KanbanChecklistItem[]) {
    const totalTasks = items.length;
    const completedTasks = items.filter((i) => i.isDone).length;
    return {
      totalTasks,
      completedTasks,
      progress: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
      checklistEnabled: totalTasks > 0,
    };
  }

  function buildOptimisticChecklistToggle(
    current: KanbanCardDetail,
    itemId: string,
    nextDone: boolean,
  ): KanbanCardDetail {
    const checklistItems = current.checklistItems.map((item) =>
      item.id === itemId ? { ...item, isDone: nextDone } : item,
    );
    const completedTasks = Math.max(
      0,
      Math.min(current.totalTasks, current.completedTasks + (nextDone ? 1 : -1)),
    );
    const totalTasks = current.totalTasks;
    return {
      ...current,
      checklistItems,
      completedTasks,
      progress: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
    };
  }

  function buildLocalBoardCard(): KanbanCard | null {
    if (!cardId) return null;
    if (card) {
      return kanbanDetailToBoardCard({
        ...card,
        title,
        description,
        priority,
        labels,
        startDate: startDate || null,
        endDate: endDate || null,
        coverColor,
        coverSize,
        coverImageUrl,
        coverThumbUrl,
        checklistEnabled,
        members,
      });
    }
    if (initialCard && initialCard.id === cardId) {
      return {
        ...initialCard,
        title,
        description,
        priority,
        labels,
        startDate: startDate || null,
        endDate: endDate || null,
        coverColor,
        coverSize,
        coverImageUrl,
        coverThumbUrl,
        checklistEnabled,
        members,
      };
    }
    return null;
  }

  type MetaPartial = Partial<{
    title: string;
    description: string;
    priority: Priority;
    startDate: string | null;
    endDate: string | null;
    labels: KanbanCardLabel[];
    columnId: string;
    checklistEnabled: boolean;
    coverColor: string | null;
    coverSize: KanbanCoverSize;
  }>;

  function applyMetaPartial(base: KanbanCard, partial: MetaPartial): KanbanCard {
    return {
      ...base,
      ...(partial.title !== undefined ? { title: partial.title } : {}),
      ...(partial.description !== undefined ? { description: partial.description } : {}),
      ...(partial.priority !== undefined ? { priority: partial.priority } : {}),
      ...(partial.startDate !== undefined ? { startDate: partial.startDate } : {}),
      ...(partial.endDate !== undefined ? { endDate: partial.endDate } : {}),
      ...(partial.labels !== undefined ? { labels: partial.labels } : {}),
      ...(partial.coverColor !== undefined ? { coverColor: partial.coverColor } : {}),
      // Escolher uma cor substitui a foto (mesma regra do servidor).
      ...(partial.coverColor ? { coverImageUrl: null, coverThumbUrl: null } : {}),
      ...(partial.coverSize !== undefined ? { coverSize: partial.coverSize } : {}),
      ...(partial.checklistEnabled !== undefined
        ? { checklistEnabled: partial.checklistEnabled }
        : {}),
    };
  }

  function buildMetaApiPayload(partial: MetaPartial) {
    const payload: Parameters<typeof updateKanbanCard>[1] = {};
    if (partial.title !== undefined) payload.title = partial.title;
    if (partial.description !== undefined) payload.description = partial.description;
    if (partial.priority !== undefined) payload.priority = partial.priority;
    if (partial.startDate !== undefined) payload.startDate = partial.startDate;
    if (partial.endDate !== undefined) payload.endDate = partial.endDate;
    if (partial.labels !== undefined) payload.labels = partial.labels;
    if (partial.columnId !== undefined) payload.columnId = partial.columnId;
    if (partial.coverColor !== undefined) payload.coverColor = partial.coverColor;
    if (partial.coverSize !== undefined) payload.coverSize = partial.coverSize;
    if (partial.checklistEnabled !== undefined) {
      payload.checklistEnabled = partial.checklistEnabled;
    }
    return payload;
  }

  /** Envia (ou remove) a foto de capa e reflete o resultado no cartão e no quadro. */
  async function changeCoverImage(request: () => Promise<KanbanCard>, errorMessage: string) {
    if (!cardId || isOptimisticKanbanCardId(cardId) || coverBusy) return;
    const base = buildLocalBoardCard();
    if (!base) return;
    setCoverBusy(true);
    try {
      const updated = await request();
      const cover = {
        coverColor: updated.coverColor ?? null,
        coverSize: normalizeCoverSize(updated.coverSize),
        coverImageUrl: updated.coverImageUrl ?? null,
        coverThumbUrl: updated.coverThumbUrl ?? null,
      };
      setCoverColor(cover.coverColor);
      setCoverSize(cover.coverSize);
      setCoverImageUrl(cover.coverImageUrl);
      setCoverThumbUrl(cover.coverThumbUrl);
      syncCardFromApi({ ...base, ...cover }, columnId);
    } catch (err: unknown) {
      console.error('Falha na foto de capa:', err);
      const apiError = err as {
        isAxiosError?: boolean;
        response?: { status?: number; data?: { message?: string } };
      };
      if (apiError?.isAxiosError) {
        // Separa "o servidor recusou" de "o servidor não respondeu".
        const status = apiError.response?.status;
        toast.error(
          apiError.response?.data?.message ||
            (status
              ? `O servidor recusou a foto (erro ${status}).`
              : 'O servidor não respondeu. Confira se ele está ligado.'),
        );
      } else {
        toast.error(errorMessage);
      }
    } finally {
      setCoverBusy(false);
    }
  }

  function setCoverFromBlob(load: () => Promise<Blob>) {
    const id = cardId;
    if (!id) return;
    void changeCoverImage(async () => {
      const { image, thumb } = await prepareCoverImages(await load());
      return uploadKanbanCardCover(id, image, thumb);
    }, 'Não consegui abrir essa imagem. Tente uma foto em JPG ou PNG.');
  }

  function saveMeta(partial?: MetaPartial, options?: { titleGen?: number }): boolean {
    if (!cardId || !partial || Object.keys(partial).length === 0) return false;

    const base = buildLocalBoardCard();
    if (!base) return false;

    const targetColumnId = partial.columnId ?? columnId;
    const optimistic = applyMetaPartial(base, partial);
    const titleGen = options?.titleGen;
    const saveGen = ++metaSaveGenRef.current;
    const touchesLabels = partial.labels !== undefined;

    if (isOptimisticKanbanCardId(cardId)) {
      pendingMetaRef.current = { ...pendingMetaRef.current, ...partial };
      syncCardFromApi(optimistic, targetColumnId);
      return true;
    }

    metaSaveSnapshotRef.current = {
      board: base,
      detail: card,
      columnId: targetColumnId,
    };
    if (touchesLabels) {
      labelsMutationInFlight.current += 1;
      labelsLiveRef.current = partial.labels ?? [];
      setLabels(partial.labels ?? []);
    }
    void queryClient.cancelQueries({ queryKey: kanbanCardQueryKey(cardId) });
    syncCardFromApi(optimistic, targetColumnId);

    void (async () => {
      try {
        const updated = await updateKanbanCard(cardId, buildMetaApiPayload(partial), {
          timeout: 45_000,
        });
        // Resposta antiga não pode sobrescrever save mais novo.
        if (saveGen !== metaSaveGenRef.current) return;
        if (titleGen != null && titleGen !== titleSaveGenRef.current) {
          try {
            syncCardFromApi(
              {
                ...updated,
                title: titleLiveRef.current,
                ...(labelsMutationInFlight.current > 0
                  ? { labels: labelsLiveRef.current }
                  : {}),
              },
              targetColumnId,
            );
          } catch {
            /* sync local não deve virar toast de save */
          }
          return;
        }
        if (partial.title !== undefined) {
          lastSavedTitleRef.current = updated.title;
        }
        const toSync =
          !touchesLabels && labelsMutationInFlight.current > 0
            ? { ...updated, labels: labelsLiveRef.current }
            : updated;
        if (touchesLabels) {
          labelsLiveRef.current = Array.isArray(updated.labels) ? updated.labels : [];
          setLabels(labelsLiveRef.current);
        }
        try {
          syncCardFromApi(toSync, targetColumnId);
        } catch {
          /* sync local não deve virar toast de save */
        }
      } catch (err: unknown) {
        if (saveGen !== metaSaveGenRef.current) return;
        if (titleGen != null && titleGen !== titleSaveGenRef.current) return;
        const snapshot = metaSaveSnapshotRef.current;
        if (snapshot?.board) {
          syncCardFromApi(snapshot.board, snapshot.columnId);
        }
        if (snapshot?.detail) {
          applyCardDetail(snapshot.detail);
        }
        if (touchesLabels) {
          const rolled = Array.isArray(snapshot?.board.labels) ? snapshot.board.labels : [];
          labelsLiveRef.current = rolled;
          setLabels(rolled);
        }
        if (partial.checklistEnabled !== undefined) {
          setChecklistEnabled(snapshot?.board.checklistEnabled ?? false);
        }
        const axiosErr = err as {
          code?: string;
          response?: { data?: { message?: string } };
        };
        const apiMsg =
          axiosErr.response?.data?.message ||
          (axiosErr.code === 'ECONNABORTED'
            ? 'Tempo esgotado ao salvar. Tente de novo.'
            : null);
        toast.error(apiMsg || 'Erro ao salvar alterações');
      } finally {
        if (touchesLabels) {
          labelsMutationInFlight.current = Math.max(0, labelsMutationInFlight.current - 1);
        }
      }
    })();

    return true;
  }

  function flushTitleSave(nextTitle = titleLiveRef.current) {
    if (titleSaveTimerRef.current) {
      clearTimeout(titleSaveTimerRef.current);
      titleSaveTimerRef.current = null;
    }
    if (!isDetail || !cardId) return;
    const next = nextTitle;
    const trimmed = next.trim();
    const fallback =
      lastSavedTitleRef.current?.trim() || card?.title?.trim() || '';

    // Título vazio não é permitido: restaura o último nome salvo.
    if (!trimmed) {
      if (fallback && next !== fallback) {
        titleLiveRef.current = fallback;
        setTitle(fallback);
        if (card) {
          onBoardCardSync?.(
            kanbanDetailToBoardCard({ ...card, title: fallback }),
            columnId,
          );
        }
      }
      return;
    }

    if (trimmed === lastSavedTitleRef.current) return;
    const titleGen = ++titleSaveGenRef.current;
    lastSavedTitleRef.current = trimmed;
    saveMeta({ title: trimmed }, { titleGen });
  }

  function scheduleTitleSave(nextTitle: string) {
    if (!isDetail || !cardId) return;
    titleLiveRef.current = nextTitle;
    if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current);
    titleSaveTimerRef.current = setTimeout(() => {
      titleSaveTimerRef.current = null;
      flushTitleSave(nextTitle);
    }, 450);
  }

  function handleClose() {
    flushTitleSave();
    // Fechou com a descrição aberta: salva. Antes ela ficava só como rascunho neste navegador e
    // voltava ao reabrir o card, parecendo salva, mas nunca chegava ao servidor.
    if (isDetail && isEditingDescription && description.trim() !== (card?.description ?? '').trim()) {
      if (saveMeta({ description }) && cardId) removeDraft(`kanban:draft:desc:${cardId}`);
    }
    onClose();
  }

  function startDescriptionEdit() {
    descriptionBeforeEditRef.current = description;
    setIsEditingDescription(true);
  }

  function cancelDescriptionEdit() {
    setDescription(descriptionBeforeEditRef.current);
    setIsEditingDescription(false);
    if (cardId) removeDraft(`kanban:draft:desc:${cardId}`);
  }

  async function saveDescription() {
    const ok = saveMeta({ description });
    if (ok) {
      setIsEditingDescription(false);
      if (cardId) removeDraft(`kanban:draft:desc:${cardId}`);
    }
  }

  const pickerCurrentUser: KanbanPickerUser | null = currentUser
    ? {
        id: currentUser.id,
        name: currentUser.name,
        email: currentUser.email ?? '',
        profilePhotoUrl: currentUser.profilePhotoUrl ?? null,
      }
    : null;

  async function assignMember(user: KanbanPickerUser) {
    if (members.some((m) => m.userId === user.id)) return;
    const next = pickerUserToMember(user);
    setMembers((prev) => [...prev, next]);
    if (!isDetail || !cardId) return;
    if (isOptimisticKanbanCardId(cardId)) return;

    memberMutationInFlight.current += 1;
    try {
      const updated = await addKanbanCardMember(cardId, user.id);
      const normalized = normalizeKanbanCardDetail(updated);
      applyCardDetail(normalized);
      setMembers(Array.isArray(normalized.members) ? normalized.members : []);
      onBoardCardSync?.(kanbanDetailToBoardCard(normalized), normalized.columnId ?? columnId);
    } catch {
      setMembers((prev) => prev.filter((m) => m.userId !== user.id));
      toast.error('Erro ao adicionar membro');
    } finally {
      memberMutationInFlight.current -= 1;
    }
  }

  async function removeMember(userId: string) {
    const prev = members;
    setMembers((m) => m.filter((x) => x.userId !== userId));
    setHoveringMemberId(null);
    if (!isDetail || !cardId) return;
    if (isOptimisticKanbanCardId(cardId)) return;

    memberMutationInFlight.current += 1;
    try {
      const updated = await removeKanbanCardMember(cardId, userId);
      const normalized = normalizeKanbanCardDetail(updated);
      applyCardDetail(normalized);
      setMembers(Array.isArray(normalized.members) ? normalized.members : []);
      onBoardCardSync?.(kanbanDetailToBoardCard(normalized), normalized.columnId ?? columnId);
    } catch {
      setMembers(prev);
      toast.error('Erro ao remover membro');
    } finally {
      memberMutationInFlight.current -= 1;
    }
  }

  // Fechou a janela antes de o id chegar: o quadro manda essas mudanças quando o card for criado.
  const cardIdRef = useRef(cardId);
  cardIdRef.current = cardId;
  useEffect(
    () => () => {
      const id = cardIdRef.current;
      const pending = pendingMetaRef.current;
      if (!id || !isOptimisticKanbanCardId(id) || Object.keys(pending).length === 0) return;
      const { columnId: _columnId, ...edits } = pending;
      stashPendingKanbanCardEdits(id, edits);
    },
    [],
  );

  // Id do servidor chegou: manda o que foi mudado enquanto o card era provisório.
  useEffect(() => {
    if (!cardId || isOptimisticKanbanCardId(cardId)) return;
    const pending = pendingMetaRef.current;
    if (Object.keys(pending).length === 0) return;
    pendingMetaRef.current = {};
    saveMeta(pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardId]);

  function handleCreate() {
    if (!title.trim()) {
      toast.error('Título é obrigatório');
      return;
    }
    const trimmedTitle = title.trim();
    const tempId = `optimistic-create-${Date.now()}`;
    const pendingFiles = [...draftFiles];
    const pendingLinks = [...draftLinks];
    const targetColumnId = columnId;
    const targetInsertAt = createInsertAt;

    const optimisticCard = buildOptimisticNewCard(trimmedTitle, tempId);

    onBoardCardCreated?.(optimisticCard, {
      columnId: targetColumnId,
      insertAt: targetInsertAt,
    });

    onCreateOpenDetail?.(optimisticCard, targetColumnId);
    toast.success('Card criado');

    void (async () => {
      try {
        const created = await createKanbanCard(
          {
            columnId: targetColumnId,
            title: trimmedTitle,
            insertAt: targetInsertAt,
          },
          { timeout: 60_000 },
        );

        onBoardCardCreated?.(created, {
          columnId: targetColumnId,
          insertAt: targetInsertAt,
          replaceTempId: tempId,
        });

        if (pendingFiles.length > 0 || pendingLinks.length > 0) {
          try {
            let latestDetail: KanbanCardDetail | undefined;
            if (pendingFiles.length > 0) {
              latestDetail = await uploadKanbanAttachments(
                created.id,
                pendingFiles.map((d) => d.file),
              );
            }
            if (pendingLinks.length > 0) {
              for (const link of pendingLinks) {
                latestDetail = await addKanbanLinkAttachment(created.id, {
                  url: link.url,
                  displayName:
                    link.displayName.trim() && link.displayName !== link.url
                      ? link.displayName
                      : undefined,
                });
              }
            }
            if (latestDetail) {
              onBoardCardSync?.(
                kanbanDetailToBoardCard(latestDetail),
                latestDetail.columnId ?? targetColumnId,
              );
            }
          } catch {
            toast.error('Card criado, mas falhou ao enviar anexos');
          }
        }
      } catch {
        onBoardCardCreated?.(buildOptimisticNewCard(trimmedTitle, tempId), {
          columnId: targetColumnId,
          insertAt: targetInsertAt,
          removeTempId: tempId,
        });
        toast.error('Erro ao criar card');
      }
    })();
  }

  function patchLocalChecklistItem(
    itemId: string,
    partial: Partial<
      Pick<KanbanChecklistItem, 'title' | 'isDone' | 'dueDate' | 'assigneeUserId' | 'assignee'>
    >,
  ) {
    if (!cardId) return;
    const current = queryClient.getQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId));
    if (!current) return;
    const nextItems = current.checklistItems.map((i) =>
      i.id === itemId ? { ...i, ...partial } : i,
    );
    const next: KanbanCardDetail = {
      ...current,
      checklistItems: nextItems,
      ...recalcChecklistCounts(nextItems),
    };
    applyCardDetail(next);
    patchBoardCard(next);

    const pending = pendingChecklistCreatesRef.current.get(itemId);
    if (!pending) return;
    if (partial.title !== undefined) pending.pendingTitle = partial.title;
    if (partial.dueDate !== undefined) pending.pendingDueDate = partial.dueDate;
    if (partial.assigneeUserId !== undefined) {
      pending.pendingAssigneeUserId = partial.assigneeUserId;
    }
    if (partial.isDone !== undefined) pending.pendingDone = partial.isDone;
  }

  function handleAddTask() {
    if (!newTask.trim()) return;
    if (isCreate) {
      setDraftTasks((prev) => [
        ...prev,
        { id: `draft-${crypto.randomUUID()}`, title: newTask.trim(), isDone: false },
      ]);
      setNewTask('');
      return;
    }
    if (!cardId) return;
    if (isOptimisticKanbanCardId(cardId)) {
      toast.error('Aguarde o card ser salvo');
      return;
    }
    const titleText = newTask.trim();
    setNewTask('');

    const latest =
      queryClient.getQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId)) ?? card;
    if (!latest) return;

    const tempId = `optimistic-checklist-${crypto.randomUUID()}`;
    const optimisticItem: KanbanChecklistItem = {
      id: tempId,
      cardId,
      title: titleText,
      isDone: false,
      position: latest.checklistItems.length,
      dueDate: null,
      assigneeUserId: null,
      assignee: null,
    };
    const checklistItems = [...latest.checklistItems, optimisticItem];
    const counts = recalcChecklistCounts(checklistItems);
    const optimistic: KanbanCardDetail = {
      ...latest,
      checklistItems,
      ...counts,
      checklistEnabled: true,
    };

    pendingChecklistCreatesRef.current.set(tempId, { cancelled: false });
    setChecklistEnabled(true);
    applyCardDetail(optimistic);
    patchBoardCard(optimistic);
    void queryClient.cancelQueries({ queryKey: kanbanCardQueryKey(cardId) });

    void createChecklistItem(cardId, titleText)
      .then(({ item, card: updated }) => {
        const meta = pendingChecklistCreatesRef.current.get(tempId);
        pendingChecklistCreatesRef.current.delete(tempId);

        if (!meta || meta.cancelled) {
          void deleteChecklistItem(item.id).catch(() => undefined);
          return;
        }

        const current =
          queryClient.getQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId)) ??
          updated;
        const stillHasTemp = current.checklistItems.some((i) => i.id === tempId);
        if (!stillHasTemp) {
          void deleteChecklistItem(item.id).catch(() => undefined);
          return;
        }

        const nextDone =
          meta.pendingDone !== undefined ? meta.pendingDone : item.isDone;
        const realItem: KanbanChecklistItem = {
          ...item,
          isDone: nextDone,
          title: meta.pendingTitle ?? item.title,
          dueDate:
            meta.pendingDueDate !== undefined ? meta.pendingDueDate : item.dueDate,
          assigneeUserId:
            meta.pendingAssigneeUserId !== undefined
              ? meta.pendingAssigneeUserId
              : item.assigneeUserId,
        };
        const nextItems = current.checklistItems.map((i) =>
          i.id === tempId ? realItem : i,
        );
        const next: KanbanCardDetail = {
          ...current,
          checklistItems: nextItems,
          ...recalcChecklistCounts(nextItems),
          checklistEnabled: true,
        };
        applyCardDetail(next);
        patchBoardCard(next);

        const followUp: {
          isDone?: boolean;
          title?: string;
          dueDate?: string | null;
          assigneeUserId?: string | null;
        } = {};
        if (meta.pendingDone !== undefined && meta.pendingDone !== item.isDone) {
          followUp.isDone = meta.pendingDone;
        }
        if (meta.pendingTitle && meta.pendingTitle !== item.title) {
          followUp.title = meta.pendingTitle;
        }
        if (
          meta.pendingDueDate !== undefined &&
          meta.pendingDueDate !== item.dueDate
        ) {
          followUp.dueDate = meta.pendingDueDate;
        }
        if (
          meta.pendingAssigneeUserId !== undefined &&
          meta.pendingAssigneeUserId !== item.assigneeUserId
        ) {
          followUp.assigneeUserId = meta.pendingAssigneeUserId;
        }

        if (Object.keys(followUp).length > 0) {
          void updateChecklistItem(item.id, followUp)
            .then(({ card: patched }) => syncChecklistFromApi(patched))
            .catch(() => {
              toast.error('Erro ao atualizar tarefa');
            });
        }
      })
      .catch(() => {
        pendingChecklistCreatesRef.current.delete(tempId);
        const current = queryClient.getQueryData<KanbanCardDetail>(
          kanbanCardQueryKey(cardId),
        );
        if (!current) return;
        const nextItems = current.checklistItems.filter((i) => i.id !== tempId);
        const next: KanbanCardDetail = {
          ...current,
          checklistItems: nextItems,
          ...recalcChecklistCounts(nextItems),
        };
        applyCardDetail(next);
        patchBoardCard(next);
        toast.error('Erro ao adicionar tarefa');
      });
  }

  function toggleDraftTask(taskId: string) {
    setDraftTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, isDone: !t.isDone } : t)),
    );
  }

  function deleteDraftTask(taskId: string) {
    setDraftTasks((prev) => prev.filter((t) => t.id !== taskId));
    if (editingDraftTaskId === taskId) setEditingDraftTaskId(null);
  }

  function renameDraftTask(taskId: string, title: string) {
    const trimmed = title.trim();
    if (!trimmed) return;
    setDraftTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, title: trimmed } : t)),
    );
    setEditingDraftTaskId(null);
  }

  async function toggleTask(itemId: string) {
    if (!card || !cardId || isOptimisticKanbanCardId(cardId)) return;
    // Lê o estado mais recente do cache (já pode ter toggle otimista anterior).
    const latest =
      queryClient.getQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId)) ?? card;
    const currentItem = latest.checklistItems.find((i) => i.id === itemId);
    if (!currentItem) return;

    const nextDone = !currentItem.isDone;
    const previous = latest;
    const optimistic = buildOptimisticChecklistToggle(latest, itemId, nextDone);
    const nextSeq = (checklistToggleSeqRef.current[itemId] ?? 0) + 1;
    checklistToggleSeqRef.current[itemId] = nextSeq;

    // Otimista primeiro — visual instantâneo; cancelQueries não bloqueia a UI.
    applyCardDetail(optimistic);
    patchBoardCard(optimistic);
    void queryClient.cancelQueries({ queryKey: kanbanCardQueryKey(cardId) });

    if (isOptimisticKanbanChecklistItemId(itemId)) {
      const pending = pendingChecklistCreatesRef.current.get(itemId);
      if (pending) pending.pendingDone = nextDone;
      return;
    }

    try {
      const { card: updated } = await updateChecklistItem(itemId, { isDone: nextDone });
      if (checklistToggleSeqRef.current[itemId] !== nextSeq) return;
      syncChecklistFromApi(updated);
    } catch {
      if (checklistToggleSeqRef.current[itemId] !== nextSeq) return;
      applyCardDetail(previous);
      patchBoardCard(previous);
      toast.error('Erro ao atualizar tarefa');
    }
  }

  async function handleDeleteTask(itemId: string) {
    if (deletingTaskId || !card || !cardId || isOptimisticKanbanCardId(cardId)) return;
    const latest =
      queryClient.getQueryData<KanbanCardDetail>(kanbanCardQueryKey(cardId)) ?? card;
    const removed = latest.checklistItems.find((i) => i.id === itemId);
    if (!removed) return;

    const previous = latest;
    setDeletingTaskId(itemId);
    const checklistItems = latest.checklistItems.filter((i) => i.id !== itemId);
    const optimistic: KanbanCardDetail = {
      ...latest,
      checklistItems,
      ...recalcChecklistCounts(checklistItems),
    };
    applyCardDetail(optimistic);
    patchBoardCard(optimistic);

    if (isOptimisticKanbanChecklistItemId(itemId)) {
      const pending = pendingChecklistCreatesRef.current.get(itemId);
      if (pending) pending.cancelled = true;
      setDeletingTaskId(null);
      return;
    }

    try {
      await deleteChecklistItem(itemId);
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      if (status === 404) {
        return;
      }
      applyCardDetail(previous);
      patchBoardCard(previous);
      toast.error('Erro ao remover tarefa');
    } finally {
      setDeletingTaskId(null);
    }
  }

  /** Colar (Ctrl+V) uma imagem no card vira anexo. A descrição tem o seu próprio tratamento (imagem no texto). */
  async function handlePasteImages(e: React.ClipboardEvent<HTMLDivElement>) {
    if (e.defaultPrevented || !isDetail || !cardId) return;
    const images = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) return;
    if (!canDeleteAttachments) return;
    if (isOptimisticKanbanCardId(cardId)) {
      toast.error('Aguarde o card ser salvo');
      return;
    }
    e.preventDefault();
    const stamp = Date.now();
    const named = images.map((f, i) => {
      if (f.name && f.name !== 'image.png') return f;
      const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
      return new File([f], `imagem-colada-${stamp}-${i + 1}.${ext}`, { type: f.type });
    });
    const toastId = toast.loading(named.length > 1 ? 'Enviando imagens…' : 'Enviando imagem…');
    try {
      const detail = await uploadKanbanAttachments(cardId, named);
      syncDetailFromApi(detail);
      toast.success(named.length > 1 ? 'Imagens anexadas' : 'Imagem anexada', { id: toastId });
    } catch {
      toast.error('Não foi possível anexar a imagem', { id: toastId });
    }
  }

  async function handlePostComment() {
    if (!cardId || !commentText.trim() || !card) return;
    if (isOptimisticKanbanCardId(cardId)) {
      toast.error('Aguarde o card ser salvo');
      return;
    }
    setPostingComment(true);
    try {
      const text = commentText.trim();
      const comment = await createKanbanComment(
        cardId,
        text,
        mentionedIdsInText(text, mentionPickedRef.current),
      );
      setCommentText('');
      mentionPickedRef.current = new Map();
      clearCommentDraft(cardId);
      const next = normalizeKanbanCardDetail({
        ...card,
        comments: card.comments + 1,
        commentsList: [...card.commentsList, comment],
      });
      applyCardDetail(next);
      onBoardCardSync?.(kanbanDetailToBoardCard(next), columnId);
    } catch {
      toast.error('Erro ao publicar comentário');
    } finally {
      setPostingComment(false);
    }
  }

  const checklist = card?.checklistItems ?? [];
  const visibleTasks = hideDone ? checklist.filter((t) => !t.isDone) : checklist;
  const visibleDraftTasks = hideDone ? draftTasks.filter((t) => !t.isDone) : draftTasks;
  const checklistLoading =
    isDetail &&
    !isCreate &&
    isFetching &&
    checklist.length === 0 &&
    (isPlaceholderData || (card?.totalTasks ?? 0) > 0) &&
    (checklistEnabled || (card?.totalTasks ?? 0) > 0);
  const checklistSkeletonCount = Math.min(
    8,
    Math.max(card?.totalTasks ?? 0, checklistLoading ? 3 : 0),
  );
  const hasLabels = labels.length > 0;
  const hasDates = !!(startDate || endDate);
  const showCostButton =
    isDetail && !!cardId && !isOptimisticKanbanCardId(cardId) && canViewKanbanValues;
  const materialsEnabled = isDetail && !!cardId && !isOptimisticKanbanCardId(cardId);
  const { data: cardMaterialsData } = useQuery({
    queryKey: ['kanban-card-materials', cardId],
    queryFn: () => fetchKanbanCardMaterials(cardId!),
    enabled: materialsEnabled,
    staleTime: 30_000,
  });
  const cardMaterials = cardMaterialsData ?? [];
  const handleMaterialsSaved = (materials: KanbanCardMaterial[]) => {
    queryClient.setQueryData(['kanban-card-materials', cardId], materials);
    if (card) {
      onBoardCardSync?.(
        { ...kanbanDetailToBoardCard(card), materials: materials.length },
        card.columnId ?? columnId,
      );
    }
  };
  const attachmentsList = card?.attachmentsList ?? [];
  const hasAttachments =
    attachmentsList.length > 0 || draftFiles.length > 0 || draftLinks.length > 0;
  const [showActivityDetails, setShowActivityDetails] = useState(true);
  const timeline = useMemo(
    () => (card ? buildCardTimeline(card, labelPresets) : []),
    [card, labelPresets],
  );
  const mentionNames = useMemo(() => mentionUsers.map((u) => u.name), [mentionUsers]);

  // Abre/atualiza a conversa já rolada até o comentário mais recente (o campo fica embaixo).
  const lastTimelineId = timeline.length ? String(timeline[timeline.length - 1].id) : '';
  useLayoutEffect(() => {
    const el = commentsScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [cardId, lastTimelineId, showActivityDetails]);

  // Rascunho do comentário: sobrevive a recarga, remontagem do modal e troca de card.
  const commentDraftKey = cardId ? `kanban:draft:comment:${cardId}` : null;
  useEffect(() => {
    mentionPickedRef.current = new Map();
    if (!commentDraftKey) {
      setCommentText('');
      return;
    }
    try {
      setCommentText(window.localStorage.getItem(commentDraftKey) ?? '');
    } catch {
      setCommentText('');
    }
  }, [commentDraftKey]);
  useEffect(() => {
    if (!commentDraftKey) return;
    try {
      if (commentText) window.localStorage.setItem(commentDraftKey, commentText);
      else window.localStorage.removeItem(commentDraftKey);
    } catch {
      /* sem armazenamento: segue sem rascunho */
    }
  }, [commentDraftKey, commentText]);
  function clearCommentDraft(id: string) {
    removeDraft(`kanban:draft:comment:${id}`);
  }

  // Rascunho da descrição: enquanto edita, guarda; ao reabrir o card, volta para a edição de onde parou.
  const descDraftKey = cardId && isDetail ? `kanban:draft:desc:${cardId}` : null;
  const descRestoredForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!descDraftKey || !isEditingDescription) return;
    try {
      window.localStorage.setItem(descDraftKey, description);
    } catch {
      /* sem armazenamento: segue sem rascunho */
    }
  }, [descDraftKey, isEditingDescription, description]);
  useEffect(() => {
    if (!descDraftKey) {
      descRestoredForRef.current = null;
      return;
    }
    if (!card || card.id !== cardId) return;
    if (descRestoredForRef.current === descDraftKey) return;
    descRestoredForRef.current = descDraftKey;
    try {
      const draft = window.localStorage.getItem(descDraftKey);
      if (draft != null && draft !== card.description) {
        descriptionBeforeEditRef.current = card.description;
        setDescription(draft);
        setIsEditingDescription(true);
      } else if (draft != null) {
        window.localStorage.removeItem(descDraftKey);
      }
    } catch {
      /* ignora */
    }
  }, [descDraftKey, card, cardId]);

  const showChecklistPanel = checklistEnabled && isDetail;
  const hasMaterialsPanel = materialsEnabled && cardMaterials.length > 0;
  const draftTotal = draftTasks.length;
  const draftCompleted = draftTasks.filter((t) => t.isDone).length;
  const progress = isCreate
    ? draftTotal > 0
      ? Math.round((draftCompleted / draftTotal) * 100)
      : 0
    : card && card.totalTasks > 0
      ? Math.round((card.completedTasks / card.totalTasks) * 100)
      : 0;
  const taskCountLabel = isCreate
    ? `${draftCompleted}/${draftTotal}`
    : card
      ? `${card.completedTasks}/${card.totalTasks}`
      : '0/0';
  const taskTotal = isCreate ? draftTotal : (card?.totalTasks ?? 0);

  useLayoutEffect(() => {
    if (!isDetail || showChecklistPanel || hasMaterialsPanel) {
      setCommentsPanelHeight(undefined);
      return;
    }

    const mainEl = mainColumnRef.current;
    const descriptionEl = descriptionSectionRef.current;
    const attachmentsEl = attachmentsSectionRef.current;
    const targetEl = hasAttachments ? attachmentsEl : descriptionEl;
    if (!mainEl || !targetEl) return;

    const syncHeight = () => {
      const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
      if (!isDesktop) {
        setCommentsPanelHeight(undefined);
        return;
      }

      const mainRect = mainEl.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const measured = Math.round(targetRect.bottom - mainRect.top);
      // Descrição enorme (ex.: cartão importado do Trello) não pode esticar a coluna de comentários
      // além da área visível do modal: limita à altura da coluna principal para a lista rolar.
      const visibleMax = Math.max(280, Math.round(mainEl.clientHeight));
      setCommentsPanelHeight(Math.min(Math.max(280, measured), visibleMax));
    };

    syncHeight();
    const observer = new ResizeObserver(syncHeight);
    observer.observe(mainEl);
    observer.observe(targetEl);
    window.addEventListener('resize', syncHeight);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, [
    isDetail,
    showChecklistPanel,
    hasMaterialsPanel,
    isLoading,
    card?.id,
    card?.commentsList.length,
    labels.length,
    members.length,
    description,
    hasAttachments,
    startDate,
    endDate,
  ]);

  const isCardCompleted = Boolean(card?.completedAt);
  // Ações do card (prioridade, capa, copiar): agrupadas no canto, na linha do título.
  const barraDeAcoes = isDetail ? (
    <div className="flex shrink-0 items-center gap-2">
          {onCopyCard ? (
            <button
              type="button"
              disabled={saving}
              onClick={onCopyCard}
              title="Copiar cartão"
              aria-label="Copiar cartão"
              className={clsx(
                'inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-sm transition-colors',
                'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200',
                'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500',
                saving && 'opacity-50 pointer-events-none',
              )}
            >
              <Copy className="w-4 h-4 text-gray-400 shrink-0" />
              <span className="font-medium whitespace-nowrap">Copiar</span>
            </button>
          ) : null}
          <button
            type="button"
            disabled={saving}
            onClick={() => setOpenMenu((m) => (m === 'cover' ? null : 'cover'))}
            title="Capa do cartão"
            aria-label="Capa do cartão"
            className={clsx(
              'inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-sm transition-colors',
              'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200',
              'border-gray-200 dark:border-gray-600 hover:border-gray-300 dark:hover:border-gray-500',
              saving && 'opacity-50 pointer-events-none',
            )}
          >
            {coverThumbUrl ? (
              <img
                src={resolveApiMediaUrl(coverThumbUrl)}
                alt=""
                className="h-4 w-4 shrink-0 rounded object-cover"
              />
            ) : coverColor ? (
              <span
                className="h-4 w-4 shrink-0 rounded"
                style={{ backgroundColor: coverHex(coverColor) ?? undefined }}
                aria-hidden
              />
            ) : (
              <Palette className="w-4 h-4 text-gray-400 shrink-0" />
            )}
            <span className="font-medium whitespace-nowrap">Capa</span>
          </button>
          <KanbanPriorityPicker
            value={priority}
            disabled={saving}
            onChange={(p) => {
              setPriority(p);
              saveMeta({ priority: p });
            }}
          />
    </div>
  ) : null;

  const modalTitle =
    mode === 'create' ? (
      'Novo card'
    ) : (
      <div className="flex w-full min-w-0 items-start gap-2.5 pt-[3px]">
        {showCompleteCheck ? (
          <button
            ref={completeCheckRef}
            type="button"
            disabled={completeCheckDisabled || !cardId || isOptimisticKanbanCardId(cardId)}
            title={isCardCompleted ? 'Marcar como pendente' : 'Marcar como concluído'}
            aria-label={isCardCompleted ? 'Marcar como pendente' : 'Marcar como concluído'}
            onClick={() => {
              if (!isCardCompleted) {
                triggerCelebrate();
                firePaperConfetti(originFromElement(completeCheckRef.current), 50);
              }
              void handleToggleCardComplete();
            }}
            className={clsx(
              'mt-1.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all',
              celebrating && 'kanban-complete-celebrate',
              isCardCompleted
                ? 'border-[#61BD4F] bg-[#61BD4F] text-white'
                : 'border-gray-400 bg-transparent hover:border-[#61BD4F] dark:border-gray-500 dark:hover:border-[#61BD4F]',
              (completeCheckDisabled || !cardId || isOptimisticKanbanCardId(cardId)) &&
                'cursor-default opacity-60',
            )}
          >
            {isCardCompleted ? (
              <Check
                className={clsx(
                  'h-2.5 w-2.5 stroke-[3]',
                  celebrating && 'kanban-complete-check-pop',
                )}
                aria-hidden
              />
            ) : null}
          </button>
        ) : null}
        <textarea
          ref={titleTextareaRef}
          rows={1}
          value={title}
          onFocus={() => {
            titleFocusedRef.current = true;
          }}
          onKeyDown={(e) => {
            // Título é uma linha lógica: Enter confirma em vez de quebrar a linha.
            if (e.key === 'Enter') {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          onChange={(e) => {
            const nextTitle = e.target.value.replace(/\s*\n+\s*/g, ' ');
            titleLiveRef.current = nextTitle;
            setTitle(nextTitle);
            if (!isDetail || !card) return;
            onBoardCardSync?.(
              kanbanDetailToBoardCard({ ...card, title: nextTitle }),
              columnId,
            );
            scheduleTitleSave(nextTitle);
          }}
          onBlur={() => {
            titleFocusedRef.current = false;
            flushTitleSave();
          }}
          placeholder="Título do card"
          className={clsx(
            'block !min-h-0 w-full min-w-0 resize-none overflow-hidden break-words text-lg font-semibold leading-snug bg-transparent border-0 px-0 py-0.5 placeholder-gray-400 focus:outline-none focus:ring-0 focus-visible:ring-0',
            isCardCompleted && showCompleteCheck
              ? 'text-gray-500 dark:text-gray-400'
              : 'text-gray-900 dark:text-gray-100',
          )}
        />
      </div>
    );

  const subModals = (
    <>
      {openMenu === 'labels' && (
        <Modal
          isOpen
          elevated
          confirmBeforeClose={false}
          onClose={() => {
            setOpenMenu(null);
            setLabelsModalHeader({ title: 'Etiquetas', showBack: false });
          }}
          size="sm"
          title={
            <div className="relative flex w-full items-center justify-center">
              {labelsModalHeader.showBack ? (
                <button
                  type="button"
                  onClick={() => labelsModalHeader.onBack?.()}
                  className="absolute left-0 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                  aria-label="Voltar"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              ) : null}
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                {labelsModalHeader.title}
              </h3>
            </div>
          }
          closeOnOverlayClick={!saving}
          contentClassName="!pt-4"
        >
          <KanbanCardLabelsPanel
            labels={labels}
            labelPresets={labelPresets}
            onHeaderChange={setLabelsModalHeader}
            onPresetsChange={onLabelPresetsChange}
            onClose={() => {
              setOpenMenu(null);
              setLabelsModalHeader({ title: 'Etiquetas', showBack: false });
            }}
            onSave={(next) => {
              labelsLiveRef.current = next;
              setLabels(next);
              if (isDetail) saveMeta({ labels: next });
            }}
          />
        </Modal>
      )}

      {openMenu === 'cover' && (
        <Modal
          isOpen
          elevated
          confirmBeforeClose={false}
          onClose={() => setOpenMenu(null)}
          size="sm"
          title="Capa"
          closeOnOverlayClick={!saving}
        >
          <KanbanCardCoverPanel
            color={coverColor}
            size={coverSize}
            imageSrc={resolveApiMediaUrl(coverThumbUrl) ?? null}
            busy={coverBusy}
            attachmentImages={(card?.attachmentsList ?? [])
              .filter((a) => a.mimeType?.startsWith('image/') && a.fileUrl.startsWith('/uploads'))
              .map((a) => ({ id: a.id, fileName: a.fileName, src: resolveApiMediaUrl(a.fileUrl) ?? '' }))}
            onPickFile={isDetail ? (file) => setCoverFromBlob(async () => file) : undefined}
            onPickAttachment={(attachmentId) =>
              setCoverFromBlob(async () => {
                const res = await api.get(`/kanban/attachments/${attachmentId}/download`, {
                  responseType: 'blob',
                });
                return res.data as Blob;
              })
            }
            onRemoveImage={() => {
              const id = cardId;
              if (id) {
                void changeCoverImage(() => removeKanbanCardCover(id), 'Não foi possível remover a capa');
              }
            }}
            onClose={() => setOpenMenu(null)}
            onChange={(next) => {
              setCoverColor(next.color);
              setCoverSize(next.size);
              if (next.color) {
                setCoverImageUrl(null);
                setCoverThumbUrl(null);
              }
              if (isDetail) saveMeta({ coverColor: next.color, coverSize: next.size });
            }}
          />
        </Modal>
      )}

      {openMenu === 'dates' && (
        <Modal
          isOpen
          elevated
          confirmBeforeClose={false}
          onClose={() => setOpenMenu(null)}
          size="md"
          title="Datas"
          closeOnOverlayClick={!saving}
        >
          <KanbanCardDatesPanel
            startDate={startDate}
            endDate={endDate}
            onClose={() => setOpenMenu(null)}
            onSave={(start, end) => {
              setStartDate(start ?? '');
              setEndDate(end ?? '');
              if (isDetail) saveMeta({ startDate: start, endDate: end });
            }}
          />
        </Modal>
      )}

      <KanbanMemberPickerModal
        isOpen={showMemberPicker}
        elevated
        onClose={() => setShowMemberPicker(false)}
        excludeUserIds={members.map((m) => m.userId)}
        cardId={cardId && !isOptimisticKanbanCardId(cardId) ? cardId : undefined}
        currentUserId={currentUserId}
        currentUser={pickerCurrentUser}
        onSelect={assignMember}
      />

      {showAttachmentsModal && (
        <KanbanAttachmentsModal
          isOpen={showAttachmentsModal}
          elevated
          onClose={() => setShowAttachmentsModal(false)}
          cardId={cardId}
          attachments={card?.attachmentsList ?? []}
          draftFiles={draftFiles}
          onDraftFilesChange={setDraftFiles}
          draftLinks={draftLinks}
          onDraftLinksChange={setDraftLinks}
          currentUserId={currentUserId}
          canDeleteAttachments={canDeleteAttachments}
          onUpdated={syncDetailFromApi}
        />
      )}

      {materialsEnabled ? (
        <KanbanCardMaterialsViewModal
          isOpen={showMaterialsView}
          elevated
          onClose={() => setShowMaterialsView(false)}
          materials={cardMaterials}
          cardTitle={card?.title}
        />
      ) : null}

      {materialsEnabled ? (
        <KanbanCardMaterialsModal
          isOpen={showMaterialsModal}
          elevated
          onClose={() => setShowMaterialsModal(false)}
          cardId={cardId!}
          selected={cardMaterials}
          onSaved={handleMaterialsSaved}
        />
      ) : null}

      {showCostButton ? (
        <KanbanCardCostModal
          isOpen={showCostModal}
          elevated
          onClose={() => setShowCostModal(false)}
          cardId={cardId!}
        />
      ) : null}
    </>
  );

  const coverBannerSrc = resolveApiMediaUrl(coverImageUrl ?? coverThumbUrl) ?? null;
  const coverBannerHex = coverHex(coverColor);

  return (
    <>
    {paperConfettiHost}
    <Modal
      isOpen
      onClose={handleClose}
      size={isCreate ? 'sm' : '5xl'}
      scrollContent={!isDetail}
      headerClassName={isDetail ? '!items-start' : undefined}
      title={modalTitle}
      banner={
        isDetail && (coverBannerSrc || coverBannerHex) ? (
          coverBannerSrc ? (
            <CapaDoCartao key={coverBannerSrc} src={coverBannerSrc} />
          ) : (
            <div className="h-16" style={{ backgroundColor: coverBannerHex ?? undefined }} aria-hidden />
          )
        ) : undefined
      }
      headerActions={
        isDetail ? (
          <>
            {saving ? <Loader2 className="w-4 h-4 animate-spin text-red-600 shrink-0" /> : null}
            {barraDeAcoes}
          </>
        ) : saving ? (
          <Loader2 className="w-4 h-4 animate-spin text-red-600 shrink-0" />
        ) : undefined
      }
      closeOnOverlayClick={!saving}
    >
      {isCreate ? (
        <div className="space-y-4">
          <div>
            <label className={kanbanLabel}>Título *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && title.trim() && handleCreate()}
              placeholder="Nome do card"
              className={clsx(kanbanInput, 'text-base font-semibold')}
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-gray-200 dark:border-gray-700 pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleCreate}
              loading={saving}
              disabled={!title.trim()}
              className="!bg-red-600 hover:!bg-red-700 !text-white border-transparent focus-visible:ring-red-500"
            >
              Criar card
            </Button>
          </div>
        </div>
      ) : isDetail && isLoading && !card ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-red-600" />
        </div>
      ) : (
        <div
          onPaste={handlePasteImages}
          className={clsx(
            'flex flex-1 min-h-0 flex-col overflow-hidden',
            // As colunas sempre ocupam a altura do modal: com `items-start` a coluna da esquerda crescia
            // junto com a descrição, ficava cortada pelo modal e o scroll dela não funcionava.
            isDetail && 'lg:flex-row lg:min-h-0 lg:items-stretch',
            isCreate && 'gap-0',
            '[&_input:focus]:outline-none [&_input:focus]:ring-0 [&_input:focus-visible]:ring-0',
            '[&_textarea:focus]:outline-none [&_textarea:focus]:ring-0 [&_textarea:focus-visible]:ring-0',
            '[&_button:focus]:outline-none [&_button:focus]:ring-0 [&_button:focus-visible]:ring-0',
          )}
        >
          {/* Coluna principal — scroll na borda direita; padding só no conteúdo (folga antes dos comentários) */}
          <div
            ref={mainColumnRef}
            className="flex flex-1 min-w-0 min-h-0 flex-col overflow-y-auto overflow-x-hidden"
          >
            <div
              className={clsx(
                'flex flex-col gap-5 min-h-0',
                isDetail && 'pr-6',
              )}
            >
              <div className="flex flex-nowrap items-center gap-2 min-w-0">
                <KanbanCardActionButton
                  icon={<Tag className="w-4 h-4" />}
                  active={hasLabels}
                  onClick={() => {
                    if (!hasLabels) {
                      setLabelsModalHeader({ title: 'Etiquetas', showBack: false });
                      setOpenMenu('labels');
                      return;
                    }
                    setLabels([]);
                    labelsLiveRef.current = [];
                    if (isDetail) saveMeta({ labels: [] });
                  }}
                  className="shrink-0"
                  title={hasLabels ? 'Remover todas as etiquetas' : 'Adicionar etiquetas'}
                >
                  Etiquetas
                </KanbanCardActionButton>
                <KanbanCardActionButton
                  icon={<Clock className="w-4 h-4" />}
                  active={hasDates}
                  onClick={() => setOpenMenu((m) => (m === 'dates' ? null : 'dates'))}
                  className="shrink-0"
                >
                  Datas
                </KanbanCardActionButton>
                <KanbanCardActionButton
                  icon={<ListChecks className="w-4 h-4" />}
                  active={checklistEnabled}
                  className="shrink-0"
                  onClick={() => {
                    const next = !checklistEnabled;
                    setChecklistEnabled(next);
                    if (!isDetail || !cardId) return;
                    // Sem tarefas, abrir o painel é só UI: o backend liga ao criar a 1ª.
                    // Com tarefas, e ao fechar, precisa gravar; senão o painel fecha sozinho ao marcar uma.
                    if (next && !(card?.totalTasks ?? 0)) {
                      const local = buildLocalBoardCard();
                      if (local) {
                        onBoardCardSync?.(
                          { ...local, checklistEnabled: true },
                          columnId,
                        );
                      }
                      return;
                    }
                    saveMeta({ checklistEnabled: next });
                  }}
                >
                  Tarefas
                </KanbanCardActionButton>
                <KanbanCardActionButton
                  icon={<Paperclip className="w-4 h-4" />}
                  active={hasAttachments}
                  onClick={() => setShowAttachmentsModal(true)}
                  className="shrink-0"
                >
                  Anexos
                </KanbanCardActionButton>
                {materialsEnabled ? (
                  <KanbanCardActionButton
                    icon={<Package className="w-4 h-4" />}
                    active={cardMaterials.length > 0}
                    onClick={() => setShowMaterialsModal(true)}
                    className="shrink-0"
                  >
                    Materiais
                  </KanbanCardActionButton>
                ) : null}
                {showCostButton ? (
                  <KanbanCardActionButton
                    active={showCostModal}
                    onClick={() => setShowCostModal(true)}
                    className="shrink-0 min-w-[2.75rem] justify-center"
                    title="Custos"
                  >
                    $
                  </KanbanCardActionButton>
                ) : null}
              </div>

              {hasLabels ? (
                <div className="flex flex-col">
                  <label className={kanbanLabel}>Etiquetas</label>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <KanbanLabelChips
                      labels={labels}
                      labelPresets={labelPresets}
                      onClick={() => {
                        setLabelsModalHeader({ title: 'Etiquetas', showBack: false });
                        setOpenMenu('labels');
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setLabelsModalHeader({ title: 'Etiquetas', showBack: false });
                        setOpenMenu('labels');
                      }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-500 transition-colors hover:border-gray-400 hover:text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:hover:border-gray-500 dark:hover:text-gray-300"
                      title="Adicionar etiqueta"
                      aria-label="Adicionar etiqueta"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : null}

            <div className="space-y-4">
              {/* Membros */}
              <div className="flex flex-col">
                <label className={kanbanLabel}>Membros</label>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  {members.map((member) => (
                    <KanbanMemberChip
                      key={member.userId}
                      userId={member.userId}
                      name={member.name}
                      profilePhotoUrl={member.profilePhotoUrl}
                      avatarColor={member.avatarColor}
                      isHovering={hoveringMemberId === member.userId}
                      onHover={(hovering) =>
                        setHoveringMemberId(hovering ? member.userId : null)
                      }
                      onRemove={() => removeMember(member.userId)}
                    />
                  ))}
                  {pickerCurrentUser &&
                    !members.some((m) => m.userId === pickerCurrentUser.id) && (
                      <button
                        type="button"
                        onClick={() => assignMember(pickerCurrentUser)}
                        disabled={saving}
                        className="h-10 rounded-full border-2 border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40 shrink-0"
                        title="Atribuir card a mim"
                      >
                        Atribuir a mim
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setShowMemberPicker(true)}
                    className="w-10 h-10 rounded-full border-2 border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 flex items-center justify-center text-gray-500 hover:border-gray-400 dark:hover:border-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors shrink-0"
                    title="Adicionar membro"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {(hasDates || card?.updatedAt) && (
                <div className="flex flex-wrap items-end gap-4">
                  {hasDates && (
                    <div className="flex flex-col w-full max-w-full min-w-0 sm:w-fit sm:max-w-full shrink-0">
                      <label className={kanbanLabel}>Data entrega</label>
                      <button
                        type="button"
                        onClick={() => setOpenMenu('dates')}
                        className={clsx(
                          kanbanInput,
                          'mt-2 w-full sm:!w-auto h-10 box-border inline-flex items-center justify-start px-3 cursor-pointer hover:border-gray-400 dark:hover:border-gray-500',
                          hasDates ? 'whitespace-nowrap' : 'text-gray-400 dark:text-gray-500',
                        )}
                      >
                        <span className="text-sm text-gray-800 dark:text-gray-200">
                          {hasDates
                            ? formatKanbanDateRange(startDate, endDate)
                            : 'Definir datas'}
                        </span>
                      </button>
                    </div>
                  )}

                  {isDetail && card?.updatedAt && (
                    <div className="flex flex-col w-fit max-w-full shrink-0">
                      <label className={kanbanLabel}>Última Atualização</label>
                      <div
                        className={clsx(
                          kanbanInput,
                          'mt-2 !w-auto min-w-[9.5rem] h-10 box-border inline-flex items-center justify-center px-3 bg-gray-100 dark:bg-gray-700/70 border-gray-300 dark:border-gray-600 cursor-default pointer-events-none whitespace-nowrap',
                        )}
                      >
                        <span className="text-sm text-gray-600 dark:text-gray-300 tabular-nums">
                          {formatRelativeTimeLong(card.updatedAt)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div ref={descriptionSectionRef}>
              <div className="flex items-center justify-between gap-2 mb-2">
                <label className={clsx(kanbanLabel, 'mb-0')}>Descrição</label>
                {isDetail && !isEditingDescription ? (
                  <button
                    type="button"
                    onClick={startDescriptionEdit}
                    className="p-1.5 rounded-md text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                    aria-label="Editar descrição"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                ) : null}
              </div>
              {isDetail && !isEditingDescription ? (
                description.trim() ? (
                  <LicitacaoCommentFormatted
                    text={description}
                    className="text-sm text-gray-800 dark:text-gray-200"
                  />
                ) : (
                  <p className="text-sm italic text-gray-400 dark:text-gray-500">
                    Sem descrição. Clique no lápis para adicionar.
                  </p>
                )
              ) : (
                <>
                  <LicitacaoCommentEditor
                    value={description}
                    onChange={setDescription}
                    disabled={saving}
                    placeholder="Detalhes, links, observações..."
                    toolbar
                    onUploadImage={uploadDescriptionImage}
                  />
                  {isDetail && isEditingDescription ? (
                    <div className="flex items-center justify-end gap-2 mt-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={cancelDescriptionEdit}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="error"
                        loading={saving}
                        onClick={saveDescription}
                      >
                        Salvar
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {isDetail && hasAttachments ? (
              <div ref={attachmentsSectionRef}>
                <KanbanCardAttachmentsInline
                  attachments={attachmentsList}
                  draftFiles={draftFiles}
                  draftLinks={draftLinks}
                  currentUserId={currentUserId}
                  canDeleteAttachments={canDeleteAttachments}
                  onDraftFilesChange={setDraftFiles}
                  onDraftLinksChange={setDraftLinks}
                  onUpdated={syncDetailFromApi}
                  onAddClick={() => setShowAttachmentsModal(true)}
                />
              </div>
            ) : null}

            {materialsEnabled && cardMaterials.length > 0 ? (
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/30 p-4 flex flex-col gap-3 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-red-600" />
                    <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      Materiais
                    </h4>
                    <span className="text-xs text-gray-500 dark:text-gray-400">
                      {cardMaterials.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowMaterialsView(true)}
                    title="Abrir"
                    aria-label="Abrir lista de materiais"
                    className="rounded p-0.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                  >
                    <Maximize2 className="h-3 w-3" />
                  </button>
                </div>
                <div className="max-h-72 overflow-auto rounded-md border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 bg-gray-50 text-xs uppercase text-gray-500 dark:bg-gray-900 dark:text-gray-400">
                      <tr>
                        <th className="px-3 py-2 text-center font-medium">Código</th>
                        <th className="px-3 py-2 text-left font-medium">Nome</th>
                        <th className="px-3 py-2 text-center font-medium">Un.</th>
                        <th className="px-3 py-2 text-center font-medium">Qtd.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                      {cardMaterials.map((m) => (
                        <tr key={m.id}>
                          <td className="whitespace-nowrap px-3 py-2 text-center text-gray-600 dark:text-gray-300">
                            {m.code || '—'}
                          </td>
                          <td className="px-3 py-2 text-gray-900 dark:text-gray-100">{m.name}</td>
                          <td className="whitespace-nowrap px-3 py-2 text-center text-gray-600 dark:text-gray-300">
                            {m.unit}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-center font-medium text-gray-900 dark:text-gray-100">
                            {Number(m.quantity ?? 1).toLocaleString('pt-BR')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {showChecklistPanel && (
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-900/30 p-4 flex flex-col gap-3 min-w-0">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <ListChecks className="w-4 h-4 text-red-600" />
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Tarefas</h4>
                  {taskTotal > 0 ? (
                    <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums whitespace-nowrap">
                      {taskCountLabel} · {progress}%
                    </span>
                  ) : checklistLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400" />
                  ) : null}
                </div>
                {((isDetail && checklist.some((t) => t.isDone)) ||
                  (isCreate && draftTasks.some((t) => t.isDone))) && (
                  <button
                    type="button"
                    onClick={() => setHideDone((v) => !v)}
                    className="text-xs text-red-600 hover:text-red-700 dark:text-red-400"
                  >
                    {hideDone ? 'Mostrar concluídas' : 'Ocultar concluídas'}
                  </button>
                )}
              </div>

              {(taskTotal > 0 || checklistLoading) && (
                <div className="relative h-px w-full overflow-hidden rounded-full bg-gray-200/80 dark:bg-gray-700/80">
                  <div
                    className="absolute inset-y-0 left-0 bg-red-600 transition-[width] duration-200"
                    style={{ width: `${checklistLoading && taskTotal === 0 ? 0 : progress}%` }}
                  />
                </div>
              )}

              {checklistLoading ? (
                <ul className="space-y-1 -mx-0.5 px-0.5" aria-busy="true" aria-label="Carregando tarefas">
                  {Array.from({ length: checklistSkeletonCount }, (_, i) => (
                    <li
                      key={`checklist-skeleton-${i}`}
                      className="flex items-center gap-2 rounded-lg px-2 py-1.5"
                    >
                      <div className="h-5 w-5 shrink-0 rounded border-2 border-gray-200 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 animate-pulse" />
                      <div
                        className="h-3.5 flex-1 rounded bg-gray-200/80 dark:bg-gray-700/80 animate-pulse"
                        style={{ maxWidth: `${60 + ((i * 17) % 30)}%` }}
                      />
                    </li>
                  ))}
                </ul>
              ) : (isCreate ? visibleDraftTasks.length > 0 : visibleTasks.length > 0) ? (
                <ul className="space-y-1 -mx-0.5 px-0.5">
                  {isCreate
                    ? visibleDraftTasks.map((task) => {
                        const draftTitleClass = clsx(
                          'flex-1 min-w-0 text-sm text-gray-800 dark:text-gray-200 leading-5 break-words',
                          task.isDone && 'line-through text-gray-400',
                        );
                        const isEditingDraft = editingDraftTaskId === task.id;
                        return (
                        <li
                          key={task.id}
                          className="group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white dark:hover:bg-gray-800 transition-colors"
                        >
                          <CheckboxIndicator
                            checked={task.isDone}
                            onChange={() => toggleDraftTask(task.id)}
                            asButton
                            className="shrink-0"
                          />
                          {isEditingDraft ? (
                            <input
                              type="text"
                              defaultValue={task.title}
                              autoFocus
                              onBlur={(e) => renameDraftTask(task.id, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  renameDraftTask(task.id, e.currentTarget.value);
                                }
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditingDraftTaskId(null);
                                }
                              }}
                              className={clsx(
                                draftTitleClass,
                                'h-5 bg-transparent border-0 p-0 shadow-none outline-none ring-0',
                                'focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0',
                              )}
                              aria-label="Editar tarefa"
                            />
                          ) : (
                            <span
                              role="button"
                              tabIndex={0}
                              onClick={() => setEditingDraftTaskId(task.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setEditingDraftTaskId(task.id);
                                }
                              }}
                              className={clsx(draftTitleClass, 'cursor-text')}
                            >
                              {task.title}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteDraftTask(task.id)}
                            className="p-1.5 rounded-md text-gray-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                            title="Excluir tarefa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                        );
                      })
                    : visibleTasks.map((item) => (
                        <KanbanChecklistTaskRow
                          key={item.id}
                          item={item}
                          cardMembers={members}
                          currentUser={
                            currentUser
                              ? {
                                  userId: currentUser.id,
                                  name: currentUser.name,
                                  profilePhotoUrl: currentUser.profilePhotoUrl ?? null,
                                  avatarColor: '',
                                }
                              : null
                          }
                          isDeleting={deletingTaskId === item.id}
                          onToggle={() => void toggleTask(item.id)}
                          onDelete={() => handleDeleteTask(item.id)}
                          onUpdated={syncChecklistFromApi}
                          onLocalPatch={
                            isOptimisticKanbanChecklistItemId(item.id)
                              ? (partial) => patchLocalChecklistItem(item.id, partial)
                              : undefined
                          }
                        />
                      ))}
                </ul>
              ) : null}

              <div className="flex flex-col gap-3 shrink-0">
                {(isCreate
                  ? visibleDraftTasks.length > 0
                  : visibleTasks.length > 0 || checklistLoading) && (
                  <div className="h-px bg-gray-200/80 dark:bg-gray-700/80" />
                )}
                <div className="flex items-center gap-2">
                  <input
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddTask()}
                    placeholder="Adicionar tarefa..."
                    className={clsx(kanbanInput, 'flex-1 min-w-0 text-sm')}
                  />
                  <button
                    type="button"
                    onClick={handleAddTask}
                    disabled={!newTask.trim()}
                    title="Adicionar tarefa"
                    className="w-9 h-9 shrink-0 rounded-lg bg-red-600 hover:bg-red-700 flex items-center justify-center text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Plus className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </div>
            )}

            </div>
          </div>

          {isDetail && (
          <div
            className="flex w-full min-h-0 flex-1 flex-col overflow-hidden border-t border-gray-200 pt-5 dark:border-gray-700 lg:w-[360px] lg:shrink-0 lg:flex-none lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0"
            style={
              commentsPanelHeight != null
                ? { height: commentsPanelHeight, maxHeight: commentsPanelHeight }
                : undefined
            }
          >
            <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                Comentários e atividade
              </h4>
              <button
                type="button"
                onClick={() => setShowActivityDetails((v) => !v)}
                className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {showActivityDetails ? 'Ocultar detalhes' : 'Mostrar detalhes'}
              </button>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div
                  ref={commentsScrollRef}
                  className="mb-3 min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
                >
                  {timeline.length === 0 ? (
                    <p className="flex min-h-[8rem] items-center justify-center px-2 text-center text-sm text-gray-400">
                      Nenhuma atividade ainda.
                    </p>
                  ) : (
                    <div className="space-y-4 pb-2">
                    {timeline.map((item) => {
                      if (item.kind === 'activity') {
                        if (!showActivityDetails) return null;
                        const ActivityIcon =
                          item.icon === 'attachment' ? Paperclip : Sparkles;
                        return (
                          <div
                            key={item.id}
                            className="flex items-start gap-2.5 rounded-lg px-1.5 py-1.5"
                          >
                            {item.actorUser ? (
                              <KanbanUserAvatar
                                name={item.actorUser.name}
                                profilePhotoUrl={item.actorUser.profilePhotoUrl}
                                colorKey={item.actorUser.id}
                                colorClass={item.actorUser.avatarColor}
                                size="sm"
                                className="!h-8 !w-8 shrink-0"
                              />
                            ) : (
                              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                                <ActivityIcon className="h-3.5 w-3.5" />
                              </span>
                            )}
                            <div className="min-w-0 flex-1 pt-1">
                              <p className="text-sm leading-snug text-gray-600 break-words dark:text-gray-300">
                                {item.actor ? (
                                  <span className="font-semibold text-gray-900 dark:text-gray-100">
                                    {item.actor}{' '}
                                  </span>
                                ) : null}
                                {item.text}
                              </p>
                              <span className="mt-0.5 block text-[10px] leading-none text-gray-400">
                                {formatRelativeTime(item.createdAt)}
                              </span>
                            </div>
                          </div>
                        );
                      }

                      const comment = item.comment;
                      const canDeleteComment = currentUserId === comment.author.id;
                      const commentTimeLabel = formatRelativeTime(comment.createdAt);
                      return (
                      <div
                        key={comment.id}
                        className="group/comment flex items-start gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/40"
                      >
                        <KanbanUserAvatar
                          name={comment.author.name}
                          profilePhotoUrl={comment.author.profilePhotoUrl}
                          colorKey={comment.author.id}
                          colorClass={comment.author.avatarColor}
                          size="sm"
                          className="!h-8 !w-8 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate text-sm font-medium leading-tight text-gray-900 dark:text-gray-100">
                              {comment.author.name}
                            </span>
                            <div className="relative flex h-6 min-w-[3.25rem] shrink-0 items-center justify-end">
                              <span
                                className={clsx(
                                  'text-[10px] leading-none whitespace-nowrap text-gray-400 transition-opacity duration-150',
                                  canDeleteComment &&
                                    'group-hover/comment:invisible group-hover/comment:opacity-0',
                                )}
                              >
                                {commentTimeLabel}
                              </span>
                              {canDeleteComment && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!card) return;
                                    try {
                                      await deleteKanbanComment(comment.id);
                                      const next = normalizeKanbanCardDetail({
                                        ...card,
                                        comments: Math.max(0, card.comments - 1),
                                        commentsList: card.commentsList.filter(
                                          (c) => c.id !== comment.id,
                                        ),
                                      });
                                      applyCardDetail(next);
                                      onBoardCardSync?.(
                                        kanbanDetailToBoardCard(next),
                                        columnId,
                                      );
                                    } catch {
                                      toast.error('Erro ao excluir comentário');
                                    }
                                  }}
                                  className="absolute inset-0 flex items-center justify-end rounded-md text-gray-400 opacity-0 invisible transition-all duration-150 hover:text-red-600 group-hover/comment:visible group-hover/comment:opacity-100"
                                  title="Excluir comentário"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 text-sm leading-snug text-gray-600 break-words whitespace-pre-wrap dark:text-gray-300">
                            <KanbanCommentText content={comment.content} names={mentionNames} />
                          </p>
                        </div>
                      </div>
                    );
                    })}
                    </div>
                  )}
                </div>
                <div className="shrink-0 border-t border-gray-100 pt-3 dark:border-gray-800">
                  <KanbanMentionTextarea
                    value={commentText}
                    onChange={setCommentText}
                    onPick={(u) => mentionPickedRef.current.set(u.id, u.name)}
                    users={mentionUsers}
                    placeholder="Escrever um comentário... (@ para marcar alguém)"
                    rows={2}
                    className="mb-2"
                    onSubmitShortcut={handlePostComment}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={handlePostComment}
                    loading={postingComment}
                    disabled={!commentText.trim()}
                  >
                    Comentar
                  </Button>
                </div>

            </div>
          </div>
          )}
        </div>
      )}
    </Modal>
    {subModals}
    </>
  );
}
