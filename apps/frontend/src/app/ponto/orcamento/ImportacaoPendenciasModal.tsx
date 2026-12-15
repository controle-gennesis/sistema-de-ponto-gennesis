'use client';

import React, { useSyncExternalStore } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import type { ItemPendenciaImportacao, PendenciaImportacao } from './orcamentoImportCpu';

/**
 * Guarda as pendências fora do componente: depois de importar, a tela pode navegar para outra rota
 * (e remontar a página), e a janela precisa continuar aberta até a pessoa fechar.
 */
let pendenciasAtuais: PendenciaImportacao[] | null = null;
const ouvintes = new Set<() => void>();

export function mostrarPendenciasDaImportacao(pendencias: PendenciaImportacao[] | undefined) {
  pendenciasAtuais = pendencias && pendencias.length > 0 ? pendencias : null;
  ouvintes.forEach((fn) => fn());
}

function fechar() {
  pendenciasAtuais = null;
  ouvintes.forEach((fn) => fn());
}

function assinar(fn: () => void) {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
}

const TEXTOS: Record<
  PendenciaImportacao['tipo'],
  { titulo: string; explicacao: string; oQueFazer: string }
> = {
  sem_composicao: {
    titulo: 'Itens sem composição (analítico)',
    explicacao:
      'Estes itens estão na aba do orçamento, mas a planilha não traz a composição deles nas abas CPU. Foram importados só com o preço, sem a lista de insumos (material, mão de obra, equipamento).',
    oQueFazer:
      'Se precisar do analítico, preencha a composição na planilha (na planilha costuma estar marcado como "INSERIR CPU") e importe de novo, ou monte o analítico direto no orçamento.',
  },
  memoria_diferente: {
    titulo: 'Memória de cálculo diferente da quantidade',
    explicacao:
      'Nestes itens, a soma das linhas da aba MEMORIAL DE CÁLCULO não é igual à quantidade da aba do orçamento. O sistema importou os dois do jeito que estão na planilha.',
    oQueFazer:
      'Confira qual valor está certo. Se for a memória, ajuste a quantidade do item. Se for a quantidade, corrija as linhas da memória.',
  },
  desconto_diferente: {
    titulo: 'Desconto diferente do esperado',
    explicacao:
      'O preço com desconto que está na planilha não bate com o que o sistema calcularia para estes itens, considerando os insumos que ficam fora do desconto.',
    oQueFazer: 'Confira o preço com desconto destes itens na planilha e no orçamento importado.',
  },
  total_diferente: {
    titulo: 'Total da planilha não fecha',
    explicacao: 'O total escrito no rodapé da planilha não é igual à soma dos itens.',
    oQueFazer: 'Confira se há itens ocultos por filtro, linhas apagadas ou um total desatualizado na planilha.',
  },
};

function LinhaDoItem({ item }: { item: ItemPendenciaImportacao }) {
  const origem = [item.codigo, item.banco].filter(Boolean).join(' · ');
  return (
    <li className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-800/60">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold text-gray-900 dark:text-gray-100">
          Item {item.numeroSistema || item.numeroPlanilha}
        </span>
        {item.numeroSistema && item.numeroSistema !== item.numeroPlanilha ? (
          <span className="text-xs text-gray-500 dark:text-gray-400">na planilha: {item.numeroPlanilha}</span>
        ) : null}
        {origem ? <span className="text-xs text-gray-500 dark:text-gray-400">{origem}</span> : null}
      </div>
      {item.descricao ? <p className="mt-0.5 text-gray-700 dark:text-gray-300">{item.descricao}</p> : null}
      {item.detalhe ? <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{item.detalhe}</p> : null}
    </li>
  );
}

export function ImportacaoPendenciasModal() {
  const pendencias = useSyncExternalStore(
    assinar,
    () => pendenciasAtuais,
    () => null
  );
  if (!pendencias) return null;
  const total = pendencias.reduce((s, p) => s + Math.max(p.itens.length, 1), 0);

  return (
    <Modal
      isOpen
      onClose={fechar}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-500" aria-hidden />
          Orçamento importado — vale conferir {total === 1 ? '1 ponto' : `${total} pontos`}
        </span>
      }
      footer={
        <button
          type="button"
          onClick={fechar}
          className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700"
        >
          Entendi
        </button>
      }
    >
      <div className="space-y-6">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          O orçamento foi criado normalmente. Durante a leitura da planilha o sistema encontrou os pontos abaixo, que
          vêm da própria planilha. Os números dos itens são os do sistema; entre parênteses, quando diferente, o número
          que o item tinha na planilha.
        </p>
        {pendencias.map((p, i) => {
          const t = TEXTOS[p.tipo];
          return (
            <section key={`${p.tipo}-${i}`} className="space-y-2">
              <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                {t.titulo}
                {p.itens.length > 0 ? (
                  <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    {p.itens.length}
                  </span>
                ) : null}
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-300">{p.mensagem ?? t.explicacao}</p>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                <strong className="font-semibold">O que fazer: </strong>
                {t.oQueFazer}
              </p>
              {p.itens.length > 0 ? (
                <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                  {p.itens.map((item) => (
                    <LinhaDoItem key={item.numeroPlanilha} item={item} />
                  ))}
                </ul>
              ) : null}
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
