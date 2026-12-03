import api from '@/lib/api';

/** Quem ativou os avisos neste navegador (para reativar depois de um novo login). */
const CHAVE = 'conecta:web-push-user';

export type EstadoWebPush = 'carregando' | 'sem-suporte' | 'sem-servidor' | 'bloqueado' | 'desligado' | 'ligado';

export function webPushSuportado(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function lerUsuario(): string {
  try {
    return localStorage.getItem(CHAVE) || '';
  } catch {
    return '';
  }
}

function gravarUsuario(userId: string | null) {
  try {
    if (userId) localStorage.setItem(CHAVE, userId);
    else localStorage.removeItem(CHAVE);
  } catch {
    /* navegador sem armazenamento */
  }
}

function paraBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const bin = window.atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function chavePublica(): Promise<string | null> {
  const res = await api.get('/push-tokens/web/public-key');
  return res.data?.data?.publicKey ?? null;
}

async function inscricaoAtual(): Promise<PushSubscription | null> {
  const registro = await navigator.serviceWorker.getRegistration('/');
  return (await registro?.pushManager.getSubscription()) ?? null;
}

async function inscrever(publicKey: string) {
  // O service worker precisa saber o endereço do servidor para responder pelo próprio aviso.
  await navigator.serviceWorker.register(`/sw-push.js?api=${encodeURIComponent(api.defaults.baseURL ?? '')}`);
  const registro = await navigator.serviceWorker.ready;
  const subscription =
    (await registro.pushManager.getSubscription()) ??
    (await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: paraBytes(publicKey) }));
  await api.post('/push-tokens/web', { subscription: subscription.toJSON() });
}

/** Estado atual; reativa sozinho para quem já tinha ligado neste navegador. */
export async function sincronizarWebPush(userId: string): Promise<EstadoWebPush> {
  if (!webPushSuportado()) return 'sem-suporte';
  const publicKey = await chavePublica();
  if (!publicKey) return 'sem-servidor';
  if (Notification.permission === 'denied') return 'bloqueado';
  if (Notification.permission !== 'granted' || lerUsuario() !== userId) return 'desligado';
  await inscrever(publicKey);
  return 'ligado';
}

export async function ligarWebPush(userId: string): Promise<EstadoWebPush> {
  if (!webPushSuportado()) return 'sem-suporte';
  // A permissão precisa ser pedida direto no clique, antes de qualquer espera de rede.
  const permissao = await Notification.requestPermission();
  if (permissao !== 'granted') return permissao === 'denied' ? 'bloqueado' : 'desligado';
  const publicKey = await chavePublica();
  if (!publicKey) return 'sem-servidor';
  await inscrever(publicKey);
  gravarUsuario(userId);
  return 'ligado';
}

export async function desligarWebPush(): Promise<EstadoWebPush> {
  const subscription = await inscricaoAtual();
  if (subscription) {
    await api.delete('/push-tokens/web', { data: { endpoint: subscription.endpoint } }).catch(() => undefined);
    await subscription.unsubscribe();
  }
  gravarUsuario(null);
  return 'desligado';
}

/**
 * Na tela de login (saiu da conta): este navegador deixa de receber os avisos de quem saiu.
 * A preferência fica guardada e volta quando a mesma pessoa entrar de novo.
 */
export async function pausarWebPushAoSair() {
  if (!webPushSuportado()) return;
  try {
    await (await inscricaoAtual())?.unsubscribe();
  } catch {
    /* sem inscrição */
  }
}
