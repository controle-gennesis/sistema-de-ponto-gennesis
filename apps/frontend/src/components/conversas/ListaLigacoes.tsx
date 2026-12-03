'use client';

import React from 'react';
import { clsx } from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing, Video } from 'lucide-react';
import api from '@/lib/api';
import { textMatchesSearch } from '@/lib/normalizeSearchText';
import { CadastroListEmpty } from '@/components/ui/CadastroListSummary';

type Ligacao = {
  id: string;
  chatId: string;
  /** Conversa onde a ligação foi feita (nas de grupo, o próprio grupo). */
  origemChatId?: string;
  createdAt: string;
  mode?: 'direct' | 'group';
  type?: 'voice' | 'video';
  participants?: string[];
  status?: 'answered' | 'missed' | 'rejected' | 'cancelled';
};

export type ConversaDaLigacao = {
  nome: string;
  avatar: React.ReactNode;
  /** Só nas conversas diretas: liga de volta. */
  ligar?: (video: boolean) => void;
};

function situacao(l: Ligacao, userId: string) {
  const emVideo = l.type === 'video';
  const atendida = l.status === 'answered';
  if (l.mode === 'group') {
    return {
      texto: atendida ? 'Ligação em grupo' : 'Ligação não atendida',
      perdida: !atendida,
      Icone: atendida ? (emVideo ? Video : Phone) : PhoneMissed,
    };
  }
  // Nas diretas, o primeiro participante é quem ligou.
  const eu = l.participants?.[0] === userId;
  if (atendida) {
    return {
      texto: eu ? 'Ligação efetuada' : 'Ligação recebida',
      perdida: false,
      Icone: eu ? PhoneOutgoing : PhoneIncoming,
    };
  }
  if (eu) {
    return {
      texto: l.status === 'rejected' ? 'Ligação recusada' : 'Sem resposta',
      perdida: false,
      Icone: PhoneOutgoing,
    };
  }
  return { texto: 'Ligação perdida', perdida: true, Icone: PhoneMissed };
}

export function ListaLigacoes({
  userId,
  busca,
  resolver,
  onAbrir,
  formatarData,
}: {
  userId: string;
  busca: string;
  resolver: (chatId: string) => ConversaDaLigacao | null;
  onAbrir: (chatId: string) => void;
  formatarData: (iso: string) => string;
}) {
  const { data = [], isLoading, isError } = useQuery({
    queryKey: ['call-history'],
    queryFn: async () => {
      const res = await api.get('/call-history');
      return (res.data?.data ?? []) as Ligacao[];
    },
    refetchInterval: 15_000,
  });

  // Ligações seguidas iguais, no mesmo dia, viram uma linha só com a contagem.
  const linhas: { ligacao: Ligacao; vezes: number; conversa: ConversaDaLigacao; chatId: string; chave: string }[] = [];
  for (const ligacao of data) {
    const chatId = ligacao.origemChatId || ligacao.chatId;
    const conversa = resolver(chatId);
    if (!conversa) continue;
    const chave = [chatId, situacao(ligacao, userId).texto, ligacao.type, new Date(ligacao.createdAt).toDateString()].join('|');
    const anterior = linhas[linhas.length - 1];
    if (anterior?.chave === chave) anterior.vezes += 1;
    else linhas.push({ ligacao, vezes: 1, conversa, chatId, chave });
  }
  const visiveis = busca.trim() ? linhas.filter((l) => textMatchesSearch(l.conversa.nome, busca)) : linhas;

  if (isLoading) {
    return <p className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">Carregando...</p>;
  }
  if (isError) {
    return (
      <p className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
        Não foi possível carregar as ligações.
      </p>
    );
  }
  if (!visiveis.length) {
    return <CadastroListEmpty icon={Phone} title={busca.trim() ? 'Nenhuma ligação encontrada.' : 'Nenhuma ligação ainda.'} />;
  }

  return (
    <>
      <p className="px-4 pb-1 pt-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Recentes</p>
      {visiveis.map(({ ligacao, vezes, conversa, chatId }) => {
        const { texto, perdida, Icone } = situacao(ligacao, userId);
        const video = ligacao.type === 'video';
        return (
          <div key={ligacao.id} className="group relative flex items-center hover:bg-gray-50 dark:hover:bg-gray-800">
            <button
              type="button"
              onClick={() => onAbrir(chatId)}
              className={clsx(
                'flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-4 text-left outline-none',
                // No celular o botão fica sempre à mostra, ao lado da hora.
                conversa.ligar && 'max-md:pr-14'
              )}
            >
              {conversa.avatar}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-gray-900 dark:text-gray-100">{conversa.nome}</span>
                  <span
                    className={clsx(
                      'shrink-0 text-xs text-gray-500 dark:text-gray-400',
                      conversa.ligar && 'md:group-focus-within:invisible md:group-hover:invisible'
                    )}
                  >
                    {formatarData(ligacao.createdAt)}
                  </span>
                </span>
                <span
                  className={clsx(
                    'mt-0.5 flex items-center gap-1.5 text-xs',
                    perdida ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'
                  )}
                >
                  <Icone size={14} className="shrink-0" aria-hidden />
                  <span className="truncate">
                    {texto}
                    {video ? ' · vídeo' : ''}
                    {vezes > 1 ? ` (${vezes})` : ''}
                  </span>
                </span>
              </span>
            </button>
            {conversa.ligar && (
              <button
                type="button"
                onClick={() => conversa.ligar?.(video)}
                className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-gray-500 opacity-0 transition-opacity hover:bg-gray-200 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100 dark:text-gray-400 dark:hover:bg-gray-700"
                title={video ? 'Ligar por vídeo' : 'Ligar'}
                aria-label={`${video ? 'Ligar por vídeo' : 'Ligar'} para ${conversa.nome}`}
              >
                {video ? <Video size={18} /> : <Phone size={18} />}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
