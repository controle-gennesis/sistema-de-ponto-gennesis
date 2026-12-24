'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardList, Plus, Ruler, Search, Wallet, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { formatCurrencyInputBrFromNumber, maskCurrencyInputBrOrEmpty, parseCurrencyInputBr } from '@/lib/maskCurrencyBr';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { CadastroListEmpty, CadastroListLoading } from '@/components/ui/CadastroListSummary';
import { RowActionMenuCell, RowActionMenuPortal, cadastroListClasses } from '@/components/ui/RowActionMenu';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';

type Medicao = {
  id: string;
  groupName: string;
  code: string;
  invoiceNumbers?: string | null;
  value: number;
  invoiceIssueDate?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  status: string;
  receivedValue?: number | null;
  notes?: string | null;
  /** ORCAMENTO = veio do boletim do orçamento (código, valor e período seguem o orçamento). */
  source?: string;
  sourceOrcamentoId?: string | null;
};

/** O status não é digitado: sai das notas e do valor recebido. */
type SituacaoMedicao = { label: string; style: string };
const SITUACAO_STYLE = {
  aFaturar: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  faturada: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  parcial: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300',
  paga: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
};
const situacaoDe = (m: Pick<Medicao, 'value' | 'invoiceNumbers' | 'receivedValue'>): SituacaoMedicao => {
  const recebido = Number(m.receivedValue ?? 0);
  if (recebido > 0) {
    return Math.round(recebido * 100) >= Math.round(m.value * 100)
      ? { label: 'Paga', style: SITUACAO_STYLE.paga }
      : { label: 'Paga em parte', style: SITUACAO_STYLE.parcial };
  }
  if ((m.invoiceNumbers ?? '').trim()) return { label: 'Faturada', style: SITUACAO_STYLE.faturada };
  return { label: 'A faturar', style: SITUACAO_STYLE.aFaturar };
};

const SEM_GRUPO = 'Sem obra definida';

const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message ||
  (e instanceof Error && !(e as { response?: unknown }).response ? e.message : '') ||
  fallback;

const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Datas de calendário vêm como AAAA-MM-DD…: lê o texto direto, sem passar por fuso. */
const dayOf = (iso?: string | null) => (iso ? iso.slice(0, 10) : '');
const dateBr = (iso?: string | null) => {
  const d = dayOf(iso);
  return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '-';
};

type Form = {
  groupName: string;
  code: string;
  invoiceNumbers: string;
  value: string;
  invoiceIssueDate: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  receivedValue: string;
  notes: string;
};
const EMPTY_FORM: Form = {
  groupName: '',
  code: '',
  invoiceNumbers: '',
  value: '',
  invoiceIssueDate: '',
  periodStart: '',
  periodEnd: '',
  status: 'EM_ANALISE',
  receivedValue: '',
  notes: '',
};

/** Aba «Medição» do contrato: boletins de medição lançados à mão, agrupados por obra. */
export function ContratoMedicaoTab({
  contractId,
  canManage,
  orcamentoIds,
}: {
  contractId: string;
  canManage: boolean;
  /** Dentro da janela de uma OS: mostra só as medições dos orçamentos dessa OS. */
  orcamentoIds?: string[];
}) {
  const naOs = !!orcamentoIds;
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Medicao | null>(null);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [deleteRow, setDeleteRow] = useState<Medicao | null>(null);
  const [notasRow, setNotasRow] = useState<Medicao | null>(null);
  const [notasTexto, setNotasTexto] = useState('');
  const [recebRow, setRecebRow] = useState<Medicao | null>(null);
  const [recebTexto, setRecebTexto] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['contract-measurements', contractId],
    enabled: !!contractId,
    queryFn: async () => (await api.get(`/contracts/${contractId}/measurements`)).data,
  });
  const todas: Medicao[] = data?.data ?? [];
  const items: Medicao[] = useMemo(() => {
    if (!orcamentoIds) return todas;
    const ids = new Set(orcamentoIds);
    return todas.filter((m) => !!m.sourceOrcamentoId && ids.has(m.sourceOrcamentoId));
  }, [todas, orcamentoIds]);

  const { data: obrasData } = useQuery({
    queryKey: ['obras', 'contrato', contractId, 'medicao'],
    enabled: !!contractId,
    queryFn: async () => (await api.get('/obras', { params: { contratoId: contractId, limit: 500 } })).data,
  });
  const obraNames: string[] = useMemo(
    () => ((obrasData?.data ?? []) as Array<{ name: string }>).map((o) => o.name).filter(Boolean),
    [obrasData]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((m) =>
      [m.code, m.groupName, m.invoiceNumbers, m.notes, situacaoDe(m).label]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [items, search]);

  const groups = useMemo(() => {
    const map = new Map<string, Medicao[]>();
    for (const m of filtered) {
      const key = m.groupName.trim() || SEM_GRUPO;
      map.set(key, [...(map.get(key) ?? []), m]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  }, [filtered]);

  /** Obras do contrato; se a medição já tem uma obra que não está mais no cadastro, ela continua na lista. */
  const obraOptions = useMemo(() => {
    const set = new Set(obraNames);
    if (form.groupName.trim()) set.add(form.groupName.trim());
    return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
  }, [obraNames, form.groupName]);

  const totals = useMemo(() => {
    const medido = items.reduce((s, m) => s + m.value, 0);
    const recebido = items.reduce((s, m) => s + (m.receivedValue ?? 0), 0);
    return { medido, recebido, aReceber: Math.max(medido - recebido, 0) };
  }, [items]);

  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(filtered);

  const closeForm = () => {
    setShowForm(false);
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const openNew = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEdit = (m: Medicao) => {
    setEditing(m);
    setForm({
      groupName: m.groupName ?? '',
      code: m.code,
      invoiceNumbers: m.invoiceNumbers ?? '',
      value: formatCurrencyInputBrFromNumber(m.value),
      invoiceIssueDate: dayOf(m.invoiceIssueDate),
      periodStart: dayOf(m.periodStart),
      periodEnd: dayOf(m.periodEnd),
      status: m.status,
      receivedValue: m.receivedValue == null ? '' : formatCurrencyInputBrFromNumber(m.receivedValue),
      notes: m.notes ?? '',
    });
    setShowForm(true);
  };

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['contract-measurements', contractId] });

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        groupName: form.groupName.trim(),
        code: form.code.trim(),
        invoiceNumbers: form.invoiceNumbers.trim(),
        value: parseCurrencyInputBr(form.value) ?? '',
        invoiceIssueDate: form.invoiceIssueDate,
        periodStart: form.periodStart,
        periodEnd: form.periodEnd,
        status: form.status,
        receivedValue: parseCurrencyInputBr(form.receivedValue) ?? '',
        notes: form.notes.trim(),
      };
      if (editing) return api.patch(`/contracts/${contractId}/measurements/${editing.id}`, body);
      return api.post(`/contracts/${contractId}/measurements`, body);
    },
    onSuccess: () => {
      toast.success(editing ? 'Medição atualizada!' : 'Medição cadastrada!');
      closeForm();
      refresh();
    },
    onError: (e) => toast.error(errMsg(e, 'Erro ao salvar a medição')),
  });

  const notasMutation = useMutation({
    mutationFn: async () =>
      api.patch(`/contracts/${contractId}/measurements/${notasRow!.id}`, { invoiceNumbers: notasTexto.trim() }),
    onSuccess: () => {
      toast.success('Notas salvas!');
      setNotasRow(null);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e, 'Erro ao salvar as notas')),
  });

  const recebMutation = useMutation({
    mutationFn: async () => {
      const v = parseCurrencyInputBr(recebTexto);
      if (v != null && Math.round(v * 100) > Math.round(recebRow!.value * 100)) {
        throw new Error(`O valor recebido não pode ser maior que o valor da medição (${money(recebRow!.value)})`);
      }
      return api.patch(`/contracts/${contractId}/measurements/${recebRow!.id}`, { receivedValue: v ?? '' });
    },
    onSuccess: () => {
      toast.success('Recebimento salvo!');
      setRecebRow(null);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e, 'Erro ao salvar o recebimento')),
  });

  const abrirReceb = (m: Medicao) => {
    setRecebTexto(m.receivedValue == null ? '' : formatCurrencyInputBrFromNumber(m.receivedValue));
    setRecebRow(m);
  };

  const abrirNotas = (m: Medicao) => {
    setNotasTexto(m.invoiceNumbers || '');
    setNotasRow(m);
  };

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => api.delete(`/contracts/${contractId}/measurements/${id}`),
    onSuccess: () => {
      toast.success('Medição excluída');
      setDeleteRow(null);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e, 'Erro ao excluir')),
  });

  const submit = () => {
    if (!form.code.trim()) return toast.error('Informe a medição (ex.: BM 01)');
    const valorForm = parseCurrencyInputBr(form.value);
    if (valorForm == null) return toast.error('Informe o valor da medição');
    const recebForm = parseCurrencyInputBr(form.receivedValue);
    if (recebForm != null && Math.round(recebForm * 100) > Math.round(valorForm * 100)) {
      return toast.error('O valor recebido não pode ser maior que o valor da medição');
    }
    saveMutation.mutate();
  };

  const locked = editing?.source === 'ORCAMENTO';
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const inputCls = 'input w-full';
  const labelCls = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
  const star = <span className="text-red-500">*</span>;

  return (
    <div className="space-y-5">
      {naOs ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Medições', valor: String(items.length), cor: 'text-gray-900 dark:text-gray-100' },
            { label: 'Total medido', valor: money(totals.medido), cor: 'text-gray-900 dark:text-gray-100' },
            { label: 'Total recebido', valor: money(totals.recebido), cor: 'text-green-700 dark:text-green-400' },
            { label: 'A receber', valor: money(totals.aReceber), cor: 'text-amber-700 dark:text-amber-400' },
          ].map((c) => (
            <div key={c.label} className="rounded-xl border border-gray-200 bg-gray-50/60 px-4 py-3 dark:border-gray-700 dark:bg-gray-900/30">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{c.label}</p>
              <p className={`mt-0.5 whitespace-nowrap text-lg font-bold tabular-nums ${c.cor}`}>{isLoading ? '...' : c.valor}</p>
            </div>
          ))}
        </div>
      ) : null}
      <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 ${naOs ? 'hidden' : ''}`}>
        <FilterStatCard
          label="Medições"
          count={items.length}
          icon={ClipboardList}
          iconBg="bg-blue-100 dark:bg-blue-900/30"
          iconColor="text-blue-600 dark:text-blue-400"
          loading={isLoading}
        />
        <FilterStatCard
          label="Total medido"
          count={money(totals.medido)}
          icon={Ruler}
          iconBg="bg-red-100 dark:bg-red-900/30"
          iconColor="text-red-600 dark:text-red-400"
          loading={isLoading}
        />
        <FilterStatCard
          label="Total recebido"
          count={money(totals.recebido)}
          icon={CheckCircle2}
          iconBg="bg-green-100 dark:bg-green-900/30"
          iconColor="text-green-600 dark:text-green-400"
          loading={isLoading}
        />
        <FilterStatCard
          label="A receber"
          count={money(totals.aReceber)}
          icon={Wallet}
          iconBg="bg-amber-100 dark:bg-amber-900/30"
          iconColor="text-amber-600 dark:text-amber-400"
          loading={isLoading}
        />
      </div>

      <Card
        className={
          naOs
            ? '!border-0 !bg-transparent !p-0 !shadow-none [&_td]:!px-2 [&_th]:!px-2'
            : cadastroListClasses.card
        }
      >
        <CardHeader className={`${cadastroListClasses.cardHeader} ${naOs ? 'hidden' : ''}`}>
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 sm:p-3 dark:bg-red-900/30">
                <Ruler className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Medição</h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {isLoading ? 'Carregando...' : filtered.length === 1 ? '1 medição' : `${filtered.length} medições`}
                </p>
              </div>
            </div>
            <div className={cadastroListClasses.cardToolbar}>
              <div className="relative min-w-0 w-full flex-1 basis-full sm:basis-auto sm:min-w-[240px] sm:w-[280px] sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                <input
                  type="text"
                  placeholder="Buscar medição, obra, nota..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              {canManage && !naOs ? (
                <button
                  type="button"
                  onClick={openNew}
                  className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  <span>Nova Medição</span>
                </button>
              ) : null}
            </div>
          </div>
        </CardHeader>

        <CardContent className={naOs ? '!p-0' : cadastroListClasses.cardContent}>
          {isLoading ? (
            <CadastroListLoading message="Carregando medições..." />
          ) : filtered.length === 0 ? (
            <CadastroListEmpty
              icon={Ruler}
              title="Nenhuma medição encontrada"
              hint={
                search
                  ? 'Tente ajustar a busca'
                  : naOs
                    ? 'As medições aparecem aqui quando o orçamento desta OS tem boletins de medição.'
                    : 'Cadastre uma nova medição para começar'
              }
            />
          ) : (
            <div className="space-y-8">
              {groups.map(([group, rows]) => {
                const medido = rows.reduce((s, m) => s + m.value, 0);
                const recebido = rows.reduce((s, m) => s + (m.receivedValue ?? 0), 0);
                return (
                  <div key={group}>
                    <h4 className={`mb-2 px-3 text-sm font-semibold uppercase tracking-wide text-gray-700 dark:text-gray-200 ${naOs ? '' : 'sm:px-6'}`}>
                      {group}
                    </h4>
                    <div className="table-scroll">
                      <table className={cadastroListClasses.table} data-cc-skip-column-customizer="1">
                        <thead className="border-b border-gray-200 dark:border-gray-700">
                          <tr>
                            <th className={cadastroListClasses.th}>Medição</th>
                            <th className={cadastroListClasses.thCenter}>Notas</th>
                            <th className={cadastroListClasses.thCenter}>Valor</th>
                            <th className={cadastroListClasses.thCenter}>Emissão da NF</th>
                            <th className={cadastroListClasses.thCenter}>Período</th>
                            <th className={cadastroListClasses.thCenter}>Status</th>
                            <th className={cadastroListClasses.thCenter}>Recebido</th>
                            {canManage ? <th className={cadastroListClasses.thRight}>Ação</th> : null}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                          {rows.map((m) => (
                            <tr key={m.id}>
                              <td className="px-3 py-4 text-sm font-medium text-gray-900 dark:text-gray-100 sm:px-6">
                                {m.code}
                              </td>
                              <td className="px-3 py-4 text-center text-sm text-gray-600 dark:text-gray-300 sm:px-6">
                                {canManage ? (
                                  m.invoiceNumbers ? (
                                    <button
                                      type="button"
                                      onClick={() => abrirNotas(m)}
                                      title="Editar notas"
                                      className="rounded-md px-2 py-1 transition-colors hover:bg-gray-100 dark:hover:bg-gray-700"
                                    >
                                      {m.invoiceNumbers}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => abrirNotas(m)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
                                    >
                                      <Plus className="h-3.5 w-3.5" aria-hidden />
                                      Adicionar
                                    </button>
                                  )
                                ) : (
                                  m.invoiceNumbers || '-'
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-4 text-center text-sm text-gray-900 dark:text-gray-100 sm:px-6">{money(m.value)}</td>
                              <td className="whitespace-nowrap px-3 py-4 text-center text-sm text-gray-600 dark:text-gray-300 sm:px-6">{dateBr(m.invoiceIssueDate)}</td>
                              <td className="whitespace-nowrap px-3 py-4 text-center text-sm text-gray-600 dark:text-gray-300 sm:px-6">
                                {m.periodStart || m.periodEnd ? `${dateBr(m.periodStart)} a ${dateBr(m.periodEnd)}` : '-'}
                              </td>
                              <td className="px-3 py-4 text-center sm:px-6">
                                <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${situacaoDe(m).style}`}>
                                  {situacaoDe(m).label}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-4 text-center text-sm sm:px-6">
                                {m.receivedValue == null ? (
                                  canManage ? (
                                    <button
                                      type="button"
                                      onClick={() => abrirReceb(m)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50"
                                    >
                                      <Plus className="h-3.5 w-3.5" aria-hidden />
                                      Registrar recebimento
                                    </button>
                                  ) : (
                                    <span className="text-gray-500 dark:text-gray-400">Não paga</span>
                                  )
                                ) : canManage ? (
                                  <button
                                    type="button"
                                    onClick={() => abrirReceb(m)}
                                    title="Editar valor recebido"
                                    className="rounded-md px-2 py-1 text-gray-900 transition-colors hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-gray-700"
                                  >
                                    {money(m.receivedValue)}
                                  </button>
                                ) : (
                                  <span className="text-gray-900 dark:text-gray-100">{money(m.receivedValue)}</span>
                                )}
                              </td>
                              {canManage ? (
                                <RowActionMenuCell
                                  isOpen={isRowMenuOpen(m.id)}
                                  onToggle={(e) => {
                                    e.stopPropagation();
                                    toggleRowActionMenu(m.id, e.currentTarget as HTMLButtonElement);
                                  }}
                                />
                              ) : null}
                            </tr>
                          ))}
                        </tbody>
                        <tfoot className="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900/40">
                          <tr>
                            <td className="px-3 py-3 text-xs font-semibold uppercase text-gray-500 dark:text-gray-400 sm:px-6">Total</td>
                            <td />
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm font-semibold text-gray-900 dark:text-gray-100 sm:px-6">{money(medido)}</td>
                            <td colSpan={3} />
                            <td className="whitespace-nowrap px-3 py-3 text-center text-sm font-semibold text-gray-900 dark:text-gray-100 sm:px-6">{money(recebido)}</td>
                            {canManage ? <td /> : null}
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {rowActionMenu && rowForActionMenu ? (
            <RowActionMenuPortal
              menu={rowActionMenu}
              onClose={closeRowActionMenu}
              onEdit={() => openEdit(rowForActionMenu)}
              onDelete={rowForActionMenu.source === 'ORCAMENTO' ? undefined : () => setDeleteRow(rowForActionMenu)}
            />
          ) : null}
        </CardContent>
      </Card>

      {showForm ? (
        <Modal
          isOpen
          elevated={naOs}
          onClose={closeForm}
          title={editing ? 'Editar Medição' : 'Nova Medição'}
          size="lg"
          confirmBeforeClose
          footer={
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={closeForm}
                className="rounded-lg bg-gray-100 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={saveMutation.isPending}
                className="rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {editing ? 'Atualizar' : 'Criar'}
              </button>
            </div>
          }
        >
          <form
            className="grid grid-cols-1 gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
              {editing?.source === 'ORCAMENTO' ? (
                <p className="sm:col-span-2 rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-900/20 dark:text-blue-200">
                  Esta medição vem do orçamento. Medição, valor e período mudam lá; aqui você lança as notas e o valor recebido.
                </p>
              ) : null}
            <div>
              <label className={labelCls}>Obra</label>
              <StringSingleSelectDropdown
                value={form.groupName || undefined}
                onChange={(v) => set({ groupName: v })}
                options={obraOptions}
                placeholder="Selecione a obra"
                searchPlaceholder="Buscar obra..."
                emptyOptionsMessage="Nenhuma obra cadastrada neste contrato"
                allowEmpty
                emptyOptionLabel="Sem obra"
              />
            </div>
            <div>
              <label className={labelCls}>Medição {star}</label>
              <input
                type="text"
                autoFocus
                value={form.code}
                disabled={locked}
                onChange={(e) => set({ code: e.target.value })}
                placeholder="Ex.: BM 01"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Número das notas</label>
              <input
                type="text"
                value={form.invoiceNumbers}
                onChange={(e) => set({ invoiceNumbers: e.target.value })}
                placeholder="Ex.: 4544; 4545"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Valor {star}</label>
              <input
                inputMode="decimal"
                value={form.value}
                disabled={locked}
                onChange={(e) => set({ value: maskCurrencyInputBrOrEmpty(e.target.value) })}
                placeholder="R$ 0,00"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>Emissão da NF</label>
              <DatePickerField
                value={form.invoiceIssueDate}
                onChange={(v) => set({ invoiceIssueDate: v })}
                placeholder="dd/mm/aaaa"
                aria-label="Emissão da NF"
              />
            </div>
            <div>
              <label className={labelCls}>Início do período</label>
              <DatePickerField
                value={form.periodStart}
                disabled={locked}
                onChange={(v) => set({ periodStart: v })}
                placeholder="dd/mm/aaaa"
                aria-label="Início do período"
              />
            </div>
            <div>
              <label className={labelCls}>Término do período</label>
              <DatePickerField
                value={form.periodEnd}
                disabled={locked}
                onChange={(v) => set({ periodEnd: v })}
                placeholder="dd/mm/aaaa"
                aria-label="Término do período"
              />
            </div>
            <div>
              <label className={labelCls}>Valor recebido</label>
              <input
                inputMode="decimal"
                value={form.receivedValue}
                onChange={(e) => set({ receivedValue: maskCurrencyInputBrOrEmpty(e.target.value) })}
                placeholder="R$ 0,00"
                className={inputCls}
              />
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">Deixe vazio se ainda não foi paga.</p>
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Observação</label>
              <textarea
                value={form.notes}
                onChange={(e) => set({ notes: e.target.value })}
                rows={2}
                placeholder="Ex.: Medição aprovada pela fiscalização em reunião"
                className={inputCls}
              />
            </div>
          </form>
        </Modal>
      ) : null}

      {recebRow ? (
        <Modal
          isOpen
          elevated={naOs}
          onClose={() => setRecebRow(null)}
          title={`Recebimento da medição ${recebRow.code}`}
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRecebRow(null)}
                className="rounded-lg bg-gray-100 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => recebMutation.mutate()}
                disabled={recebMutation.isPending}
                className="rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                Salvar
              </button>
            </div>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recebMutation.mutate();
            }}
          >
            <label className={labelCls}>Valor recebido</label>
            <input
              inputMode="decimal"
              autoFocus
              value={recebTexto}
              onChange={(e) => setRecebTexto(maskCurrencyInputBrOrEmpty(e.target.value))}
              placeholder="R$ 0,00"
              className={inputCls}
            />
            <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
              Valor da medição: {money(recebRow.value)}. Deixe vazio se ainda não foi paga.
            </p>
          </form>
        </Modal>
      ) : null}

      {notasRow ? (
        <Modal
          isOpen
          elevated={naOs}
          onClose={() => setNotasRow(null)}
          title={`Notas da medição ${notasRow.code}`}
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setNotasRow(null)}
                className="rounded-lg bg-gray-100 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => notasMutation.mutate()}
                disabled={notasMutation.isPending}
                className="rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                Salvar
              </button>
            </div>
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              notasMutation.mutate();
            }}
          >
            <label className={labelCls}>Número das notas</label>
            <input
              type="text"
              autoFocus
              value={notasTexto}
              onChange={(e) => setNotasTexto(e.target.value)}
              placeholder="Ex.: 4544; 4545"
              className={inputCls}
            />
            <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">Separe várias notas com ponto e vírgula.</p>
          </form>
        </Modal>
      ) : null}

      {deleteRow ? (
        <Modal
          isOpen
          elevated={naOs}
          onClose={() => setDeleteRow(null)}
          title="Excluir medição"
          size="sm"
          footer={
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteRow(null)}
                className="rounded-lg bg-gray-100 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => deleteMutation.mutate(deleteRow.id)}
                disabled={deleteMutation.isPending}
                className="rounded-lg bg-red-600 px-4 py-2 text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                Excluir
              </button>
            </div>
          }
        >
          <p className="text-sm text-gray-700 dark:text-gray-300">
            Excluir a medição <strong>{deleteRow.code}</strong>? Esta ação não pode ser desfeita.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
