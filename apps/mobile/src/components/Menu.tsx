import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  Animated,
  Easing,
  Alert,
  Switch,
  Dimensions,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Home,
  Moon,
  Sun,
  LogOut,
  X,
  Clock,
  SquareKanban,
  CalendarDays,
  FileSignature,
  ClipboardList,
  ListChecks,
  BookOpen,
  ChevronRight,
} from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import { formatCpfDisplay } from '../lib/cpf';
import { formatMenuDisplayName } from '../lib/formatDisplayName';
import UserAvatar from './UserAvatar';
import { requestLogoutConfirm } from './AuthPrompts';
import type { RootStackParamList } from '../../App';

interface MenuProps {
  visible: boolean;
  onClose: () => void;
}

const PANEL_WIDTH = Math.min(
  Platform.OS === 'android' ? 340 : 360,
  Math.round(Dimensions.get('window').width * (Platform.OS === 'android' ? 0.88 : 0.88)),
);
const CORNER = Platform.OS === 'android' ? 20 : 24;
/** Folga à esquerda: o spring passa um pouco do ponto e, sem isso, o fundo aparece na borda. */
const LEFT_BLEED = 56;

function MenuItemRow({
  label,
  icon: Icon,
  onPress,
  anim,
  index = 0,
  danger = false,
  chevron = true,
  colors,
  isDark,
}: {
  label: string;
  icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  onPress: () => void;
  anim?: Animated.Value;
  index?: number;
  danger?: boolean;
  chevron?: boolean;
  colors: any;
  isDark: boolean;
}) {
  const start = Math.min(0.12 * index, 0.55);
  const animStyle = anim
    ? {
        opacity: anim.interpolate({
          inputRange: [start, Math.min(start + 0.35, 1)],
          outputRange: [0, 1],
          extrapolate: 'clamp',
        }),
        transform: [
          {
            translateX: anim.interpolate({
              inputRange: [start, Math.min(start + 0.35, 1)],
              outputRange: [-16, 0],
              extrapolate: 'clamp',
            }),
          },
        ],
      }
    : null;
  const accent = danger ? '#dc2626' : colors.primary;
  const rowBg = isDark ? 'transparent' : colors.screenRoot ?? '#f4f4f5';

  return (
    <Animated.View style={animStyle}>
      <TouchableOpacity
        style={[styles.item, { backgroundColor: rowBg }]}
        onPress={onPress}
        activeOpacity={0.7}
      >
        <View style={[styles.itemIcon, { backgroundColor: `${accent}1A` }]}>
          <Icon size={20} color={accent} strokeWidth={2.1} />
        </View>
        <Text style={[styles.itemLabel, { color: danger ? accent : colors.text }]} numberOfLines={1}>
          {label}
        </Text>
        {chevron ? <ChevronRight size={18} color={colors.textSecondary} strokeWidth={2.2} /> : null}
      </TouchableOpacity>
    </Animated.View>
  );
}

export default function Menu({ visible, onClose }: MenuProps) {
  const { colors, isDark, toggleTheme } = useTheme();
  const { logout, user } = useAuth();
  const { canSeePonto, can } = usePermissions();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const slideAnim = useRef(new Animated.Value(-PANEL_WIDTH)).current;
  const itemsAnim = useRef(new Animated.Value(0)).current;
  const [isVisible, setIsVisible] = useState(false);
  const wasOpen = useRef(false);

  const displayName = formatMenuDisplayName(user?.name);
  const displayCpf = formatCpfDisplay(user?.cpf);

  const closeThen = useCallback(
    (action: () => void) => {
      onClose();
      setTimeout(action, 200);
    },
    [onClose],
  );

  const go = useCallback(
    (name: keyof RootStackParamList | 'Home') => {
      closeThen(() => {
        let nav: any = navigation;
        for (let i = 0; i < 6; i++) {
          const names: string[] | undefined = nav?.getState?.()?.routeNames;
          if (name === 'Home') {
            if (names?.includes('Main')) {
              nav.navigate('Main', { screen: 'Home' });
              return;
            }
          } else if (names?.includes(name)) {
            nav.navigate(name);
            return;
          }
          const parent = nav?.getParent?.();
          if (!parent) break;
          nav = parent;
        }
        if (name === 'Home') {
          (navigation as any).navigate('Main', { screen: 'Home' });
          return;
        }
        navigation.navigate(name as never);
      });
    },
    [closeThen, navigation],
  );

  const links = [
    { key: 'tasks', label: 'Tasks', icon: SquareKanban, onPress: () => go('KanbanBoard') },
    { key: 'agenda', label: 'Agenda', icon: CalendarDays, onPress: () => go('Agenda') },
    { key: 'tarefas', label: 'Tarefas', icon: ListChecks, onPress: () => go('Tarefas') },
    ...(can('ponto_contratos')
      ? [{ key: 'contratos', label: 'Contratos', icon: FileSignature, onPress: () => go('Contratos') }]
      : []),
    ...(can('ponto_aprovacao-fds')
      ? [{ key: 'fichas-demanda', label: 'Fichas de Demanda', icon: ClipboardList, onPress: () => go('FichasDemanda') }]
      : []),
    ...(can('ponto_diario-obra')
      ? [{ key: 'diario-obra', label: 'Diários de Obra', icon: BookOpen, onPress: () => go('DiarioObra') }]
      : []),
    ...(canSeePonto
      ? [
          {
            key: 'time-records',
            label: 'Registros de ponto',
            icon: Clock,
            onPress: () => go('TimeRecords'),
          },
        ]
      : []),
  ];

  useEffect(() => {
    if (visible) {
      wasOpen.current = true;
      setIsVisible(true);
      slideAnim.setValue(-PANEL_WIDTH);
      itemsAnim.setValue(0);

      Animated.parallel([
        Animated.spring(slideAnim, {
          toValue: 0,
          damping: 22,
          stiffness: 220,
          mass: 0.9,
          useNativeDriver: true,
        }),
        Animated.timing(itemsAnim, {
          toValue: 1,
          duration: 320,
          delay: 40,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
      return;
    }

    if (!wasOpen.current) return;

    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: -PANEL_WIDTH,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(itemsAnim, {
        toValue: 0,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        wasOpen.current = false;
        setIsVisible(false);
      }
    });
  }, [visible, slideAnim, itemsAnim]);

  const handleLogout = () => {
    // Fecha o menu e abre a confirmação «Sair da conta?» (janela do app, na raiz).
    // No iPhone, uma janela aberta enquanto o menu ainda está saindo não aparece: espera mais.
    onClose();
    setTimeout(requestLogoutConfirm, Platform.OS === 'ios' ? 550 : 200);
  };

  const headerOpacity = itemsAnim.interpolate({
    inputRange: [0, 0.4],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const headerShift = itemsAnim.interpolate({
    inputRange: [0, 0.4],
    outputRange: [-10, 0],
    extrapolate: 'clamp',
  });

  return (
    <Modal
      visible={isVisible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <View style={styles.row}>
          <Animated.View
            style={[
              styles.panelSlide,
              {
                width: PANEL_WIDTH + LEFT_BLEED,
                marginLeft: -LEFT_BLEED,
                transform: [{ translateX: slideAnim }],
              },
            ]}
          >
            <View
              collapsable={false}
              style={[
                styles.panel,
                {
                  backgroundColor: colors.surface ?? colors.background,
                  paddingLeft: 20 + LEFT_BLEED,
                  paddingTop:
                    (Platform.OS === 'android'
                      ? insets.top > 0
                        ? insets.top
                        : StatusBar.currentHeight ?? 24
                      : insets.top) + 12,
                  // Android: a barra de navegação (3 botões/gestos) fica por cima do pé do menu («Sair»);
                  // sobra o tamanho dela mais uma folga, com piso de 56 caso o aparelho não informe a altura.
                  paddingBottom: Platform.OS === 'android' ? Math.max(insets.bottom + 20, 56) : Math.max(insets.bottom, 16),
                },
              ]}
            >
              <Animated.View
                style={[
                  styles.profileBlock,
                  {
                    borderBottomColor: colors.border,
                    opacity: headerOpacity,
                    transform: [{ translateX: headerShift }],
                  },
                ]}
              >
                <View style={styles.profileHeader}>
                  <TouchableOpacity
                    style={styles.profileRow}
                    activeOpacity={0.7}
                    onPress={() => go('Profile')}
                    accessibilityLabel="Abrir perfil"
                  >
                    <UserAvatar
                      uri={user?.profilePhotoUrl}
                      size={Platform.OS === 'android' ? 48 : 52}
                      backgroundColor={colors.primary}
                      iconColor="#fff"
                    />
                    <View style={styles.profileText}>
                      <Text
                        style={[styles.profileName, { color: colors.text }]}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {displayName}
                      </Text>
                      {displayCpf ? (
                        <Text
                          style={[styles.profileCpf, { color: colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {displayCpf}
                        </Text>
                      ) : null}
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={onClose}
                    style={styles.closeBtn}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Fechar menu"
                  >
                    {/* Só o ícone, sem fundo (iPhone e Android). */}
                    <X size={20} color={colors.text} strokeWidth={2.2} />
                  </TouchableOpacity>
                </View>
              </Animated.View>

              <ScrollView
                style={styles.content}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.contentInner}
              >
                {links.map((item, index) => (
                  <MenuItemRow
                    key={item.key}
                    label={item.label}
                    icon={item.icon}
                    onPress={item.onPress}
                    anim={itemsAnim}
                    index={index}
                    colors={colors}
                    isDark={isDark}
                  />
                ))}
              </ScrollView>

              <Animated.View
                style={[
                  styles.footer,
                  {
                    borderTopColor: colors.border,
                    opacity: headerOpacity,
                    transform: [{ translateY: headerShift }],
                  },
                ]}
              >
                <View style={styles.themeRow}>
                  {isDark ? (
                    <Moon size={20} color={colors.text} strokeWidth={2} />
                  ) : (
                    <Sun size={20} color={colors.text} strokeWidth={2} />
                  )}
                  <Text style={[styles.footerLabel, { color: colors.text, flex: 1 }]}>Tema escuro</Text>
                  <Switch
                    value={isDark}
                    onValueChange={toggleTheme}
                    accessibilityLabel="Tema escuro"
                    trackColor={{ false: isDark ? '#4b5563' : '#d1d5db', true: '#fca5a5' }}
                    thumbColor={isDark ? colors.primary : '#f4f4f5'}
                  />
                </View>
                <TouchableOpacity
                  style={styles.themeRow}
                  onPress={handleLogout}
                  activeOpacity={0.65}
                >
                  <LogOut size={20} color={colors.primary} strokeWidth={2} />
                  <Text style={[styles.footerLabel, { color: colors.primary }]}>Sair</Text>
                </TouchableOpacity>
              </Animated.View>
            </View>
          </Animated.View>

          <TouchableOpacity
            style={styles.dismissArea}
            activeOpacity={1}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Fechar menu"
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  panelSlide: {
    height: '100%',
    ...Platform.select({
      android: {
        elevation: 16,
      },
      default: {},
    }),
  },
  panel: {
    flex: 1,
    paddingHorizontal: 20,
    borderTopRightRadius: CORNER,
    borderBottomRightRadius: CORNER,
    overflow: 'hidden',
  },
  dismissArea: {
    flex: 1,
  },
  profileBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 18,
    marginBottom: 10,
    paddingTop: Platform.OS === 'android' ? 4 : 8,
  },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  profileRow: {
    flex: 1,
    minWidth: 0,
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
