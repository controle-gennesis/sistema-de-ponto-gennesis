'use client';

import React from 'react';
import { PartyPopper } from 'lucide-react';
import { NavTooltip } from '@/components/layout/NavTooltip';
import { soltarFogos } from '@/lib/fogosDeArtificio';

/** Botão do topo que solta fogos de artificio na tela (Ano Novo, temporário). */
export function BotaoFogos() {
  return (
    <NavTooltip label="Soltar fogos">
      <button
        type="button"
        onClick={() => soltarFogos()}
        aria-label="Soltar fogos de artifício"
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-gray-100 text-amber-600 transition-all hover:scale-105 hover:bg-gray-200/80 active:scale-95 dark:bg-gray-800 dark:text-amber-400 dark:hover:bg-gray-700"
      >
        <PartyPopper className="h-5 w-5" />
      </button>
    </NavTooltip>
  );
}
