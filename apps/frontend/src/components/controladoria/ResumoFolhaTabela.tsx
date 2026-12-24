'use client';

import React, { useState } from 'react';
import { Wallet } from 'lucide-react';
import { CadastroListEmpty, CadastroListSummary } from '@/components/ui/CadastroListSummary';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { getListTableRowClassName, ListRowNavigableLabel } from '@/components/ui/listTableUi';
import { Modal } from '@/components/ui/Modal';
import type { EventoResumo, ResumoDimensao } from '@/lib/previaFolhaResumo';

/**
 * Resumo da Folha de Pagamento (por empresa, polo ou centro de custo) com os eventos ao clicar.
 * Usado na Folha de Pagamento e no Controladoria Gennesis.
 */
const fmtMoeda = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** «01 - GENNESIS» → «GENNESIS». */
const semCodigo = (v: string) => v.replace(/^\s*[A-Z0-9]{1,6}\s+-\s+/i, '').trim();

function EventosDaLinha({
  eventos,
  resultado,
  colaboradores,
}: {
  eventos: EventoResumo[];
  resultado: number;
  colaboradores: number;
}) {
  const moeda = (n: number) => (n < 0 ? '- ' : '') + 'R$ ' + fmtMoeda(Math.abs(n));
  const proventos = eventos.filter((e) => e.tipo === 'P');
  const descontos = eventos.filter((e) => e.tipo === 'D');
  const soma = (l: EventoResumo[]) => l.reduce((s, e) => s + e.valor, 0);
  const cartoes = [
    { rotulo: 'Colaboradores', valor: colaboradores.toLocaleString('pt-BR'), cor: 'text-gray-900 dark:text-white' },
    { rotulo: 'Proventos', valor: moeda(soma(proventos)), cor: 'text-emerald-600 dark:text-emerald-400' },
    { rotulo: 'Descontos', valor: moeda(soma(descontos)), cor: 'text-red-600 dark:text-red-400' },
    { rotulo: 'Resultado', valor: moeda(resultado), cor: 'text-gray-900 dark:text-white' },
  ];
  const bloco = (titulo: string, lista: EventoResumo[], ponto: string) => (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-2 border-b border-gray-200 pb-2 dark:border-gray-700">
        <span className={'h-2.5 w-2.5 rounded-full ' + ponto} aria-hidden />
        <h4 className="text-sm font-semibold text-gray-900 dark:text-white">{titulo}</h4>
        <span className="text-xs text-gray-500 dark:text-gray-400">{lista.length}</span>
      </div>
      {lista.length ? (
        <ul className="divide-y divide-gray-100 dark:divide-gray-700/70">
          {lista.map((e) => (
            <li key={e.nome} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 truncate text-gray-600 dark:text-gray-300" title={e.nome}>
                {semCodigo(e.nome)}
              </span>
              <span className="shrink-0 font-medium tabular-nums text-gray-900 dark:text-gray-100">{moeda(e.valor)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-3 text-sm text-gray-500 dark:text-gray-400">Nenhum evento.</p>
      )}
    </div>
  );
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cartoes.map((c) => (
          <div key={c.rotulo} className="min-w-0 rounded-lg border border-gray-200 px-4 py-3 dark:border-gray-700">
            <p className="text-[11px] font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">{c.rotulo}</p>
            <p className={'mt-0.5 truncate text-base font-bold tabular-nums ' + c.cor} title={c.valor}>
              {c.valor}
            </p>
          </div>
        ))}
      </div>
      <div className="grid items-start gap-6 md:grid-cols-2">
        {bloco('Proventos', proventos, 'bg-emerald-500')}
        {bloco('Descontos', descontos, 'bg-red-500')}
      </div>
    </div>
  );
}

export function ResumoFolhaTabela({
  dados,
  coluna,
  busca,
}: {
  dados: ResumoDimensao;
  coluna: string;
  busca: string;
}) {
  const [abertaNome, setAbertaNome] = useState<string | null>(null);
  const detalhe = dados.linhas.find((l) => l.nome === abertaNome) ?? null;
  const moeda = (n: number) => `R$ ${fmtMoeda(n)}`;
  const maior = Math.max(1, ...dados.linhas.map((l) => Math.abs(l.resultado)));
  const termo = busca.trim().toLowerCase();
  // A posição (ID) é a do ranking completo, mesmo quando a busca esconde linhas.
  const linhas = dados.linhas
    .map((l, i) => ({ ...l, posicao: i + 1 }))
    .filter((l) => !termo || l.nome.toLowerCase().includes(termo));
  if (linhas.length === 0) {
    return <CadastroListEmpty icon={Wallet} title="Nenhum registro encontrado" hint="Tente ajustar a busca ou os filtros." />;
  }
  return (
    <>
      <CadastroListSummary
        startItem={1}
        endItem={linhas.length}
        total={linhas.length}
        itemLabel="linha"
        itemLabelPlural="linhas"
        currentPage={1}
        totalPages={1}
      />
      <div className={cadastroListClasses.tableScroll}>
        <table className={cadastroListClasses.table} data-cc-skip-column-customizer="1">
          <thead className="border-b border-gray-200 dark:border-gray-700">
            <tr>
              <th className={`${cadastroListClasses.th} text-center`} style={{ width: '5rem' }}>ID</th>
              <th className={`${cadastroListClasses.th} text-left`}>{coluna}</th>
              <th className={`${cadastroListClasses.th} text-center`}>Colaboradores</th>
              <th className={`${cadastroListClasses.th} text-right`}>Resultado da folha</th>
              <th className={`${cadastroListClasses.th} text-left`}>% do total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
            {linhas.map((l) => (
                  <tr key={l.nome} onClick={() => setAbertaNome(l.nome)} className={getListTableRowClassName(true)}>
                    <td className={`${cadastroListClasses.tdMono} text-center`}>{l.posicao}</td>
                    <td className="px-3 py-4 sm:px-6">
                      <ListRowNavigableLabel className="font-medium">{l.nome}</ListRowNavigableLabel>
                    </td>
                    <td className={`${cadastroListClasses.td} text-center tabular-nums`}>
                      {l.colaboradores.toLocaleString('pt-BR')}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-4 text-right text-sm font-medium tabular-nums sm:px-6 ${
                        l.resultado < 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-gray-100'
                      }`}
                    >
                      {moeda(l.resultado)}
                    </td>
                    <td className="px-3 py-4 sm:px-6">
                      <div className="flex min-w-[160px] items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                          <div
                            className="h-full rounded-full bg-red-500"
                            style={{ width: `${Math.min(100, (Math.abs(l.resultado) / maior) * 100)}%` }}
                          />
                        </div>
                        <span className="w-14 text-right text-sm tabular-nums text-gray-600 dark:text-gray-300">
                          {l.pct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
                        </span>
                      </div>
                    </td>
                  </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal isOpen={detalhe !== null} onClose={() => setAbertaNome(null)} title={detalhe?.nome ?? ''} size="5xl">
        {detalhe ? (
          <EventosDaLinha eventos={detalhe.eventos} resultado={detalhe.resultado} colaboradores={detalhe.colaboradores} />
        ) : null}
      </Modal>
    </>
  );
}
