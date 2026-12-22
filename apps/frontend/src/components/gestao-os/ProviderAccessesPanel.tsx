'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Power, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { CadastroListEmpty, CadastroListLoading, formatCadastroListId } from '@/components/ui/CadastroListSummary';
import {
  RowActionMenuCell,
  RowActionMenuPortal,
  cadastroListClasses,
  listTableRowClasses,
} from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';

/**
 * Acessos da credenciada (POC 1.2, req 02): logins das pessoas da empresa.
 * Elas entram pela mesma tela de login e caem no Portal da Credenciada.
 */
type Access = {
  userId: string;
  name: string;
  email: string;
  cpf: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  createdByName: string | null;
};

const labelClass = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnCancel =
  'rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600';
const btnSubmit = 'rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50';
const Req = () => <span className="text-red-500">*</span>;

const emptyForm = { name: '', email: '', cpf: '', password: '' };

const formatCpf = (value: string) => {
  const d = value.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
};
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

export function ProviderAccessesPanel({ providerId, providerStatus }: { providerId: string; providerStatus: string }) {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const queryKey = ['gestao-os-provider-accesses', providerId];

  const { data: accesses = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () =>
      ((await api.get(`/gestao-os/agentes/providers/${providerId}/users`)).data?.data ?? []) as Access[],
  });
  const linhas = useMemo(() => accesses.map((a) => ({ ...a, id: a.userId })), [accesses]);
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(linhas);
  const acessoDoMenu = rowForActionMenu as (Access & { id: string }) | null;

  const create = async () => {
    setSaving(true);
    try {
      const res = await api.post(`/gestao-os/agentes/providers/${providerId}/users`, form);
      queryClient.setQueryData(queryKey, res.data?.data ?? []);
      toast.success('Acesso criado. A pessoa já pode entrar pela tela de login.');
      setForm(emptyForm);
      setFormOpen(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível criar o acesso');
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (a: Access) => {
    setSaving(true);
    try {
      const res = await api.patch(`/gestao-os/agentes/providers/${providerId}/users/${a.userId}`, {
        isActive: !a.isActive,
      });
      queryClient.setQueryData(queryKey, res.data?.data ?? []);
      toast.success(a.isActive ? 'Acesso desativado' : 'Acesso reativado');
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível alterar o acesso');
    } finally {
      setSaving(false);
    }
  };

  const canCreate = providerStatus !== 'INACTIVE' && providerStatus !== 'DESCREDENCIADA';
  const podeSalvar =
    form.name.trim().length >= 2 && form.email.trim() !== '' && form.cpf.replace(/\D/g, '').length === 11 && form.password.length >= 6;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-gray-600 dark:text-gray-400">
          Quem tem acesso entra pela mesma tela de login e vê só o Portal da Credenciada, com as OS em que esta empresa
          é a executora.
        </p>
        {canCreate ? (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Novo Acesso</span>
          </button>
        ) : (
          <span className="text-xs text-gray-500">Empresa inativa ou descredenciada: não recebe acesso novo.</span>
        )}
      </div>

      {isLoading ? (
        <CadastroListLoading message="Carregando acessos..." />
      ) : accesses.length === 0 ? (
        <CadastroListEmpty
          icon={Users}
          title="Nenhum acesso criado"
          hint={canCreate ? 'Use “Novo Acesso” para criar o login de uma pessoa da empresa' : 'Esta empresa não recebe acesso novo'}
        />
      ) : (
        <div className="table-scroll">
          <table className={cadastroListClasses.table}>
            <thead className="border-b border-gray-200 dark:border-gray-700">
              <tr>
                <th className={`${cadastroListClasses.th} w-14 whitespace-nowrap !px-2 sm:!px-3`}>ID</th>
                <th className={`${cadastroListClasses.th} !pl-2 sm:!pl-3`}>Pessoa</th>
                <th className={cadastroListClasses.thCenter}>CPF</th>
                <th className={cadastroListClasses.thCenter}>Situação</th>
                <th className={cadastroListClasses.thCenter}>Último Acesso</th>
                <th className={cadastroListClasses.th}>Criado por</th>
                <th className={cadastroListClasses.thRight}>Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
              {linhas.map((a, index) => (
                <tr key={a.userId} className={listTableRowClasses.tr}>
                  <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                    {formatCadastroListId(null, index + 1)}
                  </td>
                  <td className="py-4 pl-2 pr-3 sm:pl-3 sm:pr-6">
                    <div className="text-sm font-medium text-gray-900 dark:text-gray-100">{a.name}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">{a.email}</div>
                  </td>
                  <td className={cadastroListClasses.tdCenter}>{formatCpf(a.cpf)}</td>
                  <td className={cadastroListClasses.tdCenter}>
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        a.isActive
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                          : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                      }`}
                    >
                      {a.isActive ? 'Ativo' : 'Desativado'}
                    </span>
                  </td>
                  <td className={cadastroListClasses.tdCenter}>{when(a.lastLoginAt)}</td>
                  <td className="px-3 py-4 sm:px-6">
                    <div className="text-sm text-gray-900 dark:text-gray-100">{a.createdByName ?? '—'}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">{when(a.createdAt)}</div>
                  </td>
                  <RowActionMenuCell
                    isOpen={isRowMenuOpen(a.id)}
                    onToggle={(e) => toggleRowActionMenu(a.id, e.currentTarget as HTMLButtonElement)}
                  />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rowActionMenu && acessoDoMenu ? (
        <RowActionMenuPortal
          menu={rowActionMenu}
          onClose={closeRowActionMenu}
          hideDefaultActions
          zIndex={3000}
          extraItems={[
            {
              label: acessoDoMenu.isActive ? 'Desativar' : 'Reativar',
              icon: <Power className="h-4 w-4" />,
              tone: acessoDoMenu.isActive ? 'danger' : 'success',
              disabled: saving,
              onClick: () => {
                void toggle(acessoDoMenu);
                closeRowActionMenu();
              },
            },
          ]}
        />
      ) : null}

      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title="Novo Acesso"
        size="lg"
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" className={btnCancel} disabled={saving} onClick={() => setFormOpen(false)}>
              Cancelar
            </button>
            <button type="button" className={btnSubmit} disabled={saving || !podeSalvar} onClick={create}>
              {saving ? 'Salvando...' : 'Criar Acesso'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass}>
                Nome da pessoa <Req />
              </label>
              <input
                className={inputClass}
                autoComplete="off"
                placeholder="Nome completo"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>
                E-mail <Req />
              </label>
              <input
                className={inputClass}
                autoComplete="off"
                placeholder="email@empresa.com.br"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>
                CPF <Req />
              </label>
              <input
                className={inputClass}
                autoComplete="off"
                placeholder="000.000.000-00"
                value={form.cpf}
                onChange={(e) => setForm((p) => ({ ...p, cpf: formatCpf(e.target.value) }))}
              />
            </div>
            <div>
              <label className={labelClass}>
                Senha temporária <Req />
              </label>
              <input
                className={inputClass}
                type="text"
                autoComplete="new-password"
                placeholder="Mínimo de 6 caracteres"
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
              />
            </div>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            O nome aparece com a empresa entre parênteses no histórico da OS, nos comentários e na Auditoria.
          </p>
        </div>
      </Modal>
    </div>
  );
}
