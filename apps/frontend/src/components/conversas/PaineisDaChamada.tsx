'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { Check, ChevronDown, ChevronUp, Hand, Link2, Lock, MoreVertical, Search, Send, Unlock, UserPlus, UserX, VolumeX, X } from 'lucide-react';
import { FotoPessoa } from '@/components/conversas/FotoPessoa';
import { BolinhaDeVoz } from '@/components/conversas/ParticipanteDaChamada';

/** Caixa lateral da chamada: título, X para fechar, conteúdo que rola e rodapé. */
export function PainelDaChamada({
  titulo,
  onFechar,
  rodape,
  children,
}: {
  titulo: string;
  onFechar: () => void;
  rodape?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className="absolute bottom-[6.5rem] right-4 top-16 z-30 flex w-[min(92vw,360px)] flex-col overflow-hidden rounded-2xl bg-[#1f2022] text-white shadow-2xl">
      <header className="flex shrink-0 items-center justify-between gap-2 py-3 pl-4 pr-2">
        <h2 className="truncate text-base font-semibold">{titulo}</h2>
        <button
          type="button"
          onClick={onFechar}
          className="flex size-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white"
          aria-label="Fechar painel"
        >
          <X size={18} />
        </button>
      </header>
      {children}
      {rodape ? <div className="shrink-0 border-t border-white/10 p-2">{rodape}</div> : null}
    </aside>
  );
}

export type MensagemDaChamada = {
  id: string;
  content?: string;
  senderId?: string;
  createdAt?: string;
  isSystem?: boolean;
  sender?: { name?: string | null } | null;
};

/** Avisos de ligação (CALL_STARTED, CALL_LOG) e do sistema não são conversa. */
export const ehConversa = (m: MensagemDaChamada) =>
  !!m.content?.trim() && !m.isSystem && !/^CALL_[A-Z]+:/.test(m.content);

export function ConversaDaChamada({
  mensagens,
  euId,
  texto,
  onTexto,
  enviando,
  onEnviar,
  onFechar,
}: {
  mensagens: MensagemDaChamada[];
  euId?: string;
  texto: string;
  onTexto: (v: string) => void;
  enviando: boolean;
  onEnviar: () => void;
  onFechar: () => void;
}) {
  const fim = useRef<HTMLDivElement>(null);
  const ultima = mensagens[mensagens.length - 1]?.id;
  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' });
  }, [ultima]);

  return (
    <PainelDaChamada titulo="Mensagens da chamada" onFechar={onFechar}>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden px-3 pb-3">
        {mensagens.length === 0 ? (
          <p className="px-4 pt-8 text-center text-sm text-white/50">Nenhuma mensagem ainda.</p>
        ) : (
          mensagens.map((m, i) => {
            const minha = m.senderId === euId;
            const mesmoAutor = mensagens[i - 1]?.senderId === m.senderId;
            return (
              <div key={m.id} className={clsx('flex flex-col', minha ? 'items-end' : 'items-start')}>
                {!minha && !mesmoAutor && (
                  <span className="mb-1 max-w-full truncate px-1 text-xs text-white/55">{m.sender?.name || 'Contato'}</span>
                )}
                <div
                  className={clsx(
                    'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm [overflow-wrap:anywhere]',
                    minha ? 'rounded-br-md bg-red-600' : 'rounded-bl-md bg-white/10'
                  )}
                >
                  {m.content}
                  {m.createdAt ? (
                    <span className="ml-2 align-bottom text-[10px] text-white/60">
                      {new Date(m.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
        <div ref={fim} />
      </div>
      <form
        className="flex shrink-0 items-center gap-2 border-t border-white/10 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim() && !enviando) onEnviar();
        }}
      >
        <input
          value={texto}
          onChange={(e) => onTexto(e.target.value)}
          placeholder="Digite uma mensagem"
          className="h-10 min-w-0 flex-1 rounded-full bg-white/10 px-4 text-sm text-white outline-none placeholder:text-white/45 focus:bg-white/15"
        />
        <button
          type="submit"
          disabled={!texto.trim() || enviando}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-600 hover:bg-red-700 disabled:opacity-40"
          aria-label="Enviar mensagem"
        >
          <Send size={17} />
        </button>
      </form>
    </PainelDaChamada>
  );
}

export type PessoaDaChamada = {
  id: string;
  nome: string;
  foto?: string | null;
  stream?: MediaStream | null;
  micMuted?: boolean;
  mao?: boolean;
  organizador?: boolean;
  eu?: boolean;
};

const linha = 'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-white/10';
const tituloDeSecao = 'px-1 pb-2 text-[11px] font-semibold uppercase tracking-wide text-white/50';

/** Cartão com cabeçalho que abre e fecha a lista, como no Meet. */
function Grupo({ titulo, total, children }: { titulo: string; total: number; children: ReactNode }) {
  const [aberto, setAberto] = useState(true);
  return (
    <div className="mb-4 rounded-xl border border-white/15">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className={clsx(
          'flex w-full items-center gap-3 rounded-t-xl bg-white/[0.04] px-4 py-3 text-left text-sm font-semibold hover:bg-white/[0.07]',
          aberto ? 'border-b border-white/15' : 'rounded-b-xl'
        )}
      >
        <span className="flex-1">{titulo}</span>
        <span>{total}</span>
        {aberto ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {aberto ? <div className="py-1">{children}</div> : null}
    </div>
  );
}

/** Três pontinhos de uma pessoa, com o que o organizador pode fazer. */
function MenuDaPessoa({ nome, onSilenciar, onRemover }: { nome: string; onSilenciar?: () => void; onRemover: () => void }) {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('pointerdown', fora);
    return () => document.removeEventListener('pointerdown', fora);
  }, [aberto]);

  const item = 'flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-white/10';
  return (
    <div ref={raiz} className="relative">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex size-8 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
        aria-label={`Opções de ${nome}`}
        aria-expanded={aberto}
      >
        <MoreVertical size={17} />
      </button>
      {aberto ? (
        <div className="absolute right-0 top-9 z-10 w-44 overflow-hidden rounded-xl bg-[#2b2d2f] py-1 shadow-2xl">
          {onSilenciar && (
            <button
              type="button"
              className={item}
              onClick={() => {
                setAberto(false);
                onSilenciar();
              }}
            >
              <VolumeX size={16} /> Silenciar
            </button>
          )}
          <button
            type="button"
            className={item}
            onClick={() => {
              setAberto(false);
              onRemover();
            }}
          >
            <UserX size={16} /> Remover
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function ParticipantesDaChamada({
  pessoas,
  souAnfitriao,
  pendentes,
  trancada,
  onFechar,
  onAdicionar,
  onCopiarLink,
  onTrancar,
  onAprovar,
  onSilenciar,
  onRemover,
}: {
  pessoas: PessoaDaChamada[];
  souAnfitriao: boolean;
  pendentes: Array<{ id: string; nome: string; foto?: string | null }>;
  trancada: boolean;
  onFechar: () => void;
  onAdicionar?: () => void;
  onCopiarLink?: () => void;
  onTrancar: () => void;
  onAprovar: (id: string) => void;
  onSilenciar: (id: string) => void;
  onRemover: (id: string) => void;
}) {
  const [busca, setBusca] = useState('');
  const termo = busca.trim().toLowerCase();
  const filtradas = pessoas.filter((p) => p.nome.toLowerCase().includes(termo));

  return (
    <PainelDaChamada
      titulo="Pessoas"
      onFechar={onFechar}
      rodape={
        onCopiarLink || souAnfitriao ? (
          <>
            {onCopiarLink && (
              <button type="button" onClick={onCopiarLink} className={linha}>
                <Link2 size={18} /> Copiar link da chamada
              </button>
            )}
            {souAnfitriao && (
              <button type="button" onClick={onTrancar} className={linha}>
                {trancada ? <Unlock size={18} /> : <Lock size={18} />}
                {trancada ? 'Liberar novas entradas' : 'Bloquear novas entradas'}
              </button>
            )}
          </>
        ) : undefined
      }
    >
      <div className="flex shrink-0 gap-2 px-3 pb-4">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-lg border border-white/35 px-3 focus-within:border-[#a8c7fa]">
          <Search size={18} className="text-white/70" aria-hidden />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Pesquisar pessoas"
            className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/55"
          />
        </label>
        {onAdicionar && (
          <button
            type="button"
            onClick={onAdicionar}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white shadow-sm transition-colors hover:bg-red-700"
            aria-label="Adicionar pessoas"
            title="Adicionar pessoas"
          >
            <UserPlus size={18} />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3">
        {pendentes.length > 0 && (
          <>
            <p className={tituloDeSecao}>Aguardando para participar</p>
            <Grupo titulo="Aguardando permissão" total={pendentes.length}>
              {pendentes.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-4 py-2">
                  <FotoPessoa foto={p.foto} className="h-8 w-8" />
                  <span className="min-w-0 flex-1 truncate text-sm">{p.nome}</span>
                  <button
                    type="button"
                    onClick={() => onAprovar(p.id)}
                    className="rounded-full px-3 py-1.5 text-sm font-semibold text-[#a8c7fa] hover:bg-white/10"
                  >
                    Permitir
                  </button>
                </div>
              ))}
            </Grupo>
          </>
        )}
        <p className={tituloDeSecao}>Na chamada</p>
        <Grupo titulo="Participantes" total={pessoas.length}>
          {filtradas.length === 0 ? <p className="px-4 py-3 text-sm text-white/50">Ninguém com esse nome.</p> : null}
          {filtradas.map((p) => (
            <div key={p.id} className={clsx('flex items-center gap-3 py-2 pl-4', souAnfitriao && pessoas.length > 1 ? 'pr-2' : 'pr-4')}>
              <FotoPessoa foto={p.foto} className="h-9 w-9" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">
                  {p.nome}
                  {p.eu ? ' (Você)' : ''}
                </p>
                {p.organizador ? <p className="truncate text-xs text-white/50">Organizador da chamada</p> : null}
              </div>
              {p.mao ? <Hand size={17} className="shrink-0 text-[#81c995]" aria-label="Mão levantada" /> : null}
              <BolinhaDeVoz stream={p.stream} mudo={p.micMuted} />
              {souAnfitriao && !p.eu ? (
                <MenuDaPessoa
                  nome={p.nome}
                  onSilenciar={p.micMuted ? undefined : () => onSilenciar(p.id)}
                  onRemover={() => onRemover(p.id)}
                />
              ) : souAnfitriao && pessoas.length > 1 ? (
                // O organizador vê os três pontinhos nos outros: na linha dele fica o lugar vazio, para alinhar.
                <span className="size-8 shrink-0" aria-hidden />
              ) : null}
            </div>
          ))}
        </Grupo>
      </div>
    </PainelDaChamada>
  );
}

export function AdicionarNaChamada({
  pessoas,
  carregando,
  onFechar,
  onConvidar,
}: {
  pessoas: Array<{ id: string; nome: string; foto?: string | null }>;
  carregando: boolean;
  onFechar: () => void;
  onConvidar: (ids: string[]) => void;
}) {
  const [busca, setBusca] = useState('');
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const lista = pessoas.filter((p) => p.nome.toLowerCase().includes(busca.trim().toLowerCase()));

  return (
    <PainelDaChamada
      titulo="Adicionar pessoas"
      onFechar={onFechar}
      rodape={
        <button
          type="button"
          disabled={marcadas.length === 0}
          onClick={() => onConvidar(marcadas)}
          className="w-full rounded-lg bg-red-600 py-2.5 text-sm font-semibold hover:bg-red-700 disabled:opacity-40"
        >
          {marcadas.length > 0 ? `Convidar (${marcadas.length})` : 'Convidar'}
        </button>
      }
    >
      <label className="mx-3 mb-2 flex h-10 shrink-0 items-center gap-2 rounded-full bg-white/10 px-4">
        <Search size={16} className="text-white/50" aria-hidden />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar pessoa"
          className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/45"
        />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2">
        {lista.length === 0 ? (
          <p className="px-4 pt-6 text-center text-sm text-white/50">
            {carregando ? 'Carregando pessoas…' : 'Ninguém para adicionar.'}
          </p>
        ) : (
          lista.map((p) => {
            const marcada = marcadas.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={marcada}
                onClick={() => setMarcadas((atuais) => (marcada ? atuais.filter((i) => i !== p.id) : [...atuais, p.id]))}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-white/5"
              >
                <FotoPessoa foto={p.foto} className="h-10 w-10" />
                <span className="min-w-0 flex-1 truncate text-sm">{p.nome}</span>
                <span
                  className={clsx(
                    'flex size-5 shrink-0 items-center justify-center rounded-full border',
                    marcada ? 'border-red-600 bg-red-600' : 'border-white/30'
                  )}
                >
                  {marcada ? <Check size={13} /> : null}
                </span>
              </button>
            );
          })
        )}
      </div>
    </PainelDaChamada>
  );
}
