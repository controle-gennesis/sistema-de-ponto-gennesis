'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import api from '@/lib/api';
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
  ACTIVE: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  SUSPENDED: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  INACTIVE: 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  DESCREDENCIADA: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
};

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
const btnPrimary =
  'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';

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
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [statusFor, setStatusFor] = useState<Provider | null>(null);
  const [newStatus, setNewStatus] = useState('');
  const [reason, setReason] = useState('');
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [accessesId, setAccessesId] = useState<string | null>(null);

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

  const field = (key: keyof typeof emptyForm, label: string, extra?: { placeholder?: string; mask?: (v: string) => string; className?: string }) => (
    <div className={extra?.className}>
      <label className={labelClass}>{label}</label>
      <input
        className={inputClass}
        placeholder={extra?.placeholder}
        value={form[key] as string}
        onChange={(e) => setForm((prev) => ({ ...prev, [key]: extra?.mask ? extra.mask(e.target.value) : e.target.value }))}
      />
    </div>
  );
  const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  if (loadingUser) return <Loading message="Carregando..." fullScreen size="lg" />;

  return (
    <ProtectedRoute route="/ponto/sistema-gestao-os/credenciadas">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Rede Credenciada"
            description="Empresas credenciadas para executar as OS: dados, especialidades e situação cadastral."
          />

          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1">
              <label className={labelClass}>Buscar</label>
              <input className={inputClass} placeholder="Razão social, nome fantasia, CNPJ ou cidade" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="w-48">
              <label className={labelClass}>Situação</label>
              <select className={inputClass} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">Todas</option>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>
            <button type="button" className={btnPrimary} onClick={openNew}>Nova credenciada</button>
          </div>

          {formOpen ? (
            <div className="space-y-4 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">
                {editingId ? 'Editar credenciada' : 'Nova credenciada'}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {field('name', 'Razão social *', { className: 'lg:col-span-2' })}
                {field('tradeName', 'Nome fantasia')}
                {field('document', 'CNPJ *', { placeholder: '00.000.000/0000-00', mask: formatCnpj })}
                {field('street', 'Rua / logradouro *', { className: 'lg:col-span-2' })}
                {field('streetNumber', 'Número')}
                {field('district', 'Bairro')}
                {field('city', 'Cidade *')}
                {field('state', 'UF *', { placeholder: 'DF', mask: (v) => v.toUpperCase().slice(0, 2) })}
                {field('zipCode', 'CEP')}
                {field('responsibleName', 'Responsável *')}
                {field('contactName', 'Contato')}
                {field('phone', 'Telefone')}
                {field('email', 'E-mail')}
              </div>
              <div>
                <label className={labelClass}>Especialidades / serviços credenciados *</label>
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
                            : 'border-gray-300 text-gray-700 dark:border-gray-600 dark:text-gray-200'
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
                <textarea className={inputClass} rows={2} value={form.notes} onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))} />
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">* obrigatório. Informe ao menos um contato (telefone ou e-mail).</p>
              <div className="flex gap-2">
                <button type="button" className={btnPrimary} disabled={saving} onClick={saveForm}>
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
                <button type="button" className={btnSecondary} disabled={saving} onClick={() => setFormOpen(false)}>Cancelar</button>
              </div>
            </div>
          ) : null}

          {statusFor ? (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 dark:border-amber-800 dark:bg-amber-950/20">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">
                Mudar situação: {statusFor.name} (hoje: {STATUS_LABEL[statusFor.status] ?? statusFor.status})
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelClass}>Nova situação</label>
                  <select className={inputClass} value={newStatus} onChange={(e) => setNewStatus(e.target.value)}>
                    <option value="">Escolha</option>
                    {STATUS_OPTIONS.filter((s) => s.value !== statusFor.status).map((s) => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass}>Motivo *</label>
                  <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
                </div>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                Só empresas ativas podem ser escolhidas como executoras nas OS. Nada é apagado: as OS já feitas continuam ligadas à empresa.
              </p>
              <div className="flex gap-2">
                <button type="button" className={btnPrimary} disabled={saving || !newStatus || reason.trim().length < 5} onClick={saveStatus}>
                  {saving ? 'Salvando...' : 'Confirmar'}
                </button>
                <button type="button" className={btnSecondary} disabled={saving} onClick={() => setStatusFor(null)}>Cancelar</button>
              </div>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
            <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-700">
              <thead className="bg-gray-50 text-left text-xs font-semibold uppercase text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                <tr>
                  <th className="px-3 py-2">Empresa</th>
                  <th className="px-3 py-2">Especialidades</th>
                  <th className="px-3 py-2">Cidade</th>
                  <th className="px-3 py-2">Responsável / contato</th>
                  <th className="px-3 py-2">Situação</th>
                  <th className="px-3 py-2">OS</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {isLoading ? (
                  <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-500">Carregando...</td></tr>
                ) : providers.length === 0 ? (
                  <tr><td colSpan={7} className="px-3 py-6 text-center text-gray-500">Nenhuma credenciada encontrada.</td></tr>
                ) : (
                  providers.map((p) => (
                    <React.Fragment key={p.id}>
                      <tr className="align-top">
                        <td className="px-3 py-2">
                          <div className="font-medium text-gray-900 dark:text-gray-100">{p.name}</div>
                          <div className="text-xs text-gray-500">
                            {p.tradeName ? `${p.tradeName} · ` : ''}CNPJ {formatCnpj(p.document) || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2">{p.specialties.map((s) => s.name).join(', ') || '—'}</td>
                        <td className="px-3 py-2">{[p.city, p.state].filter(Boolean).join('/') || '—'}</td>
                        <td className="px-3 py-2">
                          <div>{p.responsibleName || '—'}</div>
                          <div className="text-xs text-gray-500">{[p.phone, p.email].filter(Boolean).join(' · ')}</div>
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_BADGE[p.status] ?? STATUS_BADGE.INACTIVE}`}>
                            {STATUS_LABEL[p.status] ?? p.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 tabular-nums">{p.workOrderCount}</td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <button type="button" className={btnSecondary} onClick={() => openEdit(p)}>Editar</button>
                            <button
                              type="button"
                              className={btnSecondary}
                              onClick={() => {
                                setStatusFor(p);
                                setNewStatus('');
                                setReason('');
                              }}
                            >
                              Situação
                            </button>
                            <button type="button" className={btnSecondary} onClick={() => setHistoryId((prev) => (prev === p.id ? null : p.id))}>
                              Histórico
                            </button>
                            <button type="button" className={btnSecondary} onClick={() => setAccessesId((prev) => (prev === p.id ? null : p.id))}>
                              Acessos
                            </button>
                          </div>
                        </td>
                      </tr>
                      {historyId === p.id ? (
                        <tr className="bg-gray-50 dark:bg-gray-800/50">
                          <td colSpan={7} className="px-3 py-2 text-xs text-gray-700 dark:text-gray-300">
                            {(p.statusLog ?? []).length === 0 ? (
                              <p>Nenhuma mudança de situação registrada.</p>
                            ) : (
                              <ul className="space-y-0.5">
                                {[...(p.statusLog ?? [])].reverse().map((log, i) => (
                                  <li key={`${log.at}-${i}`}>
                                    {when(log.at)} · {log.byName ?? 'Usuário'}: {STATUS_LABEL[log.from] ?? log.from} → {STATUS_LABEL[log.to] ?? log.to}. Motivo: {log.reason}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                        </tr>
                      ) : null}
                      {accessesId === p.id ? (
                        <tr className="bg-gray-50 dark:bg-gray-800/50">
                          <td colSpan={7} className="px-3 py-3">
                            <ProviderAccessesPanel providerId={p.id} providerStatus={p.status} />
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
