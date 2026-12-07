/**
 * Mensagens especiais do chat: enquete, contato, evento e localização. Os dados vão no campo
 * `extra`; o `content` leva um texto equivalente, usado na lista, nos avisos e em apps antigos.
 */
import { prisma } from './prisma';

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
  | { type: 'announcement'; text: string };

export const PRESENCAS = ['vou', 'talvez', 'nao'];

const texto = (valor: unknown, maximo: number) => (typeof valor === 'string' ? valor.trim().slice(0, maximo) : '');

/** Valida o que veio do app e devolve só os campos conhecidos. */
export async function lerExtra(bruto: unknown): Promise<{ extra: ChatExtra; content: string }> {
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
