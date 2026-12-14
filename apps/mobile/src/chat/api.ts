import type { QueryFunctionContext } from '@tanstack/react-query';
import api from '../services/api';
import { readApiData, readApiJson } from '../services/http';
import { formDataFile } from '../utils/formDataFile';
import type {
  Agendada,
  ArquivoLocal,
  ChatMessage,
  ChatUser,
  Conversa,
  Leituras,
  Ligacao,
  NovoExtra,
  PreviaDeLink,
  ResultadoDaBusca,
  Topico,
} from './types';

const BASE = '/api/chats/direct';

const get = async <T>(url: string) => readApiData<T>(await api.get(url));
const post = async <T>(url: string, body?: unknown) => readApiData<T>(await api.post(url, body));
const patch = async <T>(url: string, body?: unknown) => readApiData<T>(await api.patch(url, body));
const put = async <T>(url: string, body?: unknown) => readApiData<T>(await api.put(url, body));
const del = async <T>(url: string) => readApiData<T>(await api.delete(url));

/** Chaves do react-query, num lugar só para invalidar sem erro de digitação. */
export const chaves = {
  lista: ['chat', 'lista'] as const,
  conversa: (id: string) => ['chat', 'conversa', id] as const,
  usuarios: ['chat', 'usuarios'] as const,
  online: ['chat', 'online'] as const,
  naoLidas: ['chat', 'nao-lidas'] as const,
  topicos: (id: string) => ['chat', 'topicos', id] as const,
  preferencias: ['chat', 'preferencias'] as const,
  agendadas: (id: string) => ['chat', 'agendadas', id] as const,
};

export const chatApi = {
  conversas: () => get<Conversa[]>(BASE),
  conversa: (id: string) => get<Conversa>(`${BASE}/${id}`),
  usuarios: () => get<ChatUser[]>(`${BASE}/users`),
  online: () => get<string[]>(`${BASE}/online`),
  /** Página de um PDF já como imagem (o servidor desenha). */
  paginaDoPdf: (url: string, page: number, width: number) =>
    get<{ imagem: string; largura: number; altura: number; paginas: number }>(
      `${BASE}/attachments/preview?url=${encodeURIComponent(url)}&page=${page}&width=${width}`,
    ),
  /** Segundos de um áudio (o servidor mede, porque o celular não lê o WEBM do site). */
  duracaoDoAudio: (url: string) =>
    get<{ segundos: number | null }>(`${BASE}/attachments/duration?url=${encodeURIComponent(url)}`),
  contato: (userId: string) =>
    get<{ email: string | null; cpf: string | null; telefone: string | null }>(`${BASE}/users/${userId}/contact`),
  totalNaoLidas: () => get<{ count: number }>(`${BASE}/unread/count`),
  abrirDireta: (recipientId: string) => post<Conversa>(BASE, { recipientId }),

  enviar: (dados: {
    chatId: string;
    content: string;
    arquivos?: ArquivoLocal[];
    replyToId?: string;
    topicId?: string;
    extra?: NovoExtra;
  }) => {
    const form = new FormData();
    form.append('chatId', dados.chatId);
    form.append('content', dados.content);
    if (dados.replyToId) form.append('replyToId', dados.replyToId);
    if (dados.topicId) form.append('topicId', dados.topicId);
    if (dados.extra) form.append('extra', JSON.stringify(dados.extra));
    for (const arquivo of dados.arquivos ?? []) form.append('attachments', formDataFile(arquivo));
    return post<ChatMessage>(`${BASE}/messages`, form);
  },

  responder: (messageId: string, values: string[]) =>
    post<ChatMessage>(`${BASE}/messages/${messageId}/responses`, { values }),

  marcarLida: (chatId: string) => patch<unknown>(`${BASE}/${chatId}/read`),
  editar: (messageId: string, content: string) => patch<ChatMessage>(`${BASE}/messages/${messageId}`, { content }),
  apagarParaTodos: (messageId: string) => del<ChatMessage>(`${BASE}/messages/${messageId}`),
  apagarParaMim: (messageId: string) => post<unknown>(`${BASE}/messages/${messageId}/hide-for-me`),
  favoritar: (messageId: string, favorita: boolean) =>
    favorita
      ? post<unknown>(`${BASE}/messages/${messageId}/favorite`)
      : del<unknown>(`${BASE}/messages/${messageId}/favorite`),
  fixar: (chatId: string, messageId: string) => post<unknown>(`${BASE}/${chatId}/pin/${messageId}`),
  desafixar: (chatId: string, messageId: string) => del<unknown>(`${BASE}/${chatId}/pin/${messageId}`),
  limpar: (chatId: string) => post<unknown>(`${BASE}/${chatId}/clear-for-me`),
  leituras: (messageId: string) => get<Leituras>(`${BASE}/messages/${messageId}/reads`),

  criarGrupo: (dados: { nome: string; descricao: string; participantes: string[]; foto?: ArquivoLocal }) => {
    const form = new FormData();
    form.append('groupName', dados.nome);
    if (dados.descricao) form.append('groupDescription', dados.descricao);
    form.append('participantIds', JSON.stringify(dados.participantes));
    if (dados.foto) form.append('groupAvatar', formDataFile(dados.foto));
    return post<Conversa>(`${BASE}/groups`, form);
  },
  editarGrupo: (chatId: string, body: { groupName?: string; groupDescription?: string; onlyAdminsSend?: boolean }) =>
    patch<unknown>(`${BASE}/groups/${chatId}`, body),
  fotoDoGrupo: (chatId: string, foto: ArquivoLocal) => {
    const form = new FormData();
    form.append('groupAvatar', formDataFile(foto));
    return patch<unknown>(`${BASE}/groups/${chatId}/avatar`, form);
  },
  adicionarMembros: (chatId: string, participantIds: string[]) =>
    post<unknown>(`${BASE}/groups/${chatId}/members`, { participantIds }),
  removerMembro: (chatId: string, userId: string) => del<unknown>(`${BASE}/groups/${chatId}/members/${userId}`),
  sairDoGrupo: (chatId: string) => del<unknown>(`${BASE}/groups/${chatId}/leave`),

  topicos: (chatId: string) => get<Topico[]>(`${BASE}/${chatId}/topics`),
  /** Chamada em grupo em andamento neste chat. */
  chamadaAtiva: (chatId: string) =>
    get<{ active: boolean; callId?: string; video?: boolean; joinedUserIds?: string[] }>(`${BASE}/${chatId}/active-native-call`),
  criarTopico: (chatId: string, title: string) => post<Topico>(`${BASE}/${chatId}/topics`, { title }),
  renomearTopico: (chatId: string, topicId: string, title: string) =>
    patch<Topico>(`${BASE}/${chatId}/topics/${topicId}`, { title }),
  excluirTopico: (chatId: string, topicId: string) => del<unknown>(`${BASE}/${chatId}/topics/${topicId}`),
  /** Só algumas contas podem excluir tópicos; o servidor diz junto com a lista. */
  podeExcluirTopicos: async (chatId: string) =>
    Boolean((await readApiJson<{ canDeleteTopics?: boolean }>(await api.get(`${BASE}/${chatId}/topics`))).canDeleteTopics),

  ligacoes: () => get<Ligacao[]>('/api/call-history'),

  /** Uma reação por pessoa; sem emoji, tira. */
  reagir: (messageId: string, emoji: string | null) =>
    put<unknown>(`${BASE}/messages/${messageId}/reaction`, { emoji }),
  silenciar: (chatId: string, muted: boolean, minutes?: number) =>
    put<unknown>(`${BASE}/${chatId}/mute`, { muted, minutes }),
  encaminhar: (messageId: string, chatId: string) =>
    post<unknown>(`${BASE}/messages/${messageId}/forward`, { chatId }),
  preferencias: () =>
    get<{ preferences: Record<string, unknown[]> }>(`${BASE}/preferences`),
  salvarPreferencia: (key: string, value: unknown[]) => put<unknown>(`${BASE}/preferences`, { key, value }),
  buscar: (q: string) => get<ResultadoDaBusca[]>(`${BASE}/search?q=${encodeURIComponent(q)}`),
  lembrar: (messageId: string, remindAt: string) =>
    post<unknown>(`${BASE}/messages/${messageId}/reminder`, { remindAt }),
  agendadas: (chatId: string) => get<Agendada[]>(`${BASE}/${chatId}/scheduled`),
  agendar: (chatId: string, content: string, sendAt: string, topicId?: string) =>
    post<unknown>(`${BASE}/${chatId}/scheduled`, { content, sendAt, topicId }),
  cancelarAgendada: (id: string) => del<unknown>(`${BASE}/scheduled/${id}`),
  previaDoLink: (url: string) => get<PreviaDeLink | null>(`${BASE}/link-preview?url=${encodeURIComponent(url)}`),
};

/** Conversa inteira de novo só de tempos em tempos (reações e respostas de outros não mudam a mensagem). */
const COMPLETA_A_CADA_MS = 120_000;
const ultimaCompleta = new Map<string, number>();

/**
 * Busca da conversa aberta, como no site: a primeira vem inteira e as seguintes trazem só o que mudou
 * desde a última mensagem. Baixar a conversa inteira a cada 5 s estourava a memória do Android.
 */
export async function buscarConversa({ queryKey, client }: QueryFunctionContext): Promise<Conversa> {
  const id = String(queryKey[2]);
  const atual = client.getQueryData<Conversa>(queryKey);
  const ultima = atual?.messages?.length ? atual.messages[atual.messages.length - 1] : undefined;
  const completaRecente = Date.now() - (ultimaCompleta.get(id) ?? 0) < COMPLETA_A_CADA_MS;
  if (!atual || !ultima?.createdAt || !completaRecente) {
    const inteira = await chatApi.conversa(id);
    ultimaCompleta.set(id, Date.now());
    return inteira;
  }
  const novas = await get<Conversa>(`${BASE}/${id}?since=${encodeURIComponent(ultima.createdAt)}`);
  if (!novas.messages?.length) return { ...atual, ...novas, messages: atual.messages };
  const porId = new Map(atual.messages.map((m) => [m.id, m]));
  for (const m of novas.messages) porId.set(m.id, m);
  const mensagens = Array.from(porId.values()).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return { ...atual, ...novas, messages: mensagens };
}
