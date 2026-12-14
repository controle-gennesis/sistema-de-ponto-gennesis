import React from 'react';
import { SkeletonBone } from '@/components/ui/PageSkeleton';

const CARTAO = 'overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800';

/** Ícone, título e subtítulo do cartão, nas mesmas medidas do cabeçalho real. */
function Cabecalho() {
  return (
    <div className="flex items-center gap-3 px-6 pt-6 sm:px-12 sm:pt-12">
      <SkeletonBone className="h-12 w-12 shrink-0 rounded-lg" />
      <div className="space-y-2">
        <SkeletonBone className="h-5 w-52" />
        <SkeletonBone className="h-3.5 w-64 max-w-full" />
      </div>
    </div>
  );
}

/** Esqueleto do relatório enquanto ele abre: os cartões de croqui e de fotos, no formato final. */
export function EsqueletoRelatorio() {
  return (
    <div className="space-y-4 sm:space-y-5" aria-busy="true" aria-label="Carregando relatório">
      <div className={CARTAO}>
        <Cabecalho />
        <div className="grid grid-cols-1 gap-4 p-6 sm:px-12 sm:pb-12 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="overflow-hidden rounded-md border border-gray-200 dark:border-gray-700">
              <div className="flex justify-center bg-gray-100 py-2 dark:bg-gray-700/80">
                <SkeletonBone className="h-3 w-32" />
              </div>
              <SkeletonBone className="m-3 h-[246px]" />
            </div>
          ))}
        </div>
      </div>

      <div className={CARTAO}>
        <Cabecalho />
        <div className="grid grid-cols-1 gap-3 p-6 sm:grid-cols-2 sm:gap-4 sm:px-12 sm:pb-12">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
              <div className="flex justify-center bg-gray-100 py-2 dark:bg-gray-700/80">
                <SkeletonBone className="h-3 w-16" />
              </div>
              <div className="p-3">
                <SkeletonBone className="aspect-video w-full" />
              </div>
              <div className="border-t border-gray-200 px-3 py-3.5 dark:border-gray-700">
                <SkeletonBone className="h-4 w-1/2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
