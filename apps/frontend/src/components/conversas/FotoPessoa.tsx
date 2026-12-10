'use client';

import { useEffect, useState } from 'react';
import { clsx } from 'clsx';
import { User } from 'lucide-react';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';

/**
 * Foto de uma pessoa no chat, igual à do app: sem foto, o ícone de pessoa em círculo vermelho.
 * Usar em todo lugar, para a mesma pessoa não aparecer de um jeito em cada tela.
 * `className` define o tamanho.
 */
export function FotoPessoa({ foto, className }: { foto?: string | null; className?: string }) {
  const url = resolveApiMediaUrl(foto ?? null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => setFalhou(false), [url]);
  const comFoto = !!url && !falhou;

  return (
    // O vermelho só vai atrás do ícone: atrás da foto, ele vazaria como uma bordinha.
    <span
      className={clsx(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full text-white',
        !comFoto && 'bg-red-600',
        className,
      )}
    >
      {comFoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full select-none object-cover" draggable={false} referrerPolicy="no-referrer" onError={() => setFalhou(true)} />
      ) : (
        <User className="h-[44%] w-[44%]" strokeWidth={2} aria-hidden />
      )}
    </span>
  );
}
