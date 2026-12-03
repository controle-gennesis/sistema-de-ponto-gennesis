import React from 'react';
import { clsx } from 'clsx';
import { SkeletonBone } from '@/components/ui/PageSkeleton';

const caixa = 'rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900';

// Larguras variadas para as descrições não parecerem um bloco.
const DESCRICOES = ['w-3/4', 'w-1/2', 'w-2/3', 'w-5/6', 'w-3/5', 'w-4/5'];

/** Barra de ferramentas acima da grade: busca à esquerda e botões à direita. */
function Ferramentas({ botoes = 3 }: { botoes?: number }) {
  return (
    <div className="flex shrink-0 items-center justify-between gap-3">
      <SkeletonBone className="h-10 w-full max-w-xs !rounded-lg" />
      <div className="flex shrink-0 gap-2">
        {Array.from({ length: botoes }, (_, i) => (
          <SkeletonBone key={i} className="h-10 w-10 !rounded-lg" />
        ))}
      </div>
    </div>
  );
}

/** Grade de planilha: item, descrição e colunas numéricas. */
function Grade({ colunas, linhas = 12 }: { colunas: number; linhas?: number }) {
  const celulas = Array.from({ length: colunas }, (_, i) => i);
  return (
    <div className={clsx(caixa, 'min-h-0 flex-1 overflow-hidden')}>
      <div className="flex items-center gap-4 border-b border-gray-200 bg-gray-50 px-4 py-3 dark:border-gray-700 dark:bg-gray-800/60">
        <SkeletonBone className="h-3.5 w-10 shrink-0" />
        <SkeletonBone className="h-3.5 min-w-0 flex-1" />
        {celulas.map((i) => (
          <SkeletonBone key={i} className="hidden h-3.5 w-16 shrink-0 sm:block" />
        ))}
      </div>
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {Array.from({ length: linhas }, (_, linha) => (
          <div key={linha} className="flex items-center gap-4 px-4 py-3">
            <SkeletonBone className="h-3.5 w-10 shrink-0" />
            <div className="min-w-0 flex-1">
              <SkeletonBone className={clsx('h-3.5', DESCRICOES[linha % DESCRICOES.length])} />
            </div>
            {celulas.map((i) => (
              <SkeletonBone key={i} className="hidden h-3.5 w-16 shrink-0 sm:block" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Cartoes() {
  return (
    <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className={clsx(caixa, 'flex items-center gap-3 p-4')}>
          <SkeletonBone className="h-11 w-11 shrink-0 !rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonBone className="h-3.5 w-24" />
            <SkeletonBone className="h-6 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Formulario() {
  return (
    <div className={clsx(caixa, 'p-5')}>
      <SkeletonBone className="mb-5 h-5 w-48" />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="space-y-2">
            <SkeletonBone className="h-3.5 w-28" />
            <SkeletonBone className="h-10 w-full !rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Linha do tempo: nome da etapa e a barra deslocada. */
function Cronograma() {
  const barras = ['ml-0 w-1/3', 'ml-[10%] w-1/4', 'ml-[22%] w-2/5', 'ml-[35%] w-1/5', 'ml-[48%] w-1/3', 'ml-[60%] w-1/4'];
  return (
    <>
      <Cartoes />
      <Ferramentas />
      <div className={clsx(caixa, 'min-h-0 flex-1 divide-y divide-gray-100 overflow-hidden dark:divide-gray-800')}>
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3.5">
            <SkeletonBone className="h-3.5 w-40 shrink-0" />
            <div className="min-w-0 flex-1">
              <SkeletonBone className={clsx('h-4', barras[i % barras.length])} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** Memória de cálculo: lista de itens ao lado da planilha. */
function Memorial() {
  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className={clsx(caixa, 'hidden w-64 shrink-0 space-y-4 overflow-hidden p-4 md:block')}>
        {Array.from({ length: 10 }, (_, i) => (
          <SkeletonBone key={i} className={clsx('h-3.5', DESCRICOES[i % DESCRICOES.length])} />
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Ferramentas botoes={2} />
        <Grade colunas={5} linhas={10} />
      </div>
    </div>
  );
}

function conteudoDaAba(aba: string) {
  switch (aba) {
    case 'dados':
    case 'detalhado':
      return <Formulario />;
    case 'cronograma':
      return <Cronograma />;
    case 'memorial':
      return <Memorial />;
    case 'eap':
      return (
        <>
          <Cartoes />
          <Grade colunas={5} linhas={8} />
        </>
      );
    case 'medicoes':
      return (
        <>
          <Ferramentas botoes={2} />
          <Grade colunas={6} />
        </>
      );
    case 'mapaCotacao':
    case 'cotacaoEmpreita':
      return (
        <>
          <Ferramentas botoes={2} />
          <Grade colunas={4} />
        </>
      );
    case 'analitico':
      return (
        <>
          <Ferramentas />
          <Grade colunas={4} linhas={14} />
        </>
      );
    default:
      // Orçamento e Ficha de Demanda.
      return (
        <>
          <Ferramentas botoes={4} />
          <Grade colunas={6} />
        </>
      );
  }
}

/** Conteúdo de uma aba do orçamento enquanto carrega. */
export function OrcamentoAbaSkeleton({ aba }: { aba: string }) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden"
      role="status"
      aria-busy="true"
      aria-label="Carregando aba"
    >
      {conteudoDaAba(aba)}
    </div>
  );
}

/** Tela inteira do orçamento na abertura: título, abas e conteúdo. */
export function OrcamentoPaginaSkeleton({ aba = 'montagem' }: { aba?: string }) {
  return (
    <div
      className="flex h-[calc(100dvh-6rem)] flex-col gap-4 overflow-hidden lg:h-[calc(100dvh-8rem)]"
      role="status"
      aria-busy="true"
      aria-label="Carregando orçamento"
    >
      <div className="flex shrink-0 items-center justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <SkeletonBone className="h-6 w-72 max-w-full" />
          <SkeletonBone className="h-3.5 w-48" />
        </div>
        <div className="flex shrink-0 gap-2">
          <SkeletonBone className="h-10 w-28 !rounded-lg" />
          <SkeletonBone className="h-10 w-10 !rounded-lg" />
        </div>
      </div>
      <div className="flex shrink-0 gap-2 overflow-hidden">
        {['w-28', 'w-40', 'w-24', 'w-36', 'w-28'].map((largura, i) => (
          <SkeletonBone key={i} className={clsx('h-9 shrink-0 !rounded-lg', largura)} />
        ))}
      </div>
      <OrcamentoAbaSkeleton aba={aba} />
    </div>
  );
}
