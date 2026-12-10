import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { lerTokenDeResposta } from '../lib/chatReply';
import { ChatService } from '../services/ChatService';
import { ChatController } from '../controllers/ChatController';
import { authenticate } from '../middleware/auth';
import chatRecursos from './chatRecursos';
import { requireRole } from '../middleware/roleAuth';

const router = Router();
const chatController = new ChatController();
const chatService = new ChatService();

/**
 * Resposta digitada no próprio aviso do navegador. Não usa o login (o aviso pode chegar com o
 * Conecta fechado): vale a autorização curta que veio no aviso. Por isso fica antes do `authenticate`.
 */
router.post(
  '/reply-from-notification',
  rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false }),
  async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const content = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!content || content.length > 4000) {
      return res.status(400).json({ success: false, message: 'Mensagem inválida' });
    }
    const autorizacao = await lerTokenDeResposta(token);
    if (!autorizacao) {
      return res.status(401).json({ success: false, message: 'Este aviso não permite mais responder' });
    }
    try {
      // O serviço confere se a pessoa ainda participa da conversa.
      await chatService.sendDirectMessage({ chatId: autorizacao.chatId, senderId: autorizacao.userId, content });
    } catch (error) {
      console.warn('[chat] resposta pelo aviso:', error instanceof Error ? error.message : error);
      return res.status(403).json({ success: false, message: 'Não foi possível enviar' });
    }
    // Quem respondeu já leu a conversa.
    await chatService.markMessagesAsRead(autorizacao.chatId, autorizacao.userId).catch(() => undefined);
    return res.json({ success: true });
  }
);

router.use(authenticate);
router.use(requireRole(['EMPLOYEE']));
// Antes das rotas com /:id, para "search", "preferences" etc. não virarem id de conversa.
router.use(chatRecursos);

// ===========================================================
//  CHAT DIRETO ENTRE USUÁRIOS (estilo WhatsApp)
//  Rotas específicas ANTES das rotas com parâmetro /:id
// ===========================================================

// Listar todos os usuários do sistema (para iniciar conversa)
router.get('/direct/users', (req, res, next) =>
  chatController.listUsers(req, res, next)
);

// Quem está online agora (bolinha de presença)
router.get('/direct/online', (req, res, next) =>
  chatController.listOnlineUsers(req, res, next)
);

// Contato de quem está na conversa
router.get('/direct/users/:userId/contact', (req, res, next) =>
  chatController.getDirectUserContact(req, res, next)
);

// Contagem de não lidas em chats diretos
router.get('/direct/unread/count', (req, res, next) =>
  chatController.getDirectUnreadCount(req, res, next)
);

// Listar todos os chats diretos do usuário
router.get('/direct', (req, res, next) =>
  chatController.getDirectChats(req, res, next)
);

// Tópicos dentro da conversa (rotas explícitas — antes de /direct/:id)
router.get('/direct/:chatId/topics', (req, res, next) =>
  chatController.listChatTopics(req, res, next)
);
router.post('/direct/:chatId/topics', (req, res, next) =>
  chatController.createChatTopic(req, res, next)
);
router.patch('/direct/:chatId/topics/reorder', (req, res, next) =>
  chatController.reorderChatTopics(req, res, next)
);
router.patch('/direct/:chatId/topics/:topicId/pin', (req, res, next) =>
  chatController.setChatTopicPinned(req, res, next)
);
router.patch('/direct/:chatId/topics/:topicId', (req, res, next) =>
  chatController.renameChatTopic(req, res, next)
);
router.delete('/direct/:chatId/topics/:topicId', (req, res, next) =>
  chatController.deleteChatTopic(req, res, next)
);

// Abrir (ou criar) chat direto com um usuário
router.post('/direct', (req, res, next) =>
  chatController.openDirectChat(req, res, next)
);

// Abrir (ou criar) conversa com a Gennecy
router.post('/direct/gennecy', (req, res, next) =>
  chatController.openGennecyDirectChat(req, res, next)
);

// Criar grupo (suporta upload de foto via multipart)
router.post('/direct/groups',
  ChatController.uploadGroupAvatar(),
  (req, res, next) => chatController.createGroupChat(req, res, next)
);

// Sair de um grupo
router.delete('/direct/groups/:id/leave', (req, res, next) =>
  chatController.leaveGroupChat(req, res, next)
);

// Atualizar grupo (nome, descrição)
router.patch('/direct/groups/:id', (req, res, next) =>
  chatController.updateGroupChat(req, res, next)
);

// Foto do grupo: upload e remoção
router.patch('/direct/groups/:id/avatar',
  ChatController.uploadGroupAvatar(),
  (req, res, next) => chatController.updateGroupAvatar(req, res, next)
);
router.delete('/direct/groups/:id/avatar', (req, res, next) =>
  chatController.removeGroupAvatar(req, res, next)
);

// Adicionar membros ao grupo
router.post('/direct/groups/:id/members', (req, res, next) =>
  chatController.addGroupMembers(req, res, next)
);

// Remover um membro do grupo
router.delete('/direct/groups/:id/members/:userId', (req, res, next) =>
  chatController.removeGroupMember(req, res, next)
);

// Favoritar / desfavoritar mensagem
router.post('/direct/messages/:messageId/favorite', (req, res, next) =>
  chatController.favoriteMessage(req, res, next)
);
router.delete('/direct/messages/:messageId/favorite', (req, res, next) =>
  chatController.unfavoriteMessage(req, res, next)
);

// Editar / apagar mensagem (15 min, só remetente)
router.patch('/direct/messages/:messageId', (req, res, next) =>
  chatController.editDirectMessage(req, res, next)
);
router.delete('/direct/messages/:messageId', (req, res, next) =>
  chatController.deleteDirectMessage(req, res, next)
);

// Voto em enquete / presença em evento
router.post('/direct/messages/:messageId/responses', (req, res, next) =>
  chatController.respondDirectMessage(req, res, next)
);

// Quem leu a mensagem
router.get('/direct/messages/:messageId/reads', (req, res, next) =>
  chatController.getMessageReaders(req, res, next)
);

// Privacidade (só para mim — estilo WhatsApp)
router.post('/direct/messages/:messageId/hide-for-me', (req, res, next) =>
  chatController.hideMessageForMe(req, res, next)
);
router.post('/direct/:chatId/clear-for-me', (req, res, next) =>
  chatController.clearConversationForMe(req, res, next)
);

// Fixar / desafixar mensagem num chat
router.post('/direct/:chatId/pin/:messageId', (req, res, next) =>
  chatController.pinMessage(req, res, next)
);
// Sem messageId (apps antigos): desafixa a mais recente.
router.delete('/direct/:chatId/pin', (req, res, next) =>
  chatController.unpinMessage(req, res, next)
);
router.delete('/direct/:chatId/pin/:messageId', (req, res, next) =>
  chatController.unpinMessage(req, res, next)
);

// Enviar mensagem em chat direto
router.post('/direct/messages',
  ChatController.uploadFiles(),
  (req, res, next) => chatController.sendDirectMessage(req, res, next)
);

// Download de anexos (proxy autenticado para forçar "attachment")
router.get('/direct/attachments/download', (req, res, next) =>
  chatController.downloadDirectAttachment(req, res, next)
);

// Tempo de um áudio anexado
router.get('/direct/attachments/duration', (req, res, next) =>
  chatController.durationDirectAttachment(req, res, next)
);

// Página de um PDF anexado, como imagem (prévia e leitor do app)
router.get('/direct/attachments/preview', (req, res, next) =>
  chatController.previewDirectAttachment(req, res, next)
);

// Marcar mensagens de chat direto como lidas
router.patch('/direct/:id/read', (req, res, next) =>
  chatController.markAsRead(req, res, next)
);

// Chamada nativa em grupo em andamento (antes de GET /direct/:id)
router.get('/direct/:id/active-native-call', (req, res, next) =>
  chatController.getActiveNativeCall(req, res, next)
);

// Obter chat direto específico com mensagens
router.get('/direct/:id', (req, res, next) =>
  chatController.getDirectChatById(req, res, next)
);

// ===========================================================
//  CHAT POR DEPARTAMENTO (modelo existente)
// ===========================================================

// Criar novo chat
router.post('/',
  ChatController.uploadFiles(),
  (req, res, next) => chatController.createChat(req, res, next)
);

// Aceitar chat
router.post('/:id/accept', (req, res, next) => 
  chatController.acceptChat(req, res, next)
);

// Rejeitar chat
router.delete('/:id/reject', (req, res, next) => 
  chatController.rejectChat(req, res, next)
);

// Deletar chat (iniciador ou destinatário)
router.delete('/:id', (req, res, next) => 
  chatController.deleteChat(req, res, next)
);

// Enviar mensagem (chatId vem no body)
router.post('/messages',
  ChatController.uploadFiles(),
  (req, res, next) => chatController.sendMessage(req, res, next)
);

// Listar chats pendentes
router.get('/pending', (req, res, next) => 
  chatController.getPendingChats(req, res, next)
);

// Listar chats ativos
router.get('/active', (req, res, next) => 
  chatController.getActiveChats(req, res, next)
);

// Listar chats encerrados
router.get('/closed', (req, res, next) => 
  chatController.getClosedChats(req, res, next)
);

// Contagem de pendentes
router.get('/pending/count', (req, res, next) => 
  chatController.getPendingCount(req, res, next)
);

// Contagem de não lidas
router.get('/unread/count', (req, res, next) => 
  chatController.getUnreadCount(req, res, next)
);

// Obter chat específico (parâmetro /:id DEVE vir por último entre GETs)
router.get('/:id', (req, res, next) => 
  chatController.getChatById(req, res, next)
);

// Marcar como lido
router.patch('/:id/read', (req, res, next) => 
  chatController.markAsRead(req, res, next)
);

// Encerrar chat
router.patch('/:id/close', (req, res, next) => 
  chatController.closeChat(req, res, next)
);

export default router;
