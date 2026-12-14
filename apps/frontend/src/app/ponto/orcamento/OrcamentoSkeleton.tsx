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

// Colunas de valores da planilha do orçamento: mão de obra, material, unitários e subtotais.
const VALORES = ['w-[7.5rem]', 'w-[7.5rem]', 'w-[10rem]', 'w-[10rem]', 'w-[8rem]'];

/** Linha de item da planilha: caixa, item, código, banco, descrição, unidade, quantidade e valores. */
function LinhaDeItem({ linha }: { linha: number }) {
  return (
    <div className="flex items-center border-b border-gray-200 dark:border-gray-800">
      <div className="flex w-12 shrink-0 justify-center py-6">
        <SkeletonBone className="h-5 w-5 !rounded" />
      </div>
      <div className="flex w-[9.5%] shrink-0 justify-center px-3">
        <SkeletonBone className="h-3.5 w-10" />
      </div>
      <div className="hidden w-[7.5%] shrink-0 justify-center px-3 md:flex">
        <SkeletonBone className="h-3.5 w-16" />
      </div>
      <div className="hidden w-[5.5%] shrink-0 justify-center px-3 md:flex">
        <SkeletonBone className="h-3.5 w-12" />
      </div>
      <div className="min-w-0 flex-1 space-y-2 px-3">
        <SkeletonBone className={clsx('h-3.5', DESCRICOES[linha % DESCRICOES.length])} />
        {linha % 2 === 0 ? <SkeletonBone className="h-3.5 w-1/3" /> : null}
      </div>
      <div className="hidden w-[5.5%] shrink-0 justify-center px-3 lg:flex">
        <SkeletonBone className="h-3.5 w-6" />
      </div>
      <div className="hidden w-[6.5%] shrink-0 justify-center px-3 lg:flex">
        <SkeletonBone className="h-3.5 w-14" />
      </div>
      {VALORES.map((largura, i) => (
        <div key={i} className={clsx('hidden shrink-0 items-center justify-between gap-3 px-3 xl:flex', largura)}>
          <SkeletonBone className="h-3.5 w-5" />
          <SkeletonBone className="h-3.5 w-14" />
        </div>
      ))}
    </div>
  );
}

/** Faixa de grupo ou subgrupo: caixa, número e título. */
function FaixaDeGrupo({ subgrupo, titulo }: { subgrupo?: boolean; titulo: string }) {
  return (
    <div className={clsx('flex h-10 items-center', subgrupo ? 'bg-gray-50 dark:bg-gray-800/40' : 'bg-gray-100 dark:bg-gray-800/80')}>
      <div className="flex w-12 shrink-0 justify-center">
        <SkeletonBone className="h-5 w-5 !rounded" />
      </div>
      <div className="flex w-[9.5%] shrink-0 justify-center px-3">
        <SkeletonBone className={clsx('h-3.5', subgrupo ? 'w-7' : 'w-4')} />
      </div>
      <div className="hidden w-[13%] shrink-0 md:block" />
      <div className="flex min-w-0 flex-1 items-center gap-2 px-3">
        <SkeletonBone className="h-3 w-3" />
        <SkeletonBone className={clsx('h-3.5', titulo)} />
      </div>
    </div>
  );
}

/** Aba Orçamento: a planilha com cabeçalho, faixas de grupo e subgrupo e itens. */
function PlanilhaDoOrcamento() {
  const grupos = [
    { titulo: 'w-40', itens: 2 },
    { titulo: 'w-56', itens: 3 },
    { titulo: 'w-48', itens: 2 },
  ];
  let linha = 0;
  return (
    <div className={clsx(caixa, 'min-h-0 flex-1 overflow-hidden')}>
      <div className="flex h-10 items-center border-b border-gray-200 dark:border-gray-700">
        <div className="flex w-12 shrink-0 justify-center">
          <SkeletonBone className="h-5 w-5 !rounded" />
        </div>
        <div className="flex w-[9.5%] shrink-0 justify-center px-3">
          <SkeletonBone className="h-3 w-9" />
        </div>
        <div className="hidden w-[7.5%] shrink-0 justify-center px-3 md:flex">
          <SkeletonBone className="h-3 w-12" />
        </div>
        <div className="hidden w-[5.5%] shrink-0 justify-center px-3 md:flex">
          <SkeletonBone className="h-3 w-12" />
        </div>
        <div className="min-w-0 flex-1 px-3">
          <SkeletonBone className="h-3 w-20" />
        </div>
        <div className="hidden w-[5.5%] shrink-0 justify-center px-3 lg:flex">
          <SkeletonBone className="h-3 w-12" />
        </div>
        <div className="hidden w-[6.5%] shrink-0 justify-center px-3 lg:flex">
          <SkeletonBone className="h-3 w-16" />
        </div>
        {VALORES.map((largura, i) => (
          <div key={i} className={clsx('hidden shrink-0 justify-center px-3 xl:flex', largura)}>
            <SkeletonBone className="h-3 w-20" />
          </div>
        ))}
      </div>
      {grupos.map((g, i) => (
        <React.Fragment key={i}>
          <FaixaDeGrupo titulo={g.titulo} />
          <FaixaDeGrupo subgrupo titulo={g.titulo} />
          {Array.from({ length: g.itens }, () => (
            <LinhaDeItem key={linha} linha={linha++} />
          ))}
        </React.Fragment>
      ))}
    </div>
  );
}

/** Cartão de um item da memória: cabeçalho com o código, rótulos das medidas e linhas. */
function ItemDaMemoria({ linhas, titulo }: { linhas: number; titulo: string }) {
  const medidas = Array.from({ length: 6 }, (_, i) => i);
  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      {/* Cabeçalho: código, descrição, unidade, quantidade, unitário, total e observação. */}
      <div className="flex min-h-[3.25rem] items-stretch">
        <div className="flex w-24 shrink-0 items-center justify-center bg-gray-100 dark:bg-gray-800">
          <SkeletonBone className="h-4 w-10" />
        </div>
        <div className="flex min-w-0 flex-1 items-center px-4">
          <SkeletonBone className={clsx('h-4', titulo)} />
        </div>
        <div className="hidden w-28 shrink-0 items-center justify-center md:flex">
          <SkeletonBone className="h-3.5 w-5" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="hidden w-28 shrink-0 flex-col items-center justify-center gap-1.5 lg:flex">
            <SkeletonBone className="h-2.5 w-14" />
            <SkeletonBone className="h-3.5 w-16" />
          </div>
        ))}
        <div className="hidden w-[18%] shrink-0 items-center px-3 xl:flex">
          <SkeletonBone className="h-3.5 w-24" />
        </div>
      </div>
      {/* Rótulos: detalhes, descrição, C, L, H, %, N, A, V, subtotal e total. */}
      <div className="flex h-11 items-center border-y border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-800/60">
        <div className="flex w-24 shrink-0 justify-center">
          <SkeletonBone className="h-3 w-14" />
        </div>
        <div className="min-w-0 flex-1 px-4">
          <SkeletonBone className="h-3 w-20" />
        </div>
        {medidas.map((i) => (
          <div key={i} className="hidden w-[6.5%] shrink-0 justify-center lg:flex">
            <SkeletonBone className="h-3 w-4" />
          </div>
        ))}
        <div className="hidden w-[6.5%] shrink-0 justify-center md:flex">
          <SkeletonBone className="h-3 w-16" />
        </div>
        <div className="flex w-[6.5%] min-w-[4.5rem] shrink-0 justify-center">
          <SkeletonBone className="h-3 w-12" />
        </div>
      </div>
      {/* Linhas da memória e o total ocupando a altura toda à direita. */}
      <div className="flex items-stretch">
        <div className="min-w-0 flex-1 divide-y divide-gray-200 dark:divide-gray-800">
          {Array.from({ length: linhas }, (_, l) => (
            <div key={l} className="flex h-[3.75rem] items-center">
              <div className="w-24 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2 px-4">
                <SkeletonBone className={clsx('h-3.5', DESCRICOES[(l + 1) % DESCRICOES.length])} />
                <SkeletonBone className="h-3.5 w-1/4" />
              </div>
              {medidas.map((i) => (
                <div key={i} className="hidden w-[7%] shrink-0 justify-center lg:flex">
                  {(i + l) % 3 === 0 ? <SkeletonBone className="h-3.5 w-10" /> : null}
                </div>
              ))}
              <div className="hidden w-[7%] shrink-0 justify-center md:flex">
                <SkeletonBone className="h-3.5 w-12" />
              </div>
            </div>
          ))}
        </div>
        <div className="flex w-[6.5%] min-w-[4.5rem] shrink-0 items-center justify-center bg-gray-100 dark:bg-gray-800">
          <SkeletonBone className="h-4 w-12" />
        </div>
      </div>
    </div>
  );
}

/** Aba Memória de Cálculo: blocos por grupo, com o título centralizado e os itens dentro. */
function MemoriaDeCalculo() {
  const blocos = [
    { titulos: ['w-40', 'w-40'], itens: [{ linhas: 3, titulo: 'w-2/3' }, { linhas: 1, titulo: 'w-1/2' }] },
    { titulos: ['w-56', 'w-56'], itens: [{ linhas: 2, titulo: 'w-3/5' }] },
  ];
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-hidden">
      {blocos.map((b, i) => (
        <div key={i} className="space-y-2.5 rounded-xl border border-gray-200 bg-gray-50 px-7 pb-7 pt-4 dark:border-gray-700 dark:bg-gray-900/60">
          <div className="flex flex-col items-center gap-5 pb-2 pt-1">
            {b.titulos.map((t, j) => (
              <SkeletonBone key={j} className={clsx('h-3.5', t)} />
            ))}
          </div>
          {b.itens.map((it, j) => (
            <ItemDaMemoria key={j} linhas={it.linhas} titulo={it.titulo} />
          ))}
        </div>
      ))}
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
      return <MemoriaDeCalculo />;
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
    case 'fichaDemanda':
      return (
        <>
          <Ferramentas botoes={4} />
          <Grade colunas={6} />
        </>
      );
    default:
      // Orçamento: a planilha com os grupos.
      return <PlanilhaDoOrcamento />;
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

/** Barra fixa de baixo do orçamento: totais à esquerda, abas e botões à direita (como a de verdade). */
function BarraDeBaixo() {
  return (
    <div data-barra-inferior className="fixed bottom-0 left-0 right-0 z-40 border-t border-gray-200 bg-white/95 backdrop-blur-sm dark:border-gray-700 dark:bg-gray-900/95 lg:left-[var(--orc-footer-left,5rem)]">
      <div className="flex items-center gap-3 overflow-hidden p-2 sm:gap-4">
        <div className="flex min-w-0 shrink-0 items-end gap-x-5 sm:gap-x-8">
          {['w-32', 'w-36', 'w-28', 'w-24', 'w-32'].map((largura, i) => (
            <div key={i} className={clsx('shrink-0 space-y-1.5', i > 1 && 'hidden md:block')}>
              <SkeletonBone className="h-2.5 w-24" />
              <SkeletonBone className={clsx('h-5', largura)} />
            </div>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <SkeletonBone className="hidden h-11 w-[34rem] max-w-[50vw] !rounded-lg lg:block" />
          <SkeletonBone className="h-11 w-11 !rounded-lg" />
          <SkeletonBone className="h-11 w-11 !rounded-lg" />
          <SkeletonBone className="h-11 w-11 !rounded-lg" />
        </div>
      </div>
    </div>
  );
}

/** Tela inteira do orçamento na abertura: a planilha e a barra de baixo (o orçamento não tem cabeçalho em cima). */
export function OrcamentoPaginaSkeleton({ aba = 'montagem' }: { aba?: string }) {
  return (
    <div
      className="flex h-[calc(100dvh-6rem)] flex-col overflow-hidden lg:h-[calc(100dvh-8rem)]"
      role="status"
      aria-busy="true"
      aria-label="Carregando orçamento"
    >
      <OrcamentoAbaSkeleton aba={aba} />
      {/* Do tamanho da barra de baixo, como na tela pronta. */}
      <div className="h-16 shrink-0" aria-hidden />
      <BarraDeBaixo />
    </div>
  );
}
