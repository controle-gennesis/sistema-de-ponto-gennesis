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
  | { type: 'location'; lat: number; lng: number; label: string | null };

/** O que o app manda; o servidor completa e valida. */
export type NovoExtra =
  | { type: 'poll'; question: string; options: string[]; multiple: boolean }
  | { type: 'contact'; userId: string }
  | { type: 'event'; title: string; startsAt: string; local: string; description: string }
  | { type: 'location'; lat: number; lng: number; label: string };

export type RespostaDaMensagem = { userId: string; value: string; user: ChatUser };

export type ChatMessage = {
  extra?: ChatExtra | null;
  responses?: RespostaDaMensagem[];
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
  pinnedMessage?: ChatMessage | null;
  initiator: ChatUser;
  recipient: ChatUser | null;
  participants?: ChatParticipant[];
  messages: ChatMessage[];
};

export type Topico = { id: string; title: string; isPinned: boolean; messageCount: number };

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
