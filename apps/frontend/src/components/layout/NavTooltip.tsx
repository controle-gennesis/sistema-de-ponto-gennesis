'use client';

import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Mesma tooltip do menu lateral, abrindo para baixo (botões da barra do topo). */
export function NavTooltip({ label, children }: { label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const mostrar = () => {
    const rect = ref.current?.getBoundingClientRect();
    if (rect) setPos({ top: rect.bottom + 8, left: rect.left + rect.width / 2 });
  };
  const esconder = () => setPos(null);

  return (
    <>
      <span
        ref={ref}
        className="flex shrink-0"
        onPointerEnter={mostrar}
        onPointerLeave={esconder}
        onPointerDown={esconder}
        onFocusCapture={(e) => {
          if (e.target instanceof HTMLElement && e.target.matches(':focus-visible')) mostrar();
        }}
        onBlurCapture={esconder}
      >
        {children}
      </span>
      {pos && label &&
        createPortal(
          <div
            role="tooltip"
            style={{ position: 'fixed', top: pos.top, left: pos.left, transform: 'translateX(-50%)', zIndex: 9999 }}
            className="pointer-events-none whitespace-nowrap rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-900 dark:border-transparent dark:bg-slate-800/90 dark:text-white dark:backdrop-blur-sm"
          >
            <span
              aria-hidden
              className="absolute left-1/2 top-0 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-l border-t border-gray-200 bg-white dark:border-transparent dark:bg-slate-800/90"
            />
            {label}
          </div>,
          document.body
        )}
    </>
  );
}
