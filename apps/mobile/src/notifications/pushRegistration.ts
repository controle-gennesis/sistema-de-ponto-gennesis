import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Platform } from 'react-native';
import { buildApiUrl } from '../config/api';
import { getPushToken } from './systemNotifications';
import { aoTokenVoip, registrarVoip } from '../../modules/ligacao-callkit';
import { podeTelaCheia, abrirAjusteTelaCheia } from '../../modules/ligacao-recebendo';

const LAST_TOKEN_KEY = '@push_token_registered';
const VOIP_TOKEN_KEY = '@push_voip_token_registered';
const AVISO_TELA_CHEIA_KEY = '@aviso_tela_cheia_ligacao';

async function authHeaders() {
  const token = await AsyncStorage.getItem('token');
  if (!token) return null;
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

/** Este aparelho já recebe push do servidor (então não precisa de notificação local duplicada). */
export async function hasRegisteredPushToken(): Promise<boolean> {
  try {
    return !!(await AsyncStorage.getItem(LAST_TOKEN_KEY));
  } catch {
    return false;
  }
}

/** Registra o token de push deste aparelho na conta logada (silencioso: nunca lança). */
export async function registerPushTokenWithServer(): Promise<void> {
  try {
    const pushToken = await getPushToken();
    if (!pushToken) return;
    const headers = await authHeaders();
    if (!headers) return;
    const res = await fetch(buildApiUrl('/api/push-tokens'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ token: pushToken, platform: Platform.OS }),
    });
    if (res.ok) await AsyncStorage.setItem(LAST_TOKEN_KEY, pushToken);
  } catch {
    // sem rede agora: tenta de novo na próxima abertura
  }
}

/** Tira este aparelho da conta que está saindo (chamar ANTES de apagar o token de sessão). */
export async function unregisterPushTokenFromServer(): Promise<void> {
  try {
    const voip = await AsyncStorage.getItem(VOIP_TOKEN_KEY);
    if (voip) {
      const h = await authHeaders();
      if (h) await fetch(buildApiUrl('/api/push-tokens/voip'), { method: 'DELETE', headers: h, body: JSON.stringify({ token: voip }) });
      await AsyncStorage.removeItem(VOIP_TOKEN_KEY);
    }
  } catch {
    // o servidor também limpa o endereço que falhar
  }
  try {
    const pushToken = await AsyncStorage.getItem(LAST_TOKEN_KEY);
    if (!pushToken) return;
    const headers = await authHeaders();
    if (headers) {
      await fetch(buildApiUrl('/api/push-tokens'), {
        method: 'DELETE',
        headers,
        body: JSON.stringify({ token: pushToken }),
      });
    }
    await AsyncStorage.removeItem(LAST_TOKEN_KEY);
  } catch {
    // ignora: o servidor também limpa token morto no primeiro envio que falhar
  }
}

async function enviarVoip(token: string) {
  try {
    const headers = await authHeaders();
    if (!headers) return;
    const res = await fetch(buildApiUrl('/api/push-tokens/voip'), { method: 'POST', headers, body: JSON.stringify({ token }) });
    if (res.ok) await AsyncStorage.setItem(VOIP_TOKEN_KEY, token);
  } catch {
    // tenta de novo na próxima abertura
  }
}

/**
 * iPhone: registra o endereço do aviso de ligação (VoIP push), que abre a tela nativa de ligação com o
 * app fechado. Devolve a função que para de ouvir mudanças do endereço. Fora do iPhone não faz nada.
 */
export function iniciarRegistroVoip(): () => void {
  if (Platform.OS !== 'ios') return () => undefined;
  const atual = registrarVoip();
  if (atual) void enviarVoip(atual);
  return aoTokenVoip((token) => void enviarVoip(token));
}

/** Android 14+: sem a permissão de tela cheia a ligação aparece só como notificação. Avisa uma vez. */
export async function avisarPermissaoTelaCheia(): Promise<void> {
  try {
    if (Platform.OS !== 'android' || podeTelaCheia()) return;
    if (await AsyncStorage.getItem(AVISO_TELA_CHEIA_KEY)) return;
    await AsyncStorage.setItem(AVISO_TELA_CHEIA_KEY, '1');
    Alert.alert(
      'Ligações em tela cheia',
      'Para as ligações abrirem na tela, mesmo com o celular bloqueado, libere "Notificações em tela cheia" para o app.',
      [
        { text: 'Agora não', style: 'cancel' },
        { text: 'Abrir ajustes', onPress: () => abrirAjusteTelaCheia() },
      ],
    );
  } catch {
    // sem o aviso a ligação segue normal
  }
}
