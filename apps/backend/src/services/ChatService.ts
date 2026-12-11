import { ChatStatus, ChatType, Prisma } from '@prisma/client';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import { prisma } from '../lib/prisma';
import { avisarConversaMudou, estaOnlineAoVivo, idsConectados } from '../realtime/chatLive';
import { avisarMensagem } from '../lib/chatPush';
import { gennecyBotUserWhereExclude, isGennecyBotUser } from '../lib/gennecyBotUser';
import { buildS3Location } from '../lib/awsS3Compat';
import { validarRespostas, type ChatExtra } from '../lib/chatExtra';

/** Quem votou na enquete ou respondeu ao evento. */
/** Quantas mensagens cada conversa pode ter fixadas no topo. */
const MAX_FIXADAS = 3;

const RESPOSTAS = {
  select: { userId: true, value: true, user: { select: { id: true, name: true, profilePhotoUrl: true } } },
  orderBy: { createdAt: 'asc' as const },
};

/** Quem reagiu e com qual emoji. */
const REACOES = {
  select: { userId: true, emoji: true, user: { select: { id: true, name: true } } },
  orderBy: { createdAt: 'asc' as const },
};

const CHAT_TOPIC_DELETE_ALLOWED_EMAILS = new Set(['controle@gennesisengenharia.com.br']);

function normalizeTopicTitle(title: string): string {
  return String(title ?? '').trim();
}

function assertValidTopicTitle(trimmedTitle: string): void {
  if (trimmedTitle.length < 2) {
    throw new Error('O título do tópico deve ter pelo menos 2 caracteres');
  }
  if (trimmedTitle.length > 200) {
    throw new Error('Título do tópico muito longo (máximo 200 caracteres)');
  }
}

export interface CreateChatData {
  initiatorId: string;
  recipientDepartment: string;
  initialMessage: string;
  attachments?: Array<{
    fileName: string;
    fileUrl: string;
    fileKey: string;
    fileSize: number;
    mimeType: string;
  }>;
}

export interface SendMessageData {
  chatId: string;
  senderId: string;
  content: string;
  /** ID da mensagem citada (mesmo chat; não pode ser mensagem de sistema) */
  replyToId?: string | null;
  /** Tópico da conversa (opcional; null = mensagem geral) */
  topicId?: string | null;
  /** Enquete, contato, evento ou localização, já validados */
  extra?: ChatExtra;
  attachments?: Array<{
    fileName: string;
    fileUrl: string;
    fileKey: string;
    fileSize: number;
    mimeType: string;
  }>;
}

export class ChatService {
  private s3: S3Client | null;
  private bucketName: string;
  private region: string;
  private useLocal: boolean;

  // Função auxiliar para normalizar departamentos (remove acentos e converte para uppercase)
  private normalizeDepartment(dept: string | null | undefined): string {
    if (!dept) return '';
    return dept.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  /** Grupo ou sala temporária de chamada (participantes em `ChatParticipant`). */
  private isParticipantManagedDirectChat(chatType: ChatType): boolean {
    return chatType === ChatType.GROUP || chatType === ChatType.GROUP_CALL;
  }

  /**
   * Filtro por usuário (limpar só pra mim + apagar só pra mim), estilo WhatsApp.
   */
  private async getPersonalMessagesWhere(userId: string, chatId: string): Promise<Prisma.MessageWhereInput> {
    const [privacy, hiddenRows] = await Promise.all([
      prisma.chatUserPrivacy.findUnique({
        where: { userId_chatId: { userId, chatId } }
      }),
      prisma.messageHiddenForUser.findMany({
        where: { userId, message: { chatId } },
        select: { messageId: true }
      })
    ]);

    const parts: Prisma.MessageWhereInput[] = [];
    if (privacy?.clearedAt) {
      parts.push({ createdAt: { gt: privacy.clearedAt } });
    }
    const hiddenIds = hiddenRows.map((h: { messageId: string }) => h.messageId).filter(Boolean);
    if (hiddenIds.length > 0) {
      parts.push({ id: { notIn: hiddenIds } });
    }

    if (parts.length === 0) return {};
    return parts.length === 1 ? parts[0]! : { AND: parts };
  }

  constructor() {
    this.useLocal = (process.env.STORAGE_PROVIDER || '').toLowerCase() === 'local'
      || !process.env.AWS_ACCESS_KEY_ID
      || !process.env.AWS_SECRET_ACCESS_KEY;

    this.region = process.env.AWS_REGION || 'us-east-1';
    this.s3 = this.useLocal ? null : new S3Client({
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
      },
      region: this.region,
    });

    this.bucketName = process.env.AWS_S3_BUCKET || 'sistema-ponto-fotos';
  }

  private saveFileLocally(file: any): {
    url: string;
    key: string;
    size: number;
    mimeType: string;
  } {
    const uploadsDir = path.join(process.cwd(), 'apps', 'backend', 'uploads', 'messages');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    const fileExtension = path.extname(file.originalname);
    const fileName = `${uuidv4()}${fileExtension}`;
    const filePath = path.join(uploadsDir, fileName);

    fs.writeFileSync(filePath, file.buffer);

    return {
      url: `/uploads/messages/${fileName}`,
      key: `messages/${fileName}`,
      size: file.size,
      mimeType: file.mimetype || 'application/octet-stream'
    };
  }

  /**
   * Cria um novo chat (conversa pendente)
   */
  async createChat(data: CreateChatData) {
    const { initiatorId, recipientDepartment, initialMessage, attachments = [] } = data;

    // Validar setor destinatário (normalizado)
    const validDepartments = [
      'PROJETOS',
      'CONTRATOS E LICITACOES',
      'SUPRIMENTOS',
      'JURIDICO',
      'DEPARTAMENTO PESSOAL',
      'ENGENHARIA',
      'ADMINISTRATIVO',
      'FINANCEIRO'
    ];

    const normalizedDepartment = this.normalizeDepartment(recipientDepartment);
    if (!validDepartments.includes(normalizedDepartment)) {
      throw new Error('Setor destinatário inválido');
    }

    // Criar chat e primeira mensagem
    const chat = await prisma.chat.create({
      data: {
        initiatorId,
        recipientDepartment: normalizedDepartment,
        status: ChatStatus.PENDING,
        lastMessageAt: new Date(),
        messages: {
          create: {
            senderId: initiatorId,
            content: initialMessage,
            isRead: false,
            attachments: {
              create: attachments.map(att => ({
                fileName: att.fileName,
                fileUrl: att.fileUrl,
                fileKey: att.fileKey,
                fileSize: att.fileSize,
                mimeType: att.mimeType
              }))
            }
          }
        }
      },
      include: {
        initiator: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        messages: {
          include: {
            sender: {
              select: {
                id: true,
                name: true,
                email: true
              }
            },
            attachments: true
          },
          orderBy: {
            createdAt: 'asc'
          }
        }
      }
    });

    return chat;
  }

  /**
   * Aceita uma conversa pendente
   */
  async acceptChat(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId }
    });

    if (!chat) {
      throw new Error('Chat não encontrado');
    }

    if (chat.status !== ChatStatus.PENDING) {
      throw new Error('Chat não está pendente de aceitação');
    }

    // Verificar se o usuário pertence ao setor destinatário
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true }
    });

    if (!user?.employee) {
      throw new Error('Usuário não possui departamento associado');
    }

    // Normalizar ambos os departamentos para comparação
    const userDepartment = this.normalizeDepartment(user.employee.department);
    const chatDepartment = this.normalizeDepartment(chat.recipientDepartment);

    if (userDepartment !== chatDepartment) {
      throw new Error('Usuário não tem permissão para aceitar este chat');
    }

    const updated = await prisma.chat.update({
      where: { id: chatId },
      data: {
        status: ChatStatus.ACCEPTED,
        acceptedBy: userId,
        acceptedAt: new Date()
      },
      include: {
        initiator: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        accepter: {
          select: {
            id: true,
            name: true,
            email: true
          }
        },
        messages: {
          include: {
            sender: {
              select: {
                id: true,
                name: true,
                email: true
              }
            },
            attachments: true
          },
          orderBy: {
            createdAt: 'asc'
          }
        }
      }
    });

    return updated;
  }

  /**
   * Rejeita uma conversa (deleta)
   */
  async rejectChat(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId }
    });

    if (!chat) {
      throw new Error('Chat não encontrado');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true }
    });

    if (!user?.employee) {
      throw new Error('Usuário não possui departamento');
    }

    const userDepartment = this.normalizeDepartment(user.employee.department);
    const chatDepartment = this.normalizeDepartment(chat.recipientDepartment);

    if (userDepartment !== chatDepartment) {
      throw new Error('Usuário não tem permissão para rejeitar este chat');
    }

    await prisma.chat.delete({
      where: { id: chatId }
    });

    return { success: true };
  }

  /**
   * Deleta uma conversa (permite iniciador ou destinatário)
   */
  async deleteChat(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId }
    });

    if (!chat) {
      throw new Error('Chat não encontrado');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true }
    });

    if (!user?.employee) {
      throw new Error('Usuário não possui departamento');
    }

    const userDepartment = this.normalizeDepartment(user.employee.department);
    const isInitiator = chat.initiatorId === userId;
    const isRecipient = userDepartment === this.normalizeDepartment(chat.recipientDepartment);

    if (!isInitiator && !isRecipient) {
      throw new Error('Usuário não tem permissão para deletar este chat');
    }

    await prisma.chat.delete({
      where: { id: chatId }
    });

    return { success: true };
  }

  /**
   * Envia mensagem em um chat
   */
  async sendMessage(data: SendMessageData) {
    const { chatId, senderId, content, attachments = [] } = data;

    const chat = await prisma.chat.findUnique({
      where: { id: chatId }
    });

    if (!chat) {
      throw new Error('Chat não encontrado');
    }

    if (chat.status === ChatStatus.CLOSED) {
      throw new Error('Chat está encerrado');
    }

    // Verificar se o usuário pode enviar mensagem neste chat
    const user = await prisma.user.findUnique({
      where: { id: senderId },
      include: { employee: true }
    });

    if (!user) {
      throw new Error('Usuário não encontrado');
    }

    const canSend = 
      chat.initiatorId === senderId || 
      (user.employee && this.normalizeDepartment(user.employee.department) === this.normalizeDepartment(chat.recipientDepartment));

    if (!canSend) {
      throw new Error('Usuário não tem permissão para enviar mensagem neste chat');
    }

    // Se o chat estava pendente e o remetente é do setor destinatário, aceitar automaticamente
    if (chat.status === ChatStatus.PENDING && user.employee && 
        this.normalizeDepartment(user.employee.department) === this.normalizeDepartment(chat.recipientDepartment)) {
      await prisma.chat.update({
        where: { id: chatId },
        data: {
          status: ChatStatus.ACCEPTED,
          acceptedBy: senderId,
          acceptedAt: new Date()
        }
      });
    }

    const message = await prisma.message.create({
      data: {
        chatId,
        senderId,
        content,
        isRead: false,
        attachments: {
          create: attachments.map(att => ({
            fileName: att.fileName,
            fileUrl: att.fileUrl,
            fileKey: att.fileKey,
            fileSize: att.fileSize,
            mimeType: att.mimeType
          }))
        }
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        attachments: true
      }
    });

    // Atualizar lastMessageAt do chat
    await prisma.chat.update({
      where: { id: chatId },
      data: {
        lastMessageAt: new Date()
      }
    });
    // Quem está com o chat aberto recebe na hora, sem esperar a próxima consulta.
    void avisarConversaMudou(chatId);

    return message;
  }

  /**
   * Lista chats pendentes de um setor
   */
  async getPendingChats(department: string) {
    const normalizedDepartment = this.normalizeDepartment(department);
    const chats = await prisma.chat.findMany({
      where: {
        recipientDepartment: normalizedDepartment,
        status: ChatStatus.PENDING
      },
      include: {
        initiator: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        messages: {
          take: 1,
          orderBy: {
            createdAt: 'desc'
          },
          include: {
            sender: {
              select: {
                name: true
              }
            }
          }
        }
      },
      // Sem "nulls: last", o Postgres põe primeiro as conversas sem data e elas ficavam acima da mais nova.
      orderBy: {
        lastMessageAt: { sort: 'desc', nulls: 'last' }
      }
    });

    return chats;
  }

  /**
   * Lista chats ativos de um usuário
   */
  async getActiveChats(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true }
    });

    if (!user?.employee) {
      return [];
    }

    const department = this.normalizeDepartment(user.employee.department);

    const chats = await prisma.chat.findMany({
      where: {
        OR: [
          // Chats criados pelo usuário (mostrar PENDING e ACCEPTED)
          { 
            initiatorId: userId, 
            status: { in: [ChatStatus.PENDING, ChatStatus.ACCEPTED] }
          },
          // Chats aceitos do setor do usuário
          { recipientDepartment: department, status: ChatStatus.ACCEPTED }
        ]
      },
      include: {
        initiator: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        accepter: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        messages: {
          take: 1,
          orderBy: {
            createdAt: 'desc'
          },
          include: {
            sender: {
              select: {
                name: true
              }
            }
          }
        }
      },
      // Sem "nulls: last", o Postgres põe primeiro as conversas sem data e elas ficavam acima da mais nova.
      orderBy: {
        lastMessageAt: { sort: 'desc', nulls: 'last' }
      }
    });

    await this.applyViewerReadState(userId, chats.flatMap((c) => c.messages));

    return chats;
  }

  /**
   * Lista chats encerrados de um usuário
   */
  async getClosedChats(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true }
    });

    if (!user?.employee) {
      return [];
    }

    const department = this.normalizeDepartment(user.employee.department);

    const chats = await prisma.chat.findMany({
      where: {
        status: ChatStatus.CLOSED,
        OR: [
          // Chats criados pelo usuário
          { initiatorId: userId },
          // Chats do setor do usuário que foram fechados
          { recipientDepartment: department }
        ]
      },
      include: {
        initiator: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        accepter: {
          select: {
            id: true,
            name: true,
            email: true,
            employee: {
              select: {
                department: true,
                position: true
              }
            }
          }
        },
        messages: {
          take: 1,
          orderBy: {
            createdAt: 'desc'
          },
          include: {
            sender: {
              select: {
                name: true
              }
            }
          }
        }
      },
      orderBy: {
        closedAt: 'desc'
      }
    });

    return chats;
  }

  /**
   * Obtém um chat específico com todas as mensagens
   */
  async getChatById(chatId: string, userId: string) {
    try {
      if (!chatId || !userId) {
        throw new Error('ID do chat e ID do usuário são obrigatórios');
      }

      const chat = await prisma.chat.findUnique({
        where: { id: chatId },
        include: {
          initiator: {
            select: {
              id: true,
              name: true,
              email: true,
              employee: {
                select: {
                  department: true,
                  position: true
                }
              }
            }
          },
          accepter: {
            select: {
              id: true,
              name: true,
              email: true,
              employee: {
                select: {
                  department: true,
                  position: true
                }
              }
            }
          },
          messages: {
            include: {
              sender: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  employee: {
                    select: {
                      department: true,
                      position: true
                    }
                  }
                }
              },
              attachments: {
                select: {
                  id: true,
                  fileName: true,
                  fileUrl: true,
                  fileSize: true,
                  mimeType: true
                }
              }
            },
            orderBy: {
              createdAt: 'asc'
            }
          }
        }
      });

      if (!chat) {
        throw new Error('Chat não encontrado');
      }

      // Verificar permissão
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { employee: true }
      });

      if (!user) {
        throw new Error('Usuário não encontrado');
      }

      // Verificar permissão: iniciador ou membro do setor destinatário
      const isInitiator = chat.initiatorId === userId;
      let isRecipient = false;

      // Se for o iniciador, já tem permissão
      if (isInitiator) {
        return chat;
      }

      // Verificar se é do setor destinatário
      if (user.employee && user.employee.department && chat.recipientDepartment) {
        try {
          const userDepartment = this.normalizeDepartment(user.employee.department);
          const chatDepartment = this.normalizeDepartment(chat.recipientDepartment);
          isRecipient = userDepartment === chatDepartment && userDepartment !== '';
        } catch (normalizeError) {
          console.error('Erro ao normalizar departamentos:', normalizeError);
          // Se houver erro na normalização, não conceder permissão
          isRecipient = false;
        }
      }

      if (!isRecipient) {
        throw new Error('Usuário não tem permissão para ver este chat');
      }

      return chat;
    } catch (error: any) {
      console.error('Erro em getChatById:', {
        chatId,
        userId,
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }

  /**
   * Marca mensagens como lidas
   */
  async markMessagesAsRead(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      select: {
        chatType: true,
        initiatorId: true,
        recipientId: true,
        participants: { select: { userId: true } }
      }
    });

    if (!chat) throw new Error('Chat não encontrado');

    if (
      chat.chatType === ChatType.GROUP ||
      chat.chatType === ChatType.GROUP_CALL ||
      chat.chatType === ChatType.DIRECT
    ) {
      const hasAccess = this.isParticipantManagedDirectChat(chat.chatType)
        ? chat.participants.some((p) => p.userId === userId)
        : chat.initiatorId === userId || chat.recipientId === userId;
      if (!hasAccess) throw new Error('Você não tem acesso a este chat');
    }

    const personal = await this.getPersonalMessagesWhere(userId, chatId);

    let novasLidas = await this.registerMessageReads(chatId, userId, personal);

    if (this.isParticipantManagedDirectChat(chat.chatType)) {
      await this.markGroupMessagesReadByEveryone(chatId);
    } else {
      const { count } = await prisma.message.updateMany({
        where: {
          chatId,
          senderId: { not: userId },
          isRead: false,
          ...personal
        },
        data: {
          isRead: true,
          readAt: new Date()
        }
      });
      novasLidas += count;
    }
    // Quem mandou vê o ✓✓ azul na hora. Só avisa quando algo mudou: reabrir uma conversa já lida
    // não gera aviso (e não entra em ciclo com a tela que recarrega ao receber o aviso).
    if (novasLidas > 0) void avisarConversaMudou(chatId);

    return { success: true };
  }

  /**
   * Em grupo, `isRead` (o ✓✓ azul de quem enviou) só liga quando todos os outros leram.
   * Quem entrou depois do envio não conta.
   */
  private async markGroupMessagesReadByEveryone(chatId: string) {
    const [members, pending] = await Promise.all([
      prisma.chatParticipant.findMany({
        where: { chatId },
        select: { userId: true, joinedAt: true, user: { select: { email: true } } }
      }),
      prisma.message.findMany({
        where: { chatId, isRead: false },
        select: { id: true, senderId: true, createdAt: true, reads: { select: { userId: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500
      })
    ]);

    const done = pending
      .filter((m) => {
        if (m.reads.length === 0) return false;
        const readers = new Set(m.reads.map((r) => r.userId));
        // O robô do sistema não abre conversas, então não segura o ✓✓.
        return members.every(
          (p) =>
            p.userId === m.senderId ||
            p.joinedAt > m.createdAt ||
            readers.has(p.userId) ||
            isGennecyBotUser(p.user)
        );
      })
      .map((m) => m.id);
    if (done.length === 0) return;

    await prisma.message.updateMany({
      where: { id: { in: done } },
      data: { isRead: true, readAt: new Date() }
    });
  }

  /**
   * Para quem está vendo, a mensagem dos outros conta como lida assim que ele mesmo lê,
   * ainda que o resto do grupo não tenha lido (contador e avisos são de cada um).
   */
  private async applyViewerReadState(
    userId: string,
    messages: { id: string; senderId: string; isRead: boolean }[]
  ) {
    const pending = messages.filter((m) => !m.isRead && m.senderId !== userId);
    if (pending.length === 0) return;
    const rows = await prisma.messageRead.findMany({
      where: { userId, messageId: { in: pending.map((m) => m.id) } },
      select: { messageId: true }
    });
    const mine = new Set(rows.map((r) => r.messageId));
    for (const m of pending) {
      if (mine.has(m.id)) m.isRead = true;
    }
  }

  /** Anota que esta pessoa leu as mensagens dos outros (as mais recentes). */
  /** Registra a leitura e devolve quantas mensagens passaram a estar lidas por esta pessoa. */
  private async registerMessageReads(chatId: string, userId: string, personal: Prisma.MessageWhereInput): Promise<number> {
    try {
      const pending = await prisma.message.findMany({
        where: {
          AND: [personal],
          chatId,
          senderId: { not: userId },
          isSystem: false,
          reads: { none: { userId } }
        },
        select: { id: true },
        orderBy: { createdAt: 'desc' },
        take: 200
      });
      if (pending.length === 0) return 0;
      const { count } = await prisma.messageRead.createMany({
        data: pending.map((m) => ({ messageId: m.id, userId })),
        skipDuplicates: true
      });
      return count;
    } catch (error) {
      // O registro de leitura nunca pode impedir a conversa de abrir.
      console.error('[chat] não foi possível registrar a leitura', error);
      return 0;
    }
  }

  /** Quem já leu uma mensagem e quem falta. Só quem enviou pode consultar. */
  async getMessageReaders(userId: string, messageId: string) {
    const person = { select: { id: true, name: true, profilePhotoUrl: true } } as const;
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      include: {
        reads: { select: { userId: true, readAt: true } },
        chat: {
          select: {
            chatType: true,
            initiator: person,
            recipient: person,
            participants: { select: { user: person } }
          }
        }
      }
    });
    if (!message) throw new Error('Mensagem não encontrada');
    if (message.senderId !== userId) throw new Error('Só quem enviou pode ver quem leu a mensagem');

    const { chat } = message;
    const isDirect = chat.chatType === ChatType.DIRECT;
    const people = isDirect
      ? [chat.initiator, chat.recipient]
      : chat.participants.map((p) => p.user);
    const readAtByUser = new Map(message.reads.map((r) => [r.userId, r.readAt]));
    // Em conversa direta, mensagens anteriores a este registro usam a leitura da própria mensagem.
    const fallback = isDirect && message.isRead ? message.readAt : null;

    const read: { user: NonNullable<(typeof people)[number]>; readAt: Date }[] = [];
    const unread: NonNullable<(typeof people)[number]>[] = [];
    for (const user of people) {
      if (!user || user.id === userId) continue;
      const readAt = readAtByUser.get(user.id) ?? fallback;
      if (readAt) read.push({ user, readAt });
      else unread.push(user);
    }
    read.sort((a, b) => a.readAt.getTime() - b.readAt.getTime());
    return { read, unread };
  }

  /**
   * Encerra um chat
   */
  async closeChat(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId }
    });

    if (!chat) {
      throw new Error('Chat não encontrado');
    }

    if (chat.status === ChatStatus.CLOSED) {
      throw new Error('Chat já está encerrado');
    }

    // Verificar permissão (qualquer participante pode encerrar)
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true }
    });

    if (!user) {
      throw new Error('Usuário não encontrado');
    }

    const hasPermission = 
      chat.initiatorId === userId || 
      (user.employee && this.normalizeDepartment(user.employee.department) === this.normalizeDepartment(chat.recipientDepartment));

    if (!hasPermission) {
      throw new Error('Usuário não tem permissão para encerrar este chat');
    }

    const updated = await prisma.chat.update({
      where: { id: chatId },
      data: {
        status: ChatStatus.CLOSED,
        closedBy: userId,
        closedAt: new Date()
      }
    });

    return updated;
  }

  /**
   * Conta chats pendentes de um setor
   */
  async getPendingChatsCount(department: string) {
    const normalizedDepartment = this.normalizeDepartment(department);
    const count = await prisma.chat.count({
      where: {
        recipientDepartment: normalizedDepartment,
        status: ChatStatus.PENDING
      }
    });

    return count;
  }

  /**
   * Conta mensagens não lidas de um usuário
   */
  async getUnreadMessagesCount(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { employee: true }
    });

    if (!user?.employee) {
      return 0;
    }

    const department = this.normalizeDepartment(user.employee.department);

    // Contar mensagens não lidas em chats ativos onde o usuário não é o remetente
    const count = await prisma.message.count({
      where: {
        chat: {
          OR: [
            { initiatorId: userId },
            { recipientDepartment: department, status: ChatStatus.ACCEPTED }
          ],
          status: ChatStatus.ACCEPTED
        },
        senderId: { not: userId },
        isRead: false,
        reads: { none: { userId } }
      }
    });

    return count;
  }

  // ===========================================================
  //  CHAT DIRETO E EM GRUPO (estilo WhatsApp)
  // ===========================================================

  private readonly directChatUserInclude = {
    id: true,
    name: true,
    email: true,
    profilePhotoUrl: true,
    employee: {
      select: {
        department: true,
        position: true,
        employeeId: true
      }
    }
  } as const;

  private buildMessageFavoriteInclude(favoriteUserId?: string) {
    if (!favoriteUserId) return {};
    return {
      favorites: {
        where: { userId: favoriteUserId },
        select: { id: true }
      }
    };
  }

  /** Trecho incluído ao carregar mensagem citada (resposta) */
  private buildReplyToInclude() {
    return {
      select: {
        id: true,
        content: true,
        deletedAt: true,
        isSystem: true,
        sender: { select: this.directChatUserInclude },
        attachments: {
          select: { id: true, fileName: true, mimeType: true },
          take: 1,
          orderBy: { createdAt: 'asc' as const }
        }
      }
    };
  }

  private buildChatIncludeWithoutMessages() {
    return {
      initiator: { select: this.directChatUserInclude },
      recipient: { select: this.directChatUserInclude },
      participants: {
        include: {
          user: { select: this.directChatUserInclude }
        },
        orderBy: { joinedAt: 'asc' as const }
      },
      pinnedMessage: {
        include: {
          sender: { select: this.directChatUserInclude },
          attachments: true,
          replyTo: this.buildReplyToInclude(),
          responses: RESPOSTAS, reactions: REACOES
        }
      },
      // Até 3, da mais antiga para a mais nova.
      pinnedMessages: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          message: {
            include: {
              sender: { select: this.directChatUserInclude },
              attachments: true,
              replyTo: this.buildReplyToInclude(),
              responses: RESPOSTAS, reactions: REACOES
            }
          }
        }
      }
    };
  }

  private buildChatInclude(
    includeAllMessages = false,
    favoriteUserId?: string,
    messageWhere?: Prisma.MessageWhereInput
  ) {
    const fav = this.buildMessageFavoriteInclude(favoriteUserId);
    const msgFilter =
      messageWhere && Object.keys(messageWhere).length > 0 ? { where: messageWhere } : {};
    return {
      ...this.buildChatIncludeWithoutMessages(),
      messages: includeAllMessages
        ? {
            ...msgFilter,
            include: {
              sender: { select: this.directChatUserInclude },
              attachments: true,
              replyTo: this.buildReplyToInclude(),
              responses: RESPOSTAS, reactions: REACOES,
              ...fav
            },
            orderBy: { createdAt: 'asc' as const }
          }
        : {
            ...msgFilter,
            take: 1,
            orderBy: { createdAt: 'desc' as const },
            include: {
              sender: { select: this.directChatUserInclude },
              attachments: true,
              replyTo: this.buildReplyToInclude(),
              responses: RESPOSTAS, reactions: REACOES,
              ...fav
            }
          }
    };
  }

  /** Mensagem de evento no histórico (não conta como não lida). */
  private async createSystemMessage(chatId: string, actorUserId: string, content: string) {
    const message = await prisma.message.create({
      data: {
        chatId,
        senderId: actorUserId,
        content,
        isSystem: true,
        isRead: true,
      },
      include: {
        sender: { select: this.directChatUserInclude },
        attachments: true,
      },
    });
    await prisma.chat.update({
      where: { id: chatId },
      data: { lastMessageAt: new Date() }
    });
    return message;
  }

  /**
   * Fixa uma mensagem no topo do chat (qualquer participante)
   */
  async pinMessage(chatId: string, userId: string, messageId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: { select: { userId: true } } }
    });
    if (!chat) throw new Error('Chat não encontrado');
    if (
      chat.chatType !== ChatType.DIRECT &&
      chat.chatType !== ChatType.GROUP &&
      chat.chatType !== ChatType.GROUP_CALL
    ) {
      throw new Error('Tipo de chat não suportado');
    }
    const hasAccess = this.isParticipantManagedDirectChat(chat.chatType)
      ? chat.participants.some((p) => p.userId === userId)
      : chat.initiatorId === userId || chat.recipientId === userId;
    if (!hasAccess) throw new Error('Você não tem acesso a este chat');

    const pinTarget = await prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, chatId: true, content: true, deletedAt: true, isSystem: true }
    });
    if (!pinTarget || pinTarget.chatId !== chatId) throw new Error('Mensagem não encontrada neste chat');
    if (pinTarget.isSystem) throw new Error('Não é possível fixar mensagens de evento');

    // Até MAX_FIXADAS por conversa: passando disso, sai a fixada há mais tempo.
    const jaFixada = await prisma.$transaction(async (tx) => {
      const atuais = await tx.chatPinnedMessage.findMany({ where: { chatId }, orderBy: { createdAt: 'asc' } });
      if (atuais.some((p) => p.messageId === messageId)) return true;
      const sobra = atuais.length - (MAX_FIXADAS - 1);
      if (sobra > 0) {
        await tx.chatPinnedMessage.deleteMany({ where: { id: { in: atuais.slice(0, sobra).map((p) => p.id) } } });
      }
      await tx.chatPinnedMessage.create({ data: { chatId, messageId, pinnedById: userId } });
      // A mais recente também fica no campo antigo, que é o que os apps antigos leem.
      await tx.chat.update({ where: { id: chatId }, data: { pinnedMessageId: messageId } });
      return false;
    });

    // Já estava fixada: nada muda, então não avisa no chat de novo.
    if (!jaFixada) {
      const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
      const actorName = actor?.name?.trim() || 'Alguém';
      let sysText = `${actorName} fixou uma mensagem.`;
      if (!pinTarget.deletedAt && pinTarget.content && pinTarget.content !== '📎') {
        const c = pinTarget.content;
        sysText =
          `${actorName} fixou a mensagem: «${c.slice(0, 100)}${c.length > 100 ? '…' : ''}».`;
      }
      try {
        await this.createSystemMessage(chatId, userId, sysText);
      } catch (e) {
        console.error('[ChatService.pinMessage] createSystemMessage falhou:', e);
        // Mantém mensagem fixada; evento pode falhar se migração isSystem não foi aplicada, etc.
      }
    }

    const mw = await this.getPersonalMessagesWhere(userId, chatId);
    const out = await prisma.chat.findUnique({
      where: { id: chatId },
      include: this.buildChatInclude(true, userId, mw)
    });
    if (!out) throw new Error('Chat não encontrado');
    return out;
  }

  /** Deixa em `pinnedMessageId` a fixada mais recente que sobrou (ou nenhuma). */
  private async atualizarFixadaMaisRecente(chatId: string) {
    const ultima = await prisma.chatPinnedMessage.findFirst({ where: { chatId }, orderBy: { createdAt: 'desc' } });
    await prisma.chat.update({ where: { id: chatId }, data: { pinnedMessageId: ultima?.messageId ?? null } });
  }

  /**
   * Desafixa uma mensagem do chat (sem `messageId`, a fixada mais recente)
   */
  async unpinMessage(chatId: string, userId: string, messageId?: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: { select: { userId: true } } }
    });
    if (!chat) throw new Error('Chat não encontrado');
    if (
      chat.chatType !== ChatType.DIRECT &&
      chat.chatType !== ChatType.GROUP &&
      chat.chatType !== ChatType.GROUP_CALL
    ) {
      throw new Error('Tipo de chat não suportado');
    }
    const hasAccess = this.isParticipantManagedDirectChat(chat.chatType)
      ? chat.participants.some((p) => p.userId === userId)
      : chat.initiatorId === userId || chat.recipientId === userId;
    if (!hasAccess) throw new Error('Você não tem acesso a este chat');

    // Sem id (apps antigos): tira a mais recente, que é a única que eles mostram.
    const alvo = messageId || chat.pinnedMessageId;
    if (alvo) await prisma.chatPinnedMessage.deleteMany({ where: { chatId, messageId: alvo } });
    await this.atualizarFixadaMaisRecente(chatId);

    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const actorName = actor?.name?.trim() || 'Alguém';
    try {
      await this.createSystemMessage(chatId, userId, `${actorName} desfixou a mensagem.`);
    } catch (e) {
      console.error('[ChatService.unpinMessage] createSystemMessage falhou:', e);
    }

    const mw = await this.getPersonalMessagesWhere(userId, chatId);
    const out = await prisma.chat.findUnique({
      where: { id: chatId },
      include: this.buildChatInclude(true, userId, mw)
    });
    if (!out) throw new Error('Chat não encontrado');
    return out;
  }

  /**
   * Retorna (ou cria) o chat direto entre dois usuários
   */
  async getOrCreateDirectChat(initiatorId: string, recipientId: string) {
    if (initiatorId === recipientId) {
      throw new Error('Você não pode iniciar um chat consigo mesmo');
    }

    // Verificar se já existe um chat direto entre esses dois usuários
    const existing = await prisma.chat.findFirst({
      where: {
        chatType: ChatType.DIRECT,
        OR: [
          { initiatorId, recipientId },
          { initiatorId: recipientId, recipientId: initiatorId }
        ]
      },
      select: { id: true }
    });

    if (existing) {
      const mw = await this.getPersonalMessagesWhere(initiatorId, existing.id);
      const full = await prisma.chat.findUnique({
        where: { id: existing.id },
        include: this.buildChatInclude(true, initiatorId, mw)
      });
      if (!full) throw new Error('Chat não encontrado');
      return full;
    }

    // Criar novo chat direto
    const created = await prisma.chat.create({
      data: {
        chatType: ChatType.DIRECT,
        initiatorId,
        recipientId,
        recipientDepartment: null,
        status: ChatStatus.ACCEPTED,
        acceptedAt: new Date()
      },
      select: { id: true }
    });

    const mwNew = await this.getPersonalMessagesWhere(initiatorId, created.id);
    const chat = await prisma.chat.findUnique({
      where: { id: created.id },
      include: this.buildChatInclude(true, initiatorId, mwNew)
    });
    if (!chat) throw new Error('Chat não encontrado');
    return chat;
  }

  /**
   * Cria um novo grupo
   */
  async createGroupChat(
    creatorId: string,
    groupName: string,
    participantIds: string[],
    options?: { groupDescription?: string; groupAvatarUrl?: string }
  ) {
    const cleanedName = String(groupName || '').trim();
    if (cleanedName.length < 2) {
      throw new Error('Nome do grupo deve ter ao menos 2 caracteres');
    }

    const normalizedParticipants = Array.from(
      new Set(participantIds.filter(Boolean).filter((id) => id !== creatorId))
    );
    if (normalizedParticipants.length === 0) {
      throw new Error('Selecione ao menos 1 participante para criar o grupo');
    }

    const users = await prisma.user.findMany({
      where: { id: { in: normalizedParticipants }, isActive: true },
      select: { id: true }
    });

    if (users.length !== normalizedParticipants.length) {
      throw new Error('Um ou mais participantes são inválidos');
    }

    const cleanedDesc = options?.groupDescription?.trim() || null;

    const chat = await prisma.chat.create({
      data: {
        chatType: ChatType.GROUP,
        groupName: cleanedName,
        groupDescription: cleanedDesc,
        groupAvatarUrl: options?.groupAvatarUrl || null,
        initiatorId: creatorId,
        status: ChatStatus.ACCEPTED,
        acceptedBy: creatorId,
        acceptedAt: new Date(),
        participants: {
          create: [
            { userId: creatorId, isAdmin: true },
            ...normalizedParticipants.map((id) => ({ userId: id, isAdmin: false }))
          ]
        }
      },
      select: { id: true }
    });

    const mwGrp = await this.getPersonalMessagesWhere(creatorId, chat.id);
    const full = await prisma.chat.findUnique({
      where: { id: chat.id },
      include: this.buildChatInclude(true, creatorId, mwGrp)
    });
    if (!full) throw new Error('Grupo criado mas não recuperado');
    return full;
  }

  /**
   * Usuário sai de um grupo (remove participação). Se não restar ninguém, remove o chat.
   */
  async leaveGroupChat(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      select: { id: true, chatType: true }
    });

    if (!chat) throw new Error('Chat não encontrado');
    if (chat.chatType !== ChatType.GROUP) {
      throw new Error('Apenas grupos podem ser abandonados por este fluxo');
    }

    const participant = await prisma.chatParticipant.findUnique({
      where: { chatId_userId: { chatId, userId } }
    });
    if (!participant) throw new Error('Você não participa deste grupo');

    const memberCount = await prisma.chatParticipant.count({ where: { chatId } });
    const leaver = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true }
    });
    const actorName = leaver?.name?.trim() || 'Um membro';
    const sysLine = `${actorName} saiu.`;
    const leavingWasAdmin = participant.isAdmin;

    await prisma.$transaction(async (tx) => {
      if (memberCount > 1) {
        await tx.message.create({
          data: {
            chatId,
            senderId: userId,
            content: sysLine,
            isSystem: true,
            isRead: true
          }
        });
        await tx.chat.update({
          where: { id: chatId },
          data: { lastMessageAt: new Date() }
        });
      }
      await tx.chatParticipant.delete({
        where: { chatId_userId: { chatId, userId } }
      });
      const remaining = await tx.chatParticipant.count({ where: { chatId } });
      if (remaining === 0) {
        await tx.chat.delete({ where: { id: chatId } });
      } else if (leavingWasAdmin) {
        const adminsLeft = await tx.chatParticipant.count({
          where: { chatId, isAdmin: true }
        });
        if (adminsLeft === 0) {
          const eldest = await tx.chatParticipant.findFirst({
            where: { chatId },
            orderBy: { joinedAt: 'asc' }
          });
          if (eldest) {
            await tx.chatParticipant.update({
              where: { chatId_userId: { chatId, userId: eldest.userId } },
              data: { isAdmin: true }
            });
          }
        }
      }
    });

    return { left: true };
  }

  /** Retorna o chat do grupo se o userId for membro (helper interno). */
  private async assertGroupMember(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: true }
    });
    if (!chat) throw new Error('Chat não encontrado');
    if (chat.chatType !== ChatType.GROUP) throw new Error('Não é um grupo');
    const uid = String(userId);
    if (!chat.participants.find((p) => String(p.userId) === uid)) {
      throw new Error('Você não participa deste grupo');
    }
    return chat;
  }

  /** Faz upload de nova foto para o grupo e salva a URL. */
  async updateGroupAvatar(chatId: string, userId: string, file: any) {
    await this.assertGroupMember(chatId, userId);
    const uploadResult = await this.uploadFile(file, userId);
    const mwAv = await this.getPersonalMessagesWhere(userId, chatId);
    return prisma.chat.update({
      where: { id: chatId },
      data: { groupAvatarUrl: uploadResult.url },
      include: this.buildChatInclude(false, userId, mwAv)
    });
  }

  /** Remove a foto do grupo (seta null). */
  async removeGroupAvatar(chatId: string, userId: string) {
    await this.assertGroupMember(chatId, userId);
    const mwRm = await this.getPersonalMessagesWhere(userId, chatId);
    return prisma.chat.update({
      where: { id: chatId },
      data: { groupAvatarUrl: null },
      include: this.buildChatInclude(false, userId, mwRm)
    });
  }

  /**
   * Atualiza nome e/ou descrição do grupo (qualquer membro do grupo)
   */
  async updateGroupChat(
    chatId: string,
    userId: string,
    data: { groupName?: string; groupDescription?: string | null; onlyAdminsSend?: boolean }
  ) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: true }
    });

    if (!chat) throw new Error('Chat não encontrado');
    if (chat.chatType !== ChatType.GROUP) {
      throw new Error('Apenas grupos podem ser editados por este fluxo');
    }

    const uid = String(userId);
    const participant = chat.participants.find((p) => String(p.userId) === uid);
    if (!participant) throw new Error('Você não participa deste grupo');

    const updateData: { groupName?: string; groupDescription?: string | null; onlyAdminsSend?: boolean } = {};

    if (data.onlyAdminsSend !== undefined) {
      if (!participant.isAdmin) throw new Error('Só administradores podem mudar quem envia mensagens');
      updateData.onlyAdminsSend = Boolean(data.onlyAdminsSend);
    }

    if (data.groupName !== undefined) {
      const cleaned = String(data.groupName || '').trim();
      if (cleaned.length < 2) {
        throw new Error('Nome do grupo deve ter ao menos 2 caracteres');
      }
      updateData.groupName = cleaned;
    }

    if (data.groupDescription !== undefined) {
      if (data.groupDescription === null || data.groupDescription === '') {
        updateData.groupDescription = null;
      } else {
        const desc = String(data.groupDescription).trim();
        if (desc.length > 500) {
          throw new Error('Descrição muito longa (máximo 500 caracteres)');
        }
        updateData.groupDescription = desc;
      }
    }

    if (Object.keys(updateData).length === 0) {
      throw new Error('Nada para atualizar');
    }

    const prevName = (chat.groupName ?? '').trim();
    const prevDesc = chat.groupDescription ?? null;

    await prisma.chat.update({
      where: { id: chatId },
      data: updateData
    });

    const actorUser = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
    const actorName = actorUser?.name?.trim() || 'Um membro';

    if (updateData.groupName !== undefined && updateData.groupName.trim() !== prevName) {
      await this.createSystemMessage(
        chatId,
        userId,
        `${actorName} alterou o nome do grupo para "${updateData.groupName}".`
      );
    }

    if (data.groupDescription !== undefined) {
      const newDesc = updateData.groupDescription ?? null;
      if ((prevDesc ?? '') !== (newDesc ?? '')) {
        if (!newDesc) {
          await this.createSystemMessage(chatId, userId, `${actorName} removeu a descrição do grupo.`);
        } else if (!prevDesc) {
          await this.createSystemMessage(chatId, userId, `${actorName} definiu a descrição do grupo.`);
        } else {
          await this.createSystemMessage(chatId, userId, `${actorName} alterou a descrição do grupo.`);
        }
      }
    }

    const mwUg = await this.getPersonalMessagesWhere(userId, chatId);
    return prisma.chat.findUnique({
      where: { id: chatId },
      include: this.buildChatInclude(true, userId, mwUg)
    });
  }

  /**
   * Adiciona participantes a um grupo (quem chama precisa ser membro do grupo)
   */
  async addGroupMembers(chatId: string, actorUserId: string, newParticipantIds: string[]) {
    const uid = String(actorUserId);
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: true }
    });

    if (!chat) throw new Error('Chat não encontrado');
    if (chat.chatType !== ChatType.GROUP) {
      throw new Error('Apenas grupos aceitam novos membros por este fluxo');
    }

    const actor = chat.participants.find((p) => String(p.userId) === uid);
    if (!actor) throw new Error('Você não participa deste grupo');

    const existingIds = new Set(chat.participants.map((p) => String(p.userId)));
    const raw = Array.from(
      new Set((newParticipantIds || []).filter(Boolean).map((id) => String(id)))
    );
    const toAdd = raw.filter((id) => !existingIds.has(id));

    if (toAdd.length === 0) {
      throw new Error('Nenhum participante novo para adicionar');
    }

    const users = await prisma.user.findMany({
      where: { id: { in: toAdd }, isActive: true },
      select: { id: true }
    });
    if (users.length !== toAdd.length) {
      throw new Error('Um ou mais usuários são inválidos ou inativos');
    }

    await prisma.chatParticipant.createMany({
      data: toAdd.map((userId) => ({
        chatId,
        userId,
        isAdmin: false
      })),
      skipDuplicates: true
    });

    const addedUsers = await prisma.user.findMany({
      where: { id: { in: toAdd } },
      select: { name: true },
      orderBy: { name: 'asc' }
    });
    const namesJoin = addedUsers.map((u) => u.name).join(', ');
    const actorSelf = await prisma.user.findUnique({ where: { id: uid }, select: { name: true } });
    const actorName = actorSelf?.name?.trim() || 'Um membro';
    const line = `${actorName} adicionou ${namesJoin}.`;
    await this.createSystemMessage(chatId, actorUserId, line);

    const mwAdd = await this.getPersonalMessagesWhere(actorUserId, chatId);
    const updated = await prisma.chat.findUnique({
      where: { id: chatId },
      include: this.buildChatInclude(true, actorUserId, mwAdd)
    });
    if (!updated) throw new Error('Chat não encontrado');
    return updated;
  }

  /**
   * Remove um participante do grupo (quem chama deve ser membro; não pode remover a si mesmo — use leave)
   */
  async removeGroupMember(chatId: string, actorUserId: string, targetUserId: string) {
    const aid = String(actorUserId);
    const tid = String(targetUserId);
    if (aid === tid) {
      throw new Error('Para sair do grupo, use a opção Sair do grupo');
    }

    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: true }
    });

    if (!chat) throw new Error('Chat não encontrado');
    if (chat.chatType !== ChatType.GROUP) {
      throw new Error('Apenas grupos permitem remover membros por este fluxo');
    }

    const actor = chat.participants.find((p) => String(p.userId) === aid);
    if (!actor) throw new Error('Você não participa deste grupo');

    const target = chat.participants.find((p) => String(p.userId) === tid);
    if (!target) throw new Error('Este usuário não participa do grupo');

    const removedUserName =
      (
        await prisma.user.findUnique({ where: { id: tid }, select: { name: true } })
      )?.name?.trim() ?? 'um membro';

    await prisma.chatParticipant.delete({
      where: { chatId_userId: { chatId, userId: tid } }
    });

    const actorSelf = await prisma.user.findUnique({ where: { id: aid }, select: { name: true } });
    const actorName = actorSelf?.name?.trim() || 'Um membro';
    const rmLine = `${actorName} removeu ${removedUserName}.`;
    await this.createSystemMessage(chatId, actorUserId, rmLine);

    const mwRem = await this.getPersonalMessagesWhere(actorUserId, chatId);
    const updated = await prisma.chat.findUnique({
      where: { id: chatId },
      include: this.buildChatInclude(true, actorUserId, mwRem)
    });
    if (!updated) throw new Error('Chat não encontrado');
    return updated;
  }

  /**
   * Cria conversa GROUP_CALL espelhando o grupo (histórico de chamada fora do feed do grupo).
   */
  async createGroupCallSideChat(params: {
    parentGroupChatId: string;
    initiatorId: string;
    callId: string;
    participantUserIds: string[];
  }): Promise<string> {
    // O chat pai pode ser um GROUP ou uma conversa DIRECT (chamada 1:1 que virou chamada em grupo).
    const parent = await prisma.chat.findFirst({
      where: { id: params.parentGroupChatId, chatType: { in: [ChatType.GROUP, ChatType.DIRECT] } },
      select: { id: true, groupName: true },
    });
    if (!parent) throw new Error('Grupo não encontrado');

    const uniqueParticipants = Array.from(new Set(params.participantUserIds.filter(Boolean)));
    if (!uniqueParticipants.includes(params.initiatorId)) {
      uniqueParticipants.push(params.initiatorId);
    }

    const titleBase = parent.groupName?.trim() || 'Grupo';
    const chat = await prisma.chat.create({
      data: {
        chatType: ChatType.GROUP_CALL,
        groupName: `Chamada · ${titleBase}`,
        initiatorId: params.initiatorId,
        status: ChatStatus.ACCEPTED,
        acceptedBy: params.initiatorId,
        acceptedAt: new Date(),
        parentGroupChatId: params.parentGroupChatId,
        groupCallSessionId: params.callId,
        lastMessageAt: new Date(),
        participants: {
          create: uniqueParticipants.map((userId) => ({
            userId,
            isAdmin: userId === params.initiatorId,
          })),
        },
      },
      select: { id: true },
    });
    return chat.id;
  }

  /** Inclui usuários na sala GROUP_CALL (ex.: novos convidados durante a ligação). */
  async addUsersToGroupCallChat(sideChatId: string, userIds: string[]): Promise<void> {
    if (userIds.length === 0) return;
    const chat = await prisma.chat.findFirst({
      where: { id: sideChatId, chatType: ChatType.GROUP_CALL },
      select: { id: true },
    });
    if (!chat) return;

    const existing = await prisma.chatParticipant.findMany({
      where: { chatId: sideChatId, userId: { in: userIds } },
      select: { userId: true },
    });
    const have = new Set(existing.map((e) => e.userId));
    const toAdd = userIds.filter((id) => id && !have.has(id));
    if (toAdd.length === 0) return;

    await prisma.chatParticipant.createMany({
      data: toAdd.map((userId) => ({ chatId: sideChatId, userId, isAdmin: false })),
      skipDuplicates: true,
    });
  }

  /** Garante que quem entrou na chamada tenha acesso ao chat da sala. */
  async ensureUserInGroupCallChat(sideChatId: string, userId: string): Promise<void> {
    await this.addUsersToGroupCallChat(sideChatId, [userId]);
  }

  /** Monta filtro de mensagens visíveis (limpar/apagar só pra mim) sem round-trip ao banco. */
  private buildPersonalMessagesWhereFromMaps(
    chatId: string,
    clearedByChat: Map<string, Date>,
    hiddenIdsByChat: Map<string, string[]>,
  ): Prisma.MessageWhereInput {
    const parts: Prisma.MessageWhereInput[] = [];
    const clearedAt = clearedByChat.get(chatId);
    if (clearedAt) {
      parts.push({ createdAt: { gt: clearedAt } });
    }
    const hiddenIds = hiddenIdsByChat.get(chatId)?.filter(Boolean) ?? [];
    if (hiddenIds.length > 0) {
      parts.push({ id: { notIn: hiddenIds } });
    }
    if (parts.length === 0) return {};
    return parts.length === 1 ? parts[0]! : { AND: parts };
  }

  /**
   * Lista todos os chats diretos/grupo de um usuário (com a última mensagem)
   */
  async getDirectChats(userId: string) {
    const chats = await prisma.chat.findMany({
      where: {
        OR: [
          {
            chatType: ChatType.DIRECT,
            OR: [{ initiatorId: userId }, { recipientId: userId }]
          },
          {
            chatType: ChatType.GROUP,
            participants: { some: { userId } }
          }
        ]
      },
      include: this.buildChatIncludeWithoutMessages(),
      orderBy: { lastMessageAt: 'desc' }
    });

    if (chats.length === 0) return chats;

    const chatIds = chats.map((c) => c.id);
    const [privacies, hiddenRows] = await Promise.all([
      prisma.chatUserPrivacy.findMany({
        where: { userId, chatId: { in: chatIds } },
        select: { chatId: true, clearedAt: true },
      }),
      prisma.messageHiddenForUser.findMany({
        where: { userId, message: { chatId: { in: chatIds } } },
        select: { messageId: true, message: { select: { chatId: true } } },
      }),
    ]);

    const clearedByChat = new Map<string, Date>();
    for (const p of privacies) {
      if (p.clearedAt) clearedByChat.set(p.chatId, p.clearedAt);
    }
    const hiddenIdsByChat = new Map<string, string[]>();
    for (const h of hiddenRows) {
      const cid = h.message.chatId;
      if (!hiddenIdsByChat.has(cid)) hiddenIdsByChat.set(cid, []);
      hiddenIdsByChat.get(cid)!.push(h.messageId);
    }

    const fav = this.buildMessageFavoriteInclude(userId);
    const lastByChatId = await Promise.all(
      chats.map(async (c) => {
        const mw = this.buildPersonalMessagesWhereFromMaps(c.id, clearedByChat, hiddenIdsByChat);
        const last = await prisma.message.findMany({
          where: { chatId: c.id, ...mw },
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: {
            sender: { select: this.directChatUserInclude },
            attachments: true,
            replyTo: this.buildReplyToInclude(),
            responses: RESPOSTAS, reactions: REACOES,
            ...fav,
          },
        });
        return { chatId: c.id, last };
      }),
    );
    await this.applyViewerReadState(userId, lastByChatId.flatMap((row) => row.last));
    const lastMap = new Map(lastByChatId.map((row) => [row.chatId, row.last]));

    // A lista só leva a última mensagem: o total de não lidas vai à parte.
    const porConversa = await this.naoLidasPorConversa(userId);
    const silenciadas = new Map(
      (
        await prisma.chatMute.findMany({
          where: { userId, OR: [{ until: null }, { until: { gt: new Date() } }] },
          select: { chatId: true, until: true },
        })
      ).map((m) => [m.chatId, m.until]),
    );
    for (const c of chats) {
      (c as unknown as { mute: { until: Date | null } | null }).mute = silenciadas.has(c.id)
        ? { until: silenciadas.get(c.id) ?? null }
        : null;
      (c as unknown as { messages: typeof lastByChatId[0]['last'] }).messages =
        lastMap.get(c.id) ?? [];
      (c as unknown as { unreadCount: number }).unreadCount = porConversa.get(c.id) ?? 0;
    }

    return chats;
  }

  /**
   * Retorna um chat direto/grupo específico com todas as mensagens
   * (ou só mensagens novas quando `since` é informado — sync incremental).
   */
  async getDirectChatById(chatId: string, userId: string, options?: { since?: Date }) {
    const baseMw = await this.getPersonalMessagesWhere(userId, chatId);
    const novas: Prisma.MessageWhereInput | null =
      options?.since != null
        ? {
            OR: [
              { createdAt: { gt: options.since } },
              { updatedAt: { gt: options.since } },
              { extra: { not: Prisma.DbNull } },
            ],
          }
        : null;
    const mw: Prisma.MessageWhereInput = novas
      ? Object.keys(baseMw).length > 0
        ? { AND: [baseMw, novas] }
        : novas
      : baseMw;
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: this.buildChatInclude(true, userId, mw),
    });

    if (!chat) throw new Error('Chat não encontrado');
    if (
      chat.chatType !== ChatType.DIRECT &&
      chat.chatType !== ChatType.GROUP &&
      chat.chatType !== ChatType.GROUP_CALL
    ) {
      throw new Error('Chat não é do tipo suportado por este endpoint');
    }

    const hasAccess = this.isParticipantManagedDirectChat(chat.chatType)
      ? chat.participants.some((p) => p.userId === userId)
      : chat.initiatorId === userId || chat.recipientId === userId;
    if (!hasAccess) throw new Error('Você não tem acesso a este chat');

    if (this.isParticipantManagedDirectChat(chat.chatType)) {
      await this.applyViewerReadState(userId, chat.messages);
    }

    return chat;
  }

  /**
   * Favorita ou desfavorita uma mensagem (apenas para o próprio usuário; exige acesso ao chat)
   */
  async setMessageFavorite(userId: string, messageId: string, favorited: boolean) {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      include: {
        chat: {
          select: {
            id: true,
            chatType: true,
            initiatorId: true,
            recipientId: true,
            participants: { select: { userId: true } }
          }
        }
      }
    });
    if (!message) throw new Error('Mensagem não encontrada');
    if (message.isSystem) throw new Error('Mensagens de evento não podem ser favoritadas');
    const chat = message.chat;
    if (
      chat.chatType !== ChatType.DIRECT &&
      chat.chatType !== ChatType.GROUP &&
      chat.chatType !== ChatType.GROUP_CALL
    ) {
      throw new Error('Mensagem não suportada neste contexto');
    }
    if (this.isParticipantManagedDirectChat(chat.chatType)) {
      if (!chat.participants.some((p) => p.userId === userId)) {
        throw new Error('Você não participa deste chat');
      }
    } else if (chat.initiatorId !== userId && chat.recipientId !== userId) {
      throw new Error('Você não tem acesso a esta mensagem');
    }

    if (favorited) {
      await prisma.messageFavorite.upsert({
        where: { userId_messageId: { userId, messageId } },
        create: { userId, messageId },
        update: {}
      });
    } else {
      await prisma.messageFavorite.deleteMany({
        where: { userId, messageId }
      });
    }

    const out = await prisma.message.findUnique({
      where: { id: messageId },
      include: {
        sender: { select: this.directChatUserInclude },
        attachments: true,
        replyTo: this.buildReplyToInclude(),
        responses: RESPOSTAS, reactions: REACOES,
        ...this.buildMessageFavoriteInclude(userId)
      }
    });
    if (!out) throw new Error('Mensagem não encontrada');
    return out;
  }

  /** Janela de 15 minutos a partir de `createdAt` para editar/apagar (chat direto/grupo). */
  private static readonly DIRECT_MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

  private assertCanEditOrDeleteOwnMessage(
    message: { senderId: string; createdAt: Date; deletedAt: Date | null },
    userId: string
  ) {
    if (message.senderId !== userId) {
      throw new Error('Só o remetente pode editar ou apagar esta mensagem');
    }
    if (message.deletedAt) {
      throw new Error('Esta mensagem já foi apagada');
    }
    const elapsed = Date.now() - message.createdAt.getTime();
    if (elapsed > ChatService.DIRECT_MESSAGE_EDIT_WINDOW_MS) {
      throw new Error('Só é possível editar ou apagar até 15 minutos após o envio');
    }
  }

  /**
   * Edita o texto de uma mensagem (apenas o remetente, até 15 min após o envio)
   */
  async editDirectMessage(userId: string, messageId: string, newContent: string) {
    const text = String(newContent ?? '').trim();
    if (text.length === 0) {
      throw new Error('A mensagem não pode ficar vazia');
    }
    if (text.length > 5000) {
      throw new Error('Mensagem muito longa (máximo 5000 caracteres)');
    }

    const message = await prisma.message.findUnique({
      where: { id: messageId }
    });
    if (!message) throw new Error('Mensagem não encontrada');
    if (message.isSystem) throw new Error('Mensagens de evento não podem ser editadas');
    this.assertCanEditOrDeleteOwnMessage(message, userId);
    if (message.extra) throw new Error('Este tipo de mensagem não pode ser editado');

    return prisma.message.update({
      where: { id: messageId },
      data: { content: text, editedAt: new Date() },
      include: {
        sender: { select: this.directChatUserInclude },
        attachments: true,
        replyTo: this.buildReplyToInclude(),
        responses: RESPOSTAS, reactions: REACOES,
        ...this.buildMessageFavoriteInclude(userId)
      }
    });
  }

  /**
   * Apaga a mensagem (soft delete) — apenas o remetente, até 15 min após o envio. Desfavorita e desfixa o chat.
   */
  async deleteDirectMessage(userId: string, messageId: string) {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      select: { id: true, senderId: true, createdAt: true, deletedAt: true, chatId: true, isSystem: true }
    });
    if (!message) throw new Error('Mensagem não encontrada');
    if (message.isSystem) throw new Error('Mensagens de evento não podem ser apagadas');
    this.assertCanEditOrDeleteOwnMessage(
      { ...message, deletedAt: message.deletedAt },
      userId
    );

    await prisma.$transaction([
      prisma.chat.updateMany({
        where: { pinnedMessageId: messageId },
        data: { pinnedMessageId: null }
      }),
      prisma.chatPinnedMessage.deleteMany({ where: { messageId } }),
      prisma.messageFavorite.deleteMany({ where: { messageId } }),
      prisma.message.update({
        where: { id: messageId },
        data: { content: '', extra: Prisma.DbNull, deletedAt: new Date() }
      }),
      prisma.messageResponse.deleteMany({ where: { messageId } })
    ]);
    // Se era fixada, a mais recente das que sobraram volta para o campo antigo.
    await this.atualizarFixadaMaisRecente(message.chatId);

    const out = await prisma.message.findUnique({
      where: { id: messageId },
      include: {
        sender: { select: this.directChatUserInclude },
        attachments: true,
        replyTo: this.buildReplyToInclude(),
        responses: RESPOSTAS, reactions: REACOES,
        ...this.buildMessageFavoriteInclude(userId)
      }
    });
    if (!out) throw new Error('Mensagem não encontrada após apagar');
    return out;
  }

  /**
   * Vota na enquete ou responde ao evento. A lista substitui a resposta anterior (vazia = retirar).
   */
  async respondToMessage(userId: string, messageId: string, valores: unknown) {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      include: {
        chat: {
          select: {
            chatType: true,
            initiatorId: true,
            recipientId: true,
            participants: { select: { userId: true } }
          }
        }
      }
    });
    if (!message || message.deletedAt) throw new Error('Mensagem não encontrada');
    const { chat } = message;
    const participa = this.isParticipantManagedDirectChat(chat.chatType)
      ? chat.participants.some((p) => p.userId === userId)
      : chat.initiatorId === userId || chat.recipientId === userId;
    if (!participa) throw new Error('Você não tem acesso a esta mensagem');

    const lista = validarRespostas(message.extra, valores);
    await prisma.$transaction([
      prisma.messageResponse.deleteMany({ where: { messageId, userId } }),
      prisma.messageResponse.createMany({
        data: lista.map((value) => ({ messageId, userId, value })),
        skipDuplicates: true
      })
    ]);

    return prisma.message.findUnique({
      where: { id: messageId },
      include: {
        sender: { select: this.directChatUserInclude },
        attachments: true,
        replyTo: this.buildReplyToInclude(),
        responses: RESPOSTAS, reactions: REACOES,
        ...this.buildMessageFavoriteInclude(userId)
      }
    });
  }

  /**
   * Envia uma mensagem em um chat direto ou grupo
   */
  async sendDirectMessage(data: SendMessageData) {
    const { chatId, senderId, content, attachments = [], replyToId: rawReplyId, topicId: rawTopicId, extra } = data;

    const chat = await prisma.chat.findUnique({ where: { id: chatId } });

    if (!chat) throw new Error('Chat não encontrado');
    if (
      chat.chatType !== ChatType.DIRECT &&
      chat.chatType !== ChatType.GROUP &&
      chat.chatType !== ChatType.GROUP_CALL
    ) {
      throw new Error('Use o método de mensagem correto para este tipo de chat');
    }

    const canSend = this.isParticipantManagedDirectChat(chat.chatType)
      ? !!(await prisma.chatParticipant.findUnique({
          where: { chatId_userId: { chatId, userId: senderId } },
          select: { id: true }
        }))
      : chat.initiatorId === senderId || chat.recipientId === senderId;
    if (!canSend) throw new Error('Você não tem permissão para enviar mensagem neste chat');
    if (chat.onlyAdminsSend && chat.chatType === ChatType.GROUP) {
      const admin = await prisma.chatParticipant.findUnique({
        where: { chatId_userId: { chatId, userId: senderId } },
        select: { isAdmin: true },
      });
      if (!admin?.isAdmin) throw new Error('Só administradores podem enviar mensagens neste grupo');
    }

    let replyToId: string | undefined;
    const trimmedReply = typeof rawReplyId === 'string' ? rawReplyId.trim() : '';
    if (trimmedReply) {
      const parent = await prisma.message.findUnique({
        where: { id: trimmedReply },
        select: { id: true, chatId: true, isSystem: true }
      });
      if (!parent || parent.chatId !== chatId) {
        throw new Error('Mensagem citada não encontrada nesta conversa');
      }
      if (parent.isSystem) {
        throw new Error('Não é possível responder a uma mensagem de evento');
      }
      replyToId = parent.id;
    }

    let topicId: string | undefined;
    const trimmedTopic = typeof rawTopicId === 'string' ? rawTopicId.trim() : '';
    if (trimmedTopic) {
      const topic = await prisma.chatTopic.findUnique({
        where: { id: trimmedTopic },
        select: { id: true, chatId: true }
      });
      if (!topic || topic.chatId !== chatId) {
        throw new Error('Tópico não encontrado nesta conversa');
      }
      topicId = topic.id;
    }

    const message = await prisma.message.create({
      data: {
        chatId,
        senderId,
        content,
        isRead: false,
        ...(extra ? { extra: extra as Prisma.InputJsonValue } : {}),
        ...(replyToId ? { replyToId } : {}),
        ...(topicId ? { topicId } : {}),
        attachments: {
          create: attachments.map(att => ({
            fileName: att.fileName,
            fileUrl: att.fileUrl,
            fileKey: att.fileKey,
            fileSize: att.fileSize,
            mimeType: att.mimeType
          }))
        }
      },
      include: {
        sender: { select: this.directChatUserInclude },
        attachments: true,
        replyTo: this.buildReplyToInclude(),
        responses: RESPOSTAS, reactions: REACOES,
        ...this.buildMessageFavoriteInclude(senderId)
      }
    });

    await Promise.all([
      prisma.chat.update({ where: { id: chatId }, data: { lastMessageAt: new Date() } }),
      topicId ? prisma.chatTopic.update({ where: { id: topicId }, data: { lastMessageAt: new Date() } }) : null
    ]);

    // Sem esperar: o aviso não atrasa o envio.
    void avisarMensagem(chat, message);

    return message;
  }

  private async assertDirectOrGroupChatAccess(chatId: string, userId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: { select: { userId: true } } }
    });
    if (!chat) throw new Error('Chat não encontrado');
    if (chat.chatType !== ChatType.DIRECT && chat.chatType !== ChatType.GROUP) {
      throw new Error('Tópicos disponíveis apenas em conversas diretas ou grupos');
    }
    const hasAccess = this.isParticipantManagedDirectChat(chat.chatType)
      ? chat.participants.some((p) => p.userId === userId)
      : chat.initiatorId === userId || chat.recipientId === userId;
    if (!hasAccess) throw new Error('Você não tem acesso a este chat');
    return chat;
  }

  /**
   * Lista tópicos de uma conversa (fixados primeiro, depois ordem manual)
   */
  private mapChatTopicRow(
    topic: {
      id: string;
      chatId: string;
      title: string;
      createdAt: Date;
      updatedAt: Date;
      lastMessageAt: Date | null;
      isPinned: boolean;
      sortOrder: number;
      createdBy: { id: string; name: string; email: string; profilePhotoUrl: string | null };
      _count: { messages: number };
    }
  ) {
    return {
      id: topic.id,
      chatId: topic.chatId,
      title: topic.title,
      createdAt: topic.createdAt,
      updatedAt: topic.updatedAt,
      lastMessageAt: topic.lastMessageAt,
      isPinned: topic.isPinned,
      sortOrder: topic.sortOrder,
      createdBy: topic.createdBy,
      messageCount: topic._count.messages
    };
  }

  private chatTopicInclude() {
    return {
      createdBy: { select: this.directChatUserInclude },
      _count: { select: { messages: true } }
    } as const;
  }

  async listChatTopics(chatId: string, userId: string) {
    await this.assertDirectOrGroupChatAccess(chatId, userId);

    const topics = await prisma.chatTopic.findMany({
      where: { chatId },
      orderBy: [{ isPinned: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: this.chatTopicInclude()
    });

    return topics.map((topic) => this.mapChatTopicRow(topic));
  }

  /**
   * Cria um tópico na conversa (opcionalmente com mensagem inicial)
   */
  async createChatTopic(
    chatId: string,
    userId: string,
    title: string,
    initialMessage?: string
  ) {
    await this.assertDirectOrGroupChatAccess(chatId, userId);

    const trimmedTitle = normalizeTopicTitle(title);
    assertValidTopicTitle(trimmedTitle);

    const now = new Date();

    const topUnpinned = await prisma.chatTopic.findFirst({
      where: { chatId, isPinned: false },
      orderBy: { sortOrder: 'asc' },
      select: { sortOrder: true }
    });
    const newSortOrder = topUnpinned ? topUnpinned.sortOrder - 1 : 0;

    const topic = await prisma.chatTopic.create({
      data: {
        chatId,
        title: trimmedTitle,
        createdById: userId,
        isPinned: false,
        sortOrder: newSortOrder,
        lastMessageAt: initialMessage?.trim() ? now : null
      },
      include: this.chatTopicInclude()
    });

    if (initialMessage?.trim()) {
      await this.sendDirectMessage({
        chatId,
        senderId: userId,
        content: initialMessage.trim(),
        topicId: topic.id
      });
    }

    const refreshed = await prisma.chatTopic.findUnique({
      where: { id: topic.id },
      include: this.chatTopicInclude()
    });
    if (!refreshed) throw new Error('Erro ao criar tópico');

    return this.mapChatTopicRow(refreshed);
  }

  /**
   * Fixa ou desfixa um tópico no topo da conversa
   */
  async setChatTopicPinned(
    chatId: string,
    topicId: string,
    userId: string,
    isPinned: boolean
  ) {
    await this.assertDirectOrGroupChatAccess(chatId, userId);

    const topic = await prisma.chatTopic.findFirst({
      where: { id: topicId, chatId }
    });
    if (!topic) throw new Error('Tópico não encontrado');

    if (topic.isPinned === isPinned) {
      const current = await prisma.chatTopic.findUnique({
        where: { id: topicId },
        include: this.chatTopicInclude()
      });
      if (!current) throw new Error('Tópico não encontrado');
      return this.mapChatTopicRow(current);
    }

    let sortOrder = 0;
    if (isPinned) {
      const lastPinned = await prisma.chatTopic.findFirst({
        where: { chatId, isPinned: true },
        orderBy: { sortOrder: 'desc' },
        select: { sortOrder: true }
      });
      sortOrder = lastPinned ? lastPinned.sortOrder + 1 : 0;
    } else {
      const topUnpinned = await prisma.chatTopic.findFirst({
        where: { chatId, isPinned: false, id: { not: topicId } },
        orderBy: { sortOrder: 'asc' },
        select: { sortOrder: true }
      });
      sortOrder = topUnpinned ? topUnpinned.sortOrder - 1 : 0;
    }

    const updated = await prisma.chatTopic.update({
      where: { id: topicId },
      data: { isPinned, sortOrder },
      include: this.chatTopicInclude()
    });

    return this.mapChatTopicRow(updated);
  }

  /**
   * Reordena tópicos fixados e/ou não fixados (ordem dentro de cada grupo)
   */
  async reorderChatTopics(
    chatId: string,
    userId: string,
    data: { pinnedIds?: string[]; unpinnedIds?: string[] }
  ) {
    await this.assertDirectOrGroupChatAccess(chatId, userId);

    const all = await prisma.chatTopic.findMany({
      where: { chatId },
      select: { id: true, isPinned: true }
    });
    const pinnedSet = new Set(all.filter((t) => t.isPinned).map((t) => t.id));
    const unpinnedSet = new Set(all.filter((t) => !t.isPinned).map((t) => t.id));

    const updates: ReturnType<typeof prisma.chatTopic.update>[] = [];

    if (data.pinnedIds) {
      if (data.pinnedIds.length !== pinnedSet.size) {
        throw new Error('Lista de tópicos fixados inválida');
      }
      for (const id of data.pinnedIds) {
        if (!pinnedSet.has(id)) throw new Error('Tópico fixado inválido');
      }
      data.pinnedIds.forEach((id, index) => {
        updates.push(
          prisma.chatTopic.update({
            where: { id },
            data: { sortOrder: index, isPinned: true }
          })
        );
      });
    }

    if (data.unpinnedIds) {
      if (data.unpinnedIds.length !== unpinnedSet.size) {
        throw new Error('Lista de tópicos inválida');
      }
      for (const id of data.unpinnedIds) {
        if (!unpinnedSet.has(id)) throw new Error('Tópico inválido');
      }
      data.unpinnedIds.forEach((id, index) => {
        updates.push(
          prisma.chatTopic.update({
            where: { id },
            data: { sortOrder: index, isPinned: false }
          })
        );
      });
    }

    if (updates.length === 0) {
      throw new Error('Informe a nova ordem dos tópicos');
    }

    await prisma.$transaction(updates);

    return this.listChatTopics(chatId, userId);
  }

  /**
   * Renomeia um tópico da conversa
   */
  async renameChatTopic(chatId: string, topicId: string, userId: string, title: string) {
    await this.assertDirectOrGroupChatAccess(chatId, userId);

    const topic = await prisma.chatTopic.findFirst({
      where: { id: topicId, chatId }
    });
    if (!topic) throw new Error('Tópico não encontrado');

    const trimmedTitle = normalizeTopicTitle(title);
    assertValidTopicTitle(trimmedTitle);

    if (topic.title === trimmedTitle) {
      const current = await prisma.chatTopic.findUnique({
        where: { id: topicId },
        include: this.chatTopicInclude()
      });
      if (!current) throw new Error('Tópico não encontrado');
      return this.mapChatTopicRow(current);
    }

    const updated = await prisma.chatTopic.update({
      where: { id: topicId },
      data: { title: trimmedTitle },
      include: this.chatTopicInclude()
    });

    return this.mapChatTopicRow(updated);
  }

  canDeleteChatTopics(userEmail: string): boolean {
    return CHAT_TOPIC_DELETE_ALLOWED_EMAILS.has(userEmail.trim().toLowerCase());
  }

  /**
   * Exclui um tópico (mensagens permanecem na conversa geral)
   */
  async deleteChatTopic(chatId: string, topicId: string, userId: string, userEmail: string) {
    await this.assertDirectOrGroupChatAccess(chatId, userId);

    if (!this.canDeleteChatTopics(userEmail)) {
      throw new Error('Sem permissão para excluir tópicos');
    }

    const topic = await prisma.chatTopic.findFirst({
      where: { id: topicId, chatId }
    });
    if (!topic) throw new Error('Tópico não encontrado');

    await prisma.chatTopic.delete({ where: { id: topicId } });
  }

  /**
   * Conta mensagens não lidas em chats diretos/grupos de um usuário
   */
  /**
   * Total do botão do chat. Conta o mesmo que a lista mostra: a conversa com a Gennecy não
   * aparece nela, então não entra.
   */
  async getDirectUnreadCount(userId: string) {
    const porConversa = await this.naoLidasPorConversa(userId);
    if (porConversa.size === 0) return 0;
    const bot = { OR: [{ name: { equals: 'gennecy', mode: 'insensitive' as const } }, { email: { contains: 'gennecy-bot', mode: 'insensitive' as const } }] };
    const comBot = await prisma.chat.findMany({
      where: { id: { in: [...porConversa.keys()] }, chatType: ChatType.DIRECT, OR: [{ initiator: bot }, { recipient: bot }] },
      select: { id: true }
    });
    comBot.forEach((c) => porConversa.delete(c.id));
    return [...porConversa.values()].reduce((total, n) => total + n, 0);
  }

  /** Quantas mensagens a pessoa ainda não leu em cada conversa. */
  private async naoLidasPorConversa(userId: string) {
    const candidates = await prisma.message.findMany({
      where: {
        chat: {
          OR: [
            {
              chatType: ChatType.DIRECT,
              OR: [{ initiatorId: userId }, { recipientId: userId }]
            },
            {
              chatType: ChatType.GROUP,
              participants: { some: { userId } }
            }
          ]
        },
        senderId: { not: userId },
        isRead: false,
        isSystem: false,
        reads: { none: { userId } }
      },
      select: { id: true, chatId: true, createdAt: true }
    });

    const [privacies, hiddenRows] = await Promise.all([
      prisma.chatUserPrivacy.findMany({
        where: { userId, clearedAt: { not: null } },
        select: { chatId: true, clearedAt: true }
      }),
      prisma.messageHiddenForUser.findMany({
        where: { userId },
        select: { messageId: true }
      })
    ]);
    const clearedByChat = new Map<string, Date>();
    for (const p of privacies) {
      if (p.clearedAt) clearedByChat.set(p.chatId, p.clearedAt);
    }
    const hiddenSet = new Set(
      hiddenRows.map((h: { messageId: string }) => h.messageId)
    );

    const porConversa = new Map<string, number>();
    for (const m of candidates) {
      if (hiddenSet.has(m.id)) continue;
      const clearedAt = clearedByChat.get(m.chatId);
      if (clearedAt && m.createdAt.getTime() <= clearedAt.getTime()) continue;
      porConversa.set(m.chatId, (porConversa.get(m.chatId) ?? 0) + 1);
    }

    return porConversa;
  }

  /**
   * Oculta uma mensagem só para este usuário (histórico local).
   */
  async hideMessageForMe(userId: string, messageId: string) {
    const message = await prisma.message.findUnique({
      where: { id: messageId },
      include: {
        chat: {
          select: {
            chatType: true,
            initiatorId: true,
            recipientId: true,
            participants: { select: { userId: true } }
          }
        }
      }
    });
    if (!message) throw new Error('Mensagem não encontrada');
    const ch = message.chat;
    if (
      ch.chatType !== ChatType.GROUP &&
      ch.chatType !== ChatType.GROUP_CALL &&
      ch.chatType !== ChatType.DIRECT
    ) {
      throw new Error('Mensagem não suportada neste contexto');
    }
    if (this.isParticipantManagedDirectChat(ch.chatType)) {
      if (!ch.participants.some((p) => p.userId === userId)) throw new Error('Você não participa deste chat');
    } else if (ch.initiatorId !== userId && ch.recipientId !== userId) {
      throw new Error('Você não tem acesso a esta mensagem');
    }

    await prisma.messageHiddenForUser.upsert({
      where: { userId_messageId: { userId, messageId } },
      create: { userId, messageId },
      update: {}
    });
    return { ok: true as const };
  }

  /**
   * Limpa o histórico só para este usuário (mensagens novas continuam aparecendo).
   */
  async clearConversationForMe(userId: string, chatId: string) {
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { participants: { select: { userId: true } } }
    });
    if (!chat) throw new Error('Chat não encontrado');

    const hasAccess = this.isParticipantManagedDirectChat(chat.chatType)
      ? chat.participants.some((p) => p.userId === userId)
      : chat.chatType === ChatType.DIRECT &&
        (chat.initiatorId === userId || chat.recipientId === userId);

    if (!hasAccess) throw new Error('Você não tem acesso a este chat');

    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.chatUserPrivacy.upsert({
        where: { userId_chatId: { userId, chatId } },
        create: { userId, chatId, clearedAt: now },
        update: { clearedAt: now }
      });
      await tx.messageHiddenForUser.deleteMany({
        where: { userId, message: { chatId } }
      });
    });

    return { ok: true as const };
  }

  /**
   * Lista todos os usuários ativos do sistema (para iniciar um chat)
   */
  async listOnlineUserIds(): Promise<string[]> {
    // Mesma janela da lista de funcionários. Calculado aqui para não depender do relógio do aparelho.
    const users = await prisma.user.findMany({
      where: {
        isActive: true,
        OR: [{ lastSeenAt: { gte: new Date(Date.now() - 60_000) } }, { id: { in: idsConectados() } }]
      },
      select: { id: true, lastSeenAt: true }
    });
    return users.filter((u) => estaOnlineAoVivo(u.id, u.lastSeenAt)).map((u) => u.id);
  }

  async listUsers(currentUserId: string) {
    const users = await prisma.user.findMany({
      where: {
        ...gennecyBotUserWhereExclude(),
        id: { not: currentUserId },
        isActive: true
      },
      select: {
        id: true,
        name: true,
        email: true,
        profilePhotoUrl: true,
        employee: {
          select: {
            department: true,
            position: true,
            employeeId: true
          }
        }
      },
      orderBy: { name: 'asc' }
    });

    return users;
  }

  /**
   * Faz upload de arquivo
   */
  async uploadFile(file: any, userId: string): Promise<{
    url: string;
    key: string;
    size: number;
    mimeType: string;
  }> {
    const maxSize = 10 * 1024 * 1024; // 10MB
    if (file.size > maxSize) {
      throw new Error('Arquivo muito grande. Tamanho máximo: 10MB');
    }

    if (this.useLocal || !this.s3) return this.saveFileLocally(file);

    const fileExtension = path.extname(file.originalname);
    const fileName = `messages/${userId}/${uuidv4()}${fileExtension}`;

    const uploadParams = {
      Bucket: this.bucketName,
      Key: fileName,
      Body: file.buffer,
      ContentType: file.mimetype || 'application/octet-stream',
      ACL: 'private' as const
    };

    try {
      const uploadPromise = this.s3.send(new PutObjectCommand(uploadParams));
      const timeoutPromise = new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error('Timeout ao enviar arquivo para o S3')), 15000);
      });
      await Promise.race([uploadPromise, timeoutPromise]);

      return {
        url: buildS3Location(this.bucketName, this.region, fileName),
        key: fileName,
        size: file.size,
        mimeType: file.mimetype || 'application/octet-stream'
      };
    } catch (error) {
      console.warn('[ChatService] Falha no upload S3. Usando armazenamento local.', error);
      return this.saveFileLocally(file);
    }
  }
}

