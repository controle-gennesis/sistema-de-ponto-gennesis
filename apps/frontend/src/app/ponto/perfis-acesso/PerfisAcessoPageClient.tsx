'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Search, ShieldCheck, Users, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { MultiSelectSearchDropdown } from '@/components/ui/MultiSelectSearchDropdown';
import { formatCpfInput } from '@/lib/cpf';
import { AppUnderlineTabButton, AppUnderlineTabList } from '@/components/ui/AppTabButton';
import { TabCountBadge } from '@/components/ui/TabCountBadge';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { useModalCloseConfirm } from '@/hooks/useModalCloseConfirm';
import { useBreadcrumbEntity } from '@/hooks/useBreadcrumbEntity';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { CadastroListEmpty, CadastroListLoading, CadastroListSummary, formatCadastroListId } from '@/components/ui/CadastroListSummary';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses } from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { ListRowNavigableLabel, listTableRowClasses } from '@/components/ui/listTableUi';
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
type UserRow = {
  id: string;
  name: string;
  email: string;
  cpf?: string | null;
  profilePhotoUrl?: string | null;
  employee?: { position?: string | null } | null;
  empreiteiro?: { id: string } | null;
};

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400';
const btn = 'rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50';
const btnPrimary = `${btn} bg-red-600 text-white hover:bg-red-700`;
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
  /** O perfil aberto vive na URL (?perfil=): link compartilhável e o breadcrumb volta para a lista. */
  const openId = searchParams?.get('perfil') ?? null;
  const setOpenId = (id: string | null) =>
    router.push(id ? `/ponto/perfis-acesso?perfil=${encodeURIComponent(id)}` : '/ponto/perfis-acesso');
  const [creating, setCreating] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const filteredProfiles = useMemo(() => {
    const termo = searchTerm.trim().toLowerCase();
    const todos = profiles ?? [];
    if (!termo) return todos;
    return todos.filter((p) => p.name.toLowerCase().includes(termo) || (p.description ?? '').toLowerCase().includes(termo));
  }, [profiles, searchTerm]);
  const [editingProfile, setEditingProfile] = useState<Profile | null>(null);
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(filteredProfiles);
  const open = profiles?.find((p) => p.id === openId) ?? null;
  useBreadcrumbEntity(open ? { label: open.name } : null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['access-profiles'] });
  const excluirPerfil = async (p: Profile) => {
    if (!window.confirm(`Excluir o perfil "${p.name}"? As permissões de ninguém mudam.`)) return;
    try {
      await api.delete(`/permissions/profiles/${p.id}`);
      toast.success('Perfil excluído');
      refresh();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível excluir'));
    }
  };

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
                title="Perfis de Acesso"
                description="Consulte e gerencie os perfis de acesso e as permissões de cada um"
              />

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

              <Card className={cadastroListClasses.card}>
                <CardHeader className={cadastroListClasses.cardHeader}>
                  <div className={cadastroListClasses.cardHeaderRow}>
                    <div className={cadastroListClasses.cardHeaderIconRow}>
                      <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                        <ShieldCheck className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Perfis de Acesso</h3>
                        <p className="text-sm text-gray-600 dark:text-gray-400">
                          {(profiles ?? []).length} {(profiles ?? []).length === 1 ? 'perfil' : 'perfis'} cadastrado(s)
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                      <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[280px] sm:min-w-[240px] sm:flex-none sm:basis-auto">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                        <input
                          type="text"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          placeholder="Pesquisar perfil..."
                          className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                        />
                        {searchTerm ? (
                          <button
                            type="button"
                            onClick={() => setSearchTerm('')}
                            aria-label="Limpar busca"
                            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() => setCreating(true)}
                        className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                      >
                        <Plus className="h-4 w-4 shrink-0" />
                        <span>Novo Perfil</span>
                      </button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className={cadastroListClasses.cardContent}>
                  {isLoading ? (
                    <CadastroListLoading message="Carregando perfis..." />
                  ) : error ? (
                    <p className="text-sm text-red-600">{errMsg(error, 'Não foi possível carregar os perfis.')}</p>
                  ) : filteredProfiles.length === 0 ? (
                    <CadastroListEmpty
                      icon={ShieldCheck}
                      title="Nenhum perfil encontrado"
                      hint={searchTerm.trim() ? 'Tente ajustar a busca' : 'Crie um novo perfil para começar'}
                    />
                  ) : (
                    <>
                      <CadastroListSummary
                        startItem={1}
                        endItem={filteredProfiles.length}
                        total={filteredProfiles.length}
                        itemLabel="perfil"
                        itemLabelPlural="perfis"
                        currentPage={1}
                        totalPages={1}
                      />
                      <div className="table-scroll">
                        <table className={cadastroListClasses.table}>
                          <thead className="border-b border-gray-200 dark:border-gray-700">
                            <tr>
                              <th scope="col" className={`${cadastroListClasses.thCenter} w-[1%]`}>ID</th>
                              <th scope="col" className={cadastroListClasses.th}>Perfil</th>
                              <th scope="col" className={cadastroListClasses.thCenter}>Permissões</th>
                              <th scope="col" className={cadastroListClasses.thCenter}>Usuários</th>
                              <th scope="col" className={cadastroListClasses.thCenter}>Última alteração</th>
                              <th scope="col" className={cadastroListClasses.thRight}>Ação</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                            {filteredProfiles.map((p, index) => (
                              <tr key={p.id} className={listTableRowClasses.trNavigable} onClick={() => setOpenId(p.id)}>
                                <td className={`${cadastroListClasses.tdMono} text-center`}>{formatCadastroListId(null, index + 1)}</td>
                                <td className="min-w-0 px-3 py-4 sm:px-6">
                                  <ListRowNavigableLabel>{p.name}</ListRowNavigableLabel>
                                  {p.description ? (
                                    <div className="text-xs text-gray-500 dark:text-gray-400">{p.description}</div>
                                  ) : null}
                                </td>
                                <td className="whitespace-nowrap px-3 py-4 text-center text-sm text-gray-700 dark:text-gray-400 sm:px-6">
                                  {p.moduleCount} {p.moduleCount === 1 ? 'liberada' : 'liberadas'}
                                </td>
                                <td className="px-3 py-4 text-center text-sm text-gray-700 dark:text-gray-400 sm:px-6">
                                  {p.memberCount}
                                  {p.customizedCount ? (
                                    <span className="text-xs text-amber-700"> ({p.customizedCount} personalizado)</span>
                                  ) : null}
                                  {p.pendingApply ? (
                                    <div className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                      Alterado — falta aplicar aos usuários
                                    </div>
                                  ) : null}
                                </td>
                                <td className="whitespace-nowrap px-3 py-4 text-center text-sm text-gray-700 dark:text-gray-400 sm:px-6">
                                  {dateBr(p.updatedAt)}
                                  {p.updatedByName ? ` · ${p.updatedByName}` : ''}
                                </td>
                                <RowActionMenuCell
                                  isOpen={isRowMenuOpen(p.id)}
                                  onToggle={(e) => toggleRowActionMenu(p.id, e.currentTarget as HTMLButtonElement)}
                                />
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {rowActionMenu && rowForActionMenu && (
                        <RowActionMenuPortal
                          menu={rowActionMenu}
                          onClose={closeRowActionMenu}
                          onEdit={() => setEditingProfile(rowForActionMenu)}
                          onDelete={() => void excluirPerfil(rowForActionMenu)}
                        />
                      )}
                    </>
                  )}
                </CardContent>
              </Card>

              {editingProfile ? (
                <NewProfileForm
                  profiles={profiles ?? []}
                  editing={editingProfile}
                  onCancel={() => setEditingProfile(null)}
                  onCreated={() => {
                    setEditingProfile(null);
                    refresh();
                  }}
                />
              ) : null}
            </>
          )}
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}

function NewProfileForm({
  profiles,
  editing,
  onCancel,
  onCreated
}: {
  profiles: Profile[];
  /** Quando informado, a modal edita este perfil em vez de criar um novo. */
  editing?: Profile | null;
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [copyFrom, setCopyFrom] = useState('');
  const [saving, setSaving] = useState(false);
  const { requestClose, confirmUi } = useModalCloseConfirm(onCancel, { enabled: !!(name.trim() || description.trim()) });
  const podeCriar = !saving && name.trim().length >= 3;
  const submit = async () => {
    if (!podeCriar) return;
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/permissions/profiles/${editing.id}`, { name, description });
        toast.success('Perfil atualizado');
        onCreated(editing.id);
        return;
      }
      const res = await api.post('/permissions/profiles', { name, description, copyFromProfileId: copyFrom || undefined });
      toast.success('Perfil criado. Agora marque as permissões dele.');
      onCreated(res.data?.data?.id);
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível criar o perfil'));
    } finally {
      setSaving(false);
    }
  };
  const campo =
    'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
  const rotulo = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
  return (
    <>
      <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center bg-black bg-opacity-50">
        <div className="absolute inset-0" onClick={requestClose} />
        <div className="relative mx-4 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-lg bg-white shadow-xl dark:bg-gray-800">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-gray-200 bg-white px-6 py-4 dark:border-gray-700 dark:bg-gray-800">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{editing ? 'Editar Perfil de Acesso' : 'Cadastrar Perfil de Acesso'}</h3>
            <button
              type="button"
              onClick={requestClose}
              className="rounded p-2 text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
              aria-label="Fechar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="p-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              className="space-y-4"
            >
              <div>
                <label className={rotulo}>Nome do perfil *</label>
                <input
                  type="text"
                  required
                  className={campo}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Digite o nome do perfil"
                />
              </div>
              <div>
                <label className={rotulo}>Descrição</label>
                <textarea
                  rows={4}
                  className={campo}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Digite a descrição do perfil"
                />
              </div>
              {editing ? null : (
              <div>
                <label className={rotulo}>Começar com as permissões de</label>
                <StringSingleSelectDropdown
                  value={copyFrom}
                  onChange={setCopyFrom}
                  options={labeledToSelectOptions(profiles.map((p) => ({ value: p.id, label: p.name })))}
                  placeholder="Nenhuma (perfil vazio)"
                  emptyOptionLabel="Nenhuma (perfil vazio)"
                />
              </div>
              )}
              <div className="flex justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
                <button
                  type="button"
                  onClick={requestClose}
                  className="rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!podeCriar}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : editing ? 'Atualizar' : 'Criar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </AppModalOverlay>
      {confirmUi}
    </>
  );
}

function ProfileDetail({ profile, onBack, onChanged }: { profile: Profile; onBack: () => void; onChanged: () => void }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'permissoes' | 'usuarios'>('permissoes');
  const [permissionTab, setPermissionTab] = useState<PermissionEditorTab>('gerais');
  const [showContractsTab, setShowContractsTab] = useState(false);
  const [busy, setBusy] = useState(false);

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

  return (
    <PageStack>
      <ListPageHeader
        title={profile.name}
        description={profile.description || 'Gerencie as permissões e os usuários ligados a este perfil'}
      />

      <AppUnderlineTabList aria-label="Abas do perfil">
        <AppUnderlineTabButton active={tab === 'permissoes'} onClick={() => setTab('permissoes')} className="px-3 py-2 text-sm">
          Permissões do perfil
        </AppUnderlineTabButton>
        <AppUnderlineTabButton active={tab === 'usuarios'} onClick={() => setTab('usuarios')} className="inline-flex items-center gap-2 px-3 py-2 text-sm">
          Usuários
          <TabCountBadge count={profile.memberCount} active={tab === 'usuarios'} />
        </AppUnderlineTabButton>
      </AppUnderlineTabList>

      {tab === 'permissoes' ? (
        <div className="space-y-4">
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

      {profile.pendingApply && profile.memberCount > 0 ? (
        <div className="sticky bottom-4 z-30 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 shadow-lg dark:border-amber-800/60 dark:bg-amber-950/60">
          <p className="text-sm text-amber-900 dark:text-amber-100">
            As permissões do perfil mudaram. Aplicar a {profile.memberCount} {profile.memberCount === 1 ? 'usuário' : 'usuários'}?
          </p>
          <button
            type="button"
            onClick={apply}
            disabled={busy}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            {busy ? 'Aplicando...' : 'Aplicar'}
          </button>
        </div>
      ) : null}
    </PageStack>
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
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [showLink, setShowLink] = useState(false);
  const memberIds = useMemo(() => new Set((members ?? []).map((m) => m.userId)), [members]);
  const userOptions = useMemo(
    () =>
      (users ?? [])
        .filter((u) => !memberIds.has(u.id))
        // Fora da lista: a assistente Gennecy (conta de serviço) e os empreiteiros.
        .filter((u) => !u.empreiteiro && u.name.trim().toLowerCase() !== 'gennecy' && !u.email.toLowerCase().includes('gennecy-bot'))
        .map((u) => {
          const cpf = (u.cpf ?? '').replace(/\D/g, '');
          return {
            value: u.id,
            label: u.name,
            description: cpf ? formatCpfInput(cpf) : u.email,
            searchText: [u.name, u.email, cpf].filter(Boolean).join(' '),
            avatarUrl: u.profilePhotoUrl ?? null,
            avatarFallback: u.name
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map((x) => x[0])
              .join('')
          };
        }),
    [users, memberIds]
  );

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
      setShowLink(false);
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

  const fecharLigar = () => {
    setShowLink(false);
    setPicked(new Set());
  };
  const lista = members ?? [];

  return (
    <>
      <Card className={cadastroListClasses.card}>
        <CardHeader className={cadastroListClasses.cardHeader}>
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                <Users className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Usuários do Perfil</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {lista.length} {lista.length === 1 ? 'usuário ligado' : 'usuários ligados'}
                </p>
              </div>
            </div>
            <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => setShowLink(true)}
                className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Ligar Usuário</span>
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className={cadastroListClasses.cardContent}>
          {isLoading ? (
            <CadastroListLoading message="Carregando usuários..." />
          ) : lista.length === 0 ? (
            <CadastroListEmpty
              icon={Users}
              title="Nenhum usuário ligado a este perfil"
              hint="Ligue usuários para que sigam as permissões do perfil"
            />
          ) : (
            <>
              <CadastroListSummary
                startItem={1}
                endItem={lista.length}
                total={lista.length}
                itemLabel="usuário"
                itemLabelPlural="usuários"
                currentPage={1}
                totalPages={1}
              />
              <div className="table-scroll">
                <table className={cadastroListClasses.table}>
                  <thead className="border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      <th scope="col" className={`${cadastroListClasses.thCenter} w-[1%]`}>ID</th>
                      <th scope="col" className={cadastroListClasses.th}>Usuário</th>
                      <th scope="col" className={cadastroListClasses.th}>Cargo</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Situação</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Ligado em</th>
                      <th scope="col" className={cadastroListClasses.thRight}>Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                    {lista.map((m, index) => (
                      <tr key={m.userId} className={listTableRowClasses.tr}>
                        <td className={`${cadastroListClasses.tdMono} text-center`}>{formatCadastroListId(null, index + 1)}</td>
                        <td className="min-w-0 px-3 py-4 sm:px-6">
                          <div className="text-sm text-gray-900 dark:text-gray-100">{m.name}</div>
                          <div className="text-xs text-gray-500 dark:text-gray-400">{m.email}</div>
                        </td>
                        <td className="px-3 py-4 text-sm text-gray-700 dark:text-gray-400 sm:px-6">{m.position ?? '—'}</td>
                        <td className={cadastroListClasses.tdCenter}>
                          <span
                            className={`rounded-full px-2 py-1 text-xs font-medium ${
                              m.customized
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400'
                                : 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                            }`}
                          >
                            {m.customized ? 'Personalizado' : 'Segue o perfil'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-center text-sm text-gray-700 dark:text-gray-400 sm:px-6">
                          {dateBr(m.linkedAt)}
                          {m.linkedByName ? ` · ${m.linkedByName}` : ''}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-right sm:px-6">
                          <button
                            type="button"
                            className="text-sm font-medium text-red-600 hover:text-red-700 hover:underline dark:text-red-400"
                            onClick={() => unlink(m)}
                          >
                            Tirar do perfil
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Modal
        isOpen={showLink}
        onClose={fecharLigar}
        title="Ligar Usuários ao Perfil"
        size="lg"
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            <span className="mr-auto text-sm text-gray-600 dark:text-gray-400">{picked.size} selecionado(s)</span>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={fecharLigar}
                className="rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || !picked.size}
                onClick={link}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busy ? 'Ligando...' : 'Ligar'}
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">Funcionários</label>
            <MultiSelectSearchDropdown
              options={userOptions}
              selected={[...picked]}
              onChange={(ids) => setPicked(new Set(ids))}
              placeholder="Selecione os funcionários"
              searchPlaceholder="Pesquisar por nome, e-mail ou CPF"
              emptyOptionsMessage="Nenhum funcionário disponível para ligar."
              emptySearchMessage="Nenhum funcionário encontrado."
            />
          </div>
        </div>
      </Modal>
    </>
  );
}
