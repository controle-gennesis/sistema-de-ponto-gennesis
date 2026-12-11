/**
 * Serviço para enviar mensagens via WhatsApp Cloud API (Meta)
 * Documentação: https://developers.facebook.com/docs/whatsapp/cloud-api
 */
import axios from 'axios';
import * as path from 'path';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { v4 as uuidv4 } from 'uuid';
import { s3BodyToBuffer } from '../lib/awsS3Compat';

const GRAPH_API_BASE = 'https://graph.facebook.com/v21.0';

export class MetaWhatsAppService {
  private phoneNumberId: string;
  private accessToken: string;
  private s3: S3Client | null;
  private bucketName: string;
  private useS3: boolean;

  constructor() {
    this.phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
    this.accessToken = process.env.WHATSAPP_ACCESS_TOKEN || '';
    this.useS3 =
      !!process.env.AWS_ACCESS_KEY_ID &&
      !!process.env.AWS_SECRET_ACCESS_KEY &&
      (process.env.STORAGE_PROVIDER || '').toLowerCase() !== 'local';
    this.s3 = this.useS3
      ? new S3Client({
          credentials: {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
          },
          region: process.env.AWS_REGION || 'us-east-1'
        })
      : null;
    this.bucketName = process.env.AWS_S3_BUCKET || 'sistema-ponto-fotos';
  }

  isConfigured(): boolean {
    return !!this.phoneNumberId && !!this.accessToken;
  }

  /**
   * Normaliza o número para o formato esperado pela API (apenas dígitos, com DDI).
   */
  private normalizePhone(phone: string): string {
    let number = String(phone)
      .replace(/@s\.whatsapp\.net$/i, '')
      .replace(/@c\.us$/i, '')
      .replace(/\D/g, '');
    if (!number.startsWith('55') && number.length <= 11) {
      number = '55' + number;
    }
    return number;
  }

  /**
   * Faz POST genérico para o endpoint /messages.
   */
  private async sendMessage(
    phone: string,
    payload: Record<string, unknown>,
    out?: { id?: string; errorCode?: number }
  ): Promise<boolean> {
    if (!this.isConfigured()) {
      console.warn(
        '[MetaWhatsApp] Não configurado. Configure WHATSAPP_PHONE_NUMBER_ID e WHATSAPP_ACCESS_TOKEN.'
      );
      return false;
    }

    const to = this.normalizePhone(phone);
    const url = `${GRAPH_API_BASE}/${this.phoneNumberId}/messages`;

    try {
      const response = await axios.post(
        url,
        {
          messaging_product: 'whatsapp',
          to,
          ...payload
        },
        {
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.accessToken}`
          },
          timeout: 15000
        }
      );

      if (out) out.id = (response.data as { messages?: { id?: string }[] })?.messages?.[0]?.id;
      return response.status >= 200 && response.status < 300;
    } catch (err: unknown) {
      const ax = err as {
        response?: { status?: number; data?: unknown };
        message?: string;
      };
      const msg = ax?.message || String(err);
      const status = ax?.response?.status;
      const data = ax?.response?.data;
      if (out) out.errorCode = (data as { error?: { code?: number } } | undefined)?.error?.code;
      console.error(
        '[MetaWhatsApp] Erro ao enviar:',
        msg,
        status ? `status=${status}` : '',
        data ? JSON.stringify(data).slice(0, 300) : ''
      );
      return false;
    }
  }

  /**
   * Envia mensagem de texto via WhatsApp Cloud API.
   */
  async sendText(phone: string, text: string, out?: { id?: string }): Promise<boolean> {
    return this.sendMessage(
      phone,
      {
        type: 'text',
        text: { body: text }
      },
      out
    );
  }

  /**
   * Envia mensagem via template aprovado (Meta Business Manager). Diferente de `sendText`,
   * funciona mesmo fora da janela de 24h — é o único jeito de a empresa iniciar uma conversa
   * (avisos automáticos tipo lembrete de abastecimento).
   * `bodyParams` preenche {{1}}, {{2}}... do corpo do template, na ordem.
   */
  async sendTemplate(
    phone: string,
    templateName: string,
    languageCode: string,
    bodyParams: string[] = []
  ): Promise<boolean> {
    return this.sendMessage(phone, {
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
        ...(bodyParams.length > 0
          ? {
              components: [
                {
                  type: 'body',
                  parameters: bodyParams.map((text) => ({ type: 'text', text }))
                }
              ]
            }
          : {})
      }
    });
  }

  /**
   * Envia botões de resposta (máx. 3).
   */
  async sendButtons(
    phone: string,
    bodyText: string,
    buttons: Array<{ id: string; title: string }>
  ): Promise<boolean> {
    const actionButtons = buttons.slice(0, 3).map((b) => ({
      type: 'reply',
      reply: { id: b.id, title: b.title.slice(0, 20) }
    }));

    return this.sendMessage(phone, {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: bodyText },
        action: { buttons: actionButtons }
      }
    });
  }

  /**
   * Baixa mídia da API do WhatsApp e salva no S3 (ou local se S3 não configurado).
   * Retorna fileUrl, fileName e fileKey (para S3) ou null em caso de erro.
   */
  async downloadAndSaveMedia(
    mediaId: string,
    conversationId: string,
    mimeType?: string,
    originalFilename?: string
  ): Promise<{ fileUrl: string; fileName: string; fileKey?: string } | null> {
    if (!this.accessToken) return null;

    try {
      const infoRes = await axios.get<{ url: string }>(`${GRAPH_API_BASE}/${mediaId}`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        timeout: 10000
      });
      const downloadUrl = infoRes.data?.url;
      if (!downloadUrl) return null;

      const fileRes = await axios.get(downloadUrl, {
        responseType: 'arraybuffer',
        headers: { Authorization: `Bearer ${this.accessToken}` },
        timeout: 30000
      });
      const buffer = Buffer.from(fileRes.data);

      const ext = this.getExtensionFromMime(mimeType) || path.extname(originalFilename || '') || '.bin';
      const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
      const uniqueName = `${conversationId}-${Date.now()}-${uuidv4().slice(0, 8)}${safeExt}`;

      if (this.useS3 && this.s3) {
        const key = `whatsapp-media/${uniqueName}`;
        const uploadParams = {
          Bucket: this.bucketName,
          Key: key,
          Body: buffer,
          ContentType: mimeType || 'application/octet-stream',
          ACL: 'private' as const,
          Metadata: {
            conversationId,
            source: 'whatsapp'
          }
        };

        await this.s3.send(new PutObjectCommand(uploadParams));

        return {
          fileUrl: '', // Gerado sob demanda em getConversation
          fileName: originalFilename || uniqueName,
          fileKey: key
        };
      }

      // Fallback: salvar localmente
      const fs = await import('fs');
      const uploadsDir = path.join(process.cwd(), 'apps', 'backend', 'uploads', 'whatsapp-media');
      if (!fs.existsSync(uploadsDir)) {
        fs.mkdirSync(uploadsDir, { recursive: true });
      }
      const filePath = path.join(uploadsDir, uniqueName);
      fs.writeFileSync(filePath, buffer);

      const baseUrl = (process.env.API_BASE_URL || process.env.API_URL?.replace(/\/api\/?$/, '') || '').trim();
      const fileUrl = baseUrl ? `${baseUrl.replace(/\/$/, '')}/uploads/whatsapp-media/${uniqueName}` : `/uploads/whatsapp-media/${uniqueName}`;

      return {
        fileUrl,
        fileName: originalFilename || uniqueName
      };
    } catch (err) {
      console.error('[MetaWhatsApp] Erro ao baixar/salvar mídia:', err);
      return null;
    }
  }

  /** Guarda um arquivo enviado pela equipe (bucket ou disco local), no mesmo padrão das mídias recebidas. */
  async saveOutgoingMedia(
    buffer: Buffer,
    mimeType: string,
    conversationId: string,
    fileName: string
  ): Promise<{ fileUrl: string; fileName: string; fileKey?: string }> {
    const ext = this.getExtensionFromMime(mimeType) || path.extname(fileName) || '.bin';
    const safeExt = ext.startsWith('.') ? ext : `.${ext}`;
    const uniqueName = `${conversationId}-${Date.now()}-${uuidv4().slice(0, 8)}${safeExt}`;

    if (this.useS3 && this.s3) {
      const key = `whatsapp-media/${uniqueName}`;
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucketName,
          Key: key,
          Body: buffer,
          ContentType: mimeType,
          ACL: 'private' as const,
          Metadata: { conversationId, source: 'system' }
        })
      );
      return { fileUrl: '', fileName, fileKey: key };
    }

    const fs = await import('fs');
    const uploadsDir = path.join(process.cwd(), 'apps', 'backend', 'uploads', 'whatsapp-media');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, uniqueName), buffer);
    const baseUrl = (process.env.API_BASE_URL || process.env.API_URL?.replace(/\/api\/?$/, '') || '').trim();
    const fileUrl = baseUrl
      ? `${baseUrl.replace(/\/$/, '')}/uploads/whatsapp-media/${uniqueName}`
      : `/uploads/whatsapp-media/${uniqueName}`;
    return { fileUrl, fileName };
  }

  /** Envia imagem, vídeo, áudio ou documento: sobe o arquivo para a Meta e manda a mensagem. */
  async sendMediaFile(
    phone: string,
    buffer: Buffer,
    mimeType: string,
    fileName: string,
    caption?: string,
    out?: { id?: string; errorCode?: number }
  ): Promise<boolean> {
    if (!this.isConfigured()) {
      console.warn('[MetaWhatsApp] Não configurado. Configure WHATSAPP_PHONE_NUMBER_ID e WHATSAPP_ACCESS_TOKEN.');
      return false;
    }
    try {
      const mime = mimeType.toLowerCase();
      const kind: 'image' | 'video' | 'audio' | 'document' =
        mime === 'image/jpeg' || mime === 'image/png'
          ? 'image'
          : mime === 'video/mp4' || mime === 'video/3gpp'
            ? 'video'
            : mime.startsWith('audio/')
              ? 'audio'
              : 'document';

      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', mime);
      form.append('file', new Blob([new Uint8Array(buffer)], { type: mime }), fileName || 'arquivo');
      const up = await fetch(`${GRAPH_API_BASE}/${this.phoneNumberId}/media`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken}` },
        body: form
      });
      const upJson = (await up.json().catch(() => ({}))) as { id?: string; error?: { code?: number } };
      if (!up.ok || !upJson.id) {
        if (out) out.errorCode = upJson.error?.code;
        console.error('[MetaWhatsApp] Falha ao subir arquivo:', up.status, JSON.stringify(upJson).slice(0, 300));
        return false;
      }

      const media: Record<string, unknown> = { id: upJson.id };
      if (caption && kind !== 'audio') media.caption = caption.slice(0, 1000);
      if (kind === 'document') media.filename = fileName || 'arquivo';
      return this.sendMessage(phone, { type: kind, [kind]: media }, out);
    } catch (err) {
      console.error('[MetaWhatsApp] Erro ao enviar arquivo:', err);
      return false;
    }
  }

  /** Envia um áudio (MP3/OGG/AAC...) enviando antes o arquivo para a Meta. */
  async sendAudio(phone: string, buffer: Buffer, mimeType: string, out?: { id?: string }): Promise<boolean> {
    if (!this.isConfigured()) {
      console.warn('[MetaWhatsApp] Não configurado. Configure WHATSAPP_PHONE_NUMBER_ID e WHATSAPP_ACCESS_TOKEN.');
      return false;
    }
    try {
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', mimeType);
      form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), `audio${this.getExtensionFromMime(mimeType) || '.mp3'}`);
      const up = await fetch(`${GRAPH_API_BASE}/${this.phoneNumberId}/media`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken}` },
        body: form
      });
      const upJson = (await up.json().catch(() => ({}))) as { id?: string };
      if (!up.ok || !upJson.id) {
        console.error('[MetaWhatsApp] Falha ao subir áudio:', up.status, JSON.stringify(upJson).slice(0, 300));
        return false;
      }
      return this.sendMessage(phone, { type: 'audio', audio: { id: upJson.id } }, out);
    } catch (err) {
      console.error('[MetaWhatsApp] Erro ao enviar áudio:', err);
      return false;
    }
  }

  /**
   * Baixa o objeto do bucket (anexos WhatsApp). Usado para download via API com Content-Disposition.
   */
  async getObjectBuffer(key: string): Promise<{ buffer: Buffer; contentType: string } | null> {
    if (!this.useS3 || !this.s3) return null;
    try {
      const obj = await this.s3.send(new GetObjectCommand({ Bucket: this.bucketName, Key: key }));
      if (!obj.Body) return null;
      const buffer = await s3BodyToBuffer(obj.Body);
      return {
        buffer,
        contentType: obj.ContentType || 'application/octet-stream'
      };
    } catch (e) {
      console.error('[MetaWhatsApp] getObjectBuffer:', e);
      return null;
    }
  }

  /** Gera URL assinada para arquivo no S3 (válida por 7 dias) */
  async getSignedUrlForMedia(key: string): Promise<string | null> {
    if (!this.useS3 || !this.s3) return null;
    try {
      return await getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucketName, Key: key }), {
        expiresIn: 60 * 60 * 24 * 7 // 7 dias
      });
    } catch {
      return null;
    }
  }

  private getExtensionFromMime(mime?: string): string | null {
    if (!mime) return null;
    const map: Record<string, string> = {
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'image/gif': '.gif',
      'application/pdf': '.pdf',
      'audio/mpeg': '.mp3',
      'audio/ogg': '.ogg',
      'audio/aac': '.aac',
      'audio/mp4': '.m4a',
      'audio/amr': '.amr',
      'audio/opus': '.ogg',
      'video/mp4': '.mp4'
    };
    return map[mime.split(';')[0].trim().toLowerCase()] ?? null;
  }

  /**
   * Envia lista interativa (aceita múltiplas seções, até 10 seções × 10 linhas).
   */
  async sendList(
    phone: string,
    bodyText: string,
    buttonText: string,
    sections: Array<{ title: string; rows: Array<{ id: string; title: string; description?: string }> }>
  ): Promise<boolean> {
    const apiSections = sections.map((sec) => ({
      title: sec.title.slice(0, 24),
      rows: sec.rows.map((r) => ({
        id: r.id,
        title: r.title.slice(0, 24),
        ...(r.description?.trim() ? { description: r.description.trim().slice(0, 72) } : {})
      }))
    }));

    return this.sendMessage(phone, {
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: bodyText },
        action: {
          button: buttonText.slice(0, 20),
          sections: apiSections
        }
      }
    });
  }
}

export const metaWhatsApp = new MetaWhatsAppService();
