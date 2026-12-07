'use client';

import React from 'react';
import { clsx } from 'clsx';
import { ChevronRight, type LucideIcon } from 'lucide-react';

/*
 * Peças dos painéis "Dados do usuário" e "Dados do grupo": um fundo cinza com cartões soltos.
 */

/** Fundo do painel; `[&>*]:shrink-0` impede os cartões de achatarem quando a tela é baixa. */
export const FUNDO_DOS_DADOS = 'bg-gray-100 dark:bg-gray-950';

export function BlocoDosDados({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section
      className={clsx(
        'rounded-2xl bg-white p-1.5 shadow-sm ring-1 ring-gray-200/70 dark:bg-gray-900 dark:ring-white/5',
        className
      )}
    >
      {children}
    </section>
  );
}

/** Primeiro cartão: faixa colorida no alto, com a foto por cima dela, e o que vem embaixo centralizado. */
export function CabecalhoDosDados({ foto, children }: { foto: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-white shadow-sm ring-1 ring-gray-200/70 dark:bg-gray-900 dark:ring-white/5">
      <div className="h-24 rounded-t-2xl bg-gradient-to-br from-red-600 via-red-500 to-rose-400 dark:from-red-900 dark:via-red-800 dark:to-rose-900" />
      <div className="-mt-16 flex flex-col items-center px-4 pb-5 text-center">
        <div className="rounded-full bg-white p-1 dark:bg-gray-900">{foto}</div>
        {children}
      </div>
    </section>
  );
}

/** Uma informação do cadastro: ícone, nome do campo pequeno e o valor. */
export function InfoDosDados({ icon: Icone, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-2.5 py-2">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gray-100 text-gray-500 dark:bg-white/5 dark:text-gray-400">
        <Icone size={18} />
      </span>
      <div className="min-w-0 flex-1 text-left">
        <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
        <div className="break-words text-sm text-gray-900 [overflow-wrap:anywhere] dark:text-gray-100">{children}</div>
      </div>
    </div>
  );
}

/** Botão dos cartões; `perigo` é o vermelho (limpar, apagar, sair). */
export function LinhaDosDados({
  icon: Icone,
  label,
  valor,
  perigo,
  disabled,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  valor?: number;
  perigo?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'group/linha flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors disabled:opacity-50',
        perigo
          ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20'
          : 'text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-white/5'
      )}
    >
      <span
        className={clsx(
          'flex size-9 shrink-0 items-center justify-center rounded-xl',
          perigo ? 'bg-red-50 dark:bg-red-900/25' : 'bg-gray-100 dark:bg-white/5'
        )}
      >
        <Icone size={18} />
      </span>
      <span className="flex-1 text-sm font-normal">{label}</span>
      {valor !== undefined && (
        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-white/10 dark:text-gray-300">
          {valor}
        </span>
      )}
      {!perigo && (
        <ChevronRight
          size={16}
          className="text-gray-300 transition-transform group-hover/linha:translate-x-0.5 dark:text-gray-600"
          aria-hidden
        />
      )}
    </button>
  );
}
