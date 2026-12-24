'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Filter, History, Handshake, Pencil, Plus, Power, Search, Users, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary,
  formatCadastroListId,
} from '@/components/ui/CadastroListSummary';
import {
  RowActionMenuCell,
  RowActionMenuPortal,
  cadastroListClasses,
  listTableRowClasses,
} from '@/components/ui/RowActionMenu';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { useCadastroCrudPermissions } from '@/hooks/useCadastroCrudPermissions';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import api from '@/lib/api';
import { formatPhoneBR } from '@/lib/phone';
import { ProviderAccessesPanel } from '@/components/gestao-os/ProviderAccessesPanel';

type Provider = {
  id: string;
  name: string;
  tradeName: string | null;
  document: string | null;
  street: string | null;
  streetNumber: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  responsibleName: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  status: string;
  statusLabel: string;
  statusLog: Array<{ at: string; byName?: string; from: string; to: string; reason: string }> | null;
  workOrderCount: number;
  specialties: Array<{ id: string; name: string }>;
};
type Category = { id: string; name: string };

const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Ativa' },
  { value: 'SUSPENDED', label: 'Suspensa' },
  { value: 'INACTIVE', label: 'Inativa' },
  { value: 'DESCREDENCIADA', label: 'Descredenciada' },
];
const STATUS_LABEL: Record<string, string> = Object.fromEntries(STATUS_OPTIONS.map((s) => [s.value, s.label]));
const STATUS_BADGE: Record<string, string> = {
  ACTIVE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  SUSPENDED: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  INACTIVE: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  DESCREDENCIADA: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200',
};
const STATUS_FILTER_OPTIONS = labeledToSelectOptions([{ value: '', label: 'Todas' }, ...STATUS_OPTIONS]);
const STATUS_CHANGE_OPTIONS = (atual: string) =>
  labeledToSelectOptions(STATUS_OPTIONS.filter((s) => s.value !== atual));

const labelClass = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const Req = () => <span className="text-red-500">*</span>;
const formatCep = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};
const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnCancel =
  'rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600';
const btnSubmit = 'rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50';

const emptyForm = {
  name: '', tradeName: '', document: '', street: '', streetNumber: '', district: '', city: '', state: '',
  zipCode: '', responsibleName: '', contactName: '', phone: '', email: '', notes: '', specialtyIds: [] as string[],
};

const formatCnpj = (value: string | null | undefined) => {
  const d = String(value ?? '').replace(/\D/g, '').slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
};

export default function RedeCredenciadaPageClient() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { canCreate, canEdit } = useCadastroCrudPermissions('/ponto/sistema-gestao-os/credenciadas');
  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };
  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });
  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [statusFor, setStatusFor] = useState<Provider | null>(null);
  const [newStatus, setNewStatus] = useState('');
  const [reason, setReason] = useState('');
  const [historyFor, setHistoryFor] = useState<Provider | null>(null);
  const [accessesFor, setAccessesFor] = useState<Provider | null>(null);

  const { data: providers = [], isLoading } = useQuery({
    queryKey: ['gestao-os-providers', search, statusFilter],
    queryFn: async () => {
      const res = await api.get('/gestao-os/cadastros/providers', {
        params: { search: search || undefined, status: statusFilter || undefined },
      });
      return (res.data?.data ?? []) as Provider[];
    },
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['gestao-os-cadastros', 'categories'],
    queryFn: async () => ((await api.get('/gestao-os/cadastros/categories')).data?.data ?? []) as Category[],
  });

  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(providers);
  const providerDoMenu = rowForActionMenu as Provider | null;
  const hasActiveFilters = statusFilter !== '';
  const showActions = canEdit;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['gestao-os-providers'] });
    await queryClient.invalidateQueries({ queryKey: ['gestao-os-providers-available'] });
  };

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm);
    setFormOpen(true);
  };
  const openEdit = (p: Provider) => {
    setEditingId(p.id);
    setForm({
      name: p.name ?? '', tradeName: p.tradeName ?? '', document: formatCnpj(p.document), street: p.street ?? '',
      streetNumber: p.streetNumber ?? '', district: p.district ?? '', city: p.city ?? '', state: p.state ?? '',
      zipCode: p.zipCode ?? '', responsibleName: p.responsibleName ?? '', contactName: p.contactName ?? '',
      phone: p.phone ?? '', email: p.email ?? '', notes: p.notes ?? '', specialtyIds: p.specialties.map((s) => s.id),
    });
    setFormOpen(true);
  };
  const saveForm = async () => {
    setSaving(true);
    try {
      if (editingId) await api.patch(`/gestao-os/cadastros/providers/${editingId}`, form);
      else await api.post('/gestao-os/cadastros/providers', form);
      toast.success(editingId ? 'Credenciada atualizada' : 'Credenciada cadastrada');
      setFormOpen(false);
      await refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível salvar');
    } finally {
      setSaving(false);
    }
  };
  const saveStatus = async () => {
    if (!statusFor) return;
    setSaving(true);
    try {
      await api.post(`/gestao-os/cadastros/providers/${statusFor.id}/status`, { status: newStatus, reason });
      toast.success('Situação alterada');
      setStatusFor(null);
      await refresh();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível alterar a situação');
    } finally {
      setSaving(false);
    }
  };

  const field = (
    key: keyof typeof emptyForm,
    label: string,
    extra?: { placeholder?: string; mask?: (v: string) => string; className?: string; required?: boolean }
  ) => (
    <div className={extra?.className}>
      <label className={labelClass}>
        {label} {extra?.required ? <Req /> : null}
      </label>
      <input
        className={inputClass}
        placeholder={extra?.placeholder}
        value={form[key] as string}
        onChange={(e) => setForm((prev) => ({ ...prev, [key]: extra?.mask ? extra.mask(e.target.value) : e.target.value }))}
      />
    </div>
  );
  const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  const menuItems = useMemo(
    () =>
      providerDoMenu
        ? [
            {
              label: 'Editar',
              icon: <Pencil className="h-4 w-4" />,
              onClick: () => {
                openEdit(providerDoMenu);
                closeRowActionMenu();
              },
            },
            {
              label: 'Alterar Situação',
              icon: <Power className="h-4 w-4" />,
              onClick: () => {
                setStatusFor(providerDoMenu);
                setNewStatus('');
                setReason('');
                closeRowActionMenu();
              },
            },
            {
              label: 'Histórico',
              icon: <History className="h-4 w-4" />,
              onClick: () => {
                setHistoryFor(providerDoMenu);
                closeRowActionMenu();
              },
            },
            {
              label: 'Acessos',
              icon: <Users className="h-4 w-4" />,
              onClick: () => {
                setAccessesFor(providerDoMenu);
                closeRowActionMenu();
              },
            },
          ]
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [providerDoMenu]
  );

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;

  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/credenciadas">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Rede Credenciada"
            description="Consulte e gerencie as empresas credenciadas da rede."
          />

          <Card className={cadastroListClasses.card}>
            <CardHeader className={cadastroListClasses.cardHeader}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                    <Handshake className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Credenciadas</h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {providers.length} {providers.length === 1 ? 'credenciada' : 'credenciadas'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[280px] sm:min-w-[240px] sm:flex-none sm:basis-auto">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Pesquisar..."
                      className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                    />
                    {search ? (
                      <button
                        type="button"
                        onClick={() => setSearch('')}
                        aria-label="Limpar busca"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(true)}
                    className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      hasActiveFilters
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                    }`}
                    aria-label="Abrir filtro"
                    title={hasActiveFilters ? 'Filtro (status ativo)' : 'Filtro'}
                  >
                    <Filter className="h-4 w-4" />
                    {hasActiveFilters ? (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                    ) : null}
                  </button>
                  {canCreate ? (
                    <button
                      type="button"
                      onClick={openNew}
                      className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      <span>Nova Credenciada</span>
                    </button>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {isLoading ? (
                <CadastroListLoading message="Carregando credenciadas..." />
              ) : providers.length === 0 ? (
                <CadastroListEmpty
                  icon={Handshake}
                  title="Nenhuma credenciada encontrada"
                  hint={search.trim() || hasActiveFilters ? 'Tente ajustar a busca ou os filtros' : 'Use “Nova Credenciada” para cadastrar'}
                />
              ) : (
                <>
                  <CadastroListSummary
                    startItem={1}
                    endItem={providers.length}
                    total={providers.length}
                    itemLabel="registro"
                    itemLabelPlural="registros"
                  />
                  <div className="table-scroll">
                    <table className={cadastroListClasses.table}>
                      <thead className="border-b border-gray-200 dark:border-gray-700">
                        <tr>
                          <th className={`${cadastroListClasses.th} w-14 whitespace-nowrap !px-2 sm:!px-3`}>ID</th>
                          <th className={`${cadastroListClasses.th} !pl-2 sm:!pl-3`}>Empresa</th>
                          <th className={cadastroListClasses.th}>Especialidades</th>
                          <th className={cadastroListClasses.thCenter}>Cidade</th>
                          <th className={cadastroListClasses.th}>Responsável / Contato</th>
                          <th className={cadastroListClasses.thCenter}>Situação</th>
                          <th className={cadastroListClasses.thCenter}>OS</th>
                          {showActions ? <th className={cadastroListClasses.thRight}>Ação</th> : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                        {providers.map((p, index) => (
                          <tr key={p.id} className={listTableRowClasses.tr}>
                            <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                              {formatCadastroListId(null, index + 1)}
                            </td>
                            <td className="py-4 pl-2 pr-3 sm:pl-3 sm:pr-6">
                              <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{p.name}</div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                {p.tradeName ? `${p.tradeName} · ` : ''}CNPJ {formatCnpj(p.document) || '—'}
                              </div>
                            </td>
                            <td className="px-3 py-4 text-sm text-gray-700 dark:text-gray-300 sm:px-6">
                              {p.specialties.map((s) => s.name).join(', ') || '—'}
                            </td>
                            <td className={cadastroListClasses.tdCenter}>
                              {[p.city, p.state].filter(Boolean).join('/') || '—'}
                            </td>
                            <td className="px-3 py-4 sm:px-6">
                              <div className="text-sm text-gray-900 dark:text-gray-100">{p.responsibleName || '—'}</div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                {[p.phone, p.email].filter(Boolean).join(' · ')}
                              </div>
                            </td>
                            <td className={cadastroListClasses.tdCenter}>
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[p.status] ?? STATUS_BADGE.INACTIVE}`}
                              >
                                {STATUS_LABEL[p.status] ?? p.status}
                              </span>
                            </td>
                            <td className={cadastroListClasses.tdCenter}>{p.workOrderCount}</td>
                            {showActions ? (
                              <RowActionMenuCell
                                isOpen={isRowMenuOpen(p.id)}
                                onToggle={(e) => toggleRowActionMenu(p.id, e.currentTarget as HTMLButtonElement)}
                              />
                            ) : null}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rowActionMenu && providerDoMenu ? (
                    <RowActionMenuPortal
                      menu={rowActionMenu}
                      onClose={closeRowActionMenu}
                      hideDefaultActions
                      extraItems={menuItems}
                    />
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>
        </PageStack>

        <Modal isOpen={filtersOpen} onClose={() => setFiltersOpen(false)} title="Filtros" size="md">
          <div className="space-y-4">
            <div>
              <label className={labelClass}>Situação</label>
              <StringSingleSelectDropdown
                value={statusFilter}
                onChange={setStatusFilter}
                options={STATUS_FILTER_OPTIONS}
                allowEmpty={false}
              />
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setStatusFilter('')}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Limpar filtros
              </button>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
              >
                Aplicar
              </button>
            </div>
          </div>
        </Modal>

        <Modal
          isOpen={formOpen}
          onClose={() => setFormOpen(false)}
          title={editingId ? 'Editar Credenciada' : 'Nova Credenciada'}
          size="xl"
          footer={
            <div className="flex justify-end gap-3">
              <button type="button" className={btnCancel} disabled={saving} onClick={() => setFormOpen(false)}>
                Cancelar
              </button>
              <button type="button" className={btnSubmit} disabled={saving} onClick={saveForm}>
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {field('name', 'Razão social', { className: 'lg:col-span-2', required: true, placeholder: 'Ex.: Alfa Manutenções Ltda' })}
              {field('tradeName', 'Nome fantasia', { placeholder: 'Ex.: Alfa Manutenções' })}
              {field('document', 'CNPJ', { required: true, placeholder: '00.000.000/0000-00', mask: formatCnpj })}
              {field('street', 'Rua / logradouro', { className: 'lg:col-span-2', required: true, placeholder: 'Ex.: SQS 308, Bloco A' })}
              {field('streetNumber', 'Número', { placeholder: 'Ex.: 120' })}
              {field('district', 'Bairro', { placeholder: 'Ex.: Asa Sul' })}
              {field('city', 'Cidade', { required: true, placeholder: 'Ex.: Brasília' })}
              {field('state', 'UF', { required: true, placeholder: 'Ex.: DF', mask: (v) => v.toUpperCase().slice(0, 2) })}
              {field('zipCode', 'CEP', { placeholder: '00000-000', mask: formatCep })}
              {field('responsibleName', 'Responsável', { required: true, placeholder: 'Nome do responsável' })}
              {field('contactName', 'Contato', { placeholder: 'Nome do contato' })}
              {field('phone', 'Telefone', { placeholder: '(00) 00000-0000', mask: formatPhoneBR })}
              {field('email', 'E-mail', { placeholder: 'email@empresa.com.br' })}
            </div>
            <div>
              <label className={labelClass}>
                Especialidades / serviços credenciados <Req />
              </label>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => {
                  const on = form.specialtyIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          specialtyIds: on ? prev.specialtyIds.filter((id) => id !== c.id) : [...prev.specialtyIds, c.id],
                        }))
                      }
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                        on
                          ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300'
                          : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <label className={labelClass}>Observações</label>
              <textarea
                className={inputClass}
                rows={2}
                placeholder="Informações adicionais sobre a credenciada"
                value={form.notes}
                onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
              />
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              <Req /> obrigatório. Informe ao menos um contato (telefone ou e-mail).
            </p>
          </div>
        </Modal>

        <Modal
          isOpen={statusFor !== null}
          onClose={() => setStatusFor(null)}
          title={statusFor ? `Alterar Situação de ${statusFor.name}` : ''}
          size="md"
          footer={
            <div className="flex justify-end gap-3">
              <button type="button" className={btnCancel} disabled={saving} onClick={() => setStatusFor(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className={btnSubmit}
                disabled={saving || !newStatus || reason.trim().length < 5}
                onClick={saveStatus}
              >
                {saving ? 'Salvando...' : 'Confirmar'}
              </button>
            </div>
          }
        >
          {statusFor ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Situação atual: <strong>{STATUS_LABEL[statusFor.status] ?? statusFor.status}</strong>
              </p>
              <div>
                <label className={labelClass}>
                  Nova situação <Req />
                </label>
                <StringSingleSelectDropdown
                  value={newStatus}
                  onChange={setNewStatus}
                  options={STATUS_CHANGE_OPTIONS(statusFor.status)}
                  placeholder="Escolha"
                  allowEmpty={false}
                />
              </div>
              <div>
                <label className={labelClass}>
                  Motivo <Req />
                </label>
                <input
                  className={inputClass}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Mínimo de 5 caracteres"
                />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Só empresas ativas podem ser escolhidas como executoras nas OS. Nada é apagado: as OS já feitas continuam
                ligadas à empresa.
              </p>
            </div>
          ) : null}
        </Modal>

        <Modal
          isOpen={historyFor !== null}
          onClose={() => setHistoryFor(null)}
          title={historyFor ? `Histórico de ${historyFor.name}` : ''}
          size="lg"
        >
          {historyFor && (historyFor.statusLog ?? []).length === 0 ? (
            <CadastroListEmpty
              icon={History}
              title="Nenhuma mudança de situação registrada"
              hint="As mudanças de situação desta credenciada aparecerão aqui"
            />
          ) : (
            <ul className="divide-y divide-gray-200 dark:divide-gray-700">
              {[...(historyFor?.statusLog ?? [])].reverse().map((log, i) => (
                <li key={`${log.at}-${i}`} className="py-3 text-sm">
                  <div className="font-medium text-gray-900 dark:text-gray-100">
                    {STATUS_LABEL[log.from] ?? log.from} → {STATUS_LABEL[log.to] ?? log.to}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    {when(log.at)} · {log.byName ?? 'Usuário'}
                  </div>
                  <div className="mt-1 text-gray-700 dark:text-gray-300">Motivo: {log.reason}</div>
                </li>
              ))}
            </ul>
          )}
        </Modal>

        <Modal
          isOpen={accessesFor !== null}
          onClose={() => setAccessesFor(null)}
          title={accessesFor ? `Acessos de ${accessesFor.name}` : ''}
          size="xl"
        >
          {accessesFor ? <ProviderAccessesPanel providerId={accessesFor.id} providerStatus={accessesFor.status} /> : null}
        </Modal>
      </MainLayout>
    </ProtectedRoute>
  );
}
