'use client';

import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';

/**
 * Separa as opções que a Gennecy manda no fim da mensagem («1 — Conecta») do texto da pergunta.
 * No celular as linhas continuam como texto e a pessoa digita o número.
 */
export function separarOpcoesGennecy(conteudo: string): { texto: string; opcoes: { valor: string; rotulo: string }[] } {
  const linhas = conteudo.trimEnd().split('\n');
  const opcoes: { valor: string; rotulo: string }[] = [];
  let i = linhas.length - 1;
  for (; i >= 0; i--) {
    const linha = linhas[i].trim();
    if (!linha) continue;
    const m = linha.match(/^(\d{1,2})\s*[—–]\s*(.+)$/);
    if (!m) break;
    opcoes.unshift({ valor: m[1], rotulo: m[2] });
  }
  if (!opcoes.length) return { texto: conteudo, opcoes: [] };
  return { texto: linhas.slice(0, i + 1).join('\n').trimEnd(), opcoes };
}

/** Botões de resposta rápida da última pergunta da Gennecy. */
export function OpcoesGennecy({
  opcoes,
  onEscolher,
}: {
  opcoes: { valor: string; rotulo: string }[];
  onEscolher: (valor: string) => void;
}) {
  const [escolhida, setEscolhida] = useState<string | null>(null);
  return (
    <div className="mt-2 flex w-full min-w-[14rem] flex-col gap-1.5 whitespace-normal">
      {opcoes.map((o) => (
        <button
          key={o.valor}
          type="button"
          disabled={escolhida !== null}
          onClick={() => {
            setEscolhida(o.valor);
            onEscolher(o.valor);
          }}
          className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors ${
            escolhida === o.valor
              ? 'border-red-600 bg-red-600 text-white'
              : 'border-gray-200 bg-white text-gray-800 hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:border-red-500/60 dark:hover:bg-red-900/20 dark:hover:text-red-200'
          }`}
        >
          <span>{o.rotulo}</span>
          <ChevronRight className="h-4 w-4 shrink-0 opacity-50" aria-hidden />
        </button>
      ))}
    </div>
  );
}
