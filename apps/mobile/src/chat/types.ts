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

export type ChatMessage = {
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
