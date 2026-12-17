'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Building2,
  CheckCircle2,
  Filter,
  HardHat,
  Loader2,
  Minus,
  Paperclip,
  Plus,
  Receipt,
  Search,
  Store,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { Modal } from '@/components/ui/Modal';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary
} from '@/components/ui/CadastroListSummary';
import {
  RowActionMenuCell,
  RowActionMenuPortal,
  cadastroListClasses,
  listTableRowClasses
} from '@/components/ui/RowActionMenu';
import { ListRowNavigableLabel } from '@/components/ui/listTableUi';
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { AsyncSearchSelectDropdown } from '@/components/ui/AsyncSearchSelectDropdown';
import { searchOcSuppliers } from '@/components/oc/searchOcSuppliers';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { DatePickerField } from '@/components/ui/DatePickerField';
import {
  GESTAO_OS_FORM_LABEL_CLS,
  GestaoOsModalFooter,
  GestaoOsRequiredMark
} from '@/components/gestao-os/GestaoOsModalUi';
import api, { LARGE_FILE_UPLOAD_TIMEOUT_MS } from '@/lib/api';
import { FORM_FIELD_INPUT_CLS, FORM_FIELD_TEXTAREA_CLS } from '@/lib/formFieldUi';
import {
  adjustCurrency,
  currencyDigitsToFormatted,
  formatCurrencyInput,
  parseCurrencyToNumber
} from '@/lib/fichaDemandaApproval';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { FileDropZone } from '@/components/ui/FileDropZone';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';

type CaixinhaPurchase = {
  id: string;
  displayNumber?: number | null;
  filledAt: string;
  personName: string;
  personUserId: string | null;
  osNumber: string | null;
  contractId: string | null;
  contractName: string | null;
  obraId: string | null;
  obraName: string | null;
  caixinha: string;
  purchaseDate: string | null;
  storeName: string | null;
  invoiceNumber: string | null;
  amount: number;
  notes: string | null;
  invoicePdfUrl: string | null;
  invoicePdfName: string | null;
  status?: 'PENDENTE' | 'PAGO';
};

type CaixinhaOptions = {
  users: Array<{ id: string; name: string }>;
  contracts: Array<{ id: string; name: string }>;
  caixinhas: string[];
};

type ObraOption = { id: string; name: string };

type SupplierOption = {
  id: string;
  code?: string | null;
  name?: string | null;
  tradeName?: string | null;
  cnpj?: string | null;
  isActive?: boolean;
};

function supplierStoreLabel(supplier: SupplierOption) {
  const legalName = String(supplier.name || '').trim();
  const tradeName = String(supplier.tradeName || '').trim();
  return tradeName || legalName;
}

function formatSupplierDocument(value: string | null | undefined) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 14) {
    return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  }
  if (digits.length === 11) {
    return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
  return String(value || '').trim() || '—';
}

function SupplierOptionLines({ supplier }: { supplier: SupplierOption }) {
  const nome = supplierStoreLabel(supplier) || '—';
  const razao = String(supplier.name || '').trim() || '—';
  const documento = formatSupplierDocument(supplier.cnpj);
  return (
    <span className="block min-w-0 leading-snug">
      <span className="block truncate font-medium" title={nome}>
        {nome}
      </span>
      <span className="block truncate text-xs text-gray-500 dark:text-gray-400" title={razao}>
        {razao}
      </span>
      <span className="block truncate text-xs text-gray-500 dark:text-gray-400" title={documento}>
        {documento}
      </span>
    </span>
  );
}

function nomeContratoSemCodigo(nome: string): string {
  return String(nome || '')
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .trim();
}

type FormState = {
  filledAtIso: string;
  personUserId: string;
  personName: string;
  osNumber: string;
  contractId: string;
  obraId: string;
  caixinha: string;
  purchaseDate: string;
  storeName: string;
  invoiceNumber: string;
  amount: string;
  notes: string;
  invoicePdfUrl: string;
  invoicePdfName: string;
};

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function formatDateBr(value: string | null | undefined) {
  if (!value) return '—';
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR');
}

function formatBRL(value: number) {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function emptyForm(user: { id?: string; name?: string }): FormState {
  return {
    filledAtIso: new Date().toISOString(),
    personUserId: user.id || '',
    personName: user.name || '',
    osNumber: '',
    contractId: '',
    obraId: '',
    caixinha: '',
    purchaseDate: '',
    storeName: '',
    invoiceNumber: '',
    amount: '',
    notes: '',
    invoicePdfUrl: '',
    invoicePdfName: ''
  };
}

function recordToForm(row: CaixinhaPurchase): FormState {
  return {
    filledAtIso: row.filledAt,
    personUserId: row.personUserId || '',
    personName: row.personName || '',
    osNumber: row.osNumber || '',
    contractId: row.contractId || '',
    obraId: row.obraId || '',
    caixinha: row.caixinha || '',
    purchaseDate: row.purchaseDate || '',
    storeName: row.storeName || '',
    invoiceNumber: row.invoiceNumber || '',
    amount: formatCurrencyInput(Number(row.amount) || 0),
    notes: row.notes || '',
    invoicePdfUrl: row.invoicePdfUrl || '',
    invoicePdfName: row.invoicePdfName || ''
  };
}

function CurrencyStepperInput({
  value,
  onChange
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex items-stretch overflow-hidden rounded-lg border border-gray-300 bg-white dark:border-gray-600 dark:bg-gray-800">
      <div className="relative min-w-0 flex-1">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500 dark:text-gray-400">
          R$
        </span>
        <input
          type="text"
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(currencyDigitsToFormatted(e.target.value))}
          placeholder="0,00"
          autoComplete="off"
          className="w-full bg-transparent py-2 pl-9 pr-3 text-right text-sm tabular-nums text-gray-900 focus:outline-none dark:text-gray-100"
        />
      </div>
      <div className="flex border-l border-gray-300 dark:border-gray-600">
        <button
          type="button"
          onClick={() => onChange(adjustCurrency(value, -100))}
          className="px-3 text-gray-600 transition-colors hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
          aria-label="Diminuir valor"
        >
          <Minus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onChange(adjustCurrency(value, 100))}
          className="border-l border-gray-300 px-3 text-gray-600 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
          aria-label="Aumentar valor"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export default function CaixinhaPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const contratoFiltroUrl = (searchParams?.get('contrato') || '').trim();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [filterContractId, setFilterContractId] = useState(contratoFiltroUrl);
  const [filterObraId, setFilterObraId] = useState('');
  const [purchaseDateFrom, setPurchaseDateFrom] = useState('');
  const [purchaseDateTo, setPurchaseDateTo] = useState('');
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CaixinhaPurchase | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyForm({}));
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [invoiceDragOver, setInvoiceDragOver] = useState(false);
  const [showCreateObra, setShowCreateObra] = useState(false);
  const [novaObraNome, setNovaObraNome] = useState('');
  const [showCreateCaixinha, setShowCreateCaixinha] = useState(false);
  const [novaCaixinhaNome, setNovaCaixinhaNome] = useState('');
  const [extraCaixinhas, setExtraCaixinhas] = useState<string[]>([]);

  const hasActiveFilter = Boolean(
    filterContractId || filterObraId || purchaseDateFrom || purchaseDateTo
  );

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    }
  });

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE', id: '' };

  const { data: rows = [], isLoading: loadingRows } = useQuery({
    queryKey: [
      'caixinha-purchases',
      search,
      filterContractId,
      filterObraId,
      purchaseDateFrom,
      purchaseDateTo,
    ],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: CaixinhaPurchase[] }>('/caixinha', {
        params: {
          search: search || undefined,
          contractId: filterContractId || undefined,
          obraId: filterObraId || undefined,
          purchaseDateFrom: purchaseDateFrom || undefined,
          purchaseDateTo: purchaseDateTo || undefined,
        }
      });
      return res.data?.data ?? [];
    }
  });

  const { data: options } = useQuery({
    queryKey: ['caixinha-options'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: CaixinhaOptions }>('/caixinha/options');
      return res.data?.data;
    }
  });

  const { data: obras = [], isLoading: loadingObras } = useQuery({
    queryKey: ['caixinha-obras', form.contractId],
    enabled: formOpen && Boolean(form.contractId),
    queryFn: async () => {
      const res = await api.get('/obras', {
        params: { isActive: 'true', contratoId: form.contractId, limit: 500, page: 1 }
      });
      return ((res.data?.data || []) as ObraOption[]).filter((o) => o.id && o.name?.trim());
    }
  });

  const { data: filterObras = [], isLoading: loadingFilterObras } = useQuery({
    queryKey: ['caixinha-obras', 'filter', filterContractId],
    enabled: Boolean(filterContractId),
    queryFn: async () => {
      const res = await api.get('/obras', {
        params: { isActive: 'true', contratoId: filterContractId, limit: 500, page: 1 }
      });
      return ((res.data?.data || []) as ObraOption[]).filter((o) => o.id && o.name?.trim());
    }
  });

  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(rows);

  const contractOptions = useMemo(
    () =>
      labeledToSelectOptions(
        (options?.contracts || []).map((c) => ({
          value: c.id,
          label: nomeContratoSemCodigo(c.name) || c.name,
          searchText: c.name,
        }))
      ),
    [options]
  );

  const obraOptions = useMemo(
    () => labeledToSelectOptions(obras.map((o) => ({ value: o.id, label: o.name }))),
    [obras]
  );

  const filterObraOptions = useMemo(
    () => labeledToSelectOptions(filterObras.map((o) => ({ value: o.id, label: o.name }))),
    [filterObras]
  );

  const listStats = useMemo(() => {
    const count = rows.length;
    const totalAmount = rows.reduce((acc, row) => acc + (Number(row.amount) || 0), 0);
    const avgAmount = count > 0 ? totalAmount / count : 0;
    const suppliers = new Set(
      rows.map((row) => String(row.storeName || '').trim()).filter(Boolean)
    );
    return {
      count,
      totalAmount,
      avgAmount,
      supplierCount: suppliers.size,
    };
  }, [rows]);

  const caixinhaOptions = useMemo(() => {
    const set = new Set<string>();
    for (const name of options?.caixinhas || []) {
      if (name.trim()) set.add(name.trim());
    }
    for (const name of extraCaixinhas) {
      if (name.trim()) set.add(name.trim());
    }
    if (form.caixinha.trim()) set.add(form.caixinha.trim());
    return labeledToSelectOptions(
      [...set]
        .sort((a, b) => a.localeCompare(b, 'pt-BR'))
        .map((name) => ({ value: name, label: name }))
    );
  }, [options, extraCaixinhas, form.caixinha]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm(user));
    setExtraCaixinhas([]);
    setShowCreateObra(false);
    setShowCreateCaixinha(false);
    setNovaObraNome('');
    setNovaCaixinhaNome('');
    setFormOpen(true);
  };

  const openEdit = (row: CaixinhaPurchase) => {
    setEditing(row);
    setForm(recordToForm(row));
    setExtraCaixinhas([]);
    setShowCreateObra(false);
    setShowCreateCaixinha(false);
    setNovaObraNome('');
    setNovaCaixinhaNome('');
    setFormOpen(true);
  };

  const patchForm = (partial: Partial<FormState>) => {
    setForm((prev) => ({ ...prev, ...partial }));
  };

  const createObraMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post('/obras', {
        name,
        contratoId: form.contractId,
        quick: true,
      });
      return res.data?.data as ObraOption | undefined;
    },
    onSuccess: async (created) => {
      toast.success('Obra criada');
      setShowCreateObra(false);
      setNovaObraNome('');
      await queryClient.invalidateQueries({ queryKey: ['caixinha-obras', form.contractId] });
      if (created?.id) patchForm({ obraId: created.id });
    },
    onError: (err: { response?: { data?: { message?: string; error?: string } } }) => {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || 'Não foi possível criar a obra.');
    }
  });

  const confirmNovaCaixinha = async () => {
    const name = novaCaixinhaNome.trim();
    if (!name) return;
    try {
      await api.post('/caixinha/accounts', { name });
      setExtraCaixinhas((prev) => (prev.includes(name) ? prev : [...prev, name]));
      patchForm({ caixinha: name });
      setShowCreateCaixinha(false);
      setNovaCaixinhaNome('');
      void queryClient.invalidateQueries({ queryKey: ['caixinha-options'] });
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string; error?: string } } };
      toast.error(ax?.response?.data?.message || ax?.response?.data?.error || 'Não foi possível criar a caixinha.');
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const person = (options?.users || []).find((u) => u.id === form.personUserId);
      const payload = {
        filledAt: editing ? form.filledAtIso : new Date().toISOString(),
        personUserId: form.personUserId || user.id || null,
        personName: person?.name || form.personName || user.name || '',
        osNumber: form.osNumber.trim() || null,
        contractId: form.contractId || null,
        obraId: form.obraId || null,
        caixinha: form.caixinha.trim(),
        purchaseDate: form.purchaseDate || null,
        storeName: form.storeName.trim() || null,
        invoiceNumber: form.invoiceNumber.trim() || null,
        amount: parseCurrencyToNumber(form.amount),
        notes: form.notes.trim() || null,
        invoicePdfUrl: form.invoicePdfUrl || null,
        invoicePdfName: form.invoicePdfName || null
      };
      if (editing) {
        const res = await api.patch(`/caixinha/${editing.id}`, payload);
        return res.data;
      }
      const res = await api.post('/caixinha', payload);
      return res.data;
    },
    onSuccess: () => {
      toast.success(editing ? 'Lançamento atualizado' : 'Lançamento criado');
      setFormOpen(false);
      setEditing(null);
      void queryClient.invalidateQueries({ queryKey: ['caixinha-purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['caixinha-options'] });
    },
    onError: (err: { response?: { data?: { message?: string; error?: string } } }) => {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || 'Falha ao salvar');
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/caixinha/${id}`);
    },
    onSuccess: () => {
      toast.success('Lançamento excluído');
      void queryClient.invalidateQueries({ queryKey: ['caixinha-purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['caixinha-options'] });
    },
    onError: (err: { response?: { data?: { message?: string; error?: string } } }) => {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || 'Falha ao excluir');
    }
  });

  const markPaidMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/caixinha/${id}/pagar`);
    },
    onSuccess: () => {
      toast.success('Lançamento marcado como OK');
      void queryClient.invalidateQueries({ queryKey: ['caixinha-purchases'] });
    },
    onError: (err: { response?: { data?: { message?: string; error?: string } } }) => {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || 'Falha ao marcar como OK');
    }
  });

  const uploadPdf = async (file: File) => {
    setUploadingPdf(true);
    setInvoiceDragOver(false);
    try {
      const data = new FormData();
      data.append('file', file);
      const res = await api.post('/caixinha/upload-invoice', data, {
        timeout: LARGE_FILE_UPLOAD_TIMEOUT_MS,
      });
      const uploaded = res.data?.data as { url?: string; originalName?: string } | undefined;
      if (!uploaded?.url) throw new Error('Upload sem URL');
      patchForm({
        invoicePdfUrl: uploaded.url,
        invoicePdfName: uploaded.originalName || file.name
      });
      toast.success('Arquivo enviado');
    } catch (err: unknown) {
      const ax = err as { response?: { data?: { message?: string; error?: string } } };
      toast.error(ax?.response?.data?.message || ax?.response?.data?.error || 'Falha no upload');
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleInvoiceFileDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setInvoiceDragOver(false);
    if (uploadingPdf) return;
    const file = event.dataTransfer.files?.[0];
    if (file) void uploadPdf(file);
  };

  const canSave = Boolean(form.personUserId || form.personName.trim()) && Boolean(form.caixinha.trim());

  if (loadingUser) {
    return <Loading message="Carregando..." fullScreen size="lg" />;
  }

  return (
    <ProtectedRoute route="/ponto/caixinha">
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Caixinha"
            description="Registre e acompanhe os lançamentos da caixinha."
          />

          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
            <FilterStatCard
              label="Lançamentos"
              count={listStats.count}
              icon={Receipt}
              iconBg="bg-blue-100 dark:bg-blue-900/30"
              iconColor="text-blue-600 dark:text-blue-400"
              loading={loadingRows}
            />
            <FilterStatCard
              label="Valor total"
              count={formatBRL(listStats.totalAmount)}
              icon={Wallet}
              iconBg="bg-emerald-100 dark:bg-emerald-900/30"
              iconColor="text-emerald-600 dark:text-emerald-400"
              loading={loadingRows}
            />
            <FilterStatCard
              label="Ticket médio"
              count={formatBRL(listStats.avgAmount)}
              icon={Building2}
              iconBg="bg-amber-100 dark:bg-amber-900/30"
              iconColor="text-amber-600 dark:text-amber-400"
              loading={loadingRows}
            />
            <FilterStatCard
              label="Fornecedores"
              count={listStats.supplierCount}
              icon={Store}
              iconBg="bg-violet-100 dark:bg-violet-900/30"
              iconColor="text-violet-600 dark:text-violet-400"
              loading={loadingRows}
            />
          </div>

          <Card className={cadastroListClasses.card}>
            <CardHeader className={cadastroListClasses.cardHeader}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                    <Wallet className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                      Compras
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {rows.length} registro{rows.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <div className={cadastroListClasses.cardToolbar}>
                  <div className={cadastroListClasses.searchField}>
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                    <input
                      type="text"
                      placeholder="Pesquisar solicitante, OS, fornecedor..."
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
                  <button
                    type="button"
                    onClick={() => setIsFiltersOpen(true)}
                    className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                      hasActiveFilter
                        ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
                        : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
                    }`}
                    aria-label="Abrir filtros"
                    title={hasActiveFilter ? 'Filtro ativo' : 'Filtros'}
                  >
                    <Filter className="h-4 w-4" />
                    {hasActiveFilter ? (
                      <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
                    ) : null}
                  </button>
                  <button
                    type="button"
                    onClick={openCreate}
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                  >
                    <Plus className="h-4 w-4" />
                    Novo Lançamento
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {loadingRows ? (
                <CadastroListLoading message="Carregando lançamentos..." />
              ) : rows.length === 0 ? (
                <CadastroListEmpty
                  icon={Wallet}
                  title="Nenhum lançamento"
                  hint={
                    search.trim() || hasActiveFilter
                      ? 'Tente ajustar a busca ou os filtros'
                      : 'Clique em Novo Lançamento para abrir uma solicitação'
                  }
                />
              ) : (
                <>
                  <CadastroListSummary
                    startItem={1}
                    endItem={rows.length}
                    total={rows.length}
                    itemLabel="lançamento"
                    itemLabelPlural="lançamentos"
                  />
                  <div className={cadastroListClasses.tableScroll}>
                    <table className={`${cadastroListClasses.table} min-w-[72rem]`}>
                      <thead className="border-b border-gray-200 dark:border-gray-700">
                        <tr>
                          <th className={cadastroListClasses.th}>ID</th>
                          <th className={cadastroListClasses.thCenter}>Caixinha</th>
                          <th className={cadastroListClasses.th}>Fornecedor</th>
                          <th className={cadastroListClasses.thCenter}>Número da OS</th>
                          <th className={cadastroListClasses.thCenter}>Contrato</th>
                          <th className={cadastroListClasses.thCenter}>Obra</th>
                          <th className={cadastroListClasses.thCenter}>Solicitante</th>
                          <th className={cadastroListClasses.thCenter}>Data compra</th>
                          <th className={cadastroListClasses.thCenter}>Status</th>
                          <th className={cadastroListClasses.thNumeric}>Valor</th>
                          <th className={cadastroListClasses.thRight}>Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                        {rows.map((row) => (
                          <tr
                            key={row.id}
                            role="button"
                            tabIndex={0}
                            className={listTableRowClasses.trNavigable}
                            onClick={() => openEdit(row)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openEdit(row);
                              }
                            }}
                          >
                            <td className={cadastroListClasses.tdMono}>{row.displayNumber ?? '—'}</td>
                            <td className={cadastroListClasses.tdCenter}>{row.caixinha || '—'}</td>
                            <td className={cadastroListClasses.td}>
                              <ListRowNavigableLabel>{row.storeName || '—'}</ListRowNavigableLabel>
                            </td>
                            <td className={`${cadastroListClasses.tdMono} text-center`}>{row.osNumber || '—'}</td>
                            <td className={`${cadastroListClasses.tdMuted} text-center`}>
                              {row.contractName ? nomeContratoSemCodigo(row.contractName) || row.contractName : '—'}
                            </td>
                            <td className={`${cadastroListClasses.tdMuted} text-center`}>{row.obraName || '—'}</td>
                            <td className={`${cadastroListClasses.tdMuted} text-center`}>
                              {row.personName || '—'}
                              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                                {formatDateTime(row.filledAt)}
                              </p>
                            </td>
                            <td className={cadastroListClasses.tdCenter}>{formatDateBr(row.purchaseDate)}</td>
                            <td className={cadastroListClasses.tdCenter}>
                              {row.status === 'PAGO' ? (
                                <span className="inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                                  OK
                                </span>
                              ) : (
                                <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                                  Pendente
                                </span>
                              )}
                            </td>
                            <td className={`${cadastroListClasses.td} text-right tabular-nums`}>
                              {formatBRL(Number(row.amount) || 0)}
                            </td>
                            <RowActionMenuCell
                              isOpen={isRowMenuOpen(row.id)}
                              onToggle={(e) =>
                                toggleRowActionMenu(row.id, e.currentTarget as HTMLButtonElement)
                              }
                            />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {rowActionMenu && rowForActionMenu ? (
                <RowActionMenuPortal
                  menu={rowActionMenu}
                  onClose={closeRowActionMenu}
                  onEdit={() => openEdit(rowForActionMenu)}
                  onDelete={() => {
                    if (window.confirm('Excluir este lançamento da caixinha?')) {
                      deleteMutation.mutate(rowForActionMenu.id);
                    }
                  }}
                  extraItems={
                    rowForActionMenu.status === 'PAGO'
                      ? []
                      : [
                          {
                            label: 'OK',
                            tone: 'success',
                            icon: <CheckCircle2 className="h-4 w-4 shrink-0" />,
                            disabled: markPaidMutation.isPending,
                            onClick: () => markPaidMutation.mutate(rowForActionMenu.id),
                          },
                        ]
                  }
                />
              ) : null}
            </CardContent>
          </Card>
        </PageStack>

        <Modal
          isOpen={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          title={editing ? 'Editar compra' : 'Novo Lançamento'}
          size="lg"
          confirmBeforeClose
        >
          <div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Número da OS</label>
                <input
                  className={FORM_FIELD_INPUT_CLS}
                  value={form.osNumber}
                  onChange={(e) => patchForm({ osNumber: e.target.value })}
                  placeholder="Ex.: 1234"
                />
              </div>
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Contrato</label>
                <StringSingleSelectDropdown
                  value={form.contractId}
                  onChange={(v) => {
                    setShowCreateObra(false);
                    setNovaObraNome('');
                    patchForm({ contractId: v, obraId: '' });
                  }}
                  options={contractOptions}
                  placeholder="Selecione..."
                  emptyOptionLabel="Selecione..."
                  allowEmpty
                  matchTriggerWidth
                />
              </div>
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Obra</label>
                <StringSingleSelectDropdown
                  value={form.obraId}
                  onChange={(v) => patchForm({ obraId: v })}
                  options={obraOptions}
                  placeholder={
                    !form.contractId
                      ? 'Selecione um contrato primeiro'
                      : loadingObras
                        ? 'Carregando obras...'
                        : 'Selecione...'
                  }
                  emptyOptionsMessage="Nenhuma opção disponível."
                  allowEmpty={false}
                  disabled={!form.contractId || loadingObras}
                  matchTriggerWidth
                  menuFooter={
                    form.contractId ? (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setNovaObraNome('');
                          setShowCreateObra(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                      >
                        <Plus className="h-4 w-4 shrink-0" />
                        Criar nova obra neste contrato
                      </button>
                    ) : null
                  }
                />
              </div>
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>
                  Caixinha
                  <GestaoOsRequiredMark />
                </label>
                <StringSingleSelectDropdown
                  value={form.caixinha}
                  onChange={(v) => patchForm({ caixinha: v })}
                  options={caixinhaOptions}
                  placeholder="Selecione..."
                  emptyOptionLabel="Selecione..."
                  emptyOptionsMessage="Nenhuma opção disponível."
                  allowEmpty
                  matchTriggerWidth
                  menuFooter={
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setNovaCaixinhaNome('');
                        setShowCreateCaixinha(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Plus className="h-4 w-4 shrink-0" />
                      Criar nova caixinha
                    </button>
                  }
                />
              </div>
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Data de compra</label>
                <DatePickerField value={form.purchaseDate} onChange={(v) => patchForm({ purchaseDate: v })} />
              </div>
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Fornecedor</label>
                <AsyncSearchSelectDropdown
                  value={form.storeName}
                  selectedLabel={form.storeName || undefined}
                  onChange={(supplier) =>
                    patchForm({ storeName: supplierStoreLabel(supplier as SupplierOption) })
                  }
                  searchFn={searchOcSuppliers}
                  getOptionId={(supplier) => supplier.id}
                  getOptionLabel={(supplier) => supplierStoreLabel(supplier as SupplierOption)}
                  renderOption={(supplier) => (
                    <SupplierOptionLines supplier={supplier as SupplierOption} />
                  )}
                  queryKeyPrefix="caixinha-supplier"
                  placeholder="Selecionar fornecedor..."
                  searchPlaceholder="Digite o nome ou CNPJ para encontrar..."
                  minSearchLength={0}
                  noFocusRing
                />
              </div>
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Número NF</label>
                <input
                  className={FORM_FIELD_INPUT_CLS}
                  value={form.invoiceNumber}
                  onChange={(e) => patchForm({ invoiceNumber: e.target.value })}
                  placeholder="Ex.: 000123"
                />
              </div>
              <div>
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Valor</label>
                <CurrencyStepperInput
                  value={form.amount}
                  onChange={(v) => patchForm({ amount: v })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={GESTAO_OS_FORM_LABEL_CLS}>Observações</label>
                <textarea
                  className={FORM_FIELD_TEXTAREA_CLS}
                  rows={3}
                  value={form.notes}
                  onChange={(e) => patchForm({ notes: e.target.value })}
                  placeholder="Ex.: material para manutenção da unidade..."
                />
              </div>
              <div className="sm:col-span-2 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  Anexos
                </p>
                <div>
                  <label className={GESTAO_OS_FORM_LABEL_CLS}>Nota fiscal</label>
                  {form.invoicePdfUrl ? (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!uploadingPdf) setInvoiceDragOver(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setInvoiceDragOver(false);
                      }}
                      onDrop={handleInvoiceFileDrop}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                        invoiceDragOver
                          ? 'border-red-400 bg-red-50 dark:border-red-700 dark:bg-red-950/30'
                          : 'border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-900/40'
                      }`}
                    >
                      <a
                        href={resolveApiMediaUrl(form.invoicePdfUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="flex min-w-0 items-center gap-2 truncate text-gray-800 hover:underline dark:text-gray-200"
                      >
                        <Paperclip className="h-4 w-4 shrink-0 text-gray-400" />
                        {form.invoicePdfName || 'nota-fiscal'}
                      </a>
                      <div className="flex shrink-0 items-center gap-1">
                        <label
                          className={`rounded px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800 ${
                            uploadingPdf ? 'pointer-events-none opacity-50' : 'cursor-pointer'
                          }`}
                        >
                          Trocar
                          <input
                            type="file"
                            accept="image/*,.pdf,application/pdf"
                            className="hidden"
                            disabled={uploadingPdf}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void uploadPdf(file);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={uploadingPdf}
                          onClick={() => patchForm({ invoicePdfUrl: '', invoicePdfName: '' })}
                          className="shrink-0 rounded p-1 text-red-500 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/30"
                          aria-label="Remover nota fiscal"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <FileDropZone
                      label="Adicionar nota fiscal"
                      hint="Clique ou arraste imagem/PDF"
                      uploading={uploadingPdf}
                      onFiles={(files) => {
                        const file = files[0];
                        if (file) void uploadPdf(file);
                      }}
                    />
                  )}
                </div>
              </div>
            </div>

            <GestaoOsModalFooter>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setEditing(null);
                }}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saveMutation.isPending || uploadingPdf || !canSave}
                onClick={() => saveMutation.mutate()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {saveMutation.isPending ? 'Salvando...' : 'Salvar'}
              </button>
            </GestaoOsModalFooter>
          </div>
        </Modal>

        <Modal
          isOpen={showCreateObra}
          onClose={() => {
            if (createObraMutation.isPending) return;
            setShowCreateObra(false);
          }}
          title="Nova obra"
          size="sm"
          elevated
        >
          <p className="text-sm text-gray-600 dark:text-gray-400">
            A obra será vinculada ao contrato selecionado.
          </p>
          <div className="mt-4">
            <label className={GESTAO_OS_FORM_LABEL_CLS}>Nome da obra</label>
            <input
              className={`${FORM_FIELD_INPUT_CLS} uppercase`}
              value={novaObraNome}
              onChange={(e) => setNovaObraNome(e.target.value.toLocaleUpperCase('pt-BR'))}
              placeholder="EX.: UNIDADE CENTRO"
              autoFocus
              disabled={createObraMutation.isPending}
              autoCapitalize="characters"
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const name = novaObraNome.trim().toLocaleUpperCase('pt-BR');
                if (name && !createObraMutation.isPending) createObraMutation.mutate(name);
              }}
            />
          </div>
          <GestaoOsModalFooter>
            <button
              type="button"
              disabled={createObraMutation.isPending}
              onClick={() => setShowCreateObra(false)}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={createObraMutation.isPending || !novaObraNome.trim()}
              onClick={() => {
                const name = novaObraNome.trim().toLocaleUpperCase('pt-BR');
                if (name) createObraMutation.mutate(name);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {createObraMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Criar obra
            </button>
          </GestaoOsModalFooter>
        </Modal>

        <Modal
          isOpen={showCreateCaixinha}
          onClose={() => setShowCreateCaixinha(false)}
          title="Nova caixinha"
          size="sm"
          elevated
        >
          <div>
            <label className={GESTAO_OS_FORM_LABEL_CLS}>Nome da caixinha</label>
            <input
              className={FORM_FIELD_INPUT_CLS}
              value={novaCaixinhaNome}
              onChange={(e) => setNovaCaixinhaNome(e.target.value)}
              placeholder="Ex.: Caixinha obra centro"
              autoFocus
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                confirmNovaCaixinha();
              }}
            />
          </div>
          <GestaoOsModalFooter>
            <button
              type="button"
              onClick={() => setShowCreateCaixinha(false)}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={!novaCaixinhaNome.trim()}
              onClick={confirmNovaCaixinha}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              Criar caixinha
            </button>
          </GestaoOsModalFooter>
        </Modal>

        <Modal
          isOpen={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          title="Filtros — Caixinha"
          size="md"
        >
          <div className="space-y-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300">
                Contrato
              </label>
              <StringSingleSelectDropdown
                value={filterContractId}
                onChange={(value) => {
                  setFilterContractId(value);
                  setFilterObraId('');
                }}
                options={contractOptions}
                allowEmpty
                emptyOptionLabel="Todos os contratos"
                placeholder="Todos os contratos"
                className="w-full"
              />
            </div>

            <div>
              <label className="mb-2 flex items-center gap-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
                <HardHat className="h-3.5 w-3.5" />
                Obra
              </label>
              <StringSingleSelectDropdown
                value={filterObraId}
                onChange={setFilterObraId}
                options={filterObraOptions}
                allowEmpty
                emptyOptionLabel="Todas as obras"
                placeholder={
                  filterContractId
                    ? loadingFilterObras
                      ? 'Carregando obras…'
                      : 'Todas as obras'
                    : 'Selecione um contrato'
                }
                disabled={!filterContractId || loadingFilterObras}
                className="w-full"
              />
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                Período de compra
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-2 block text-xs font-medium text-gray-500 dark:text-gray-400">
                    De
                  </label>
                  <DatePickerField
                    value={purchaseDateFrom}
                    onChange={setPurchaseDateFrom}
                    noFocusRing
                    aria-label="Data de compra de"
                  />
                </div>
                <div>
                  <label className="mb-2 block text-xs font-medium text-gray-500 dark:text-gray-400">
                    Até
                  </label>
                  <DatePickerField
                    value={purchaseDateTo}
                    onChange={setPurchaseDateTo}
                    noFocusRing
                    aria-label="Data de compra até"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
              {hasActiveFilter ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setFilterContractId('');
                    setFilterObraId('');
                    setPurchaseDateFrom('');
                    setPurchaseDateTo('');
                  }}
                >
                  Limpar
                </Button>
              ) : null}
              <Button type="button" variant="outline" onClick={() => setIsFiltersOpen(false)}>
                Fechar
              </Button>
            </div>
          </div>
        </Modal>
      </MainLayout>
    </ProtectedRoute>
  );
}
