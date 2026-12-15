import { SupportTicketCategory } from '@prisma/client';
import { notifyCentralWaiting } from '../lib/approvalWhatsAppNotify';
import { montarAvisoCentral } from '../lib/avisoCentralAtendimento';
import { findEmployeeByCpf, isValidCpf, onlyDigits } from '../lib/employeeCpfLookup';
import { averageWaitMinutes, textoEsperaMedia } from '../lib/whatsappWaitStats';
import {
  SUPPORT_CATEGORY_LABELS,
  supportTicketService,
} from './SupportTicketService';
import { PASSWORD_RESET_HELP } from './GennecySupportFlowService';
import {
  SISTEMAS_CHAMADO,
  TIPOS_CHAMADO,
  escolherOpcao,
  rotuloSistema,
  rotuloTipo,
  type TipoChamado,
} from '../lib/chamadoSuporteOpcoes';
import type { SendAction } from './WhatsAppBotService';

export type WhatsAppSupportFlowStatus =
  | 'SUPPORT_ASK_CATEGORY'
  | 'SUPPORT_ASK_SYSTEM'
  | 'SUPPORT_ASK_TYPE'
  | 'SUPPORT_ASK_DESCRIPTION'
  | 'SUPPORT_ASK_NAME'
  | 'SUPPORT_ASK_CPF'
  | 'SUPPORT_CONFIRM'
  | 'SUPPORT_COMPLETE';

const YES_WORDS = /^(sim|s|confirmar|confirmo|ok|pode|yes)$/i;
const NO_WORDS = /^(n[aã]o|nao|n|cancelar|cancela)$/i;

function waButtons(body: string, extra?: Array<{ id: string; title: string }>): SendAction {
  return {
    type: 'buttons',
    body,
    buttons: extra ?? [
      { id: 'MENU', title: 'Menu' },
      { id: 'END', title: 'Encerrar' },
    ],
  };
}

const PERGUNTA_SISTEMA = '👋 Vamos abrir um chamado para a equipe de suporte.\n\nPrimeiro, *sobre qual sistema* é o seu problema?';
const PERGUNTA_TIPO = 'Entendi. E *que tipo de pedido* é esse?';

/** Botões Sim/Não para confirmar o chamado (os ids chegam em minúsculas e casam com YES_WORDS/NO_WORDS). */
function botoesSimNao(body: string): SendAction {
  return {
    type: 'buttons',
    body,
    buttons: [
      { id: 'SIM', title: 'Sim, está certo' },
      { id: 'NAO', title: 'Não, cancelar' },
    ],
  };
}

const PEDIDO_DE_DETALHE: Record<TipoChamado, string> = {
  ERRO: '📝 Agora me conta *o que aconteceu*: o que você estava fazendo e o que apareceu na tela.\n\nSe tiver um print, pode mandar também.',
  ACESSO: '📝 Me conta *o que você precisa*: para quem é o acesso e o que deve ser liberado. Se for senha, explique a situação.',
  CADASTRO: '📝 Me conta *o que precisa ser cadastrado* e mande os dados que você já tem.',
  DUVIDA: '📝 Qual é a sua *dúvida*? Escreva com o máximo de detalhes que puder.',
  SUGESTAO: '📝 Qual é a sua *ideia ou sugestão*? Pode escrever à vontade.',
};

function listaDeSistemas(): SendAction {
  return {
    type: 'list',
    body: PERGUNTA_SISTEMA,
    buttonText: 'Escolher sistema',
    sections: [
      {
        title: 'Sistema',
        rows: SISTEMAS_CHAMADO.map((s, i) => ({ id: String(i + 1), title: s.rotulo.slice(0, 24) })),
      },
    ],
  };
}

function listaDeTipos(): SendAction {
  return {
    type: 'list',
    body: PERGUNTA_TIPO,
    buttonText: 'Escolher tipo',
    sections: [
      {
        title: 'Tipo',
        rows: TIPOS_CHAMADO.map((t, i) => ({ id: String(i + 1), title: t.rotulo.slice(0, 24) })),
      },
    ],
  };
}

function categoriaDoTipo(tipo: TipoChamado | undefined, descricao: string): SupportTicketCategory {
  if (tipo === 'ERRO') return 'SYSTEM_ERROR';
  if (tipo === 'ACESSO') {
    return /senha|primeiro acesso|esqueci/i.test(descricao) ? 'PASSWORD_RESET' : 'PERMISSION';
  }
  return 'OTHER';
}

function buildSummary(payload: Record<string, unknown>): string {
  const category = String(payload.supportCategory ?? 'OTHER') as SupportTicketCategory;
  const label =
    SUPPORT_CATEGORY_LABELS[category in SUPPORT_CATEGORY_LABELS ? category : 'OTHER'];
  const sistema = rotuloSistema(payload.supportSystem as string);
  const tipo = rotuloTipo(payload.supportType as string);
  const lines = [
    '✅ *Confere se está tudo certo:*',
    '',
    `*Assunto:* ${sistema && tipo ? `${sistema}, ${tipo}` : label}`,
    `*Nome:* ${payload.name || '—'}`,
    `*O que aconteceu:* ${payload.supportDescription || '—'}`,
  ];
  if (payload.supportModuleHint) {
    lines.push(`*Tela/módulo:* ${payload.supportModuleHint}`);
  }
  lines.push('', 'Posso abrir o chamado e te colocar na fila de atendimento?');
  return lines.join('\n');
}

export function isWhatsAppSupportFlowStatus(status: string): boolean {
  return status.startsWith('SUPPORT_');
}

export function isWhatsAppSupportMenuSelection(content: string): boolean {
  return (
    content === 'suporte_sistema' ||
    content.includes('suporte do sistema') ||
    content.includes('abrir chamado') ||
    // Central de Atendimentos (e pedir atendente): começa pelas perguntas do chamado e termina na fila.
    content === 'central_atendimentos' ||
    content.includes('central de atend') ||
    ['atendente', 'atendimento', 'humano', 'falar'].includes(content) ||
    (content.includes('suporte') && !content.includes('combust')) ||
    content.includes('esqueci') ||
    content.includes('senha') ||
    (content.includes('erro') && content.includes('sistema'))
  );
}

export async function processWhatsAppSupportFlow(params: {
  phone: string;
  textRaw: string;
  content: string;
  flowStatus: string;
  payload: Record<string, unknown>;
  conversationId: string;
  isMenuRequest: () => boolean;
  isEndRequest: () => boolean;
  resetToMenu: () => SendAction;
  endConversation: () => SendAction;
}): Promise<{
  sendAction: SendAction;
  newStatus: WhatsAppSupportFlowStatus | 'MENU';
  newPayload: Record<string, unknown>;
  newConversationStatus?: 'PENDING' | 'COMPLETED' | 'CANCELLED';
  clearPayload?: boolean;
} | null> {
  const {
    phone,
    textRaw,
    content,
    flowStatus,
    payload,
    conversationId,
    isMenuRequest,
    isEndRequest,
    resetToMenu,
    endConversation,
  } = params;

  const startingFromMenu = flowStatus === 'MENU' && isWhatsAppSupportMenuSelection(content);
  if (!isWhatsAppSupportFlowStatus(flowStatus) && !startingFromMenu) {
    return null;
  }

  let newPayload = { ...payload };
  let newStatus: WhatsAppSupportFlowStatus | 'MENU' = startingFromMenu
    ? 'SUPPORT_ASK_SYSTEM'
    : (flowStatus as WhatsAppSupportFlowStatus);

  if (isEndRequest()) {
    return { sendAction: endConversation(), newStatus: 'MENU', newPayload: {}, clearPayload: true };
  }
  if (isMenuRequest()) {
    return { sendAction: resetToMenu(), newStatus: 'MENU', newPayload: {}, clearPayload: true };
  }

  if (startingFromMenu) {
    return { sendAction: listaDeSistemas(), newStatus: 'SUPPORT_ASK_SYSTEM', newPayload };
  }

  // Conversas que estavam na pergunta antiga recomeçam pela pergunta do sistema.
  if (newStatus === 'SUPPORT_ASK_CATEGORY') {
    return { sendAction: listaDeSistemas(), newStatus: 'SUPPORT_ASK_SYSTEM', newPayload };
  }

  switch (newStatus) {
    case 'SUPPORT_ASK_SYSTEM': {
      const sistema = escolherOpcao(SISTEMAS_CHAMADO, content);
      if (!sistema) {
        return { sendAction: listaDeSistemas(), newStatus: 'SUPPORT_ASK_SYSTEM', newPayload };
      }
      newPayload.supportSystem = sistema.id;
      newPayload.supportFlow = 'SUPPORT';
      return { sendAction: listaDeTipos(), newStatus: 'SUPPORT_ASK_TYPE', newPayload };
    }

    case 'SUPPORT_ASK_TYPE': {
      const tipo = escolherOpcao(TIPOS_CHAMADO, content);
      if (!tipo) {
        return { sendAction: listaDeTipos(), newStatus: 'SUPPORT_ASK_TYPE', newPayload };
      }
      newPayload.supportType = tipo.id;
      const pedido = PEDIDO_DE_DETALHE[tipo.id];
      return {
        sendAction: {
          type: 'text',
          text: tipo.id === 'ACESSO' ? `${PASSWORD_RESET_HELP}\n\n${pedido}` : pedido,
        },
        newStatus: 'SUPPORT_ASK_DESCRIPTION',
        newPayload,
      };
    }

    case 'SUPPORT_ASK_DESCRIPTION': {
      const desc = (textRaw || '').trim();
      if (desc.length < 8) {
        return {
          sendAction: waButtons('Preciso de mais detalhes (pelo menos uma frase completa).'),
          newStatus: 'SUPPORT_ASK_DESCRIPTION',
          newPayload,
        };
      }
      newPayload.supportDescription = desc.slice(0, 4000);
      newPayload.supportCategory = categoriaDoTipo(
        newPayload.supportType as TipoChamado | undefined,
        desc,
      );
      // Já identificado nesta conversa (CPF conferido antes): vai direto para a confirmação.
      if (newPayload.cpf && newPayload.requesterUserId && String(newPayload.name || '').trim()) {
        newPayload.supportRequesterUserId = newPayload.requesterUserId;
        newPayload.supportCpf = newPayload.cpf;
        return {
          sendAction: botoesSimNao(buildSummary(newPayload)),
          newStatus: 'SUPPORT_CONFIRM',
          newPayload,
        };
      }
      return {
        sendAction: waButtons(
          'Perfeito! Para te encaminhar a um atendente, preciso confirmar seu cadastro. 🔒\n\nMe informe seu *CPF* (somente números).',
        ),
        newStatus: 'SUPPORT_ASK_CPF',
        newPayload,
      };
    }

    case 'SUPPORT_ASK_NAME': {
      const name = (textRaw || '').trim();
      if (name.length < 4) {
        return {
          sendAction: waButtons('Informe seu nome completo.'),
          newStatus: 'SUPPORT_ASK_NAME',
          newPayload,
        };
      }
      newPayload.name = name.slice(0, 60);
      return {
        sendAction: botoesSimNao(buildSummary(newPayload)),
        newStatus: 'SUPPORT_CONFIRM',
        newPayload,
      };
    }

    case 'SUPPORT_ASK_CPF': {
      const cpf = onlyDigits(textRaw || '');
      if (!isValidCpf(cpf)) {
        return {
          sendAction: waButtons('Esse CPF não parece válido. 🤔 Confere e me envie de novo, só os 11 números.'),
          newStatus: 'SUPPORT_ASK_CPF',
          newPayload,
        };
      }
      const employee = await findEmployeeByCpf(cpf);
      if (!employee?.userId) {
        return {
          sendAction: waButtons(
            'Não encontrei esse CPF no cadastro. 😕 Confere os números e me envie de novo.',
          ),
          newStatus: 'SUPPORT_ASK_CPF',
          newPayload,
        };
      }
      newPayload.supportCpf = cpf;
      newPayload.supportRequesterUserId = employee.userId;
      newPayload.name = employee.name;
      newPayload.cpf = employee.cpfDigits;
      newPayload.cpfMasked = employee.cpfMasked;
      newPayload.requesterUserId = employee.userId;
      newPayload.employeeId = employee.employeeId;
      return {
        sendAction: botoesSimNao(buildSummary(newPayload)),
        newStatus: 'SUPPORT_CONFIRM',
        newPayload,
      };
    }

    case 'SUPPORT_CONFIRM': {
      if (NO_WORDS.test(content)) {
        return { sendAction: resetToMenu(), newStatus: 'MENU', newPayload: {}, clearPayload: true };
      }
      if (!YES_WORDS.test(content)) {
        return {
          sendAction: botoesSimNao('Toque em um dos botões: posso abrir o chamado?'),
          newStatus: 'SUPPORT_CONFIRM',
          newPayload,
        };
      }

      const category = (newPayload.supportCategory as SupportTicketCategory) || 'OTHER';
      const ticket = await supportTicketService.create({
        category,
        channel: 'WHATSAPP',
        systemArea: (newPayload.supportSystem as string) || null,
        requestType: (newPayload.supportType as string) || null,
        description: String(newPayload.supportDescription || textRaw || 'Sem descrição'),
        moduleHint: String(newPayload.supportModuleHint || '') || null,
        requesterId: (newPayload.supportRequesterUserId as string) || null,
        requesterName: String(newPayload.name || '').trim() || null,
        requesterPhone: phone,
        requesterCpf: String(newPayload.supportCpf || '') || null,
        whatsAppConversationId: conversationId,
      });

      // Avisa quem atende a Central (push), já com os dados do chamado.
      void montarAvisoCentral({
        nome: String(newPayload.name || '').trim(),
        phone,
        requesterUserId: (newPayload.supportRequesterUserId || newPayload.requesterUserId) as string | undefined,
        chamado: {
          numero: ticket.displayNumber,
          sistema: rotuloSistema(newPayload.supportSystem as string),
          tipo: rotuloTipo(newPayload.supportType as string),
          descricao: String(newPayload.supportDescription || ''),
        },
      })
        .catch(() => String(newPayload.name || phone))
        .then((texto) => notifyCentralWaiting(texto));

      const espera = textoEsperaMedia(await averageWaitMinutes().catch(() => null));
      const primeiroNome = String(newPayload.name || '').trim().split(/\s+/)[0] || '';
      return {
        sendAction: {
          type: 'text',
          text:
            `Obrigado${primeiroNome ? `, ${primeiroNome}` : ''}! 🙌 Confirmei seu cadastro e já te coloquei na fila de atendimento.` +
            (espera ? `\n${espera}` : ''),
          then: [
            'Enquanto isso, se lembrar de mais algum detalhe, pode me mandar aqui. Assim o atendente já chega sabendo e resolve mais rápido. 😊',
          ],
        },
        newStatus: 'SUPPORT_COMPLETE',
        newPayload: {
          ...newPayload,
          supportTicketId: ticket.id,
          supportTicketNumber: ticket.displayNumber,
          supportCategory: ticket.category,
          supportDescription: ticket.description,
          attendantRequested: true,
          attendantRequestedAt: new Date().toISOString(),
          attendantInProgress: false,
          supportEscalated: true,
        },
        newConversationStatus: 'PENDING',
      };
    }

    case 'SUPPORT_COMPLETE': {
      return { sendAction: resetToMenu(), newStatus: 'MENU', newPayload: {}, clearPayload: true };
    }

    default:
      return null;
  }
}
