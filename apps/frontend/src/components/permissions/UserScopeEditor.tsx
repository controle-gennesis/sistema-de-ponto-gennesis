'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { fetchEstrutura, scopeOptions, type ScopeItem } from '@/components/gestao-os/estruturaTypes';

/** Abrangência do usuário (req 06): partes da estrutura cujas OS ele pode ver. Vazia = vê tudo. */
export function UserScopeEditor({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const key = ['user-scope', userId];
  const { data: items } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/gestao-os/estrutura/scopes/${userId}`)).data?.data as ScopeItem[],
    enabled: !!userId
  });
  const { data: tree } = useQuery({ queryKey: ['gestao-os-estrutura'], queryFn: fetchEstrutura, retry: false });
  const options = useMemo(() => scopeOptions(tree), [tree]);
  const [pick, setPick] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async (next: Array<{ level: string; targetId: string }>, ok: string) => {
    setSaving(true);
    try {
      await api.put(`/gestao-os/estrutura/scopes/${userId}`, { items: next });
      await queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['gestao-os-estrutura'] });
      toast.success(ok);
    } catch (e) {
      toast.error((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'Não foi possível salvar a abrangência');
    } finally {
      setSaving(false);
    }
  };
  const current = (items ?? []).map((i) => ({ level: i.level, targetId: i.targetId }));
  const chosen = new Set(current.map((i) => `${i.level}:${i.targetId}`));

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
      <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">Abrangência (unidades que esta pessoa vê)</div>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
        Limita as OS, orçamentos, relatórios e documentos à parte da estrutura escolhida (e tudo que estiver abaixo dela). Os chamados que a
        própria pessoa abriu ou que estão com ela continuam visíveis. Sem nenhuma unidade = vê tudo, como hoje.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {items?.length ? (
          items.map((i) => (
            <span
              key={`${i.level}:${i.targetId}`}
              className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-800 dark:bg-blue-900/30 dark:text-blue-200"
            >
              {i.levelLabel}: {i.name}
              <button
                type="button"
                className="ml-1 text-blue-500 hover:text-red-600"
                title="Remover"
                disabled={saving}
                onClick={() =>
                  save(
                    current.filter((c) => !(c.level === i.level && c.targetId === i.targetId)),
                    current.length === 1 ? 'Abrangência removida: a pessoa volta a ver tudo' : 'Unidade removida da abrangência'
                  )
                }
              >
                ×
              </button>
            </span>
          ))
        ) : (
          <span className="rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-300">Sem restrição — vê todas as unidades</span>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          className="min-w-[280px] rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          value={pick}
          onChange={(e) => setPick(e.target.value)}
        >
          <option value="">Escolha um órgão, unidade ou prédio…</option>
          {options.filter((o) => !chosen.has(o.value)).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          disabled={!pick || saving}
          onClick={() => {
            const o = options.find((x) => x.value === pick);
            if (!o) return;
            void save([...current, { level: o.level, targetId: o.targetId }], 'Abrangência salva');
            setPick('');
          }}
        >
          Adicionar
        </button>
      </div>
    </div>
  );
}
