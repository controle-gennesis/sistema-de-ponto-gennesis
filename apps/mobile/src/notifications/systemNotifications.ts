import Constants from 'expo-constants';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { ActivityNotification } from './activityStorage';

const ANDROID_CHANNEL_ID = 'gennesis-activity';
/** Os ids precisam bater com os que o servidor manda no push. */
const ANDROID_CHAT_CHANNEL_ID = 'chat';
const ANDROID_CALL_CHANNEL_ID = 'calls';

/** Botão "Responder" do aviso de mensagem. */
export const REPLY_ACTION = 'reply';

type NotificationResponseLike = {
  actionIdentifier?: string;
  userText?: string;
  notification: { request: { identifier?: string; content: { data?: Record<string, unknown> } } };
};

export type NotificationOpen = {
  data?: Record<string, unknown>;
  action?: string;
  /** Texto digitado no botão "Responder". */
  text?: string;
};

/** Conversa que está na tela agora: mensagem dela não precisa de aviso. */
let openChatId: string | null = null;

export function setOpenChat(chatId: string | null) {
  openChatId = chatId;
}

/** Expo Go: appOwnership === 'expo' (evita named export quebrado no Hermes). */
function isExpoGo() {
  // `appOwnership` pode vir vazio nas versões novas do Expo; `executionEnvironment` é o que diz de verdade.
  return Constants.appOwnership === 'expo' || Constants.executionEnvironment === 'storeClient';
}

/**
 * No Expo Go Android (SDK 53+), só importar `expo-notifications` dispara
 * addPushTokenListener e lança Error fatal. Local + push ficam só em dev/build nativo.
 */
/** No Android, a biblioteca precisa deste módulo nativo; se ele não existe (Expo Go), nem tenta carregar. */
function androidNotificationsNativeMissing(): boolean {
  if (Platform.OS !== 'android') return false;
  try {
    return requireOptionalNativeModule('ExpoTopicSubscriptionModule') == null;
  } catch {
    return true;
  }
}

const notificationsUnsupported =
  Platform.OS === 'android' && (isExpoGo() || androidNotificationsNativeMissing());

type NotificationsModule = {
  AndroidImportance: { HIGH: number; MAX: number };
  getPresentedNotificationsAsync: () => Promise<
    Array<{ request: { identifier: string; content: { data?: Record<string, unknown> } } }>
  >;
  dismissNotificationAsync: (identifier: string) => Promise<unknown>;
  getLastNotificationResponse?: () => NotificationResponseLike | null;
  clearLastNotificationResponse?: () => void;
  setNotificationHandler: (handler: {
    handleNotification: (notification: NotificationResponseLike['notification']) => Promise<{
      shouldShowBanner: boolean;
      shouldShowList: boolean;
      shouldPlaySound: boolean;
      shouldSetBadge: boolean;
    }>;
  }) => void;
  setNotificationChannelAsync: (id: string, opts: Record<string, unknown>) => Promise<unknown>;
  setNotificationCategoryAsync: (
    id: string,
    actions: Array<{ identifier: string; buttonTitle: string; options?: Record<string, unknown> }>,
  ) => Promise<unknown>;
  getPermissionsAsync: () => Promise<{ status: string }>;
  requestPermissionsAsync: () => Promise<{ status: string }>;
  scheduleNotificationAsync: (opts: Record<string, unknown>) => Promise<unknown>;
  setBadgeCountAsync: (count: number) => Promise<unknown>;
  getAllScheduledNotificationsAsync: () => Promise<
    Array<{ identifier: string; content?: { data?: Record<string, unknown> } }>
  >;
  cancelScheduledNotificationAsync: (identifier: string) => Promise<unknown>;
  addNotificationResponseReceivedListener: (
    listener: (response: NotificationResponseLike) => void,
  ) => { remove: () => void };
  getExpoPushTokenAsync: (opts: { projectId: string }) => Promise<{ data: string }>;
};

let Notifications: NotificationsModule | null = null;
let permissionsReady: Promise<boolean> | null = null;
let handlerConfigured = false;

function getNotifications(): NotificationsModule | null {
  if (notificationsUnsupported) return null;
  if (!Notifications) {
    try {
      // require lazy: evita carregar o módulo no Expo Go Android
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      Notifications = require('expo-notifications') as NotificationsModule;
    } catch {
      return null;
    }
  }
  return Notifications;
}

function ensureHandler(mod: NotificationsModule) {
  if (handlerConfigured) return;
  handlerConfigured = true;
  mod.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification?.request?.content?.data;
      const alreadyOnScreen = data?.type === 'chat' && data.chatId === openChatId;
      return {
        shouldShowBanner: !alreadyOnScreen,
        shouldShowList: !alreadyOnScreen,
        shouldPlaySound: !alreadyOnScreen,
        shouldSetBadge: !alreadyOnScreen,
      };
    },
  });
}

async function ensureAndroidChannel(mod: NotificationsModule) {
  if (Platform.OS !== 'android') return;
  await mod.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Atualizações',
    importance: mod.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 120, 250],
    lightColor: '#ce3736',
    sound: 'default',
  });
  await mod.setNotificationChannelAsync(ANDROID_CHAT_CHANNEL_ID, {
    name: 'Mensagens',
    importance: mod.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 100, 200],
    lightColor: '#ce3736',
    sound: 'default',
  });
  await mod.setNotificationChannelAsync(ANDROID_CALL_CHANNEL_ID, {
    name: 'Ligações',
    importance: mod.AndroidImportance.MAX,
    vibrationPattern: [0, 800, 400, 800, 400, 800, 400, 800],
    lightColor: '#ce3736',
    sound: 'default',
  });
}

/**
 * Botões que aparecem embaixo da notificação (iOS e Android). O id da categoria vem no push do
 * servidor (`categoryId`). Tocar num botão abre o app na área do assunto (ver NotificationsContext).
 */
async function ensureNotificationCategories(mod: NotificationsModule) {
  try {
    await mod.setNotificationCategoryAsync('chatReply', [
      {
        identifier: REPLY_ACTION,
        buttonTitle: 'Responder',
        textInput: { submitButtonTitle: 'Enviar', placeholder: 'Mensagem' },
        options: { opensAppToForeground: true },
      } as { identifier: string; buttonTitle: string; options?: Record<string, unknown> },
    ]);
    await mod.setNotificationCategoryAsync('fuel-refuel', [
      { identifier: 'inform-refuel', buttonTitle: 'Informar abastecido', options: { opensAppToForeground: true } },
    ]);
    await mod.setNotificationCategoryAsync('view-details', [
      { identifier: 'view-details', buttonTitle: 'Ver detalhes', options: { opensAppToForeground: true } },
    ]);
    await mod.setNotificationCategoryAsync('reservation-action', [
      { identifier: 'open-reservation', buttonTitle: 'Vistoria / devolução', options: { opensAppToForeground: true } },
    ]);
  } catch {
    // sem categorias a notificação aparece normal, só sem os botões
  }
}

export async function ensureSystemNotificationPermissions(): Promise<boolean> {
  if (Platform.OS === 'web' || notificationsUnsupported) return false;
  const mod = getNotifications();
  if (!mod) return false;

  if (!permissionsReady) {
    permissionsReady = (async () => {
      try {
        ensureHandler(mod);
        await ensureAndroidChannel(mod);
        await ensureNotificationCategories(mod);
        const current = await mod.getPermissionsAsync();
        let status = current.status;
        if (status !== 'granted') {
          const requested = await mod.requestPermissionsAsync();
          status = requested.status;
        }
        return status === 'granted';
      } catch {
        return false;
      }
    })();
  }
  return permissionsReady;
}

export async function presentSystemNotification(item: ActivityNotification) {
  if (Platform.OS === 'web' || notificationsUnsupported) return;
  const mod = getNotifications();
  if (!mod) return;

  const ok = await ensureSystemNotificationPermissions();
  if (!ok) return;

  try {
    ensureHandler(mod);
    await mod.scheduleNotificationAsync({
      content: {
        title: item.title,
        body: item.body,
        sound: true,
        data: {
          notificationId: item.id,
          entityId: item.entityId,
          kind: item.kind,
          status: item.status,
        },
        ...(Platform.OS === 'android'
          ? { channelId: ANDROID_CHANNEL_ID, color: '#ce3736' }
          : {}),
      },
      trigger: null,
    });
  } catch {
    // não quebrar o fluxo do app se a notificação do SO falhar
  }
}

export async function presentSystemNotifications(items: ActivityNotification[]) {
  for (const item of items) {
    await presentSystemNotification(item);
  }
}

export async function syncAppIconBadge(count: number) {
  if (Platform.OS === 'web' || notificationsUnsupported) return;
  const mod = getNotifications();
  if (!mod) return;
  try {
    const ok = await ensureSystemNotificationPermissions();
    if (!ok) return;
    await mod.setBadgeCountAsync(Math.max(0, count));
  } catch {
    // ignore
  }
}

/**
 * Token de push (Expo) deste aparelho, ou null (web, Expo Go, sem permissão, simulador).
 * No Expo Go o push remoto não é suportado — só funciona em build de desenvolvimento/produção.
 */
export async function getPushToken(): Promise<string | null> {
  if (Platform.OS === 'web' || notificationsUnsupported || isExpoGo()) return null;
  const mod = getNotifications();
  if (!mod) return null;
  try {
    const ok = await ensureSystemNotificationPermissions();
    if (!ok) return null;
    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ||
      (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
    if (!projectId) return null;
    const res = await mod.getExpoPushTokenAsync({ projectId });
    return res?.data || null;
  } catch {
    return null;
  }
}

/** Toques já tratados: o mesmo toque pode chegar pelo ouvinte e pela abertura do app. */
const handledResponses = new Set<string>();

function toOpen(response: NotificationResponseLike | null | undefined): NotificationOpen | null {
  if (!response) return null;
  const key = `${response.notification?.request?.identifier ?? ''}:${response.actionIdentifier ?? ''}`;
  if (handledResponses.has(key)) return null;
  handledResponses.add(key);
  return {
    data: response.notification?.request?.content?.data,
    action: response.actionIdentifier,
    text: response.userText,
  };
}

/**
 * Chama `onOpen` quando a pessoa toca numa notificação (ou num botão dela), inclusive o toque que
 * abriu o app fechado. No-op no Expo Go Android.
 */
export function addNotificationOpenListener(onOpen: (open: NotificationOpen) => void): () => void {
  if (Platform.OS === 'web' || notificationsUnsupported) return () => undefined;
  const mod = getNotifications();
  if (!mod) return () => undefined;
  try {
    ensureHandler(mod);
    const deliver = (response: NotificationResponseLike | null | undefined) => {
      const open = toOpen(response);
      if (!open) return;
      mod.clearLastNotificationResponse?.();
      onOpen(open);
    };
    const sub = mod.addNotificationResponseReceivedListener(deliver);
    deliver(mod.getLastNotificationResponse?.());
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}

/** Tira da barra do celular os avisos de uma conversa que a pessoa acabou de abrir. */
export async function dismissChatNotifications(chatId: string): Promise<void> {
  if (Platform.OS === 'web' || notificationsUnsupported) return;
  const mod = getNotifications();
  if (!mod) return;
  try {
    const presented = await mod.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((n) => n.request?.content?.data?.chatId === chatId)
        .map((n) => mod.dismissNotificationAsync(n.request.identifier)),
    );
  } catch {
    // ignore
  }
}

// ── Lembretes de ponto (notificações locais agendadas no aparelho) ──────────────

const PUNCH_REMINDER_KIND = 'punch-reminder';

export type PunchReminderItem = {
  at: Date;
  title: string;
  body: string;
  punchType: string;
};

/** Lembretes só funcionam no app instalado/dev build (não no Expo Go Android nem na web). */
export function punchRemindersSupported(): boolean {
  return Platform.OS !== 'web' && !notificationsUnsupported;
}

/** Remove todos os lembretes de ponto já agendados (sem mexer nas outras notificações). */
export async function cancelPunchReminders(): Promise<void> {
  if (!punchRemindersSupported()) return;
  const mod = getNotifications();
  if (!mod) return;
  try {
    const all = await mod.getAllScheduledNotificationsAsync();
    await Promise.all(
      all
        .filter((n) => n.content?.data?.kind === PUNCH_REMINDER_KIND)
        .map((n) => mod.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch {
    // ignore
  }
}

/** Troca os lembretes agendados pelos informados. Devolve false se não houver permissão. */
export async function replacePunchReminders(items: PunchReminderItem[]): Promise<boolean> {
  if (!punchRemindersSupported()) return false;
  const mod = getNotifications();
  if (!mod) return false;
  const ok = await ensureSystemNotificationPermissions();
  if (!ok) return false;
  await cancelPunchReminders();
  try {
    ensureHandler(mod);
    for (const item of items) {
      await mod.scheduleNotificationAsync({
        content: {
          title: item.title,
          body: item.body,
          sound: true,
          data: { kind: PUNCH_REMINDER_KIND, punchType: item.punchType },
          ...(Platform.OS === 'android' ? { color: '#ce3736' } : {}),
        },
        trigger: {
          type: 'date',
          date: item.at,
          ...(Platform.OS === 'android' ? { channelId: ANDROID_CHANNEL_ID } : {}),
        },
      });
    }
  } catch {
    // não quebrar o app se o agendamento falhar
  }
  return true;
}
