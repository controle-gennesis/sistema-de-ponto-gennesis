'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Building2,
  CheckCircle2,
  Columns3,
  Download,
  FileSpreadsheet,
  ListFilter,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { ListPagination } from '@/components/ui/ListPagination';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import {
  CadastroListEmpty,
  CadastroListLoading,
  CadastroListSummary,
  getCadastroListRange,
} from '@/components/ui/CadastroListSummary';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { MultiSelectSearchDropdown } from '@/components/ui/MultiSelectSearchDropdown';
import { exportBrandedExcelTable } from '@/lib/exportBrandedExcelTable';
import api from '@/lib/api';

/**
 * Métricas → Relatórios mensais: uma linha por pergunta de cada relatório mensal
 * preenchido na aba Reuniões dos contratos. Somente leitura.
 */

const ROUTE = '/ponto/metricas/relatorios-mensais';
const PAGE_SIZE = 100;
const STORAGE_COLUNAS = 'relatorios-mensais:colunas-ocultas';

type Status = 'nao_preenchido' | 'preenchendo' | 'preenchido';

type Linha = {
  contractId: string;
  contractName: string;
  contractNumber: string;
  costCenterCode: string;
  entryId: string;
  monthKey: string;
  mes: string;
  formularioName: string;
  responsavel: string;
  dataPreenchimento: string;
  status: Status;
  finalizadoEm: string;
  atualizadoEm: string;
  ordem: number;
  etapa: string;
  secao: string;
  pergunta: string;
  tipo: string;
  resposta: string;
  complemento: string;
};

const STATUS_LABEL: Record<Status, string> = {
  nao_preenchido: 'Não preenchido',
  preenchendo: 'Preenchendo',
  preenchido: 'Preenchido',
};

const STATUS_CLASSE: Record<Status, string> = {
  nao_preenchido: 'bg-gray-100 text-gray-700 dark:bg-gray-700/60 dark:text-gray-200',
  preenchendo: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  preenchido: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
};

const TIPO_LABEL: Record<string, string> = {
  text: 'Texto',
  textarea: 'Texto longo',
  number: 'Número',
  valor: 'Valor',
  percent: 'Percentual',
  date: 'Data',
  datetime: 'Data e hora',
  sim_nao: 'Sim/Não',
  dropdown: 'Lista',
  checkbox: 'Caixa de seleção',
  checklist: 'Checklist',
  pills: 'Opções',
  profiles: 'Pessoa',
  rating: 'Nota',
  slider: 'Escala',
  attachment: 'Anexo',
  image: 'Imagem',
  table: 'Tabela',
  qrcode: 'QR code',
  signature: 'Assinatura',
};

function fmtData(v: string): string {
  if (!v) return '';
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return v.length > 10
    ? d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
    : d.toLocaleDateString('pt-BR');
}

type Coluna = {
  key: string;
  label: string;
  texto: (l: Linha) => string;
  /** Chave de ordenação (quando difere do texto). */
  ordem?: (l: Linha) => string | number;
  larga?: boolean;
  ocultaPadrao?: boolean;
  largura?: number;
};

const COLUNAS: Coluna[] = [
  { key: 'contrato', label: 'Contrato', texto: (l) => l.contractName, largura: 34 },
  { key: 'numero', label: 'Nº contrato', texto: (l) => l.contractNumber, largura: 14 },
  { key: 'cc', label: 'Centro de custo', texto: (l) => l.costCenterCode, largura: 14, ocultaPadrao: true },
  { key: 'mes', label: 'Mês', texto: (l) => l.mes, ordem: (l) => l.monthKey, largura: 14 },
  { key: 'formulario', label: 'Formulário', texto: (l) => l.formularioName, largura: 26, ocultaPadrao: true },
  { key: 'responsavel', label: 'Responsável', texto: (l) => l.responsavel, largura: 24 },
  { key: 'data', label: 'Data', texto: (l) => fmtData(l.dataPreenchimento), ordem: (l) => l.dataPreenchimento, largura: 12, ocultaPadrao: true },
  { key: 'status', label: 'Status', texto: (l) => STATUS_LABEL[l.status] ?? l.status, largura: 15 },
  { key: 'etapa', label: 'Etapa', texto: (l) => l.etapa, largura: 20, ocultaPadrao: true },
  { key: 'secao', label: 'Seção', texto: (l) => l.secao, largura: 28 },
  { key: 'ordem', label: 'Nº', texto: (l) => String(l.ordem), ordem: (l) => l.ordem, largura: 6, ocultaPadrao: true },
  { key: 'pergunta', label: 'Pergunta', texto: (l) => l.pergunta, larga: true, largura: 50 },
  { key: 'tipo', label: 'Tipo', texto: (l) => TIPO_LABEL[l.tipo] ?? l.tipo, largura: 14, ocultaPadrao: true },
  { key: 'resposta', label: 'Resposta', texto: (l) => l.resposta, larga: true, largura: 50 },
  { key: 'complemento', label: 'Complemento', texto: (l) => l.complemento, larga: true, largura: 40 },
  { key: 'finalizado', label: 'Finalizado em', texto: (l) => fmtData(l.finalizadoEm), ordem: (l) => l.finalizadoEm, largura: 16, ocultaPadrao: true },
  { key: 'atualizado', label: 'Atualizado em', texto: (l) => fmtData(l.atualizadoEm), ordem: (l) => l.atualizadoEm, largura: 16, ocultaPadrao: true },
];

type FiltroKey = 'contrato' | 'mes' | 'status' | 'responsavel' | 'secao' | 'pergunta';
const FILTROS: { key: FiltroKey; label: string; todos: string; valor: (l: Linha) => string }[] = [
  { key: 'contrato', label: 'Contrato', todos: 'Todos os contratos', valor: (l) => l.contractName },
  { key: 'mes', label: 'Mês', todos: 'Todos os meses', valor: (l) => l.mes },
  { key: 'status', label: 'Status', todos: 'Todos os status', valor: (l) => STATUS_LABEL[l.status] ?? l.status },
  { key: 'responsavel', label: 'Responsável', todos: 'Todos os responsáveis', valor: (l) => l.responsavel },
  { key: 'secao', label: 'Seção', todos: 'Todas as seções', valor: (l) => l.secao },
  { key: 'pergunta', label: 'Pergunta', todos: 'Todas as perguntas', valor: (l) => l.pergunta },
];
const FILTROS_VAZIOS: Record<FiltroKey, string[]> = {
  contrato: [],
  mes: [],
  status: [],
  responsavel: [],
  secao: [],
  pergunta: [],
};

export default function RelatoriosMensaisPage() {
  const router = useRouter();
  const [busca, setBusca] = useState('');
  const [page, setPage] = useState(1);
  const [ordem, setOrdem] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [exportando, setExportando] = useState(false);
  const [filtros, setFiltros] = useState<Record<FiltroKey, string[]>>(FILTROS_VAZIOS);
  const [soRespondidas, setSoRespondidas] = useState(false);
  const [ocultas, setOcultas] = useState<string[] | null>(null);
  useEffect(() => {
    try {
      const salvo = localStorage.getItem(STORAGE_COLUNAS);
      if (salvo) setOcultas(JSON.parse(salvo));
    } catch {
      /* sem armazenamento: usa o padrão */
    }
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['relatorios-mensais'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: Linha[] }>('/metricas/relatorios-mensais', {
        timeout: 180_000,
      });
      return res.data.data;
    },
    staleTime: 2 * 60_000,
    refetchOnWindowFocus: false,
  });
  const rows = useMemo(() => data ?? [], [data]);

  const ocultasSet = useMemo(
    () => new Set(ocultas ?? COLUNAS.filter((c) => c.ocultaPadrao).map((c) => c.key)),
    [ocultas]
  );
  const colunasVisiveis = useMemo(() => COLUNAS.filter((c) => !ocultasSet.has(c.key)), [ocultasSet]);
  const escolherColunas = (visiveis: string[]) => {
    const v = new Set(visiveis);
    const novas = COLUNAS.filter((c) => !v.has(c.key)).map((c) => c.key);
    setOcultas(novas);
    try {
      localStorage.setItem(STORAGE_COLUNAS, JSON.stringify(novas));
    } catch {
      /* ignora */
    }
  };

  const opcoesFiltro = useMemo(() => {
    const out = new Map<FiltroKey, { value: string; label: string }[]>();
    for (const f of FILTROS) {
      if (f.key === 'mes') {
        // Meses do mais recente para o mais antigo.
        const porChave = new Map<string, string>();
        for (const r of rows) if (r.mes) porChave.set(r.mes, r.monthKey);
        const lista = [...porChave.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([m]) => m);
        out.set(f.key, lista.map((v) => ({ value: v, label: v })));
        continue;
      }
      const valores = new Set<string>();
      for (const r of rows) {
        const v = f.valor(r);
        if (v) valores.add(v);
      }
      const lista = [...valores].sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }));
      out.set(f.key, lista.map((v) => ({ value: v, label: v })));
    }
    return out;
  }, [rows]);

  const filtrosAtivos = FILTROS.some((f) => filtros[f.key].length > 0);

  const filtradas = useMemo(() => {
    const ativos = FILTROS.filter((f) => filtros[f.key].length > 0).map((f) => ({
      f,
      valores: new Set(filtros[f.key]),
    }));
    let lista = rows.filter(
      (r) =>
        (!soRespondidas || r.resposta.trim() !== '' || r.complemento.trim() !== '') &&
        ativos.every((a) => a.valores.has(a.f.valor(r)))
    );
    const termo = busca.trim().toLowerCase();
    if (termo) lista = lista.filter((r) => COLUNAS.some((c) => c.texto(r).toLowerCase().includes(termo)));
    if (ordem) {
      const col = COLUNAS.find((c) => c.key === ordem.key);
      if (col) {
        const chave = col.ordem ?? col.texto;
        const mult = ordem.dir === 'asc' ? 1 : -1;
        lista = [...lista].sort((a, b) => {
          const x = chave(a);
          const y = chave(b);
          if (typeof x === 'number' && typeof y === 'number') return (x - y) * mult;
          return String(x).localeCompare(String(y), 'pt-BR', { numeric: true }) * mult;
        });
      }
    }
    return lista;
  }, [rows, filtros, soRespondidas, busca, ordem]);

  const resumo = useMemo(() => {
    const relatorios = new Set<string>();
    const contratos = new Set<string>();
    let respondidas = 0;
    for (const r of filtradas) {
      relatorios.add(`${r.contractId}|${r.entryId}`);
      contratos.add(r.contractId);
      if (r.resposta.trim() || r.complemento.trim()) respondidas++;
    }
    return { relatorios: relatorios.size, contratos: contratos.size, respondidas };
  }, [filtradas]);

  const range = getCadastroListRange(page, PAGE_SIZE, filtradas.length);
  const currentPage = Math.min(page, range.totalPages);
  const pagina = filtradas.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const alternarOrdem = (key: string) => {
    setOrdem((o) => (o?.key !== key ? { key, dir: 'asc' } : o.dir === 'asc' ? { key, dir: 'desc' } : null));
    setPage(1);
  };

  const exportarExcel = async () => {
    if (filtradas.length === 0) return;
    setExportando(true);
    try {
      const hoje = new Date();
      const ymd = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
      const descFiltros = FILTROS.filter((f) => filtros[f.key].length > 0).map(
        (f) => `${f.label}: ${filtros[f.key].join(', ')}`
      );
      if (soRespondidas) descFiltros.push('Só perguntas respondidas');
      await exportBrandedExcelTable({
        title: 'Relatórios mensais',
        subtitle: descFiltros.length ? `Filtros: ${descFiltros.join(' · ')}` : 'Todos os contratos e meses',
        sheetName: 'Relatórios mensais',
        filename: `Relatorios-mensais-${ymd}.xlsx`,
        columns: colunasVisiveis.map((c) => ({ header: c.label, width: c.largura ?? 16, align: 'left' })),
        rows: filtradas.map((r) => colunasVisiveis.map((c) => c.texto(r))),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Erro ao exportar.');
    } finally {
      setExportando(false);
    }
  };

  if (loadingUser) {
    return (
      <ProtectedRoute route={ROUTE}>
        <MainLayout userRole="EMPLOYEE" userName="Usuário" onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  const user = userData?.data || { name: 'Usuário' };
  const errorMessage =
    (error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message ||
    (error instanceof Error ? error.message : 'Erro ao carregar os relatórios mensais.');

  return (
    <ProtectedRoute route={ROUTE}>
      <MainLayout userRole="EMPLOYEE" userName={user.name || 'Usuário'} onLogout={handleLogout}>
        <div className="space-y-6">
          <div className="flex w-full flex-col items-center text-center">
            <h1 className="w-full text-center text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">
              Relatórios mensais
            </h1>
            <p className="mt-2 w-full text-center text-sm text-gray-600 dark:text-gray-400 sm:text-base">
              Respostas dos relatórios mensais preenchidos nas reuniões dos contratos
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
            <FilterStatCard
              label="Relatórios"
              count={resumo.relatorios.toLocaleString('pt-BR')}
              icon={FileSpreadsheet}
              iconBg="bg-red-50 dark:bg-red-950/40"
              iconColor="text-red-600 dark:text-red-400"
              loading={isLoading}
            />
            <FilterStatCard
              label="Contratos"
              count={resumo.contratos.toLocaleString('pt-BR')}
              icon={Building2}
              iconBg="bg-sky-50 dark:bg-sky-950/40"
              iconColor="text-sky-600 dark:text-sky-400"
              loading={isLoading}
            />
            <FilterStatCard
              label="Perguntas respondidas"
              count={`${resumo.respondidas.toLocaleString('pt-BR')} de ${filtradas.length.toLocaleString('pt-BR')}`}
              icon={CheckCircle2}
              iconBg="bg-emerald-50 dark:bg-emerald-950/40"
              iconColor="text-emerald-600 dark:text-emerald-400"
              loading={isLoading}
            />
          </div>

          {isError ? (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{errorMessage}</p>
            </div>
          ) : null}

          <Card className={cadastroListClasses.card}>
            <CardHeader className={cadastroListClasses.cardHeader}>
              <div className={cadastroListClasses.cardHeaderRow}>
                <div className={cadastroListClasses.cardHeaderIconRow}>
                  <div className="rounded-lg bg-red-50 p-2 sm:p-3 dark:bg-red-950/40">
                    <FileSpreadsheet className="h-5 w-5 text-red-600 sm:h-6 sm:w-6 dark:text-red-400" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100 sm:text-lg">
                      Respostas dos relatórios
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      Uma linha por pergunta · {filtradas.length.toLocaleString('pt-BR')} linha(s)
                    </p>
                  </div>
                </div>
                <div className={cadastroListClasses.cardToolbar}>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
                    <div className="relative h-10 min-w-0 flex-1 sm:w-72">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                      <input
                        type="search"
                        value={busca}
                        onChange={(e) => {
                          setBusca(e.target.value);
                          setPage(1);
                        }}
                        placeholder="Buscar em qualquer coluna..."
                        className="box-border h-full w-full rounded-lg border border-gray-300 bg-white py-0 pl-9 pr-9 text-sm font-medium leading-10 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                      />
                      {busca ? (
                        <button
                          type="button"
                          onClick={() => {
                            setBusca('');
                            setPage(1);
                          }}
                          aria-label="Limpar busca"
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                    <div className="w-48 shrink-0" title="Escolha as colunas que aparecem na tabela e no Excel">
                      <MultiSelectSearchDropdown
                        options={COLUNAS.map((c) => ({ value: c.key, label: c.label }))}
                        selected={colunasVisiveis.map((c) => c.key)}
                        onChange={escolherColunas}
                        icon={<Columns3 className="h-4 w-4" />}
                        placeholder="Nenhuma coluna"
                        searchPlaceholder="Pesquisar coluna..."
                        emptySearchMessage="Nenhuma coluna encontrada."
                        listMaxHeight={360}
                        menuMinWidth={260}
                        noFocusRing
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => void exportarExcel()}
                      disabled={exportando || filtradas.length === 0}
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                      title="Exportar para Excel"
                    >
                      {exportando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                      Excel
                    </button>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className={cadastroListClasses.cardContent}>
              {rows.length > 0 ? (
                <div className="mb-5 rounded-xl border border-gray-200 bg-gray-50/70 p-4 dark:border-gray-700 dark:bg-gray-800/40">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-100">
                      <ListFilter className="h-4 w-4 text-red-600 dark:text-red-400" />
                      Filtros
                    </div>
                    <div className="flex items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                        <input
                          type="checkbox"
                          checked={soRespondidas}
                          onChange={(e) => {
                            setSoRespondidas(e.target.checked);
                            setPage(1);
                          }}
                          className="h-4 w-4 rounded border-gray-300 text-red-600 focus:ring-red-500"
                        />
                        Só perguntas respondidas
                      </label>
                      {filtrosAtivos ? (
                        <button
                          type="button"
                          onClick={() => {
                            setFiltros(FILTROS_VAZIOS);
                            setPage(1);
                          }}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <X className="h-4 w-4" />
                          Limpar filtros
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                    {FILTROS.map((f) => (
                      <div key={f.key} className="min-w-0">
                        <span className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{f.label}</span>
                        <MultiSelectSearchDropdown
                          options={opcoesFiltro.get(f.key) ?? []}
                          selected={filtros[f.key]}
                          onChange={(valores) => {
                            setFiltros((prev) => ({ ...prev, [f.key]: valores }));
                            setPage(1);
                          }}
                          placeholder={f.todos}
                          searchPlaceholder={`Pesquisar ${f.label.toLowerCase()}...`}
                          emptyOptionsMessage="Nenhuma opção."
                          emptySearchMessage="Nada encontrado."
                          listMaxHeight={320}
                          menuMinWidth={f.key === 'pergunta' ? 420 : 260}
                          noFocusRing
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {isLoading ? (
                <CadastroListLoading message="Carregando relatórios mensais..." />
              ) : filtradas.length === 0 ? (
                <CadastroListEmpty
                  icon={FileSpreadsheet}
                  title={rows.length === 0 ? 'Nenhum relatório mensal encontrado' : 'Nenhuma resposta encontrada'}
                  hint={
                    rows.length === 0
                      ? 'Os relatórios aparecem aqui quando os engenheiros preenchem o relatório mensal na aba Reuniões do contrato.'
                      : 'Tente ajustar a busca ou os filtros.'
                  }
                />
              ) : (
                <>
                  <CadastroListSummary
                    startItem={range.startItem}
                    endItem={range.endItem}
                    total={filtradas.length}
                    itemLabel="linha"
                    itemLabelPlural="linhas"
                    currentPage={currentPage}
                    totalPages={range.totalPages}
                  />
                  <div className={cadastroListClasses.tableScroll}>
                    <table className={cadastroListClasses.table}>
                      <thead>
                        <tr>
                          {colunasVisiveis.map((c) => (
                            <th
                              key={c.key}
                              className="cursor-pointer select-none whitespace-nowrap px-3 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white"
                              onClick={() => alternarOrdem(c.key)}
                              title="Ordenar"
                            >
                              <span className="inline-flex items-center gap-1">
                                {c.label}
                                {ordem?.key === c.key ? (
                                  ordem.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                                ) : null}
                              </span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                        {pagina.map((r) => (
                          <tr key={`${r.contractId}|${r.entryId}|${r.ordem}`} className="align-top hover:bg-gray-50 dark:hover:bg-gray-800/60">
                            {colunasVisiveis.map((c) => {
                              const txt = c.texto(r);
                              return (
                                <td
                                  key={c.key}
                                  className={`px-3 py-2 text-sm text-gray-800 dark:text-gray-200 ${
                                    c.larga ? 'min-w-[260px] max-w-[420px] whitespace-pre-wrap break-words' : 'whitespace-nowrap'
                                  }`}
                                >
                                  {c.key === 'status' ? (
                                    <span
                                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASSE[r.status] ?? ''}`}
                                    >
                                      {txt}
                                    </span>
                                  ) : (
                                    txt || <span className="text-gray-400">—</span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <ListPagination currentPage={currentPage} totalPages={range.totalPages} onPageChange={setPage} />
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
