'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CalendarClock,
  CalendarDays,
  Clock,
  Download,
  HardHat,
  LayoutDashboard,
  Loader2,
  RotateCcw,
  Search,
  Sigma,
  SlidersHorizontal,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { pathToModuleKey } from '@sistema-ponto/permission-modules';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { Modal } from '@/components/ui/Modal';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { MultiSelectSearchDropdown } from '@/components/ui/MultiSelectSearchDropdown';
import { CadastroListEmpty, CadastroListLoading } from '@/components/ui/CadastroListSummary';
import {
  AppSegmentedButton,
  AppSegmentedControl,
  AppUnderlineTabButton,
  AppUnderlineTabList,
} from '@/components/ui/AppTabButton';
import { usePermissions } from '@/hooks/usePermissions';
import api from '@/lib/api';
import { DIMENSOES, montarResumoFolha, poloDaSecao, type DimensaoResumo } from '@/lib/previaFolhaResumo';
import { exportControleGennesisPdf } from '@/lib/exportControleGennesisPdf';
import type { ExportControleGeralContratosPdfInput } from '@/lib/exportControleGeralContratosPdf';
import { ResumoFolhaTabela } from '@/components/controladoria/ResumoFolhaTabela';
import { agrupar as agruparBoletos, BoletosPorMes, brl, type Boleto } from '@/components/controladoria/BoletosViews';
import {
  agrupar as agruparObra,
  PainelTotais,
  PrevisaoObraPorCc,
  qtdRelatorios,
  rotuloCc,
  totalDaPergunta,
  type Pergunta,
  type Relatorio,
} from '@/components/controladoria/PrevisaoObraViews';
import { ControleGeralGastosOperacionaisPanel } from '../../contratos/controle-geral/ControleGeralGastosOperacionaisPanel';
import { useCustoFaturamentoDados } from '../../contratos/controle-geral/useCustoFaturamentoDados';
import {
  CONTROLE_GERAL_EXTRA_CONTRACTS,
  CONTROLE_GERAL_GASTOS_VISIBLE_LOCALITIES,
  getGastosContractAggregateKey,
} from '../../contratos/controle-geral/gastosOperacionaisContractOrder';
import type { GastosOperacionaisFilters } from '../../contratos/controle-geral/buildQueryGastosRows';

/**
 * Controladoria → Controle Gennesis: os módulos da Controladoria numa página só, cada um na sua seção,
 * com o seu período e os seus filtros (escolhidos numa única janela). Somente leitura.
 */
const ROUTE = '/ponto/metricas/controle-gennesis';
const STORAGE_FILTROS = 'controle-gennesis:filtros-v1';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

// ---------- Período ----------

type Periodo = { modo: 'mes' | 'periodo'; mes: string; de: string; ate: string };
type Filtros = {
  custo: Periodo & { contrato: string };
  folha: Periodo & { polos: string[] };
  boletos: Periodo & { polo: string; centroCusto: string };
  obra: Periodo & { centroCusto: string };
  /** Card do total do mês: um mês só (AAAA-MM). */
  total: { mes: string };
};
type QuadroKey = keyof Filtros;

const hojeYmd = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const mesAtual = () => hojeYmd().slice(0, 7);

function ultimoDia(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
}

/** Período em datas (AAAA-MM-DD). */
function intervalo(p: Periodo): { de: string; ate: string } {
  if (p.modo === 'periodo' && p.de && p.ate) return p.de <= p.ate ? { de: p.de, ate: p.ate } : { de: p.ate, ate: p.de };
  return { de: `${p.mes}-01`, ate: ultimoDia(p.mes) };
}

/** Competências (AAAA-MM) cobertas pelo período. */
function intervaloMeses(p: Periodo): { de: string; ate: string } {
  const { de, ate } = intervalo(p);
  return { de: de.slice(0, 7), ate: ate.slice(0, 7) };
}

const rotuloMes = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MESES[m - 1]}/${y}`;
};
const dataBr = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

/** Só o período: "Novembro/2026", "Novembro/2026 a Dezembro/2026" ou "01/11/2026 a 15/11/2026". */
function rotuloPeriodo(p: Periodo, competencia: boolean): string {
  if (p.modo === 'mes') return rotuloMes(p.mes);
  if (competencia) {
    const m = intervaloMeses(p);
    return m.de === m.ate ? rotuloMes(m.de) : `${rotuloMes(m.de)} a ${rotuloMes(m.ate)}`;
  }
  const { de, ate } = intervalo(p);
  return `${dataBr(de)} a ${dataBr(ate)}`;
}

const periodoPadrao = (): Periodo => {
  const mes = mesAtual();
  return { modo: 'mes', mes, de: `${mes}-01`, ate: ultimoDia(mes) };
};

function filtrosPadrao(): Filtros {
  return {
    custo: { ...periodoPadrao(), contrato: '' },
    folha: { ...periodoPadrao(), polos: ['DF', 'GO'] },
    boletos: { ...periodoPadrao(), polo: '', centroCusto: '' },
    obra: { ...periodoPadrao(), centroCusto: '' },
    total: { mes: mesAtual() },
  };
}

function lerFiltrosSalvos(): Filtros | null {
  try {
    const raw = localStorage.getItem(STORAGE_FILTROS);
    if (!raw) return null;
    const salvo = JSON.parse(raw) as Partial<Filtros>;
    const padrao = filtrosPadrao();
    return {
      custo: { ...padrao.custo, ...salvo.custo },
      folha: { ...padrao.folha, ...salvo.folha },
      boletos: { ...padrao.boletos, ...salvo.boletos },
      obra: { ...padrao.obra, ...salvo.obra },
      total: { ...padrao.total, ...salvo.total },
    };
  } catch {
    return null;
  }
}

function mensagemErro(error: unknown, padrao: string): string {
  return (error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message || padrao;
}

// ---------- Folha: competência de cada lançamento ----------

const txt = (v: unknown) => (v == null ? '' : String(v).trim());
const MESES_SEM_ACENTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** «11-NOV», «11» ou «Novembro» → 11. */
function mesDaCelula(v: unknown): number | null {
  const s = txt(v);
  const n = Number(s.match(/^\d{1,2}/)?.[0]);
  if (n >= 1 && n <= 12) return n;
  const nome = s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const i = MESES_SEM_ACENTO.findIndex((m) => nome.startsWith(m));
  return i >= 0 ? i + 1 : null;
}

// ---------- Apresentação ----------

const btnBase =
  'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';

function Secao({
  id,
  titulo,
  descricao,
  icone: Icone,
  cor,
  selo,
  href,
  podeAbrir,
  children,
}: {
  id: string;
  titulo: string;
  descricao: string;
  icone: LucideIcon;
  cor: string;
  selo: string;
  href: string;
  podeAbrir: boolean;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-4">
      <div className="flex flex-wrap items-center gap-3 border-b-2 border-red-600/80 pb-3">
        <div className={`rounded-lg p-2.5 ${cor}`}>
          <Icone className="h-6 w-6" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100 sm:text-2xl">{titulo}</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">{descricao}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-sm font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <CalendarDays className="h-4 w-4" aria-hidden />
          {selo}
        </span>
        {podeAbrir ? (
          <Link
            href={href}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            Abrir módulo
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Erro({ texto }: { texto: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p>{texto}</p>
    </div>
  );
}

function Caixa({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6">{children}</div>
  );
}

// ---------- Janela de filtros ----------

const ANOS = (() => {
  const atual = Number(mesAtual().slice(0, 4));
  return Array.from({ length: 8 }, (_, i) => String(atual + 1 - i));
})();

function CampoPeriodo({ valor, onChange, competencia }: { valor: Periodo; onChange: (p: Periodo) => void; competencia: boolean }) {
  const [ano, mes] = valor.mes.split('-');
  return (
    <div className="space-y-2">
      <AppSegmentedControl aria-label="Tipo de período">
        <AppSegmentedButton active={valor.modo === 'mes'} onClick={() => onChange({ ...valor, modo: 'mes' })}>
          {competencia ? 'Competência' : 'Mês'}
        </AppSegmentedButton>
        <AppSegmentedButton active={valor.modo === 'periodo'} onClick={() => onChange({ ...valor, modo: 'periodo' })}>
          Período
        </AppSegmentedButton>
      </AppSegmentedControl>
      {valor.modo === 'mes' ? (
        <div className="grid grid-cols-2 gap-2">
          <StringSingleSelectDropdown
            value={mes}
            onChange={(m) => onChange({ ...valor, mes: `${ano}-${m}` })}
            options={MESES.map((nome, i) => ({ value: String(i + 1).padStart(2, '0'), label: nome }))}
            allowEmpty={false}
            disableSearch
            placeholder="Mês"
          />
          <StringSingleSelectDropdown
            value={ano}
            onChange={(a) => onChange({ ...valor, mes: `${a}-${mes}` })}
            options={ANOS}
            allowEmpty={false}
            disableSearch
            placeholder="Ano"
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">De</span>
            <DatePickerField value={valor.de} onChange={(de) => onChange({ ...valor, de })} placeholder="Data inicial" />
          </div>
          <div>
            <span className="mb-1 block text-xs text-gray-500 dark:text-gray-400">Até</span>
            <DatePickerField value={valor.ate} onChange={(ate) => onChange({ ...valor, ate })} placeholder="Data final" min={valor.de || undefined} />
          </div>
        </div>
      )}
      {valor.modo === 'periodo' && competencia ? (
        <p className="text-xs text-gray-500 dark:text-gray-400">Entram as competências dos meses entre as duas datas.</p>
      ) : null}
    </div>
  );
}

function SecaoFiltro({ titulo, icone: Icone, children }: { titulo: string; icone: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
        <Icone className="h-4 w-4 text-red-600 dark:text-red-400" />
        {titulo}
      </p>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

const Rotulo = ({ children }: { children: React.ReactNode }) => (
  <span className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">{children}</span>
);

function ParcelaTotal({
  titulo,
  valor,
  detalhe,
  carregando,
  erro,
  children,
}: {
  titulo: string;
  valor: number;
  detalhe: string;
  carregando: boolean;
  erro: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-700 dark:bg-gray-900/60">
      <p className="text-sm font-medium text-gray-600 dark:text-gray-300">{titulo}</p>
      <p className="mt-1 text-xl font-bold tabular-nums text-gray-900 dark:text-gray-50">
        {carregando ? <Loader2 className="h-5 w-5 animate-spin text-gray-400" /> : erro ? <span className="text-base text-red-600">Não carregou</span> : brl(valor)}
      </p>
      <p className="text-xs text-gray-500 dark:text-gray-400">{detalhe}</p>
      {children}
    </div>
  );
}

function CampoMes({ valor, onChange }: { valor: string; onChange: (ym: string) => void }) {
  const [ano, mes] = valor.split('-');
  return (
    <div className="grid grid-cols-2 gap-2">
      <StringSingleSelectDropdown
        value={mes}
        onChange={(m) => onChange(`${ano}-${m}`)}
        options={MESES.map((nome, i) => ({ value: String(i + 1).padStart(2, '0'), label: nome }))}
        allowEmpty={false}
        disableSearch
        placeholder="Mês"
      />
      <StringSingleSelectDropdown value={ano} onChange={(a) => onChange(`${a}-${mes}`)} options={ANOS} allowEmpty={false} disableSearch placeholder="Ano" />
    </div>
  );
}

const SECOES: { id: string; titulo: string }[] = [
  { id: 'custo-faturamento', titulo: 'Custo e Faturamento' },
  { id: 'folha', titulo: 'Folha de Pagamento' },
  { id: 'boletos', titulo: 'Previsão de Custo Boletos' },
  { id: 'obra', titulo: 'Previsão de Custo em Obra' },
];

// ---------- Página ----------

export default function ControleGennesisPage() {
  const router = useRouter();
  const { isAdministrator, canAccessModule } = usePermissions();
  const pode = (href: string) => isAdministrator || canAccessModule(pathToModuleKey(href));

  const [filtros, setFiltros] = useState<Filtros>(filtrosPadrao);
  const [rascunho, setRascunho] = useState<Filtros>(filtrosPadrao);
  const [salvoLido, setSalvoLido] = useState(false);
  const [temSalvo, setTemSalvo] = useState(false);
  const [modalAberto, setModalAberto] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [dimFolha, setDimFolha] = useState<DimensaoResumo>('cc');
  const [buscaFolha, setBuscaFolha] = useState('');
  const [abertosBoletos, setAbertosBoletos] = useState<Set<string>>(new Set());
  const [abertosObra, setAbertosObra] = useState<Set<string>>(new Set());

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });

  const custoDados = useCustoFaturamentoDados();

  const folhaQ = useQuery({
    queryKey: ['controle-gennesis', 'folha-v2'],
    queryFn: async () =>
      (
        await api.get<{ success: boolean; data: { atualizadoEm: string | null; rows: Record<string, unknown>[] } }>(
          '/metricas/controle-gennesis/folha',
          { timeout: 120_000 }
        )
      ).data.data,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const boletosQ = useQuery({
    queryKey: ['controle-gennesis', 'boletos'],
    queryFn: async () =>
      (await api.get<{ success: boolean; data: { hoje: string; boletos: Boleto[] } }>('/metricas/controle-gennesis/boletos')).data.data,
    staleTime: 60 * 1000,
    retry: 1,
  });
  const obraQ = useQuery({
    queryKey: ['controle-gennesis', 'obra'],
    queryFn: async () =>
      (
        await api.get<{ success: boolean; data: { perguntas: Pergunta[]; relatorios: Relatorio[] } }>(
          '/metricas/controle-gennesis/obra',
          { timeout: 180_000 }
        )
      ).data.data,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  // ---- Folha: colunas e competências ----
  const folhaRows = useMemo(() => folhaQ.data?.rows ?? [], [folhaQ.data]);
  const folhaCols = useMemo(() => {
    const chaves = folhaRows.length ? Object.keys(folhaRows[0]) : [];
    const achar = (re: RegExp) => chaves.find((k) => re.test(k.trim()));
    return {
      ano: achar(/^ano$/i),
      mes: achar(/^mes$/i),
      polo: achar(/^secao$/i),
      empresa: achar(/^coligada$/i) ?? achar(/^filial$/i),
      cc: achar(/^(centro_?de_?custo|centrocusto)$/i),
      valor: achar(/^valor$/i),
      pessoa: achar(/^chapa$/i) ?? achar(/^nome$/i),
      evento: achar(/^evento$/i),
      tipoEvento: achar(/^tipo_?evento$/i),
    };
  }, [folhaRows]);
  const competenciaDaLinha = useCallback(
    (r: Record<string, unknown>) => {
      const ano = Number(txt(folhaCols.ano ? r[folhaCols.ano] : '').match(/\d{4}/)?.[0]);
      const mes = mesDaCelula(folhaCols.mes ? r[folhaCols.mes] : '');
      return ano && mes ? `${ano}-${String(mes).padStart(2, '0')}` : '';
    },
    [folhaCols]
  );
  const mesesFolha = useMemo(() => [...new Set(folhaRows.map(competenciaDaLinha).filter(Boolean))].sort(), [folhaRows, competenciaDaLinha]);
  const polosFolha = useMemo(() => {
    const col = folhaCols.polo;
    return col ? [...new Set(folhaRows.map((r) => poloDaSecao(r[col])))].sort() : [];
  }, [folhaRows, folhaCols]);

  // Filtros salvos no navegador; sem eles, o mês atual (ou o mais recente com dados, na Folha e na Obra).
  useEffect(() => {
    if (salvoLido) return;
    setSalvoLido(true);
    const salvo = lerFiltrosSalvos();
    if (salvo) {
      setTemSalvo(true);
      setFiltros(salvo);
    }
  }, [salvoLido]);

  useEffect(() => {
    if (!salvoLido || temSalvo) return;
    const ajustar = (meses: string[], atual: string) => (!meses.length || meses.includes(atual) ? atual : [...meses].sort().reverse()[0]);
    setFiltros((f) => {
      const folhaMes = ajustar(mesesFolha, f.folha.mes);
      const obraMes = ajustar([...new Set((obraQ.data?.relatorios ?? []).map((r) => r.monthKey).filter(Boolean))], f.obra.mes);
      const totalMes = ajustar(mesesFolha, f.total.mes);
      if (folhaMes === f.folha.mes && obraMes === f.obra.mes && totalMes === f.total.mes) return f;
      return {
        ...f,
        total: { mes: totalMes },
        folha: { ...f.folha, mes: folhaMes, de: `${folhaMes}-01`, ate: ultimoDia(folhaMes) },
        obra: { ...f.obra, mes: obraMes, de: `${obraMes}-01`, ate: ultimoDia(obraMes) },
      };
    });
  }, [salvoLido, temSalvo, mesesFolha, obraQ.data]);

  const abrirFiltros = () => {
    setRascunho(filtros);
    setModalAberto(true);
  };
  const aplicar = () => {
    setFiltros(rascunho);
    setTemSalvo(true);
    try {
      localStorage.setItem(STORAGE_FILTROS, JSON.stringify(rascunho));
    } catch {
      /* sem localStorage: vale só nesta visita */
    }
    setModalAberto(false);
  };
  const limpar = () => {
    setRascunho(filtrosPadrao());
    try {
      localStorage.removeItem(STORAGE_FILTROS);
    } catch {
      /* ignora */
    }
  };
  const mudar = <K extends QuadroKey>(k: K, v: Filtros[K]) => setRascunho((r) => ({ ...r, [k]: v }));
  const alternarEm = (setter: React.Dispatch<React.SetStateAction<Set<string>>>) => (key: string) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // ---- Custo e Faturamento ----
  const custoIntervalo = intervalo(filtros.custo);
  const custoFiltros = useMemo(
    (): Partial<GastosOperacionaisFilters> => ({
      periodFrom: custoIntervalo.de,
      periodTo: custoIntervalo.ate,
      emissaoPeriodFrom: custoIntervalo.de,
      emissaoPeriodTo: custoIntervalo.ate,
      recebimentoPeriodFrom: custoIntervalo.de,
      recebimentoPeriodTo: custoIntervalo.ate,
      contracts: filtros.custo.contrato ? [filtros.custo.contrato] : [],
    }),
    [custoIntervalo.de, custoIntervalo.ate, filtros.custo.contrato]
  );
  const contratosCusto = useMemo(() => {
    const porChave = new Map<string, string>();
    for (const r of custoDados.gastosDetailRows) {
      const nome = r.contract.trim();
      const chave = getGastosContractAggregateKey(nome);
      if (nome && chave && !porChave.has(chave)) porChave.set(chave, nome);
    }
    return [...porChave.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [custoDados.gastosDetailRows]);
  const custoPdfRef = useRef<(() => ExportControleGeralContratosPdfInput | null) | null>(null);
  const guardarCustoPdf = useCallback((b: (() => ExportControleGeralContratosPdfInput | null) | null) => {
    custoPdfRef.current = b;
  }, []);

  // ---- Folha ----
  const folhaFiltradas = useMemo(() => {
    const { de, ate } = intervaloMeses(filtros.folha);
    const polos = new Set(filtros.folha.polos);
    const col = folhaCols.polo;
    return folhaRows.filter((r) => {
      const ym = competenciaDaLinha(r);
      if (!ym || ym < de || ym > ate) return false;
      return !polos.size || !col || polos.has(poloDaSecao(r[col]));
    });
  }, [folhaRows, filtros.folha, competenciaDaLinha, folhaCols]);
  const resumoFolha = useMemo(
    () =>
      montarResumoFolha(folhaFiltradas, {
        empresa: folhaCols.empresa,
        polo: folhaCols.polo,
        cc: folhaCols.cc,
        valor: folhaCols.valor,
        pessoa: folhaCols.pessoa,
        evento: folhaCols.evento,
        tipoEvento: folhaCols.tipoEvento,
      }),
    [folhaFiltradas, folhaCols]
  );
  const folhaTotais = useMemo(() => {
    let proventos = 0;
    let descontos = 0;
    for (const l of resumoFolha.empresa.linhas) {
      for (const e of l.eventos) {
        if (e.tipo === 'P') proventos += e.valor;
        else descontos += e.valor;
      }
    }
    return { proventos, descontos };
  }, [resumoFolha]);

  // ---- Boletos ----
  const boletosTodos = useMemo(() => boletosQ.data?.boletos ?? [], [boletosQ.data]);
  const hojeBoletos = boletosQ.data?.hoje ?? hojeYmd();
  const polosBoletos = useMemo(() => [...new Set(boletosTodos.map((b) => b.polo).filter(Boolean))].sort(), [boletosTodos]);
  const ccsBoletos = useMemo(
    () =>
      [...new Set(boletosTodos.filter((b) => !rascunho.boletos.polo || b.polo === rascunho.boletos.polo).map((b) => b.centroCusto).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b, 'pt-BR')
      ),
    [boletosTodos, rascunho.boletos.polo]
  );
  const boletosFiltrados = useMemo(
    () =>
      boletosTodos.filter(
        (b) =>
          (!filtros.boletos.polo || b.polo === filtros.boletos.polo) &&
          (!filtros.boletos.centroCusto || b.centroCusto === filtros.boletos.centroCusto)
      ),
    [boletosTodos, filtros.boletos.polo, filtros.boletos.centroCusto]
  );
  const gruposBoletos = useMemo(() => agruparBoletos(boletosFiltrados), [boletosFiltrados]);
  const cartoesBoletos = useMemo(() => {
    const { de, ate } = intervalo(filtros.boletos);
    const soma = (l: Boleto[]) => l.reduce((s, b) => s + b.valor, 0);
    const [y, m, d] = hojeBoletos.split('-').map(Number);
    const em7 = new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
    const vencidos = boletosFiltrados.filter((b) => b.status === 'VENCIDO');
    const noPeriodo = boletosFiltrados.filter((b) => b.status === 'A_VENCER' && b.vencimento && b.vencimento >= de && b.vencimento <= ate);
    const em7Dias = boletosFiltrados.filter((b) => b.status === 'A_VENCER' && b.vencimento && b.vencimento <= em7);
    return {
      vencidos: { valor: soma(vencidos), qtd: vencidos.length },
      noPeriodo: { valor: soma(noPeriodo), qtd: noPeriodo.length },
      em7: { valor: soma(em7Dias), qtd: em7Dias.length },
      total: { valor: soma(boletosFiltrados), qtd: boletosFiltrados.length },
    };
  }, [boletosFiltrados, filtros.boletos, hojeBoletos]);

  // ---- Obra ----
  const perguntasObra = useMemo(() => obraQ.data?.perguntas ?? [], [obraQ.data]);
  const ccsObra = useMemo(
    () => [...new Set((obraQ.data?.relatorios ?? []).map(rotuloCc))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [obraQ.data]
  );
  const relatoriosObra = useMemo(
    () => (obraQ.data?.relatorios ?? []).filter((r) => !filtros.obra.centroCusto || rotuloCc(r) === filtros.obra.centroCusto),
    [obraQ.data, filtros.obra.centroCusto]
  );
  const obraMeses = intervaloMeses(filtros.obra);
  const noPeriodoObra = useCallback(
    (r: Relatorio) => Boolean(r.monthKey) && r.monthKey >= obraMeses.de && r.monthKey <= obraMeses.ate,
    [obraMeses.de, obraMeses.ate]
  );
  const relatoriosObraPeriodo = useMemo(() => relatoriosObra.filter(noPeriodoObra), [relatoriosObra, noPeriodoObra]);
  const gruposObra = useMemo(() => agruparObra(relatoriosObra), [relatoriosObra]);

  // ---- Total do mês: folha + previsão de custo em obra + boletos (vencidos e a vencer no mês) ----
  const totalMes = useMemo(() => {
    const ym = filtros.total.mes;
    const polos = new Set(filtros.folha.polos);
    const colPolo = folhaCols.polo;
    const folhaDoMes = folhaRows.filter(
      (r) => competenciaDaLinha(r) === ym && (!polos.size || !colPolo || polos.has(poloDaSecao(r[colPolo])))
    );
    const folha = montarResumoFolha(folhaDoMes, {
      empresa: folhaCols.empresa,
      polo: folhaCols.polo,
      cc: folhaCols.cc,
      valor: folhaCols.valor,
      pessoa: folhaCols.pessoa,
      evento: folhaCols.evento,
      tipoEvento: folhaCols.tipoEvento,
    }).empresa.resultado;

    // Material, Equipamentos, Veículos e Empreita (as perguntas "Previsão de Custo - ...").
    const obraDoMes = relatoriosObra.filter((r) => r.monthKey === ym);
    const itensObra = perguntasObra
      .filter((p) => p.key.startsWith('previsao de custo '))
      .map((p) => ({
        titulo: p.titulo.replace(/^Previsão de Custo\s*-\s*/i, ''),
        valor: (p.numerica ? totalDaPergunta(p, obraDoMes)?.valor : null) ?? 0,
      }));
    const obra = itensObra.reduce((s, i) => s + i.valor, 0);

    const soma = (l: Boleto[]) => l.reduce((s, b) => s + b.valor, 0);
    const vencidos = soma(boletosFiltrados.filter((b) => b.status === 'VENCIDO'));
    const aVencer = soma(boletosFiltrados.filter((b) => b.status === 'A_VENCER' && b.vencimento?.slice(0, 7) === ym));

    return {
      mes: ym,
      folha,
      obra,
      itensObra,
      relatoriosObra: obraDoMes.length,
      vencidos,
      aVencer,
      total: folha + obra + vencidos + aVencer,
    };
  }, [filtros.total.mes, filtros.folha.polos, folhaRows, folhaCols, competenciaDaLinha, relatoriosObra, perguntasObra, boletosFiltrados]);

  // ---- Selos ----
  const seloCusto = `${rotuloPeriodo(filtros.custo, false)}${filtros.custo.contrato ? ` · ${filtros.custo.contrato}` : ''}`;
  const seloFolha = `Competência ${rotuloPeriodo(filtros.folha, true)} · ${filtros.folha.polos.length ? filtros.folha.polos.join(', ') : 'Todos os polos'}`;
  const seloBoletos = `A vencer em ${rotuloPeriodo(filtros.boletos, false)}${filtros.boletos.polo ? ` · ${filtros.boletos.polo}` : ''}${
    filtros.boletos.centroCusto ? ` · ${filtros.boletos.centroCusto}` : ''
  }`;
  const seloObra = `Competência ${rotuloPeriodo(filtros.obra, true)}${filtros.obra.centroCusto ? ` · ${filtros.obra.centroCusto}` : ''}`;

  const exportarPdf = async () => {
    setExportando(true);
    try {
      const custo = custoPdfRef.current?.() ?? null;
      await exportControleGennesisPdf({
        totalMes: {
          periodo: `Competência ${rotuloMes(totalMes.mes)}`,
          linhas: [
            { rotulo: `Folha de pagamento (${filtros.folha.polos.length ? filtros.folha.polos.join(', ') : 'todos os polos'})`, valor: totalMes.folha },
            ...totalMes.itensObra.map((i) => ({ rotulo: `Previsão de custo em obra — ${i.titulo}`, valor: i.valor })),
            { rotulo: `Boletos vencidos (até ${dataBr(hojeBoletos)})`, valor: totalMes.vencidos },
            { rotulo: `Boletos a vencer em ${rotuloMes(totalMes.mes)}`, valor: totalMes.aVencer },
          ],
          total: totalMes.total,
        },
        custo: {
          periodo: seloCusto,
          dados: custo,
          aviso: custoDados.gastosError ? 'Não foi possível carregar o Custo e Faturamento.' : 'Custo e Faturamento ainda carregando.',
        },
        folha: {
          periodo: seloFolha,
          resumo: folhaQ.isError || folhaFiltradas.length === 0 ? null : resumoFolha,
          aviso: folhaQ.isError ? 'Não foi possível carregar a Folha de Pagamento.' : 'Sem lançamentos da folha nessa competência.',
        },
        boletos: {
          periodo: `${seloBoletos} · Vencidos até ${dataBr(hojeBoletos)}`,
          hoje: hojeBoletos,
          grupos: gruposBoletos,
          aviso: boletosQ.isError ? 'Não foi possível carregar os boletos.' : undefined,
        },
        obra: {
          periodo: seloObra,
          perguntas: perguntasObra,
          totaisDoPeriodo: relatoriosObraPeriodo,
          grupos: gruposObra,
          noPeriodo: noPeriodoObra,
          aviso: obraQ.isError ? 'Não foi possível carregar os relatórios mensais.' : undefined,
        },
      });
      toast.success('PDF exportado.');
    } catch {
      toast.error('Erro ao gerar o PDF. Tente novamente.');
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
  const carregandoAlgo = folhaQ.isLoading || boletosQ.isLoading || obraQ.isLoading;

  return (
    <ProtectedRoute route={ROUTE}>
      <MainLayout userRole="EMPLOYEE" userName={user.name || 'Usuário'} onLogout={handleLogout}>
        <div className="space-y-10">
          <div className="flex w-full flex-col items-center text-center">
            <h1 className="w-full text-center text-2xl font-bold text-gray-900 dark:text-gray-100 sm:text-3xl">Controle Gennesis</h1>
            <p className="mt-2 w-full text-center text-sm text-gray-600 dark:text-gray-400 sm:text-base">
              Custo e Faturamento, Folha de Pagamento e previsões de custo num só lugar
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={abrirFiltros} className={`${btnBase} bg-red-600 text-white hover:bg-red-700`}>
                <SlidersHorizontal className="h-4 w-4" />
                Filtros das seções
              </button>
              <button
                type="button"
                onClick={() => void exportarPdf()}
                disabled={exportando || carregandoAlgo}
                title={carregandoAlgo ? 'Aguarde os dados carregarem' : 'Exportar todas as seções em PDF'}
                className={`${btnBase} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700`}
              >
                {exportando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                Exportar PDF
              </button>
            </div>
            <nav className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm" aria-label="Seções">
              {SECOES.map((s) => (
                <a key={s.id} href={`#${s.id}`} className="text-red-700 hover:underline dark:text-red-300">
                  {s.titulo}
                </a>
              ))}
            </nav>
          </div>

          {/* ---------- Total do mês ---------- */}
          <section className="rounded-2xl border-2 border-red-200 bg-gradient-to-br from-red-50 to-white p-5 shadow-sm dark:border-red-900/50 dark:from-red-950/30 dark:to-gray-900 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-red-700 dark:text-red-300">
                  <Sigma className="h-4 w-4" aria-hidden />
                  Total do mês
                </p>
                <p className="mt-1 text-3xl font-bold tabular-nums text-gray-900 dark:text-gray-50 sm:text-4xl">
                  {carregandoAlgo ? <Loader2 className="h-7 w-7 animate-spin text-gray-400" /> : brl(totalMes.total)}
                </p>
                <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                  Folha + previsão de custo em obra + boletos vencidos e a vencer no mês
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-white px-3 py-1 text-sm font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <CalendarDays className="h-4 w-4" aria-hidden />
                Competência {rotuloMes(totalMes.mes)}
              </span>
            </div>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <ParcelaTotal
                titulo="Folha de pagamento"
                valor={totalMes.folha}
                detalhe={filtros.folha.polos.length ? `Polos ${filtros.folha.polos.join(', ')}` : 'Todos os polos'}
                carregando={folhaQ.isLoading}
                erro={folhaQ.isError}
              />
              <ParcelaTotal
                titulo="Previsão de custo em obra"
                valor={totalMes.obra}
                detalhe={qtdRelatorios(totalMes.relatoriosObra)}
                carregando={obraQ.isLoading}
                erro={obraQ.isError}
              >
                <ul className="mt-2 space-y-0.5 text-xs text-gray-600 dark:text-gray-300">
                  {totalMes.itensObra.map((i) => (
                    <li key={i.titulo} className="flex justify-between gap-2">
                      <span>{i.titulo}</span>
                      <span className="tabular-nums">{brl(i.valor)}</span>
                    </li>
                  ))}
                </ul>
              </ParcelaTotal>
              <ParcelaTotal
                titulo="Boletos vencidos"
                valor={totalMes.vencidos}
                detalhe={`Em aberto até ${dataBr(hojeBoletos)}`}
                carregando={boletosQ.isLoading}
                erro={boletosQ.isError}
              />
              <ParcelaTotal
                titulo="Boletos a vencer no mês"
                valor={totalMes.aVencer}
                detalhe={`Vencimento em ${rotuloMes(totalMes.mes)}`}
                carregando={boletosQ.isLoading}
                erro={boletosQ.isError}
              />
            </div>
            {filtros.obra.centroCusto || filtros.boletos.polo || filtros.boletos.centroCusto ? (
              <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                Usa também os filtros de polo e centro de custo das seções Folha, Boletos e Obra.
              </p>
            ) : null}
          </section>

          {/* ---------- Custo e Faturamento ---------- */}
          <Secao
            id="custo-faturamento"
            titulo="Custo e Faturamento"
            descricao="Faturamento, recebimentos e gastos por contrato"
            icone={LayoutDashboard}
            cor="bg-sky-50 text-sky-600 dark:bg-sky-950/40 dark:text-sky-400"
            selo={seloCusto}
            href="/ponto/contratos/controle-geral"
            podeAbrir={pode('/ponto/contratos/controle-geral')}
          >
            <ControleGeralGastosOperacionaisPanel
              detailRows={custoDados.gastosDetailRows}
              naturezaDetailRows={custoDados.gastosNaturezaDetailRows}
              isLoading={custoDados.loadingGastos}
              isDataRefreshing={custoDados.refreshingGastos}
              fetchedAt={custoDados.gastosFetchedAt}
              isError={custoDados.gastosError}
              errorMessage={custoDados.gastosErrorMessage}
              onRetry={custoDados.retry}
              dataRefreshNonce={custoDados.dataRefreshNonce}
              visibleLocalities={CONTROLE_GERAL_GASTOS_VISIBLE_LOCALITIES}
              extraContracts={CONTROLE_GERAL_EXTRA_CONTRACTS}
              enableRowExclusion
              readOnly
              externalFilters={custoFiltros}
              onPdfInputBuilderChange={guardarCustoPdf}
              panelTitle="Contratos"
              pdfTitle="Custo e Faturamento"
              panelDescription={
                custoDados.gastosTotvsWarning
                  ? `Dados parcialmente disponíveis. ${custoDados.gastosTotvsWarning}`
                  : 'Mesma tabela do módulo, no período escolhido'
              }
              totalColumnLabel="Gastos"
              showFaturamentoColumn
              showTetoOrcamentarioColumn
              showContractDetails
              contractsForDetailLookup={custoDados.rawList}
              enableContractFluxoModal
            />
          </Secao>

          {/* ---------- Folha de Pagamento ---------- */}
          <Secao
            id="folha"
            titulo="Folha de Pagamento"
            descricao="Resultado da folha por empresa, polo e centro de custo — clique na linha para ver os eventos"
            icone={Wallet}
            cor="bg-violet-50 text-violet-600 dark:bg-violet-950/40 dark:text-violet-400"
            selo={seloFolha}
            href="/ponto/metricas/previa-folha"
            podeAbrir={pode('/ponto/metricas/previa-folha')}
          >
            {folhaQ.isError ? (
              <Erro texto={mensagemErro(folhaQ.error, 'Não foi possível carregar a Folha de Pagamento.')} />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <FilterStatCard
                    label="Colaboradores"
                    count={resumoFolha.empresa.colaboradores.toLocaleString('pt-BR')}
                    icon={Users}
                    iconBg="bg-sky-50 dark:bg-sky-950/40"
                    iconColor="text-sky-600 dark:text-sky-400"
                    loading={folhaQ.isLoading}
                  />
                  <FilterStatCard
                    label="Proventos"
                    count={brl(folhaTotais.proventos)}
                    icon={Wallet}
                    iconBg="bg-emerald-50 dark:bg-emerald-950/40"
                    iconColor="text-emerald-600 dark:text-emerald-400"
                    loading={folhaQ.isLoading}
                  />
                  <FilterStatCard
                    label="Descontos"
                    count={brl(folhaTotais.descontos)}
                    icon={Wallet}
                    iconBg="bg-red-50 dark:bg-red-950/40"
                    iconColor="text-red-600 dark:text-red-400"
                    loading={folhaQ.isLoading}
                  />
                  <FilterStatCard
                    label="Resultado da folha"
                    count={brl(resumoFolha.empresa.resultado)}
                    icon={Wallet}
                    iconBg="bg-violet-50 dark:bg-violet-950/40"
                    iconColor="text-violet-600 dark:text-violet-400"
                    loading={folhaQ.isLoading}
                    subtitle={folhaQ.data?.atualizadoEm ? `Leitura do TOTVS: ${new Date(folhaQ.data.atualizadoEm).toLocaleString('pt-BR')}` : undefined}
                  />
                </div>
                <Caixa>
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <AppUnderlineTabList aria-label="Agrupamento da folha">
                      {DIMENSOES.map((d) => (
                        <AppUnderlineTabButton
                          key={d.key}
                          active={dimFolha === d.key}
                          onClick={() => setDimFolha(d.key)}
                          className="whitespace-nowrap px-3 py-2.5 text-sm sm:px-4"
                        >
                          {d.key === 'empresa' ? 'Por Empresa' : d.key === 'polo' ? 'Por Polo' : 'Por Centro de Custo'}
                        </AppUnderlineTabButton>
                      ))}
                    </AppUnderlineTabList>
                    <div className="relative w-full sm:w-72">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        value={buscaFolha}
                        onChange={(e) => setBuscaFolha(e.target.value)}
                        placeholder="Buscar na lista…"
                        className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                      />
                    </div>
                  </div>
                  {folhaQ.isLoading ? (
                    <CadastroListLoading message="Carregando a folha..." />
                  ) : folhaFiltradas.length === 0 ? (
                    <CadastroListEmpty icon={Wallet} title="Sem lançamentos da folha nessa competência" hint="Escolha outra competência em Filtros das seções." />
                  ) : (
                    <ResumoFolhaTabela
                      dados={resumoFolha[dimFolha]}
                      coluna={DIMENSOES.find((d) => d.key === dimFolha)?.coluna ?? ''}
                      busca={buscaFolha}
                    />
                  )}
                </Caixa>
              </>
            )}
          </Secao>

          {/* ---------- Boletos ---------- */}
          <Secao
            id="boletos"
            titulo="Previsão de Custo Boletos"
            descricao="Tudo o que está vencido ou a vencer, mês a mês — clique no mês para ver os boletos"
            icone={Banknote}
            cor="bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400"
            selo={seloBoletos}
            href="/ponto/metricas/previsao-custo-boletos"
            podeAbrir={pode('/ponto/metricas/previsao-custo-boletos')}
          >
            {boletosQ.isError ? (
              <Erro texto={mensagemErro(boletosQ.error, 'Não foi possível carregar os boletos.')} />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <FilterStatCard
                    label="Vencidos (até hoje)"
                    count={brl(cartoesBoletos.vencidos.valor)}
                    subtitle={`${cartoesBoletos.vencidos.qtd} boleto(s)`}
                    icon={AlertTriangle}
                    iconBg="bg-red-50 dark:bg-red-950/40"
                    iconColor="text-red-600 dark:text-red-400"
                    loading={boletosQ.isLoading}
                  />
                  <FilterStatCard
                    label={`A vencer em ${rotuloPeriodo(filtros.boletos, false)}`}
                    count={brl(cartoesBoletos.noPeriodo.valor)}
                    subtitle={`${cartoesBoletos.noPeriodo.qtd} boleto(s)`}
                    icon={CalendarDays}
                    iconBg="bg-amber-50 dark:bg-amber-950/40"
                    iconColor="text-amber-600 dark:text-amber-400"
                    loading={boletosQ.isLoading}
                  />
                  <FilterStatCard
                    label="Vencem em 7 dias"
                    count={brl(cartoesBoletos.em7.valor)}
                    subtitle={`${cartoesBoletos.em7.qtd} boleto(s)`}
                    icon={Clock}
                    iconBg="bg-orange-50 dark:bg-orange-950/40"
                    iconColor="text-orange-600 dark:text-orange-400"
                    loading={boletosQ.isLoading}
                  />
                  <FilterStatCard
                    label="Total em aberto"
                    count={brl(cartoesBoletos.total.valor)}
                    subtitle={`${cartoesBoletos.total.qtd} boleto(s)`}
                    icon={CalendarClock}
                    iconBg="bg-sky-50 dark:bg-sky-950/40"
                    iconColor="text-sky-600 dark:text-sky-400"
                    loading={boletosQ.isLoading}
                  />
                </div>
                <Caixa>
                  {boletosQ.isLoading ? (
                    <CadastroListLoading message="Carregando boletos..." />
                  ) : gruposBoletos.length === 0 ? (
                    <CadastroListEmpty icon={Banknote} title="Nenhum boleto vencido ou a vencer encontrado." />
                  ) : (
                    <BoletosPorMes grupos={gruposBoletos} hoje={hojeBoletos} abertos={abertosBoletos} alternar={alternarEm(setAbertosBoletos)} />
                  )}
                </Caixa>
              </>
            )}
          </Secao>

          {/* ---------- Obra ---------- */}
          <Secao
            id="obra"
            titulo="Previsão de Custo em Obra"
            descricao="Totais das perguntas na competência e as respostas por centro de custo"
            icone={HardHat}
            cor="bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400"
            selo={seloObra}
            href="/ponto/metricas/previsao-custo-obra"
            podeAbrir={pode('/ponto/metricas/previsao-custo-obra')}
          >
            {obraQ.isError ? (
              <Erro texto={mensagemErro(obraQ.error, 'Não foi possível carregar os relatórios mensais.')} />
            ) : (
              <Caixa>
                {obraQ.isLoading ? (
                  <CadastroListLoading message="Carregando relatórios mensais..." />
                ) : gruposObra.length === 0 ? (
                  <CadastroListEmpty icon={HardHat} title="Nenhum relatório mensal preenchido encontrado." />
                ) : (
                  <div className="space-y-4">
                    <PainelTotais
                      titulo="Total de todos os contratos"
                      competencia={rotuloPeriodo(filtros.obra, true)}
                      subtitulo={qtdRelatorios(relatoriosObraPeriodo.length)}
                      perguntas={perguntasObra}
                      relatorios={relatoriosObraPeriodo}
                      destaque
                    />
                    <PrevisaoObraPorCc
                      grupos={gruposObra}
                      perguntas={perguntasObra}
                      noPeriodo={noPeriodoObra}
                      competencia={rotuloPeriodo(filtros.obra, true)}
                      abertos={abertosObra}
                      alternar={alternarEm(setAbertosObra)}
                    />
                  </div>
                )}
              </Caixa>
            )}
          </Secao>
        </div>

        <Modal
          isOpen={modalAberto}
          onClose={() => setModalAberto(false)}
          title="Filtros das seções"
          size="2xl"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={limpar}
                className={`${btnBase} bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700/40 dark:text-gray-200 dark:hover:bg-gray-700`}
              >
                <RotateCcw className="h-4 w-4" />
                Limpar
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setModalAberto(false)}
                  className={`${btnBase} bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700/40 dark:text-gray-200 dark:hover:bg-gray-700`}
                >
                  Cancelar
                </button>
                <button type="button" onClick={aplicar} className={`${btnBase} bg-red-600 text-white hover:bg-red-700`}>
                  Aplicar
                </button>
              </div>
            </div>
          }
        >
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="lg:col-span-2">
              <SecaoFiltro titulo="Total do mês (folha + obra + boletos)" icone={Sigma}>
                <div className="max-w-md">
                  <Rotulo>Competência</Rotulo>
                  <CampoMes valor={rascunho.total.mes} onChange={(mes) => mudar('total', { mes })} />
                </div>
              </SecaoFiltro>
            </div>
            <SecaoFiltro titulo="Custo e Faturamento" icone={LayoutDashboard}>
              <CampoPeriodo valor={rascunho.custo} onChange={(p) => mudar('custo', { ...rascunho.custo, ...p })} competencia={false} />
              <div>
                <Rotulo>Contrato</Rotulo>
                <StringSingleSelectDropdown
                  value={rascunho.custo.contrato}
                  onChange={(contrato) => mudar('custo', { ...rascunho.custo, contrato })}
                  options={contratosCusto}
                  allowEmpty
                  emptyOptionLabel="Todos os contratos"
                  placeholder="Todos os contratos"
                  searchPlaceholder="Pesquisar contrato..."
                  emptyOptionsMessage="Nenhum contrato."
                />
              </div>
            </SecaoFiltro>

            <SecaoFiltro titulo="Folha de Pagamento" icone={Wallet}>
              <CampoPeriodo valor={rascunho.folha} onChange={(p) => mudar('folha', { ...rascunho.folha, ...p })} competencia />
              <div>
                <Rotulo>Polos</Rotulo>
                <MultiSelectSearchDropdown
                  options={polosFolha.map((p) => ({ value: p, label: p }))}
                  selected={rascunho.folha.polos}
                  onChange={(polos) => mudar('folha', { ...rascunho.folha, polos })}
                  placeholder="Todos os polos"
                  searchPlaceholder="Pesquisar polo..."
                  emptyOptionsMessage="Nenhum polo."
                  emptySearchMessage="Nenhum polo encontrado."
                />
              </div>
            </SecaoFiltro>

            <SecaoFiltro titulo="Previsão de Custo Boletos" icone={Banknote}>
              <CampoPeriodo valor={rascunho.boletos} onChange={(p) => mudar('boletos', { ...rascunho.boletos, ...p })} competencia={false} />
              <p className="text-xs text-gray-500 dark:text-gray-400">
                O período vale para o cartão &quot;A vencer&quot;; a lista mostra todos os meses.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <Rotulo>Polo</Rotulo>
                  <StringSingleSelectDropdown
                    value={rascunho.boletos.polo}
                    onChange={(polo) => mudar('boletos', { ...rascunho.boletos, polo, centroCusto: '' })}
                    options={polosBoletos}
                    allowEmpty
                    emptyOptionLabel="Todos os polos"
                    placeholder="Todos os polos"
                    searchPlaceholder="Pesquisar polo..."
                    emptyOptionsMessage="Nenhum polo."
                  />
                </div>
                <div>
                  <Rotulo>Centro de custo</Rotulo>
                  <StringSingleSelectDropdown
                    value={rascunho.boletos.centroCusto}
                    onChange={(centroCusto) => mudar('boletos', { ...rascunho.boletos, centroCusto })}
                    options={ccsBoletos}
                    allowEmpty
                    emptyOptionLabel="Todos os centros de custo"
                    placeholder="Todos os centros de custo"
                    searchPlaceholder="Pesquisar centro de custo..."
                    emptyOptionsMessage="Nenhum centro de custo."
                  />
                </div>
              </div>
            </SecaoFiltro>

            <SecaoFiltro titulo="Previsão de Custo em Obra" icone={HardHat}>
              <CampoPeriodo valor={rascunho.obra} onChange={(p) => mudar('obra', { ...rascunho.obra, ...p })} competencia />
              <div>
                <Rotulo>Centro de custo</Rotulo>
                <StringSingleSelectDropdown
                  value={rascunho.obra.centroCusto}
                  onChange={(centroCusto) => mudar('obra', { ...rascunho.obra, centroCusto })}
                  options={ccsObra}
                  allowEmpty
                  emptyOptionLabel="Todos os centros de custo"
                  placeholder="Todos os centros de custo"
                  searchPlaceholder="Pesquisar centro de custo..."
                  emptyOptionsMessage="Nenhum centro de custo."
                />
              </div>
            </SecaoFiltro>
          </div>
        </Modal>
      </MainLayout>
    </ProtectedRoute>
  );
}
