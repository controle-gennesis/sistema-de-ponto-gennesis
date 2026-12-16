'use client';

import { useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { clsx } from 'clsx';
import { AlignLeft, Check, Megaphone, MapPin } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { FotoPessoa } from '@/components/conversas/FotoPessoa';
import { PRESENCAS, type ChatExtra, type RespostaDaMensagem } from './chatExtras';
import { CartaoReferencia } from './ReferenciaExtra';

const MapaLocal = dynamic(() => import('./MapaLocal'), { ssr: false });

type Props = {
  extra: ChatExtra;
  respostas: RespostaDaMensagem[];
  meuId?: string;
  /** Foto da pessoa do cartão de contato. */
  foto?: string | null;
  onResponder: (valores: string[]) => void;
  onConversar: (userId: string) => void;
  isOwn: boolean;
  /** Hora e tiques, que no contato e na localização ficam dentro do bloco. */
  meta?: ReactNode;
  /** Quem está na conversa, para o comunicado mostrar quem falta confirmar. */
  membros?: { id: string; name: string }[];
  /** Quem escreveu o comunicado (não precisa confirmar). */
  autorId?: string;
};

const rodape =
  'w-full border-t border-black/10 pt-2 text-center text-sm font-semibold focus:outline-none focus-visible:underline dark:border-white/20';
/** Botão de rodapé do cartão: de ponta a ponta no fim do balão, com divisória e hover como o Salvar do anexo. */
const rodapeFundo =
  'w-full border-t border-black/10 py-2.5 text-center text-sm font-semibold transition-colors hover:bg-black/[0.05] focus:outline-none dark:border-white/20 dark:hover:bg-black/20 disabled:cursor-default disabled:hover:bg-transparent';
/** Mesmo bloco, sem o fundo mais escuro (enquete). */
const blocoSemFundo = 'rounded-[9px] p-2.5';
const bloco = 'rounded-[9px] bg-black/[0.05] p-2.5 dark:bg-black/20';
const selo = 'flex shrink-0 items-center justify-center bg-white/75 dark:bg-white/10';
const horaNoBloco = 'absolute bottom-1 right-2 inline-flex items-center gap-1 text-[11px] leading-none';

/** Cor de destaque do tema nas próprias; vermelho nas recebidas. */
const destaque = {
  texto: {
    minha: 'text-[color:var(--chat-destaque,#dc2626)] dark:text-[color:var(--chat-destaque-escuro,#fca5a5)]',
    deles: 'text-red-600 dark:text-red-400',
  },
  cheio: {
    minha: 'border-transparent bg-[var(--chat-destaque,#dc2626)] text-white dark:bg-[var(--chat-destaque-escuro,#fca5a5)] dark:text-gray-900',
    deles: 'border-transparent bg-red-600 text-white dark:bg-red-500',
  },
};

const quandoEhOEvento = (iso: string) => {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
  return `${dia} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
};

/** Quem votou ou respondeu, numa janela. */
function Quem({
  titulo,
  aberta,
  onFechar,
  grupos,
  respostas,
}: {
  titulo: string;
  aberta: boolean;
  onFechar: () => void;
  grupos: readonly (readonly [string, string])[];
  respostas: RespostaDaMensagem[];
}) {
  return (
    <Modal isOpen={aberta} onClose={onFechar} title={titulo} size="sm">
      <div className="divide-y divide-gray-200 dark:divide-gray-700">
        {grupos.map(([valor, rotulo]) => {
          const gente = respostas.filter((r) => r.value === valor);
          return (
            <div key={valor} className="py-3 first:pt-0 last:pb-0">
              <p className="flex justify-between gap-3 text-sm font-semibold text-gray-900 dark:text-gray-100">
                <span className="[overflow-wrap:anywhere]">{rotulo}</span>
                <span className="tabular-nums text-gray-500 dark:text-gray-400">{gente.length}</span>
              </p>
              {gente.map((r) => {
                return (
                  <div key={r.userId} className="mt-2.5 flex items-center gap-3">
                    <FotoPessoa foto={r.user.profilePhotoUrl} className="h-9 w-9" />
                    <span className="min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-gray-100">{r.user.name}</span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function Caixa({ children, className }: { children: ReactNode; className?: string }) {
  return (
    // Cliques no cartão não acionam o balão.
    <div
      className={clsx('w-[min(280px,70vw)] text-sm', className)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
}

/** Enquete, contato, evento ou localização dentro do balão. */
export function CartaoExtra({
  extra,
  respostas,
  meuId,
  foto,
  onResponder,
  onConversar,
  isOwn,
  meta,
  membros = [],
  autorId,
}: Props) {
  const [verQuem, setVerQuem] = useState(false);
  const de = isOwn ? 'minha' : 'deles';
  const minhas = respostas.filter((r) => r.userId === meuId).map((r) => r.value);

  if (extra.type === 'orcamento' || extra.type === 'ficha') {
    return <CartaoReferencia extra={extra} isOwn={isOwn} meta={meta} />;
  }

  if (extra.type === 'poll') {
    const pessoas = new Set(respostas.map((r) => r.userId)).size;
    const votar = (id: string) => {
      const tinha = minhas.includes(id);
      if (extra.multiple) onResponder(tinha ? minhas.filter((v) => v !== id) : [...minhas, id]);
      else onResponder(tinha ? [] : [id]);
    };
    return (
      <Caixa className="space-y-[3px]">
        <div className={clsx(blocoSemFundo, 'space-y-0.5 !pb-1')}>
          <p className="text-[15px] font-bold leading-snug [overflow-wrap:anywhere]">{extra.question}</p>
          <p className="text-xs opacity-70">{extra.multiple ? 'Selecione uma ou mais opções' : 'Selecione uma opção'}</p>
        </div>
        <div className={clsx(blocoSemFundo, 'space-y-3 !pt-1.5')}>
          {extra.options.map((o) => {
            const votos = respostas.filter((r) => r.value === o.id);
            const minha = minhas.includes(o.id);
            return (
              <button key={o.id} type="button" onClick={() => votar(o.id)} className="flex w-full items-start gap-2.5 text-left">
                <span
                  className={clsx(
                    'mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2',
                    minha ? destaque.cheio[de] : 'border-current opacity-40',
                  )}
                >
                  {minha && <Check size={12} strokeWidth={3.5} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-2">
                    <span className="[overflow-wrap:anywhere]">{o.text}</span>
                    <span className="font-semibold tabular-nums">{votos.length}</span>
                  </span>
                  <span className="relative mt-1.5 block h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/20">
                    <span
                      className={clsx('absolute inset-y-0 left-0 rounded-full', destaque.cheio[de])}
                      style={{ width: `${pessoas ? (votos.length / pessoas) * 100 : 0}%` }}
                    />
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex justify-end pr-2 text-[11px] leading-none empty:hidden">{meta}</div>
        <button
          type="button"
          className={clsx(rodapeFundo, pessoas ? destaque.texto[de] : 'opacity-60', '-mx-[3px] !-mb-[3px] !w-[calc(100%+6px)]')}
          disabled={!pessoas}
          onClick={() => setVerQuem(true)}
        >
          {pessoas ? 'Ver votos' : 'Nenhum voto'}
        </button>
        <Quem
          titulo="Votos"
          aberta={verQuem}
          onFechar={() => setVerQuem(false)}
          grupos={extra.options.map((o) => [o.id, o.text] as const)}
          respostas={respostas}
        />
      </Caixa>
    );
  }

  if (extra.type === 'event') {
    const inicio = new Date(extra.startsAt);
    return (
      <Caixa className="space-y-2">
        <div className="space-y-[3px]">
          <div className={clsx(bloco, 'flex items-start gap-2.5 pt-[9px]')}>
            <span className="flex h-11 w-11 shrink-0 flex-col overflow-hidden rounded-[10px] bg-white text-center text-gray-900 shadow-sm">
              <span className="block bg-[#ce3736] text-[11px] font-bold uppercase leading-4 text-white">
                {inicio.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}
              </span>
              <span className="flex flex-1 items-center justify-center text-[19px] font-extrabold leading-none">{inicio.getDate()}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold leading-snug [overflow-wrap:anywhere]">{extra.title}</span>
              <span className="block text-[12.5px] opacity-70">{quandoEhOEvento(extra.startsAt)}</span>
            </span>
          </div>
          {(extra.local || extra.description) && (
            <div className={clsx(bloco, 'space-y-2')}>
              {(
                [
                  [MapPin, extra.local],
                  [AlignLeft, extra.description],
                ] as const
              ).map(
                ([Icone, texto], i) =>
                  texto && (
                    <div key={i} className="flex items-start gap-2.5">
                      <span className={clsx(selo, 'h-[26px] w-[26px] rounded-lg', destaque.texto[de])}>
                        <Icone size={15} strokeWidth={2.1} />
                      </span>
                      <p className="min-w-0 flex-1 whitespace-pre-wrap pt-[3px] leading-5 [overflow-wrap:anywhere]">{texto}</p>
                    </div>
                  ),
              )}
            </div>
          )}
        </div>
        <div className="flex gap-1.5 px-1.5">
          {PRESENCAS.map(([valor, rotulo]) => {
            const marcada = minhas.includes(valor);
            return (
              <button
                key={valor}
                type="button"
                aria-pressed={marcada}
                onClick={() => onResponder(marcada ? [] : [valor])}
                className={clsx(
                  'flex-1 rounded-full border py-1.5 text-xs font-semibold transition-colors',
                  marcada ? destaque.cheio[de] : 'border-black/20 hover:bg-black/[0.05] dark:border-white/25 dark:hover:bg-white/10',
                )}
              >
                {rotulo}
              </button>
            );
          })}
        </div>
        <div className="flex justify-end pr-2 text-[11px] leading-none empty:hidden">{meta}</div>
        <button
          type="button"
          className={clsx(rodapeFundo, destaque.texto[de], '-mx-[3px] !-mb-[3px] !w-[calc(100%+6px)]')}
          onClick={() => setVerQuem(true)}
        >
          Ver respostas
        </button>
        <Quem titulo="Respostas" aberta={verQuem} onFechar={() => setVerQuem(false)} grupos={PRESENCAS} respostas={respostas} />
      </Caixa>
    );
  }

  if (extra.type === 'announcement') {
    const cientes = new Set(respostas.map((r) => r.userId));
    const faltam = membros.filter((m) => m.id !== autorId && !cientes.has(m.id));
    const total = membros.filter((m) => m.id !== autorId).length;
    return (
      <Caixa>
        <div className={bloco}>
          <p className={clsx('mb-1 flex items-center gap-1.5 text-xs font-bold uppercase', destaque.texto[de])}>
            <Megaphone size={14} /> Comunicado
          </p>
          <p className="whitespace-pre-wrap text-[15px] leading-snug [overflow-wrap:anywhere]">{extra.text}</p>
        </div>
        {meuId !== autorId &&
          (cientes.has(meuId ?? '') ? (
            <p className="flex items-center justify-center gap-1 py-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              <Check size={15} /> Você confirmou
            </p>
          ) : (
            <button type="button" onClick={() => onResponder(['ciente'])} className={clsx(rodape, destaque.texto[de])}>
              Li e estou ciente
            </button>
          ))}
        <button type="button" onClick={() => setVerQuem(true)} className={clsx(rodape, 'opacity-80')}>
          {total - faltam.length} de {total} confirmaram
        </button>
        <Modal isOpen={verQuem} onClose={() => setVerQuem(false)} title="Confirmações" size="sm">
          <div className="max-h-[60vh] space-y-4 overflow-y-auto text-sm text-gray-800 dark:text-gray-200">
            <div>
              <p className="mb-1 font-bold text-emerald-600">Confirmaram ({respostas.length})</p>
              {respostas.map((r) => (
                <p key={r.userId} className="py-0.5">{r.user.name}</p>
              ))}
            </div>
            <div>
              <p className="mb-1 font-bold text-red-600">Faltam ({faltam.length})</p>
              {faltam.map((m) => (
                <p key={m.id} className="py-0.5">{m.name}</p>
              ))}
            </div>
          </div>
        </Modal>
      </Caixa>
    );
  }

  if (extra.type === 'contact') {
    const proprio = extra.userId === meuId;
    return (
      <Caixa>
        <button
          type="button"
          disabled={proprio}
          onClick={() => onConversar(extra.userId)}
          title={proprio ? undefined : 'Conversar'}
          className={clsx(bloco, 'relative flex w-full items-center gap-3 text-left enabled:hover:opacity-80')}
        >
          <FotoPessoa foto={foto} className="h-[46px] w-[46px]" />
          <span className="min-w-0 flex-1 pb-1">
            <span className="block text-[15px] font-bold leading-snug [overflow-wrap:anywhere]">{extra.name}</span>
            <span className="block min-h-4 truncate pr-[52px] text-xs opacity-70">{extra.email}</span>
          </span>
          <span className={horaNoBloco}>{meta}</span>
        </button>
      </Caixa>
    );
  }

  const nome = extra.label || 'Localização';
  return (
    <Caixa>
      <a
        href={`https://www.google.com/maps/search/?api=1&query=${extra.lat},${extra.lng}`}
        target="_blank"
        rel="noreferrer"
        className="block space-y-[3px]"
        title="Abrir no Google Maps"
      >
        <span className="pointer-events-none relative isolate z-0 block h-[140px] overflow-hidden rounded-[9px] bg-black/10">
          <MapaLocal lat={extra.lat} lng={extra.lng} />
        </span>
        <span className={clsx(bloco, 'relative flex items-center gap-2.5')}>
          <span className={clsx(selo, 'h-10 w-10 rounded-[10px]', destaque.texto[de])}>
            <MapPin size={20} strokeWidth={2.1} />
          </span>
          <span className="line-clamp-2 min-w-0 flex-1 pr-[52px] text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">{nome}</span>
          <span className={horaNoBloco}>{meta}</span>
        </span>
      </a>
    </Caixa>
  );
}
