'use client';

import React, { useMemo, useState } from 'react';
import { Lock, LockOpen } from 'lucide-react';
import toast from 'react-hot-toast';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';

/** Nível de acesso por arquivo (POC 1.10, req 32): cadeado, "Documento restrito" e tela de quem pode abrir. */

type FileAccessStatus = { restricted: boolean; canOpen: boolean; canManage: boolean };
type FileAccessDetail = {
  url: string;
  restricted: boolean;
  userIds: string[];
  positions: string[];
  branchIds: string[];
  createdByName: string | null;
  history: Array<{ at: string; byName: string | null; action: string; summary: string }>;
};
type FileAccessOptions = {
  users: Array<{ id: string; name: string; position: string | null }>;
  positions: string[];
  branches: Array<{ id: string; name: string }>;
};

/** Só arquivos da Gestão de OS têm nível de acesso. */
export function hasFileAccessControl(url?: string | null) {
  return !!url && url.includes('/uploads/gestao-os/');
}

export function useGestaoOsFileAccess(url?: string | null) {
  const enabled = hasFileAccessControl(url);
  const query = useQuery({
    queryKey: ['gestao-os-file-access', url],
    enabled,
    staleTime: 15_000,
    queryFn: async () => {
      const res = await api.post<{ success: boolean; data: Record<string, FileAccessStatus> }>(
        '/gestao-os/file-access/status',
        { urls: [url] }
      );
      return res.data.data?.[url as string] ?? { restricted: false, canOpen: true, canManage: false };
    },
  });
  return query.data ?? { restricted: false, canOpen: true, canManage: false };
}

export function RestrictedBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-1 text-[11px] font-medium text-gray-700 dark:bg-gray-700 dark:text-gray-200">
      <Lock className="h-3 w-3" />
      Documento restrito
    </span>
  );
}

/** Cadeado ao lado do arquivo: mostra se é restrito e, para quem pode, abre a escolha de quem acessa. */
export function GestaoOsFileAccessButton({ url, status }: { url: string; status: FileAccessStatus }) {
  const [open, setOpen] = useState(false);
  if (!status.canManage) return null;
  return (
    <>
      <button
        type="button"
        title={status.restricted ? 'Acesso restrito — alterar quem pode abrir' : 'Restringir quem pode abrir'}
        aria-label="Nível de acesso do arquivo"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center justify-center rounded-md p-1.5 transition-colors hover:bg-gray-100 dark:hover:bg-gray-700 ${
          status.restricted ? 'text-red-600 dark:text-red-400' : 'text-gray-400'
        }`}
      >
        {status.restricted ? <Lock className="h-5 w-5" /> : <LockOpen className="h-5 w-5" />}
      </button>
      {open ? <FileAccessModal url={url} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

function FileAccessModal({ url, onClose }: { url: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [restricted, setRestricted] = useState<boolean | null>(null);
  const [userIds, setUserIds] = useState<string[] | null>(null);
  const [positions, setPositions] = useState<string[] | null>(null);
  const [branchIds, setBranchIds] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');

  const detail = useQuery({
    queryKey: ['gestao-os-file-access-detail', url],
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    queryFn: async () =>
      (await api.post<{ success: boolean; data: FileAccessDetail }>('/gestao-os/file-access/detail', { url })).data
        .data,
  });
  const options = useQuery({
    queryKey: ['gestao-os-file-access-options'],
    staleTime: 60_000,
    queryFn: async () =>
      (await api.get<{ success: boolean; data: FileAccessOptions }>('/gestao-os/file-access/options')).data.data,
  });

  const curRestricted = restricted ?? detail.data?.restricted ?? false;
  const curUsers = userIds ?? detail.data?.userIds ?? [];
  const curPositions = positions ?? detail.data?.positions ?? [];
  const curBranches = branchIds ?? detail.data?.branchIds ?? [];

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = options.data?.users ?? [];
    const list = q ? all.filter((u) => u.name.toLowerCase().includes(q)) : all;
    return list.slice(0, 80);
  }, [options.data, search]);

  const save = useMutation({
    mutationFn: async () =>
      api.put('/gestao-os/file-access', {
        url,
        restricted: curRestricted,
        userIds: curUsers,
        positions: curPositions,
        branchIds: curBranches,
      }),
    onSuccess: () => {
      toast.success(curRestricted ? 'Acesso restrito salvo.' : 'Arquivo liberado para quem vê a OS.');
      void queryClient.invalidateQueries({ queryKey: ['gestao-os-file-access'] });
      void queryClient.invalidateQueries({ queryKey: ['gestao-os-file-access-detail', url] });
      onClose();
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string; error?: string } } })?.response?.data;
      toast.error(msg?.message || msg?.error || 'Não foi possível salvar o acesso.');
    },
  });

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium ${
      active
        ? 'border-red-600 bg-red-600 text-white'
        : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'
    }`;

  return (
    <Modal isOpen onClose={onClose} title="Quem pode abrir este arquivo" size="lg">
      {detail.isLoading || !detail.data ? (
        <p className="p-6 text-sm text-gray-500">Carregando…</p>
      ) : (
        <div className="space-y-4">
          <label className="flex items-start gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-red-600"
              checked={curRestricted}
              onChange={(e) => setRestricted(e.target.checked)}
            />
            <span className="text-sm">
              <span className="font-medium text-gray-900 dark:text-gray-100">Documento restrito</span>
              <span className="mt-0.5 block text-xs text-gray-500">
                Só abre quem for liberado abaixo, quem enviou o arquivo, o administrador e o gestor. Sem marcar, quem
                vê a OS abre o arquivo.
              </span>
            </span>
          </label>

          {curRestricted ? (
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">Usuários liberados</p>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar pelo nome"
                  className="mb-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800"
                />
                <div className="max-h-44 space-y-0.5 overflow-y-auto rounded-lg border border-gray-200 p-1 dark:border-gray-700">
                  {options.isLoading ? <p className="p-2 text-xs text-gray-500">Carregando…</p> : null}
                  {filteredUsers.map((u) => (
                    <label
                      key={u.id}
                      className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-gray-50 dark:hover:bg-gray-700/50"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-red-600"
                        checked={curUsers.includes(u.id)}
                        onChange={() => setUserIds(toggle(curUsers, u.id))}
                      />
                      <span className="truncate">{u.name}</span>
                      {u.position ? <span className="shrink-0 text-xs text-gray-500">{u.position}</span> : null}
                    </label>
                  ))}
                </div>
                {curUsers.length ? (
                  <p className="mt-1 text-xs text-gray-500">{curUsers.length} usuário(s) marcado(s)</p>
                ) : null}
              </div>

              <div>
                <p className="mb-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">Cargos liberados</p>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {(options.data?.positions ?? []).map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={chip(curPositions.includes(p))}
                      onClick={() => setPositions(toggle(curPositions, p))}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {(options.data?.branches ?? []).length ? (
                <div>
                  <p className="mb-1.5 text-sm font-medium text-gray-900 dark:text-gray-100">Unidades liberadas</p>
                  <p className="mb-1.5 text-xs text-gray-500">
                    Vale para quem tem abrangência que alcança prédios da unidade.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(options.data?.branches ?? []).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        className={chip(curBranches.includes(b.id))}
                        onClick={() => setBranchIds(toggle(curBranches, b.id))}
                      >
                        {b.name}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {detail.data.history.length ? (
            <div>
              <p className="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">Histórico</p>
              <ul className="max-h-28 space-y-0.5 overflow-y-auto text-xs text-gray-500">
                {detail.data.history.map((h, i) => (
                  <li key={i}>
                    {new Date(h.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })} ·{' '}
                    {h.byName || '—'} · {h.summary}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={save.isPending}
              onClick={() => save.mutate()}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
            >
              {save.isPending ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
