/**
 * Mensagens especiais do chat: enquete, contato, evento e localização. Os dados vão no campo
 * `extra`; o `content` leva um texto equivalente, usado na lista, nos avisos e em apps antigos.
 */
import { prisma } from './prisma';
import { OrcamentoService } from '../services/OrcamentoService';
import { userCanAccessOrcamentoCostCenter } from './orcamentoAcesso';
import { listWhereForUser } from '../controllers/DemandSheetApprovalController';

const orcamentoService = new OrcamentoService();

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

export const PRESENCAS = ['vou', 'talvez', 'nao'];

const texto = (valor: unknown, maximo: number) => (typeof valor === 'string' ? valor.trim().slice(0, maximo) : '');

/** Valida o que veio do app e devolve só os campos conhecidos. */
export async function lerExtra(
  bruto: unknown,
  usuario?: { id: string; isAdmin?: boolean },
): Promise<{ extra: ChatExtra; content: string }> {
  let dados: any = bruto;
  if (typeof bruto === 'string') {
    try {
      dados = JSON.parse(bruto);
    } catch {
      throw new Error('Mensagem inválida');
    }
  }

  switch (dados?.type) {
    case 'poll': {
      const question = texto(dados.question, 300);
      const opcoes: string[] = (Array.isArray(dados.options) ? dados.options : [])
        .map((o: unknown) => texto(typeof o === 'string' ? o : (o as { text?: unknown })?.text, 120))
        .filter(Boolean);
      const unicas = [...new Set(opcoes)];
      if (!question) throw new Error('Escreva a pergunta da enquete');
      if (unicas.length < 2) throw new Error('A enquete precisa de pelo menos 2 opções diferentes');
      if (unicas.length > 12) throw new Error('A enquete aceita no máximo 12 opções');
      return {
        extra: {
          type: 'poll',
          question,
          multiple: Boolean(dados.multiple),
          options: unicas.map((t, i) => ({ id: String(i), text: t })),
        },
        content: `📊 Enquete: ${question}`,
      };
    }

    case 'contact': {
      // Os dados vêm do banco: o app só diz quem é.
      const pessoa = await prisma.user.findFirst({
        where: { id: texto(dados.userId, 60), isActive: true },
        select: {
          id: true,
          name: true,
          email: true,
          profilePhotoUrl: true,
          employee: { select: { position: true, department: true } },
        },
      });
      if (!pessoa) throw new Error('Pessoa não encontrada');
      return {
        extra: {
          type: 'contact',
          userId: pessoa.id,
          name: pessoa.name,
          email: pessoa.email,
          position: pessoa.employee?.position ?? null,
          department: pessoa.employee?.department ?? null,
          photo: pessoa.profilePhotoUrl,
        },
        content: `👤 Contato: ${pessoa.name}`,
      };
    }

    case 'event': {
      const title = texto(dados.title, 120);
      const inicio = new Date(String(dados.startsAt ?? ''));
      if (!title) throw new Error('Dê um nome ao evento');
      if (Number.isNaN(inicio.getTime())) throw new Error('Informe a data e a hora do evento');
      return {
        extra: {
          type: 'event',
          title,
          startsAt: inicio.toISOString(),
          local: texto(dados.local, 200) || null,
          description: texto(dados.description, 500) || null,
        },
        content: `📅 Evento: ${title}`,
      };
    }

    case 'location': {
      const lat = Number(dados.lat);
      const lng = Number(dados.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        throw new Error('Localização inválida');
      }
      const label = texto(dados.label, 200) || null;
      return {
        extra: { type: 'location', lat, lng, label },
        content: label ? `📍 Localização: ${label}` : '📍 Localização',
      };
    }

    case 'announcement': {
      const aviso = texto(dados.text, 2000);
      if (!aviso) throw new Error('Escreva o comunicado');
      return { extra: { type: 'announcement', text: aviso }, content: `📢 Comunicado: ${aviso}` };
    }

    case 'orcamento': {
      // Tudo vem do sistema: o app só diz qual orçamento.
      const contractId = texto(dados.contractId, 60);
      const orcamentoId = texto(dados.orcamentoId, 80);
      const contrato = await prisma.contract.findFirst({
        where: { id: contractId },
        select: { id: true, name: true, number: true, costCenterId: true },
      });
      if (!contrato?.costCenterId) throw new Error('Contrato não encontrado');
      // Só quem tem acesso aos orçamentos desse contrato pode mandá-lo.
      if (!usuario || !(await userCanAccessOrcamentoCostCenter(usuario.id, !!usuario.isAdmin, contrato.costCenterId))) {
        throw new Error('Você não tem acesso a este orçamento');
      }
      const indice = await orcamentoService.getIndex(contrato.costCenterId);
      const o = indice.orcamentos.find((x) => x.id === orcamentoId);
      if (!o) throw new Error('Orçamento não encontrado');
      const nome = (o.nome || 'Orçamento').slice(0, 200);
      return {
        extra: {
          type: 'orcamento',
          contractId: contrato.id,
          costCenterId: contrato.costCenterId,
          orcamentoId: o.id,
          nome,
          contrato: (contrato.name || contrato.number || '').slice(0, 200),
          status: o.statusAprovacao ?? null,
          total: typeof o.totalComBdi === 'number' ? o.totalComBdi : null,
        },
        content: `📄 Orçamento: ${nome}`,
      };
    }

    case 'ficha': {
      const f = await prisma.demandSheetApproval.findFirst({
        // Mesma regra da lista de fichas: só as que a pessoa pode ver.
        where: usuario
          ? { AND: [{ id: texto(dados.id, 60) }, await listWhereForUser(usuario.id, !!usuario.isAdmin)] }
          : { id: '' },
        select: {
          id: true,
          displayNumber: true,
          codFichaDemanda: true,
          obra: true,
          status: true,
          purchaseStatus: true,
          custoEstimado: true,
        },
      });
      if (!f) throw new Error('Ficha de demanda não encontrada');
      return {
        extra: {
          type: 'ficha',
          id: f.id,
          numero: f.displayNumber,
          codigo: f.codFichaDemanda,
          obra: f.obra,
          status: f.status,
          purchaseStatus: f.purchaseStatus,
          custo: Number(f.custoEstimado),
        },
        content: `📋 Ficha de demanda${f.displayNumber ? ` #${f.displayNumber}` : ''}: ${f.codFichaDemanda}`,
      };
    }

    default:
      throw new Error('Tipo de mensagem desconhecido');
  }
}

/** Confere o voto/presença contra a mensagem e devolve os valores a gravar. */
export function validarRespostas(extra: unknown, valores: unknown): string[] {
  const dados = extra as ChatExtra | null;
  const lista = [...new Set((Array.isArray(valores) ? valores : []).map(String))];
  if (dados?.type === 'poll') {
    const validos = new Set(dados.options.map((o) => o.id));
    if (lista.some((v) => !validos.has(v))) throw new Error('Opção inválida');
    if (!dados.multiple && lista.length > 1) throw new Error('Esta enquete aceita uma opção só');
    return lista;
  }
  if (dados?.type === 'event') {
    if (lista.length > 1 || lista.some((v) => !PRESENCAS.includes(v))) throw new Error('Resposta inválida');
    return lista;
  }
  if (dados?.type === 'announcement') {
    // Confirmação de leitura não se desfaz.
    if (lista.length !== 1 || lista[0] !== 'ciente') throw new Error('Resposta inválida');
    return lista;
  }
  throw new Error('Esta mensagem não aceita respostas');
}
