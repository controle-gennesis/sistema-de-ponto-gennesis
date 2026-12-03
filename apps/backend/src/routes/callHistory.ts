import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = Router();

router.use(authenticate);

router.get('/', async (req: AuthRequest, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) return res.status(401).json({ success: false, message: 'Não autenticado' });

    const chatId = typeof req.query.chatId === 'string' ? req.query.chatId : undefined;

    // Conversas diretas podem não ter linha em participantes: valem quem iniciou e quem recebeu.
    const accessibleChats = await prisma.chat.findMany({
      where: {
        ...(chatId ? { id: chatId } : {}),
        OR: [{ initiatorId: userId }, { recipientId: userId }, { participants: { some: { userId } } }],
      },
      select: { id: true, chatType: true, parentGroupChatId: true },
    });
    const chatIds = accessibleChats.map((c) => c.id);
    /** Ligação em grupo é gravada numa conversa à parte; a origem é o grupo. */
    const origem = new Map(accessibleChats.map((c) => [c.id, c.parentGroupChatId || c.id]));
    if (chatIds.length === 0) return res.json({ success: true, data: [] });

    const logs = await prisma.message.findMany({
      where: {
        chatId: { in: chatIds },
        isSystem: true,
        content: { startsWith: 'CALL_LOG:' },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const parsed = logs
      .map((m) => {
        try {
          const payload = JSON.parse(m.content.slice('CALL_LOG:'.length)) as Record<string, unknown>;
          return {
            id: m.id,
            chatId: m.chatId,
            origemChatId: origem.get(m.chatId) ?? m.chatId,
            createdAt: m.createdAt,
            ...payload,
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean);

    return res.json({ success: true, data: parsed });
  } catch (error) {
    console.error('[call-history] erro ao listar histórico', error);
    return res.status(500).json({ success: false, message: 'Falha ao carregar histórico de chamadas' });
  }
});

export default router;
