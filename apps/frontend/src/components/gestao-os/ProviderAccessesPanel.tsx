'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/lib/api';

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

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const labelClass = 'mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300';
const btnSecondary =
  'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';
const btnPrimary =
  'rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50';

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

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Acessos da credenciada</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Quem tem acesso entra pela mesma tela de login e vê só o Portal da Credenciada, com as OS em que esta
            empresa é a executora.
          </p>
        </div>
        {canCreate ? (
          <button type="button" className={btnSecondary} onClick={() => setFormOpen((v) => !v)}>
            {formOpen ? 'Fechar' : 'Criar acesso'}
          </button>
        ) : (
          <span className="text-xs text-gray-500">Empresa inativa ou descredenciada: não recebe acesso novo.</span>
        )}
      </div>

      {formOpen ? (
        <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={labelClass}>Nome da pessoa *</label>
              <input
                className={inputClass}
                autoComplete="off"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>E-mail *</label>
              <input
                className={inputClass}
                autoComplete="off"
                value={form.email}
                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
              />
            </div>
            <div>
              <label className={labelClass}>CPF *</label>
              <input
                className={inputClass}
                autoComplete="off"
                placeholder="000.000.000-00"
                value={form.cpf}
                onChange={(e) => setForm((p) => ({ ...p, cpf: formatCpf(e.target.value) }))}
              />
            </div>
            <div>
              <label className={labelClass}>Senha temporária *</label>
              <input
                className={inputClass}
                type="text"
                autoComplete="new-password"
                placeholder="mínimo 6 caracteres"
                value={form.password}
                onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
              />
            </div>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            O nome aparece com a empresa entre parênteses no histórico da OS, nos comentários e na Auditoria.
          </p>
          <button type="button" className={btnPrimary} disabled={saving} onClick={create}>
            {saving ? 'Salvando...' : 'Criar acesso'}
          </button>
        </div>
      ) : null}

      {isLoading ? (
        <p className="text-xs text-gray-500">Carregando...</p>
      ) : accesses.length === 0 ? (
        <p className="text-xs text-gray-500">Nenhum acesso criado para esta empresa.</p>
      ) : (
        <table className="min-w-full text-xs">
          <thead className="text-left text-gray-500">
            <tr>
              <th className="py-1 pr-3">Pessoa</th>
              <th className="py-1 pr-3">E-mail</th>
              <th className="py-1 pr-3">CPF</th>
              <th className="py-1 pr-3">Situação</th>
              <th className="py-1 pr-3">Último acesso</th>
              <th className="py-1 pr-3">Criado por</th>
              <th className="py-1"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
            {accesses.map((a) => (
              <tr key={a.userId}>
                <td className="py-1.5 pr-3 font-medium text-gray-900 dark:text-gray-100">{a.name}</td>
                <td className="py-1.5 pr-3">{a.email}</td>
                <td className="py-1.5 pr-3">{formatCpf(a.cpf)}</td>
                <td className="py-1.5 pr-3">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${
                      a.isActive
                        ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200'
                        : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200'
                    }`}
                  >
                    {a.isActive ? 'Ativo' : 'Desativado'}
                  </span>
                </td>
                <td className="py-1.5 pr-3">{when(a.lastLoginAt)}</td>
                <td className="py-1.5 pr-3">
                  {a.createdByName ?? '—'} · {when(a.createdAt)}
                </td>
                <td className="py-1.5 text-right">
                  <button type="button" className={btnSecondary} disabled={saving} onClick={() => toggle(a)}>
                    {a.isActive ? 'Desativar' : 'Reativar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
