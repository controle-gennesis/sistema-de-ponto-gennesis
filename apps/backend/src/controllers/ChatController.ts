import { Response, NextFunction } from 'express';
import { decodeUploadFileName, fixMulterOriginalName } from '../lib/fixUploadFileName';
import { createError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { ChatService } from '../services/ChatService';
import { lerExtra } from '../lib/chatExtra';
import { readFuelStoredPhoto } from '../lib/fuelPhotoStorage';
import { desenharPaginaDoPdf, paginaGuardada } from '../lib/pdfPreview';
import { duracaoDoAudio } from '../lib/audioDuracao';

const duracoesGuardadas = new Map<string, number | null>();
import {
  gennecyChatAssistant,
  getGennecyBotUserId,
  resolveGennecyInvokeMode,
} from '../services/GennecyChatAssistantService';
import { GENNECY_FUEL_MENU_MESSAGE, isGennecyFuelMenuMessage } from '../services/GennecyFuelFlowService';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { getActiveGroupCallForChat } from '../realtime/wsCallSignaling';

const chatService = new ChatService();

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
    files: 30
  }
});

export class ChatController {
  private normalizeDownloadFileName(name?: string): string {
    const base = String(name || 'anexo').trim() || 'anexo';
    return base.replace(/[\\/:*?"<>|]+/g, '_');
  }
  /**
   * Cria um novo chat
   */
  async createChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { recipientDepartment, initialMessage } = req.body;

      if (!recipientDepartment || !initialMessage) {
        throw createError('Setor destinatário e mensagem inicial são obrigatórios', 400);
      }

      const attachments: any[] = [];
      if (req.files && Array.isArray(req.files)) {
        for (const file of req.files as Express.Multer.File[]) {
          const uploadResult = await chatService.uploadFile(file, userId);
          attachments.push({
            fileName: fixMulterOriginalName(decodeUploadFileName(file.originalname)),
            fileUrl: uploadResult.url,
            fileKey: uploadResult.key,
            fileSize: uploadResult.size,
            mimeType: uploadResult.mimeType
          });
        }
      }

      const chat = await chatService.createChat({
        initiatorId: userId,
        recipientDepartment,
        initialMessage,
        attachments
      });

      res.json({
        success: true,
        message: 'Chat criado com sucesso',
        data: chat
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Aceita um chat pendente
   */
  async acceptChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { id } = req.params;
      const chat = await chatService.acceptChat(id, userId);

      res.json({
        success: true,
        message: 'Chat aceito com sucesso',
        data: chat
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Rejeita um chat
   */
  async rejectChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { id } = req.params;
      await chatService.rejectChat(id, userId);

      res.json({
        success: true,
        message: 'Chat rejeitado'
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Deleta uma conversa
   */
  async deleteChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { id } = req.params;
      await chatService.deleteChat(id, userId);

      res.json({
        success: true,
        message: 'Conversa deletada com sucesso'
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Envia mensagem em um chat
   */
  async sendMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { chatId, content } = req.body;

      if (!chatId || !content) {
        throw createError('ID do chat e conteúdo são obrigatórios', 400);
      }

      const attachments: any[] = [];
      if (req.files && Array.isArray(req.files)) {
        for (const file of req.files as Express.Multer.File[]) {
          const uploadResult = await chatService.uploadFile(file, userId);
          attachments.push({
            fileName: fixMulterOriginalName(decodeUploadFileName(file.originalname)),
            fileUrl: uploadResult.url,
            fileKey: uploadResult.key,
            fileSize: uploadResult.size,
            mimeType: uploadResult.mimeType
          });
        }
      }

      const message = await chatService.sendMessage({
        chatId,
        senderId: userId,
        content,
        attachments
      });

      res.json({
        success: true,
        message: 'Mensagem enviada',
        data: message
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Lista chats pendentes
   */
  async getPendingChats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { employee: true }
      });

      if (!user?.employee) {
        throw createError('Usuário não possui departamento', 400);
      }

      const chats = await chatService.getPendingChats(user.employee.department);

      res.json({
        success: true,
        data: chats
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Lista chats ativos
   */
  async getActiveChats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const chats = await chatService.getActiveChats(userId);

      res.json({
        success: true,
        data: chats
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Lista chats encerrados
   */
  async getClosedChats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const chats = await chatService.getClosedChats(userId);

      res.json({
        success: true,
        data: chats
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Obtém um chat específico
   */
  async getChatById(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { id } = req.params;
      if (!id) {
        throw createError('ID do chat é obrigatório', 400);
      }

      const chat = await chatService.getChatById(id, userId);

      res.json({
        success: true,
        data: chat
      });
    } catch (error: any) {
      console.error('Erro em getChatById controller:', {
        userId: req.user?.id,
        chatId: req.params?.id,
        error: error.message,
        stack: error.stack
      });
      next(error);
    }
  }

  /**
   * Marca mensagens como lidas
   */
  async markAsRead(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { id } = req.params;
      await chatService.markMessagesAsRead(id, userId);

      res.json({
        success: true,
        message: 'Mensagens marcadas como lidas'
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Encerra um chat
   */
  async closeChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const { id } = req.params;
      await chatService.closeChat(id, userId);

      res.json({
        success: true,
        message: 'Chat encerrado'
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Conta chats pendentes
   */
  async getPendingCount(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { employee: true }
      });

      if (!user?.employee) {
        throw createError('Usuário não possui departamento', 400);
      }

      const count = await chatService.getPendingChatsCount(user.employee.department);

      res.json({
        success: true,
        data: { count }
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Conta mensagens não lidas
   */
  async getUnreadCount(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        throw createError('Usuário não autenticado', 401);
      }

      const count = await chatService.getUnreadMessagesCount(userId);

      res.json({
        success: true,
        data: { count }
      });
    } catch (error: any) {
      next(error);
    }
  }

  // ===========================================================
  //  CHAT DIRETO ENTRE USUÁRIOS
  // ===========================================================

  /**
   * Lista todos os usuários para iniciar conversa
   */
  async listUsers(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const users = await chatService.listUsers(userId);
      res.json({ success: true, data: users });
    } catch (error: any) {
      next(error);
    }
  }

  /** Ids de quem está online agora. */
  async listOnlineUsers(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);
      res.json({ success: true, data: await chatService.listOnlineUserIds() });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Abre (ou cria) um chat direto com outro usuário
   */
  async openDirectChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const initiatorId = req.user?.id;
      if (!initiatorId) throw createError('Usuário não autenticado', 401);

      const { recipientId } = req.body;
      if (!recipientId) throw createError('ID do destinatário é obrigatório', 400);

      const chat = await chatService.getOrCreateDirectChat(initiatorId, recipientId);
      res.json({ success: true, data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /** Abre (ou cria) conversa direta com a assistente Gennecy. */
  async openGennecyDirectChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const initiatorId = req.user?.id;
      if (!initiatorId) throw createError('Usuário não autenticado', 401);

      const botId = await getGennecyBotUserId();
      const chat = await chatService.getOrCreateDirectChat(initiatorId, botId);

      const lastBotMessage = await prisma.message.findFirst({
        where: { chatId: chat.id, senderId: botId },
        orderBy: { createdAt: 'desc' },
        select: { content: true },
      });
      const needsMenu =
        !lastBotMessage?.content || !isGennecyFuelMenuMessage(lastBotMessage.content);
      if (needsMenu) {
        void gennecyChatAssistant
          .postGennecyReply(chat.id, initiatorId, GENNECY_FUEL_MENU_MESSAGE)
          .catch((err) => console.error('[Gennecy] welcome', err));
      }

      res.json({ success: true, data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Cria um grupo com múltiplos participantes (suporta multipart com foto opcional)
   */
  async createGroupChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { groupName, groupDescription } = req.body;

      // participantIds pode vir como JSON string (multipart) ou array (JSON)
      let participantIds: string[] = [];
      if (typeof req.body.participantIds === 'string') {
        try { participantIds = JSON.parse(req.body.participantIds); } catch { participantIds = []; }
      } else if (Array.isArray(req.body.participantIds)) {
        participantIds = req.body.participantIds;
      }

      if (!groupName) {
        throw createError('Nome do grupo é obrigatório', 400);
      }

      let groupAvatarUrl: string | undefined;
      if ((req as any).file) {
        const uploadResult = await chatService.uploadFile((req as any).file, userId);
        groupAvatarUrl = uploadResult.url;
      }

      const chat = await chatService.createGroupChat(userId, groupName, participantIds, {
        groupDescription,
        groupAvatarUrl,
      });
      res.json({ success: true, message: 'Grupo criado com sucesso', data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Sai de um grupo (remove o usuário autenticado dos participantes)
   */
  async leaveGroupChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { id } = req.params;
      const result = await chatService.leaveGroupChat(id, userId);
      res.json({ success: true, message: 'Você saiu do grupo', data: result });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Atualiza nome e/ou descrição do grupo
   */
  async updateGroupChat(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { id } = req.params;
      const { groupName, groupDescription, onlyAdminsSend } = req.body as {
        groupName?: string;
        groupDescription?: string | null;
        onlyAdminsSend?: boolean;
      };

      const chat = await chatService.updateGroupChat(id, userId, {
        groupName,
        groupDescription,
        onlyAdminsSend
      });
      res.json({ success: true, message: 'Grupo atualizado', data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Adiciona membros a um grupo
   */
  async addGroupMembers(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { id } = req.params;
      const { participantIds } = req.body as { participantIds?: string[] };
      if (!Array.isArray(participantIds) || participantIds.length === 0) {
        throw createError('Informe ao menos um participante (participantIds)', 400);
      }

      const chat = await chatService.addGroupMembers(id, userId, participantIds);
      res.json({ success: true, message: 'Membros adicionados', data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Remove um membro do grupo
   */
  async removeGroupMember(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { id, userId: targetUserId } = req.params;
      if (!targetUserId) throw createError('ID do usuário é obrigatório', 400);

      const chat = await chatService.removeGroupMember(id, userId, targetUserId);
      res.json({ success: true, message: 'Membro removido do grupo', data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Lista todos os chats diretos do usuário autenticado
   */
  async getDirectChats(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const chats = await chatService.getDirectChats(userId);
      res.json({ success: true, data: chats });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Retorna um chat direto específico com todas as mensagens
   */
  async getDirectChatById(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { id } = req.params;
      const sinceRaw = req.query.since as string | undefined;
      const since =
        sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw) : undefined;
      const chat = await chatService.getDirectChatById(id, userId, since ? { since } : undefined);
      res.json({ success: true, data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Chamada WebRTC em grupo ainda ativa (para banner “Entrar” no chat).
   */
  async getActiveNativeCall(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { id } = req.params;
      const chat = await chatService.getDirectChatById(id, userId);
      if (chat.chatType !== 'GROUP') {
        res.json({ success: true, data: { active: false } });
        return;
      }

      const active = getActiveGroupCallForChat(id);
      if (!active) {
        res.json({ success: true, data: { active: false } });
        return;
      }

      const userInCall = active.joinedUserIds.includes(userId);
      res.json({
        success: true,
        data: {
          active: true,
          callId: active.callId,
          video: active.video,
          joinedUserIds: active.joinedUserIds,
          userInCall,
        },
      });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Envia mensagem em um chat direto
   */
  async sendDirectMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const { chatId } = req.body;
      const rawContent = typeof req.body.content === 'string' ? req.body.content : '';
      if (!chatId) throw createError('ID do chat é obrigatório', 400);

      const rawReply = req.body.replyToId != null ? String(req.body.replyToId).trim() : '';
      const replyToId = rawReply.length > 0 ? rawReply : undefined;

      const attachments: any[] = [];
      if (req.files && Array.isArray(req.files)) {
        for (const file of req.files as Express.Multer.File[]) {
          const uploadResult = await chatService.uploadFile(file, userId);
          attachments.push({
            fileName: fixMulterOriginalName(decodeUploadFileName(file.originalname)),
            fileUrl: uploadResult.url,
            fileKey: uploadResult.key,
            fileSize: uploadResult.size,
            mimeType: uploadResult.mimeType
          });
        }
      }

      let especial: Awaited<ReturnType<typeof lerExtra>> | undefined;
      if (req.body.extra) {
        try {
          especial = await lerExtra(req.body.extra, req.user ? { id: req.user.id, isAdmin: req.user.isAdmin } : undefined);
        } catch (e) {
          throw createError(e instanceof Error ? e.message : 'Mensagem inválida', 400);
        }
      }

      if (!especial && !rawContent.trim() && attachments.length === 0) {
        throw createError('Informe uma mensagem ou anexo', 400);
      }

      const content = especial?.content ?? (rawContent.trim() || '(anexo)');

      const message = await chatService.sendDirectMessage({
        extra: especial?.extra,
        chatId,
        senderId: userId,
        content,
        attachments,
        replyToId,
        topicId: req.body.topicId != null ? String(req.body.topicId).trim() || undefined : undefined
      });

      // A Gennecy não responde a enquete, contato, evento ou localização.
      const hasAttachments = attachments.length > 0;
      const gennecyMode = especial
        ? null
        : await resolveGennecyInvokeMode(chatId, userId, content, { hasAttachments });
      // Com texto (sempre há), ter um modo é o mesmo que ter de processar: sem consultar de novo.
      const gennecyProcessing = gennecyMode !== null;
      if (gennecyProcessing) {
        void gennecyChatAssistant
          .processOutgoingMessage({
            chatId,
            senderId: userId,
            content,
            messageId: message.id,
            hasAttachments,
          })
          .catch((err) => console.error('[Gennecy] async', err));
      }

      res.json({
        success: true,
        message: 'Mensagem enviada',
        data: message,
        gennecyProcessing,
        gennecyMode,
      });
    } catch (error: any) {
      next(error);
    }
  }

  /** Voto em enquete ou presença em evento. */
  async respondDirectMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const data = await chatService.respondToMessage(userId, req.params.messageId, req.body?.values);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Faz download de anexo via proxy autenticado
   */
  async downloadDirectAttachment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const rawUrl = String(req.query.url || '').trim();
      const rawFileKey = String(req.query.fileKey || '').trim();
      if (!rawUrl && !rawFileKey) throw createError('URL do anexo é obrigatória', 400);

      const fallbackNameFromUrl = (() => {
        if (!rawUrl) return 'anexo';
        try {
          const parsed = new URL(rawUrl.startsWith('/') ? `http://local${rawUrl}` : rawUrl);
          const last = parsed.pathname.split('/').filter(Boolean).pop();
          return last || 'anexo';
        } catch {
          return 'anexo';
        }
      })();
      const fileName = this.normalizeDownloadFileName(
        String(req.query.fileName || fallbackNameFromUrl)
      );

      const stored = await readFuelStoredPhoto({
        fileUrl: rawUrl || undefined,
        fileKey: rawFileKey || undefined,
        fileName,
      });

      if (!stored) {
        throw createError('Não foi possível baixar o anexo', 404);
      }

      res.setHeader('Content-Type', stored.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(stored.buffer);
    } catch (error: any) {
      next(error);
    }
  }

  /** Página de um PDF anexado, já como imagem (o app do celular usa na prévia e no leitor). */
  async previewDirectAttachment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);

      const url = String(req.query.url || '').trim();
      if (!url) throw createError('URL do anexo é obrigatória', 400);
      const pagina = Math.max(1, Math.floor(Number(req.query.page) || 1));
      const largura = Math.min(1400, Math.max(300, Math.floor(Number(req.query.width) || 900)));
      // Sem os parâmetros da URL: o link assinado muda, o arquivo é o mesmo.
      const chave = [url.split('?')[0], pagina, largura].join('|');

      let pronta = paginaGuardada(chave);
      if (!pronta) {
        const stored = await readFuelStoredPhoto({ fileUrl: url, fileName: 'anexo.pdf' });
        if (!stored) throw createError('Não foi possível ler o anexo', 404);
        if (stored.buffer.length > 25 * 1024 * 1024) throw createError('PDF grande demais para a prévia', 413);
        if (stored.buffer.subarray(0, 1024).indexOf('%PDF') < 0) throw createError('O anexo não é um PDF', 415);
        pronta = await desenharPaginaDoPdf(stored.buffer, pagina, largura, chave);
      }
      if (!pronta) throw createError('Página não encontrada', 404);

      res.json({ success: true, data: pronta });
    } catch (error: any) {
      next(error);
    }
  }

  /** E-mail, CPF e telefone de alguém com quem se tem uma conversa (tela "Dados do usuário"). */
  async getDirectUserContact(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const meuId = req.user?.id;
      if (!meuId) throw createError('Usuário não autenticado', 401);
      const userId = String(req.params.userId);

      // Só de quem está numa conversa junto: não serve para consultar qualquer cadastro.
      const juntos = await prisma.chat.count({
        where: {
          AND: [{ participants: { some: { userId: meuId } } }, { participants: { some: { userId } } }],
        },
      });
      if (!juntos) throw createError('Usuário não encontrado', 404);

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true, cpf: true, employee: { select: { phone: true } } },
      });
      if (!user) throw createError('Usuário não encontrado', 404);

      res.json({ success: true, data: { email: user.email, cpf: user.cpf, telefone: user.employee?.phone ?? null } });
    } catch (error: any) {
      next(error);
    }
  }

  /** Tempo (em segundos) de um áudio anexado, para o app do celular. */
  async durationDirectAttachment(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      if (!req.user?.id) throw createError('Usuário não autenticado', 401);

      const url = String(req.query.url || '').trim();
      if (!url) throw createError('URL do anexo é obrigatória', 400);
      const chave = url.split('?')[0];

      let segundos = duracoesGuardadas.get(chave);
      if (segundos === undefined) {
        const stored = await readFuelStoredPhoto({ fileUrl: url, fileName: 'anexo.webm' });
        if (!stored) throw createError('Não foi possível ler o anexo', 404);
        segundos = duracaoDoAudio(stored.buffer);
        if (duracoesGuardadas.size >= 500) duracoesGuardadas.clear();
        duracoesGuardadas.set(chave, segundos);
      }

      res.json({ success: true, data: { segundos } });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Conta mensagens não lidas em chats diretos
   */
  async getDirectUnreadCount(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);

      const count = await chatService.getDirectUnreadCount(userId);
      res.json({ success: true, data: { count } });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Favorita uma mensagem (chat direto ou grupo)
   */
  async favoriteMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { messageId } = req.params;
      if (!messageId) throw createError('ID da mensagem é obrigatório', 400);
      const message = await chatService.setMessageFavorite(userId, messageId, true);
      res.json({ success: true, data: message });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Remove a mensagem dos favoritos
   */
  async unfavoriteMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { messageId } = req.params;
      if (!messageId) throw createError('ID da mensagem é obrigatório', 400);
      const message = await chatService.setMessageFavorite(userId, messageId, false);
      res.json({ success: true, data: message });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Edita o texto de uma mensagem (janela de 15 min)
   */
  async editDirectMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { messageId } = req.params;
      const { content } = req.body as { content?: string };
      if (typeof content !== 'string') throw createError('Conteúdo é obrigatório', 400);
      const message = await chatService.editDirectMessage(userId, messageId, content);
      res.json({ success: true, data: message });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Apaga uma mensagem (janela de 15 min, soft delete)
   */
  async deleteDirectMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { messageId } = req.params;
      if (!messageId) throw createError('ID da mensagem é obrigatório', 400);
      const message = await chatService.deleteDirectMessage(userId, messageId);
      res.json({ success: true, data: message });
    } catch (error: any) {
      next(error);
    }
  }

  /** Oculta mensagem só para o usuário atual (estilo WhatsApp). */
  async hideMessageForMe(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { messageId } = req.params;
      if (!messageId) throw createError('ID da mensagem é obrigatório', 400);
      await chatService.hideMessageForMe(userId, messageId);
      res.json({ success: true, message: 'Mensagem oculta para você' });
    } catch (error: any) {
      next(error);
    }
  }

  /** Quem leu uma mensagem enviada por quem está perguntando. */
  async getMessageReaders(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { messageId } = req.params;
      if (!messageId) throw createError('ID da mensagem é obrigatório', 400);
      const data = await chatService.getMessageReaders(userId, messageId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  }

  /** Limpa o histórico só para o usuário atual. */
  async clearConversationForMe(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId } = req.params;
      if (!chatId) throw createError('ID do chat é obrigatório', 400);
      await chatService.clearConversationForMe(userId, chatId);
      res.json({ success: true, message: 'Conversa limpa para você. Novas mensagens continuarão aparecendo.' });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Fixa uma mensagem no chat
   */
  async pinMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId, messageId } = req.params;
      if (!chatId || !messageId) throw createError('IDs obrigatórios', 400);
      const chat = await chatService.pinMessage(chatId, userId, messageId);
      res.json({ success: true, data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /**
   * Remove a mensagem fixada do chat
   */
  async unpinMessage(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId, messageId } = req.params;
      if (!chatId) throw createError('ID do chat obrigatório', 400);
      // Sem messageId (apps antigos): desafixa a mais recente.
      const chat = await chatService.unpinMessage(chatId, userId, messageId);
      res.json({ success: true, data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  static uploadFiles() {
    return upload.array('attachments', 30);
  }

  static uploadGroupAvatar() {
    return upload.single('groupAvatar');
  }

  /** Troca a foto do grupo */
  async updateGroupAvatar(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { id } = req.params;
      if (!(req as any).file) throw createError('Nenhuma imagem enviada', 400);
      const chat = await chatService.updateGroupAvatar(id, userId, (req as any).file);
      res.json({ success: true, message: 'Foto atualizada', data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /** Remove a foto do grupo */
  async removeGroupAvatar(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { id } = req.params;
      const chat = await chatService.removeGroupAvatar(id, userId);
      res.json({ success: true, message: 'Foto removida', data: chat });
    } catch (error: any) {
      next(error);
    }
  }

  /** Lista tópicos de uma conversa */
  async listChatTopics(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId } = req.params;
      const topics = await chatService.listChatTopics(chatId, userId);
      const canDeleteTopics = chatService.canDeleteChatTopics(req.user?.email ?? '');
      res.json({ success: true, data: topics, canDeleteTopics });
    } catch (error: any) {
      next(error);
    }
  }

  /** Cria um tópico na conversa */
  async createChatTopic(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId } = req.params;
      const title = typeof req.body.title === 'string' ? req.body.title : '';
      const initialMessage =
        typeof req.body.initialMessage === 'string' ? req.body.initialMessage : undefined;
      const topic = await chatService.createChatTopic(chatId, userId, title, initialMessage);
      res.status(201).json({ success: true, data: topic });
    } catch (error: any) {
      next(error);
    }
  }

  /** Fixa ou desfixa um tópico */
  async setChatTopicPinned(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId, topicId } = req.params;
      const isPinned = Boolean(req.body?.isPinned);
      const topic = await chatService.setChatTopicPinned(chatId, topicId, userId, isPinned);
      res.json({ success: true, data: topic });
    } catch (error: any) {
      next(error);
    }
  }

  /** Reordena tópicos fixados e/ou não fixados */
  async reorderChatTopics(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId } = req.params;
      const pinnedIds = Array.isArray(req.body?.pinnedIds)
        ? req.body.pinnedIds.map(String)
        : undefined;
      const unpinnedIds = Array.isArray(req.body?.unpinnedIds)
        ? req.body.unpinnedIds.map(String)
        : undefined;
      const topics = await chatService.reorderChatTopics(chatId, userId, {
        pinnedIds,
        unpinnedIds
      });
      res.json({ success: true, data: topics });
    } catch (error: any) {
      next(error);
    }
  }

  /** Renomeia um tópico */
  async renameChatTopic(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      if (!userId) throw createError('Usuário não autenticado', 401);
      const { chatId, topicId } = req.params;
      const title = typeof req.body.title === 'string' ? req.body.title : '';
      const topic = await chatService.renameChatTopic(chatId, topicId, userId, title);
      res.json({ success: true, data: topic });
    } catch (error: any) {
      next(error);
    }
  }

  /** Exclui um tópico (apenas usuários autorizados) */
  async deleteChatTopic(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const userId = req.user?.id;
      const userEmail = req.user?.email;
      if (!userId || !userEmail) throw createError('Usuário não autenticado', 401);
      const { chatId, topicId } = req.params;
      await chatService.deleteChatTopic(chatId, topicId, userId, userEmail);
      res.json({ success: true, message: 'Tópico excluído' });
    } catch (error: any) {
      next(error);
    }
  }
}

