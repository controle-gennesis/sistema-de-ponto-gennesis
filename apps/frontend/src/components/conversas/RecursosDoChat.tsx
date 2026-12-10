'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { CalendarClock, Loader2, Search, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Modal } from '@/components/ui/Modal';
import { TarefaModal } from '@/components/kanban/TarefaModal';
import { createPlannerTask, fetchPlannerTaskLists, LISTA_ATRIBUIDAS } from '@/lib/plannerTasks';
import { recursosApi, usePreferenciasDoChat, type Reacao } from '@/lib/chatRecursos';

const mensagemDoErro = (e: unknown, padrao: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || padrao;

const opcao =
  'flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2.5 text-left text-sm font-medium text-gray-800 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-800';
const campo =
  'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100';
const primario = 'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';

const quandoTexto = (iso: string | Date) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Valor de `datetime-local` no fuso de quem está usando. */
const paraCampo = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

const amanhaAs8 = (dias = 1) => {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  d.setHours(8, 0, 0, 0);
  return d;
};

/** Emojis embaixo do balão, com a contagem; um toque no meu tira. */
export function ReacoesDaMensagem({
  reacoes = [],
  meuId,
  onReagir,
}: {
  reacoes?: Reacao[];
  meuId?: string;
  onReagir: (emoji: string | null) => void;
}) {
  if (!reacoes.length) return null;
  const grupos = new Map<string, Reacao[]>();
  reacoes.forEach((r) => grupos.set(r.emoji, [...(grupos.get(r.emoji) ?? []), r]));
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {[...grupos].map(([emoji, quem]) => {
        const minha = quem.some((r) => r.userId === meuId);
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onReagir(minha ? null : emoji)}
            title={quem.map((r) => (r.userId === meuId ? 'Você' : r.user?.name)).join(', ')}
            className={clsx(
              'inline-flex items-center gap-1 rounded-full border bg-white px-2 py-0.5 text-sm leading-none shadow-sm dark:bg-gray-800',
              minha ? 'border-red-400' : 'border-gray-200 dark:border-gray-700',
            )}
          >
            {emoji}
            {quem.length > 1 && <span className="text-xs text-gray-600 dark:text-gray-300">{quem.length}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SilenciarModal({ chatId, onClose }: { chatId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const silenciar = async (minutos?: number) => {
    try {
      await recursosApi.silenciar(chatId, true, minutos);
      void queryClient.invalidateQueries({ queryKey: ['directChats'] });
      toast.success('Conversa silenciada');
      onClose();
    } catch (e) {
      toast.error(mensagemDoErro(e, 'Não foi possível silenciar'));
    }
  };
  return (
    <Modal isOpen onClose={onClose} title="Silenciar conversa" size="sm">
      <div className="space-y-2">
        <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
          Você continua recebendo as mensagens, só não é avisado delas.
        </p>
        <button type="button" className={opcao} onClick={() => void silenciar(8 * 60)}>Por 8 horas</button>
        <button type="button" className={opcao} onClick={() => void silenciar(7 * 24 * 60)}>Por 1 semana</button>
        <button type="button" className={opcao} onClick={() => void silenciar()}>Até eu reativar</button>
      </div>
    </Modal>
  );
}

export function LembrarModal({ messageId, onClose }: { messageId: string; onClose: () => void }) {
  const [quando, setQuando] = useState(paraCampo(amanhaAs8()));
  const lembrar = async (data: Date) => {
    try {
      await recursosApi.lembrar(messageId, data.toISOString());
      toast.success(`Vou te lembrar em ${quandoTexto(data)}`);
      onClose();
    } catch (e) {
      toast.error(mensagemDoErro(e, 'Não foi possível criar o lembrete'));
    }
  };
  const atalhos: [string, Date][] = [
    ['Em 1 hora', new Date(Date.now() + 3_600_000)],
    ['Amanhã às 8h', amanhaAs8()],
    ['Daqui a uma semana', amanhaAs8(7)],
  ];
  return (
    <Modal isOpen onClose={onClose} title="Lembrar depois" size="sm">
      <div className="space-y-2">
        {atalhos.map(([rotulo, data]) => (
          <button key={rotulo} type="button" className={opcao} onClick={() => void lembrar(data)}>
            {rotulo}
            <span className="text-xs text-gray-500">{quandoTexto(data)}</span>
          </button>
        ))}
        <div className="flex gap-2 pt-2">
          <input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} className={campo} />
          <button type="button" disabled={!quando} className={primario} onClick={() => void lembrar(new Date(quando))}>
            Lembrar
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function AgendarModal({
  chatId,
  topicId,
  textoInicial,
  onClose,
  onAgendada,
}: {
  chatId: string;
  topicId?: string | null;
  textoInicial: string;
  onClose: () => void;
  onAgendada: () => void;
}) {
  const [texto, setTexto] = useState(textoInicial);
  const [quando, setQuando] = useState(paraCampo(amanhaAs8()));
  const { data: agendadas = [], refetch } = useQuery({
    queryKey: ['chatScheduled', chatId],
    queryFn: () => recursosApi.agendadas(chatId),
  });
  const agendar = useMutation({
    mutationFn: () => recursosApi.agendar(chatId, texto.trim(), new Date(quando).toISOString(), topicId),
    onSuccess: () => {
      toast.success(`Mensagem agendada para ${quandoTexto(new Date(quando))}`);
      void refetch();
      setTexto('');
      onAgendada();
    },
    onError: (e) => toast.error(mensagemDoErro(e, 'Não foi possível agendar')),
  });
  return (
    <Modal isOpen onClose={onClose} title="Agendar mensagem" size="md">
      <div className="space-y-3">
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="Mensagem"
          className={campo}
        />
        <div className="flex gap-2">
          <input type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} className={campo} />
          <button
            type="button"
            disabled={!texto.trim() || !quando || agendar.isPending}
            className={primario}
            onClick={() => agendar.mutate()}
          >
            Agendar
          </button>
        </div>
        {agendadas.length > 0 && (
          <div className="space-y-2 border-t border-gray-200 pt-3 dark:border-gray-700">
            <p className="text-xs font-bold uppercase text-gray-500">Agendadas nesta conversa</p>
            {agendadas.map((a) => (
              <div key={a.id} className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                <CalendarClock size={16} className="mt-0.5 shrink-0 text-gray-400" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 [overflow-wrap:anywhere]">{a.content}</p>
                  <p className={clsx('text-xs', a.error ? 'text-red-600' : 'text-gray-500')}>
                    {a.error ? `Não enviada: ${a.error}` : quandoTexto(a.sendAt)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Cancelar agendamento"
                  className="rounded p-1 text-gray-400 hover:text-red-600"
                  onClick={() => void recursosApi.cancelarAgendada(a.id).then(() => refetch())}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function ComunicadoModal({ onClose, onEnviar }: { onClose: () => void; onEnviar: (texto: string) => void }) {
  const [texto, setTexto] = useState('');
  return (
    <Modal isOpen onClose={onClose} title="Novo comunicado" size="md">
      <div className="space-y-3">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Cada pessoa vê o botão "Li e estou ciente" e você acompanha quem ainda não confirmou.
        </p>
        <textarea autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} rows={5} maxLength={2000} className={campo} />
        <div className="flex justify-end">
          <button type="button" disabled={!texto.trim()} className={primario} onClick={() => onEnviar(texto.trim())}>
            Enviar comunicado
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function EncaminharModal({
  messageId,
  conversas,
  onClose,
}: {
  messageId: string;
  conversas: { id: string; nome: string }[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [busca, setBusca] = useState('');
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const visiveis = conversas.filter((c) => c.nome.toLowerCase().includes(busca.trim().toLowerCase()));
  const encaminhar = async () => {
    setEnviando(true);
    try {
      for (const chatId of marcadas) await recursosApi.encaminhar(messageId, chatId);
      void queryClient.invalidateQueries({ queryKey: ['directChats'] });
      marcadas.forEach((id) => void queryClient.invalidateQueries({ queryKey: ['directChat', id] }));
      toast.success('Mensagem encaminhada');
      onClose();
    } catch (e) {
      toast.error(mensagemDoErro(e, 'Não foi possível encaminhar'));
      setEnviando(false);
    }
  };
  return (
    <Modal isOpen onClose={onClose} title="Encaminhar para" size="sm">
      <div className="space-y-3">
        <label className="relative block">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" className={clsx(campo, 'pl-9')} />
        </label>
        <div className="max-h-[45vh] overflow-y-auto">
          {visiveis.map((c) => (
            <label key={c.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-800">
              <input
                type="checkbox"
                className="accent-red-600"
                checked={marcadas.includes(c.id)}
                onChange={() =>
                  setMarcadas((m) => (m.includes(c.id) ? m.filter((i) => i !== c.id) : [...m, c.id].slice(0, 5)))
                }
              />
              <span className="truncate">{c.nome}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs text-gray-500">Até 5 conversas</span>
          <button type="button" disabled={!marcadas.length || enviando} className={primario} onClick={() => void encaminhar()}>
            Encaminhar
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Mensagem virando tarefa: abre o mesmo formulário das Tarefas, já preenchido. */
export function TarefaDaMensagem({
  conteudo,
  autor,
  conversa,
  data,
  onClose,
}: {
  conteudo: string;
  autor: string;
  conversa: string;
  data: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: lists, isError } = useQuery({ queryKey: ['plannerTaskLists'], queryFn: fetchPlannerTaskLists });
  const criar = useMutation({
    mutationFn: createPlannerTask,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['plannerTasks'] });
      toast.success('Tarefa criada');
      onClose();
    },
    onError: (e) => toast.error(mensagemDoErro(e, 'Não foi possível criar a tarefa')),
  });
  useEffect(() => {
    if (isError) {
      toast.error('Não foi possível abrir suas listas de tarefas');
      onClose();
    }
  }, [isError, onClose]);
  const lista = lists?.find((l) => l.id !== LISTA_ATRIBUIDAS);
  if (!lists) return null;

  const texto = conteudo === '(anexo)' ? '' : conteudo.trim();
  return (
    <TarefaModal
      task={null}
      listId={lista?.id ?? ''}
      lists={lists}
      busy={criar.isPending}
      tituloInicial={texto.split('\n')[0].slice(0, 120) || 'Tarefa da conversa'}
      notasIniciais={`${texto}\n\nMensagem de ${autor} em "${conversa}", ${quandoTexto(data)}.`.trim()}
      onClose={onClose}
      onSave={(dados) => criar.mutate({ ...dados, listId: dados.listId || undefined })}
      onToggle={() => {}}
      onDelete={() => {}}
    />
  );
}

const LINK = /https?:\/\/[^\s<>"']+/i;

/** Título e imagem do primeiro link da mensagem. */
export function PreviaDeLink({ texto }: { texto: string }) {
  const url = LINK.exec(texto)?.[0].replace(/[.,;:!?)\]]+$/, '');
  const { data } = useQuery({
    queryKey: ['linkPreview', url],
    queryFn: () => recursosApi.previa(url!),
    enabled: !!url,
    staleTime: Infinity,
    retry: false,
  });
  if (!data) return null;
  return (
    <a
      href={data.url}
      target="_blank"
      rel="noreferrer noopener"
      className="mb-1 block w-full max-w-[320px] overflow-hidden rounded-lg bg-black/[0.06] hover:opacity-90 dark:bg-black/25"
    >
      {data.image && (
        <img
          src={data.image}
          alt=""
          referrerPolicy="no-referrer"
          className="h-36 w-full object-cover"
          onError={(e) => (e.currentTarget.style.display = 'none')}
        />
      )}
      <span className="block px-2.5 py-2">
        <span className="line-clamp-2 block text-sm font-semibold leading-snug">{data.title}</span>
        {data.description && <span className="line-clamp-2 block text-xs opacity-70">{data.description}</span>}
        <span className="block truncate text-[11px] opacity-60">{data.site}</span>
      </span>
    </a>
  );
}


/** Busca em todas as conversas, abaixo das conversas que batem pelo nome. */
export function ResultadosDaBusca({
  termo,
  nomeDaConversa,
  onAbrir,
}: {
  termo: string;
  nomeDaConversa: (chatId: string) => string;
  onAbrir: (chatId: string) => void;
}) {
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => setQ(termo.trim()), 350);
    return () => window.clearTimeout(t);
  }, [termo]);
  const { data = [], isFetching } = useQuery({
    queryKey: ['chatSearch', q],
    queryFn: () => recursosApi.buscar(q),
    enabled: q.length >= 2,
  });
  if (q.length < 2) return null;
  return (
    <div>
      <p className="px-4 pb-1 pt-3 text-xs font-bold uppercase text-gray-500">Mensagens</p>
      {!data.length && (
        <p className="px-4 py-2 text-xs text-gray-500">{isFetching ? 'Procurando…' : 'Nenhuma mensagem encontrada'}</p>
      )}
      {data.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => onAbrir(r.chatId)}
          className="block w-full border-b border-gray-100 px-4 py-2 text-left hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800"
        >
          <span className="flex justify-between gap-2">
            <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{nomeDaConversa(r.chatId)}</span>
            <span className="shrink-0 text-xs text-gray-400">{new Date(r.createdAt).toLocaleDateString('pt-BR')}</span>
          </span>
          <span className="line-clamp-2 text-xs text-gray-500 dark:text-gray-400">
            {r.sender?.name?.split(' ')[0]}:{' '}
            {r.content === '(anexo)' || r.content === '📎' ? `📎 ${r.attachments[0]?.fileName ?? 'Anexo'}` : r.content}
          </span>
        </button>
      ))}
    </div>
  );
}
