import React, { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';

/** Quem fez e o alvo (pessoas, mensagem, nome novo) do aviso do grupo, em negrito, como no app. */
function comDestaques(texto: string): React.ReactNode {
  const partes =
    /^(.+?)( (?:fixou a mensagem: |fixou uma mensagem|desfixou a mensagem|saiu|alterou o nome do grupo para |(?:removeu|definiu|alterou) a descrição do grupo|adicionou |removeu ))([\s\S]*?)(\.?)$/.exec(
      texto,
    );
  if (!partes) return texto;
  const [, autor, acao, alvo, ponto] = partes;
  return (
    <>
      <strong className="font-semibold text-gray-800 dark:text-gray-100">{autor}</strong>
      {acao}
      <strong className="font-semibold text-gray-800 dark:text-gray-100">{alvo}</strong>
      {ponto}
    </>
  );
}

/**
 * Aviso de sistema do chat ("Fulano fixou a mensagem…") no mesmo balão das datas da conversa. Clicar
 * abre e fecha a data e a hora, como no app.
 */
export default function AvisoDeSistema({ texto, criadoEm }: { texto: string; criadoEm?: string }) {
  const [aberto, setAberto] = useState(false);
  const quando = criadoEm ? new Date(criadoEm) : null;
  const botao = useRef<HTMLDivElement>(null);

  // Clicar em qualquer lugar fora do aviso (inclusive em outro aviso) fecha a data e a hora.
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      if (!botao.current?.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('pointerdown', fora);
    return () => document.removeEventListener('pointerdown', fora);
  }, [aberto]);

  return (
    // Mesmo balão das datas da conversa (mesmas classes), para os dois ficarem iguais.
    <div
      ref={botao}
      role={quando ? 'button' : undefined}
      tabIndex={quando ? 0 : undefined}
      onClick={() => quando && setAberto((a) => !a)}
      onKeyDown={(e) => {
        if (quando && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          setAberto((a) => !a);
        }
      }}
      className={clsx(
        'max-w-[min(88%,28rem)] select-none rounded-md bg-white px-2.5 py-1 text-center text-xs text-gray-600 shadow-sm outline-none dark:bg-gray-800 dark:text-gray-300',
        quando && 'cursor-pointer'
      )}
      aria-expanded={quando ? aberto : undefined}
    >
      <span className="block">{comDestaques(texto)}</span>
      {quando ? (
        <span
          className={clsx(
            'grid transition-[grid-template-rows,opacity] duration-200 ease-out',
            aberto ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          )}
          aria-hidden={!aberto}
        >
          <span className="overflow-hidden">
            <span className="block pt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
              {quando.toLocaleDateString('pt-BR')} às{' '}
              {quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </span>
        </span>
      ) : null}
    </div>
  );
}
