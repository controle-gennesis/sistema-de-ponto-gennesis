import { SkeletonBone } from '@/components/ui/PageSkeleton';

// Larguras variadas para as linhas não parecerem uma tabela.
const NOMES = ['w-32', 'w-44', 'w-28', 'w-36', 'w-40', 'w-24', 'w-36', 'w-32'];
const PREVIAS = ['w-48', 'w-36', 'w-52', 'w-28', 'w-44', 'w-40', 'w-32', 'w-48'];

/** Linhas da lista de conversas: foto, nome, hora e prévia. */
export function ConversasListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-l-4 border-l-transparent px-3 py-3">
          <SkeletonBone className="h-12 w-12 shrink-0 !rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <SkeletonBone className={`h-3.5 ${NOMES[i % NOMES.length]}`} />
              <SkeletonBone className="h-3 w-9" />
            </div>
            <SkeletonBone className={`h-3 ${PREVIAS[i % PREVIAS.length]}`} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Tela inteira de Conversas: lista à esquerda e área do chat à direita. */
export function ConversasSkeleton() {
  return (
    <div
      className="flex h-full w-full overflow-hidden"
      role="status"
      aria-busy="true"
      aria-label="Carregando chat"
    >
      <div className="flex w-full shrink-0 flex-col overflow-hidden bg-white dark:bg-gray-900 md:w-[360px] md:border-r md:border-gray-200 md:dark:border-gray-800">
        <div className="px-4 py-3">
          <div className="mb-3 flex items-center justify-between gap-2">
            <SkeletonBone className="h-6 w-32" />
            <SkeletonBone className="h-8 w-8 shrink-0 !rounded-lg" />
          </div>
          <SkeletonBone className="h-10 w-full !rounded-lg" />
        </div>
        <ConversasListSkeleton />
      </div>
      <div className="app-theme-bg hidden min-w-0 flex-1 flex-col items-center justify-center md:flex">
        <SkeletonBone className="mb-6 h-24 w-24 !rounded-full" />
        <SkeletonBone className="mb-3 h-5 w-44" />
        <SkeletonBone className="h-3 w-64" />
      </div>
    </div>
  );
}
