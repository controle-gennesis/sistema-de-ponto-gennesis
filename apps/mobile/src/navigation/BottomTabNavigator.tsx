import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, Platform, Pressable, Text, PanResponder } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeBottomTabNavigator } from '@react-navigation/bottom-tabs/unstable';
import { House, Fuel, CarFront, Inbox, Wrench, type LucideIcon } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AppHeader from '../components/AppHeader';
import DraggablePunchFab from '../components/DraggablePunchFab';

import HomeScreen from '../screens/HomeScreen';
import FuelRequestsScreen from '../screens/FuelRequestsScreen';
import VehicleReservationsScreen from '../screens/VehicleReservationsScreen';
import DpRequestsScreen from '../screens/DpRequestsScreen';
import GestaoOsListScreen from '../screens/GestaoOsListScreen';
import { usePermissions } from '../hooks/usePermissions';
import { useNotifications } from '../notifications/NotificationsContext';
import { useTabBadges } from './useTabBadges';
import type { ActivityKind } from '../notifications/activityStorage';
import { useTheme } from '../context/ThemeContext';
import { type FabBarTabName } from './fabBarEvents';
import { useChromeVisibility } from './ChromeVisibilityContext';
import { useArrastoDoMenu } from '../components/Menu';
import {
  getAndroidTabBarBottomPad,
  getAndroidTabBarHeight,
  getAndroidTabBarTopPad,
  getTabBarHeight,
  isSamsungDevice,
} from './tabBarLayout';
import ChromeAwareTabBar from './ChromeAwareTabBar';
import { wrapTabScreen } from './TabScreenTransition';

export type BottomTabParamList = {
  Home: undefined;
  Combustivel: undefined;
  Reservas: undefined;
  DpRequests: undefined;
  GestaoOs: undefined;
};

const NativeTab = createNativeBottomTabNavigator<BottomTabParamList>();
const AndroidTab = createBottomTabNavigator<BottomTabParamList>();

/** Só no iOS: fade entre abas (tab bar nativa não anima a troca de tela). */
const IosHome = wrapTabScreen(HomeScreen);
const IosCombustivel = wrapTabScreen(FuelRequestsScreen);
const IosReservas = wrapTabScreen(VehicleReservationsScreen);
const IosDpRequests = wrapTabScreen(DpRequestsScreen);
const IosGestaoOs = wrapTabScreen(GestaoOsListScreen);

const TAB_KIND: Record<string, ActivityKind | undefined> = {
  Combustivel: 'fuel',
  Reservas: 'reservation',
  DpRequests: 'dp',
  GestaoOs: 'workorder',
};

const FAB_TABS = new Set<string>(['Combustivel', 'Reservas', 'DpRequests', 'GestaoOs']);

const LUCIDE_ICONS: Record<string, LucideIcon> = {
  Home: House,
  Combustivel: Fuel,
  Reservas: CarFront,
  DpRequests: Inbox,
  GestaoOs: Wrench,
};

function sfIcon(name: string) {
  return { type: 'sfSymbol' as const, name: name as any };
}

function useFabListeners(onTabChange?: (name: string) => void) {
  const chrome = useChromeVisibility();
  return ({ route }: any) => ({
    tabPress: () => {
      chrome?.reveal();
    },
    focus: () => {
      chrome?.reveal();
      onTabChange?.(route.name);
    },
  });
}

/** iPhone: UITabBar nativo + SF Symbols; some por completo com a navbar (sem pílula). */
function IosNativeTabs({ onTabChange }: { onTabChange: (name: string) => void }) {
  const { canSeeCombustivel, canSeeReservas, canSeeDpRequests, canSeeGestaoOs } = usePermissions();
  const { colors, isDark } = useTheme();
  const chrome = useChromeVisibility();
  const listeners = useFabListeners(onTabChange);
  const tabBarHidden = chrome?.visible === false;
  const badges = useTabBadges();
  const badgeStyle = { backgroundColor: colors.primary };

  return (
    <NativeTab.Navigator
      initialRouteName="Home"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: isDark ? '#9ca3af' : '#6b7280',
        overrideScrollViewContentInsetAdjustmentBehavior: false,
        tabBarMinimizeBehavior: 'none',
        tabBarBlurEffect: isDark ? 'systemMaterialDark' : 'systemMaterial',
        // Esconde de verdade (não o minimize que vira bolinha).
        tabBarStyle: { display: tabBarHidden ? 'none' : 'flex' },
      }}
      screenListeners={listeners}
    >
      <NativeTab.Screen
        name="Home"
        component={IosHome}
        options={{
          title: 'Início',
          tabBarLabel: 'Início',
          tabBarIcon: sfIcon('house.fill'),
          tabBarBadge: badges.Home,
          tabBarBadgeStyle: badgeStyle,
        }}
      />
      {canSeeCombustivel ? (
        <NativeTab.Screen
          name="Combustivel"
          component={IosCombustivel}
          options={{
            title: 'Abastecimento',
            tabBarLabel: 'Abastecimento',
            tabBarIcon: sfIcon('fuelpump.fill'),
            tabBarBadge: badges.Combustivel,
            tabBarBadgeStyle: badgeStyle,
          }}
        />
      ) : null}
      {canSeeReservas ? (
        <NativeTab.Screen
          name="Reservas"
          component={IosReservas}
          options={{
            title: 'Frota',
            tabBarLabel: 'Frota',
            tabBarIcon: sfIcon('car.fill'),
            tabBarBadge: badges.Reservas,
            tabBarBadgeStyle: badgeStyle,
          }}
        />
      ) : null}
      {canSeeDpRequests ? (
        <NativeTab.Screen
          name="DpRequests"
          component={IosDpRequests}
          options={{
            title: 'Solicitações',
            tabBarLabel: 'Solicitações',
            tabBarIcon: sfIcon('tray.full.fill'),
            tabBarBadge: badges.DpRequests,
            tabBarBadgeStyle: badgeStyle,
          }}
        />
      ) : null}
      {canSeeGestaoOs ? (
        <NativeTab.Screen
          name="GestaoOs"
          component={IosGestaoOs}
          options={{
            title: 'Chamados',
            tabBarLabel: 'Chamados',
            tabBarIcon: sfIcon('wrench.and.screwdriver.fill'),
            tabBarBadge: badges.GestaoOs,
            tabBarBadgeStyle: badgeStyle,
          }}
        />
      ) : null}
    </NativeTab.Navigator>
  );
}

/** Android: Lucide + some/volta animado com a navbar. */
function AndroidLucideTabs({ onTabChange }: { onTabChange: (name: string) => void }) {
  const { canSeeCombustivel, canSeeReservas, canSeeDpRequests, canSeeGestaoOs } = usePermissions();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const listeners = useFabListeners(onTabChange);
  const samsung = isSamsungDevice();
  const androidTopPad = getAndroidTabBarTopPad();
  const androidBottomPad = getAndroidTabBarBottomPad(insets.bottom);
  const androidTabBarH = getAndroidTabBarHeight(insets.bottom);
  const badges = useTabBadges();

  return (
    <AndroidTab.Navigator
      initialRouteName="Home"
      safeAreaInsets={{ top: 0, right: 0, left: 0, bottom: 0 }}
      tabBar={(props) => <ChromeAwareTabBar {...props} />}
      screenOptions={({ route }) => ({
        headerShown: false,
        animation: 'none',
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: isDark ? '#9ca3af' : '#6b7280',
        tabBarActiveBackgroundColor: 'transparent',
        tabBarShowLabel: true,
        tabBarLabelPosition: Platform.OS === 'ios' && Platform.isPad ? 'below-icon' : undefined,
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '600',
          marginTop: 2,
          marginBottom: 0,
        },
        tabBarItemStyle: {
          paddingTop: 4,
          paddingHorizontal: 0,
        },
        tabBarAllowFontScaling: true,
        tabBarBadge: badges[route.name as keyof typeof badges],
        tabBarBadgeStyle: {
          backgroundColor: colors.primary,
          color: '#ffffff',
          fontSize: 10,
          fontWeight: '700',
          // Afastado do ícone (canto superior direito, sem cobrir o desenho) e com um anel na cor da
          // barra para separar do ícone.
          end: -11,
          top: -6,
          height: 20,
          minWidth: 20,
          borderRadius: 10,
          lineHeight: 16,
          borderWidth: 2,
          borderColor: isDark ? '#111827' : '#ffffff',
          overflow: 'hidden',
        },
        tabBarStyle: samsung
          ? {
              backgroundColor: 'transparent',
              borderTopWidth: 0,
              elevation: 0,
              shadowOpacity: 0,
            }
          : {
              backgroundColor: isDark ? '#111827' : '#ffffff',
              borderTopColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)',
              borderTopWidth: StyleSheet.hairlineWidth,
              height: androidTabBarH,
              paddingTop: androidTopPad,
              paddingBottom: androidBottomPad,
              elevation: 0,
              shadowOpacity: 0,
            },
        tabBarButton: ({ href: _href, ...rest }) => (
          <Pressable {...rest} android_ripple={undefined} />
        ),
        tabBarIcon: ({ color }) => {
          const Icon = LUCIDE_ICONS[route.name] ?? House;
          return <Icon size={22} color={color} strokeWidth={1.85} />;
        },
      })}
      screenListeners={listeners}
    >
      <AndroidTab.Screen name="Home" component={HomeScreen} options={{ title: 'Início', tabBarLabel: 'Início' }} />
      {canSeeCombustivel ? (
        <AndroidTab.Screen
          name="Combustivel"
          component={FuelRequestsScreen}
          options={{
            title: 'Abastecimento',
            tabBarLabel: ({ color }) => (
              <Text
                numberOfLines={1}
                allowFontScaling={false}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
                style={{
                  color,
                  fontSize: 10,
                  lineHeight: 12,
                  height: 12,
                  fontWeight: '600',
                  marginTop: 2,
                  marginBottom: 0,
                  textAlign: 'center',
                  width: '100%',
                  paddingHorizontal: 1,
                }}
              >
                Abastecimento
              </Text>
            ),
          }}
        />
      ) : null}
      {canSeeReservas ? (
        <AndroidTab.Screen
          name="Reservas"
          component={VehicleReservationsScreen}
          options={{ title: 'Frota', tabBarLabel: 'Frota' }}
        />
      ) : null}
      {canSeeDpRequests ? (
        <AndroidTab.Screen
          name="DpRequests"
          component={DpRequestsScreen}
          options={{ title: 'Solicitações', tabBarLabel: 'Solicitações' }}
        />
      ) : null}
      {canSeeGestaoOs ? (
        <AndroidTab.Screen
          name="GestaoOs"
          component={GestaoOsListScreen}
          options={{ title: 'Chamados', tabBarLabel: 'Chamados' }}
        />
      ) : null}
    </AndroidTab.Navigator>
  );
}

/**
 * Faixa na borda esquerda: arrastar dela pra direita abre o menu, em qualquer aba.
 * Só assume o gesto quando ele é claramente horizontal (→); toques e rolagem passam normalmente
 * pro conteúdo fora da faixa.
 */
function EdgeMenuSwipe() {
  const chrome = useChromeVisibility();
  const insets = useSafeAreaInsets();
  const openMenu = chrome?.openMenu;
  const arrasto = useArrastoDoMenu();
  const inicio = useRef(0);
  const top = chrome?.headerHeight ?? 100;

  // Com o menu empurrado, a tela acompanha o dedo; sem ele, abre ao soltar.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) =>
          g.dx > 16 && Math.abs(g.dx) > Math.abs(g.dy) * 1.25,
        onMoveShouldSetPanResponderCapture: (_, g) =>
          g.dx > 20 && Math.abs(g.dx) > Math.abs(g.dy) * 1.35,
        onPanResponderTerminationRequest: () => false,
        // O gesto só é reconhecido depois de uns 20px: conta a partir dali, senão a tela pula.
        onPanResponderGrant: (_, g) => {
          inicio.current = g.dx;
        },
        onPanResponderMove: (_, g) => arrasto?.mover(g.dx - inicio.current),
        onPanResponderRelease: (_, g) => {
          if (arrasto) arrasto.soltar(g.dx - inicio.current, g.vx);
          else if (g.dx > 48 || g.vx > 0.3) openMenu?.();
        },
        onPanResponderTerminate: (_, g) => {
          if (arrasto) arrasto.soltar(g.dx - inicio.current, g.vx);
          else if (g.dx > 48 || g.vx > 0.3) openMenu?.();
        },
      }),
    [openMenu, arrasto],
  );

  return (
    <View
      style={[styles.edgeSwipe, { top, bottom: getTabBarHeight(insets.bottom) }]}
      {...pan.panHandlers}
    />
  );
}

export default function BottomTabNavigator() {
  const { canSeePonto } = usePermissions();
  const [activeTab, setActiveTab] = useState('Home');
  const { unreadByKind, markKindRead } = useNotifications();

  // Abrir a aba (ou receber atualização com ela aberta) apaga a bolinha dela.
  useEffect(() => {
    const kind = TAB_KIND[activeTab];
    if (kind && unreadByKind[kind] > 0) markKindRead(kind);
  }, [activeTab, unreadByKind, markKindRead]);

  return (
    <View style={styles.root}>
      <AppHeader showChat />
      {Platform.OS === 'ios' && !Platform.isPad ? (
        <IosNativeTabs onTabChange={setActiveTab} />
      ) : (
        <AndroidLucideTabs onTabChange={setActiveTab} />
      )}
      <EdgeMenuSwipe />
      {canSeePonto ? <DraggablePunchFab /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  edgeSwipe: { position: 'absolute', left: 0, width: 28, zIndex: 12 },
});
