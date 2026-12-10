import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ScrollView,
  TextInput,
  Modal,
  Image,
  ActivityIndicator,
  Dimensions,
  Platform,
  type ListRenderItemInfo,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  Check,
  Columns3,
  MoreHorizontal,
  Package,
  Plus,
  Tag,
  MessageSquare,
  Paperclip,
  ListChecks,
  Calendar,
  LayoutGrid,
  Search,
  X,
} from 'lucide-react-native';
import Svg, { Circle, Defs, LinearGradient as SvgLinearGradient, Rect, Stop } from 'react-native-svg';
import Toast from 'react-native-toast-message';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AppHeader, { HeaderIconButton } from '../../components/AppHeader';
import KanbanSheet from '../../components/KanbanSheet';
import {
  ArchivedCardsModal,
  ColumnEditModal,
  LabelSettingsModal,
  labelTextColor,
} from '../../components/KanbanBoardModals';
import { MemberAvatar } from '../../components/KanbanMemberUi';
import KanbanPresenceBar, { firstName, presenceActionLabel } from '../../components/KanbanPresenceBar';
import { useKanbanCollab, type KanbanPresence } from '../../lib/kanbanCollab';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { resolveKanbanDefaultBoard } from '../../lib/kanbanDefaultBoard';
import { coverHex, normalizeCoverSize } from '../../lib/kanbanCover';
import {
  createKanbanCard,
  createKanbanColumn,
  fetchKanbanBoard,
  fetchKanbanBoards,
  updateKanbanCard,
  type KanbanBoard,
  type KanbanCard,
  type KanbanBoardSummary,
  type KanbanColumn,
  type Priority,
} from '../../services/kanban';
import { resolveMediaUrl } from '../../utils/resolveMediaUrl';
import type { RootStackParamList } from '../../../App';

const COL_WIDTH = Math.min(300, Dimensions.get('window').width * 0.78);
/** Mesmo espaço entre colunas, nas laterais e embaixo. */
const BOARD_GAP = 12;
/** Altura do fade inferior (≈ 3.25rem do web). */
const COLUMN_BOTTOM_FADE_H = 52;
/** Verde de conclusão (mesmo do web). */
const COMPLETE_GREEN = '#61BD4F';
/** Quadros grandes (centenas de cards) só sobrevivem no device se a lista for virtualizada. */
const CARDS_INITIAL_RENDER = 6;
const COLUMNS_INITIAL_RENDER = 2;

function cardKeyExtractor(card: KanbanCard) {
  return card.id;
}

function columnKeyExtractor(column: KanbanColumn) {
  return column.id;
}

const COLUMN_COLORS = [
  '#6B7280',
  '#14B8A6',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#F59E0B',
  '#EF4444',
  '#10B981',
];

const PRIORITY_CONFIG: Record<
  Priority,
  { label: string; bars: number; barColor: string }
> = {
  low: { label: 'Baixa', bars: 1, barColor: '#10b981' },
  medium: { label: 'Média', bars: 2, barColor: '#f59e0b' },
  high: { label: 'Alta', bars: 3, barColor: '#f97316' },
  critical: { label: 'Urgente', bars: 4, barColor: '#ef4444' },
};

function formatCardEndDate(end: string | null | undefined): string {
  if (!end) return '';
  const datePart = end.includes('T') ? end.slice(0, 10) : end.slice(0, 10);
  const d = new Date(`${datePart}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const monthSlug = d
    .toLocaleDateString('pt-BR', { month: 'short' })
    .replace(/\./g, '')
    .trim();
  const month = monthSlug.charAt(0).toUpperCase() + monthSlug.slice(1);
  return `${month} ${d.getDate()}, ${d.getFullYear()}`;
}

function parseHexColor(color: string): { r: number; g: number; b: number } | null {
  const raw = color.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(raw)) return null;
  const hex = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  const n = parseInt(hex, 16);
  if (Number.isNaN(n)) return null;
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function mixChannel(accent: number, base: number, weight: number) {
  return Math.round(accent * weight + base * (1 - weight));
}

function toHex(r: number, g: number, b: number) {
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

/** Fundo da coluna = tint da bolinha, meio transparente (a cor deixa o fundo da tela aparecer, como no web). */
function getKanbanColumnBg(color: string | null | undefined, isDark: boolean): string {
  const accent = parseHexColor(color || '#6B7280') || { r: 107, g: 114, b: 128 };
  return `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${isDark ? 0.22 : 0.16})`;
}

/**
 * Cor opaca equivalente ao fundo da coluna sobre o fundo da tela: usada só no esmaecido de baixo,
 * que precisa esconder o fim dos cards (um fundo translúcido não esconderia nada).
 */
function getKanbanColumnFadeColor(color: string | null | undefined, isDark: boolean): string {
  const accent = parseHexColor(color || '#6B7280') || { r: 107, g: 114, b: 128 };
  const base = isDark ? { r: 17, g: 24, b: 39 } : { r: 244, g: 246, b: 248 };
  const w = isDark ? 0.22 : 0.16;
  return toHex(
    mixChannel(accent.r, base.r, w),
    mixChannel(accent.g, base.g, w),
    mixChannel(accent.b, base.b, w),
  );
}

/**
 * Equivalente mobile da máscara do web:
 * mask-image: linear-gradient(to bottom, black 0%, black calc(100%-3.25rem), transparent 100%)
 * Overlay suave da cor da coluna (sem faixas / sem BlurView).
 */
function ColumnBottomFade({
  color,
  fadeId,
}: {
  color: string;
  fadeId: string;
}) {
  const [width, setWidth] = useState(Math.max(1, COL_WIDTH - 20));

  return (
    <View
      pointerEvents="none"
      style={stylesLocal.colFade}
      onLayout={(e) => {
        const w = Math.round(e.nativeEvent.layout.width);
        if (w > 0) setWidth(w);
      }}
    >
      <Svg width={width} height={COLUMN_BOTTOM_FADE_H}>
        <Defs>
          <SvgLinearGradient id={fadeId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="1" stopColor={color} stopOpacity={1} />
          </SvgLinearGradient>
        </Defs>
        <Rect
          x={0}
          y={0}
          width={width}
          height={COLUMN_BOTTOM_FADE_H}
          fill={`url(#${fadeId})`}
        />
      </Svg>
    </View>
  );
}

function PriorityBars({
  priority,
  mutedColor,
}: {
  priority: Priority;
  mutedColor: string;
}) {
  const cfg = PRIORITY_CONFIG[priority];
  return (
    <View style={stylesLocal.priorityBars}>
      {[1, 2, 3, 4].map((i) => (
        <View
          key={i}
          style={[
            stylesLocal.priorityBar,
            {
              height: 6 + i * 2,
              backgroundColor: i <= cfg.bars ? cfg.barColor : mutedColor,
            },
          ]}
        />
      ))}
    </View>
  );
}

function ProgressRing({
  value,
  textColor,
}: {
  value: number;
  textColor: string;
}) {
  const size = 22;
  const stroke = 3;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, value));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <View style={stylesLocal.progressWrap}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#FEE2E2"
          strokeWidth={stroke}
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#DC2626"
          strokeWidth={stroke}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </Svg>
      <Text style={[stylesLocal.progressPct, { color: textColor }]}>{clamped}%</Text>
    </View>
  );
}

function BoardCardBase({
  card,
  styles,
  colors,
  isDark,
  readOnly,
  onPress,
  onToggleComplete,
  presence,
}: {
  card: KanbanCard;
  styles: ReturnType<typeof getStyles>;
  colors: any;
  isDark: boolean;
  readOnly: boolean;
  onPress: (card: KanbanCard) => void;
  onToggleComplete: (card: KanbanCard) => void;
  /** Outras pessoas com este cartão aberto ou sendo movido agora. */
  presence?: KanbanPresence[];
}) {
  const suppressOpenRef = useRef(false);
  const labels = Array.isArray(card.labels) ? card.labels : [];
  const dateLabel = formatCardEndDate(card.endDate);
  const hasTasks = Boolean(card.checklistEnabled) && card.totalTasks > 0;
  const hasDate = Boolean(dateLabel);
  const description = card.description?.trim() || '';
  const priority = card.priority || 'medium';
  const priorityCfg = PRIORITY_CONFIG[priority] || PRIORITY_CONFIG.medium;
  const mutedBar = isDark ? '#4b5563' : '#d1d5db';
  const coverImageUri = resolveMediaUrl(card.coverThumbUrl);
  const coverIsFullSize = normalizeCoverSize(card.coverSize) === 'FULL';
  const fullCover = (!!coverImageUri || !!coverHex(card.coverColor)) && coverIsFullSize;
  const divider = fullCover ? 'rgba(255,255,255,0.35)' : isDark ? 'rgba(75,85,99,0.75)' : '#f3f4f6';
  const metaColor = fullCover ? 'rgba(255,255,255,0.92)' : isDark ? '#d1d5db' : '#4b5563';
  const softColor = fullCover ? 'rgba(255,255,255,0.92)' : isDark ? '#9ca3af' : '#6b7280';
  const isCompleted = Boolean(card.completedAt);
  const coverColorHex = coverImageUri ? null : coverHex(card.coverColor);
  const coverFull = fullCover;
  const coverStrip = !!coverColorHex && !coverFull;
  const photoStrip = !!coverImageUri && !coverIsFullSize;
  const photoFull = !!coverImageUri && coverIsFullSize;
  const titleColor = coverFull
    ? '#ffffff'
    : isCompleted
      ? isDark
        ? '#9ca3af'
        : '#6b7280'
      : colors.text;

  // A capa avança sobre a borda do cartão, senão sobra uma bordinha em volta dela. Com alguém no
  // cartão a borda colorida de presença continua aparecendo.
  const edge = presence && presence.length > 0 ? 0 : StyleSheet.hairlineWidth * 2;
  const coverTop = {
    marginHorizontal: -(14 + edge),
    marginTop: -(14 + edge),
    marginBottom: 10,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  };
  const coverFill = { position: 'absolute' as const, top: -edge, left: -edge, right: -edge, bottom: -edge, borderRadius: 16 };

  return (
    <TouchableOpacity
      style={[
        styles.card,
        coverFull && coverColorHex ? { backgroundColor: coverColorHex, borderColor: coverColorHex } : null,
        photoFull ? { minHeight: 170 } : null,
        presence && presence.length > 0 ? { borderColor: presence[0].color, borderWidth: 2 } : null,
      ]}
      onPress={() => {
        if (suppressOpenRef.current) {
          suppressOpenRef.current = false;
          return;
        }
        onPress(card);
      }}
      activeOpacity={0.82}
    >
      {photoStrip ? (
        <Image
          source={{ uri: coverImageUri }}
          style={[{ height: 130 }, coverTop]}
          resizeMode="cover"
        />
      ) : null}
      {photoFull ? (
        <>
          <Image
            source={{ uri: coverImageUri }}
            style={coverFill}
            resizeMode="cover"
          />
          {/* Escurece a foto para o título continuar legível. */}
          <View style={[coverFill, { backgroundColor: 'rgba(0,0,0,0.5)' }]} />
        </>
      ) : null}
      {coverStrip ? (
        <View style={[{ height: 34, backgroundColor: coverColorHex ?? undefined }, coverTop]} />
      ) : null}
      {presence && presence.length > 0 ? (
        <View style={[styles.presenceTag, { backgroundColor: presence[0].color }]}>
          <Text style={styles.presenceTagText} numberOfLines={1}>
            {firstName(presence[0].name)} {presenceActionLabel(presence[0].state)}
            {presence.length > 1 ? ` +${presence.length - 1}` : ''}
          </Text>
        </View>
      ) : null}

      {labels.length > 0 ? (
        <View style={styles.labels}>
          {labels.slice(0, 5).map((l, i) => (
            <View
              key={`${l.color}-${i}`}
              style={[styles.labelChip, { backgroundColor: l.color || colors.primary }]}
            >
              <Text
                style={[styles.labelChipText, { color: labelTextColor(l.color || '#6B7280') }]}
                numberOfLines={1}
              >
                {l.text?.trim() || 'Sem nome'}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.titleRow}>
        <TouchableOpacity
          style={[
            styles.completeBall,
            isCompleted
              ? styles.completeBallDone
              : { borderColor: isDark ? '#6b7280' : '#9ca3af' },
          ]}
          onPress={() => {
            if (readOnly) return;
            suppressOpenRef.current = true;
            onToggleComplete(card);
          }}
          disabled={readOnly}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={
            isCompleted ? 'Marcar como pendente' : 'Marcar como concluído'
          }
          activeOpacity={readOnly ? 1 : 0.7}
        >
          {isCompleted ? <Check size={12} color="#fff" strokeWidth={3.5} /> : null}
        </TouchableOpacity>
        <Text style={[styles.cardTitle, { color: titleColor }]} numberOfLines={3}>
          {card.title?.trim() ? card.title : 'Sem título'}
        </Text>
      </View>

      {description && !coverFull ? (
        <Text style={styles.cardDescription} numberOfLines={2}>
          {description}
        </Text>
      ) : null}

      {/* Foto inteira: etiquetas e título no topo; dados e rodapé encostados embaixo. */}
      {photoFull ? <View style={{ flexGrow: 1 }} /> : null}

      <View style={styles.metaRow}>
        <View style={styles.metaLeft}>
          {hasDate ? (
            <View style={styles.metaItem}>
              <Calendar size={13} color={metaColor} strokeWidth={2.2} />
              <Text style={[styles.metaText, { color: metaColor }]} numberOfLines={1}>
                {dateLabel}
              </Text>
            </View>
          ) : null}

          {hasDate && hasTasks ? <View style={[styles.metaDivider, { backgroundColor: mutedBar }]} /> : null}

          {hasTasks ? (
            <>
              <View style={styles.metaItem}>
                <Paperclip size={13} color={metaColor} strokeWidth={2.2} />
                <Text style={[styles.metaText, { color: metaColor }]}>{card.attachments ?? 0}</Text>
              </View>
              {(card.materials ?? 0) > 0 ? (
                <View style={styles.metaItem}>
                  <Package size={13} color={metaColor} strokeWidth={2.2} />
                  <Text style={[styles.metaText, { color: metaColor }]}>{card.materials}</Text>
                </View>
              ) : null}
              <View style={styles.metaItem}>
                <MessageSquare size={13} color={metaColor} strokeWidth={2.2} />
                <Text style={[styles.metaText, { color: metaColor }]}>{card.comments ?? 0}</Text>
              </View>
            </>
          ) : null}
        </View>

        <View style={styles.priorityWrap}>
          <PriorityBars priority={priority} mutedColor={mutedBar} />
          <Text style={[styles.priorityLabel, { color: metaColor }]}>{priorityCfg.label}</Text>
        </View>
      </View>

      <View style={[styles.cardFooter, { borderTopColor: divider }]}>
        {hasTasks ? (
          <>
            <ProgressRing value={card.progress ?? 0} textColor={metaColor} />
            <View style={styles.tasksCenter}>
              <ListChecks size={14} color={softColor} strokeWidth={2.2} />
              <Text style={[styles.tasksText, { color: softColor }]}>
                {card.completedTasks}/{card.totalTasks} Tasks
              </Text>
            </View>
          </>
        ) : (
          <View style={styles.footerCounts}>
            <View style={styles.metaItem}>
              <Paperclip size={13} color={metaColor} strokeWidth={2.2} />
              <Text style={[styles.metaText, { color: metaColor }]}>{card.attachments ?? 0}</Text>
            </View>
            {(card.materials ?? 0) > 0 ? (
                <View style={styles.metaItem}>
                  <Package size={13} color={metaColor} strokeWidth={2.2} />
                  <Text style={[styles.metaText, { color: metaColor }]}>{card.materials}</Text>
                </View>
              ) : null}
            <View style={styles.metaItem}>
              <MessageSquare size={13} color={metaColor} strokeWidth={2.2} />
              <Text style={[styles.metaText, { color: metaColor }]}>{card.comments ?? 0}</Text>
            </View>
          </View>
        )}
        {(card.members ?? []).length > 0 ? (
          <View style={styles.footerAvatars}>
            {(card.members ?? []).slice(0, 3).map((m, idx) => (
              <View key={m.userId} style={{ marginLeft: idx === 0 ? 0 : -8 }}>
                <MemberAvatar
                  name={m.name}
                  photoUrl={m.profilePhotoUrl}
                  color={m.avatarColor}
                  size={24}
                  ring={isDark ? '#1f2937' : '#ffffff'}
                />
              </View>
            ))}
            {(card.members ?? []).length > 3 ? (
              <Text style={[styles.metaText, { color: metaColor, marginLeft: 4 }]}>
                +{(card.members ?? []).length - 3}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

const BoardCard = React.memo(BoardCardBase);

export default function KanbanBoardScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'KanbanBoard'>>();
  const paramKey = route.params?.departmentKey;
  const paramTitle = route.params?.title;
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [boardAreaH, setBoardAreaH] = useState(0);
  // A faixa de filtros fica dentro da área do quadro, em cima das colunas: a altura dela sai do espaço
  // das colunas, senão o fim de cada coluna é cortado.
  const [filterBarH, setFilterBarH] = useState(0);
  // Android: a barra de navegação (3 botões/gestos) fica por cima do app; o quadro termina acima dela.
  const safeInsets = useSafeAreaInsets();
  const menuBottomInset = safeInsets.bottom;
  const columnHeight = Math.max(0, boardAreaH - filterBarH - BOARD_GAP * 2);
  const styles = useMemo(
    () => getStyles(colors, isDark, columnHeight),
    [colors, isDark, columnHeight],
  );
  const queryClient = useQueryClient();

  const [departmentKey, setDepartmentKey] = useState<string | undefined>(paramKey);
  const [headerTitle, setHeaderTitle] = useState<string | undefined>(paramTitle);
  const [resolvingDefault, setResolvingDefault] = useState(!paramKey);

  const [addColId, setAddColId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [addColumnOpen, setAddColumnOpen] = useState(false);
  const [newColumnTitle, setNewColumnTitle] = useState('');
  const [newColumnColor, setNewColumnColor] = useState(COLUMN_COLORS[0]);
  const [savingColumn, setSavingColumn] = useState(false);
  const [columnEdit, setColumnEdit] = useState<KanbanColumn | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);

  useEffect(() => {
    if (paramKey) {
      setDepartmentKey(paramKey);
      if (paramTitle) setHeaderTitle(paramTitle);
      setResolvingDefault(false);
      return;
    }
    let cancelled = false;
    setResolvingDefault(true);
    void (async () => {
      try {
        const boards = await fetchKanbanBoards();
        const key = await resolveKanbanDefaultBoard(user?.id, boards);
        const name = boards.find((b) => b.departmentKey === key)?.department;
        if (!cancelled) {
          setDepartmentKey(key ?? undefined);
          if (name) setHeaderTitle(name);
          navigation.setParams({
            departmentKey: key ?? undefined,
            title: name || undefined,
          });
        }
      } catch {
        if (!cancelled) setDepartmentKey(undefined);
      } finally {
        if (!cancelled) setResolvingDefault(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [paramKey, paramTitle, user?.id, navigation]);

  const boardQuery = useQuery({
    queryKey: ['kanban-board', departmentKey ?? 'own'],
    queryFn: () => fetchKanbanBoard(departmentKey),
    enabled: !resolvingDefault,
    /** Quadro grande é caro de baixar: reaproveita o cache e atualiza no pull-to-refresh. */
    staleTime: 2 * 60 * 1000,
  });

  const board = boardQuery.data;

  // ── Tempo real: quem está no quadro, em qual cartão, e atualização quando outra pessoa altera algo ──
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleChangedByOther = useCallback(() => {
    if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    // Junta várias alterações seguidas numa atualização só.
    liveTimerRef.current = setTimeout(() => {
      liveTimerRef.current = null;
      void queryClient.invalidateQueries({ queryKey: ['kanban-board', departmentKey ?? 'own'] });
    }, 700);
  }, [queryClient, departmentKey]);
  useEffect(
    () => () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    },
    [],
  );
  const collab = useKanbanCollab({ boardId: board?.id, onChangedByOther: handleChangedByOther });

  // Pessoas (sem mim) em cada cartão. Reaproveita os mesmos arrays quando nada mudou.
  const presenceCacheRef = useRef<Record<string, { sig: string; users: KanbanPresence[] }>>({});
  const presenceByCard = useMemo(() => {
    const grouped: Record<string, KanbanPresence[]> = {};
    for (const u of collab.users) {
      if (u.userId === collab.selfId || !u.cardId || u.state === 'viewing') continue;
      (grouped[u.cardId] ??= []).push(u);
    }
    const next: Record<string, KanbanPresence[]> = {};
    const cache: Record<string, { sig: string; users: KanbanPresence[] }> = {};
    for (const [cardId, users] of Object.entries(grouped)) {
      const sig = users.map((u) => `${u.userId}:${u.state}`).join('|');
      const prev = presenceCacheRef.current[cardId];
      const stable = prev && prev.sig === sig ? prev.users : users;
      cache[cardId] = { sig, users: stable };
      next[cardId] = stable;
    }
    presenceCacheRef.current = cache;
    return next;
  }, [collab.users, collab.selfId]);

  /** Filtro por atribuição: 'all', 'mine', 'none' (sem ninguém) ou o id de uma pessoa. */
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const boardPeople = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const col of board?.columns ?? []) {
      for (const c of col.cards ?? []) {
        for (const m of c.members ?? []) {
          if (!map.has(m.userId)) map.set(m.userId, { id: m.userId, name: m.name });
        }
      }
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [board]);
  const visibleColumns = useMemo(() => {
    const cols = board?.columns ?? [];
    if (assigneeFilter === 'all') return cols;
    const wanted = assigneeFilter === 'mine' ? user?.id : assigneeFilter;
    return cols.map((col) => ({
      ...col,
      cards: (col.cards ?? []).filter((c) => {
        const ms = c.members ?? [];
        if (assigneeFilter === 'none') return ms.length === 0;
        return !!wanted && ms.some((m) => m.userId === wanted);
      }),
    }));
  }, [board, assigneeFilter, user?.id]);
  const readOnly = board?.canWrite === false;
  const displayTitle = board?.department || headerTitle;
  const boardQueryKey = useMemo(
    () => ['kanban-board', departmentKey ?? 'own'] as const,
    [departmentKey],
  );

  const openCard = useCallback(
    (card: KanbanCard) => {
      navigation.navigate('KanbanCard', {
        cardId: card.id,
        departmentKey: board?.departmentKey ?? departmentKey,
      });
    },
    [navigation, board?.departmentKey, departmentKey],
  );

  const boardsListQuery = useQuery({
    queryKey: ['kanban-boards'],
    queryFn: fetchKanbanBoards,
    enabled: searchOpen,
    staleTime: 5 * 60 * 1000,
  });

  const searchResults = useMemo(() => {
    const norm = (v: string | null | undefined) =>
      (v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = norm(searchText.trim());
    if (q.length < 2) {
      return { cards: [] as Array<{ card: KanbanCard; columnTitle: string }>, boards: [] as KanbanBoardSummary[], total: 0 };
    }
    const cards: Array<{ card: KanbanCard; columnTitle: string; inTitle: boolean }> = [];
    for (const col of board?.columns ?? []) {
      for (const card of col.cards ?? []) {
        const inTitle = norm(card.title).includes(q);
        if (inTitle || norm(card.description).includes(q)) {
          cards.push({ card, columnTitle: col.title, inTitle });
        }
      }
    }
    cards.sort((a, b) => Number(b.inTitle) - Number(a.inTitle));
    const boards = (boardsListQuery.data ?? [])
      .filter((b) => norm(b.department).includes(q) || norm(b.name).includes(q))
      .slice(0, 4);
    return { cards: cards.slice(0, 30), boards, total: cards.length };
  }, [searchText, board?.columns, boardsListQuery.data]);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchText('');
  }, []);

  const openAddCard = useCallback((columnId: string) => {
    setNewTitle('');
    setAddColId(columnId);
  }, []);

  const toggleCardComplete = useCallback(
    async (card: KanbanCard) => {
      if (readOnly) return;
      const boardQueryKey = ['kanban-board', departmentKey ?? 'own'] as const;
      const nextCompletedAt = card.completedAt ? null : new Date().toISOString();
      const previousCompletedAt = card.completedAt ?? null;

      const patchCompletedAt = (cardId: string, completedAt: string | null) => {
        queryClient.setQueryData<KanbanBoard>(boardQueryKey, (old) => {
          if (!old) return old;
          return {
            ...old,
            columns: (old.columns ?? []).map((col) => ({
              ...col,
              cards: (col.cards ?? []).map((c) =>
                c.id === cardId ? { ...c, completedAt } : c,
              ),
            })),
          };
        });
      };

      patchCompletedAt(card.id, nextCompletedAt);

      try {
        const updated = await updateKanbanCard(card.id, { completedAt: nextCompletedAt });
        patchCompletedAt(card.id, updated.completedAt ?? nextCompletedAt);
      } catch {
        patchCompletedAt(card.id, previousCompletedAt);
        Toast.show({ type: 'error', text1: 'Não foi possível atualizar o status do card' });
      }
    },
    [readOnly, departmentKey, queryClient],
  );

  const renderColumn = useCallback(
    ({ item }: ListRenderItemInfo<KanbanColumn>) => (
      <Column
        column={item}
        styles={styles}
        colors={colors}
        isDark={isDark}
        readOnly={readOnly}
        onOpenCard={openCard}
        onToggleComplete={toggleCardComplete}
        onAdd={openAddCard}
        onEdit={setColumnEdit}
        presenceByCard={presenceByCard}
      />
    ),
    [styles, colors, isDark, readOnly, openCard, toggleCardComplete, openAddCard, presenceByCard],
  );

  const addCard = async () => {
    const title = newTitle.trim();
    if (!title || !addColId) return;
    setSaving(true);
    try {
      await createKanbanCard({ columnId: addColId, title, insertAt: 'top' });
      setNewTitle('');
      setAddColId(null);
      await queryClient.invalidateQueries({
        queryKey: ['kanban-board', departmentKey ?? 'own'],
      });
      Toast.show({ type: 'success', text1: 'Card criado' });
    } catch (e: any) {
      Toast.show({ type: 'error', text1: e?.message || 'Falha ao criar' });
    } finally {
      setSaving(false);
    }
  };

  const addColumn = async () => {
    const title = newColumnTitle.trim();
    if (!title) {
      Toast.show({ type: 'error', text1: 'Informe o nome da coluna' });
      return;
    }
    setSavingColumn(true);
    try {
      await createKanbanColumn({
        title,
        color: newColumnColor,
        boardId: board?.id,
      });
      setNewColumnTitle('');
      setNewColumnColor(COLUMN_COLORS[0]);
      setAddColumnOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ['kanban-board', departmentKey ?? 'own'],
      });
      Toast.show({ type: 'success', text1: 'Coluna criada' });
    } catch (e: any) {
      Toast.show({ type: 'error', text1: e?.message || 'Falha ao criar coluna' });
    } finally {
      setSavingColumn(false);
    }
  };

  return (
    <View style={styles.safe}>
      <AppHeader
        showBack
        title={displayTitle}
        onBack={() => navigation.goBack()}
        rightAction={
          <View style={styles.headerBtns}>
            <HeaderIconButton
              onPress={() => setMenuOpen(true)}
              accessibilityLabel="Mais opções"
            >
              <MoreHorizontal size={22} color={colors.text} strokeWidth={2.1} />
            </HeaderIconButton>
          </View>
        }
      />

      <Modal
        visible={searchOpen}
        animationType="slide"
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : undefined}
        // Android: folha com cantos de 28 sobre fundo escurecido, como as outras janelas do app (no iPhone é o pageSheet).
        transparent={Platform.OS === 'android'}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={closeSearch}
      >
        <View style={Platform.OS === 'android' ? styles.searchBackdrop : { flex: 1 }}>
        <View
          style={[
            styles.safe,
            { paddingTop: Platform.OS === 'ios' ? 18 : 20 },
            Platform.OS === 'android' && [styles.searchSheetAndroid, { marginTop: safeInsets.top + 28 }],
          ]}
        >
          <View style={styles.searchBar}>
            <Search size={17} color={colors.textSecondary} />
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Pesquisar"
              placeholderTextColor={colors.textSecondary}
              autoFocus
              autoCorrect={false}
              clearButtonMode="while-editing"
              returnKeyType="search"
              style={styles.searchInput}
            />
            <TouchableOpacity onPress={closeSearch} hitSlop={10}>
              <Text style={styles.searchCancel}>Cancelar</Text>
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 40 + (Platform.OS === 'android' ? menuBottomInset : 0) }}>
            {searchText.trim().length < 2 ? (
              <Text style={styles.searchHint}>Digite ao menos 2 letras.</Text>
            ) : searchResults.cards.length === 0 && searchResults.boards.length === 0 ? (
              <Text style={styles.searchHint}>Nada encontrado.</Text>
            ) : null}
            {searchResults.cards.length > 0 ? <Text style={styles.searchSection}>Cartões</Text> : null}
            {searchResults.cards.map(({ card, columnTitle }) => {
              const hex = coverHex(card.coverColor);
              return (
                <TouchableOpacity
                  key={card.id}
                  style={styles.searchRow}
                  onPress={() => {
                    closeSearch();
                    openCard(card);
                  }}
                >
                  <View style={[styles.searchSwatch, { backgroundColor: hex ?? colors.border }]}>
                    <ListChecks size={14} color={hex ? '#fff' : colors.textSecondary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.searchTitle} numberOfLines={1}>{card.title?.trim() || 'Sem título'}</Text>
                    <Text style={styles.searchSub} numberOfLines={1}>{displayTitle}: {columnTitle}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
            {searchResults.total > searchResults.cards.length ? (
              <Text style={styles.searchHint}>e mais {searchResults.total - searchResults.cards.length} no quadro</Text>
            ) : null}
            {searchResults.boards.length > 0 ? <Text style={styles.searchSection}>Quadros</Text> : null}
            {searchResults.boards.map((b) => (
              <TouchableOpacity
                key={b.id}
                style={styles.searchRow}
                onPress={() => {
                  closeSearch();
                  navigation.push('KanbanBoard', { departmentKey: b.departmentKey, title: b.department });
                }}
              >
                <View style={[styles.searchSwatch, { backgroundColor: colors.primary }]}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>
                    {b.department.trim().slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <Text style={[styles.searchTitle, { flex: 1 }]} numberOfLines={1}>{b.department}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
        </View>
      </Modal>

      {(resolvingDefault || (boardQuery.isLoading && !board)) ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <View
          style={styles.boardArea}
          onLayout={(e) => setBoardAreaH(e.nativeEvent.layout.height)}
        >
          <View style={styles.filterBar} onLayout={(e) => setFilterBarH(e.nativeEvent.layout.height)}>
            <ScrollView
              horizontal
              style={{ flex: 1 }}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterBarContent}
              keyboardShouldPersistTaps="handled"
            >
              {[
                { id: 'all', label: 'Todos' },
                { id: 'mine', label: 'Meus cards' },
                { id: 'none', label: 'Sem atribuição' },
                ...boardPeople
                  .filter((p) => p.id !== user?.id)
                  .map((p) => ({ id: p.id, label: p.name.split(' ')[0] })),
              ].map((chip) => {
                const on = assigneeFilter === chip.id;
                return (
                  <TouchableOpacity
                    key={chip.id}
                    onPress={() => setAssigneeFilter(chip.id)}
                    activeOpacity={0.75}
                    style={[styles.filterChip, on && styles.filterChipOn]}
                  >
                    <Text style={[styles.filterChipText, on && styles.filterChipTextOn]} numberOfLines={1}>
                      {chip.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <KanbanPresenceBar users={collab.users} selfId={collab.selfId} />
          </View>
          <FlatList
            horizontal
            data={visibleColumns}
            keyExtractor={columnKeyExtractor}
            renderItem={renderColumn}
            style={styles.boardScroll}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.boardPad}
            initialNumToRender={COLUMNS_INITIAL_RENDER}
            maxToRenderPerBatch={COLUMNS_INITIAL_RENDER}
            updateCellsBatchingPeriod={60}
            windowSize={3}
            // O quadro só rola na horizontal; a rolagem vertical fica dentro de cada coluna.
            alwaysBounceVertical={false}
            directionalLockEnabled
            overScrollMode="never"
            ListFooterComponent={
              readOnly ? undefined : (
                <TouchableOpacity
                  style={styles.newColumnBtn}
                  onPress={() => {
                    setNewColumnTitle('');
                    setNewColumnColor(
                      COLUMN_COLORS[(board?.columns?.length ?? 0) % COLUMN_COLORS.length],
                    );
                    setAddColumnOpen(true);
                  }}
                  activeOpacity={0.75}
                >
                  <View style={styles.newColumnInner}>
                    <Plus size={22} color={colors.textSecondary} strokeWidth={2.4} />
                    <Text style={styles.newColumnText}>Nova coluna</Text>
                  </View>
                </TouchableOpacity>
              )
            }
          />
        </View>
      )}

      <KanbanSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={displayTitle || 'Quadro'}
        subtitle="Opções do quadro"
        leftHeader
      >
        <ScrollView
          bounces={false}
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: Dimensions.get('window').height * 0.6 }}
        >
        {[
          { key: 'search', label: 'Buscar cards e quadros', Icon: Search, run: () => setSearchOpen(true) },
          { key: 'archived', label: 'Cards arquivados', Icon: Archive, run: () => setArchivedOpen(true) },
          ...(readOnly
            ? []
            : [{ key: 'labels', label: 'Etiquetas do quadro', Icon: Tag, run: () => setLabelsOpen(true) }]),
          { key: 'boards', label: 'Trocar de quadro', Icon: LayoutGrid, run: () => navigation.navigate('KanbanBoards') },
        ].map(({ key, label, Icon, run }) => (
          <TouchableOpacity
            key={key}
            style={styles.menuRow}
            activeOpacity={0.7}
            onPress={() => {
              setMenuOpen(false);
              // Espera a folha do menu sair antes de abrir a próxima janela.
              setTimeout(run, 280);
            }}
          >
            <View style={styles.menuIcon}>
              <Icon size={18} color={colors.primary} strokeWidth={2.1} />
            </View>
            <Text style={styles.menuLabel}>{label}</Text>
          </TouchableOpacity>
        ))}
        </ScrollView>
      </KanbanSheet>

      <KanbanSheet
        visible={!!addColId}
        onClose={() => setAddColId(null)}
        title="Novo card"
        subtitle="Dê um título para começar"
        icon={Plus}
      >
        <TextInput
          value={newTitle}
          onChangeText={setNewTitle}
          placeholder="Título do card"
          placeholderTextColor={colors.textSecondary}
          style={styles.input}
          autoFocus
          onSubmitEditing={() => void addCard()}
        />
        <TouchableOpacity style={styles.primaryBtn} onPress={() => void addCard()} disabled={saving}>
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryBtnText}>Criar</Text>}
        </TouchableOpacity>
      </KanbanSheet>

      <KanbanSheet
        visible={addColumnOpen}
        onClose={() => setAddColumnOpen(false)}
        title="Nova coluna"
        subtitle="Escolha o nome e a cor"
        icon={Columns3}
      >
        <TextInput
          value={newColumnTitle}
          onChangeText={setNewColumnTitle}
          placeholder="Nome da coluna"
          placeholderTextColor={colors.textSecondary}
          style={styles.input}
          autoFocus
          onSubmitEditing={() => void addColumn()}
        />
        <Text style={styles.colorLabel}>Cor</Text>
        <View style={styles.colorRow}>
          {COLUMN_COLORS.map((c) => (
            <TouchableOpacity
              key={c}
              onPress={() => setNewColumnColor(c)}
              style={[
                styles.colorSwatch,
                { backgroundColor: c },
                newColumnColor === c && styles.colorSwatchActive,
              ]}
            />
          ))}
        </View>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => void addColumn()}
          disabled={savingColumn}
        >
          {savingColumn ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.primaryBtnText}>Criar coluna</Text>
          )}
        </TouchableOpacity>
      </KanbanSheet>

      <ColumnEditModal
        column={columnEdit}
        boardQueryKey={boardQueryKey}
        onClose={() => setColumnEdit(null)}
      />
      <ArchivedCardsModal
        visible={archivedOpen}
        departmentKey={departmentKey}
        canWrite={!readOnly}
        boardQueryKey={boardQueryKey}
        onClose={() => setArchivedOpen(false)}
        onOpenCard={(cardId) =>
          navigation.navigate('KanbanCard', {
            cardId,
            departmentKey: board?.departmentKey ?? departmentKey,
          })
        }
      />
      <LabelSettingsModal
        visible={labelsOpen}
        presets={board?.labelPresets ?? []}
        departmentKey={board?.departmentKey ?? departmentKey}
        boardQueryKey={boardQueryKey}
        onClose={() => setLabelsOpen(false)}
      />
    </View>
  );
}

function ColumnBase({
  column,
  styles,
  colors,
  isDark,
  readOnly,
  onOpenCard,
  onToggleComplete,
  onAdd,
  onEdit,
  presenceByCard,
}: {
  column: KanbanColumn;
  styles: ReturnType<typeof getStyles>;
  colors: any;
  isDark: boolean;
  readOnly: boolean;
  onOpenCard: (c: KanbanCard) => void;
  onToggleComplete: (c: KanbanCard) => void;
  onAdd: (columnId: string) => void;
  onEdit: (column: KanbanColumn) => void;
  presenceByCard?: Record<string, KanbanPresence[]>;
}) {
  const columnBg = getKanbanColumnBg(column.color, isDark);
  const columnFadeColor = getKanbanColumnFadeColor(column.color, isDark);
  const cards = Array.isArray(column.cards) ? column.cards : [];
  const [showBottomFade, setShowBottomFade] = useState(false);
  const scrollH = useRef(0);
  const contentH = useRef(0);
  const scrollY = useRef(0);

  const updateBottomFade = useCallback(() => {
    const canScroll = contentH.current > scrollH.current + 2;
    const atBottom = scrollY.current + scrollH.current >= contentH.current - 6;
    setShowBottomFade(canScroll && !atBottom);
  }, []);

  useEffect(() => {
    updateBottomFade();
  }, [cards.length, updateBottomFade]);

  const renderCard = useCallback(
    ({ item }: ListRenderItemInfo<KanbanCard>) => (
      <BoardCard
        card={item}
        styles={styles}
        colors={colors}
        isDark={isDark}
        readOnly={readOnly}
        onPress={onOpenCard}
        onToggleComplete={onToggleComplete}
        presence={presenceByCard?.[item.id]}
      />
    ),
    [styles, colors, isDark, readOnly, onOpenCard, onToggleComplete, presenceByCard],
  );

  return (
    <View style={[styles.column, { backgroundColor: columnBg }]}>
      <View style={styles.colHeader}>
        <View style={[styles.colDot, { backgroundColor: column.color || colors.primary }]} />
        <Text style={styles.colTitle} numberOfLines={1}>
          {column.title}
        </Text>
        <Text style={styles.colCount}>{cards.length}</Text>
        {!readOnly ? (
          <TouchableOpacity
            style={styles.colMenuBtn}
            onPress={() => onEdit(column)}
            hitSlop={8}
            accessibilityLabel="Editar coluna"
          >
            <MoreHorizontal size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.colScrollWrap}>
        <FlatList
          data={cards}
          keyExtractor={cardKeyExtractor}
          renderItem={renderCard}
          style={styles.colScroll}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.colScrollContent}
          initialNumToRender={CARDS_INITIAL_RENDER}
          maxToRenderPerBatch={CARDS_INITIAL_RENDER}
          updateCellsBatchingPeriod={60}
          windowSize={5}
          onLayout={(e) => {
            scrollH.current = e.nativeEvent.layout.height;
            updateBottomFade();
          }}
          onContentSizeChange={(_w, h) => {
            contentH.current = h;
            updateBottomFade();
          }}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
            updateBottomFade();
          }}
          scrollEventThrottle={16}
        />
        {showBottomFade ? (
          <ColumnBottomFade color={columnFadeColor} fadeId={`kanban-fade-${column.id}`} />
        ) : null}
      </View>

      {!readOnly ? (
        <TouchableOpacity
          style={styles.addCardBtn}
          onPress={() => onAdd(column.id)}
          activeOpacity={0.7}
        >
          <Plus size={16} color={colors.textSecondary} strokeWidth={2.4} />
          <Text style={styles.addCardText}>Adicionar card</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const Column = React.memo(ColumnBase);

const stylesLocal = StyleSheet.create({
  priorityBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: 14,
  },
  priorityBar: {
    width: 3,
    borderRadius: 2,
  },
  progressWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  progressPct: {
    minWidth: 34,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  colFade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: COLUMN_BOTTOM_FADE_H,
    overflow: 'hidden',
  },
});

function getStyles(colors: any, isDark: boolean, columnHeight: number) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.screenRoot },
    boardArea: {
      flex: 1,
    },
    filterBar: { paddingTop: 8, flexDirection: 'row', alignItems: 'center' },
    filterBarContent: { paddingHorizontal: BOARD_GAP, gap: 8, alignItems: 'center' },
    filterChip: {
      paddingHorizontal: 14,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)',
    },
    filterChipOn: { backgroundColor: colors.primary },
    filterChipText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
    filterChipTextOn: { color: '#fff' },
    boardScroll: {
      flex: 1,
    },
    boardPad: {
      paddingHorizontal: BOARD_GAP,
      paddingVertical: BOARD_GAP,
      gap: BOARD_GAP,
      alignItems: 'flex-start',
    },
    column: {
      width: COL_WIDTH,
      height: columnHeight > 0 ? columnHeight : undefined,
      maxHeight: columnHeight > 0 ? columnHeight : undefined,
      borderRadius: 18,
      padding: 10,
      flexDirection: 'column',
      overflow: 'hidden',
    },
    colHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 6,
      paddingTop: 4,
      marginBottom: 12,
      flexShrink: 0,
    },
    colDot: { width: 8, height: 8, borderRadius: 4 },
    colTitle: {
      flex: 1,
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
      letterSpacing: -0.2,
    },
    colCount: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    colScrollWrap: {
      flex: 1,
      minHeight: 0,
      position: 'relative',
    },
    colScroll: {
      flex: 1,
      minHeight: 0,
    },
    colScrollContent: {
      paddingBottom: 4,
      flexGrow: 1,
    },
    card: {
      backgroundColor: isDark ? '#1f2937' : '#ffffff',
      borderRadius: 16,
      padding: 14,
      marginBottom: 10,
      borderWidth: StyleSheet.hairlineWidth * 2,
      borderColor: isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)',
    },
    presenceTag: {
      alignSelf: 'flex-start',
      maxWidth: '100%',
      marginBottom: 8,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    presenceTagText: { fontSize: 10, fontWeight: '700', color: '#fff' },
    labels: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4,
      marginBottom: 8,
    },
    labelChip: {
      maxWidth: '100%',
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    labelChipText: {
      fontSize: 11,
      fontWeight: '700',
    },
    footerAvatars: {
      marginLeft: 'auto',
      flexDirection: 'row',
      alignItems: 'center',
    },
    colMenuBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerBtns: { flexDirection: 'row', alignItems: 'center' },
    menuRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 16,
      marginBottom: 8,
      backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f3f4f6',
    },
    menuIcon: {
      width: 36,
      height: 36,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? 'rgba(248,113,113,0.14)' : 'rgba(206,55,54,0.1)',
    },
    menuLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
    // Padrão iPhone: busca em pílula cinza translúcida e resultados em cartões.
    searchBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
    searchSheetAndroid: {
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      overflow: 'hidden',
      backgroundColor: isDark ? '#111827' : '#ffffff',
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginHorizontal: 16,
      marginBottom: 6,
      paddingHorizontal: 14,
      height: 44,
      borderRadius: 22,
      backgroundColor: isDark ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)',
    },
    searchInput: { flex: 1, fontSize: 16, color: colors.text, paddingVertical: 0 },
    searchCancel: { color: colors.primary, fontWeight: '600', fontSize: 16 },
    searchHint: { color: colors.textSecondary, fontSize: 14, paddingVertical: 12, paddingHorizontal: 4 },
    searchSection: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 8, paddingHorizontal: 4 },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderRadius: 16,
      marginBottom: 8,
      backgroundColor: isDark ? colors.card : colors.surface,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15, 23, 42, 0.08)',
    },
    searchSwatch: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
    searchTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
    searchSub: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
    headerBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },

    titleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      marginBottom: 4,
    },
    completeBall: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 1,
      flexShrink: 0,
      backgroundColor: 'transparent',
    },
    completeBallDone: {
      borderColor: COMPLETE_GREEN,
      backgroundColor: COMPLETE_GREEN,
    },
    cardTitle: {
      flex: 1,
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
      lineHeight: 20,
      letterSpacing: -0.2,
    },
    cardDescription: {
      fontSize: 13,
      fontWeight: '500',
      color: colors.textSecondary,
      lineHeight: 18,
      marginBottom: 10,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 4,
      minHeight: 22,
    },
    metaLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minWidth: 0,
    },
    metaItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    metaText: {
      fontSize: 12,
      fontWeight: '600',
    },
    metaDivider: {
      width: 1,
      height: 12,
      borderRadius: 1,
    },
    priorityWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexShrink: 0,
    },
    priorityLabel: {
      fontSize: 12,
      fontWeight: '600',
    },
    cardFooter: {
      marginTop: 10,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      minHeight: 28,
    },
    tasksCenter: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    tasksText: {
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    footerCounts: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    addCardBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 10,
      paddingHorizontal: 8,
      marginTop: 4,
      flexShrink: 0,
    },
    addCardText: {
      color: colors.textSecondary,
      fontWeight: '600',
      fontSize: 13,
    },
    newColumnBtn: {
      width: COL_WIDTH,
      height: columnHeight > 0 ? columnHeight : undefined,
      minHeight: columnHeight > 0 ? columnHeight : 220,
      borderRadius: 18,
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: isDark ? '#4b5563' : '#d1d5db',
      backgroundColor: isDark ? 'rgba(31, 41, 55, 0.35)' : 'rgba(249, 250, 251, 0.7)',
      justifyContent: 'center',
      alignItems: 'center',
    },
    newColumnInner: {
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 16,
    },
    newColumnText: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    colorLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: 10,
    },
    colorRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginBottom: 16,
    },
    colorSwatch: {
      width: 28,
      height: 28,
      borderRadius: 14,
    },
    colorSwatchActive: {
      borderWidth: 3,
      borderColor: '#fff',
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.35,
      shadowRadius: 4,
      elevation: 3,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.45)',
      justifyContent: 'center',
      padding: 24,
    },
    modalCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 18,
    },
    modalHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    modalTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 16,
      paddingVertical: 15,
      backgroundColor: colors.background,
      color: colors.text,
      fontSize: 16,
      marginBottom: 12,
    },
    primaryBtn: {
      backgroundColor: colors.primary,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
    },
    primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  });
}
