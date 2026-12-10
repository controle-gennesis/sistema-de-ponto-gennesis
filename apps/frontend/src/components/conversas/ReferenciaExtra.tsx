'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ClipboardList, FileSpreadsheet, Search } from 'lucide-react';
import api from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { dinheiro, rotuloStatusFicha, rotuloStatusOrcamento, type ChatExtra, type NovoExtra } from './chatExtras';

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const semAcento = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Props = { enviando: boolean; onEnviar: (extra: NovoExtra) => void };

function Lista({ carregando, vazio, children }: { carregando: boolean; vazio: boolean; children: ReactNode }) {
  return (
    <div className="h-80 overflow-y-auto">
      {children}
      {carregando && <p className="py-6 text-center text-sm text-gray-500">Carregando…</p>}
      {!carregando && vazio && <p className="py-6 text-center text-sm text-gray-500">Nada encontrado</p>}
    </div>
  );
}

function Busca({ valor, onChange, placeholder }: { valor: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
      <input className={`${campo} pl-9`} value={valor} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} autoFocus />
    </div>
  );
}

const linha = 'flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-gray-50 disabled:opacity-60 dark:hover:bg-gray-800';

type OrcamentoLinha = { contractId: string; orcamentoId: string; nome: string; contrato: string; status: string | null; total: number | null };

export function EscolherOrcamento({ enviando, onEnviar }: Props) {
  const [busca, setBusca] = useState('');
  const { canAccessContractOrcamentoTab, isAdministrator, isLoading: carregandoPermissoes } = usePermissions();
  const { data = [], isLoading: carregandoLista } = useQuery({
    queryKey: ['chat-referencia-orcamentos', isAdministrator],
    enabled: !carregandoPermissoes,
    staleTime: 60_000,
    queryFn: async () => {
      const res = await api.get('/contracts', { params: { limit: 500 } });
      const bruto = res.data?.data ?? res.data;
      // Mesma regra da lista de Orçamentos: só contratos liberados para a pessoa.
      const contratos = (Array.isArray(bruto) ? bruto : []).filter(
        (c: { id?: string; costCenterId?: string }) =>
          c?.id && c.costCenterId && (isAdministrator || canAccessContractOrcamentoTab(c.id)),
      );
      // Contratos sem permissão respondem erro e ficam de fora.
      const resultados = await Promise.allSettled(
        contratos.map(async (c: { id: string; costCenterId: string; name?: string; number?: string }) => {
          const r = await api.get(`/orcamento/${c.costCenterId}`, { timeout: 60_000 });
          const lista = Array.isArray(r.data?.orcamentos) ? r.data.orcamentos : [];
          return lista.map(
            (o: { id: string; nome: string; statusAprovacao?: string; totalComBdi?: number; updatedAt?: string; familiaId?: string; versao?: number }): OrcamentoLinha & { em: string; familia: string; versao: number } => ({
              contractId: c.id,
              orcamentoId: o.id,
              nome: o.nome,
              contrato: (c.name || c.number || '').trim(),
              status: o.statusAprovacao ?? null,
              total: typeof o.totalComBdi === 'number' ? o.totalComBdi : null,
              em: o.updatedAt ?? '',
              familia: typeof o.familiaId === 'string' && o.familiaId.trim() ? o.familiaId.trim() : o.id,
              versao: Number.isFinite(Number(o.versao)) && Number(o.versao) >= 1 ? Math.floor(Number(o.versao)) : 1,
            }),
          );
        }),
      );
      // Um centro de custo em dois contratos não repete o orçamento.
      const vistos = new Set<string>();
      const ccPorContrato = new Map<string, string>(contratos.map((c: { id: string; costCenterId: string }) => [c.id, c.costCenterId]));
      const unicos = resultados
        .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
        .filter((o) => {
          const chave = `${ccPorContrato.get(o.contractId)}::${o.orcamentoId}`;
          if (vistos.has(chave)) return false;
          vistos.add(chave);
          return true;
        });
      // Como na página de Orçamentos: uma linha por orçamento, só a revisão mais recente.
      const atuais = new Map<string, (typeof unicos)[number]>();
      for (const o of unicos) {
        const chave = `${ccPorContrato.get(o.contractId)}::${o.familia}`;
        const atual = atuais.get(chave);
        if (!atual || o.versao > atual.versao) atuais.set(chave, o);
      }
      return [...atuais.values()].sort((a, b) => b.em.localeCompare(a.em));
    },
  });
  const isLoading = carregandoPermissoes || carregandoLista;
  const visiveis = data.filter((o) => semAcento(`${o.nome} ${o.contrato}`).includes(semAcento(busca)));

  return (
    <div className="space-y-3">
      <Busca valor={busca} onChange={setBusca} placeholder="Buscar orçamento ou contrato..." />
      <Lista carregando={isLoading} vazio={!visiveis.length}>
        {visiveis.slice(0, 100).map((o) => (
          <button
            key={`${o.contractId}-${o.orcamentoId}`}
            type="button"
            disabled={enviando}
            onClick={() => onEnviar({ type: 'orcamento', contractId: o.contractId, orcamentoId: o.orcamentoId })}
            className={linha}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-900/30">
              <FileSpreadsheet size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">{o.nome}</span>
              <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                {[o.contrato, rotuloStatusOrcamento(o.status)].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
        ))}
      </Lista>
    </div>
  );
}

type FichaLinha = {
  id: string;
  displayNumber?: number | null;
  codFichaDemanda?: string | null;
  obra?: string | null;
  status: string;
  purchaseStatus?: string | null;
  contrato?: { name?: string } | null;
};

export function EscolherFicha({ enviando, onEnviar }: Props) {
  const [busca, setBusca] = useState('');
  const { data = [], isLoading } = useQuery({
    queryKey: ['chat-referencia-fichas'],
    staleTime: 60_000,
    queryFn: async () => {
      const res = await api.get('/demand-sheet-approvals');
      return (res.data?.data ?? []) as FichaLinha[];
    },
  });
  const visiveis = data.filter((f) =>
    semAcento(`${f.displayNumber ?? ''} ${f.codFichaDemanda ?? ''} ${f.obra ?? ''} ${f.contrato?.name ?? ''}`).includes(semAcento(busca)),
  );

  return (
    <div className="space-y-3">
      <Busca valor={busca} onChange={setBusca} placeholder="Buscar por número, código ou obra..." />
      <Lista carregando={isLoading} vazio={!visiveis.length}>
        {visiveis.slice(0, 100).map((f) => (
          <button key={f.id} type="button" disabled={enviando} onClick={() => onEnviar({ type: 'ficha', id: f.id })} className={linha}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 dark:bg-red-900/30">
              <ClipboardList size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                {f.displayNumber ? `#${f.displayNumber} · ` : ''}
                {f.codFichaDemanda || 'Ficha de demanda'}
              </span>
              <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                {[f.obra, rotuloStatusFicha(f.status, f.purchaseStatus ?? null)].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
        ))}
      </Lista>
    </div>
  );
}

/** Cartão no balão: abre o orçamento ou a ficha no sistema. */
export function CartaoReferencia({ extra, isOwn, meta }: { extra: Extract<ChatExtra, { type: 'orcamento' | 'ficha' }>; isOwn: boolean; meta?: ReactNode }) {
  const router = useRouter();
  const orcamento = extra.type === 'orcamento';
  const titulo = orcamento ? extra.nome : `${extra.numero ? `#${extra.numero} - ` : ''}${extra.codigo}`;
  const linhas = orcamento
    ? [extra.contrato, extra.total != null ? dinheiro(extra.total) : '']
    : [extra.obra, dinheiro(extra.custo)];
  const Icone = orcamento ? FileSpreadsheet : ClipboardList;
  const abrir = () => router.push(orcamento ? `/ponto/orcamentos/${extra.contractId}/${extra.orcamentoId}` : `/ponto/fds-aprovadas/${extra.id}`);

  return (
    <div className="w-max min-w-[min(240px,100%)] max-w-full text-sm" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={abrir}
        title={orcamento ? 'Abrir orçamento' : 'Abrir ficha de demanda'}
        className="relative flex w-full items-start gap-3 rounded-[9px] bg-black/[0.05] p-2.5 text-left hover:bg-black/[0.08] dark:bg-black/20"
      >
        <span
          className={clsx(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-white/75 dark:bg-white/10',
            isOwn ? 'text-[color:var(--chat-destaque,#dc2626)]' : 'text-red-600',
          )}
        >
          <Icone size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase opacity-70">{orcamento ? 'Orçamento' : 'Ficha de demanda'}</span>
          <span className="line-clamp-2 block text-[15px] font-bold leading-snug [overflow-wrap:anywhere]">{titulo}</span>
          {linhas.filter(Boolean).map((l, i, todas) => (
            <span key={i} className={clsx('block truncate text-xs opacity-75', meta && i === todas.length - 1 && 'pr-14')}>
              {l}
            </span>
          ))}
        </span>
        {meta && <span className="absolute bottom-1 right-2 inline-flex items-center gap-1 text-[11px] leading-none">{meta}</span>}
      </button>
    </div>
  );
}
