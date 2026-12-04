import api from '../services/api';
import { readApiData } from '../services/http';
import { formDataFile } from '../utils/formDataFile';
import type { ArquivoLocal, ChatMessage, ChatUser, Conversa, Leituras, Ligacao, NovoExtra, Topico } from './types';

const BASE = '/api/chats/direct';

const get = async <T>(url: string) => readApiData<T>(await api.get(url));
const post = async <T>(url: string, body?: unknown) => readApiData<T>(await api.post(url, body));
const patch = async <T>(url: string, body?: unknown) => readApiData<T>(await api.patch(url, body));
const del = async <T>(url: string) => readApiData<T>(await api.delete(url));

/** Chaves do react-query, num lugar só para invalidar sem erro de digitação. */
export const chaves = {
  lista: ['chat', 'lista'] as const,
  conversa: (id: string) => ['chat', 'conversa', id] as const,
  usuarios: ['chat', 'usuarios'] as const,
  online: ['chat', 'online'] as const,
  naoLidas: ['chat', 'nao-lidas'] as const,
  topicos: (id: string) => ['chat', 'topicos', id] as const,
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
  desafixar: (chatId: string) => del<unknown>(`${BASE}/${chatId}/pin`),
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
  editarGrupo: (chatId: string, body: { groupName?: string; groupDescription?: string }) =>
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
  criarTopico: (chatId: string, title: string) => post<Topico>(`${BASE}/${chatId}/topics`, { title }),

  ligacoes: () => get<Ligacao[]>('/api/call-history'),
};
