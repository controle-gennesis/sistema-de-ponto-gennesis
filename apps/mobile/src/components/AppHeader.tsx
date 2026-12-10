import React from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Animated,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Bell, MessageCircle } from 'lucide-react-native';
import Svg, { Line } from 'react-native-svg';
import { chatApi, chaves } from '../chat/api';
import CreateListButton from './CreateListButton';
import { BlurView } from 'expo-blur';
import { useTheme } from '../context/ThemeContext';
import { useNotifications } from '../notifications/NotificationsContext';
import { useChromeVisibility } from '../navigation/ChromeVisibilityContext';
import { GlassBlur } from './GlassBg';

/** Folga abaixo da status bar — no Android evitar padding duplo (insets + StatusBar). */
const HEADER_TOP_GAP = Platform.OS === 'ios' ? 6 : 2;
const HEADER_BOTTOM_PAD = Platform.OS === 'ios' ? 12 : 8;

type AppHeaderProps = {
  showBack?: boolean;
  onBack?: () => void;
  /** Título centralizado (páginas fora da tab bar) */
  title?: string;
  /** Substitui o sino de notificações (ex.: trocar quadro) */
  rightAction?: React.ReactNode;
  /** No lugar da seta de voltar (ex.: concluir uma seleção). */
  leftAction?: React.ReactNode;
  /** Largura das laterais quando há mais de um botão à direita (as duas, para o título não sair do meio). */
  sideWidth?: number;
  /** Botão do chat à direita do sino (páginas da barra de baixo). */
  showChat?: boolean;
};

/** Ícone do menu: duas linhas, a de baixo mais curta (como no app do Claude). */
function MenuIcon({ size = 22, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1={4} y1={9} x2={20} y2={9} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
      <Line x1={4} y1={15} x2={14} y2={15} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}

export function HeaderIconButton({
  onPress,
  accessibilityLabel,
  children,
  fundoNoAndroid = false,
}: {
  onPress?: () => void;
  accessibilityLabel: string;
  children: React.ReactNode;
  fundoNoAndroid?: boolean;
}) {
  const { colors, isDark } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={8}
      accessibilityLabel={accessibilityLabel}
      style={[styles.iconBtn, styles.glassShadow]}
      activeOpacity={0.7}
    >
      {/* Fundo em círculo, separado do conteúdo para a bolinha de notificações poder sair dele. */}
      {/* Android: só o ícone, sem fundo (a não ser que a tela peça). */}
      {Platform.OS === 'ios' || fundoNoAndroid ? <GlassBlur radius={22} /> : null}
      {children}
    </TouchableOpacity>
  );
}

function NotificationBell({ iconColor }: { iconColor: string }) {
  const { unreadCount, openSheet } = useNotifications();
  const badge = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <HeaderIconButton onPress={openSheet} accessibilityLabel="Notificações">
      <View style={styles.bellWrap}>
        <Bell size={22} color={iconColor} strokeWidth={2.1} />
        {unreadCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
    </HeaderIconButton>
  );
}

/** Atalho do chat, com a quantidade de mensagens não lidas. */
function ChatButton() {
  const navigation = useNavigation<any>();
  const { data } = useQuery({
    queryKey: chaves.naoLidas,
    queryFn: chatApi.totalNaoLidas,
    refetchInterval: 20_000,
  });
  const total = data?.count ?? 0;

  return (
    <View>
      <CreateListButton onPress={() => navigation.navigate('Chat')} accessibilityLabel="Chat">
        <MessageCircle size={22} color="#ffffff" strokeWidth={2.3} />
      </CreateListButton>
      {total > 0 ? (
        /* A borda branca é a camada de fora: com borderWidth, o vermelho vaza numa linha em volta dela. */
        <View style={styles.chatBadge} pointerEvents="none">
          <View style={styles.chatBadgeMiolo}>
            <Text style={styles.chatBadgeText}>{total > 9 ? '9+' : total}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export default function AppHeader({
  showBack = false,
  onBack,
  title,
  rightAction,
  leftAction,
  sideWidth,
  showChat = false,
}: AppHeaderProps) {
  const navigation = useNavigation();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const chrome = useChromeVisibility();
  // O menu fica na raiz do app (MenuEmpurrado), por baixo das telas.
  const openMenu = chrome?.openMenu ?? (() => {});

  const iconColor = colors.text;
  const handleBack = onBack ?? (() => navigation.goBack());
  // Android edge-to-edge: insets.top já inclui a status bar. Só usa StatusBar se insets vier 0.
  const topPad =
    (Platform.OS === 'android'
      ? insets.top > 0
        ? insets.top
        : StatusBar.currentHeight ?? 24
      : insets.top) + HEADER_TOP_GAP;

  if (showBack) {
    return (
      <View style={[styles.topSafe, { paddingTop: topPad }]}>
        <View style={styles.stackHeader}>
          <View style={[styles.side, sideWidth ? { width: sideWidth } : null]}>
            {leftAction ?? (
              <HeaderIconButton onPress={handleBack} accessibilityLabel="Voltar">
                <ArrowLeft size={22} color={iconColor} strokeWidth={2.2} />
              </HeaderIconButton>
            )}
          </View>

          <View style={styles.center} pointerEvents="none">
            {title ? (
              <Text
                style={[styles.stackTitle, { color: colors.text }]}
                numberOfLines={1}
              >
                {title}
              </Text>
            ) : null}
          </View>

          <View style={[styles.side, styles.sideRight, sideWidth ? { width: sideWidth } : null]}>
            {rightAction ?? <NotificationBell iconColor={iconColor} />}
          </View>
        </View>
      </View>
    );
  }

  const headerInner = (
    <View
      style={[styles.topSafe, { paddingTop: topPad }]}
      onLayout={(e) => chrome?.setHeaderHeight(e.nativeEvent.layout.height)}
    >
      <View style={styles.header}>
        <View style={styles.side}>
          <HeaderIconButton
            onPress={openMenu}
            accessibilityLabel="Menu"
          >
            <MenuIcon size={22} color={iconColor} />
          </HeaderIconButton>
        </View>

        {/* Com o chat há dois botões à direita: o logo se prende às bordas para seguir no meio. */}
        <View style={showChat ? styles.logoCenter : styles.center} pointerEvents="none">
          <Image
            source={
              isDark
                ? require('../../assets/logobrancavermelha.png')
                : require('../../assets/logo.png')
            }
            style={[styles.logo, showChat ? styles.logoMenor : null]}
            resizeMode="contain"
          />
        </View>

        <View style={showChat ? styles.headerActions : [styles.side, styles.sideRight]}>
          <NotificationBell iconColor={iconColor} />
          {showChat ? <ChatButton /> : null}
        </View>
      </View>
    </View>
  );

  if (!chrome) {
    return (
      <>
        {headerInner}
      </>
    );
  }

  return (
    <>
      <Animated.View
        // box-none: não engole swipe das abas se o overlay crescer demais
        pointerEvents={chrome.visible ? 'box-none' : 'none'}
        style={[
          styles.overlay,
          {
            opacity: chrome.progress,
            transform: [
              {
                translateY: chrome.progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-160, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View pointerEvents="box-none" style={styles.headerShell}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: chrome.glass }]}>
            {Platform.OS === 'ios' ? (
              <BlurView
                intensity={55}
                tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
                style={StyleSheet.absoluteFill}
              />
            ) : (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: isDark ? 'rgba(17,24,39,0.92)' : 'rgba(255,255,255,0.92)' }]} />
            )}
            <View
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: StyleSheet.hairlineWidth,
                backgroundColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)',
              }}
            />
          </Animated.View>
          {headerInner}
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  // Sem fundo: o conteúdo passa por trás dos botões (padrão iOS), sem cortar.
  headerShell: {
    position: 'relative',
    backgroundColor: 'transparent',
  },
  topSafe: {
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: HEADER_BOTTOM_PAD,
    minHeight: 52,
    backgroundColor: 'transparent',
  },
  // Mesmas medidas da barra da tela inicial (menu e sino), para os botões ficarem no mesmo lugar.
  stackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: HEADER_BOTTOM_PAD,
    minHeight: 52,
  },
  iconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassShadow: {
    borderRadius: 22,
    shadowColor: '#000',
    // Android: sem sombra nos botões do topo.
    shadowOpacity: Platform.OS === 'android' ? 0 : 0.07,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 0,
  },
  glassBg: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  stackTitle: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  side: {
    width: 48,
    alignItems: 'flex-start',
    justifyContent: 'center',
    zIndex: 2,
  },
  sideRight: { alignItems: 'flex-end' },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  logo: {
    width: 168,
    height: 44,
  },
  logoCenter: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 4,
    bottom: HEADER_BOTTOM_PAD,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoMenor: { width: 144 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, zIndex: 2 },
  chatBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    padding: 2,
    borderRadius: 10,
    backgroundColor: '#fff',
  },
  chatBadgeMiolo: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: '#ce3736',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700', lineHeight: 12, textAlign: 'center', includeFontPadding: false },
  bellWrap: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -7,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    paddingHorizontal: 4,
    backgroundColor: '#ce3736',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.16,
        shadowRadius: 1.2,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  badgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: '700',
    lineHeight: 11,
    letterSpacing: -0.2,
    textAlign: 'center',
    includeFontPadding: false,
  },
});
