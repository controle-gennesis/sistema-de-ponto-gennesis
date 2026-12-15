import { SupportTicketCategory, SupportTicketChannel } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { supportTicketService } from './SupportTicketService';
import {
  SISTEMAS_CHAMADO,
  TIPOS_CHAMADO,
  SistemaChamado,
  TipoChamado,
  escolherOpcao,
  linhasDeOpcoes,
  rotuloSistema,
  rotuloTipo,
} from '../lib/chamadoSuporteOpcoes';

const FLOW_TYPE = 'SUPPORT_TICKET';

type SupportFlowStep =
  | 'MENU'
  | 'ASK_SYSTEM'
  | 'ASK_TYPE'
  | 'ASK_DESCRIPTION'
  | 'ASK_MODULE'
  | 'CONFIRM';

type SupportFlowPayload = {
  systemArea?: SistemaChamado;
  requestType?: TipoChamado;
  description?: string;
  moduleHint?: string;
  attachmentUrl?: string;
  requesterName?: string;
  requesterPhone?: string;
  requesterCpf?: string;
  whatsAppConversationId?: string;
};

const CANCEL_WORDS = /^(cancelar|cancela|sair|parar|desistir)$/i;
const YES_WORDS = /^(sim|s|confirmar|confirmo|ok|pode|yes)$/i;
const NO_WORDS = /^(n[aã]o|nao|n|cancelar|cancela)$/i;
const SKIP_WORDS = /^(n[aã]o|nao|nenhuma|nenhum|-|pular|skip)$/i;

const SUPPORT_INTENT =
  /\b(suporte|chamado|senha|login|acesso|esqueci|err[oa]|bug|totvs|fluig|sugest[aã]o|n[aã]o\s+(consigo|abre|entra|funciona)|permiss[aã]o|menu|sistema)\b/i;

export function messageHasSupportIntent(text: string): boolean {
  return SUPPORT_INTENT.test(text.trim());
}

export function messageStartsSupportMenu(text: string): boolean {
  const t = text.trim().toLowerCase();
  return t === '5' || t === 'suporte' || t === 'chamado' || t.includes('abrir chamado') || t.includes('suporte do sistema');
}

export const PASSWORD_RESET_HELP = [
  'Esqueceu a senha?',
  '',
  'A recuperação automática está desativada. Para resetar:',
  '1. Confirme seu CPF com o DP/TI',
  '2. Aguarde a nova senha ser liberada',
  '',
  'Se quiser registrar um chamado formal, digite 5 (Abrir chamado) ou descreva o problema.',
].join('\n');

export const GENNECY_SUPPORT_MENU_LINES = [
  '5 — Abrir chamado (Conecta, TOTVS, Fluig)',
];

const PERGUNTA_SISTEMA = `Vou abrir um chamado com você. É sobre qual sistema?\n\n${linhasDeOpcoes(SISTEMAS_CHAMADO.map((s) => s.rotulo))}`;
const PERGUNTA_TIPO = `E o que é?\n\n${linhasDeOpcoes(TIPOS_CHAMADO.map((t) => t.rotulo))}`;

const PEDIDO_DE_DETALHE: Record<TipoChamado, string> = {
  ERRO: 'Conte o que você estava fazendo e o que apareceu. Se tiver um print, mande aqui.',
  ACESSO: 'Para quem é o acesso e o que precisa liberar? Se for senha, informe também o CPF.',
  CADASTRO: 'O que precisa ser cadastrado? Mande os dados que você já tem.',
  DUVIDA: 'Qual é a sua dúvida?',
  SUGESTAO: 'Conte a sua ideia: o que melhorar e por quê.',
};

async function getActiveSession(chatId: string, userId: string) {
  return prisma.gennecyChatFlowSession.findUnique({
    where: { chatId_userId_flowType: { chatId, userId, flowType: FLOW_TYPE } },
  });
}

async function upsertSession(
  chatId: string,
  userId: string,
  step: SupportFlowStep,
  payload: SupportFlowPayload,
) {
  return prisma.gennecyChatFlowSession.upsert({
    where: { chatId_userId_flowType: { chatId, userId, flowType: FLOW_TYPE } },
    create: {
      chatId,
      userId,
      flowType: FLOW_TYPE,
      step,
      payload,
      status: 'ACTIVE',
    },
    update: { step, payload, status: 'ACTIVE' },
  });
}

async function completeSession(chatId: string, userId: string) {
  await prisma.gennecyChatFlowSession.updateMany({
    where: { chatId, userId, flowType: FLOW_TYPE, status: 'ACTIVE' },
    data: { status: 'COMPLETED' },
  });
}

async function cancelSession(chatId: string, userId: string) {
  await prisma.gennecyChatFlowSession.updateMany({
    where: { chatId, userId, flowType: FLOW_TYPE, status: 'ACTIVE' },
    data: { status: 'CANCELLED' },
  });
}

function categoriaDoChamado(payload: SupportFlowPayload): SupportTicketCategory {
  if (payload.requestType === 'ERRO') return 'SYSTEM_ERROR';
  if (payload.requestType === 'ACESSO') {
    return /senha|primeiro acesso/i.test(payload.description ?? '') ? 'PASSWORD_RESET' : 'PERMISSION';
  }
  return 'OTHER';
}

function buildSummary(payload: SupportFlowPayload): string {
  const lines = [
    'Confira o chamado:',
    '',
    `Sistema: ${rotuloSistema(payload.systemArea) ?? '—'}`,
    `Tipo: ${rotuloTipo(payload.requestType) ?? '—'}`,
    `Descrição: ${payload.description || '—'}`,
  ];
  if (payload.moduleHint?.trim()) lines.push(`Tela: ${payload.moduleHint}`);
  if (payload.attachmentUrl) lines.push('Print: anexado');
  lines.push('', linhasDeOpcoes(['Abrir o chamado', 'Cancelar']));
  return lines.join('\n');
}

/** Primeiro anexo da mensagem (o print), se houver. */
async function anexoDaMensagem(messageId: string | undefined): Promise<string | null> {
  if (!messageId) return null;
  const anexo = await prisma.messageAttachment.findFirst({
    where: { messageId },
    select: { fileUrl: true },
  });
  return anexo?.fileUrl ?? null;
}

export class GennecySupportFlowService {
  async hasActiveFlow(chatId: string, userId: string): Promise<boolean> {
    const session = await getActiveSession(chatId, userId);
    return Boolean(session && session.status === 'ACTIVE' && session.step !== 'MENU');
  }

  async processMessage(params: {
    chatId: string;
    userId: string;
    content: string;
    messageId?: string;
    channel?: SupportTicketChannel;
    requesterName?: string;
    requesterPhone?: string;
    whatsAppConversationId?: string;
  }): Promise<{ handled: boolean; reply: string }> {
    const body = params.content.trim();
    const channel = params.channel ?? 'GENNECY_CHAT';
    const session = await getActiveSession(params.chatId, params.userId);
    const emAndamento = session?.status === 'ACTIVE';
    const payload = (emAndamento ? (session?.payload ?? {}) : {}) as SupportFlowPayload;
    const step = (emAndamento ? session!.step : 'MENU') as SupportFlowStep;
    const responder = (reply: string) => ({ handled: true, reply });
    const avancar = async (proximo: SupportFlowStep, reply: string) => {
      await upsertSession(params.chatId, params.userId, proximo, payload);
      return responder(reply);
    };

    if (step !== 'MENU' && CANCEL_WORDS.test(body)) {
      await cancelSession(params.chatId, params.userId);
      return responder('Chamado cancelado. Se precisar, digite 5 para abrir outro.');
    }

    if (step === 'MENU') {
      if (!messageStartsSupportMenu(body) && !messageHasSupportIntent(body)) {
        return { handled: false, reply: '' };
      }
      return avancar('ASK_SYSTEM', PERGUNTA_SISTEMA);
    }

    // O print pode chegar em qualquer passo: fica guardado no chamado.
    const print = await anexoDaMensagem(params.messageId);
    if (print) payload.attachmentUrl = print;
    const soAnexo = Boolean(print) && (!body || body === '📎' || body === '(anexo)');

    if (step === 'ASK_SYSTEM') {
      const sistema = escolherOpcao(SISTEMAS_CHAMADO, body);
      if (!sistema) return avancar('ASK_SYSTEM', PERGUNTA_SISTEMA);
      payload.systemArea = sistema.id;
      return avancar('ASK_TYPE', PERGUNTA_TIPO);
    }

    if (step === 'ASK_TYPE') {
      const tipo = escolherOpcao(TIPOS_CHAMADO, body);
      if (!tipo) return avancar('ASK_TYPE', PERGUNTA_TIPO);
      payload.requestType = tipo.id;
      return avancar('ASK_DESCRIPTION', PEDIDO_DE_DETALHE[tipo.id]);
    }

    if (step === 'ASK_DESCRIPTION') {
      if (soAnexo) return avancar('ASK_DESCRIPTION', 'Recebi o arquivo. Agora conte em uma frase o que aconteceu.');
      if (body.length < 6) return avancar('ASK_DESCRIPTION', 'Preciso de um pouco mais de detalhe (uma frase completa).');
      payload.description = body;
      if (payload.systemArea === 'CONECTA') {
        return avancar('ASK_MODULE', `Em qual tela do Conecta? (ex.: Orçamentos, Folha de Pagamento)\n\n${linhasDeOpcoes(['Não sei dizer'])}`);
      }
      return avancar('CONFIRM', buildSummary(payload));
    }

    if (step === 'ASK_MODULE') {
      if (!soAnexo && body !== '1' && !SKIP_WORDS.test(body)) payload.moduleHint = body.slice(0, 200);
      return avancar('CONFIRM', buildSummary(payload));
    }

    if (step === 'CONFIRM') {
      if (soAnexo) return avancar('CONFIRM', buildSummary(payload));
      if (body === '2' || NO_WORDS.test(body)) {
        await cancelSession(params.chatId, params.userId);
        return responder('Ok, chamado não foi aberto.');
      }
      if (body !== '1' && !YES_WORDS.test(body)) return avancar('CONFIRM', buildSummary(payload));

      const user = await prisma.user.findUnique({
        where: { id: params.userId },
        select: { name: true, cpf: true },
      });

      const ticket = await supportTicketService.create({
        category: categoriaDoChamado(payload),
        channel,
        description: payload.description ?? body,
        subject: `${rotuloSistema(payload.systemArea) ?? 'Sistema'} · ${rotuloTipo(payload.requestType) ?? 'Chamado'}`,
        systemArea: payload.systemArea ?? null,
        requestType: payload.requestType ?? null,
        moduleHint: payload.moduleHint,
        attachmentUrl: payload.attachmentUrl ?? null,
        requesterId: params.userId,
        requesterName: params.requesterName ?? user?.name ?? null,
        requesterPhone: params.requesterPhone ?? null,
        requesterCpf: payload.requesterCpf ?? user?.cpf ?? null,
        sourceChatId: params.chatId,
        whatsAppConversationId: params.whatsAppConversationId ?? null,
      });

      await completeSession(params.chatId, params.userId);

      return {
        handled: true,
        reply: [
          `Chamado de suporte #${ticket.displayNumber} registrado.`,
          '',
          'Encaminhei para a Central de Atendimentos — a equipe vai analisar e retornar.',
          'Se precisar de resposta imediata, use o WhatsApp (Central de Atendimentos) ou aguarde contato.',
        ].join('\n'),
      };
    }

    return { handled: false, reply: '' };
  }
}

export const gennecySupportFlowService = new GennecySupportFlowService();
