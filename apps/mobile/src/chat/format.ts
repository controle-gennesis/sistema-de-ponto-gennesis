import type { ChatMessage, ChatUser, Conversa } from './types';

export const semAcento = (texto?: string | null) =>
  String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

export const combina = (texto: string | null | undefined, busca: string) =>
  semAcento(texto).includes(semAcento(busca));

const dois = (n: number) => String(n).padStart(2, '0');

export const hora = (iso: string) => {
  const d = new Date(iso);
  return `${dois(d.getHours())}:${dois(d.getMinutes())}`;
};

export const dataCurta = (iso: string) => {
  const d = new Date(iso);
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`;
};

export const dataHora = (iso: string) => `${dataCurta(iso).slice(0, 5)} ${hora(iso)}`;

const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const diasAtras = (iso: string) => {
  const inicio = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.round((inicio(new Date()) - inicio(new Date(iso))) / 86_400_000);
};

/** Lista de conversas: hora se for hoje, depois "Ontem", dia da semana e, passada uma semana, a data. */
export function dataDaLista(iso: string) {
  const dias = diasAtras(iso);
  if (dias <= 0) return hora(iso);
  if (dias === 1) return 'Ontem';
  if (dias < 7) return SEMANA[new Date(iso).getDay()];
  return dataCurta(iso);
}

/** Separador entre os dias dentro da conversa. */
export function rotuloDoDia(iso: string) {
  const dias = diasAtras(iso);
  if (dias <= 0) return 'Hoje';
  if (dias === 1) return 'Ontem';
  if (dias < 7) return SEMANA[new Date(iso).getDay()];
  return dataCurta(iso);
}

export function tamanho(bytes?: number | null) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ehImagem = (mime?: string | null) => mime?.startsWith('image/') ?? false;
export const ehAudio = (mime?: string | null) =>
  !!mime && (mime.startsWith('audio/') || mime === 'application/ogg');

export function duracao(seg: number) {
  const s = Math.max(0, Math.floor(seg));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m >= 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

export type Ligacao_ = {
  callId?: string;
  mode?: 'direct' | 'group';
  type?: 'voice' | 'video';
  durationSec?: number;
  status?: 'answered' | 'missed' | 'rejected' | 'cancelled';
  initiatorName?: string;
  /** O servidor marca no aviso de início quando alguém atende. */
  answered?: boolean;
  started: boolean;
};

/** Lê o conteúdo CALL_LOG:/CALL_STARTED: de uma mensagem de ligação. */
export function lerLigacao(content?: string | null): Ligacao_ | null {
  const achou = /^(CALL_LOG|CALL_STARTED):/.exec(content || '');
  if (!achou) return null;
  try {
    const dados = JSON.parse((content as string).slice(achou[0].length));
    return { ...dados, started: achou[1] === 'CALL_STARTED' };
  } catch {
    return null;
  }
}

/** Nomes gravados com o acento quebrado ("relatÃ³rio") voltam ao normal; os certos ficam como estão. */
export function nomeDoArquivo(nome: string) {
  if (!/[ÃÂ]/.test(nome)) return nome;
  try {
    return decodeURIComponent(escape(nome));
  } catch {
    return nome;
  }
}

/** Registros de ligação (CALL_LOG / CALL_STARTED) em português. */
export function textoDeSistema(raw: string): string {
  try {
    if (raw.startsWith('CALL_LOG:')) {
      const p = JSON.parse(raw.slice('CALL_LOG:'.length));
      const video = p.type === 'video';
      const grupo = p.mode === 'group';
      const tipo = `${video ? 'Videochamada' : 'Ligação de voz'}${grupo ? ' em grupo' : ''}`;
      if (p.status === 'rejected') return grupo ? 'Alguém recusou a chamada em grupo.' : 'Ligação recusada.';
      if (p.status === 'cancelled') return grupo ? 'Chamada em grupo encerrada.' : 'Ligação cancelada.';
      if (p.status === 'missed') {
        if (grupo) {
          return (p.durationSec ?? 0) >= 30
            ? `Chamada encerrada · ${duracao(p.durationSec)}`
            : `${tipo} não atendida`;
        }
        return video ? 'Videochamada perdida' : 'Ligação perdida';
      }
      return tipo;
    }
    if (raw.startsWith('CALL_STARTED:')) {
      const p = JSON.parse(raw.slice('CALL_STARTED:'.length));
      const tipo = p.type === 'video' ? 'Videochamada' : 'Ligação de voz';
      return p.mode === 'group' ? `${tipo} em grupo` : tipo;
    }
  } catch {
    return raw;
  }
  return raw;
}

export const ehSistema = (m: Pick<ChatMessage, 'isSystem' | 'content'>) =>
  Boolean(m.isSystem) || /^CALL_(LOG|STARTED):/.test(m.content || '');

/** Texto que o servidor grava quando a mensagem é só anexo. */
export const textoVisivel = (content?: string | null) =>
  content && content !== '(anexo)' && content !== '📎' && !/^CALL_(LOG|STARTED):/.test(content) ? content : '';

export function resumoDaMensagem(m: {
  content: string;
  deletedAt?: string | null;
  isSystem?: boolean;
  attachments?: { fileName: string; mimeType: string | null }[];
}) {
  if (m.deletedAt) return 'Mensagem apagada';
  if (ehSistema(m)) {
    const evento = textoDeSistema(m.content || '') || 'Evento';
    const ligacao = lerLigacao(m.content);
    // O emoji vira ícone no <Resumo>.
    return ligacao ? `${ligacao.type === 'video' ? '📹' : '📞'} ${evento}` : evento;
  }
  const texto = textoVisivel(m.content);
  if (texto) return texto;
  const anexo = m.attachments?.[0];
  if (!anexo) return 'Mensagem';
  if (ehImagem(anexo.mimeType)) return '📷 Foto';
  if (ehAudio(anexo.mimeType)) return '🎤 Mensagem de voz';
  return `📎 ${nomeDoArquivo(anexo.fileName)}`;
}

export const ehGennecy = (u?: ChatUser | null) =>
  !!u && (u.name?.trim().toLowerCase() === 'gennecy' || !!u.email?.toLowerCase().includes('gennecy-bot'));

export const ehGrupo = (c: Conversa) => c.chatType !== 'DIRECT';

export const outraPessoa = (c: Conversa, userId: string): ChatUser | null =>
  ehGrupo(c) ? null : c.initiatorId === userId ? c.recipient : c.initiator;

export const nomeDaConversa = (c: Conversa, userId: string) =>
  ehGrupo(c) ? c.groupName || 'Grupo' : outraPessoa(c, userId)?.name || 'Conversa';

export const fotoDaConversa = (c: Conversa, userId: string) =>
  ehGrupo(c) ? c.groupAvatarUrl : outraPessoa(c, userId)?.profilePhotoUrl;

export function subtituloDaConversa(c: Conversa, userId: string) {
  if (!ehGrupo(c)) return outraPessoa(c, userId)?.employee?.department || 'Conversa direta';
  const outros = (c.participants ?? [])
    .filter((p) => p.userId !== userId)
    .map((p) => p.user?.name?.trim().split(/\s+/)[0])
    .filter(Boolean);
  return outros.length ? [...outros, 'Você'].join(', ') : 'Você';
}

export const naoLidas = (c: Conversa, userId: string) =>
  c.unreadCount ?? c.messages.filter((m) => !ehSistema(m) && !m.isRead && m.senderId !== userId).length;

const CORES_DE_NOME = ['#0369a1', '#047857', '#6d28d9', '#b45309', '#be123c', '#0e7490'];
const CORES_DE_NOME_ESCURO = ['#7dd3fc', '#6ee7b7', '#c4b5fd', '#fcd34d', '#fda4af', '#67e8f9'];

export function corDoNome(semente: string, escuro: boolean) {
  let h = 0;
  for (let i = 0; i < semente.length; i++) h = (h * 31 + semente.charCodeAt(i)) >>> 0;
  return (escuro ? CORES_DE_NOME_ESCURO : CORES_DE_NOME)[h % CORES_DE_NOME.length];
}

/** Cor de quem foi respondido (nome, barra e fundo); as próprias mensagens ficam no vermelho do sistema. */
export function coresDaCitacao(sender: { id?: string; name?: string } | null | undefined, meuId: string, escuro: boolean) {
  const cor =
    sender?.id && sender.id === meuId
      ? escuro
        ? '#f87171'
        : '#dc2626'
      : corDoNome(String(sender?.id || sender?.name || 'reply-sender'), escuro);
  // Os dois últimos dígitos são a transparência do fundo.
  return { cor, fundo: `${cor}1f` };
}

/**
 * Separa o texto nas menções: @Nome (como o site escreve) ou @+55 61 9330-4988 (número, como vem
 * do WhatsApp). As partes ímpares do resultado são as menções.
 */
export const separarMencoes = (texto: string) => texto.split(/(@\+?\d[\d\s-]{6,}\d|@[a-zA-Z0-9À-ɏ_-]+)/g);

/** A menção é a minha? Compara com o @PrimeiroNome, sem diferenciar maiúsculas e acentos. */
export const ehMinhaMencao = (mencao: string, meuNome?: string | null) => {
  if (!meuNome) return false;
  const limpar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return limpar(mencao.slice(1)) === limpar(apelidoDeMencao(meuNome));
};

/** O texto me menciona? */
export const mencionaMim = (texto: string | null | undefined, meuNome?: string | null) =>
  Boolean(texto) && separarMencoes(texto!).some((parte, i) => i % 2 === 1 && ehMinhaMencao(parte, meuNome));

/** Como o site escreve a menção: @PrimeiroNome. */
export const apelidoDeMencao = (nome: string) =>
  nome.trim().split(/\s+/)[0]?.replace(/[^a-zA-Z0-9À-ɏ_-]/g, '') || 'usuario';
