import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  PanResponder,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BookOpen,
  CalendarDays,
  ChevronRight,
  ClipboardList,
  Clock,
  FileSignature,
  ListChecks,
  LogOut,
  Moon,
  SquareKanban,
  Sun,
} from 'lucide-react-native';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import { useChromeVisibility } from '../navigation/ChromeVisibilityContext';
import { navigationRef } from '../navigation/navigationRef';
import { formatCpfDisplay } from '../lib/cpf';
import { formatMenuDisplayName } from '../lib/formatDisplayName';
import UserAvatar from './UserAvatar';
import { requestLogoutConfirm } from './AuthPrompts';

/**
 * Menu lateral no estilo «empurrar»: o menu fica por baixo e a tela do app vira um cartão de cantos
 * arredondados que desliza para a direita, deixando uma faixa dela à mostra. Tocar ou arrastar essa
 * faixa para a esquerda fecha o menu.
 */

/** Quanto da tela do app continua à mostra com o menu aberto. */
const FAIXA_VISIVEL = 72;
const CANTO = Platform.OS === 'ios' ? 44 : 28;

type Arrasto = {
  /** Arrastando a partir da borda esquerda (dx > 0 abre). */
  mover: (dx: number) => void;
  soltar: (dx: number, vx: number) => void;
};

const semAcao = () => {};

const ArrastoDoMenu = createContext<Arrasto | null>(null);

/** Para a faixa da borda esquerda: o menu acompanha o dedo enquanto abre. */
export function useArrastoDoMenu() {
  return useContext(ArrastoDoMenu);
}

type Icone = React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;

/** Linha do menu: ícone em quadrado colorido, nome e seta à direita. */
function MenuItemRow({
  label,
  icon: Icon,
  onPress,
  colors,
  isDark,
}: {
  label: string;
  icon: Icone;
  onPress: () => void;
  colors: any;
  isDark: boolean;
}) {
  const accent = colors.primary;
  const rowBg = isDark ? 'transparent' : colors.screenRoot ?? '#f4f4f5';

  return (
    <View>
      <TouchableOpacity style={[styles.item, { backgroundColor: rowBg }]} onPress={onPress} activeOpacity={0.7}>
        <View style={[styles.itemIcon, { backgroundColor: `${accent}1A` }]}>
          <Icon size={20} color={accent} strokeWidth={2.1} />
        </View>
        <Text style={[styles.itemLabel, { color: colors.text }]} numberOfLines={1}>
          {label}
        </Text>
        <ChevronRight size={18} color={colors.textSecondary} strokeWidth={2.2} />
      </TouchableOpacity>
    </View>
  );
}

function ConteudoDoMenu({ largura, progresso, fechar }: { largura: number; progresso: Animated.Value; fechar: () => void }) {
  const { colors, isDark, toggleTheme } = useTheme();
  const { user } = useAuth();
  const { canSeePonto, can } = usePermissions();
  const insets = useSafeAreaInsets();

  const displayName = formatMenuDisplayName(user?.name);
  const displayCpf = formatCpfDisplay(user?.cpf);

  const links: { key: string; label: string; icon: Icone; rota: string }[] = [
    { key: 'tasks', label: 'Tasks', icon: SquareKanban, rota: 'KanbanBoard' },
    { key: 'agenda', label: 'Agenda', icon: CalendarDays, rota: 'Agenda' },
    { key: 'tarefas', label: 'Tarefas', icon: ListChecks, rota: 'Tarefas' },
    ...(can('ponto_contratos') ? [{ key: 'contratos', label: 'Contratos', icon: FileSignature, rota: 'Contratos' }] : []),
    ...(can('ponto_aprovacao-fds')
      ? [{ key: 'fichas-demanda', label: 'Fichas de Demanda', icon: ClipboardList, rota: 'FichasDemanda' }]
      : []),
    ...(can('ponto_diario-obra') ? [{ key: 'diario-obra', label: 'Diários de Obra', icon: BookOpen, rota: 'DiarioObra' }] : []),
    ...(canSeePonto ? [{ key: 'time-records', label: 'Registros de ponto', icon: Clock, rota: 'TimeRecords' }] : []),
  ];

  // Abre a tela já com o menu fechando.
  const ir = (rota: string) => {
    fechar();
    if (navigationRef.isReady()) navigationRef.navigate(rota as never);
  };

  const sair = () => {
    fechar();
    setTimeout(requestLogoutConfirm, 320);
  };

  // O menu fica parado por baixo e vai aparecendo conforme a página sai da frente.
  const aparecer = progresso.interpolate({ inputRange: [0, 1], outputRange: [0.25, 1], extrapolate: 'clamp' });

  return (
    // Cor lisa do app, sem o padrão de engenharia.
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.appShell }]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.panel,
          {
            width: largura,
            opacity: aparecer,
            paddingTop:
              (Platform.OS === 'android' ? (insets.top > 0 ? insets.top : StatusBar.currentHeight ?? 24) : insets.top) + 12,
            // Android: a barra de navegação (3 botões/gestos) fica por cima do pé do menu («Sair»);
            // sobra o tamanho dela mais uma folga, com piso de 56 caso o aparelho não informe a altura.
            paddingBottom: Platform.OS === 'android' ? Math.max(insets.bottom + 20, 56) : Math.max(insets.bottom, 16),
          },
        ]}
      >
        <View style={[styles.profileBlock, { borderBottomColor: colors.border }]}>
          <TouchableOpacity style={styles.profileRow} activeOpacity={0.7} onPress={() => ir('Profile')} accessibilityLabel="Abrir perfil">
            <UserAvatar
              uri={user?.profilePhotoUrl}
              size={Platform.OS === 'android' ? 48 : 52}
              backgroundColor={colors.primary}
              iconColor="#fff"
            />
            <View style={styles.profileText}>
              <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1} ellipsizeMode="tail">
                {displayName}
              </Text>
              {displayCpf ? (
                <Text style={[styles.profileCpf, { color: colors.textSecondary }]} numberOfLines={1}>
                  {displayCpf}
                </Text>
              ) : null}
            </View>
          </TouchableOpacity>
        </View>

        <ScrollView style={styles.content} showsVerticalScrollIndicator={false} contentContainerStyle={styles.contentInner}>
          {links.map((item) => (
            <MenuItemRow
              key={item.key}
              label={item.label}
              icon={item.icon}
              onPress={() => ir(item.rota)}
              colors={colors}
              isDark={isDark}
            />
          ))}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <View style={styles.themeRow}>
            {isDark ? <Moon size={20} color={colors.text} strokeWidth={2} /> : <Sun size={20} color={colors.text} strokeWidth={2} />}
            <Text style={[styles.footerLabel, { color: colors.text, flex: 1 }]}>Tema escuro</Text>
            <Switch
              value={isDark}
              onValueChange={toggleTheme}
              accessibilityLabel="Tema escuro"
              trackColor={{ false: isDark ? '#4b5563' : '#d1d5db', true: '#fca5a5' }}
              thumbColor={isDark ? colors.primary : '#f4f4f5'}
            />
          </View>
          <TouchableOpacity style={styles.themeRow} onPress={sair} activeOpacity={0.65}>
            <LogOut size={20} color={colors.primary} strokeWidth={2} />
            <Text style={[styles.footerLabel, { color: colors.primary }]}>Sair</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}

/** Envolve o app: o menu por baixo e as telas num cartão que desliza para a direita. */
export default function MenuEmpurrado({ children }: { children: React.ReactNode }) {
  const chrome = useChromeVisibility();
  const { colors } = useTheme();
  const aberto = chrome?.menuOpen ?? false;
  const abrirMenu = chrome?.openMenu;
  const fecharMenu = chrome?.closeMenu;
  const { width } = useWindowDimensions();
  const largura = Math.max(width - FAIXA_VISIVEL, 0);

  const progresso = useRef(new Animated.Value(0)).current;
  const atual = useRef(0);
  const [visivel, setVisivelEstado] = useState(false);
  const visivelRef = useRef(false);
  const setVisivel = useCallback((v: boolean) => {
    if (visivelRef.current === v) return;
    visivelRef.current = v;
    setVisivelEstado(v);
  }, []);

  useEffect(() => {
    const id = progresso.addListener(({ value }) => {
      atual.current = value;
    });
    return () => progresso.removeListener(id);
  }, [progresso]);

  /** Para onde a animação está indo (evita reiniciá-la quando o estado chega depois). */
  const alvo = useRef(false);

  const animarPara = useCallback(
    (abrir: boolean, velocidade = 0) => {
      alvo.current = abrir;
      if (abrir) setVisivel(true);
      // Tempo proporcional ao que falta andar, e menor se o dedo soltou rápido: o menu segue no
      // mesmo ritmo do arrasto em vez de frear e dar um tranco.
      const falta = Math.abs((abrir ? 1 : 0) - atual.current);
      const rapido = Math.min(Math.abs(velocidade), 3);
      const duracao = Math.max(110, (abrir ? 320 : 280) * falta * (1 - rapido * 0.18));
      Animated.timing(progresso, {
        toValue: abrir ? 1 : 0,
        duration: duracao,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished && !abrir) setVisivel(false);
      });
    },
    [progresso, setVisivel],
  );

  // Botão ☰ (ou qualquer outro lugar que mude o estado): anima se ainda não estiver indo para lá.
  useEffect(() => {
    if (alvo.current !== aberto) animarPara(aberto);
  }, [aberto, animarPara]);

  // Android: o botão voltar fecha o menu antes de sair da tela.
  useEffect(() => {
    if (!aberto) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      fecharMenu?.();
      return true;
    });
    return () => sub.remove();
  }, [aberto, fecharMenu]);

  // Ao soltar: a animação começa na hora (no lado nativo) e só depois o estado do app muda. Antes, a
  // tela inteira redesenhava primeiro e o menu parava no meio até isso acabar: era o tranco.
  const decidir = useCallback(
    (abrir: boolean, velocidade = 0) => {
      animarPara(abrir, velocidade);
      if (abrir === aberto) return;
      if (abrir) abrirMenu?.();
      else fecharMenu?.();
    },
    [aberto, animarPara, abrirMenu, fecharMenu],
  );

  const arrasto = useMemo<Arrasto>(
    () => ({
      mover: (dx) => {
        if (!largura) return;
        setVisivel(true);
        progresso.setValue(Math.min(Math.max(dx / largura, 0), 1));
      },
      soltar: (dx, vx) => decidir(vx > 0.3 || (vx > -0.3 && dx > largura * 0.35), vx),
    }),
    [largura, progresso, decidir, setVisivel],
  );

  // Faixa do cartão à mostra: tocar fecha; arrastar para a esquerda acompanha o dedo.
  const inicio = useRef(1);
  const gestoNaFaixa = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          progresso.stopAnimation();
          inicio.current = atual.current;
        },
        onPanResponderMove: (_, g) => {
          if (!largura) return;
          progresso.setValue(Math.min(Math.max(inicio.current + g.dx / largura, 0), 1));
        },
        onPanResponderRelease: (_, g) => {
          const toque = Math.abs(g.dx) < 6 && Math.abs(g.dy) < 6;
          decidir(!(toque || g.vx < -0.3 || (g.vx < 0.3 && g.dx < -largura * 0.25)), g.vx);
        },
        onPanResponderTerminate: () => decidir(atual.current > 0.5),
      }),
    [largura, progresso, decidir],
  );

  const deslocamento = progresso.interpolate({ inputRange: [0, 1], outputRange: [0, largura] });
  const sombra = progresso.interpolate({ inputRange: [0, 1], outputRange: [0, 1] });

  return (
    <ArrastoDoMenu.Provider value={arrasto}>
      <View style={styles.raiz}>
        {/* Sempre montado (escondido atrás da tela): montar só ao abrir travava o começo da animação. */}
        <View style={StyleSheet.absoluteFill} pointerEvents={visivel ? 'auto' : 'none'}>
          <ConteudoDoMenu largura={largura} progresso={progresso} fechar={fecharMenu ?? semAcao} />
        </View>

        {/* Sombra numa camada vazia, do tamanho do cartão, que anda junto com ele. Na própria tela, o
            iPhone recalculava a sombra de tudo a cada quadro e a animação engasgava. */}
        {visivel && Platform.OS === 'ios' ? (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              styles.cartaoComSombra,
              { borderRadius: CANTO, backgroundColor: colors.appShell, transform: [{ translateX: deslocamento }] },
            ]}
          />
        ) : null}
        <Animated.View
          style={[
            styles.cartao,
            visivel ? { borderRadius: CANTO } : null,
            // Android: a elevação fica no próprio cartão (é barata lá e precisa do fundo para ter forma).
            visivel && Platform.OS === 'android' ? { backgroundColor: colors.appShell, elevation: 24 } : null,
            { transform: [{ translateX: deslocamento }] },
          ]}
        >
          <View
            style={[styles.cartaoDentro, visivel ? { borderRadius: CANTO, overflow: 'hidden' } : null]}
            // Com o menu aberto, as telas não recebem toques: só a faixa à mostra (que fecha).
            pointerEvents={visivel ? 'none' : 'auto'}
          >
            {children}
          </View>
          {visivel ? (
            <Animated.View
              style={[styles.veu, { borderRadius: CANTO, opacity: sombra }]}
              {...gestoNaFaixa.panHandlers}
              accessibilityRole="button"
              accessibilityLabel="Fechar menu"
            />
          ) : null}
        </Animated.View>
      </View>
    </ArrastoDoMenu.Provider>
  );
}

const styles = StyleSheet.create({
  raiz: { flex: 1 },
  cartao: { flex: 1 },
  cartaoComSombra: {
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.22,
        shadowRadius: 18,
        shadowOffset: { width: -6, height: 0 },
      },
      default: {},
    }),
  },
  cartaoDentro: { flex: 1 },
  veu: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.04)',
  },
  // Daqui para baixo: o mesmo visual do menu de antes.
  panel: {
    paddingHorizontal: 20,
  },
  profileBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 18,
    marginBottom: 10,
    paddingTop: Platform.OS === 'android' ? 4 : 8,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 2,
    minHeight: 52,
  },
  profileText: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 4,
  },
  profileName: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    lineHeight: 22,
  },
  profileCpf: {
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: -0.1,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  content: {
    flexGrow: 1,
    flexShrink: 1,
  },
  contentInner: {
    paddingBottom: 16,
    flexGrow: 1,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    marginBottom: 8,
  },
  itemIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 8,
    gap: 4,
  },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 4,
  },
  footerLabel: {
    fontSize: 16,
    fontWeight: '500',
    letterSpacing: -0.2,
  },
});
