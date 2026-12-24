import { PERMISSION_MODULES } from '@sistema-ponto/permission-modules';

export const APP_TITLE = 'Gennesis Conecta';

/** Rotas que não estão em PERMISSION_MODULES ou usam href diferente no menu. */
const EXTRA_PAGE_TITLES: Record<
  string,
  { title: string; category?: string; href?: string; parent?: { label: string; href: string } }
> = {
  '/ponto/home': { title: 'Início' },
  '/ponto/central-de-atendimentos': { title: 'Central de Atendimentos' },
  '/ponto/conversas-whatsapp': { title: 'Central de Atendimentos' },
  '/ponto/agenda': { title: 'Agenda', category: 'Principal' },
  '/ponto/cronogramas': { title: 'Cronogramas', category: 'Engenharia', href: '/ponto/cronogramas' },
  '/ponto/diario-obra': { title: 'Diários de Obra', category: 'Engenharia', href: '/ponto/diario-obra' },
  '/ponto/orcamentos': { title: 'Orçamentos', category: 'Engenharia', href: '/ponto/orcamentos' },
  '/ponto/relatorios-fotograficos': {
    title: 'Relatórios Fotográficos',
    category: 'Engenharia',
    href: '/ponto/relatorios-fotograficos',
  },
  '/ponto/controle-boletos/dashboard': {
    title: 'Dashboard Boletos',
    category: 'Suprimentos',
    parent: { label: 'Controle de Boletos', href: '/ponto/controle-boletos' },
    href: '/ponto/controle-boletos/dashboard',
  },
  '/ponto/aprovacoes': { title: 'Aprovações', category: 'Principal' },
  '/ponto/avaliacoes-sistema': { title: 'Avaliações do Sistema', category: 'Principal' },
  '/ponto/solicitacoes-gerais': { title: 'Solicitações Internas', category: 'Principal' },
  '/ponto/gerenciar-solicitacoes-gerais': {
    title: 'Gerenciar Solicitações',
    category: 'Departamento Pessoal',
  },
  '/ponto/conversas': { title: 'Chat', category: 'Principal' },
  '/ponto/fluig-chamadas': { title: 'Chamadas ao Fluig', category: 'Principal' },
  '/ponto/totvs-chamadas': { title: 'Chamadas ao TOTVS', category: 'Principal' },
  '/ponto/gestao-solicitacoes': { title: 'Gestão de Solicitações', category: 'Principal' },
  '/ponto/regioes-postos-combustivel': {
    title: 'Postos de Combustível',
    category: 'Cadastros',
  },
  '/ponto/locais-estoque': { title: 'Locais de Estoque', category: 'Cadastros' },
  '/ponto/veiculos': { title: 'Veículos', category: 'Cadastros' },
  '/ponto/formularios': { title: 'Formulários', category: 'Cadastros' },
  '/ponto/metricas/relatorios-contrato': { title: 'Relatórios de Contrato', category: 'Cadastros' },
  '/ponto/metricas/pagamentos-ocs': { title: 'Pagamentos de OCs', category: 'Controladoria' },
  '/ponto/metricas/previa-folha': { title: 'Folha de Pagamento', category: 'Controladoria' },
  '/ponto/metricas/relatorios-mensais': { title: 'Relatórios mensais', category: 'Controladoria' },
  '/ponto/metricas/controle-gennesis': { title: 'Controladoria Gennesis', category: 'Controladoria' },
  '/ponto/metricas/analise-abastecimento': { title: 'Registro de Abastecimento', category: 'Controladoria' },
  '/ponto/metricas/agenda-pagamentos': { title: 'Agenda de Pagamentos', category: 'Controladoria' },
  '/ponto/metricas/previsao-custo-obra': { title: 'Previsão de Custo em Obra', category: 'Controladoria' },
  '/ponto/metricas/previsao-custo-boletos': { title: 'Previsão de Custo em Boletos', category: 'Controladoria' },
  '/ponto/seguranca-do-trabalho': {
    title: 'Segurança do Trabalho',
    category: 'Departamento Pessoal',
  },
  '/ponto/solicitacoes-fluig': {
    title: 'Solicitações - Fluig',
    category: 'Departamento Pessoal',
  },
  '/ponto/juridico/solicitacoes-fluig': {
    title: 'Solicitações - Fluig',
    category: 'Jurídico',
  },
  '/ponto/meus-chamados/relatorios': {
    title: 'Relatórios da Localidade',
    category: 'Principal',
  },
  '/ponto/configuracoes-ponto': {
    title: 'Configurações do Ponto',
    category: 'Departamento Pessoal',
  },
  '/ponto/auditoria': {
    title: 'Auditoria',
    category: 'Controle',
    href: '/ponto/auditoria',
  },
  '/ponto/sistema-gestao-os/demonstrativo': {
    title: 'Acompanhamento',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/demonstrativo',
  },
  '/ponto/sistema-gestao-os/integracao-bi': {
    title: 'Integração com BI',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/integracao-bi',
  },
  '/ponto/sistema-gestao-os/orcamentos': {
    title: 'Orçamentos de OS',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/orcamentos',
  },
  '/ponto/sistema-gestao-os/painel': {
    title: 'Relatórios e Análises',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/painel',
  },
  '/ponto/sistema-gestao-os/relatorios': {
    title: 'Relatórios e Análises',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/relatorios',
  },
  '/ponto/sistema-gestao-os/previsoes': {
    title: 'Relatórios e Análises',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/previsoes',
  },
  '/ponto/sistema-gestao-os/acervo': {
    title: 'Relatórios e Análises',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/acervo',
  },
  '/ponto/sistema-gestao-os/referencias': {
    title: 'Bases de Preço',
    category: 'Engenharia',
    href: '/ponto/sistema-gestao-os/referencias',
  },
  '/ponto/perfis-acesso': {
    title: 'Perfis de Acesso',
    category: 'Departamento Pessoal',
    href: '/ponto/perfis-acesso',
  },
  '/ponto/acessos-por-pagina': {
    title: 'Acessos por página',
    category: 'Principal',
  },
  '/auth/login': { title: 'Login' },
};

const SUB_PATH_TITLES: Record<string, string> = {
  andamento: 'Andamento',
  'cronograma-mensal': 'Cronograma Mensal',
  cronogramas: 'Cronogramas',
  orcamentos: 'Orçamentos',
  'historico-os': 'Histórico OS',
  faturamento: 'Faturamento',
  relatorios: 'Relatórios Fotográficos',
  'acompanhamento-mensal': 'Relatório Mensal',
  reunioes: 'Reuniões de Contrato',
  orcamento: 'Orçamentos',
  analises: 'Análises de Abastecimento',
};

const MODULES_BY_HREF_LENGTH = [...PERMISSION_MODULES].sort(
  (a, b) => b.href.length - a.href.length,
);

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/$/, '');
  return trimmed || '/';
}

function humanizeSegment(segment: string): string {
  const lowercaseParticles = new Set(['de', 'da', 'do', 'dos', 'das', 'e']);
  return segment
    .replace(/[-_]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((part, index) => {
      const lower = part.toLowerCase();
      if (index > 0 && lowercaseParticles.has(lower)) return lower;
      if (!lower) return part;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/** IDs opacos na URL (UUID, CUID, etc.) — não viram subtítulo legível. */
function looksLikeOpaqueId(segment: string): boolean {
  if (/^[0-9a-f-]{8,}$/i.test(segment)) return true;
  if (/^[a-z0-9]{20,}$/i.test(segment)) return true;
  return false;
}

/** Decodifica segmentos dinâmicos da URL (ex.: `Paulo%20anania` → `Paulo anania`). */
function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment.replace(/\+/g, ' '));
  } catch {
    return segment;
  }
}

/** Rótulo do breadcrumb — Aprovadores Fluig não exibe o sufixo interno «(legado)». */
function breadcrumbModuleLabel(module: { name: string; href: string }): string {
  if (module.href === '/ponto/fluig/aprovadores') return 'Aprovadores';
  if (module.href === '/ponto/empreiteiros') return 'Empreitas';
  if (module.href === '/ponto/juridico/processos') return 'Processos';
  return module.name;
}

export type BreadcrumbBadgeMenuItem = {
  label: string;
  href: string;
  current?: boolean;
  congelada?: boolean;
};

export type BreadcrumbItem = {
  label: string;
  /** Se definido, o crumb é clicável (exceto o último). */
  href?: string;
  /** Alternativa ao `href` para páginas que trocam de seção por estado (sem mudar a URL). */
  onClick?: () => void;
  /** Badge opcional ao lado do rótulo (ex.: revisão R01). */
  badge?: string;
  /** Menu do badge (trocar entre revisões). */
  badgeMenu?: BreadcrumbBadgeMenuItem[];
  /** Aceita itens arrastados e soltos em cima do crumb (Drive: soltar na pasta de cima). */
  onDropItems?: (items: Array<{ type: 'folder' | 'file'; id: string }>) => void;
  /** Botão de ação ao lado do crumb (ex.: gerenciar acesso à pasta no Drive). */
  action?: { label: string; icon: 'share'; onClick: () => void };
};

/** Resolve o nome da página a partir da rota (ex.: `/ponto/kanban` → `Tasks`). */
export function resolvePageTitle(pathname: string): string | null {
  const crumbs = resolveBreadcrumbs(pathname);
  if (crumbs.length === 0) return null;
  return crumbs[crumbs.length - 1]?.label ?? null;
}

/**
 * Breadcrumb da rota: categoria/módulo (muted) > página atual (destaque).
 * Ex.: `/ponto/aprovacoes` → Principal > Aprovações
 */
/** Páginas dos atalhos do rodapé da barra lateral: o breadcrumb não mostra "Principal" antes delas. */
const SHORTCUT_PAGES = ['/ponto/conversas', '/ponto/kanban', '/ponto/agenda', '/ponto/flow', '/ponto/drive', '/ponto/aprovacoes'];

export function resolveBreadcrumbs(pathname: string): BreadcrumbItem[] {
  const crumbs = resolveBreadcrumbsBase(pathname);
  const path = normalizePath(pathname);
  const isShortcut = SHORTCUT_PAGES.some((base) => path === base || path.startsWith(`${base}/`));
  return isShortcut && crumbs[0]?.label === 'Principal' ? crumbs.slice(1) : crumbs;
}

function resolveBreadcrumbsBase(pathname: string): BreadcrumbItem[] {
  const path = normalizePath(pathname);

  const extra = EXTRA_PAGE_TITLES[path];
  if (extra) {
    if (extra.category) {
      return [
        { label: extra.category },
        ...(extra.parent ? [{ label: extra.parent.label, href: extra.parent.href }] : []),
        { label: extra.title, href: extra.href ?? path },
      ];
    }
    return [{ label: extra.title, href: path }];
  }

  // Rotas aninhadas de páginas extras (ex.: /ponto/cronogramas/:contrato/:orcamento).
  // Sem isso o fallback cai em ID opaco e o breadcrumb some («Gennesis»).
  const extraNested = Object.entries(EXTRA_PAGE_TITLES)
    .sort((a, b) => b[0].length - a[0].length)
    .find(([basePath]) => path.startsWith(`${basePath}/`));
  if (extraNested) {
    const [basePath, meta] = extraNested;
    const href = meta.href ?? basePath;
    // Detalhe de cronograma: crumb no singular (lista continua «Cronogramas»).
    const title = basePath === '/ponto/cronogramas' ? 'Cronograma' : meta.title;
    if (meta.category) {
      return [{ label: meta.category }, { label: title, href }];
    }
    return [{ label: title, href }];
  }

  for (const module of MODULES_BY_HREF_LENGTH) {
    const moduleLabel = breadcrumbModuleLabel(module);
    if (path === module.href) {
      if (module.category && module.category !== moduleLabel) {
        return [
          { label: module.category },
          { label: moduleLabel, href: module.href },
        ];
      }
      return [{ label: moduleLabel, href: module.href }];
    }

    // `/ponto` é a página "Registros de Ponto" — não pode ser pai de todo o menu.
    if (module.href === '/ponto') continue;

    if (path.startsWith(`${module.href}/`)) {
      const suffix = path.slice(module.href.length + 1);
      const segments = suffix.split('/').filter(Boolean);

      const crumbs: BreadcrumbItem[] = [];
      if (module.category && module.category !== moduleLabel) {
        crumbs.push({ label: module.category });
      }
      crumbs.push({ label: moduleLabel, href: module.href });

      // Percorre segmentos conhecidos (pula ids opacos) — ex.: .../orcamento/:id → Orçamentos.
      let built = module.href;
      for (let i = 0; i < segments.length; i++) {
        const raw = segments[i]!;
        const segment = decodePathSegment(raw);
        built += `/${raw}`;
        // Diário de Obra dentro do contrato (.../obras/:obra/diario/AAAA-MM-DD): mostra «dd/mm/aaaa»
        // enquanto a página ainda não publicou o nome da obra, em vez de «Obras › Diario».
        if (module.href === '/ponto/contratos') {
          if (segment === 'obras') {
            // Não existe lista de obras fora do contrato: o crumb abre a aba Obras do contrato.
            crumbs.push({ label: 'Obras', href: `/ponto/contratos/${segments[0]}?tab=obras` });
            continue;
          }
          if (segment === 'diario' && /^\d{4}-\d{2}-\d{2}$/.test(segments[i + 1] ?? '')) {
            // «diario» não é uma página: o crumb leva para a aba Diários de Obra da própria obra.
            crumbs.push({ label: 'Diários de Obra', href: built.replace(/\/diario$/, '') });
            continue;
          }
          if (/^\d{4}-\d{2}-\d{2}$/.test(segment) && decodePathSegment(segments[i - 1] ?? '') === 'diario') {
            const [y, m, d] = segment.split('-');
            crumbs.push({ label: `${d}/${m}/${y}`, href: built });
            continue;
          }
        }
        if (looksLikeOpaqueId(segment)) continue;
        const subTitle =
          segment === 'analises' && module.href === '/ponto/fds-aprovadas'
            ? 'Análises'
            : (SUB_PATH_TITLES[segment] ?? humanizeSegment(segment));
        crumbs.push({ label: subTitle, href: built });
      }

      return crumbs;
    }
  }

  // Fallback: humaniza o último segmento da URL
  const parts = path.split('/').filter(Boolean);
  const last = parts[parts.length - 1];
  if (!last || looksLikeOpaqueId(last)) return [];
  return [{ label: humanizeSegment(decodePathSegment(last)), href: path }];
}

/** Categoria/módulo do menu (ícone do rail), não o nome da página. */
export function resolveModuleCategory(pathname: string): string | null {
  const path = normalizePath(pathname);

  const extra = EXTRA_PAGE_TITLES[path];
  if (extra?.category) return extra.category;
  if (path === '/ponto/home') return 'Principal';

  for (const module of MODULES_BY_HREF_LENGTH) {
    if (path === module.href) {
      return module.category || null;
    }
    // `/ponto` não é categoria-pai de todas as rotas do sistema.
    if (module.href === '/ponto') continue;
    if (path.startsWith(`${module.href}/`)) {
      return module.category || null;
    }
  }

  return null;
}

export function buildDocumentTitle(pageTitle: string | null | undefined): string {
  if (!pageTitle) return APP_TITLE;
  return `${pageTitle} | ${APP_TITLE}`;
}

/**
 * Insere entidade(s) dinâmica(s) após o crumb do módulo (ex.: após Contratos / Meu Drive).
 * - 1 item: encaixa entre o módulo e o restante da rota (Contratos > Nome > Andamento).
 * - 2+ itens: a página dona a trilha após o módulo (Contratos > Contrato > Orçamentos > Nome).
 */
export function appendBreadcrumbEntity(
  crumbs: BreadcrumbItem[],
  entity: BreadcrumbItem | BreadcrumbItem[] | null | undefined,
): BreadcrumbItem[] {
  const entities = (Array.isArray(entity) ? entity : entity ? [entity] : [])
    .map((item) => ({
      label: item.label?.trim() ?? '',
      href: item.href,
      ...(item.onClick ? { onClick: item.onClick } : {}),
      ...(item.onDropItems ? { onDropItems: item.onDropItems } : {}),
      ...(item.action ? { action: item.action } : {}),
      ...(item.badge?.trim() ? { badge: item.badge.trim() } : {}),
      ...(Array.isArray(item.badgeMenu) && item.badgeMenu.length > 0
        ? { badgeMenu: item.badgeMenu }
        : {}),
    }))
    .filter((item) => item.label.length > 0);

  if (entities.length === 0 || crumbs.length === 0) return crumbs;

  const moduleIdx = crumbs.findIndex((c) => Boolean(c.href));
  const base =
    moduleIdx >= 0 ? crumbs.slice(0, moduleIdx + 1) : crumbs.slice(0, 1);
  // Entidade com o mesmo nome de um crumb da rota e `onClick`: o crumb passa a voltar por estado (sem mudar a URL).
  const comClique = new Map(entities.filter((e) => e.onClick).map((e) => [e.label, e]));
  for (let i = 0; i < base.length; i += 1) {
    const clique = comClique.get(base[i]!.label);
    if (clique) {
      base[i] = {
        label: base[i]!.label,
        onClick: clique.onClick,
        ...(clique.onDropItems ? { onDropItems: clique.onDropItems } : {}),
      };
    }
  }
  const baseLabels = new Set(base.map((c) => c.label));
  const toInsert = entities.filter((e) => !baseLabels.has(e.label));
  if (toInsert.length === 0) return crumbs;

  // Trilha completa controlada pela página (orçamento, etc.).
  if (toInsert.length > 1 || entities.length > 1) {
    return [...base, ...toInsert];
  }

  // Um único crumb (ex.: nome do contrato): preserva sufixos da rota.
  const pathRest = moduleIdx >= 0 ? crumbs.slice(moduleIdx + 1) : crumbs.slice(1);
  const insertLabels = new Set(toInsert.map((e) => e.label));
  const rest = pathRest.filter((c) => !insertLabels.has(c.label));
  return [...base, ...toInsert, ...rest];
}
