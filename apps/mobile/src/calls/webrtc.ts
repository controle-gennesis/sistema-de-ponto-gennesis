import { NativeModules, Platform } from 'react-native';

/**
 * As ligações dependem de código nativo. Num build antigo do app ele não existe, e importar a
 * biblioteca direto derrubaria o app; por isso ela só é carregada quando o módulo está lá.
 */
export const chamadasDisponiveis = Platform.OS !== 'web' && !!NativeModules.WebRTCModule;

export const webrtc: typeof import('react-native-webrtc') | null = chamadasDisponiveis
  ? require('react-native-webrtc')
  : null;

/** Viva-voz, toque de chamada e tela acesa. */
export const audioDaChamada: typeof import('react-native-incall-manager').default | null =
  chamadasDisponiveis && NativeModules.InCallManager ? require('react-native-incall-manager').default : null;
