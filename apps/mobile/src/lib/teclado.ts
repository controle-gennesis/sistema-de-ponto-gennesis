import { useEffect, useState } from 'react';
import { Keyboard, Platform, TurboModuleRegistry } from 'react-native';

/**
 * Controle do teclado no Android (a conversa do chat usa). Depende de código nativo: num build antigo
 * do app ele não existe, e importar a biblioteca direto derrubaria o app. No iPhone não é usado.
 */
export const controleDoTeclado: typeof import('react-native-keyboard-controller') | null =
  Platform.OS === 'android' && TurboModuleRegistry.get('KeyboardController')
    ? require('react-native-keyboard-controller')
    : null;

/**
 * Android: altura do teclado aberto (0 fechado). Com a tela de borda a borda, o Android não encolhe a
 * janela quando o teclado abre, e o KeyboardAvoidingView não resolve; quem precisa subir usa isto.
 * No iPhone devolve sempre 0 (lá o KeyboardAvoidingView já cuida).
 */
export function useAlturaDoTecladoAndroid() {
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const eventos = controleDoTeclado?.KeyboardEvents;
    if (eventos) {
      const abre = eventos.addListener('keyboardWillShow', (e) => setAltura(e.height));
      const fecha = eventos.addListener('keyboardWillHide', () => setAltura(0));
      return () => {
        abre.remove();
        fecha.remove();
      };
    }
    const abre = Keyboard.addListener('keyboardDidShow', (e) => setAltura(e.endCoordinates.height));
    const fecha = Keyboard.addListener('keyboardDidHide', () => setAltura(0));
    return () => {
      abre.remove();
      fecha.remove();
    };
  }, []);
  return altura;
}
