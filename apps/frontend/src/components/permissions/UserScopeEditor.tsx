'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { MapPin, Plus, X } from 'lucide-react';
import api from '@/lib/api';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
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
    <Card className={cadastroListClasses.card}>
      <CardHeader className={cadastroListClasses.cardHeader}>
        <div className={cadastroListClasses.cardHeaderRow}>
          <div className={cadastroListClasses.cardHeaderIconRow}>
            <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
              <MapPin className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Abrangência</h3>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Limita OS, orçamentos, relatórios e documentos às unidades escolhidas. Sem nenhuma, a pessoa vê tudo.
              </p>
            </div>
          </div>
          <div className="flex w-full flex-shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            <div className="min-w-0 flex-1 basis-full sm:w-[320px] sm:flex-none sm:basis-auto">
              <StringSingleSelectDropdown
                value={pick}
                onChange={setPick}
                options={labeledToSelectOptions(options.filter((o) => !chosen.has(o.value)).map((o) => ({ value: o.value, label: o.label })))}
                placeholder="Escolha um órgão, unidade ou prédio"
                emptyOptionLabel="Escolha um órgão, unidade ou prédio"
              />
            </div>
            <button
              type="button"
              className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
              disabled={!pick || saving}
              onClick={() => {
                const o = options.find((x) => x.value === pick);
                if (!o) return;
                void save([...current, { level: o.level, targetId: o.targetId }], 'Abrangência salva');
                setPick('');
              }}
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>Adicionar</span>
            </button>
          </div>
        </div>
      </CardHeader>
      <CardContent className={cadastroListClasses.cardContent}>
        <div className="flex flex-wrap items-center gap-2">
          {items?.length ? (
            items.map((i) => (
              <span
                key={`${i.level}:${i.targetId}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 py-1 pl-3 pr-2 text-xs font-semibold text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300"
              >
                {i.levelLabel}: {i.name}
                <button
                  type="button"
                  className="rounded-full p-0.5 hover:bg-red-100 dark:hover:bg-red-900/40"
                  title="Remover"
                  aria-label="Remover unidade"
                  disabled={saving}
                  onClick={() =>
                    save(
                      current.filter((c) => !(c.level === i.level && c.targetId === i.targetId)),
                      current.length === 1 ? 'Abrangência removida: a pessoa volta a ver tudo' : 'Unidade removida da abrangência'
                    )
                  }
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))
          ) : (
            <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
              Todas as unidades
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
