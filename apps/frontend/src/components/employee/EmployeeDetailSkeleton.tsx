import React from 'react';
import { clsx } from 'clsx';
import { SkeletonBone } from '@/components/ui/PageSkeleton';

/** Cartão de dados (pessoais, profissionais, bancários…): ícone, título, subtítulo e campos em duas colunas. */
function CartaoDeDados({ campos, titulo }: { campos: number; titulo: string }) {
  const larguras = ['w-36', 'w-28', 'w-44', 'w-20', 'w-32', 'w-24'];
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 sm:p-12 dark:border-gray-700 dark:bg-gray-900">
      <div className="flex items-start gap-4">
        <SkeletonBone className="h-12 w-12 shrink-0 !rounded-lg" />
        <div className="min-w-0 flex-1 space-y-2 pt-1">
          <SkeletonBone className={clsx('h-5', titulo)} />
          <SkeletonBone className="h-3.5 w-64 max-w-full" />
        </div>
        <SkeletonBone className="h-4 w-4 shrink-0" />
      </div>
      <div className="mt-9 grid grid-cols-2 gap-x-10 gap-y-6">
        {Array.from({ length: campos }, (_, i) => (
          <div key={i} className="space-y-2">
            <SkeletonBone className="h-3 w-16" />
            <SkeletonBone className={clsx('h-4', larguras[i % larguras.length])} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Tela do funcionário enquanto carrega: foto, nome, abas e os cartões de dados. */
export function EmployeeDetailSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Carregando funcionário">
      <div className="flex items-center gap-5">
        <SkeletonBone className="h-24 w-24 shrink-0 !rounded-full" />
        <div className="min-w-0 flex-1 space-y-3">
          <SkeletonBone className="h-7 w-72 max-w-full" />
          <SkeletonBone className="h-4 w-32" />
        </div>
        <SkeletonBone className="h-5 w-5 shrink-0" />
      </div>
      <div className="flex gap-8 border-b border-gray-200 pb-3 dark:border-gray-700">
        <SkeletonBone className="h-4 w-24" />
        <SkeletonBone className="h-4 w-16" />
        <SkeletonBone className="h-4 w-20" />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <CartaoDeDados titulo="w-36" campos={6} />
        <CartaoDeDados titulo="w-44" campos={10} />
        <CartaoDeDados titulo="w-40" campos={6} />
        <CartaoDeDados titulo="w-48" campos={6} />
      </div>
    </div>
  );
}
