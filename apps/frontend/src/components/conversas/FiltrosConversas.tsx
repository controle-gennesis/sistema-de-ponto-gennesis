'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { Check, ChevronDown, Pencil, Plus, Search } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { textMatchesSearch } from '@/lib/normalizeSearchText';
import { usePreferenciaSincronizada } from '@/lib/chatRecursos';

export type ListaConversas = { id: string; nome: string; chatIds: string[] };
/** 'tudo', 'naoLidas', 'favoritas', 'grupos' ou 'lista:<id>'. */
export type FiltroConversas = string;

/** Listas criadas pela pessoa; iguais no site e no celular. */
export function useListasConversas(userId: string | undefined) {
  const [listas, setListas] = useState<ListaConversas[]>([]);
  const chave = userId ? `chat-listas:${userId}` : null;

  useEffect(() => {
    if (!chave) return;
    try {
      const salvas = JSON.parse(localStorage.getItem(chave) || '[]');
      setListas(Array.isArray(salvas) ? salvas : []);
    } catch {
      setListas([]);
    }
  }, [chave]);

  const gravar = (novas: ListaConversas[]) => {
    setListas(novas);
    try {
      if (chave) localStorage.setItem(chave, JSON.stringify(novas));
    } catch {
      // Sem armazenamento disponível, vale só até recarregar.
    }
  };

  usePreferenciaSincronizada<ListaConversas>('lists', listas, gravar, !!userId);

  return {
    listas,
    salvarLista: (lista: ListaConversas) =>
      gravar(
        listas.some((l) => l.id === lista.id)
          ? listas.map((l) => (l.id === lista.id ? lista : l))
          : [...listas, lista]
      ),
    excluirLista: (id: string) => gravar(listas.filter((l) => l.id !== id)),
  };
}

const chip = (ativo: boolean) =>
  clsx(
    'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-sm font-semibold transition-colors',
    // Mesmo vermelho cheio do chat no celular.
    ativo
      ? 'border-[#ce3736] bg-[#ce3736] text-white dark:border-[#ef4444] dark:bg-[#ef4444]'
      : 'border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800'
  );

const itemMenu =
  'flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70';

export function FiltrosConversas({
  filtro,
  onFiltro,
  totais,
  listas,
  onSalvarLista,
  onExcluirLista,
  conversas,
}: {
  filtro: FiltroConversas;
  onFiltro: (f: FiltroConversas) => void;
  /** Quantas conversas cada filtro mostra. */
  totais: Record<string, number>;
  listas: ListaConversas[];
  onSalvarLista: (l: ListaConversas) => void;
  onExcluirLista: (id: string) => void;
  conversas: { id: string; nome: string }[];
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const [edicao, setEdicao] = useState<ListaConversas | null>(null);
  const [busca, setBusca] = useState('');

  // Todos os filtros em ordem; os que não couberem na largura vão para o menu.
  const filtros = [
    { valor: 'tudo', rotulo: 'Tudo' },
    { valor: 'naoLidas', rotulo: 'Não lidas' },
    { valor: 'favoritas', rotulo: 'Favoritas' },
    { valor: 'grupos', rotulo: 'Grupos' },
    ...listas.map((l) => ({ valor: `lista:${l.id}`, rotulo: l.nome })),
  ].map((f) => ({ ...f, total: totais[f.valor] ?? 0 }));

  const linhaRef = useRef<HTMLDivElement>(null);
  const medidaRef = useRef<HTMLDivElement>(null);
  const [cabem, setCabem] = useState(3);
  const assinatura = filtros.map((f) => f.rotulo + f.total).join('|');

  useLayoutEffect(() => {
    const linha = linhaRef.current;
    const medida = medidaRef.current;
    if (!linha || !medida) return;
    const medir = () => {
      // Sobra para a bolinha do menu e o espaço antes dela.
      const disponivel = linha.clientWidth - 38;
      let usado = 0;
      let quantos = 0;
      for (const el of Array.from(medida.children) as HTMLElement[]) {
        usado += el.offsetWidth + (quantos ? 8 : 0);
        if (usado > disponivel) break;
        quantos += 1;
      }
      setCabem(quantos);
    };
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(linha);
    return () => observador.disconnect();
  }, [assinatura]);

  const visiveis = filtros.slice(0, cabem);
  const escondidos = filtros.slice(cabem);
  const noMenu = escondidos.some((f) => f.valor === filtro);
  // No menu: os que não couberam e todas as listas (para poder editar).
  const doMenu = filtros.filter((f, i) => i >= cabem || f.valor.startsWith('lista:'));
  const editandoExistente = Boolean(edicao && listas.some((l) => l.id === edicao.id));

  const escolher = (f: FiltroConversas) => {
    onFiltro(f);
    setMenuAberto(false);
  };

  const abrirEdicao = (lista: ListaConversas) => {
    setBusca('');
    setEdicao(lista);
    setMenuAberto(false);
  };

  const alternar = (id: string) =>
    setEdicao((atual) =>
      atual
        ? {
            ...atual,
            chatIds: atual.chatIds.includes(id)
              ? atual.chatIds.filter((c) => c !== id)
              : [...atual.chatIds, id],
          }
        : atual
    );

  const salvar = () => {
    if (!edicao || !edicao.nome.trim()) return;
    onSalvarLista({ ...edicao, nome: edicao.nome.trim() });
    onFiltro(`lista:${edicao.id}`);
    setEdicao(null);
  };

  return (
    <div ref={linhaRef} className="mt-3 flex items-center gap-2">
      {/* Cópia invisível, só para medir a largura de cada filtro. */}
      <div ref={medidaRef} aria-hidden className="pointer-events-none invisible fixed left-0 top-0 flex gap-2">
        {filtros.map((f) => (
          <span key={f.valor} className={chip(false)}>
            {f.rotulo}
            <span className="text-xs font-bold">{f.total}</span>
          </span>
        ))}
      </div>
      {visiveis.map((f) => (
        <button
          key={f.valor}
          type="button"
          aria-pressed={filtro === f.valor}
          onClick={() => onFiltro(f.valor)}
          className={chip(filtro === f.valor)}
        >
          {f.rotulo}
          <span className={clsx('text-xs font-bold', filtro === f.valor && 'text-white/85')}>{f.total}</span>
        </button>
      ))}

      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setMenuAberto((v) => !v)}
          className={clsx(chip(noMenu), 'flex h-[30px] w-[30px] items-center justify-center !px-0')}
          aria-label="Mais filtros"
          aria-expanded={menuAberto}
        >
          <ChevronDown size={16} />
        </button>
        {menuAberto && (
          <>
            <div className="fixed inset-0 z-[60]" onClick={() => setMenuAberto(false)} />
            <div
              role="menu"
              className="absolute right-0 top-[calc(100%+6px)] z-[61] w-52 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:border-gray-600 dark:bg-gray-800"
            >
              {doMenu.map((f) => {
                const lista = listas.find((l) => f.valor === `lista:${l.id}`);
                return (
                  <div key={f.valor} className="flex items-center">
                    <button type="button" role="menuitem" className={itemMenu} onClick={() => escolher(f.valor)}>
                      <span className="flex-1 truncate">{f.rotulo}</span>
                      <span className="text-xs text-gray-500">{f.total}</span>
                    </button>
                    {lista && (
                      <button
                        type="button"
                        onClick={() => abrirEdicao(lista)}
                        className="mr-2 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700"
                        aria-label={`Editar a lista ${lista.nome}`}
                        title="Editar lista"
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
              {doMenu.length > 0 && <div className="mx-4 my-1 h-px bg-gray-100 dark:bg-gray-700" />}
              <button
                type="button"
                role="menuitem"
                className={clsx(itemMenu, 'w-full')}
                onClick={() => abrirEdicao({ id: String(Date.now()), nome: '', chatIds: [] })}
              >
                <Plus size={16} className="text-gray-500" />
                Nova lista
              </button>
            </div>
          </>
        )}
      </div>

      <Modal
        isOpen={Boolean(edicao)}
        onClose={() => setEdicao(null)}
        title={editandoExistente ? 'Editar lista' : 'Nova lista'}
        size="md"
        elevated
        footer={
          <>
            {editandoExistente && (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  if (!edicao || !confirm(`Excluir a lista "${edicao.nome}"?`)) return;
                  onExcluirLista(edicao.id);
                  if (filtro === `lista:${edicao.id}`) onFiltro('tudo');
                  setEdicao(null);
                }}
              >
                Excluir lista
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => setEdicao(null)}>
              Cancelar
            </Button>
            <Button type="button" variant="error" disabled={!edicao?.nome.trim()} onClick={salvar}>
              Salvar
            </Button>
          </>
        }
      >
        <input
          type="text"
          autoFocus
          maxLength={30}
          value={edicao?.nome ?? ''}
          onChange={(e) => setEdicao((a) => (a ? { ...a, nome: e.target.value } : a))}
          placeholder="Nome da lista"
          className="mb-3 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-red-500 focus:ring-2 focus:ring-red-500/30 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        />
        <div className="relative mb-2">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar conversa..."
            className="w-full rounded-lg border border-transparent bg-gray-100 py-2 pl-9 pr-3 text-sm text-gray-900 outline-none placeholder:text-gray-500 focus:border-red-500/50 focus:ring-2 focus:ring-red-500/30 dark:bg-gray-700/60 dark:text-gray-100"
          />
        </div>
        <div className="h-[35vh] overflow-y-auto">
          {conversas
            .filter((c) => textMatchesSearch(c.nome, busca))
            .map((c) => {
              const marcada = Boolean(edicao?.chatIds.includes(c.id));
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={marcada}
                  onClick={() => alternar(c.id)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/50"
                >
                  <span
                    className={clsx(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded border-2',
                      marcada ? 'border-red-600 bg-red-600 text-white' : 'border-gray-300 dark:border-gray-600'
                    )}
                  >
                    {marcada && <Check size={13} strokeWidth={3} />}
                  </span>
                  <span className="truncate">{c.nome}</span>
                </button>
              );
            })}
        </div>
      </Modal>
    </div>
  );
}
