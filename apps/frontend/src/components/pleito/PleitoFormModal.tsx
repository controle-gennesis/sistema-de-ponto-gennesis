'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { useModalCloseConfirm } from '@/hooks/useModalCloseConfirm';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { formatOrcamentoRevisao } from '@/components/orcamento/OrcamentoRevisaoBadge';
import type { MultiSelectSearchOption } from '@/components/ui/MultiSelectSearchDropdown';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { FORM_FIELD_INPUT_CLS, FORM_FIELD_TEXTAREA_CLS } from '@/lib/formFieldUi';
import {
  MESES,
  STATUS_ORCAMENTO_OPCOES,
  OUTRO_STATUS,
  STATUS_EXECUCAO_OPCOES,
  RVI_RVF_OPCOES,
  emptyForm,
  pleitoToForm,
  formToPayload,
  getLatestBudgetFromForm,
  parseBudgetToNumber,
  currencyChange,
  signedCurrencyChange,
  type PleitoFormData,
  maxBudgetRevisionIndex,
} from '@/lib/pleitoForm';
import { budgetStatusPillClass, executionStatusPillClass } from '@/lib/pleitoStatusStyles';
import { Checkbox } from '@/components/ui/Checkbox';
import { AppModalOverlay } from '@/components/ui/AppModalOverlay';
import { ObraSelectField } from '@/components/engenharia/ObraSelectField';

const OS_FORM_LABEL_CLS =
  'mb-1.5 block text-xs font-medium text-gray-500 dark:text-gray-400';

const CREATION_MONTH_SELECT_OPTIONS = labeledToSelectOptions([
  { value: '', label: 'Selecione' },
  ...MESES.map((m) => ({ value: m.value, label: m.label })),
]);
const CREATION_YEAR_BASE = new Date().getFullYear();
const CREATION_YEAR_RANGE = Array.from({ length: 16 }, (_, i) => CREATION_YEAR_BASE - 6 + i);
const CREATION_YEAR_SELECT_OPTIONS = labeledToSelectOptions(
  CREATION_YEAR_RANGE.map((y) => ({ value: String(y), label: String(y) }))
);
const BUDGET_STATUS_SELECT_OPTIONS = labeledToSelectOptions([
  { value: '', label: 'Selecione' },
  ...STATUS_ORCAMENTO_OPCOES.map((op) => ({ value: op, label: op })),
  { value: OUTRO_STATUS, label: 'Outro (cadastrar novo)' },
]);
/** «GARANTIA RESOLVIDA» → «Garantia resolvida»; «PD. EXECUÇÃO» → «Pd. execução». */
function semMaiusculas(texto: string): string {
  const minusculo = texto.toLocaleLowerCase('pt-BR');
  return minusculo.charAt(0).toLocaleUpperCase('pt-BR') + minusculo.slice(1);
}
const EXECUTION_STATUS_SELECT_OPTIONS = labeledToSelectOptions([
  { value: '', label: 'Selecione' },
  // O valor gravado continua em maiúsculas (outras telas comparam assim); só o texto mostrado muda.
  ...STATUS_EXECUCAO_OPCOES.map((op) => ({ value: op, label: semMaiusculas(op) })),
]);
const RVI_RVF_SELECT_OPTIONS = labeledToSelectOptions([
  { value: '', label: 'Selecione' },
  ...RVI_RVF_OPCOES.map((op) => ({ value: op, label: op })),
]);

/** Revisões além da R01 (R02, R03, ...): sem limite. `quantidade` = quantas estão na tela. */
function budgetRevisionFields(quantidade: number): { key: string; label: string }[] {
  return Array.from({ length: quantidade }, (_, i) => ({
    key: `budgetAmount${i + 2}`,
    label: `Orçamento R${String(i + 2).padStart(2, '0')}`,
  }));
}

function countFilledBudgetRevisions(f: Record<string, string>): number {
  let lastFilled = 0;
  for (let n = 2; n <= maxBudgetRevisionIndex(f); n++) {
    if (parseBudgetToNumber(f[`budgetAmount${n}`] || '') !== 0) lastFilled = n - 1;
  }
  return lastFilled;
}

function OsFormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      <div className="mb-4 border-b border-gray-200 pb-3 dark:border-gray-700">
        <h4 className="text-sm font-semibold tracking-tight text-gray-900 dark:text-gray-50">
          {title}
        </h4>
        {description ? (
          <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            {description}
          </p>
        ) : null}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  name,
  form,
  setForm,
  type = 'text',
  textarea = false,
  required = false,
  className = '',
  placeholder,
}: {
  label: string;
  placeholder?: string;
  name: string;
  form: Record<string, string>;
  setForm: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  type?: string;
  textarea?: boolean;
  required?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className={OS_FORM_LABEL_CLS}>
        {label}
        {required ? <span className="text-red-600 dark:text-red-400"> *</span> : null}
      </label>
      {textarea ? (
        <textarea
          rows={3}
          value={form[name] || ''}
          onChange={(e) => setForm({ ...form, [name]: e.target.value })}
          className={FORM_FIELD_TEXTAREA_CLS}
          placeholder={placeholder}
          required={required}
        />
      ) : (
        <input
          type={type}
          value={form[name] || ''}
          onChange={(e) => setForm({ ...form, [name]: e.target.value })}
          className={FORM_FIELD_INPUT_CLS}
          placeholder={placeholder}
          required={required}
        />
      )}
    </div>
  );
}

interface OrcamentoOption {
  id: string;
  nome: string;
  /** Total do orçamento: vinculado, vira o valor da OS. */
  valor?: number;
  /** OS e pasta do orçamento (ex.: "33/XX.2026 - 12"). */
  os?: string;
  osTemporaria?: boolean;
  status?: string;
  /** Quando o orçamento foi criado (ISO). */
  data?: string;
  /** BDI e desconto em pontos percentuais (ex.: 28.35). */
  bdi?: number;
  desconto?: number;
  obra?: string;
  unidade?: string;
  local?: string;
  encargos?: string;
  versao?: number;
  /** Progresso físico do cronograma (%), quando ele existe. */
  cronograma?: number;
  /** Código da OS que já usa este orçamento (cada orçamento vai para uma OS só). */
  ocupadoPorOs?: string;
  /** ID do orçamento, o mesmo da coluna ID da lista de Orçamentos. */
  numero?: number;
}

const percentual = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

/** Nomes dos status do orçamento, os mesmos da lista de Orçamentos. */
const STATUS_DO_ORCAMENTO: Record<string, string> = {
  rascunho: 'Em Elaboração',
  pronta: 'FD Pronta',
  aguardando_aprovacao: 'Aguardando Aprovação',
  aprovado: 'Aprovado',
  em_correcao: 'Reprovado',
  reprovado: 'Reprovado',
  finalizado: 'Finalizado',
};

function nomeDoStatusDoOrcamento(status: string | undefined): string {
  const s = (status || '').trim();
  if (!s) return 'Em Elaboração';
  const conhecido = STATUS_DO_ORCAMENTO[s.toLowerCase()];
  if (conhecido) return conhecido;
  // Outros (ex.: «analise_comercial»): «Analise comercial».
  const texto = s.replace(/_/g, ' ').toLowerCase();
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function corDoStatusDoOrcamento(status: string | undefined): string {
  const s = (status || '').trim().toLowerCase();
  if (s === 'em_correcao' || s === 'reprovado') return 'text-red-600 dark:text-red-400';
  if (s === 'aprovado' || s === 'finalizado') return 'text-green-600 dark:text-green-400';
  return 'text-amber-600 dark:text-amber-400';
}

/**
 * Resumo do orçamento vinculado: o valor que vai para a OS, o status do orçamento (automático)
 * e os dados que ajudam a conferir. `aoLadoDoValor` fica à direita do valor (status de execução da OS).
 */
function ResumoDoOrcamento({
  orcamento,
  aoLadoDoValor,
}: {
  orcamento: OrcamentoOption;
  aoLadoDoValor?: React.ReactNode;
}) {
  const temValor = typeof orcamento.valor === 'number' && orcamento.valor > 0;
  const data = orcamento.data ? new Date(orcamento.data) : null;
  const itens: { rotulo: string; valor: string; className?: string }[] = [
    { rotulo: 'Status do orçamento', valor: nomeDoStatusDoOrcamento(orcamento.status), className: corDoStatusDoOrcamento(orcamento.status) },
  ];
  if (orcamento.os) itens.push({ rotulo: 'OS / pasta', valor: `${orcamento.os}${orcamento.osTemporaria ? ' (temporária)' : ''}` });
  if (orcamento.numero != null) itens.unshift({ rotulo: 'ID', valor: String(orcamento.numero) });
  if (orcamento.numero != null) {
    // ID primeiro, depois o status.
    const [id, status, ...resto] = itens;
    itens.splice(0, itens.length, id, status, ...resto);
  }
  itens.push({ rotulo: 'Revisão', valor: formatOrcamentoRevisao(orcamento.versao) });
  if (typeof orcamento.bdi === 'number') itens.push({ rotulo: 'BDI', valor: percentual(orcamento.bdi) });
  if (typeof orcamento.desconto === 'number' && orcamento.desconto > 0) itens.push({ rotulo: 'Desconto', valor: percentual(orcamento.desconto) });
  if (orcamento.encargos) itens.push({ rotulo: 'Encargos', valor: orcamento.encargos === 'onerado' ? 'Onerado' : 'Desonerado' });
  if (orcamento.obra?.trim()) itens.push({ rotulo: 'Obra', valor: orcamento.obra.trim() });
  if (orcamento.unidade?.trim()) itens.push({ rotulo: 'Unidade', valor: orcamento.unidade.trim() });
  if (orcamento.local?.trim()) itens.push({ rotulo: 'Local', valor: orcamento.local.trim() });
  if (typeof orcamento.cronograma === 'number') itens.push({ rotulo: 'Cronograma', valor: `${Math.round(orcamento.cronograma)}% executado` });
  if (data && !Number.isNaN(data.getTime())) itens.push({ rotulo: 'Criado em', valor: data.toLocaleDateString('pt-BR') });

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gray-50 px-4 py-3 dark:bg-gray-800/60">
        <div className="min-w-0">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Valor da OS</p>
          <p className="mt-0.5 text-xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">
            {temValor ? `R$ ${valorEmReais(orcamento.valor as number)}` : 'Sem valor ainda'}
          </p>
          {!temValor ? (
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              A OS recebe o valor quando o orçamento for finalizado.
            </p>
          ) : null}
        </div>
        {aoLadoDoValor ? <div className="w-full sm:w-56">{aoLadoDoValor}</div> : null}
      </div>
      {itens.length > 0 ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-gray-200 px-4 py-3 sm:grid-cols-3 dark:border-gray-700">
          {itens.map((item) => (
            <div key={item.rotulo} className="min-w-0">
              <dt className="text-xs text-gray-500 dark:text-gray-400">{item.rotulo}</dt>
              <dd className={`truncate text-sm font-medium ${item.className || 'text-gray-900 dark:text-gray-100'}`} title={item.valor}>
                {item.valor}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

/** Opção da lista: «1 - Nome - R07» (ID, nome e revisão) em cima; embaixo o valor em destaque. */
function opcaoDoOrcamento(o: OrcamentoOption): MultiSelectSearchOption {
  const segmentos: { text: string; className?: string }[] = [
    typeof o.valor === 'number' && o.valor > 0
      ? { text: `R$ ${valorEmReais(o.valor)}`, className: 'font-semibold tabular-nums text-gray-900 dark:text-gray-100' }
      : { text: 'Sem valor', className: 'text-gray-400 dark:text-gray-500' },
  ];
  if (o.ocupadoPorOs) {
    segmentos.push({ text: `Já vinculado à OS ${o.ocupadoPorOs}`, className: 'text-gray-500 dark:text-gray-400' });
  }
  const nome = `${o.numero != null ? `${o.numero} - ` : ''}${o.nome || o.id.slice(0, 8)} - ${formatOrcamentoRevisao(o.versao)}`;
  return {
    value: o.id,
    label: nome,
    triggerLabel: nome,
    statusSegments: segmentos,
    disabled: Boolean(o.ocupadoPorOs),
    searchText: `${nome} ${segmentos.map((s) => s.text).join(' ')}`,
  };
}

function valorEmReais(v: number) {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

interface PleitoFormModalProps {
  contractId: string;
  pleitoToEdit?: PleitoFormData & { id: string };
  orcamentos?: OrcamentoOption[];
  onClose: () => void;
  onSuccess: () => void;
}

export function PleitoFormModal({
  contractId,
  pleitoToEdit,
  orcamentos = [],
  onClose,
  onSuccess,
}: PleitoFormModalProps) {
  const isEdit = !!pleitoToEdit;
  const [form, setForm] = useState(() => (pleitoToEdit ? pleitoToForm(pleitoToEdit) : emptyForm()));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [visibleBudgetRevisions, setVisibleBudgetRevisions] = useState(() =>
    countFilledBudgetRevisions(pleitoToEdit ? pleitoToForm(pleitoToEdit) : emptyForm())
  );
  const [confirmValorOs, setConfirmValorOs] = useState(() => pleitoToEdit?.budgetValueConfirmed === true);
  /** Orçamento escolhido, quando ele tem valor: o Orçamento R01 vem dele e não se digita. */
  const orcamentoVinculado = orcamentos.find((o) => o.id === form.linkedOrcamentoId);
  const vincularOrcamento = (id: string) => {
    const escolhido = orcamentos.find((o) => o.id === id);
    const valor = escolhido && typeof escolhido.valor === 'number' && escolhido.valor > 0 ? escolhido.valor : null;
    setForm({
      ...form,
      linkedOrcamentoId: id,
      // O valor da OS passa a ser o do orçamento (revisões antigas saem); sem vínculo, fica o que estava.
      ...(valor !== null
        ? {
            ...Object.fromEntries(Object.keys(form).filter((k) => /^budgetAmount\d+$/.test(k)).map((k) => [k, ''])),
            budgetAmount1: valorEmReais(valor),
          }
        : {}),
    });
  };

  const closeForm = useCallback(() => {
    onClose();
  }, [onClose]);

  const { requestClose, confirmUi } = useModalCloseConfirm(closeForm);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', handleEscape);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.classList.remove('modal-open');
    };
  }, [requestClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.serviceDescription.trim()) {
      toast.error('Descrição do serviço é obrigatória');
      return;
    }
    const hasBudget = parseBudgetToNumber(getLatestBudgetFromForm(form)) > 0;
    // Valor digitado à mão precisa ser confirmado; o que vem do orçamento vinculado já está conferido.
    if (hasBudget && !orcamentoVinculado && !confirmValorOs) {
      toast.error('Confirme o valor do orçamento na OS.');
      return;
    }
    setIsSubmitting(true);
    try {
      const payload = formToPayload(form, contractId, {
        budgetValueConfirmed: hasBudget
          ? Boolean(orcamentoVinculado) || confirmValorOs
          : false,
      });
      if (isEdit && pleitoToEdit) {
        await api.patch(`/pleitos/${pleitoToEdit.id}`, payload);
        toast.success('Ordem de serviço atualizada com sucesso!');
      } else {
        await api.post(`/contracts/${contractId}/pleitos`, payload);
        toast.success('Ordem de serviço cadastrada com sucesso!');
      }
      onSuccess();
      onClose();
    } catch (err: unknown) {
      toast.error(
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Erro ao salvar'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const campoStatusExecucao = (
    <StringSingleSelectDropdown
      value={form.executionStatus || ''}
      onChange={(v) => setForm({ ...form, executionStatus: v })}
      options={EXECUTION_STATUS_SELECT_OPTIONS}
      placeholder="Status execução"
      allowEmpty={false}
      className={form.executionStatus ? executionStatusPillClass(form.executionStatus) : ''}
    />
  );

  const modalContent = (
    <AppModalOverlay className="app-modal-overlay fixed inset-0 z-[2000] flex items-center justify-center overflow-y-auto p-4">
      <div className="absolute inset-0 bg-black/50" onClick={requestClose} aria-hidden />
      <div
        className="relative my-auto flex max-h-[min(92dvh,calc(100dvh-2rem))] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-xl dark:bg-gray-800"
        role="dialog"
        aria-modal="true"
        aria-labelledby="os-form-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-4 pb-2">
          <h3
            id="os-form-modal-title"
            className="truncate text-lg font-semibold text-gray-900 dark:text-gray-100"
          >
            {isEdit ? 'Editar Ordem de Serviço' : 'Nova Ordem de Serviço'}
          </h3>
          <button
            type="button"
            onClick={requestClose}
            className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={submit}
          className="flex min-h-0 flex-1 flex-col [&_*:focus]:outline-none [&_*:focus]:ring-0 [&_*:focus-visible]:outline-none [&_*:focus-visible]:ring-0"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <OsFormSection title="Identificação e datas">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex gap-3">
                  <div className="min-w-0 flex-1">
                    <label className={OS_FORM_LABEL_CLS}>Mês de criação</label>
                    <StringSingleSelectDropdown
                      value={form.creationMonth || ''}
                      onChange={(v) => setForm({ ...form, creationMonth: v })}
                      options={CREATION_MONTH_SELECT_OPTIONS}
                      allowEmpty={false}
                    />
                  </div>
                  <div className="w-32 shrink-0">
                    <label className={OS_FORM_LABEL_CLS}>Ano</label>
                    <StringSingleSelectDropdown
                      value={form.creationYear || ''}
                      onChange={(v) => setForm({ ...form, creationYear: v })}
                      options={
                        form.creationYear &&
                        !CREATION_YEAR_RANGE.includes(Number(form.creationYear))
                          ? labeledToSelectOptions([
                              { value: form.creationYear, label: form.creationYear },
                              ...CREATION_YEAR_RANGE.map((y) => ({
                                value: String(y),
                                label: String(y),
                              })),
                            ])
                          : CREATION_YEAR_SELECT_OPTIONS
                      }
                      allowEmpty={false}
                    />
                  </div>
                </div>
                <div>
                  <label className={OS_FORM_LABEL_CLS}>Data início</label>
                  <DatePickerField
                    value={form.startDate || ''}
                    onChange={(startDate) => setForm({ ...form, startDate })}
                    placeholder="dd/mm/aaaa"
                    noFocusRing
                    aria-label="Data início"
                    className="w-full"
                  />
                </div>
                <div>
                  <label className={OS_FORM_LABEL_CLS}>Data término</label>
                  <DatePickerField
                    value={form.endDate || ''}
                    onChange={(endDate) => setForm({ ...form, endDate })}
                    placeholder="dd/mm/aaaa"
                    noFocusRing
                    aria-label="Data término"
                    className="w-full"
                  />
                </div>
                <Field label="OS / SE" name="divSe" form={form} setForm={setForm} placeholder="Ex.: OS 102030" />
                <div>
                  <label className={OS_FORM_LABEL_CLS}>Nº pasta</label>
                  <input
                    type="number"
                    min={0}
                    value={form.folderNumber || ''}
                    onChange={(e) => setForm({ ...form, folderNumber: e.target.value })}
                    placeholder="Ex.: 12"
                    className={FORM_FIELD_INPUT_CLS}
                  />
                </div>
                <Field label="Lote" name="lot" form={form} setForm={setForm} placeholder="Ex.: Lote 01" />
              </div>
            </OsFormSection>

            <OsFormSection title="Serviço e local">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field
                  label="Descrição do serviço"
                  name="serviceDescription"
                  form={form}
                  setForm={setForm}
                  textarea
                  required
                  placeholder="Descreva o serviço a ser executado"
                  className="md:col-span-2"
                />
                <Field label="Local" name="location" form={form} setForm={setForm} placeholder="Ex.: Bloco A, 2º andar" />
                <Field label="Unidade" name="unit" form={form} setForm={setForm} placeholder="Ex.: Unidade Centro" />
                <div className="md:col-span-2">
                  {/* OS criada fora do fluxo do orçamento: obra informada aqui. Pelo orçamento, a obra vem dele. */}
                  <ObraSelectField
                    contratoId={contractId}
                    value={form.obra || ''}
                    onChange={(obra) => setForm({ ...form, obra })}
                    required={false}
                    labelClassName={OS_FORM_LABEL_CLS}
                  />
                </div>
              </div>
            </OsFormSection>

            <OsFormSection
              title="Orçamento e status"
            >
              {/* Vincular agora ou deixar sem e vincular depois, editando a OS. */}
              <div className="mb-4">
                <label className={OS_FORM_LABEL_CLS}>Orçamento vinculado</label>
                <StringSingleSelectDropdown
                  value={form.linkedOrcamentoId || ''}
                  onChange={vincularOrcamento}
                  options={[
                    {
                      value: '',
                      label: orcamentos.length ? 'Nenhum' : 'Nenhum orçamento neste contrato',
                    },
                    ...orcamentos.map(opcaoDoOrcamento),
                  ]}
                  wrapLabel
                  allowEmpty={false}
                  disabled={orcamentos.length === 0}
                />
              </div>
              {/* Status do orçamento vem do orçamento (no resumo); o da execução fica ao lado do valor. */}
              {orcamentoVinculado ? (
                <ResumoDoOrcamento
                  orcamento={orcamentoVinculado}
                  aoLadoDoValor={campoStatusExecucao}
                />
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label className={OS_FORM_LABEL_CLS}>Status orçamento</label>
                      <StringSingleSelectDropdown
                        value={form.budgetStatus || ''}
                        onChange={(v) => setForm({ ...form, budgetStatus: v })}
                        options={BUDGET_STATUS_SELECT_OPTIONS}
                        allowEmpty={false}
                        className={
                          form.budgetStatus
                            ? form.budgetStatus === OUTRO_STATUS
                              ? budgetStatusPillClass(form.budgetStatusCustom || null)
                              : budgetStatusPillClass(form.budgetStatus)
                            : ''
                        }
                      />
                      {form.budgetStatus === OUTRO_STATUS ? (
                        <input
                          type="text"
                          value={form.budgetStatusCustom || ''}
                          onChange={(e) => setForm({ ...form, budgetStatusCustom: e.target.value })}
                          placeholder="Digite o novo status"
                          className={`mt-2 ${FORM_FIELD_INPUT_CLS}`}
                        />
                      ) : null}
                    </div>
                    <div>
                      <label className={OS_FORM_LABEL_CLS}>Status execução</label>
                      {campoStatusExecucao}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className={OS_FORM_LABEL_CLS}>Orçamento R01</label>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-500 dark:text-gray-400">
                          R$
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={form.budgetAmount1 || ''}
                          onChange={currencyChange(form, setForm, 'budgetAmount1')}
                          placeholder="0,00"
                          className={`${FORM_FIELD_INPUT_CLS} pl-10`}
                        />
                      </div>
                    </div>

                    {budgetRevisionFields(visibleBudgetRevisions).map(({ key, label }, index) => (
                      <div key={key}>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <label className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</label>
                          {index === visibleBudgetRevisions - 1 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setForm((prev) => ({ ...prev, [key]: '' }));
                                setVisibleBudgetRevisions((n) => Math.max(0, n - 1));
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                              aria-label={`Remover ${label}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remover
                            </button>
                          ) : null}
                        </div>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-500 dark:text-gray-400">
                            R$
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={form[key] || ''}
                            onChange={currencyChange(form, setForm, key)}
                            placeholder="0,00"
                            className={`${FORM_FIELD_INPUT_CLS} pl-10`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setVisibleBudgetRevisions((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:border-gray-500 dark:hover:bg-gray-700/40"
                  >
                    <Plus className="h-4 w-4" />
                    Adicionar Orçamento R{String(visibleBudgetRevisions + 2).padStart(2, '0')}
                  </button>

                  {parseBudgetToNumber(getLatestBudgetFromForm(form)) > 0 ? (
                    <Checkbox
                      checked={confirmValorOs}
                      onChange={setConfirmValorOs}
                      disabled={isSubmitting}
                      label="Confirmo o valor do orçamento na OS"
                    />
                  ) : null}
                </div>
              )}
              {/* Ajuste sobre o orçamento: o total da OS (e o limite de faturamento) é orçamento + complemento/glosa. */}
              <div className="mt-4">
                <label className={OS_FORM_LABEL_CLS}>Complemento / Glosa</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-500 dark:text-gray-400">
                    R$
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={form.budgetComplement || ''}
                    onChange={signedCurrencyChange(form, setForm, 'budgetComplement')}
                    placeholder="0,00"
                    className={`${FORM_FIELD_INPUT_CLS} pl-10`}
                  />
                </div>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Valor positivo é complemento; com sinal de menos (-), é glosa. O total da OS é o orçamento somado a este valor.
                </p>
              </div>
            </OsFormSection>

            <OsFormSection title="Equipe e relatórios">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className={OS_FORM_LABEL_CLS}>RVI</label>
                  <StringSingleSelectDropdown
                    value={form.pv || ''}
                    onChange={(v) => setForm({ ...form, pv: v })}
                    options={RVI_RVF_SELECT_OPTIONS}
                    allowEmpty={false}
                  />
                </div>
                <div>
                  <label className={OS_FORM_LABEL_CLS}>RVF</label>
                  <StringSingleSelectDropdown
                    value={form.ipi || ''}
                    onChange={(v) => setForm({ ...form, ipi: v })}
                    options={RVI_RVF_SELECT_OPTIONS}
                    allowEmpty={false}
                  />
                </div>
                <Field
                  label="Feedback Relatórios"
                  name="reportsBilling"
                  form={form}
                  setForm={setForm}
                  placeholder="Observações sobre os relatórios"
                  className="md:col-span-2"
                />
                <Field label="Engenheiro" name="engineer" form={form} setForm={setForm} placeholder="Nome do engenheiro" />
                <Field label="Encarregado" name="supervisor" form={form} setForm={setForm} placeholder="Nome do encarregado" />
              </div>
            </OsFormSection>
          </div>

          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-gray-200 px-5 py-3 dark:border-gray-700">
            <button
              type="button"
              onClick={requestClose}
              className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50 dark:bg-red-700 dark:hover:bg-red-800"
            >
              {isSubmitting ? 'Salvando...' : isEdit ? 'Salvar alterações' : 'Criar Ordem de Serviço'}
            </button>
          </div>
        </form>
      </div>
    </AppModalOverlay>
  );

  return createPortal(
    <>
      {modalContent}
      {confirmUi}
    </>,
    document.body
  );
}
