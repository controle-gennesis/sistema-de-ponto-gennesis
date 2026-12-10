'use client';

import React, { useMemo, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Car, Clock, Coffee, Heart, Lightbulb, PawPrint, Search, Smile, Trophy, type LucideIcon } from 'lucide-react';
import { textMatchesSearch } from '@/lib/normalizeSearchText';
import { CATEGORIAS_EMOJI } from './emojisChat';

const CHAVE_RECENTES = 'chat-emojis-recentes';
const MAX_RECENTES = 24;

const ICONES: Record<string, LucideIcon> = {
  recentes: Clock,
  pessoas: Smile,
  natureza: PawPrint,
  comida: Coffee,
  atividades: Trophy,
  viagens: Car,
  objetos: Lightbulb,
  simbolos: Heart,
};

function lerRecentes(): string[] {
  try {
    const salvos = JSON.parse(localStorage.getItem(CHAVE_RECENTES) || '[]');
    return Array.isArray(salvos) ? salvos : [];
  } catch {
    return [];
  }
}

export function SeletorEmojis({ onEscolher, className }: { onEscolher: (emoji: string) => void; className?: string }) {
  // Lido só ao abrir, para os emojis não mudarem de lugar enquanto se escolhe.
  const [recentes] = useState(lerRecentes);
  const [busca, setBusca] = useState('');
  const [aba, setAba] = useState(recentes.length ? 'recentes' : 'pessoas');
  const rolagemRef = useRef<HTMLDivElement>(null);
  const secoesRef = useRef<Record<string, HTMLElement | null>>({});

  const secoes = useMemo(
    () => [
      ...(recentes.length
        ? [{ id: 'recentes', nome: 'Recentes', emojis: recentes }]
        : []),
      ...CATEGORIAS_EMOJI.map((c) => ({ id: c.id, nome: c.nome, emojis: c.itens.map((i) => i.emoji) })),
    ],
    [recentes]
  );

  const termo = busca.trim();
  const achados = termo
    ? CATEGORIAS_EMOJI.flatMap((c) => c.itens)
        .filter((i) => textMatchesSearch(i.busca, termo))
        .map((i) => i.emoji)
    : [];

  const escolher = (emoji: string) => {
    try {
      const novos = [emoji, ...lerRecentes().filter((e) => e !== emoji)].slice(0, MAX_RECENTES);
      localStorage.setItem(CHAVE_RECENTES, JSON.stringify(novos));
    } catch {
      // Sem armazenamento disponível, só não guarda os recentes.
    }
    onEscolher(emoji);
  };

  const irPara = (id: string) => {
    setBusca('');
    setAba(id);
    requestAnimationFrame(() => {
      const secao = secoesRef.current[id];
      if (secao && rolagemRef.current) rolagemRef.current.scrollTop = secao.offsetTop;
    });
  };

  const aoRolar = () => {
    const caixa = rolagemRef.current;
    if (!caixa || termo) return;
    let atual = secoes[0]?.id;
    for (const s of secoes) {
      const el = secoesRef.current[s.id];
      if (el && el.offsetTop <= caixa.scrollTop + 8) atual = s.id;
    }
    if (atual) setAba(atual);
  };

  const grade = (emojis: string[]) => (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(38px,1fr))]">
      {emojis.map((e) => (
        <button
          key={e}
          type="button"
          onClick={() => escolher(e)}
          className="flex h-10 items-center justify-center rounded-lg text-2xl leading-none outline-none hover:bg-gray-100 focus-visible:bg-gray-100 dark:hover:bg-white/10 dark:focus-visible:bg-white/10"
        >
          {e}
        </button>
      ))}
    </div>
  );

  const titulo = 'px-1 py-2 text-xs font-semibold text-gray-500 dark:text-gray-400';

  return (
    <div
      className={clsx(
        'flex h-[360px] flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white text-left shadow-xl dark:border-gray-700 dark:bg-gray-800',
        className
      )}
    >
      <div className="flex shrink-0 border-b border-gray-100 px-2 dark:border-gray-700">
        {secoes.map((s) => {
          const Icone = ICONES[s.id];
          const ativo = !termo && aba === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => irPara(s.id)}
              title={s.nome}
              aria-label={s.nome}
              className={clsx(
                'flex h-11 flex-1 items-center justify-center border-b-2 outline-none transition-colors',
                ativo
                  ? 'border-red-600 text-red-600 dark:border-red-400 dark:text-red-400'
                  : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100'
              )}
            >
              <Icone size={19} />
            </button>
          );
        })}
      </div>

      <div className="relative mx-3 mt-3 shrink-0">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="text"
          autoFocus
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
          placeholder="Pesquisar emoji..."
          className="w-full rounded-lg border border-transparent bg-gray-100 py-2 pl-9 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-500 focus:border-red-500/50 focus:ring-2 focus:ring-red-500/30 dark:bg-gray-700/60 dark:text-gray-100"
        />
      </div>

      <div ref={rolagemRef} onScroll={aoRolar} className="relative mt-1 min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {termo ? (
          achados.length ? (
            <div className="pt-2">{grade(achados)}</div>
          ) : (
            <p className="py-10 text-center text-sm text-gray-500 dark:text-gray-400">Nenhum emoji encontrado.</p>
          )
        ) : (
          secoes.map((s) => (
            <section
              key={s.id}
              ref={(el) => {
                secoesRef.current[s.id] = el;
              }}
            >
              <p className={titulo}>{s.nome}</p>
              {grade(s.emojis)}
            </section>
          ))
        )}
      </div>
    </div>
  );
}
