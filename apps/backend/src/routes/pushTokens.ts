import { Router } from 'express';
import { authenticate, type AuthRequest } from '../middleware/auth';
import {
  getPushPreferences,
  setPushPreference,
  isValidExpoPushToken,
  registerPushToken,
  removePushToken,
} from '../services/PushNotificationService';
import {
  getWebPushPublicKey,
  isValidWebPushSubscription,
  saveWebPushSubscription,
  removeWebPushSubscription,
} from '../services/WebPushService';
import { isValidVoipToken, registerVoipToken, removeVoipToken } from '../services/VoipPushService';

const router = Router();

router.use(authenticate);

/** Registra (ou move pro usuário atual) o token de push do aparelho. */
router.post('/', async (req: AuthRequest, res, next) => {
  try {
    const { token, platform } = req.body ?? {};
    if (!isValidExpoPushToken(token)) {
      return res.status(400).json({ success: false, message: 'Token de push inválido' });
    }
    await registerPushToken(req.user!.id, token, typeof platform === 'string' ? platform : null);
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

/** iPhone: endereço do aviso de ligação (VoIP push), que abre a tela nativa de ligação. */
router.post('/voip', async (req: AuthRequest, res, next) => {
  try {
    const { token } = req.body ?? {};
    if (!isValidVoipToken(token)) {
      return res.status(400).json({ success: false, message: 'Token inválido' });
    }
    await registerVoipToken(req.user!.id, token.toLowerCase());
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

router.delete('/voip', async (req: AuthRequest, res, next) => {
  try {
    const { token } = req.body ?? {};
    if (typeof token === 'string' && token) await removeVoipToken(req.user!.id, token.toLowerCase());
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

/** Remove o token (logout): o aparelho deixa de receber avisos dessa conta. */
router.delete('/', async (req: AuthRequest, res, next) => {
  try {
    const { token } = req.body ?? {};
    if (typeof token === 'string' && token) {
      await removePushToken(req.user!.id, token);
    }
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

/** Quais tipos de aviso a pessoa recebe (Perfil do app). */
router.get('/preferences', async (req: AuthRequest, res, next) => {
  try {
    return res.json({ success: true, data: await getPushPreferences(req.user!.id) });
  } catch (error) {
    return next(error);
  }
});

router.put('/preferences', async (req: AuthRequest, res, next) => {
  try {
    const { category, enabled } = req.body ?? {};
    if (typeof category !== 'string' || typeof enabled !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Dados inválidos' });
    }
    await setPushPreference(req.user!.id, category, enabled);
    return res.json({ success: true });
  } catch (error) {
    return res.status(400).json({ success: false, message: error instanceof Error ? error.message : 'Erro' });
  }
});

/** Avisos no navegador: chave pública (null = ainda não configurado no servidor). */
router.get('/web/public-key', (_req, res) => {
  return res.json({ success: true, data: { publicKey: getWebPushPublicKey() } });
});

router.post('/web', async (req: AuthRequest, res, next) => {
  try {
    const { subscription } = req.body ?? {};
    if (!isValidWebPushSubscription(subscription)) {
      return res.status(400).json({ success: false, message: 'Autorização do navegador inválida' });
    }
    await saveWebPushSubscription(req.user!.id, subscription);
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

router.delete('/web', async (req: AuthRequest, res, next) => {
  try {
    const { endpoint } = req.body ?? {};
    if (typeof endpoint === 'string' && endpoint) {
      await removeWebPushSubscription(req.user!.id, endpoint);
    }
    return res.json({ success: true });
  } catch (error) {
    return next(error);
  }
});

export default router;
