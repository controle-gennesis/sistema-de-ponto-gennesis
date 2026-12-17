import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Image,
  ScrollView,
  Animated,
  Pressable,
  Linking,
  Modal,
  Dimensions,
  Easing,
  Alert,
  Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { Eye, EyeOff, UserRound, Lock, Check, ScanFace } from 'lucide-react-native';
import Toast from 'react-native-toast-message';
import { useAuth, LAST_FIRST_NAME_KEY } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeLoginIdentifierInput } from '../lib/cpf';
import { requestBiometricOffer } from '../components/AuthPrompts';
import { SPLASH_BG, SPLASH_LOGO_SIZE, SplashColorCover, useSplashIntro } from '../components/AuthBrandSplash';
import AuthGradientBackground from '../components/AuthGradientBackground';
import ForgotPasswordModal from '../components/ForgotPasswordModal';

const SUPPORT_WHATSAPP = '5561981622021';
const TERMOS_URL = 'https://gennesisattendance.blogspot.com/p/termos-e-condicoes-gennesis-attendance.html';
const PRIVACIDADE_URL = 'https://gennesisattendance.blogspot.com/p/politica-de-privacidade-gennesis.html';
const SUPPORT_URL = `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(
  'Olá! Esqueci minha senha do sistema Gennesis e preciso de ajuda para alterar.',
)}`;

const { height: SCREEN_H } = Dimensions.get('window');
const LOGO_SIZE = SPLASH_LOGO_SIZE;
const BRAND = '#ce3736';
const SHEET_TOP = Math.round(SCREEN_H * 0.4);
/** Distância entre o rodapé e o teclado: a mesma que há entre o botão Entrar e o rodapé (styles.footer.marginTop). */
const FOOTER_GAP = 28;
/** Só no Android: quanto o painel sobe a menos com o teclado aberto (ajuste fino da distância até o teclado). */
const ANDROID_KB_TRIM = 34;
const TITLES_BLOCK_H = 58;
// Sheet fora da tela (com folga pra sombra) enquanto a tela faz o papel de splash.
const SHEET_OFFSCREEN_TOP = SCREEN_H + 48;

function greetingPrefix() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

type Props = {
  fromBootSplash?: boolean;
  /**
   * `false` = a tela fica como splash (fundo + logo pulsando no centro, nada mais). Ao virar
   * `true` a MESMA logo sobe até o lugar dela no Login. Uma instância só, sem troca de tela.
   */
  active?: boolean;
};

export default function LoginScreen({ fromBootSplash = true, active = true }: Props) {
  const [greeting] = useState(greetingPrefix);
  const [firstName, setFirstName] = useState('');
  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(LAST_FIRST_NAME_KEY)
      .then((name) => {
        const clean = String(name || '').trim();
        if (alive && clean) {
          setFirstName(clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase());
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const logoPulse = useRef(new Animated.Value(1)).current;
  const { cover: splashCover, logoOpacity: logoIntroOpacity, logoIntro } = useSplashIntro();
  const hidNativeSplash = useRef(false);
  const hideNativeSplash = () => {
    if (hidNativeSplash.current) return;
    hidNativeSplash.current = true;
    void SplashScreen.hideAsync().catch(() => {});
  };
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  const showHelpRefSync = (value: boolean) => {
    showHelpRef.current = value;
    setShowHelp(value);
  };
  const [focusedField, setFocusedField] = useState<'identifier' | 'password' | null>(null);
  const [error, setError] = useState('');
  const [introDone, setIntroDone] = useState(false);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  /** Altura real do conteúdo do formulário (para o sheet subir só o necessário com o teclado). */
  const contentHeightRef = useRef(0);
  const {
    login,
    loginWithBiometrics,
    biometric,
    enableBiometrics,
    refreshBiometric,
    isAuthenticated,
  } = useAuth();
  const insets = useSafeAreaInsets();
  const [bioLoading, setBioLoading] = useState(false);
  const bioPrompted = useRef(false);
  const bioInFlight = useRef(false);
  // Anima só o `top` do sheet (JS). O translateY da intro fica num filho — sem conflito.
  const sheetTopAnim = useRef(new Animated.Value(SHEET_OFFSCREEN_TOP)).current;
  const sheetTopAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const showHelpRef = useRef(false);

  useEffect(() => {
    void refreshBiometric();
  }, [refreshBiometric]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const runTop = (toValue: number, duration: number) => {
      if (!activeRef.current) return;
      sheetTopAnimRef.current?.stop();
      sheetTopAnimRef.current = Animated.timing(sheetTopAnim, {
        toValue,
        duration,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        useNativeDriver: false,
      });
      sheetTopAnimRef.current.start();
    };

    const onShow = Keyboard.addListener(showEvt, (e) => {
      // Teclado aberto pela tela "Esqueceu a senha?": o formulário daqui não deve subir junto.
      if (showHelpRef.current) return;
      const kb = e.endCoordinates.height;
      // Expande o sheet pra cima, mantendo o formulário acima do teclado.
      // Usa a altura real do conteúdo (sem o espaço da barra inferior, que o teclado cobre), em vez de
      // um valor fixo: assim o rodapé fica logo acima do teclado, sem sobrar espaço.
      const contentH = contentHeightRef.current
        ? contentHeightRef.current + FOOTER_GAP - (Platform.OS === 'android' ? ANDROID_KB_TRIM : 0)
        : Math.min(440, SCREEN_H * 0.58);
      const nextTop = Math.max(insets.top + 12, SCREEN_H - kb - Math.min(contentH, SCREEN_H * 0.7));
      runTop(nextTop, Platform.OS === 'ios' ? 260 : 300);
      if (Platform.OS === 'android') {
        setTimeout(() => {
          scrollRef.current?.scrollTo({ y: 0, animated: true });
        }, 100);
      }
    });

    const onHide = Keyboard.addListener(hideEvt, () => {
      runTop(SHEET_TOP, Platform.OS === 'ios' ? 220 : 260);
    });

    return () => {
      onShow.remove();
      onHide.remove();
      sheetTopAnimRef.current?.stop();
    };
  }, [insets.top, insets.bottom, sheetTopAnim]);

  const progress = useRef(new Animated.Value(0)).current;
  const titlesAnim = useRef(new Animated.Value(0)).current;

  // Splash: só a logo, no mesmo ponto do AuthBrandSplash (centro da tela).
  const logoTopSplash = (SCREEN_H - LOGO_SIZE) / 2;

  // Final: logo + textos centralizados na faixa vermelha acima do sheet.
  const brandFinalH = LOGO_SIZE + 12 + TITLES_BLOCK_H;
  const redBand = SHEET_TOP - insets.top;
  const logoTopFinal = insets.top + Math.max(10, (redBand - brandFinalH) / 2);
  const logoTravel = logoTopFinal - logoTopSplash;

  // Fase de splash: logo pulsando no centro. Só solta o splash nativo com o fundo já decodificado.
  useEffect(() => {
    const fallback = setTimeout(hideNativeSplash, 400);
    return () => clearTimeout(fallback);
  }, []);

  useEffect(() => {
    if (active) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(logoPulse, {
          toValue: 1.04,
          duration: 900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(logoPulse, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active, logoPulse]);

  useEffect(() => {
    if (!active) return;
    const delay = fromBootSplash ? 160 : 900;
    const timer = setTimeout(() => {
      Animated.parallel([
        Animated.timing(sheetTopAnim, {
          toValue: SHEET_TOP,
          duration: 1200,
          easing: Easing.bezier(0.16, 1, 0.3, 1),
          useNativeDriver: false,
        }),
        // Assenta a logo em escala 1 enquanto ela sobe.
        Animated.timing(logoPulse, {
          toValue: 1,
          duration: 500,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(progress, {
          toValue: 1,
          duration: 1200,
          easing: Easing.bezier(0.16, 1, 0.3, 1),
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.delay(420),
          Animated.timing(titlesAnim, {
            toValue: 1,
            duration: 680,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]).start(({ finished }) => {
        if (finished) setIntroDone(true);
      });
    }, delay);
    return () => clearTimeout(timer);
  }, [active, fromBootSplash, progress, titlesAnim, logoPulse, sheetTopAnim]);

  const logoTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, logoTravel],
  });

  // Faixa vermelha final (até um pouco abaixo do topo do sheet, p/ cobrir as curvas).
  const bgFinalScale = Math.min(1, (SHEET_TOP + 60) / SCREEN_H);
  const bgScaleY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, bgFinalScale],
  });
  // scaleY escala pelo centro; compensa pra manter o topo da imagem fixo.
  const bgTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, (SCREEN_H / 2) * (bgFinalScale - 1)],
  });

  const titlesOpacity = titlesAnim;

  const titlesTranslateY = titlesAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [10, 0],
  });

  const canSubmit = identifier.trim().length > 0 && password.length > 0 && !loading && !bioLoading;
  const { isDark } = useTheme();
  const accent = isDark ? '#f87171' : BRAND;
  const styles = useMemo(() => getStyles(insets.bottom, isDark), [insets.bottom, isDark]);
  const showBiometric = biometric.enabled && biometric.available;

  const offerBiometrics = (id: string, pass: string) => {
    if (!biometric.available || biometric.enabled) return;
    // O convite é uma janela do app (na raiz): o login some assim que a sessão abre.
    requestBiometricOffer(id, pass);
  };

  const handleBiometricLogin = async () => {
    if (bioInFlight.current || isAuthenticated) return;
    bioInFlight.current = true;
    bioPrompted.current = true;
    setError('');
    setBioLoading(true);
    try {
      await loginWithBiometrics();
    } catch (err: any) {
      setError(err?.message || 'Não foi possível entrar com biometria.');
    } finally {
      setBioLoading(false);
      bioInFlight.current = false;
    }
  };

  useEffect(() => {
    // Pede o Face ID assim que a tela fica ativa, por cima da animação de entrada — antes
    // esperava a intro terminar + 700ms (~2s a mais).
    if (isAuthenticated || !active || !showBiometric || bioPrompted.current) return;
    const t = setTimeout(() => {
      if (isAuthenticated || bioPrompted.current || bioInFlight.current) return;
      void handleBiometricLogin();
    }, 250);
    return () => clearTimeout(t);
  }, [active, showBiometric, isAuthenticated]);

  const handleLogin = async () => {
    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setError('Preencha e-mail, CPF ou CNPJ e a senha.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      await login(trimmedIdentifier, password, rememberMe);
      offerBiometrics(trimmedIdentifier, password);
    } catch (err: any) {
      const message = String(err?.message || '');
      if (
        message.toLowerCase().includes('credenciais') ||
        message.toLowerCase().includes('incorret')
      ) {
        setError('E-mail, CPF ou senha incorretos.');
      } else {
        setError(message || 'Não foi possível entrar. Tente de novo.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.root} onLayout={hideNativeSplash}>
      <StatusBar style="light" />
      {/* O degradê encolhe junto com a faixa vermelha, pra aparecer inteiro acima do sheet. */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bgImage,
          { transform: [{ translateY: bgTranslateY }, { scaleY: bgScaleY }] },
        ]}
      >
        <AuthGradientBackground />
      </Animated.View>
      <SplashColorCover opacity={splashCover} />

      <Animated.View
        pointerEvents="none"
        style={[
          styles.brandStage,
          {
            top: logoTopSplash,
            transform: [{ translateY: logoTranslateY }],
          },
        ]}
      >
        <Animated.View style={{ opacity: logoIntroOpacity, transform: [{ scale: Animated.multiply(logoPulse, logoIntro) }] }}>
          <Image
            source={require('../../assets/logo-auth.png')}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="Gennesis"
          />
        </Animated.View>
        <Animated.View
          style={[
            styles.titles,
            {
              opacity: titlesOpacity,
              transform: [{ translateY: titlesTranslateY }],
            },
          ]}
        >
          <Text style={styles.headline}>{firstName ? `${greeting}, ${firstName}!` : `${greeting}, seja bem-vindo!`}</Text>
          <Text style={styles.subheadline}>Entre na sua conta para continuar</Text>
        </Animated.View>
      </Animated.View>

      {/* O sheet inteiro (fundo branco incluso) fica fora da tela na fase de splash; a intro
          anima o `top` dele (JS, o mesmo valor que o teclado usa). */}
      <Animated.View style={[styles.sheet, { top: sheetTopAnim }]}>
        <View style={styles.flex}>
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 24 : 0}
          >
          <ScrollView
            ref={scrollRef}
            style={styles.flex}
            contentContainerStyle={styles.sheetScroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <View style={styles.formFields}>
              <View style={styles.inputContainer}>
                <View style={styles.fieldIcon}>
                  <UserRound size={20} color="#9ca3af" />
                </View>
                <TextInput
                  style={[
                    styles.input,
                    styles.inputWithIcon,
                    focusedField === 'identifier' && styles.inputFocused,
                  ]}
                  value={identifier}
                  onChangeText={(v) => {
                    setIdentifier(normalizeLoginIdentifierInput(v));
                    if (error) setError('');
                  }}
                  placeholder="E-mail, CPF ou CNPJ"
                  keyboardType="default"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username"
                  textContentType="username"
                  returnKeyType="next"
                  onSubmitEditing={() => passwordRef.current?.focus()}
                  blurOnSubmit={false}
                  placeholderTextColor="#9ca3af"
                  onFocus={() => setFocusedField('identifier')}
                  onBlur={() => setFocusedField(null)}
                  editable={!loading && introDone}
                />
              </View>

              <View style={styles.inputContainer}>
                <View style={styles.fieldIcon}>
                  <Lock size={20} color="#9ca3af" />
                </View>
                <TextInput
                  ref={passwordRef}
                  style={[
                    styles.input,
                    styles.inputWithIcon,
                    styles.inputWithEye,
                    focusedField === 'password' && styles.inputFocused,
                  ]}
                  value={password}
                  onChangeText={(v) => {
                    setPassword(v);
                    if (error) setError('');
                  }}
                  placeholder="Senha"
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="password"
                  textContentType="password"
                  returnKeyType="go"
                  onSubmitEditing={() => {
                    if (canSubmit) void handleLogin();
                  }}
                  placeholderTextColor="#9ca3af"
                  onFocus={() => {
                    setFocusedField('password');
                    if (Platform.OS === 'android') {
                      // Mantém e-mail + senha visíveis (não rola até o rodapé).
                      setTimeout(() => scrollRef.current?.scrollTo({ y: 48, animated: true }), 100);
                    }
                  }}
                  onBlur={() => setFocusedField(null)}
                  editable={!loading && introDone}
                />
                <TouchableOpacity
                  style={styles.eyeButton}
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={10}
                  accessibilityLabel={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showPassword ? (
                    <EyeOff size={20} color={isDark ? '#9ca3af' : '#6b7280'} />
                  ) : (
                    <Eye size={20} color={isDark ? '#9ca3af' : '#6b7280'} />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.metaRow}>
              <Pressable
                style={styles.rememberRow}
                onPress={() => setRememberMe((v) => !v)}
                hitSlop={6}
              >
                <View style={[styles.checkbox, rememberMe && styles.checkboxOn]}>
                  {rememberMe ? <Check size={12} color="#fff" strokeWidth={3} /> : null}
                </View>
                <Text style={styles.rememberText}>Lembrar-me</Text>
              </Pressable>
              <Pressable onPress={() => showHelpRefSync(true)} hitSlop={8}>
                <Text style={styles.forgot}>Esqueceu a senha?</Text>
              </Pressable>
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <TouchableOpacity
              style={[styles.button, !canSubmit && styles.buttonOff]}
              onPress={handleLogin}
              disabled={!canSubmit}
              activeOpacity={0.9}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={[styles.buttonText, !canSubmit && styles.buttonTextOff]}>
                  Entrar
                </Text>
              )}
            </TouchableOpacity>

            {showBiometric ? (
              <TouchableOpacity
                style={styles.bioButton}
                onPress={() => void handleBiometricLogin()}
                disabled={loading || bioLoading}
                activeOpacity={0.9}
              >
                {bioLoading ? (
                  <ActivityIndicator color={accent} />
                ) : (
                  <>
                    <ScanFace size={18} color={accent} strokeWidth={2.2} />
                    <Text style={styles.bioButtonText}>Entrar com {biometric.label}</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : null}

            <Text
              style={styles.footer}
              onLayout={(e) => {
                // Fim real do conteúdo (o ScrollView estica o conteúdo até a base, então não dá pra medir por ele).
                contentHeightRef.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
              }}
            >
              Ao entrar, você concorda com os{' '}
              <Text style={styles.footerLink} onPress={() => void Linking.openURL(TERMOS_URL)}>
                Termos e Condições
              </Text>{' '}
              e a{' '}
              <Text style={styles.footerLink} onPress={() => void Linking.openURL(PRIVACIDADE_URL)}>
                Política de Privacidade
              </Text>
              {'\n'}© {new Date().getFullYear()} Gennesis Conecta
            </Text>
          </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Animated.View>

      <ForgotPasswordModal
        visible={showHelp}
        onClose={() => showHelpRefSync(false)}
        isDark={isDark}
        initialIdentifier={identifier}
        onContactSupport={() => {
          void Linking.openURL(SUPPORT_URL);
          showHelpRefSync(false);
        }}
        onDone={(id) => {
          setIdentifier(id);
          setPassword('');
          setError('');
        }}
      />
    </View>
  );
}

const getStyles = (bottomInset: number, isDark: boolean) => {
  // Folha do formulário: clara por padrão, escura quando o tema do app é escuro.
  const C = {
    sheet: isDark ? '#111827' : '#ffffff',
    inputBorder: isDark ? '#374151' : '#e5e7eb',
    inputBg: isDark ? '#1f2937' : '#ffffff',
    inputText: isDark ? '#f9fafb' : '#111827',
    checkBorder: isDark ? '#4b5563' : '#d1d5db',
    checkBg: isDark ? '#1f2937' : '#ffffff',
    rememberText: isDark ? '#d1d5db' : '#4b5563',
    buttonOff: isDark ? 'rgba(206,55,54,0.5)' : '#e5e7eb',
    buttonTextOff: isDark ? 'rgba(255,255,255,0.75)' : '#9ca3af',
    accentText: isDark ? '#f87171' : BRAND,
    bioBg: isDark ? '#111827' : '#ffffff',
  };
  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: SPLASH_BG,
    },
    flex: {
      flex: 1,
    },
    bgImage: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: SCREEN_H,
    },
    brandStage: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center',
      zIndex: 3,
    },
    logo: {
      width: LOGO_SIZE,
      height: LOGO_SIZE,
    },
    titles: {
      position: 'absolute',
      top: LOGO_SIZE + 12,
      left: 24,
      right: 24,
      alignItems: 'center',
    },
    headline: {
      fontSize: 22,
      fontWeight: '700',
      letterSpacing: -0.3,
      color: '#ffffff',
      textAlign: 'center',
    },
    subheadline: {
      marginTop: 6,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '400',
      color: 'rgba(255,255,255,0.85)',
      textAlign: 'center',
    },
    sheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: C.sheet,
      borderTopLeftRadius: 32,
      borderTopRightRadius: 32,
      zIndex: 4,
      overflow: 'hidden',
      shadowColor: '#000',
      shadowOpacity: 0.18,
      shadowOffset: { width: 0, height: -6 },
      shadowRadius: 18,
      elevation: 10,
    },
    sheetScroll: {
      paddingHorizontal: 24,
      paddingTop: 28,
      paddingBottom: Math.max(bottomInset, 16) + 12,
      flexGrow: 1,
    },
    formFields: {
      gap: 18,
    },
    inputContainer: {
      position: 'relative',
      justifyContent: 'center',
    },
    fieldIcon: {
      position: 'absolute',
      left: 14,
      top: 0,
      bottom: 0,
      justifyContent: 'center',
      zIndex: 10,
    },
    input: {
      borderWidth: 1,
      borderColor: C.inputBorder,
      borderRadius: 10,
      paddingVertical: 14,
      paddingHorizontal: 16,
      fontSize: 16,
      color: C.inputText,
      backgroundColor: C.inputBg,
    },
    inputWithIcon: {
      paddingLeft: 42,
    },
    inputWithEye: {
      paddingRight: 45,
    },
    inputFocused: {
      borderColor: BRAND,
    },
    eyeButton: {
      position: 'absolute',
      right: 14,
      top: 0,
      bottom: 0,
      justifyContent: 'center',
      zIndex: 10,
    },
    metaRow: {
      marginTop: 16,
      marginBottom: 8,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    rememberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    checkbox: {
      width: 20,
      height: 20,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: C.checkBorder,
      backgroundColor: C.checkBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxOn: {
      backgroundColor: BRAND,
      borderColor: BRAND,
    },
    rememberText: {
      fontSize: 13,
      color: C.rememberText,
      fontWeight: '500',
    },
    forgot: {
      fontSize: 13,
      fontWeight: '600',
      color: C.accentText,
    },
    error: {
      marginTop: 8,
      marginBottom: 4,
      fontSize: 13,
      color: C.accentText,
    },
    button: {
      marginTop: 18,
      height: 54,
      borderRadius: 999,
      backgroundColor: BRAND,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonOff: {
      backgroundColor: C.buttonOff,
    },
    buttonText: {
      color: '#fff',
      fontSize: 16,
      fontWeight: '700',
      letterSpacing: 0.2,
    },
    buttonTextOff: {
      color: C.buttonTextOff,
    },
    bioButton: {
      marginTop: 12,
      height: 54,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: C.accentText,
      backgroundColor: C.bioBg,
      alignItems: 'center',
      justifyContent: 'center',
      flexDirection: 'row',
      gap: 8,
    },
    bioButtonText: {
      color: C.accentText,
      fontSize: 15,
      fontWeight: '700',
    },
    footer: {
      marginTop: FOOTER_GAP,
      textAlign: 'center',
      fontSize: 12,
      color: '#9ca3af',
      lineHeight: 19,
    },
    footerLink: {
      color: isDark ? '#f87171' : '#dc2626',
      fontWeight: '600',
      textDecorationLine: 'underline',
    },
  });
};
