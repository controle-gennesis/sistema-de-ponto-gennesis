import { fixMulterOriginalName } from '../lib/fixUploadFileName';
import { averageWaitMinutes } from '../lib/whatsappWaitStats';
import * as fs from 'fs';
import * as path from 'path';
import { Request, Response, NextFunction } from 'express';
import { createError } from '../middleware/errorHandler';
import { AuthRequest } from '../middleware/auth';
import { prisma } from '../lib/prisma';
import { whatsAppBot } from '../services/WhatsAppBotService';
import { metaWhatsApp } from '../services/MetaWhatsAppService';
import { verifyMetaWebhookSignature } from '../lib/verifyMetaWebhookSignature';
import { resolveActorName } from '../lib/approvalWhatsAppNotify';

/** Token que a Meta envia no GET do webhook; deve ser igual ao configurado no App. */
const META_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'gennesis_whatsapp_verify';


/** Explica, pelo código de erro da Meta, por que o arquivo não foi enviado. */
function motivoFalhaEnvioArquivo(code?: number): string {
  if (code === 190) return 'Não foi possível enviar: o acesso ao WhatsApp (token da Meta) está inválido ou vencido.';
  if (code === 131047) return 'Não foi possível enviar: passaram mais de 24h desde a última mensagem do cliente. O WhatsApp só libera mensagem livre dentro dessa janela.';
  if (code === 131026 || code === 131030) return 'Não foi possível enviar: este número não recebe mensagens pelo WhatsApp.';
  if (code === 131053 || code === 100) return 'Não foi possível enviar o arquivo pelo WhatsApp (tipo ou tamanho não aceito).';
  return 'Não foi possível enviar o arquivo pelo WhatsApp. Tente de novo em instantes.';
}
export class WhatsAppController {
  /**
   * Verificação do webhook pela Meta (GET).
   * Meta envia hub.mode, hub.verify_token, hub.challenge; respondemos com hub.challenge se o token bater.
   */
  async verifyWebhook(req: Request, res: Response) {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    // Meta exige resposta em texto com o valor exato de hub.challenge (string)
    const challengeStr = Array.isArray(challenge) ? challenge[0] : challenge;

    if (mode === 'subscribe' && token === META_VERIFY_TOKEN && challengeStr) {
      console.log('[WhatsApp Webhook] Verificação Meta OK');
      res.status(200).type('text').send(String(challengeStr));
    } else {
      // GET sem hub.mode geralmente é health check, navegador ou outro serviço — não é a Meta
      if (mode === undefined && !token && !challengeStr) {
        console.log('[WhatsApp Webhook] GET sem parâmetros da Meta (ignorando)');
      } else {
        console.warn('[WhatsApp Webhook] Verificação falhou:', { mode, tokenMatch: token === META_VERIFY_TOKEN, hasChallenge: !!challengeStr });
      }
      res.status(403).send('Forbidden');
    }
  }

  /**
   * Webhook público - recebe eventos da WhatsApp Cloud API (Meta).
   * Payload: { object: "whatsapp_business_account", entry: [ { changes: [ { value: { messages: [...] } } ] } ] }
   */
  async handleWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
      const signatureValid = verifyMetaWebhookSignature(
        rawBody,
        req.headers['x-hub-signature-256'],
        process.env.WHATSAPP_APP_SECRET
      );
      if (!signatureValid) {
        console.warn('[WhatsApp Webhook] Assinatura inválida — requisição rejeitada (não veio da Meta).');
        res.status(401).send('Invalid signature');
        return;
      }

      const body = req.body || {};

      // Log para debug: ver se a Meta está chamando o webhook
      console.log('[WhatsApp Webhook] POST recebido', { object: body.object, hasEntry: Array.isArray(body.entry) && body.entry.length > 0 });

      // Resposta rápida 200 para a Meta (evitar retentativas)
      res.status(200).send('OK');

      if (body.object !== 'whatsapp_business_account') {
        return;
      }

      const entries = Array.isArray(body.entry) ? body.entry : [];
      for (const entry of entries) {
        const changes = Array.isArray(entry.changes) ? entry.changes : [];
        for (const change of changes) {
          const value = change.value || {};

          // Confirmações da Meta: entregue / lida / falhou (mensagens enviadas pela Central).
          const statuses = Array.isArray(value.statuses) ? value.statuses : [];
          for (const st of statuses as { id?: string; status?: string }[]) {
            const status = String(st.status || '');
            if (!st.id || !['sent', 'delivered', 'read', 'failed'].includes(status)) continue;
            try {
              await prisma.whatsAppMessage.updateMany({
                where: {
                  waMessageId: st.id,
                  ...(status === 'sent'
                    ? { deliveryStatus: null }
                    : status === 'delivered'
                      ? { OR: [{ deliveryStatus: null }, { deliveryStatus: 'sent' }] }
                      : {})
                },
                data: { deliveryStatus: status }
              });
            } catch (e) {
              console.error('[WhatsApp Webhook] Falha ao atualizar status da mensagem:', e);
            }
          }
          const contacts = Array.isArray(value.contacts) ? value.contacts : [];
          const profileByWaDigits = new Map<string, string>();
          for (const c of contacts) {
            const waId = String((c as { wa_id?: string }).wa_id || '').replace(/\D/g, '');
            const pname = (c as { profile?: { name?: string } }).profile?.name;
            if (waId && typeof pname === 'string' && pname.trim()) {
              profileByWaDigits.set(waId, pname.trim().slice(0, 120));
            }
          }
          const messages = Array.isArray(value.messages) ? value.messages : [];
          for (const msg of messages) {
            const phone = String(msg.from || '').trim();
            if (!phone) {
              console.warn('[WhatsApp Webhook] Mensagem sem from:', JSON.stringify(msg).slice(0, 200));
              continue;
            }
            const phoneDigits = phone.replace(/\D/g, '');
            const whatsappProfileName = profileByWaDigits.get(phoneDigits);

            let text = '';
            let hasMedia = false;
            let mediaId: string | null = null;
            let mediaMimeType: string | undefined;
            let mediaFilename: string | undefined;

            switch (msg.type) {
              case 'text':
                text = msg.text?.body ?? '';
                break;
              case 'image':
              case 'document':
                hasMedia = true;
                mediaId = msg.image?.id ?? msg.document?.id ?? null;
                mediaMimeType = msg.image?.mime_type ?? msg.document?.mime_type;
                mediaFilename = msg.document?.filename;
                text = msg.caption ?? msg.image?.caption ?? msg.document?.caption ?? '';
                break;
              case 'audio':
              case 'video':
                hasMedia = true;
                mediaId = msg.audio?.id ?? msg.video?.id ?? null;
                mediaMimeType = msg.audio?.mime_type ?? msg.video?.mime_type;
                text = msg.caption ?? '';
                break;
              case 'button':
                text = msg.button?.text ?? msg.button?.payload ?? '';
                break;
              case 'interactive':
                if (msg.interactive?.type === 'button_reply') {
                  text = msg.interactive.button_reply?.id ?? msg.interactive.button_reply?.title ?? '';
                } else if (msg.interactive?.type === 'list_reply') {
                  text = msg.interactive.list_reply?.id ?? msg.interactive.list_reply?.title ?? '';
                }
                break;
              default:
                text = '';
            }

            if (!text && !hasMedia) {
              console.warn('[WhatsApp Webhook] Sem texto nem mídia, ignorando. phone=', phone);
              continue;
            }

            console.log(
              '[WhatsApp Webhook] Processando mensagem phone=',
              phone,
              'text=',
              (text || '').slice(0, 50),
              hasMedia ? ', hasMedia' : ''
            );
            const mediaInfo = hasMedia && mediaId ? { mediaId, mimeType: mediaMimeType, filename: mediaFilename } : undefined;
            whatsAppBot
              .processMessage(phone, text || ' ', hasMedia, mediaInfo, {
                whatsappProfileName: whatsappProfileName || undefined
              })
              .catch((err) => {
                console.error('[WhatsApp Webhook] Erro ao processar:', err);
              });
          }
        }
      }
    } catch (error) {
      console.error('[WhatsApp Webhook] Erro:', error);
    }
  }
  /**
   * Listar conversas do WhatsApp (para o pessoal ver no sistema)
   */
  async listConversations(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const conversations = await prisma.whatsAppConversation.findMany({
        orderBy: { updatedAt: 'desc' },
        include: {
          _count: {
            select: { messages: true, submissions: true }
          },
          submissions: {
            where: { type: 'MEDICAL_CERTIFICATE' },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { status: true }
          },
          // O payload pode conter indicadores como escalonamento para atendente.
          // Usamos o payload na camada de mapeamento abaixo.
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1
          }
        }
      });

      const requesterIds = [
        ...new Set(
          conversations
            .map((c) => (c.payload as any)?.requesterUserId as string | undefined)
            .filter((v): v is string => !!v)
        )
      ];
      const requesters = requesterIds.length
        ? await prisma.user.findMany({
            where: { id: { in: requesterIds } },
            select: { id: true, profilePhotoUrl: true }
          })
        : [];
      const photoByUser = new Map(requesters.map((u) => [u.id, u.profilePhotoUrl]));

      const data = conversations.map((c) => ({
        id: c.id,
        requesterCpf: ((c.payload as any)?.cpfMasked as string | undefined) ?? null,
        requesterPhotoUrl: photoByUser.get(((c.payload as any)?.requesterUserId as string) ?? '') ?? null,
        phone: c.phone,
        name:
          ((c.payload as any)?.name ??
            (c.payload as any)?.requesterName ??
            (c.payload as any)?.waProfileName) ||
          null,
        flowStatus: c.flowStatus,
        currentStep: c.currentStep,
        status: c.status,
        attendantRequested: !!(c.payload as any)?.attendantRequested,
        attendantInProgress: !!(c.payload as any)?.attendantInProgress,
        attendantHandoffEver: !!(c.payload as any)?.attendantHandoffEver,
        attendantUserId: ((c.payload as any)?.attendantUserId as string | undefined) ?? null,
        attendantName: ((c.payload as any)?.attendantName as string | undefined) ?? null,
        attendantRequestedAt: ((c.payload as any)?.attendantRequestedAt as string | undefined) ?? null,
        attendantInProgressAt: ((c.payload as any)?.attendantInProgressAt as string | undefined) ?? null,
        attendantEndedAt: ((c.payload as any)?.attendantEndedAt as string | undefined) ?? null,
        supportTicketNumber: ((c.payload as any)?.supportTicketNumber as number | undefined) ?? null,
        supportDescription: ((c.payload as any)?.supportDescription as string | undefined) ?? null,
        lastMessageRole: c.messages[0]?.role ?? null,
        updatedAt: c.updatedAt,
        createdAt: c.createdAt,
        messageCount: c._count.messages,
        submissionCount: c._count.submissions,
        medicalCertificateStatus: c.submissions[0]?.status ?? null,
        lastMessage: c.messages[0]?.content?.substring(0, 80) || null,
        lastMessageAt: c.messages[0]?.createdAt || null
      }));

      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Contagem da fila humana da Central: Aguardando atendente + Em atendimento
   * (WhatsApp escalonado + chamados Gennecy abertos/em andamento, sem duplicar WA).
   */
  async centralStats(_req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const minutes = await averageWaitMinutes();
      res.json({ success: true, data: { averageWaitMinutes: minutes } });
    } catch (error) {
      next(error);
    }
  }

  async centralPendingCount(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      // Leve de propósito: o painel consulta isto a cada poucos segundos.
      const [waRows, supportRows] = await Promise.all([
        prisma.whatsAppConversation.findMany({
          where: { status: 'PENDING' },
          select: { payload: true },
        }),
        prisma.supportTicket.findMany({
          where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
          select: { whatsAppConversationId: true },
        }),
      ]);

      const waHumanCount = waRows.filter((c) => {
        const payload = (c.payload as Record<string, unknown> | null) || {};
        return !!payload.attendantRequested || !!payload.attendantInProgress;
      }).length;

      const linkedIds = [
        ...new Set(supportRows.map((r) => r.whatsAppConversationId).filter((v): v is string => !!v)),
      ];
      const existing = linkedIds.length
        ? await prisma.whatsAppConversation.findMany({ where: { id: { in: linkedIds } }, select: { id: true } })
        : [];
      const waIds = new Set(existing.map((c) => c.id));
      const supportCount = supportRows.filter(
        (t) => !t.whatsAppConversationId || !waIds.has(t.whatsAppConversationId),
      ).length;

      res.json({ success: true, data: { count: waHumanCount + supportCount } });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Lista de envios de atestado (1 item por submission), para fila do painel de atestados.
   */
  async listMedicalCertificateSubmissions(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const submissions = await prisma.whatsAppSubmission.findMany({
        where: { type: 'MEDICAL_CERTIFICATE' },
        orderBy: { createdAt: 'desc' },
        include: {
          conversation: {
            select: {
              id: true,
              phone: true,
              flowStatus: true,
              payload: true,
              status: true,
              createdAt: true,
              updatedAt: true
            }
          }
        }
      });

      const data = submissions.map((s) => {
        const conversationPayload = (s.conversation.payload as any) ?? {};
        const submissionPayload = (s.payload as any) ?? {};
        const name =
          ((submissionPayload?.name ??
            submissionPayload?.requesterName ??
            conversationPayload?.name ??
            conversationPayload?.requesterName ??
            conversationPayload?.waProfileName) as string | undefined) || null;

        return {
          id: s.id,
          submissionId: s.id,
          conversationId: s.conversation.id,
          phone: s.conversation.phone,
          name,
          flowStatus: s.conversation.flowStatus,
          conversationStatus: s.conversation.status,
          status: s.status,
          medicalCertificateStatus: s.status,
          fileName: s.fileName,
          createdAt: s.createdAt,
          updatedAt: s.createdAt
        };
      });

      return res.json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  }

  /**
   * Obter uma conversa com todas as mensagens e envios (atestados etc.)
   */
  async getConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;

      const conversation = await prisma.whatsAppConversation.findUnique({
        where: { id },
        include: {
          messages: {
            orderBy: { createdAt: 'asc' }
          },
          submissions: {
            orderBy: { createdAt: 'asc' }
          }
        }
      });

      if (!conversation) {
        throw createError('Conversa não encontrada', 404);
      }

      const messages = await Promise.all(
        conversation.messages.map(async (m) => {
          let mediaUrl = m.mediaUrl;
          if (m.mediaKey && !mediaUrl) {
            const signed = await metaWhatsApp.getSignedUrlForMedia(m.mediaKey);
            if (signed) mediaUrl = signed;
          }
          return {
            id: m.id,
            role: m.role,
            content: m.content,
            mediaUrl,
            fileName: m.fileName,
            mimeType: m.mimeType,
            deliveryStatus: m.deliveryStatus,
            createdAt: m.createdAt
          };
        })
      );

      const submissions = await Promise.all(
        conversation.submissions.map(async (s) => {
          let fileUrl = s.fileUrl;
          if (s.fileKey && !fileUrl) {
            const signed = await metaWhatsApp.getSignedUrlForMedia(s.fileKey);
            if (signed) fileUrl = signed;
          }
          return {
            id: s.id,
            type: s.type,
            payload: s.payload,
            fileUrl,
            fileName: s.fileName,
            status: s.status,
            medicalCertificateId: s.medicalCertificateId,
            createdAt: s.createdAt
          };
        })
      );

      res.json({
        success: true,
        data: {
          id: conversation.id,
          phone: conversation.phone,
          flowStatus: conversation.flowStatus,
          currentStep: conversation.currentStep,
          status: conversation.status,
          payload: conversation.payload,
          createdAt: conversation.createdAt,
          updatedAt: conversation.updatedAt,
          messages,
          submissions
        }
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Remover uma conversa do WhatsApp (mensagens e submissions em cascade).
   */
  async deleteConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;

      const existing = await prisma.whatsAppConversation.findUnique({
        where: { id }
      });

      if (!existing) {
        throw createError('Conversa não encontrada', 404);
      }

      await prisma.whatsAppConversation.delete({
        where: { id }
      });

      res.json({
        success: true,
        message: 'Conversa removida com sucesso'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Enviar mensagem manual para uma conversa WhatsApp.
   * (Mensagem do admin/DP via sistema)
   */
  async sendMessageToConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { content } = req.body || {};

      if (!content || typeof content !== 'string' || !content.trim()) {
        throw createError('Mensagem é obrigatória', 400);
      }

      const conversation = await prisma.whatsAppConversation.findUnique({
        where: { id }
      });

      if (!conversation) {
        throw createError('Conversa não encontrada', 404);
      }

      const currentPayload = (conversation.payload as any) ?? {};
      const actorId = req.user?.id ?? null;

      // Quem não assumiu a conversa não responde: outra pessoa já está atendendo.
      if (
        currentPayload?.attendantInProgress &&
        currentPayload?.attendantUserId &&
        currentPayload.attendantUserId !== actorId
      ) {
        throw createError(
          `Esta conversa está sendo atendida por ${currentPayload.attendantName || 'outra pessoa'}. Assuma o atendimento para responder.`,
          409
        );
      }

      // Responder uma conversa que ainda estava na fila equivale a assumi-la (compatibilidade).
      const shouldTransitionToInProgress = !!currentPayload?.attendantRequested;
      // O nome de quem responde é buscado enquanto a Meta recebe a mensagem (em paralelo).
      const actorNamePromise =
        shouldTransitionToInProgress && actorId ? resolveActorName(actorId) : Promise.resolve(null);

      // Envia via Meta
      const out: { id?: string } = {};
      const [, actorName] = await Promise.all([
        metaWhatsApp.sendText(conversation.phone, content.trim(), out),
        actorNamePromise
      ]);

      // Salva a mensagem e atualiza a conversa ao mesmo tempo.
      await Promise.all([
        prisma.whatsAppMessage.create({
          data: {
            conversationId: conversation.id,
            role: 'assistant',
            content: content.trim(),
            waMessageId: out.id ?? null,
            deliveryStatus: out.id ? 'sent' : null
          }
        }),
        prisma.whatsAppConversation.update({
          where: { id: conversation.id },
          data: {
            status: 'PENDING' as any,
            payload: {
              ...currentPayload,
              attendantRequested: shouldTransitionToInProgress ? false : currentPayload?.attendantRequested,
              attendantInProgress: shouldTransitionToInProgress ? true : currentPayload?.attendantInProgress,
              attendantInProgressAt: shouldTransitionToInProgress
                ? new Date().toISOString()
                : currentPayload?.attendantInProgressAt ?? null,
              ...(shouldTransitionToInProgress && actorId
                ? { attendantUserId: actorId, attendantName: actorName }
                : {})
            } as any,
            updatedAt: new Date()
          } as any
        })
      ]);

      // Garante encerramento automático caso a pessoa não responda.
      whatsAppBot.scheduleInactivityTimeoutForConversation(conversation.id, conversation.phone);

      res.json({
        success: true,
        message: 'Mensagem enviada com sucesso'
      });
    } catch (error) {
      next(error);
    }
  }

  /** Enviar um áudio gravado pela equipe (MP3) para a conversa. */
  async sendAudioToConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const file = (req as any).file as { buffer: Buffer; mimetype: string; size: number } | undefined;
      if (!file?.buffer?.length) throw createError('Áudio é obrigatório', 400);
      const mime = file.mimetype === 'audio/mp3' ? 'audio/mpeg' : file.mimetype;
      if (!['audio/mpeg', 'audio/ogg', 'audio/aac', 'audio/mp4', 'audio/amr'].includes(mime)) {
        throw createError('Formato de áudio não suportado pelo WhatsApp', 400);
      }

      const conversation = await prisma.whatsAppConversation.findUnique({ where: { id } });
      if (!conversation) throw createError('Conversa não encontrada', 404);
      if (conversation.status !== 'PENDING') throw createError('Esta conversa já foi encerrada.', 409);

      const currentPayload = (conversation.payload as any) ?? {};
      const actorId = req.user?.id ?? null;
      if (!currentPayload?.attendantInProgress || currentPayload?.attendantUserId !== actorId) {
        throw createError('Assuma o atendimento para responder.', 409);
      }

      const out: { id?: string } = {};
      const ok = await metaWhatsApp.sendAudio(conversation.phone, file.buffer, mime, out);
      if (!ok) throw createError('Não foi possível enviar o áudio pelo WhatsApp.', 502);

      const saved = await metaWhatsApp.saveOutgoingMedia(file.buffer, mime, conversation.id, 'audio.mp3');
      await prisma.whatsAppMessage.create({
        data: {
          conversationId: conversation.id,
          role: 'assistant',
          content: '[Áudio]',
          mediaUrl: saved.fileUrl || null,
          mediaKey: saved.fileKey ?? null,
          fileName: saved.fileName,
          mimeType: mime,
          waMessageId: out.id ?? null,
          deliveryStatus: out.id ? 'sent' : null
        }
      });
      await prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: { updatedAt: new Date() }
      });

      res.json({ success: true, message: 'Áudio enviado com sucesso' });
    } catch (error) {
      next(error);
    }
  }

  /** Enviar imagem, print ou arquivo para a conversa (com legenda opcional). */
  async sendAttachmentToConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const file = (req as any).file as
        | { buffer: Buffer; mimetype: string; size: number; originalname: string }
        | undefined;
      if (!file?.buffer?.length) throw createError('Arquivo é obrigatório', 400);
      const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim() : '';
      const nome = fixMulterOriginalName(file.originalname) || 'arquivo';

      const conversation = await prisma.whatsAppConversation.findUnique({ where: { id } });
      if (!conversation) throw createError('Conversa não encontrada', 404);
      if (conversation.status !== 'PENDING') throw createError('Esta conversa já foi encerrada.', 409);

      const currentPayload = (conversation.payload as any) ?? {};
      const actorId = req.user?.id ?? null;
      if (!currentPayload?.attendantInProgress || currentPayload?.attendantUserId !== actorId) {
        throw createError('Assuma o atendimento para responder.', 409);
      }

      const mime = file.mimetype || 'application/octet-stream';
      const out: { id?: string; errorCode?: number } = {};
      // Enviar para a Meta e guardar a cópia do arquivo acontecem ao mesmo tempo.
      const [ok, saved] = await Promise.all([
        metaWhatsApp.sendMediaFile(conversation.phone, file.buffer, mime, nome, caption, out),
        metaWhatsApp.saveOutgoingMedia(file.buffer, mime, conversation.id, nome)
      ]);
      if (!ok) throw createError(motivoFalhaEnvioArquivo(out.errorCode), 502);

      await Promise.all([
        prisma.whatsAppMessage.create({
          data: {
            conversationId: conversation.id,
            role: 'assistant',
            content: caption,
            mediaUrl: saved.fileUrl || null,
            mediaKey: saved.fileKey ?? null,
            fileName: nome,
            mimeType: mime,
            waMessageId: out.id ?? null,
            deliveryStatus: out.id ? 'sent' : null
          }
        }),
        prisma.whatsAppConversation.update({
          where: { id: conversation.id },
          data: { updatedAt: new Date() }
        })
      ]);

      res.json({ success: true, message: 'Arquivo enviado com sucesso' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Atender: a pessoa clica em "Atender" e a conversa sai da fila e passa a ser dela.
   * Se outra pessoa já atende, responde 409 — a menos que `force` (assumir de quem estava atendendo).
   */
  async claimConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const force = req.body?.force === true;
      const actorId = req.user?.id;
      if (!actorId) throw createError('Não autenticado', 401);

      const conversation = await prisma.whatsAppConversation.findUnique({ where: { id } });
      if (!conversation) throw createError('Conversa não encontrada', 404);
      if (conversation.status !== 'PENDING') {
        throw createError('Esta conversa já foi encerrada.', 409);
      }

      const payload = (conversation.payload as any) ?? {};
      const currentOwner: string | null = payload.attendantInProgress ? payload.attendantUserId ?? null : null;
      if (currentOwner && currentOwner !== actorId && !force) {
        throw createError(
          `${payload.attendantName || 'Outra pessoa'} já está atendendo esta conversa.`,
          409
        );
      }

      // Conta compartilhada (administrador): quem clicou em Atender informa quem realmente atende.
      let atendenteId = actorId;
      if (req.user?.isAdmin) {
        const escolhido = typeof req.body?.atendenteId === 'string' ? req.body.atendenteId.trim() : '';
        if (!escolhido) throw createError('Informe quem vai atender esta conversa.', 400);
        const ok = await prisma.employee.findFirst({
          where: { userId: escolhido, department: { contains: 'projetos', mode: 'insensitive' }, user: { isActive: true } },
          select: { userId: true },
        });
        if (!ok) throw createError('Essa pessoa não está na lista de quem atende.', 400);
        atendenteId = escolhido;
      }
      const actorName = await resolveActorName(atendenteId);
      const jaEra = currentOwner === actorId;

      await prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: {
          payload: {
            ...payload,
            attendantRequested: false,
            attendantInProgress: true,
            attendantInProgressAt: jaEra ? payload.attendantInProgressAt ?? new Date().toISOString() : new Date().toISOString(),
            attendantHandoffEver: true,
            attendantUserId: actorId,
            attendantName: actorName
          } as any,
          updatedAt: new Date()
        } as any
      });

      // Avisa a pessoa no WhatsApp que alguém assumiu (não derruba o atendimento se falhar).
      if (!jaEra) {
        const nomePessoa = String((payload as any)?.name || (payload as any)?.requesterName || '')
          .trim()
          .split(/\s+/)[0];
        const primeiroNomeAtendente = actorName.split(/\s+/)[0];
        const aviso =
          `Olá${nomePessoa ? `, ${nomePessoa}` : ''}! 👋\n\n` +
          `Aqui é ${primeiroNomeAtendente === 'alguém' ? 'do setor de projetos' : `${primeiroNomeAtendente}, do setor de projetos`} da Gennesis. ` +
          'Já estou com a sua conversa e vou te ajudar agora. 😊';
        // Em segundo plano: quem clicou em Atender não precisa esperar a Meta.
        void (async () => {
          try {
            const out: { id?: string } = {};
            await metaWhatsApp.sendText(conversation.phone, aviso, out);
            await prisma.whatsAppMessage.create({
              data: {
                conversationId: conversation.id,
                role: 'assistant',
                content: aviso,
                waMessageId: out.id ?? null,
                deliveryStatus: out.id ? 'sent' : null
              }
            });
          } catch (err) {
            console.error('[WhatsApp] Falha ao avisar que o atendimento começou:', err);
          }
        })();
      }

      whatsAppBot.scheduleInactivityTimeoutForConversation(conversation.id, conversation.phone);

      res.json({ success: true, message: 'Atendimento assumido' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Quem pode atender a Central (mesmo grupo que recebe o aviso de atendimento pendente).
   * `pedirQuem` é true na conta compartilhada de administrador: ali o nome é escolhido na hora de atender.
   */
  async listAtendentes(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const rows = await prisma.employee.findMany({
        where: { department: { contains: 'projetos', mode: 'insensitive' }, user: { isActive: true } },
        select: { userId: true, user: { select: { name: true, cpf: true, profilePhotoUrl: true } } },
      });
      const atendentes = rows
        .map((r) => ({
          id: r.userId,
          name: (r.user?.name || '').trim(),
          cpf: r.user?.cpf ?? null,
          photoUrl: r.user?.profilePhotoUrl ?? null,
        }))
        .filter((r) => r.name)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
      res.json({ success: true, data: { pedirQuem: !!req.user?.isAdmin, atendentes } });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Devolver à fila: quem atendia solta a conversa para outra pessoa assumir.
   */
  async releaseConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const conversation = await prisma.whatsAppConversation.findUnique({ where: { id } });
      if (!conversation) throw createError('Conversa não encontrada', 404);
      if (conversation.status !== 'PENDING') {
        throw createError('Esta conversa já foi encerrada.', 409);
      }

      const payload = { ...((conversation.payload as any) ?? {}) };
      delete payload.attendantUserId;
      delete payload.attendantName;
      delete payload.attendantInProgressAt;

      await prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: {
          payload: {
            ...payload,
            attendantRequested: true,
            attendantInProgress: false,
            attendantRequestedAt: new Date().toISOString()
          } as any,
          updatedAt: new Date()
        } as any
      });

      res.json({ success: true, message: 'Conversa devolvida à fila' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Encerrar conversa manualmente (admin/atendente).
   * Marca status como CANCELLED, limpa payload e envia mensagem de encerramento.
   */
  async endConversation(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;

      const conversation = await prisma.whatsAppConversation.findUnique({
        where: { id }
      });

      if (!conversation) {
        throw createError('Conversa não encontrada', 404);
      }

      const endText = 'Atendimento encerrado 😊\nSempre que precisar, é só me chamar por aqui!';

      // Para conversas que estavam em timer, evitamos disparos posteriores.
      whatsAppBot.clearInactivityTimeoutsForConversation(conversation.id);

      const prevPayload = (conversation.payload as Record<string, unknown>) || {};
      const keptContact: Record<string, unknown> = {};
      const n = prevPayload.name;
      const r = prevPayload.requesterName;
      const w = prevPayload.waProfileName;
      if (typeof n === 'string' && n.trim()) keptContact.name = n.trim().slice(0, 120);
      if (typeof r === 'string' && r.trim()) keptContact.requesterName = r.trim().slice(0, 120);
      if (typeof w === 'string' && w.trim()) keptContact.waProfileName = w.trim().slice(0, 120);

      // Histórico de atendimento humano: sem isso, conversas com atestado somem da aba "Encerradas"
      // após encerrar (payload perde attendantRequested).
      const hadHumanHandoff =
        prevPayload.attendantHandoffEver === true ||
        prevPayload.attendantRequested === true ||
        prevPayload.attendantInProgress === true ||
        (typeof prevPayload.attendantRequestedAt === 'string' && prevPayload.attendantRequestedAt.length > 0);
      if (hadHumanHandoff) {
        keptContact.attendantHandoffEver = true;
      }
      // Quem atendeu / encerrou continua aparecendo na aba "Encerradas".
      const encerrouId = req.user?.id;
      const quemAtendeu =
        typeof prevPayload.attendantName === 'string' && prevPayload.attendantName.trim()
          ? prevPayload.attendantName.trim()
          : encerrouId
            ? await resolveActorName(encerrouId)
            : null;
      if (quemAtendeu) keptContact.attendantName = quemAtendeu;
      keptContact.attendantEndedAt = new Date().toISOString();
      // Guarda os horários para o resumo do dia (espera média).
      if (typeof prevPayload.attendantRequestedAt === 'string') {
        keptContact.attendantRequestedAt = prevPayload.attendantRequestedAt;
      }
      if (typeof prevPayload.attendantInProgressAt === 'string') {
        keptContact.attendantInProgressAt = prevPayload.attendantInProgressAt;
      }
      // Identificação e início do atendimento continuam visíveis na aba "Encerradas".
      for (const k of ['attendantFlowStartedAt', 'cpfMasked', 'requesterUserId'] as const) {
        if (typeof prevPayload[k] === 'string') keptContact[k] = prevPayload[k];
      }

      await prisma.whatsAppConversation.update({
        where: { id: conversation.id },
        data: {
          status: 'CANCELLED' as any,
          flowStatus: 'MENU',
          currentStep: 'MENU',
          // Mantém nome para a lista / detalhe não voltarem a mostrar só o telefone após encerrar.
          payload: Object.keys(keptContact).length ? (keptContact as any) : ({} as any),
          updatedAt: new Date()
        } as any
      });

      await prisma.whatsAppMessage.create({
        data: {
          conversationId: conversation.id,
          role: 'assistant',
          content: endText
        }
      });

      // Aviso ao usuário no WhatsApp, em segundo plano (quem encerrou não precisa esperar a Meta).
      void metaWhatsApp.sendText(conversation.phone, endText);

      res.json({
        success: true,
        message: 'Conversa encerrada com sucesso'
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Finalizar análise de um envio de atestado.
   * Move o submission de PENDING para PROCESSED.
   */
  async finalizeMedicalCertificateSubmission(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id, submissionId } = req.params;

      const conversation = await prisma.whatsAppConversation.findUnique({
        where: { id },
        select: { id: true }
      });
      if (!conversation) {
        throw createError('Conversa não encontrada', 404);
      }

      const submission = await prisma.whatsAppSubmission.findFirst({
        where: {
          id: submissionId,
          conversationId: id,
          type: 'MEDICAL_CERTIFICATE'
        },
        select: { id: true, status: true }
      });

      if (!submission) {
        throw createError('Atestado não encontrado para esta conversa', 404);
      }

      if (submission.status !== 'PENDING') {
        return res.json({
          success: true,
          message: 'Atestado já finalizado'
        });
      }

      await prisma.whatsAppSubmission.update({
        where: { id: submission.id },
        data: { status: 'PROCESSED' as any }
      });

      return res.json({
        success: true,
        message: 'Atestado finalizado com sucesso'
      });
    } catch (error) {
      return next(error);
    }
  }

  /**
   * Download do arquivo de um envio de atestado (força attachment; evita abrir S3 em nova aba).
   */
  async downloadMedicalCertificateSubmissionFile(req: AuthRequest, res: Response, next: NextFunction) {
    try {
      const { id: conversationId, submissionId } = req.params;

      const submission = await prisma.whatsAppSubmission.findFirst({
        where: {
          id: submissionId,
          conversationId,
          type: 'MEDICAL_CERTIFICATE'
        }
      });

      if (!submission) {
        throw createError('Atestado não encontrado', 404);
      }

      const fileNameRaw = submission.fileName?.trim() || 'atestado';
      const safeFilename = fileNameRaw.replace(/[/\\?%*:|"<>]/g, '-').slice(0, 180);

      if (submission.fileKey) {
        const got = await metaWhatsApp.getObjectBuffer(submission.fileKey);
        if (!got) {
          throw createError('Não foi possível obter o arquivo', 500);
        }
        res.setHeader('Content-Type', got.contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
        return res.send(got.buffer);
      }

      const url = submission.fileUrl || '';
      const marker = '/uploads/whatsapp-media/';
      if (url.includes(marker)) {
        const after = url.split(marker)[1]?.split('?')[0];
        if (!after) {
          throw createError('Arquivo não encontrado', 404);
        }
        const basename = path.basename(after);
        const filePath = path.join(process.cwd(), 'apps', 'backend', 'uploads', 'whatsapp-media', basename);
        if (!fs.existsSync(filePath)) {
          throw createError('Arquivo não encontrado', 404);
        }
        const ext = path.extname(filePath).toLowerCase();
        const contentType =
          (
            {
              '.pdf': 'application/pdf',
              '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg',
              '.png': 'image/png',
              '.webp': 'image/webp',
              '.gif': 'image/gif'
            } as Record<string, string>
          )[ext] || 'application/octet-stream';
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
        return res.sendFile(filePath);
      }

      throw createError('Arquivo não disponível para download', 404);
    } catch (error) {
      return next(error);
    }
  }
}
