import React from 'react';
import { View, Platform, Animated, Easing, StatusBar as RNStatusBar } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { navigationRef } from './src/navigation/navigationRef';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppToastHost, RootOverlayToastHost } from './src/components/AppToast';

import LoginScreen from './src/screens/LoginScreen';
import PunchScreen from './src/screens/PunchScreen';
import TimeRecordsScreen from './src/screens/TimeRecordsScreen';
import FuelRequestsScreen from './src/screens/FuelRequestsScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import PncpLicitacoesScreen from './src/screens/PncpLicitacoesScreen';
import AgendaScreen from './src/screens/AgendaScreen';
import ContractsScreen from './src/screens/ContractsScreen';
import FichasDemandaScreen from './src/screens/FichasDemandaScreen';
import ContractSummaryScreen from './src/screens/ContractSummaryScreen';
import DiarioObraListScreen from './src/screens/diarioObra/DiarioObraListScreen';
import DiarioObraEditorScreen from './src/screens/diarioObra/DiarioObraEditorScreen';
import KanbanBoardsScreen from './src/screens/kanban/KanbanBoardsScreen';
import KanbanBoardScreen from './src/screens/kanban/KanbanBoardScreen';
import KanbanCardScreen from './src/screens/kanban/KanbanCardScreen';
import DpRequestsScreen from './src/screens/DpRequestsScreen';
import GestaoOsDetailScreen from './src/screens/GestaoOsDetailScreen';
import GestaoOsQrScreen from './src/screens/GestaoOsQrScreen';
import GestaoOsUnplannedScreen from './src/screens/GestaoOsUnplannedScreen';
import FieldAssistantScreen from './src/screens/FieldAssistantScreen';
import ConversasScreen from './src/screens/chat/ConversasScreen';
import ConversaScreen from './src/screens/chat/ConversaScreen';
import DadosMensagemScreen from './src/screens/chat/DadosMensagemScreen';
import EmpreitaHomeScreen from './src/screens/empreiteiro/EmpreitaHomeScreen';
import EmpreitaServicoScreen from './src/screens/empreiteiro/EmpreitaServicoScreen';
import AuthBrandSplash, { SPLASH_BG } from './src/components/AuthBrandSplash';
import AppUpdateGate from './src/components/AppUpdateGate';
import ThemeBackground, { ThemePatternFill } from './src/components/ThemeBackground';
import MenuEmpurrado from './src/components/Menu';
import ComBarraDeAudio from './src/chat/BarraDeAudio';

import BottomTabNavigator from './src/navigation/BottomTabNavigator';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import { ThemeProvider, useTheme, withLightTheme } from './src/context/ThemeContext';
import { NotificationsProvider } from './src/notifications/NotificationsContext';
import { CallProvider } from './src/calls/CallProvider';
import { useBatimentoDePresenca } from './src/chat/presenca';
import { ChromeVisibilityProvider } from './src/navigation/ChromeVisibilityContext';
import NotificationsSheet from './src/components/NotificationsSheet';
import { AuthPromptsHost } from './src/components/AuthPrompts';
import { useOfflineSync } from './src/hooks/useOfflineSync';
import { controleDoTeclado } from './src/lib/teclado';
import { usePreCarregarChat } from './src/chat/fotos';

export type RootStackParamList = {
  Login: undefined;
  Main: undefined;
  Punch: undefined;
  TimeRecords: undefined;
  FuelRequests: undefined;
  Profile: undefined;
  Pncp: undefined;
  Agenda: undefined;
  Tarefas: { filter?: 'today' | 'overdue' | 'starred' | 'all' } | undefined;
  Contratos: undefined;
  FichasDemanda: undefined;
  ContratoResumo: { id: string; name?: string };
  DiarioObra: undefined;
  DiarioObraEditor: {
    obraId: string;
    date: string;
    obraName?: string;
    contratoName?: string;
    /** OS escolhida na criação (só vale se o diário ainda não existir). */
    osDivSe?: string;
    osFolder?: string;
  };
  KanbanBoards: undefined;
  KanbanBoard: { departmentKey?: string; title?: string };
  KanbanCard: { cardId: string; departmentKey?: string };
  DpRequests: undefined;
  GestaoOsDetail: { id: string };
  GestaoOsQr: { token: string };
  GestaoOsUnplanned: undefined;
  FieldAssistant: undefined;
  Chat: undefined;
  ChatArquivadas: undefined;
  ChatConversa: { chatId: string };
  ChatDadosMensagem: { chatId: string; messageId: string };
  EmpreitaHome: undefined;
  EmpreitaServico: { linkId: string };
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const queryClient = new QueryClient();

const MIN_SPLASH_MS = 1200;

/**
 * As telas da pilha são transparentes (o padrão aparece atrás). Durante a animação de abrir/voltar,
 * duas telas transparentes ficam uma por cima da outra. Aqui cada página leva o próprio fundo opaco.
 */
function withOpaqueBackground<P extends object>(
  Screen: React.ComponentType<P>,
  // `navPad`: no Android a barra de navegação do celular (3 botões/gestos) fica por cima do app; a tela
  // termina acima dela. Fica de fora quem já cuida disso (abas) ou usa a tela inteira (câmera).
  { navPad = true }: { navPad?: boolean } = {},
) {
  function Wrapped(props: P) {
    const navInset = useSafeAreaInsets().bottom;
    return (
      <View style={{ flex: 1, paddingBottom: navPad && Platform.OS === 'android' ? navInset : 0 }}>
        <ThemePatternFill />
        <Screen {...props} />
      </View>
    );
  }
  Wrapped.displayName = `Opaque(${Screen.displayName ?? Screen.name ?? 'Screen'})`;
  return Wrapped;
}

/** Só a folga da barra de navegação do Android (sem o fundo opaco): telas de Empreitas. */
function withAndroidNavPad<P extends object>(Screen: React.ComponentType<P>) {
  function Padded(props: P) {
    const navInset = useSafeAreaInsets().bottom;
    return (
      <View style={{ flex: 1, paddingBottom: Platform.OS === 'android' ? navInset : 0 }}>
        <Screen {...props} />
      </View>
    );
  }
  Padded.displayName = `NavPad(${Screen.displayName ?? Screen.name ?? 'Screen'})`;
  return Padded;
}

const PaddedEmpreitaHomeScreen = withAndroidNavPad(EmpreitaHomeScreen);
const PaddedEmpreitaServicoScreen = withAndroidNavPad(EmpreitaServicoScreen);

// O login é sempre no tema claro, mesmo que a pessoa tenha usado o escuro dentro do app.
const LightLoginScreen = withLightTheme(LoginScreen);

const OpaqueBottomTabNavigator = withOpaqueBackground(BottomTabNavigator, { navPad: false });
const OpaquePunchScreen = withOpaqueBackground(PunchScreen);
const OpaqueDadosMensagemScreen = withOpaqueBackground(DadosMensagemScreen, { navPad: false });
const OpaqueTimeRecordsScreen = withOpaqueBackground(TimeRecordsScreen);
const OpaqueFuelRequestsScreen = withOpaqueBackground(FuelRequestsScreen);
const OpaqueProfileScreen = withOpaqueBackground(ProfileScreen);
const OpaquePncpLicitacoesScreen = withOpaqueBackground(PncpLicitacoesScreen);
const OpaqueAgendaScreen = withOpaqueBackground(AgendaScreen);
const OpaqueTarefasScreen = withOpaqueBackground(AgendaScreen);
const OpaqueContratosScreen = withOpaqueBackground(ContractsScreen);
const OpaqueFichasDemandaScreen = withOpaqueBackground(FichasDemandaScreen);
const OpaqueContratoResumoScreen = withOpaqueBackground(ContractSummaryScreen);
const OpaqueDiarioObraListScreen = withOpaqueBackground(DiarioObraListScreen);
const OpaqueDiarioObraEditorScreen = withOpaqueBackground(DiarioObraEditorScreen);
const OpaqueKanbanBoardsScreen = withOpaqueBackground(KanbanBoardsScreen);
const OpaqueKanbanBoardScreen = withOpaqueBackground(KanbanBoardScreen);
const OpaqueKanbanCardScreen = withOpaqueBackground(KanbanCardScreen);
const OpaqueDpRequestsScreen = withOpaqueBackground(DpRequestsScreen);
const OpaqueGestaoOsDetailScreen = withOpaqueBackground(GestaoOsDetailScreen);
const OpaqueGestaoOsQrScreen = withOpaqueBackground(GestaoOsQrScreen, { navPad: false });
const OpaqueGestaoOsUnplannedScreen = withOpaqueBackground(GestaoOsUnplannedScreen);
const OpaqueFieldAssistantScreen = withOpaqueBackground(FieldAssistantScreen);
const OpaqueConversasScreen = withOpaqueBackground(ConversasScreen);
const OpaqueConversaScreen = withOpaqueBackground(ConversaScreen);

function AppNavigator() {
  const { isAuthenticated, loading, user } = useAuth();
  const isEmpreiteiro = Boolean(user?.empreiteiro?.id);
  usePreCarregarChat(isAuthenticated && !isEmpreiteiro ? user?.id ?? null : null);
  const { isDark } = useTheme();
  const [minSplashDone, setMinSplashDone] = React.useState(false);
  const [bootFade] = React.useState(() => new Animated.Value(1));
  const [showBootSplash, setShowBootSplash] = React.useState(true);

  const navigationTheme = React.useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
          // Precisa ser transparente pra o ThemeBackground (padrão engenharia) aparecer
          // atrás das telas.
          background: 'transparent',
          card: 'transparent',
      },
    };
  }, [isDark]);

  React.useEffect(() => {
    const t = setTimeout(() => setMinSplashDone(true), MIN_SPLASH_MS);
    return () => clearTimeout(t);
  }, []);

  const bootReady = minSplashDone && !loading;

  React.useEffect(() => {
    if (!bootReady || !showBootSplash) return;

    if (isAuthenticated) {
      Animated.timing(bootFade, {
        toValue: 0,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => setShowBootSplash(false));
      return;
    }

    // Login: tira o splash sem fade (o Login já começa com a mesma frame).
    // Assim a logo não “pula” na passagem.
    setShowBootSplash(false);
  }, [bootReady, bootFade, isAuthenticated, showBootSplash]);

  // Deslogado: o próprio Login faz o papel de splash (fundo + logo pulsando) e, quando o app
  // fica pronto, a mesma logo sobe até o lugar dela — uma tela só, sem troca no meio.
  // Logado (ou ainda restaurando a sessão com token): splash comum até a Home.
  if (showBootSplash && !bootReady && isAuthenticated) {
    return <AuthBrandSplash />;
  }

  // Autenticado ainda com splash sumindo
  if (showBootSplash && isAuthenticated) {
    return (
      <ThemeBackground>
        <View style={{ flex: 1 }}>
          <NavigationContainer ref={navigationRef} theme={navigationTheme}>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
              {isEmpreiteiro ? (
                <Stack.Screen name="EmpreitaHome" component={PaddedEmpreitaHomeScreen} />
              ) : (
                <Stack.Screen name="Main" component={BottomTabNavigator} />
              )}
            </Stack.Navigator>
          </NavigationContainer>
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              opacity: bootFade,
              zIndex: 50,
            }}
          >
            <AuthBrandSplash />
          </Animated.View>
        </View>
      </ThemeBackground>
    );
  }

  const shell = (
    <View style={{ flex: 1, backgroundColor: isAuthenticated ? 'transparent' : SPLASH_BG }}>
      <NavigationContainer ref={navigationRef} theme={navigationTheme}>
        {isAuthenticated && isEmpreiteiro ? (
          // Login de empreiteiro: só a área de Empreitas (empreita, contratos de serviço, medições e equipe).
          <Stack.Navigator
            screenOptions={{
              headerShown: false,
              contentStyle: {
                backgroundColor: 'transparent',
              },
              animation: 'slide_from_right',
            }}
          >
            <Stack.Screen name="EmpreitaHome" component={PaddedEmpreitaHomeScreen} />
            <Stack.Screen name="EmpreitaServico" component={PaddedEmpreitaServicoScreen} />
          </Stack.Navigator>
        ) : isAuthenticated ? (
          <>
            <Stack.Navigator
              screenOptions={{
                headerShown: false,
                contentStyle: {
                  backgroundColor: 'transparent',
                },
                // iOS: transição nativa padrão (empurra/volta como qualquer app iOS); as telas têm fundo opaco.
                animation: Platform.OS === 'ios' ? 'default' : 'slide_from_right',
              }}
            >
              <Stack.Screen name="Main" component={OpaqueBottomTabNavigator} />
              <Stack.Screen name="Punch" component={OpaquePunchScreen} />
              <Stack.Screen name="TimeRecords" component={OpaqueTimeRecordsScreen} />
              <Stack.Screen name="FuelRequests" component={OpaqueFuelRequestsScreen} />
              <Stack.Screen name="Profile" component={OpaqueProfileScreen} />
              <Stack.Screen name="Pncp" component={OpaquePncpLicitacoesScreen} />
              <Stack.Screen name="Agenda" component={OpaqueAgendaScreen} />
              <Stack.Screen name="Tarefas" component={OpaqueTarefasScreen} />
              <Stack.Screen name="Contratos" component={OpaqueContratosScreen} />
              <Stack.Screen name="FichasDemanda" component={OpaqueFichasDemandaScreen} />
              <Stack.Screen name="ContratoResumo" component={OpaqueContratoResumoScreen} />
              <Stack.Screen name="DiarioObra" component={OpaqueDiarioObraListScreen} />
              <Stack.Screen name="DiarioObraEditor" component={OpaqueDiarioObraEditorScreen} />
              <Stack.Screen name="KanbanBoards" component={OpaqueKanbanBoardsScreen} />
              <Stack.Screen name="KanbanBoard" component={OpaqueKanbanBoardScreen} />
              <Stack.Screen name="KanbanCard" component={OpaqueKanbanCardScreen} />
              <Stack.Screen name="DpRequests" component={OpaqueDpRequestsScreen} />
              <Stack.Screen name="GestaoOsDetail" component={OpaqueGestaoOsDetailScreen} />
              <Stack.Screen name="GestaoOsQr" component={OpaqueGestaoOsQrScreen} />
              <Stack.Screen name="GestaoOsUnplanned" component={OpaqueGestaoOsUnplannedScreen} />
              <Stack.Screen name="FieldAssistant" component={OpaqueFieldAssistantScreen} />
              {/* Na lista, arrastar a conversa para a direita mostra Lida e Fixar: voltar pelo gesto,
                  só puxando da borda (o iOS 26 volta arrastando de qualquer ponto e roubava o arrasto). */}
              <Stack.Screen name="Chat" component={OpaqueConversasScreen} options={{ fullScreenGestureEnabled: false }} />
              {/* A mesma tela, só com as arquivadas: voltar (botão ou arrastando da borda) cai nas conversas. */}
              <Stack.Screen
                name="ChatArquivadas"
                component={OpaqueConversasScreen}
                options={{ fullScreenGestureEnabled: false }}
              />
              {/* Aqui arrastar para a direita responde a mensagem: voltar pelo gesto, só puxando da borda.
                  Sem isto o iOS 26 volta de tela arrastando de qualquer ponto. */}
              <Stack.Screen
                name="ChatConversa"
                component={OpaqueConversaScreen}
                options={{ fullScreenGestureEnabled: false }}
              />
              <Stack.Screen name="ChatDadosMensagem" component={OpaqueDadosMensagemScreen} />
            </Stack.Navigator>
            <NotificationsSheet />
          </>
        ) : (
          <Stack.Navigator
            screenOptions={{
              headerShown: false,
              contentStyle: {
                backgroundColor: SPLASH_BG,
              },
              animation: 'slide_from_right',
            }}
          >
            <Stack.Screen name="Login">
              {() => <LightLoginScreen fromBootSplash active={bootReady} />}
            </Stack.Screen>
          </Stack.Navigator>
        )}
      </NavigationContainer>
    </View>
  );

  if (isAuthenticated) {
    // O menu lateral fica por baixo; as telas deslizam para a direita para mostrá-lo.
    return (
      <MenuEmpurrado>
        {/* Barra verde de áudio tocando: fica dentro do cartão, então desliza junto com as telas. */}
        <ComBarraDeAudio>
          <ThemeBackground>{shell}</ThemeBackground>
        </ComBarraDeAudio>
      </MenuEmpurrado>
    );
  }

  return shell;
}

function OfflineSyncHost() {
  const { isAuthenticated } = useAuth();
  useOfflineSync(isAuthenticated);
  return null;
}

function StatusBarComponent() {
  const { isDark, colors } = useTheme();
  const { isAuthenticated, loading } = useAuth();
  const onAuthSurface = !loading && !isAuthenticated;
  const barStyle = onAuthSurface || isDark ? 'light' : 'dark';

  React.useEffect(() => {
    if (Platform.OS !== 'android') return;
    // SDK 58: o Android é sempre edge-to-edge (barras transparentes), então só o estilo dos ícones é ajustado.
    try {
      NavigationBar.setStyle(barStyle === 'light' ? 'light' : 'dark');
    } catch {
      // Expo Go / plataformas sem suporte nativo
    }
  }, [barStyle]);

  return <StatusBar style={barStyle} />;
}

/** Deixa a pessoa aparecer como online enquanto usa o app. */
function PresencaHost() {
  useBatimentoDePresenca();
  return null;
}

/**
 * O app já desenha por trás das barras do Android (edge-to-edge). Sem avisar a biblioteca do teclado,
 * ela põe uma margem própria no topo e embaixo e empurra todas as telas.
 */
function ProvedorDoTeclado({ children }: { children: React.ReactNode }) {
  const Provedor = controleDoTeclado?.KeyboardProvider;
  if (!Provedor) return <>{children}</>;
  return (
    <Provedor statusBarTranslucent navigationBarTranslucent preserveEdgeToEdge>
      {children}
    </Provedor>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ProvedorDoTeclado>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <AuthProvider>
              <NotificationsProvider>
                <ChromeVisibilityProvider>
                  <CallProvider>
                    <OfflineSyncHost />
                    <PresencaHost />
                    <AuthPromptsHost />
                    <AppNavigator />
                    <StatusBarComponent />
                    <AppToastHost />
                    <AppUpdateGate />
                    <RootOverlayToastHost />
                  </CallProvider>
                </ChromeVisibilityProvider>
              </NotificationsProvider>
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
      </ProvedorDoTeclado>
    </GestureHandlerRootView>
  );
}
