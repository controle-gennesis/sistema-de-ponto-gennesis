'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, CheckCheck } from 'lucide-react';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';

type Pessoa = { id: string; name: string; profilePhotoUrl?: string | null };
type Leituras = { read: { user: Pessoa; readAt: string }[]; unread: Pessoa[] };

const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** "Dados da mensagem": quem leu e quem ainda não leu. */
export function DadosMensagemModal({
  messageId,
  onClose,
  renderAvatar,
}: {
  messageId: string | null;
  onClose: () => void;
  renderAvatar: (pessoa: Pessoa) => React.ReactNode;
}) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['message-reads', messageId],
    queryFn: async () => {
      const res = await api.get(`/chats/direct/messages/${messageId}/reads`);
      return res.data?.data as Leituras;
    },
    enabled: Boolean(messageId),
    staleTime: 0,
    refetchInterval: 8_000,
  });

  const titulo = 'mb-1 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100';
  const linha = (pessoa: Pessoa, detalhe?: string) => (
    <div key={pessoa.id} className="flex items-center gap-3 py-2">
      {renderAvatar(pessoa)}
      <span className="min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-gray-100">{pessoa.name}</span>
      {detalhe && <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{detalhe}</span>}
    </div>
  );

  return (
    <Modal isOpen={Boolean(messageId)} onClose={onClose} title="Dados da mensagem" size="sm" elevated>
      {isLoading ? (
        <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Carregando...</p>
      ) : isError || !data ? (
        <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Não foi possível carregar.</p>
      ) : (
        <div className="max-h-[55vh] overflow-y-auto">
          <p className={titulo}>
            <CheckCheck size={16} className="text-sky-500" aria-hidden />
            Lida por
          </p>
          {data.read.length ? (
            data.read.map((l) => linha(l.user, quando(l.readAt)))
          ) : (
            <p className="py-2 text-sm text-gray-500 dark:text-gray-400">Ninguém ainda.</p>
          )}
          {data.unread.length > 0 && (
            <>
              <p className={`${titulo} mt-4`}>
                <Check size={16} className="text-gray-400" aria-hidden />
                Ainda não leu
              </p>
              {data.unread.map((p) => linha(p))}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
