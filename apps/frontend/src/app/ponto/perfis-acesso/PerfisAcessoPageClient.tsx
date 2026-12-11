'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import {
  UserPermissionsEditor,
  UserPermissionsTabBar,
  type PermissionEditorTab
} from '@/components/permissions/UserPermissionsEditor';
import api from '@/lib/api';

/** Perfis de acesso (req 05): perfis com nome, as permissões de cada um e os usuários ligados. */

type Profile = {
  id: string;
  name: string;
  description: string | null;
  isExample: boolean;
  memberCount: number;
  customizedCount: number;
  moduleCount: number;
  updatedAt: string;
  updatedByName: string | null;
  appliedAt: string | null;
  pendingApply: boolean;
};
type Member = {
  userId: string;
  name: string;
  email: string;
  position: string | null;
  registration: string | null;
  isActive: boolean;
  customized: boolean;
  linkedAt: string;
  linkedByName: string | null;
};
type UserRow = { id: string; name: string; email: string; employee?: { position?: string | null } | null };

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400';
const btn = 'rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50';
const btnPrimary = `${btn} bg-blue-600 text-white hover:bg-blue-700`;
const btnGhost = `${btn} border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700`;
const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
const dateBr = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

export default function PerfisAcessoPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };
  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  const { data: profiles, isLoading, error } = useQuery({
    queryKey: ['access-profiles'],
    queryFn: async () => (await api.get('/permissions/profiles')).data?.data as Profile[],
    retry: false
  });
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const fromUrl = searchParams?.get('perfil');
    if (fromUrl) setOpenId(fromUrl);
  }, [searchParams]);
  const [creating, setCreating] = useState(false);
  const open = profiles?.find((p) => p.id === openId) ?? null;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['access-profiles'] });

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;

  return (
    <ProtectedRoute route="/ponto/perfis-acesso">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          {open ? (
            <ProfileDetail profile={open} onBack={() => setOpenId(null)} onChanged={refresh} />
          ) : (
            <>
              <ListPageHeader
                title="Perfis de acesso"
                description="Crie perfis com nome (ex.: Fiscal, Aprovador), defina o que cada um pode consultar, incluir, alterar e aprovar, e ligue os usuários ao perfil."
              />
              <div className="flex justify-end">
                <button type="button" className={btnPrimary} onClick={() => setCreating(true)}>
                  Novo perfil
                </button>
              </div>
              {creating ? (
                <NewProfileForm
                  profiles={profiles ?? []}
                  onCancel={() => setCreating(false)}
                  onCreated={(id) => {
                    setCreating(false);
                    refresh();
                    setOpenId(id);
                  }}
                />
              ) : null}
              {isLoading ? (
                <Loading message="Carregando perfis..." />
              ) : error ? (
                <p className="text-sm text-red-600">{errMsg(error, 'Não foi possível carregar os perfis.')}</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
                  <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-700">
                    <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500 dark:bg-gray-800 dark:text-gray-400">
                      <tr>
                        <th className="px-4 py-3">Perfil</th>
                        <th className="px-4 py-3">Permissões</th>
                        <th className="px-4 py-3">Usuários</th>
                        <th className="px-4 py-3">Última alteração</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-gray-900">
                      {(profiles ?? []).map((p) => (
                        <tr
                          key={p.id}
                          className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800"
                          onClick={() => setOpenId(p.id)}
                        >
                          <td className="px-4 py-3">
                            <div className="font-medium text-gray-900 dark:text-gray-100">
                              {p.name}
                              {p.isExample ? (
                                <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                                  exemplo
                                </span>
                              ) : null}
                            </div>
                            {p.description ? <div className="text-xs text-gray-500 dark:text-gray-400">{p.description}</div> : null}
                          </td>
                          <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{p.moduleCount} liberadas</td>
                          <td className="px-4 py-3 text-gray-700 dark:text-gray-300">
                            {p.memberCount}
                            {p.customizedCount ? <span className="text-xs text-amber-700"> ({p.customizedCount} personalizado)</span> : null}
                            {p.pendingApply ? (
                              <div className="text-xs font-medium text-amber-700 dark:text-amber-300">Alterado — falta aplicar aos usuários</div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-xs text-gray-500 dark:text-gray-400">
                            {dateBr(p.updatedAt)}
                            {p.updatedByName ? ` · ${p.updatedByName}` : ''}
                          </td>
                        </tr>
                      ))}
                      {!profiles?.length ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-6 text-center text-gray-500">
                            Nenhum perfil criado ainda.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}

function NewProfileForm({
  profiles,
  onCancel,
  onCreated
}: {
  profiles: Profile[];
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      const res = await api.post('/permissions/profiles', { name, description, copyFromProfileId: copyFrom || undefined });
      toast.success('Perfil criado. Agora marque as permissões dele.');
      onCreated(res.data?.data?.id);
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível criar o perfil'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <label className={labelClass}>Nome do perfil</label>
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Fiscal do contrato" />
        </div>
        <div>
          <label className={labelClass}>Descrição</label>
          <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="O que esse perfil faz" />
        </div>
        <div>
          <label className={labelClass}>Começar com as permissões de</label>
          <select className={inputClass} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">Nenhuma (perfil vazio)</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onCancel}>
          Cancelar
        </button>
        <button type="button" className={btnPrimary} disabled={saving || name.trim().length < 3} onClick={submit}>
          Criar perfil
        </button>
      </div>
    </div>
  );
}

function ProfileDetail({ profile, onBack, onChanged }: { profile: Profile; onBack: () => void; onChanged: () => void }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'permissoes' | 'usuarios'>('permissoes');
  const [permissionTab, setPermissionTab] = useState<PermissionEditorTab>('gerais');
  const [showContractsTab, setShowContractsTab] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile.name);
  const [description, setDescription] = useState(profile.description ?? '');
  const [busy, setBusy] = useState(false);

  const saveInfo = async () => {
    setBusy(true);
    try {
      await api.patch(`/permissions/profiles/${profile.id}`, { name, description });
      toast.success('Perfil atualizado');
      setEditing(false);
      onChanged();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível salvar'));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    const normal = profile.memberCount - profile.customizedCount;
    let includeCustomized = false;
    if (profile.customizedCount > 0) {
      includeCustomized = window.confirm(
        `${profile.customizedCount} usuário(s) deste perfil têm ajuste individual (personalizado).\n\nOK = aplicar a TODOS, apagando esses ajustes.\nCancelar = aplicar só aos ${normal} sem ajuste.`
      );
    }
    const total = includeCustomized ? profile.memberCount : normal;
    if (!total) {
      toast('Nenhum usuário para atualizar.');
      return;
    }
    if (!window.confirm(`As permissões de ${total} usuário(s) serão substituídas pelas deste perfil. Continuar?`)) return;
    setBusy(true);
    try {
      const res = await api.post(`/permissions/profiles/${profile.id}/apply`, { includeCustomized });
      const d = res.data?.data as { applied: number; skippedCustomized: number };
      toast.success(
        `Perfil aplicado a ${d.applied} usuário(s)${d.skippedCustomized ? `; ${d.skippedCustomized} personalizado(s) mantido(s)` : ''}.`
      );
      onChanged();
      void queryClient.invalidateQueries({ queryKey: ['access-profile-members', profile.id] });
      void queryClient.invalidateQueries({ queryKey: ['permission-user'] });
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível aplicar o perfil'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Excluir o perfil "${profile.name}"? As permissões de ninguém mudam.`)) return;
    try {
      await api.delete(`/permissions/profiles/${profile.id}`);
      toast.success('Perfil excluído');
      onChanged();
      onBack();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível excluir'));
    }
  };

  return (
    <div className="space-y-4">
      <button type="button" className="text-sm text-blue-600 hover:underline" onClick={onBack}>
        ← Perfis de acesso
      </button>
      <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
        {editing ? (
          <div className="grid gap-3 md:grid-cols-[1fr_2fr_auto]">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
            <input className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descrição" />
            <div className="flex gap-2">
              <button type="button" className={btnGhost} onClick={() => setEditing(false)}>
                Cancelar
              </button>
              <button type="button" className={btnPrimary} disabled={busy} onClick={saveInfo}>
                Salvar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Perfil: {profile.name}</h1>
              {profile.description ? <p className="text-sm text-gray-600 dark:text-gray-400">{profile.description}</p> : null}
              <p className="mt-1 text-xs text-gray-500">
                {profile.memberCount} usuário(s) ligado(s) · {profile.moduleCount} permissões liberadas
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={btnGhost} onClick={() => setEditing(true)}>
                Renomear
              </button>
              <button type="button" className={btnGhost} onClick={remove}>
                Excluir
              </button>
              <button type="button" className={btnPrimary} disabled={busy || !profile.memberCount} onClick={apply}>
                Aplicar aos usuários
              </button>
            </div>
          </div>
        )}
        {profile.pendingApply ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100">
            As permissões do perfil mudaram. Clique em <b>Aplicar aos usuários</b> para valer para os {profile.memberCount} usuário(s) ligado(s).
          </p>
        ) : null}
      </div>

      <div className="flex gap-1 border-b border-gray-200 dark:border-gray-700">
        {(
          [
            ['permissoes', 'Permissões do perfil'],
            ['usuarios', `Usuários (${profile.memberCount})`]
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
              tab === k ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'permissoes' ? (
        <div className="space-y-4">
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Marque o que o perfil pode fazer. Salva sozinho no perfil; para valer para quem já está ligado, use <b>Aplicar aos usuários</b>.
          </p>
          <UserPermissionsTabBar activeTab={permissionTab} onChange={setPermissionTab} showContracts={showContractsTab} className="w-full pb-2" />
          <UserPermissionsEditor
            key={profile.id}
            userId=""
            preview={{ id: profile.id, name: profile.name, email: '' }}
            onBack={onBack}
            hideTopNavigation
            permissionTab={permissionTab}
            onPermissionTabChange={setPermissionTab}
            onContractsTabAvailabilityChange={setShowContractsTab}
            profileTemplate={{ id: profile.id, name: profile.name }}
          />
        </div>
      ) : (
        <ProfileMembers profile={profile} onChanged={onChanged} />
      )}
    </div>
  );
}

function ProfileMembers({ profile, onChanged }: { profile: Profile; onChanged: () => void }) {
  const queryClient = useQueryClient();
  const { data: members, isLoading } = useQuery({
    queryKey: ['access-profile-members', profile.id],
    queryFn: async () => (await api.get(`/permissions/profiles/${profile.id}/members`)).data?.data as Member[]
  });
  const { data: users } = useQuery({
    queryKey: ['permission-users'],
    queryFn: async () => (await api.get('/permissions/users')).data?.data as UserRow[]
  });
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const memberIds = useMemo(() => new Set((members ?? []).map((m) => m.userId)), [members]);
  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return (users ?? [])
      .filter((u) => !memberIds.has(u.id) && (u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)))
      .slice(0, 30);
  }, [users, search, memberIds]);

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['access-profile-members', profile.id] });
    void queryClient.invalidateQueries({ queryKey: ['permission-user'] });
    void queryClient.invalidateQueries({ queryKey: ['user-access-profile'] });
    onChanged();
  };

  const link = async () => {
    if (
      !window.confirm(
        `As permissões atuais de ${picked.size} usuário(s) serão substituídas pelas do perfil "${profile.name}". Se a pessoa estiver em outro perfil, sai dele. Continuar?`
      )
    )
      return;
    setBusy(true);
    try {
      const res = await api.post(`/permissions/profiles/${profile.id}/members`, { userIds: [...picked] });
      const d = res.data?.data as { linked: number; skipped: Array<{ reason: string }> };
      toast.success(`${d.linked} usuário(s) ligado(s) ao perfil.`);
      if (d.skipped.length) toast(`${d.skipped.length} não ligado(s): ${d.skipped[0].reason}`);
      setPicked(new Set());
      setSearch('');
      reload();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível ligar os usuários'));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (m: Member) => {
    if (!window.confirm(`Tirar ${m.name} do perfil? As permissões dela ficam como estão.`)) return;
    try {
      await api.delete(`/permissions/profiles/${profile.id}/members/${m.userId}`);
      toast.success('Usuário retirado do perfil');
      reload();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível retirar'));
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
        <label className={labelClass}>Ligar usuários a este perfil</label>
        <input className={inputClass} placeholder="Digite o nome ou e-mail (mín. 2 letras)" value={search} onChange={(e) => setSearch(e.target.value)} />
        {candidates.length ? (
          <div className="max-h-64 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-700">
            {candidates.map((u) => (
              <label key={u.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
                <input
                  type="checkbox"
                  checked={picked.has(u.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) next.add(u.id);
                    else next.delete(u.id);
                    setPicked(next);
                  }}
                />
                <span className="font-medium text-gray-900 dark:text-gray-100">{u.name}</span>
                <span className="text-xs text-gray-500">{u.employee?.position ?? ''}</span>
              </label>
            ))}
          </div>
        ) : null}
        <div className="flex items-center justify-between">
          <span className="text-xs text-gray-500">{picked.size} selecionado(s)</span>
          <button type="button" className={btnPrimary} disabled={busy || !picked.size} onClick={link}>
            Ligar ao perfil
          </button>
        </div>
      </div>

      {isLoading ? (
        <Loading message="Carregando usuários..." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
          <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-700">
            <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500 dark:bg-gray-800 dark:text-gray-400">
              <tr>
                <th className="px-4 py-3">Usuário</th>
                <th className="px-4 py-3">Cargo</th>
                <th className="px-4 py-3">Situação</th>
                <th className="px-4 py-3">Ligado em</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-gray-900">
              {(members ?? []).map((m) => (
                <tr key={m.userId}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900 dark:text-gray-100">{m.name}</div>
                    <div className="text-xs text-gray-500">{m.email}</div>
                  </td>
                  <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{m.position ?? '—'}</td>
                  <td className="px-4 py-3">
                    {m.customized ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">personalizado</span>
                    ) : (
                      <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">segue o perfil</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    {dateBr(m.linkedAt)}
                    {m.linkedByName ? ` · ${m.linkedByName}` : ''}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => unlink(m)}>
                      Tirar do perfil
                    </button>
                  </td>
                </tr>
              ))}
              {!members?.length ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-gray-500">
                    Ninguém ligado a este perfil ainda.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
