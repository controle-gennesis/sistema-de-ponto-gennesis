'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  FileText,
  Hourglass,
  Landmark,
  Plus,
  Receipt,
  ScrollText,
  TrendingDown,
  Wallet,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { maskCurrencyInputBrOrEmpty, parseCurrencyInputBr } from '@/lib/maskCurrencyBr';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { CadastroListEmpty, CadastroListLoading } from '@/components/ui/CadastroListSummary';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses } from '@/components/ui/RowActionMenu';
import { getListTableRowClassName, ListRowNavigableLabel } from '@/components/ui/listTableUi';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';

/** Empenhos, vigência e situação do contrato (POC 2.1, req 09) e saldo usado pelas OS (req 10). */
type Movement = {
  id: string;
  kind: 'REFORCO' | 'ANULACAO' | 'CONSUMO';
  kindLabel: string;
  amount: number;
  reason: string | null;
  sourceLabel: string | null;
  workOrderId: string | null;
  byName: string | null;
  createdAt: string;
};
type Commitment = {
  id: string;
  number: string;
  issueDate: string;
  description: string | null;
  createdByName: string | null;
  original: number;
  reinforced: number;
  annulled: number;
  current: number;
  used: number;
  balance: number;
  movements: Movement[];
};
type StatusLog = { at: string; byName?: string; from: string; to: string; reason: string };
type Overview = {
  contract: {
    id: string;
    number: string;
    name: string;
    startDate: string;
    endDate: string;
    status: 'VIGENTE' | 'SUSPENSO' | 'ENCERRADO';
    statusLabel: string;
    termExpired: boolean;
    statusLog: StatusLog[];
  };
  totals: { contractValue: number; committed: number; toCommit: number; used: number; balance: number };
  commitments: Commitment[];
  canManage: boolean;
};

const STATUS_LABEL: Record<string, string> = { VIGENTE: 'Vigente', SUSPENSO: 'Suspenso', ENCERRADO: 'Encerrado' };
const STATUS_CLS: Record<string, string> = {
  VIGENTE: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  SUSPENSO: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200',
  ENCERRADO: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
};
const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dateBr = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const inputCls = 'input w-full';
const labelCls = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const star = <span className="text-red-500">*</span>;
const BTN_CANCEL =
  'rounded-lg bg-gray-100 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600';
const BTN_SAVE = 'rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:opacity-50';
const BTN_OUTLINE_RED =
  'flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40';
const BTN_OUTLINE_GRAY =
  'flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';

type Ajuste = { id: string; kind: 'REFORCO' | 'ANULACAO' };

export function ContratoEmpenhosTab({ contractId }: { contractId: string }) {
  const queryClient = useQueryClient();
  const key = ['contract-commitments', contractId];
  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get(`/contracts/${contractId}/commitments`)).data.data as Overview,
  });

  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [nNumber, setNNumber] = useState('');
  const [nDate, setNDate] = useState(todayIso());
  const [nValue, setNValue] = useState('');
  const [nDesc, setNDesc] = useState('');
  const [adjusting, setAdjusting] = useState<Ajuste | null>(null);
  const [aValue, setAValue] = useState('');
  const [aReason, setAReason] = useState('');
  const [statusEdit, setStatusEdit] = useState(false);
  const [newStatus, setNewStatus] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const commitments = data?.commitments ?? [];
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(commitments);

  const run = async (fn: () => Promise<{ data: { data: Overview } }>, ok: string) => {
    setSaving(true);
    try {
      const res = await fn();
      queryClient.setQueryData(key, res.data.data);
      toast.success(ok);
      return true;
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível salvar');
      return false;
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <CadastroListLoading message="Carregando empenhos..." />;
  if (error || !data) {
    return (
      <p className="p-4 text-sm text-red-600">
        {(error as any)?.response?.data?.message ?? 'Não foi possível carregar os empenhos.'}
      </p>
    );
  }
  const { contract, totals, canManage } = data;
  const operational = contract.status === 'VIGENTE' && !contract.termExpired;
  const extrato = commitments.find((c) => c.id === open) ?? null;
  const ajusteCommitment = adjusting ? commitments.find((c) => c.id === adjusting.id) ?? null : null;
  const statusOptions = labeledToSelectOptions(
    Object.entries(STATUS_LABEL)
      .filter(([k]) => k !== contract.status)
      .map(([value, label]) => ({ value, label }))
  );

  const closeCreate = () => {
    setCreating(false);
    setNNumber('');
    setNDate(todayIso());
    setNValue('');
    setNDesc('');
  };
  const closeAdjust = () => {
    setAdjusting(null);
    setAValue('');
    setAReason('');
  };
  const closeStatus = () => {
    setStatusEdit(false);
    setNewStatus('');
    setStatusReason('');
  };

  const submitCreate = async () => {
    if (!nNumber.trim()) return toast.error('Informe o número do empenho');
    if (!nValue) return toast.error('Informe o valor do empenho');
    const ok = await run(
      () =>
        api.post(`/contracts/${contractId}/commitments`, {
          number: nNumber,
          issueDate: nDate,
          originalValue: parseCurrencyInputBr(nValue) ?? 0,
          description: nDesc,
        }),
      'Empenho cadastrado'
    );
    if (ok) closeCreate();
  };

  const submitAdjust = async () => {
    if (!adjusting) return;
    if (!aValue) return toast.error('Informe o valor');
    if (aReason.trim().length < 5) return toast.error('Informe a justificativa (mínimo de 5 letras)');
    const ok = await run(
      () =>
        api.post(`/contracts/${contractId}/commitments/${adjusting.id}/movements`, {
          kind: adjusting.kind,
          amount: parseCurrencyInputBr(aValue) ?? 0,
          reason: aReason,
        }),
      adjusting.kind === 'REFORCO' ? 'Reforço registrado' : 'Anulação registrada'
    );
    if (ok) closeAdjust();
  };

  const submitStatus = async () => {
    if (!newStatus) return toast.error('Escolha a nova situação');
    if (statusReason.trim().length < 5) return toast.error('Informe o motivo (mínimo de 5 letras)');
    const ok = await run(
      () => api.post(`/contracts/${contractId}/status`, { status: newStatus, reason: statusReason }),
      'Situação alterada'
    );
    if (ok) closeStatus();
  };

  const footer = (onCancel: () => void, onSave: () => void, label: string) => (
    <div className="flex justify-end gap-3">
      <button type="button" onClick={onCancel} className={BTN_CANCEL}>
        Cancelar
      </button>
      <button type="button" onClick={onSave} disabled={saving} className={BTN_SAVE}>
        {label}
      </button>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Totais */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <FilterStatCard
          label="Valor do contrato"
          count={money(totals.contractValue)}
          icon={FileText}
          iconBg="bg-blue-100 dark:bg-blue-900/30"
          iconColor="text-blue-600 dark:text-blue-400"
        />
        <FilterStatCard
          label="Total empenhado"
          count={money(totals.committed)}
          icon={Landmark}
          iconBg="bg-red-100 dark:bg-red-900/30"
          iconColor="text-red-600 dark:text-red-400"
        />
        <FilterStatCard
          label="A empenhar"
          count={money(totals.toCommit)}
          icon={Hourglass}
          iconBg="bg-amber-100 dark:bg-amber-900/30"
          iconColor="text-amber-600 dark:text-amber-400"
        />
        <FilterStatCard
          label="Usado"
          count={money(totals.used)}
          icon={TrendingDown}
          iconBg="bg-purple-100 dark:bg-purple-900/30"
          iconColor="text-purple-600 dark:text-purple-400"
        />
        <FilterStatCard
          label="Saldo disponível"
          count={money(totals.balance)}
          icon={Wallet}
          iconBg="bg-green-100 dark:bg-green-900/30"
          iconColor="text-green-600 dark:text-green-400"
        />
      </div>

      {/* Contrato: vigência e situação */}
      <Card className={cadastroListClasses.card}>
        <CardHeader
          className={`${cadastroListClasses.cardHeader} ${
            !operational || contract.statusLog.length ? '' : '!pb-6'
          }`}
        >
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 sm:p-3 dark:bg-red-900/30">
                <ScrollText className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-900 dark:text-gray-100">
                  Contrato {contract.number}
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLS[contract.status]}`}>
                    {contract.statusLabel}
                  </span>
                  {contract.termExpired ? (
                    <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-900/30 dark:text-red-300">
                      Vigência vencida
                    </span>
                  ) : null}
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  Vigência de {dateBr(contract.startDate)} a {dateBr(contract.endDate)}
                </p>
              </div>
            </div>
            {canManage ? (
              <div className={cadastroListClasses.cardToolbar}>
                <button type="button" className={BTN_OUTLINE_GRAY} onClick={() => setStatusEdit(true)}>
                  Alterar Situação
                </button>
              </div>
            ) : null}
          </div>
        </CardHeader>
        {!operational || contract.statusLog.length ? (
          <CardContent className="space-y-4 pb-5">
            {!operational ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
                Com o contrato fora de vigência ou não vigente, não é possível cadastrar empenho nem usar saldo.
              </p>
            ) : null}
            {contract.statusLog.length ? (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  Histórico da situação
                </p>
                <ul className="space-y-1.5">
                  {[...contract.statusLog].reverse().map((s, i) => (
                    <li key={i} className="text-sm text-gray-600 dark:text-gray-300">
                      <span className="text-gray-500 dark:text-gray-400">{when(s.at)}</span> · {s.byName ?? 'usuário'}:{' '}
                      {STATUS_LABEL[s.from]} → <strong>{STATUS_LABEL[s.to]}</strong>. Motivo: {s.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        ) : null}
      </Card>

      {/* Empenhos */}
      <Card className={cadastroListClasses.card}>
        <CardHeader className={cadastroListClasses.cardHeader}>
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 sm:p-3 dark:bg-red-900/30">
                <Landmark className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Empenhos</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {commitments.length === 1 ? '1 empenho' : `${commitments.length} empenhos`}
                </p>
              </div>
            </div>
            {canManage && operational ? (
              <div className={cadastroListClasses.cardToolbar}>
                <button type="button" className={BTN_OUTLINE_RED} onClick={() => setCreating(true)}>
                  <Plus className="h-4 w-4 shrink-0" />
                  <span>Novo Empenho</span>
                </button>
              </div>
            ) : null}
          </div>
        </CardHeader>

        <CardContent className={cadastroListClasses.cardContent}>
          {commitments.length === 0 ? (
            <CadastroListEmpty
              icon={Landmark}
              title="Nenhum empenho cadastrado"
              hint={canManage && operational ? 'Cadastre um novo empenho para começar' : undefined}
            />
          ) : (
            <div className="table-scroll">
              <table className={cadastroListClasses.table} data-cc-skip-column-customizer="1">
                <thead className="border-b border-gray-200 dark:border-gray-700">
                  <tr>
                    <th className={cadastroListClasses.th}>Empenho</th>
                    <th className={cadastroListClasses.th}>Emissão</th>
                    <th className={cadastroListClasses.th}>Valor Original</th>
                    <th className={cadastroListClasses.th}>Reforços / Anulações</th>
                    <th className={cadastroListClasses.th}>Usado</th>
                    <th className={cadastroListClasses.th}>Saldo</th>
                    <th className={cadastroListClasses.thRight}>Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                  {commitments.map((c) => {
                    const pctUsed = c.current > 0 ? Math.min(100, (c.used / c.current) * 100) : 0;
                    return (
                      <tr key={c.id} className={getListTableRowClassName(true)} onClick={() => setOpen(c.id)}>
                        <td className="px-3 py-4 sm:px-6">
                          <ListRowNavigableLabel className="font-medium">{c.number}</ListRowNavigableLabel>
                          {c.description ? (
                            <p className="text-xs text-gray-500 dark:text-gray-400">{c.description}</p>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-600 dark:text-gray-300 sm:px-6">
                          {dateBr(c.issueDate)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-900 dark:text-gray-100 sm:px-6">
                          {money(c.original)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-sm sm:px-6">
                          {c.reinforced ? (
                            <span className="text-emerald-700 dark:text-emerald-300">+{money(c.reinforced)}</span>
                          ) : null}
                          {c.reinforced && c.annulled ? ' / ' : null}
                          {c.annulled ? (
                            <span className="text-red-700 dark:text-red-300">-{money(c.annulled)}</span>
                          ) : null}
                          {!c.reinforced && !c.annulled ? <span className="text-gray-400">-</span> : null}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-sm text-gray-900 dark:text-gray-100 sm:px-6">
                          {money(c.used)}
                          <div className="mt-1.5 h-1.5 w-28 rounded-full bg-gray-200 dark:bg-gray-700">
                            <div
                              className={`h-1.5 rounded-full ${pctUsed >= 90 ? 'bg-red-600' : 'bg-emerald-600'}`}
                              style={{ width: `${pctUsed}%` }}
                            />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-sm font-semibold text-gray-900 dark:text-gray-100 sm:px-6">
                          {money(c.balance)}
                        </td>
                        <RowActionMenuCell
                          isOpen={isRowMenuOpen(c.id)}
                          onToggle={(e) => {
                            e.stopPropagation();
                            toggleRowActionMenu(c.id, e.currentTarget as HTMLButtonElement);
                          }}
                        />
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rowActionMenu && rowForActionMenu ? (
            <RowActionMenuPortal
              menu={rowActionMenu}
              onClose={closeRowActionMenu}
              onEdit={() => {}}
              onDelete={() => {}}
              hideDefaultActions
              extraItems={[
                {
                  label: 'Ver Extrato',
                  icon: <Receipt className="h-4 w-4" />,
                  onClick: () => setOpen(rowForActionMenu.id),
                },
                ...(canManage && operational
                  ? [
                      {
                        label: 'Reforço',
                        icon: <ArrowUpCircle className="h-4 w-4" />,
                        tone: 'success' as const,
                        onClick: () => setAdjusting({ id: rowForActionMenu.id, kind: 'REFORCO' }),
                      },
                    ]
                  : []),
                ...(canManage
                  ? [
                      {
                        label: 'Anulação',
                        icon: <ArrowDownCircle className="h-4 w-4" />,
                        tone: 'danger' as const,
                        onClick: () => setAdjusting({ id: rowForActionMenu.id, kind: 'ANULACAO' }),
                      },
                    ]
                  : []),
              ]}
            />
          ) : null}
        </CardContent>
      </Card>

      {/* Novo empenho */}
      {creating ? (
        <Modal
          isOpen
          onClose={closeCreate}
          title="Novo Empenho"
          size="md"
          confirmBeforeClose
          footer={footer(closeCreate, submitCreate, 'Criar')}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitCreate();
            }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls}>Número {star}</label>
                <input
                  className={inputCls}
                  autoFocus
                  placeholder="Ex.: 2026NE000123"
                  value={nNumber}
                  onChange={(e) => setNNumber(e.target.value)}
                />
              </div>
              <div>
                <label className={labelCls}>Emissão {star}</label>
                <DatePickerField
                  value={nDate}
                  onChange={setNDate}
                  placeholder="dd/mm/aaaa"
                  aria-label="Emissão"
                />
              </div>
            </div>
            <div>
              <label className={labelCls}>Valor {star}</label>
              <input
                className={inputCls}
                inputMode="decimal"
                placeholder="R$ 0,00"
                value={nValue}
                onChange={(e) => setNValue(maskCurrencyInputBrOrEmpty(e.target.value))}
              />
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Disponível para empenhar neste contrato: {money(totals.toCommit)}
              </p>
            </div>
            <div>
              <label className={labelCls}>Descrição / natureza</label>
              <input
                className={inputCls}
                placeholder="Ex.: Serviços de engenharia - obras"
                value={nDesc}
                onChange={(e) => setNDesc(e.target.value)}
              />
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Reforço / anulação */}
      {adjusting && ajusteCommitment ? (
        <Modal
          isOpen
          onClose={closeAdjust}
          title={`${adjusting.kind === 'REFORCO' ? 'Reforço' : 'Anulação'} do Empenho ${ajusteCommitment.number}`}
          size="md"
          confirmBeforeClose
          footer={footer(closeAdjust, submitAdjust, 'Salvar')}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitAdjust();
            }}
          >
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Saldo atual do empenho: <strong>{money(ajusteCommitment.balance)}</strong>.
              {adjusting.kind === 'ANULACAO' ? ' A anulação é parcial.' : ''}
            </p>
            <div>
              <label className={labelCls}>Valor {star}</label>
              <input
                className={inputCls}
                autoFocus
                inputMode="decimal"
                placeholder="R$ 0,00"
                value={aValue}
                onChange={(e) => setAValue(maskCurrencyInputBrOrEmpty(e.target.value))}
              />
            </div>
            <div>
              <label className={labelCls}>Justificativa {star}</label>
              <textarea
                className={inputCls}
                rows={3}
                placeholder={
                  adjusting.kind === 'REFORCO'
                    ? 'Ex.: Reforço para cobrir novas ordens de serviço'
                    : 'Ex.: Valor empenhado a mais, devolvido ao órgão'
                }
                value={aReason}
                onChange={(e) => setAReason(e.target.value)}
              />
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Alterar situação */}
      {statusEdit ? (
        <Modal
          isOpen
          onClose={closeStatus}
          title="Alterar Situação do Contrato"
          size="md"
          confirmBeforeClose
          footer={footer(closeStatus, submitStatus, 'Salvar')}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submitStatus();
            }}
          >
            <div>
              <label className={labelCls}>Nova situação {star}</label>
              <StringSingleSelectDropdown
                value={newStatus || undefined}
                onChange={setNewStatus}
                options={statusOptions}
                placeholder="Selecione"
                disableSearch
              />
            </div>
            <div>
              <label className={labelCls}>Motivo {star}</label>
              <textarea
                className={inputCls}
                rows={3}
                placeholder="Ex.: Contrato suspenso por ordem do órgão"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
              />
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Extrato */}
      {extrato ? (
        <Modal isOpen onClose={() => setOpen(null)} title={`Extrato do Empenho ${extrato.number}`} size="xl">
          <div className="table-scroll">
            <table className={cadastroListClasses.table} data-cc-skip-column-customizer="1">
              <thead className="border-b border-gray-200 dark:border-gray-700">
                <tr>
                  <th className={cadastroListClasses.th}>Data</th>
                  <th className={cadastroListClasses.th}>Movimento</th>
                  <th className={cadastroListClasses.th}>Usuário</th>
                  <th className={cadastroListClasses.th}>Detalhe</th>
                  <th className={cadastroListClasses.th}>Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                <tr>
                  <td className="whitespace-nowrap px-3 py-3 text-sm text-gray-600 dark:text-gray-300 sm:px-6">
                    {dateBr(extrato.issueDate)}
                  </td>
                  <td className="px-3 py-3 text-sm text-gray-900 dark:text-gray-100 sm:px-6">Emissão</td>
                  <td className="px-3 py-3 text-sm text-gray-600 dark:text-gray-300 sm:px-6">
                    {extrato.createdByName ?? '-'}
                  </td>
                  <td className="px-3 py-3 text-sm text-gray-600 dark:text-gray-300 sm:px-6">Valor original</td>
                  <td className="whitespace-nowrap px-3 py-3 text-sm font-medium text-emerald-700 dark:text-emerald-300 sm:px-6">
                    +{money(extrato.original)}
                  </td>
                </tr>
                {extrato.movements.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-3 py-3 text-sm text-gray-600 dark:text-gray-300 sm:px-6">
                      {when(m.createdAt)}
                    </td>
                    <td className="px-3 py-3 text-sm text-gray-900 dark:text-gray-100 sm:px-6">{m.kindLabel}</td>
                    <td className="px-3 py-3 text-sm text-gray-600 dark:text-gray-300 sm:px-6">{m.byName ?? '-'}</td>
                    <td className="px-3 py-3 text-sm text-gray-600 dark:text-gray-300 sm:px-6">
                      {m.sourceLabel ? (
                        m.workOrderId ? (
                          <Link
                            className="text-red-700 hover:underline dark:text-red-400"
                            href={`/ponto/sistema-gestao-os?id=${m.workOrderId}`}
                          >
                            {m.sourceLabel}
                          </Link>
                        ) : (
                          m.sourceLabel
                        )
                      ) : null}
                      {m.reason ? (
                        <span className="block text-xs text-gray-500 dark:text-gray-400">{m.reason}</span>
                      ) : null}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-3 text-sm font-medium sm:px-6 ${
                        m.kind === 'REFORCO'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-red-700 dark:text-red-300'
                      }`}
                    >
                      {m.kind === 'REFORCO' ? '+' : '-'}
                      {money(m.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900/40">
                <tr>
                  <td colSpan={4} className="px-3 py-3 text-right text-sm font-semibold text-gray-900 dark:text-gray-100 sm:px-6">
                    Saldo
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-sm font-semibold text-gray-900 dark:text-gray-100 sm:px-6">
                    {money(extrato.balance)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
