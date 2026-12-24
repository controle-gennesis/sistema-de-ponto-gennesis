'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Landmark,
  Layers,
  LayoutGrid,
  Link2,
  MapPin,
  Pencil,
  Plus,
  Power,
  Search,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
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
import { useRowActionMenu } from '@/hooks/useRowActionMenu';
import { useCadastroCrudPermissions } from '@/hooks/useCadastroCrudPermissions';
import { labeledToSelectOptions } from '@/lib/selectOptionBuilders';
import { formatPersonCpf, personInitials } from '@/lib/personSelectOptions';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import {
  fetchEstrutura,
  type EstruturaOrgao,
  type EstruturaPredio,
  type EstruturaTree,
} from '@/components/gestao-os/estruturaTypes';

/**
 * Estrutura organizacional (req 03): Órgão → Unidade → Prédio. Mora na tela de Estrutura e Ativos, na aba "Estrutura".
 * Setores, locais e ativos continuam sendo cadastrados nas outras abas.
 */

const QUERY_KEY = ['gestao-os-estrutura'];
const ROTA_ESTRUTURA = '/ponto/sistema-gestao-os/estrutura';

const label = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';
const field =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btnCancel =
  'rounded-lg bg-gray-100 px-4 py-2 text-sm text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600';
const btnSubmit = 'rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50';

const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

type Nivel = 'ORGAO' | 'UNIDADE' | 'PREDIO' | 'ANDAR' | 'LOCAL' | 'ATIVO';

/** Prédios, andares, locais e ativos (só para consulta; o cadastro fica nas outras abas). */
type ArvoreLocais = Array<{
  id: string;
  sectors: Array<{
    id: string;
    name: string;
    isActive: boolean;
    places: Array<{
      id: string;
      name: string;
      isActive: boolean;
      assets: Array<{ id: string; name: string; category: string | null; isActive: boolean }>;
    }>;
  }>;
}>;
type Linha = {
  /** `NIVEL:id`, para o menu de ações não confundir ids de níveis diferentes. */
  id: string;
  realId: string;
  nivel: Nivel;
  name: string;
  depth: number;
  /** Tem filhos para abrir/fechar. */
  expansivel?: boolean;
  aberto?: boolean;
  isActive: boolean;
  users: number;
  detalhe: string;
  /** Quantidade de OS (só prédios). */
  os?: number;
  orgaoId?: string;
  orgaoNome?: string;
  unidadeId?: string;
  /** Prédio que ainda não está em nenhuma unidade. */
  semUnidade?: boolean;
};

const NIVEL_LABEL: Record<Nivel, string> = {
  ORGAO: 'Órgão',
  UNIDADE: 'Unidade',
  PREDIO: 'Prédio',
  ANDAR: 'Andar',
  LOCAL: 'Local',
  ATIVO: 'Ativo',
};
/** Quadradinho arredondado atrás do ícone de cada nível. */
export const ICONE_FUNDO: Record<Nivel, string> = {
  ORGAO: 'bg-blue-100 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300',
  UNIDADE: 'bg-amber-100 text-amber-600 dark:bg-amber-900/40 dark:text-amber-300',
  PREDIO: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
  ANDAR: 'bg-violet-100 text-violet-600 dark:bg-violet-900/40 dark:text-violet-300',
  LOCAL: 'bg-sky-100 text-sky-600 dark:bg-sky-900/40 dark:text-sky-300',
  ATIVO: 'bg-teal-100 text-teal-600 dark:bg-teal-900/40 dark:text-teal-300',
};

const NIVEL_BADGE: Record<Nivel, string> = {
  ORGAO: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200',
  UNIDADE: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  PREDIO: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300',
  ANDAR: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-200',
  LOCAL: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-200',
  ATIVO: 'bg-teal-100 text-teal-700 dark:bg-teal-900/40 dark:text-teal-200',
};

const plural = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;

function detalhePredio(p: EstruturaPredio) {
  return plural(p.sectors.length, 'andar', 'andares');
}

/** Abertos por padrão: órgãos e unidades. Prédios para baixo começam fechados. */
const ABERTO_POR_PADRAO: Record<Nivel, boolean> = {
  ORGAO: true,
  UNIDADE: true,
  PREDIO: false,
  ANDAR: false,
  LOCAL: false,
  ATIVO: false,
};

function montarLinhas(
  tree: EstruturaTree | undefined,
  locais: ArvoreLocais | undefined,
  estaAberto: (id: string, nivel: Nivel) => boolean
): Linha[] {
  const out: Linha[] = [];
  const locaisPorPredio = new Map((locais ?? []).map((b) => [b.id, b.sectors]));
  const addPredio = (p: EstruturaPredio, depth: number, extra: Partial<Linha>) => {
    const andares = locaisPorPredio.get(p.id) ?? [];
    const idPredio = `PREDIO:${p.id}`;
    const aberto = andares.length > 0 && estaAberto(idPredio, 'PREDIO');
    out.push({
      id: idPredio,
      realId: p.id,
      nivel: 'PREDIO',
      name: p.name,
      depth,
      isActive: p.isActive,
      users: p.users,
      detalhe: detalhePredio(p),
      os: p.workOrders,
      expansivel: andares.length > 0,
      aberto,
      ...extra,
    });
    if (!aberto) return;
    for (const a of andares) {
      const idAndar = `ANDAR:${a.id}`;
      const abertoAndar = a.places.length > 0 && estaAberto(idAndar, 'ANDAR');
      out.push({
        id: idAndar,
        realId: a.id,
        nivel: 'ANDAR',
        name: a.name,
        depth: depth + 1,
        isActive: a.isActive,
        users: 0,
        detalhe: plural(a.places.length, 'local', 'locais'),
        expansivel: a.places.length > 0,
        aberto: abertoAndar,
      });
      if (!abertoAndar) continue;
      for (const l of a.places) {
        const idLocal = `LOCAL:${l.id}`;
        const abertoLocal = l.assets.length > 0 && estaAberto(idLocal, 'LOCAL');
        out.push({
          id: idLocal,
          realId: l.id,
          nivel: 'LOCAL',
          name: l.name,
          depth: depth + 2,
          isActive: l.isActive,
          users: 0,
          detalhe: plural(l.assets.length, 'ativo', 'ativos'),
          expansivel: l.assets.length > 0,
          aberto: abertoLocal,
        });
        if (!abertoLocal) continue;
        for (const at of l.assets) {
          out.push({
            id: `ATIVO:${at.id}`,
            realId: at.id,
            nivel: 'ATIVO',
            name: at.name,
            depth: depth + 3,
            isActive: at.isActive,
            users: 0,
            detalhe: at.category || '-',
          });
        }
      }
    }
  };
  for (const o of tree?.orgaos ?? []) {
    const idOrgao = `ORGAO:${o.id}`;
    const orgaoAberto = o.unidades.length + o.prediosSemUnidade.length > 0 && estaAberto(idOrgao, 'ORGAO');
    out.push({
      id: idOrgao,
      realId: o.id,
      nivel: 'ORGAO',
      name: o.name,
      depth: 0,
      isActive: o.isActive,
      users: o.users,
      detalhe: plural(o.unidades.length, 'unidade', 'unidades'),
      expansivel: o.unidades.length + o.prediosSemUnidade.length > 0,
      aberto: orgaoAberto,
    });
    if (!orgaoAberto) continue;
    for (const u of o.unidades) {
      const idUnidade = `UNIDADE:${u.id}`;
      const unidadeAberta = u.predios.length > 0 && estaAberto(idUnidade, 'UNIDADE');
      out.push({
        id: idUnidade,
        realId: u.id,
        nivel: 'UNIDADE',
        name: u.name,
        depth: 1,
        isActive: u.isActive,
        users: u.users,
        detalhe: plural(u.predios.length, 'prédio', 'prédios'),
        orgaoId: o.id,
        orgaoNome: o.name,
        expansivel: u.predios.length > 0,
        aberto: unidadeAberta,
      });
      if (!unidadeAberta) continue;
      for (const p of u.predios) addPredio(p, 2, { orgaoId: o.id, unidadeId: u.id });
    }
    for (const p of o.prediosSemUnidade) addPredio(p, 1, { orgaoId: o.id, semUnidade: true });
  }
  for (const p of tree?.prediosSemOrgao ?? []) addPredio(p, 0, { semUnidade: true });
  return out;
}

function opcoesUnidade(orgaos: EstruturaOrgao[], excluirId?: string) {
  return labeledToSelectOptions(
    orgaos.flatMap((o) =>
      o.unidades
        .filter((u) => u.isActive && u.id !== excluirId)
        .map((u) => ({ value: u.id, label: `${o.name} › ${u.name}`, searchText: `${o.name} ${u.name}` }))
    )
  );
}

type Acao =
  | { tipo: 'novoOrgao' }
  | { tipo: 'novaUnidade'; linha: Linha }
  | { tipo: 'novaUnidadeGeral' }
  | { tipo: 'verUsuarios'; linha: Linha }
  | { tipo: 'criarFilho'; linha: Linha; nivel: 'PREDIO' | 'ANDAR' | 'LOCAL' | 'ATIVO' }
  | { tipo: 'renomear'; linha: Linha }
  | { tipo: 'moverUnidade'; linha: Linha }
  | { tipo: 'ligarPredio'; linha: Linha };

export type ModoEstrutura = 'arvore' | 'orgaos' | 'unidades';

export function EstruturaOrganizacionalPanel({ modo = 'arvore' }: { modo?: ModoEstrutura }) {
  const queryClient = useQueryClient();
  const { canEdit } = useCadastroCrudPermissions(ROTA_ESTRUTURA);
  // Prédio, andar, local e ativo são cadastrados com a permissão de Estrutura e Ativos (Locais).
  const { canCreate: podeCriarLocais } = useCadastroCrudPermissions('/ponto/sistema-gestao-os/locais');
  const mostrarAcoes = canEdit || podeCriarLocais;
  const { data: tree, isLoading, error } = useQuery({ queryKey: QUERY_KEY, queryFn: fetchEstrutura, retry: false });
  const [busca, setBusca] = useState('');
  /** Linhas que o usuário abriu/fechou, contra o padrão do nível. */
  const [invertidos, setInvertidos] = useState<Set<string>>(new Set());
  const { data: locais } = useQuery({
    queryKey: ['gestao-os-cadastros', 'locations'],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: ArvoreLocais }>('/gestao-os/cadastros/locations');
      return res.data?.data ?? [];
    },
    enabled: modo === 'arvore',
  });
  const [acao, setAcao] = useState<Acao | null>(null);
  const [texto, setTexto] = useState('');
  const [destino, setDestino] = useState('');
  const [codigo, setCodigo] = useState('');
  const [categoria, setCategoria] = useState('');
  const [busy, setBusy] = useState(false);

  const orgaos = tree?.orgaos ?? [];
  const usuariosLinha = acao?.tipo === 'verUsuarios' ? acao.linha : null;
  const { data: usuarios, isLoading: carregandoUsuarios } = useQuery({
    queryKey: ['gestao-os-estrutura-usuarios', usuariosLinha?.nivel, usuariosLinha?.realId],
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: Array<{ id: string; name: string; cpf: string | null; profilePhotoUrl: string | null }> }>(
        `/gestao-os/estrutura/usuarios/${usuariosLinha!.nivel}/${usuariosLinha!.realId}`
      );
      return res.data?.data ?? [];
    },
    enabled: usuariosLinha !== null,
  });
  const buscando = busca.trim() !== '';
  const todas = useMemo(
    () =>
      montarLinhas(tree, modo === 'arvore' ? locais : undefined, (id, nivel) =>
        buscando ? true : ABERTO_POR_PADRAO[nivel] !== invertidos.has(id)
      ),
    [tree, locais, modo, invertidos, buscando]
  );
  const alternar = (id: string) =>
    setInvertidos((atual) => {
      const novo = new Set(atual);
      if (!novo.delete(id)) novo.add(id);
      return novo;
    });
  const linhas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const base =
      modo === 'orgaos'
        ? todas.filter((l) => l.nivel === 'ORGAO')
        : modo === 'unidades'
          ? todas.filter((l) => l.nivel === 'UNIDADE').map((l) => ({ ...l, depth: 0 as const }))
          : todas;
    return termo ? base.filter((l) => `${l.name} ${l.orgaoNome ?? ''}`.toLowerCase().includes(termo)) : base;
  }, [todas, busca, modo]);
  const { rowActionMenu, rowForActionMenu, toggleRowActionMenu, closeRowActionMenu, isRowMenuOpen } =
    useRowActionMenu(linhas);

  const executar = async (fn: () => Promise<unknown>, ok: string, aoTerminar?: () => void) => {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      aoTerminar?.();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível salvar'));
    } finally {
      setBusy(false);
    }
  };

  const abrir = (a: Acao) => {
    setTexto(a.tipo === 'renomear' ? a.linha.name : '');
    setDestino('');
    setCodigo('');
    setCategoria('');
    setAcao(a);
  };
  const fechar = () => setAcao(null);

  const salvar = () => {
    if (!acao) return;
    if (acao.tipo === 'novoOrgao') {
      void executar(() => api.post('/gestao-os/estrutura/orgaos', { name: texto.trim() }), 'Órgão criado', fechar);
    } else if (acao.tipo === 'criarFilho') {
      const { linha, nivel } = acao;
      const nome = texto.trim();
      const cod = codigo.trim() || null;
      const fn = async () => {
        if (nivel === 'PREDIO') {
          const res = await api.post('/gestao-os/cadastros/buildings', { name: nome, code: cod });
          const novoId = res.data?.data?.id as string | undefined;
          // O prédio nasce dentro da unidade em que foi criado.
          if (novoId) await api.patch(`/gestao-os/estrutura/predios/${novoId}`, { unidadeId: linha.realId });
        } else if (nivel === 'ANDAR') {
          await api.post('/gestao-os/cadastros/sectors', { buildingId: linha.realId, name: nome, code: cod });
        } else if (nivel === 'LOCAL') {
          await api.post('/gestao-os/cadastros/places', { sectorId: linha.realId, name: nome, code: cod });
        } else {
          await api.post('/gestao-os/cadastros/assets', { placeId: linha.realId, name: nome, code: cod, category: categoria.trim() || null });
        }
      };
      void executar(fn, `${NIVEL_LABEL[nivel]} cadastrado`, () => {
        void queryClient.invalidateQueries({ queryKey: ['gestao-os-cadastros', 'locations'] });
        void queryClient.invalidateQueries({ queryKey: ['gestao-os-locations'] });
        // Abre o pai para o item novo aparecer.
        setInvertidos((atual) => {
          const novo = new Set(atual);
          const fechadoPorPadrao = !ABERTO_POR_PADRAO[linha.nivel];
          if (fechadoPorPadrao) novo.add(linha.id);
          else novo.delete(linha.id);
          return novo;
        });
        fechar();
      });
    } else if (acao.tipo === 'novaUnidadeGeral') {
      void executar(
        () => api.post('/gestao-os/estrutura/unidades', { orgaoId: destino, name: texto.trim() }),
        'Unidade criada',
        fechar
      );
    } else if (acao.tipo === 'novaUnidade') {
      void executar(
        () => api.post('/gestao-os/estrutura/unidades', { orgaoId: acao.linha.realId, name: texto.trim() }),
        'Unidade criada',
        fechar
      );
    } else if (acao.tipo === 'renomear') {
      const rota = acao.linha.nivel === 'ORGAO' ? 'orgaos' : 'unidades';
      void executar(
        () => api.patch(`/gestao-os/estrutura/${rota}/${acao.linha.realId}`, { name: texto.trim() }),
        acao.linha.nivel === 'ORGAO' ? 'Órgão renomeado' : 'Unidade renomeada',
        fechar
      );
    } else if (acao.tipo === 'moverUnidade') {
      void executar(
        () => api.patch(`/gestao-os/estrutura/unidades/${acao.linha.realId}`, { orgaoId: destino }),
        'Unidade movida (os prédios foram junto)',
        fechar
      );
    } else if (acao.tipo === 'ligarPredio') {
      void executar(
        () =>
          api.patch(`/gestao-os/estrutura/predios/${acao.linha.realId}`, {
            unidadeId: destino === '-' ? null : destino,
          }),
        'Prédio movido',
        fechar
      );
    }
  };

  const alternarSituacao = (l: Linha) => {
    const rota = l.nivel === 'ORGAO' ? 'orgaos' : 'unidades';
    const nome = l.nivel === 'ORGAO' ? 'Órgão' : 'Unidade';
    void executar(
      () => api.patch(`/gestao-os/estrutura/${rota}/${l.realId}`, { isActive: !l.isActive }),
      l.isActive ? `${nome} inativado` : `${nome} reativado`
    );
  };

  const linhaDoMenu = rowForActionMenu as Linha | null;
  const itensDoMenu = (l: Linha) => {
    const criar = (nivel: 'PREDIO' | 'ANDAR' | 'LOCAL' | 'ATIVO', rotulo: string) => ({
      label: rotulo,
      icon: <Plus className="h-4 w-4" />,
      onClick: () => abrir({ tipo: 'criarFilho', linha: l, nivel }),
    });
    const alternar = {
      label: l.isActive ? 'Inativar' : 'Reativar',
      icon: <Power className="h-4 w-4" />,
      tone: l.isActive ? ('danger' as const) : ('success' as const),
      onClick: () => alternarSituacao(l),
    };
    const renomear = { label: 'Renomear', icon: <Pencil className="h-4 w-4" />, onClick: () => abrir({ tipo: 'renomear', linha: l }) };
    if (l.nivel === 'ORGAO') {
      return canEdit
        ? [
            { label: 'Adicionar Unidade', icon: <Plus className="h-4 w-4" />, onClick: () => abrir({ tipo: 'novaUnidade', linha: l }) },
            renomear,
            alternar,
          ]
        : [];
    }
    if (l.nivel === 'UNIDADE') {
      return [
        ...(podeCriarLocais && canEdit ? [criar('PREDIO', 'Adicionar Prédio')] : []),
        ...(canEdit
          ? [
              renomear,
              { label: 'Mover para outro Órgão', icon: <Link2 className="h-4 w-4" />, onClick: () => abrir({ tipo: 'moverUnidade', linha: l }) },
              alternar,
            ]
          : []),
      ];
    }
    if (l.nivel === 'PREDIO') {
      return [
        ...(podeCriarLocais ? [criar('ANDAR', 'Adicionar Andar')] : []),
        ...(canEdit
          ? [
              {
                label: l.semUnidade ? 'Ligar à Unidade' : 'Mudar de Unidade',
                icon: <Link2 className="h-4 w-4" />,
                onClick: () => abrir({ tipo: 'ligarPredio', linha: l }),
              },
            ]
          : []),
      ];
    }
    if (l.nivel === 'ANDAR') return podeCriarLocais ? [criar('LOCAL', 'Adicionar Local')] : [];
    if (l.nivel === 'LOCAL') return podeCriarLocais ? [criar('ATIVO', 'Adicionar Ativo')] : [];
    return [];
  };

  const tituloModal =
    acao?.tipo === 'novoOrgao'
      ? 'Novo Órgão'
      : acao?.tipo === 'verUsuarios'
        ? `Usuários com acesso a ${acao.linha.name}`
      : acao?.tipo === 'criarFilho'
        ? `Novo ${NIVEL_LABEL[acao.nivel]} em ${acao.linha.name}`
      : acao?.tipo === 'novaUnidadeGeral'
        ? 'Nova Unidade'
        : acao?.tipo === 'novaUnidade'
        ? `Nova Unidade em ${acao.linha.name}`
        : acao?.tipo === 'renomear'
          ? `Renomear ${NIVEL_LABEL[acao.linha.nivel]}`
          : acao?.tipo === 'moverUnidade'
            ? `Mover ${acao.linha.name}`
            : acao?.tipo === 'ligarPredio'
              ? `Unidade de ${acao.linha.name}`
              : '';
  const pedeOrgao = acao?.tipo === 'novaUnidadeGeral';
  const pedeTexto = acao?.tipo === 'novoOrgao' || acao?.tipo === 'novaUnidade' || acao?.tipo === 'renomear' || acao?.tipo === 'criarFilho' || pedeOrgao;
  const podeSalvar = pedeTexto ? texto.trim().length >= 2 && (!pedeOrgao || destino !== '') : destino !== '';

  const opcoesModal = useMemo(() => {
    if (acao?.tipo === 'novaUnidadeGeral') {
      return labeledToSelectOptions(orgaos.filter((o) => o.isActive).map((o) => ({ value: o.id, label: o.name })));
    }
    if (acao?.tipo === 'moverUnidade') {
      return labeledToSelectOptions(
        orgaos.filter((o) => o.isActive && o.id !== acao.linha.orgaoId).map((o) => ({ value: o.id, label: o.name }))
      );
    }
    if (acao?.tipo === 'ligarPredio') {
      const base = opcoesUnidade(orgaos, acao.linha.unidadeId);
      return acao.linha.unidadeId ? [...base, { value: '-', label: '(Tirar da unidade)', searchText: 'tirar sem unidade' }] : base;
    }
    return [];
  }, [acao, orgaos]);

  return (
    <>
      <Card className={cadastroListClasses.card}>
        <CardHeader className={cadastroListClasses.cardHeader}>
          <div className={cadastroListClasses.cardHeaderRow}>
            <div className={cadastroListClasses.cardHeaderIconRow}>
              <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
                <FolderTree className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                  {modo === 'orgaos' ? 'Órgãos' : modo === 'unidades' ? 'Unidades' : 'Estrutura Organizacional'}
                </h3>
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {error
                    ? 'Erro ao carregar.'
                    : modo === 'unidades'
                      ? plural(linhas.length, 'unidade', 'unidades')
                      : modo === 'orgaos'
                        ? `${orgaos.length} ${orgaos.length === 1 ? 'órgão' : 'órgãos'}`
                        : `${orgaos.length} ${orgaos.length === 1 ? 'órgão' : 'órgãos'} · a abrangência dos usuários é definida sobre esta árvore`}
                </p>
              </div>
            </div>
            <div className="flex flex-shrink-0 flex-wrap items-center gap-2 sm:justify-end">
              <div className="relative min-w-0 w-full flex-1 basis-full sm:w-[280px] sm:min-w-[240px] sm:flex-none sm:basis-auto">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-gray-500" />
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Pesquisar..."
                  className="h-10 w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                />
                {busca ? (
                  <button
                    type="button"
                    onClick={() => setBusca('')}
                    aria-label="Limpar busca"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              {canEdit ? (
                <button
                  type="button"
                  onClick={() => abrir(modo === 'unidades' ? { tipo: 'novaUnidadeGeral' } : { tipo: 'novoOrgao' })}
                  className="flex h-10 items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  <span>{modo === 'unidades' ? 'Nova Unidade' : 'Novo Órgão'}</span>
                </button>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className={cadastroListClasses.cardContent}>
          {isLoading ? (
            <CadastroListLoading message="Carregando estrutura..." />
          ) : error ? (
            <p className="px-2 py-6 text-center text-sm text-red-600">{errMsg(error, 'Não foi possível carregar a estrutura.')}</p>
          ) : linhas.length === 0 ? (
            <CadastroListEmpty
              icon={FolderTree}
              title={modo === 'unidades' ? 'Nenhuma unidade cadastrada' : 'Nenhum órgão cadastrado'}
              hint={busca.trim() ? 'Tente ajustar a busca' : modo === 'unidades' ? 'Use “Nova Unidade” para cadastrar' : 'Use “Novo Órgão” para começar a estrutura'}
            />
          ) : (
            <>
              <CadastroListSummary
                startItem={1}
                endItem={linhas.length}
                total={linhas.length}
                itemLabel="registro"
                itemLabelPlural="registros"
              />
              <div className="table-scroll">
                <table className={cadastroListClasses.table}>
                  <thead className="border-b border-gray-200 dark:border-gray-700">
                    <tr>
                      {modo !== 'arvore' ? (
                        <th scope="col" className={`${cadastroListClasses.th} w-14 whitespace-nowrap !px-2 sm:!px-3`}>
                          ID
                        </th>
                      ) : null}
                      <th scope="col" className={cadastroListClasses.th}>Nome</th>
                      {modo === 'arvore' ? <th scope="col" className={cadastroListClasses.thCenter}>Nível</th> : null}
                      {modo === 'unidades' ? <th scope="col" className={cadastroListClasses.thCenter}>Órgão</th> : null}
                      <th scope="col" className={cadastroListClasses.thCenter}>Conteúdo</th>
                      {modo === 'arvore' ? <th scope="col" className={cadastroListClasses.thCenter}>OS</th> : null}
                      <th scope="col" className={cadastroListClasses.thCenter}>Usuários</th>
                      <th scope="col" className={cadastroListClasses.thCenter}>Situação</th>
                      {mostrarAcoes ? <th scope="col" className={cadastroListClasses.thRight}>Ação</th> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                    {linhas.map((l, indice) => (
                      <tr key={l.id} className={`${listTableRowClasses.tr} ${l.isActive ? '' : 'opacity-60'}`}>
                        {modo !== 'arvore' ? (
                          <td className={`${cadastroListClasses.tdMono} w-14 !px-2 sm:!px-3`}>
                            {formatCadastroListId(null, indice + 1)}
                          </td>
                        ) : null}
                        <td className="px-3 py-4 sm:px-6">
                          <div className="flex items-center gap-2" style={{ paddingLeft: `${l.depth * 1.75}rem` }}>
                            {modo === 'arvore' ? (
                              l.expansivel && !buscando ? (
                                <button
                                  type="button"
                                  onClick={() => alternar(l.id)}
                                  aria-label={l.aberto ? 'Recolher' : 'Expandir'}
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
                                >
                                  {l.aberto ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                                </button>
                              ) : (
                                <span className="inline-block h-5 w-5 shrink-0" />
                              )
                            ) : null}
                            <span
                              className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${ICONE_FUNDO[l.nivel]}`}
                            >
                              {l.nivel === 'ORGAO' ? (
                                <Landmark className="h-4 w-4" />
                              ) : l.nivel === 'UNIDADE' ? (
                                <Layers className="h-4 w-4" />
                              ) : l.nivel === 'ANDAR' ? (
                                <LayoutGrid className="h-4 w-4" />
                              ) : l.nivel === 'LOCAL' ? (
                                <MapPin className="h-4 w-4" />
                              ) : l.nivel === 'ATIVO' ? (
                                <Wrench className="h-4 w-4" />
                              ) : (
                                <Building2 className="h-4 w-4" />
                              )}
                            </span>
                            <span
                              className={`text-sm text-gray-900 dark:text-gray-100 ${l.nivel === 'ORGAO' ? 'font-semibold' : l.nivel === 'ATIVO' || l.nivel === 'LOCAL' || l.nivel === 'ANDAR' ? 'font-normal' : 'font-medium'}`}
                            >
                              {l.name}
                            </span>
                            {l.semUnidade ? (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                                Sem unidade
                              </span>
                            ) : null}
                          </div>
                        </td>
                        {modo === 'arvore' ? (
                          <td className={cadastroListClasses.tdCenter}>
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${NIVEL_BADGE[l.nivel]}`}>
                              {NIVEL_LABEL[l.nivel]}
                            </span>
                          </td>
                        ) : null}
                        {modo === 'unidades' ? <td className={cadastroListClasses.tdCenter}>{l.orgaoNome ?? '-'}</td> : null}
                        <td className={cadastroListClasses.tdCenter}>{l.detalhe}</td>
                        {modo === 'arvore' ? (
                          <td className={cadastroListClasses.tdCenter}>{l.os != null ? l.os : '-'}</td>
                        ) : null}
                        <td className={cadastroListClasses.tdCenter}>
                          {l.users ? (
                            <button
                              type="button"
                              onClick={() => abrir({ tipo: 'verUsuarios', linha: l })}
                              title="Ver quem tem acesso"
                              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30"
                            >
                              <Users className="h-4 w-4" />
                              {l.users}
                            </button>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className={cadastroListClasses.tdCenter}>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                              l.isActive
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
                            }`}
                          >
                            {l.isActive ? <CheckCircle2 className="h-3 w-3" /> : null}
                            {l.isActive ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        {mostrarAcoes && itensDoMenu(l).length > 0 ? (
                          <RowActionMenuCell
                            isOpen={isRowMenuOpen(l.id)}
                            onToggle={(e) => toggleRowActionMenu(l.id, e.currentTarget as HTMLButtonElement)}
                          />
                        ) : mostrarAcoes ? (
                          <td />
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rowActionMenu && linhaDoMenu ? (
                <RowActionMenuPortal
                  menu={rowActionMenu}
                  onClose={closeRowActionMenu}
                  hideDefaultActions
                  extraItems={itensDoMenu(linhaDoMenu)}
                />
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Modal
        isOpen={acao !== null}
        onClose={fechar}
        title={tituloModal}
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={fechar} className={btnCancel}>
              {acao?.tipo === 'verUsuarios' ? 'Fechar' : 'Cancelar'}
            </button>
            {acao?.tipo === 'verUsuarios' ? null : (
              <button type="button" onClick={salvar} disabled={busy || !podeSalvar} className={btnSubmit}>
                {busy ? 'Salvando...' : 'Salvar'}
              </button>
            )}
          </div>
        }
      >
        {acao?.tipo === 'verUsuarios' ? (
          carregandoUsuarios ? (
            <p className="py-4 text-center text-sm text-gray-500">Carregando...</p>
          ) : (usuarios ?? []).length === 0 ? (
            <p className="py-4 text-center text-sm text-gray-500">Nenhum usuário encontrado.</p>
          ) : (
            <ul className="divide-y divide-gray-200 dark:divide-gray-700">
              {(usuarios ?? []).map((u) => {
                const foto = resolveApiMediaUrl(u.profilePhotoUrl ?? null);
                return (
                  <li key={u.id} className="flex items-center gap-3 py-3">
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-200 text-xs font-semibold text-gray-600 dark:bg-gray-700 dark:text-gray-200">
                      {foto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={foto} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                      ) : (
                        personInitials(u.name)
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{u.name}</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">{formatPersonCpf(u.cpf) || '-'}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : null}
        {pedeOrgao ? (
          <div className="mb-4">
            <label className={label}>Órgão *</label>
            <StringSingleSelectDropdown
              value={destino}
              onChange={setDestino}
              options={opcoesModal}
              placeholder="Selecione o órgão"
              allowEmpty={false}
            />
          </div>
        ) : null}
        {pedeTexto ? (
          <div>
            <label className={label}>Nome *</label>
            <input
              className={field}
              value={texto}
              autoFocus
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && podeSalvar && !busy && salvar()}
              placeholder={
                acao?.tipo === 'novoOrgao'
                  ? 'Digite o nome do órgão'
                  : acao?.tipo === 'novaUnidade'
                    ? 'Digite o nome da unidade'
                    : acao?.tipo === 'criarFilho'
                      ? `Digite o nome do ${NIVEL_LABEL[acao.nivel].toLowerCase()}`
                      : 'Digite o novo nome'
              }
            />
          </div>
        ) : acao?.tipo === 'verUsuarios' ? null : (
          <div>
            <label className={label}>{acao?.tipo === 'moverUnidade' ? 'Novo órgão *' : 'Unidade *'}</label>
            <StringSingleSelectDropdown
              value={destino}
              onChange={setDestino}
              options={opcoesModal}
              placeholder={acao?.tipo === 'moverUnidade' ? 'Selecione o órgão' : 'Selecione a unidade'}
              allowEmpty={false}
            />
          </div>
        )}
        {acao?.tipo === 'criarFilho' ? (
          <div className="mt-4 space-y-4">
            <div>
              <label className={label}>Código</label>
              <input className={field} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Opcional" />
            </div>
            {acao.nivel === 'ATIVO' ? (
              <div>
                <label className={label}>Categoria</label>
                <input className={field} value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Ex.: Elétrica" />
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </>
  );
}

/** Unidade de cada prédio ("Órgão › Unidade"), para a coluna da aba Prédios. */
export function unidadesPorPredio(tree: EstruturaTree | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const o of tree?.orgaos ?? []) {
    for (const u of o.unidades) for (const p of u.predios) map.set(p.id, `${o.name} › ${u.name}`);
    for (const p of o.prediosSemUnidade) map.set(p.id, o.name);
  }
  return map;
}

/** Janela rápida para ligar um prédio a uma unidade, sem sair da aba Prédios. */
export function LigarPredioUnidadeModal({
  predio,
  onClose,
}: {
  predio: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: tree } = useQuery({ queryKey: QUERY_KEY, queryFn: fetchEstrutura, retry: false, enabled: predio !== null });
  const [destino, setDestino] = useState('');
  const [busy, setBusy] = useState(false);
  const atual = predio ? unidadesPorPredio(tree).get(predio.id) : undefined;
  const opcoes = useMemo(() => {
    const base = opcoesUnidade(tree?.orgaos ?? []);
    return atual ? [...base, { value: '-', label: '(Tirar da unidade)', searchText: 'tirar sem unidade' }] : base;
  }, [tree, atual]);

  const fechar = () => {
    setDestino('');
    onClose();
  };
  const salvar = async () => {
    if (!predio || !destino) return;
    setBusy(true);
    try {
      await api.patch(`/gestao-os/estrutura/predios/${predio.id}`, { unidadeId: destino === '-' ? null : destino });
      toast.success('Prédio movido');
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      fechar();
    } catch (e) {
      toast.error(errMsg(e, 'Não foi possível salvar'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={predio !== null}
      onClose={fechar}
      title={predio ? `Unidade de ${predio.name}` : ''}
      size="md"
      footer={
        <div className="flex justify-end gap-3">
          <button type="button" onClick={fechar} className={btnCancel}>
            Cancelar
          </button>
          <button type="button" onClick={() => void salvar()} disabled={busy || !destino} className={btnSubmit}>
            {busy ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      }
    >
      <div>
        <label className={label}>Unidade *</label>
        <StringSingleSelectDropdown
          value={destino}
          onChange={setDestino}
          options={opcoes}
          placeholder={atual ? `Atual: ${atual}` : 'Selecione a unidade'}
          allowEmpty={false}
        />
      </div>
    </Modal>
  );
}
