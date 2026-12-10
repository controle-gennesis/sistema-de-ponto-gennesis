export type ChatUser = {
  id: string;
  name: string;
  email?: string | null;
  profilePhotoUrl?: string | null;
  employee?: { department?: string | null; position?: string | null } | null;
};

export type ChatAttachment = {
  id: string;
  fileName: string;
  fileUrl: string | null;
  fileSize: number | null;
  mimeType: string | null;
};

export type ChatExtra =
  | { type: 'poll'; question: string; multiple: boolean; options: { id: string; text: string }[] }
  | {
      type: 'contact';
      userId: string;
      name: string;
      email: string | null;
      position: string | null;
      department: string | null;
      photo: string | null;
    }
  | { type: 'event'; title: string; startsAt: string; local: string | null; description: string | null }
  | { type: 'location'; lat: number; lng: number; label: string | null }
  | { type: 'announcement'; text: string }
  | {
      type: 'orcamento';
      contractId: string;
      costCenterId: string;
      orcamentoId: string;
      nome: string;
      contrato: string;
      status: string | null;
      total: number | null;
    }
  | {
      type: 'ficha';
      id: string;
      numero: number | null;
      codigo: string;
      obra: string;
      status: string;
      purchaseStatus: string | null;
      custo: number;
    };

/** O que o app manda; o servidor completa e valida. */
export type NovoExtra =
  | { type: 'poll'; question: string; options: string[]; multiple: boolean }
  | { type: 'contact'; userId: string }
  | { type: 'event'; title: string; startsAt: string; local: string; description: string }
  | { type: 'location'; lat: number; lng: number; label: string }
  | { type: 'announcement'; text: string }
  | { type: 'ficha'; id: string }
  | { type: 'orcamento'; contractId: string; orcamentoId: string };

export type Reacao = { userId: string; emoji: string; user?: { id: string; name: string } };

export type RespostaDaMensagem = { userId: string; value: string; user: ChatUser };

export type ChatMessage = {
  extra?: ChatExtra | null;
  responses?: RespostaDaMensagem[];
  reactions?: Reacao[];
  id: string;
  chatId: string;
  senderId: string;
  isSystem?: boolean;
  content: string;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
  sender: ChatUser;
  attachments: ChatAttachment[];
  topicId?: string | null;
  replyTo?: {
    id: string;
    content: string;
    deletedAt?: string | null;
    isSystem?: boolean;
    sender: ChatUser;
    attachments: Pick<ChatAttachment, 'id' | 'fileName' | 'mimeType'>[];
  } | null;
  favorites?: { id: string }[];
  editedAt?: string | null;
  deletedAt?: string | null;
};

export type ChatParticipant = { userId: string; isAdmin: boolean; joinedAt?: string; user: ChatUser };

export type Conversa = {
  id: string;
  chatType: 'DIRECT' | 'GROUP' | 'GROUP_CALL';
  groupName?: string | null;
  groupDescription?: string | null;
  groupAvatarUrl?: string | null;
  initiatorId: string;
  recipientId: string | null;
  lastMessageAt: string | null;
  /** A fixada mais recente (servidor antigo só manda esta). */
  pinnedMessage?: ChatMessage | null;
  /** Até 3 fixadas, da mais antiga para a mais nova. */
  pinnedMessages?: { id: string; messageId: string; createdAt: string; message: ChatMessage }[];
  initiator: ChatUser;
  recipient: ChatUser | null;
  participants?: ChatParticipant[];
  messages: ChatMessage[];
  /** Vem só na lista de conversas, que traz apenas a última mensagem. */
  unreadCount?: number;
  /** Notificações desligadas por mim (`until` vazio = até reativar). Vem só na lista. */
  mute?: { until: string | null } | null;
  /** Grupo em que só os administradores escrevem. */
  onlyAdminsSend?: boolean;
};

export type ResultadoDaBusca = {
  id: string;
  chatId: string;
  content: string;
  createdAt: string;
  sender?: { id: string; name: string } | null;
  attachments: { fileName: string }[];
};

export type Agendada = { id: string; content: string; sendAt: string; error: string | null };

export type PreviaDeLink = { url: string; title: string; description: string | null; image: string | null; site: string };

export type Topico = { id: string; title: string; isPinned: boolean; messageCount: number; lastMessageAt?: string | null };

export type Leituras = { read: { user: ChatUser; readAt: string }[]; unread: ChatUser[] };

export type Ligacao = {
  id: string;
  chatId: string;
  origemChatId?: string;
  createdAt: string;
  mode?: 'direct' | 'group';
  type?: 'voice' | 'video';
  participants?: string[];
  status?: 'answered' | 'missed' | 'rejected' | 'cancelled';
};

export type ArquivoLocal = { uri: string; name: string; type: string; size?: number };
