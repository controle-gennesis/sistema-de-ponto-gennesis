import { Platform, TurboModuleRegistry } from 'react-native';

/**
 * Controle do teclado no Android (a conversa do chat usa). Depende de código nativo: num build antigo
 * do app ele não existe, e importar a biblioteca direto derrubaria o app. No iPhone não é usado.
 */
export const controleDoTeclado: typeof import('react-native-keyboard-controller') | null =
  Platform.OS === 'android' && TurboModuleRegistry.get('KeyboardController')
    ? require('react-native-keyboard-controller')
    : null;
