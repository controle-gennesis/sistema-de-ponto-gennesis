import {
  DEFAULT_EMPLOYEE_ACCESS_MODULE_KEYS,
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
  PERMISSION_MODULES,
} from '@sistema-ponto/permission-modules';
import { prisma } from './prisma';

/**
 * Relatório «Acessos por página»: quem consegue abrir cada página (e fazer cada ação
 * da aba «Controle») e por quê.
 *
 * As regras espelham `useRoutePermission` (frontend/src/hooks/usePermissions.ts).
 * Mudou uma regra lá, mude aqui também.
 */

type Pessoa = {
  admin: boolean;
  empreiteiro: boolean;
  socio: boolean;
  setor: string;
  batePonto: boolean;
  acesso: Set<string>;
  acoes: Set<string>;
  contratosLiberados: number;
  temContratoComOs: boolean;
  /** Nomes dos contratos / centros de custo escolhidos em cada permissão. */
  contratosGestor: string[];
  contratosFd: string[];
  contratosCombustivel: string[];
  contratosEmpreita: string[];
  centrosRestritas: string[];
  centrosVerSolicitacoes: string[];
  centrosEspelhoNf: string[];
  centrosDestrancar: string[];
  aprovadorDesignado: boolean;
};

/** Devolve o motivo do acesso, ou null quando a pessoa não abre a página. */
type Regra = ((p: Pessoa) => string | null) & {
  /** Telas cuja caixinha libera o acesso (usado para saber qual permissão «Remover» tira). */
  chaves?: string[];
};

type Pagina = { grupo: string; nome: string; href: string; regra: Regra; observacao?: string };

const ADMIN = 'Administrador';
const LIBERADO = 'Permissão liberada';
const TODOS = 'Aberto a todos';

const k = pathToModuleKey;

const normalizar = (v?: string | null) =>
  (v || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ');

/** Mesma regra de `isSociosDepartment` no frontend. */
function isSetorSocios(setor: string): boolean {
  const n = normalizar(setor);
  return n.includes('socios') || /(^|[^a-z])socio([^a-z]|$)/.test(n);
}

const pode = (p: Pessoa, href: string) => p.acesso.has(k(href));
const podeModulo = (p: Pessoa, href: string) =>
  pode(p, href) || PERMISSION_MODULE_CRUD_ACTIONS.some((a) => p.acoes.has(`${k(href)}:${a}`));

const adminOu =
  (regra: Regra): Regra =>
  (p) =>
    p.admin ? ADMIN : regra(p);

/** Administrador ou a permissão marcada de qualquer um dos caminhos. */
const permissao = (...hrefs: string[]): Regra =>
  Object.assign(adminOu((p) => (hrefs.some((h) => pode(p, h)) ? LIBERADO : null)), { chaves: hrefs });

/** Igual a `permissao`, mas vale também Ver/Criar/Editar/Excluir (matriz de Cadastros). */
const modulo = (...hrefs: string[]): Regra =>
  Object.assign(adminOu((p) => (hrefs.some((h) => podeModulo(p, h)) ? LIBERADO : null)), { chaves: hrefs });

const soAdmin: Regra = (p) => (p.admin ? ADMIN : null);

const todos: Regra = () => TODOS;

/** Páginas que o setor Sócios não abre, nem sendo administrador. */
const semSocios = (regra: Regra): Regra =>
  Object.assign((p: Pessoa) => (p.socio ? null : regra(p)), { chaves: regra.chaves });

const setorOu = (trecho: string, rotulo: string, regra: Regra): Regra =>
  Object.assign(
    adminOu((p) => (normalizar(p.setor).includes(trecho) ? rotulo : regra(p))),
    { chaves: regra.chaves }
  );

const licitacoes: Regra = adminOu((p) => {
  const setor = normalizar(p.setor);
  if (setor.includes('contratos e licitacoes') || setor.includes('licitacao')) {
    return 'Setor Contratos e Licitações';
  }
  return podeModulo(p, '/ponto/licitacoes') || podeModulo(p, '/ponto/licitacoes-pncp') ? LIBERADO : null;
});

const aprovacoes: Regra = adminOu((p) => {
  if (
    pode(p, '/ponto/controle/aprovar-solicitacoes-restritas-dp') ||
    pode(p, '/ponto/controle/aprovar-solicitacoes-dp')
  ) {
    return 'Aprova solicitações internas';
  }
  if (p.contratosGestor.length) return 'Gestor de contrato';
  if (
    pode(p, '/ponto/controle/aprovar-espelho-nf') ||
    pode(p, '/ponto/controle/aprovar-requisicoes-materiais') ||
    pode(p, '/ponto/controle/aprovar-oc-compras') ||
    pode(p, '/ponto/controle/aprovar-oc-diretoria') ||
    (pode(p, '/ponto/controle/aprovar-fichas-demanda') && p.contratosFd.length > 0) ||
    (pode(p, '/ponto/controle/aprovar-combustivel') && p.contratosCombustivel.length > 0) ||
    (pode(p, '/ponto/controle/aprovar-medicoes-empreita') && p.contratosEmpreita.length > 0)
  ) {
    return 'Permissão de aprovação';
  }
  return null;
});

const funcionarios: Regra = modulo('/ponto/funcionarios');

const relatoriosLocalidade: Regra = adminOu((p) =>
  pode(p, '/ponto/meus-chamados') ||
  pode(p, '/ponto/sistema-gestao-os') ||
  pode(p, '/ponto/sistema-gestao-os/relatorios') ||
  podeModulo(p, '/ponto/sistema-gestao-os/locais') ||
  podeModulo(p, '/ponto/sistema-gestao-os/equipes')
    ? LIBERADO
    : null
);

const ordemServico: Regra = adminOu((p) =>
  pode(p, '/ponto/andamento-da-os') && pode(p, '/ponto/contratos') && p.temContratoComOs
    ? 'Permissão + contrato com O.S.'
    : null
);

const entregas: Regra = adminOu((p) =>
  pode(p, '/ponto/recebimento-entregas') && pode(p, '/ponto/contratos') && p.contratosLiberados > 0
    ? 'Permissão + contrato liberado'
    : null
);

const aprovadoresFluig: Regra = adminOu((p) => {
  if (pode(p, '/ponto/controle/gerenciar-aprovadores-fluig')) return 'Vê todos os aprovadores';
  return p.aprovadorDesignado ? 'Vê só os aprovadores designados' : null;
});

const OBS_CONTRATO = 'Dentro da página, a pessoa só vê os contratos liberados para ela.';

function pagina(grupo: string, nome: string, href: string, regra?: Regra, observacao?: string): Pagina {
  return { grupo, nome, href, regra: regra ?? permissao(href), observacao };
}

/** Na ordem do menu lateral. */
const PAGINAS: Pagina[] = [
  pagina('Atalhos', 'Chat', '/ponto/conversas', semSocios(todos)),
  pagina('Atalhos', 'Tasks', '/ponto/kanban', semSocios(todos), 'Dentro da página, cada pessoa vê os quadros dela.'),
  pagina('Atalhos', 'Agenda', '/ponto/agenda', semSocios(todos)),
  pagina('Atalhos', 'Flow', '/ponto/flow', semSocios(todos)),
  pagina('Atalhos', 'Meu Drive', '/ponto/drive', todos, 'Cada pessoa vê os próprios arquivos e o que foi compartilhado.'),
  pagina('Atalhos', 'Aprovações', '/ponto/aprovacoes', aprovacoes, 'Cada pessoa vê só as filas que pode aprovar.'),

  pagina('Principal', 'Painel do Sistema', '/ponto/painel-do-sistema', permissao('/ponto/dashboard')),
  pagina('Principal', 'Fluig - Processos', '/ponto/financeiro/gestao-solicitacoes'),
  pagina('Principal', 'Fluig - Aprovações', '/ponto/fluig/aprovacoes-workflow'),
  pagina('Principal', 'Aprovadores (Fluig)', '/ponto/fluig/aprovadores', aprovadoresFluig),
  pagina('Principal', 'Solicitações Internas', '/ponto/solicitacoes-gerais', semSocios(permissao('/ponto/solicitacoes-dp'))),
  pagina('Principal', 'Frota', '/ponto/reserva-veiculos', semSocios(permissao('/ponto/reserva-veiculos'))),
  pagina('Principal', 'Abastecimento', '/ponto/solicitar-combustivel', semSocios(permissao('/ponto/solicitar-combustivel'))),
  pagina('Principal', 'Alterações de Ponto', '/ponto/solicitacoes'),
  pagina('Principal', 'Enviar Atestado', '/ponto/atestados'),
  pagina('Principal', 'Minhas Férias', '/ponto/ferias'),
  pagina('Principal', 'Meus Chamados', '/ponto/meus-chamados'),
  pagina('Principal', 'Relatórios da Localidade', '/ponto/meus-chamados/relatorios', relatoriosLocalidade),
  pagina('Principal', 'Entrega da Logística', '/ponto/entrega-logistica'),
  pagina('Principal', 'Central de Treinamentos', '/ponto/treinamentos', semSocios(todos)),
  pagina('Principal', 'Central de Ajuda', '/ponto/central-de-ajuda', semSocios(todos)),

  pagina('Departamento Pessoal', 'Funcionários e Externos', '/ponto/funcionarios', funcionarios),
  pagina('Departamento Pessoal', 'Folha Salarial Conecta', '/ponto/folha-pagamento', permissao('/ponto/folha-pagamento', '/relatorios/alocacao')),
  pagina('Departamento Pessoal', 'Gerenciar Atestados', '/ponto/gerenciar-atestados'),
  pagina('Departamento Pessoal', 'Gerenciar Alterações de Ponto', '/ponto/gerenciar-solicitacoes'),
  pagina('Departamento Pessoal', 'Gerenciar Solicitações', '/ponto/gerenciar-solicitacoes-gerais', permissao('/ponto/gerenciar-solicitacoes-dp')),
  pagina('Departamento Pessoal', 'Solicitações Contábeis', '/ponto/solicitacoes-contabilidade', setorOu('pessoal', 'Setor Departamento Pessoal', permissao('/ponto/solicitacoes-contabilidade'))),
  pagina('Departamento Pessoal', 'Solicitações - Fluig', '/ponto/solicitacoes-fluig'),
  pagina(
    'Departamento Pessoal',
    'Gerenciar Férias',
    '/ponto/gerenciar-ferias',
    permissao('/ponto/gerenciar-ferias', '/ponto/ferias', '/ponto/gerenciar-feriados'),
    'Hoje abre também para quem tem só «Minhas Férias» ou «Gerenciar Feriados».'
  ),
  pagina('Departamento Pessoal', 'Gerenciar Feriados', '/ponto/gerenciar-feriados'),
  pagina('Departamento Pessoal', 'Banco de Horas', '/ponto/banco-horas'),
  pagina('Departamento Pessoal', 'Configurações do Ponto', '/ponto/configuracoes-ponto', soAdmin),
  pagina('Departamento Pessoal', 'Alocação', '/relatorios/alocacao', permissao('/ponto/folha-pagamento', '/relatorios/alocacao')),
  pagina('Departamento Pessoal', 'Aniversariantes', '/ponto/aniversariantes'),
  pagina('Departamento Pessoal', 'Segurança do Trabalho', '/ponto/seguranca-do-trabalho'),

  pagina('Administração', 'Gerenciar Solicitações', '/ponto/gerenciar-solicitacoes-adm-tst'),

  pagina('Financeiro', 'Controle Financeiro', '/ponto/financeiro/controle-financeiro'),
  pagina('Financeiro', 'Receitas', '/ponto/financeiro/receitas'),
  pagina('Financeiro', 'Espelhos de NF', '/ponto/financeiro/espelhos-aprovados'),
  pagina('Financeiro', 'Pagamento da Folha', '/ponto/financeiro'),

  pagina('Contabilidade', 'Atendimento Contábil', '/ponto/dp-contabilidade'),

  pagina('Controladoria', 'Balanço Financeiro', '/ponto/financeiro/analise-extrato'),
  pagina('Controladoria', "Controle de NF's", '/ponto/financeiro/controle-nfs'),
  pagina('Controladoria', 'Entrada Fiscal', '/ponto/financeiro/nfs-recebidas'),
  pagina('Controladoria', 'Controladoria Gennesis', '/ponto/metricas/controle-gennesis'),
  pagina('Controladoria', 'Registro de Abastecimento', '/ponto/metricas/analise-abastecimento'),
  pagina('Controladoria', 'Agenda de Pagamentos', '/ponto/metricas/agenda-pagamentos'),
  pagina('Controladoria', 'Custo e Faturamento', '/ponto/contratos/controle-geral'),
  pagina('Controladoria', 'Contratos Sócios', '/ponto/contratos/socios'),
  pagina('Controladoria', 'Gastos Operacionais', '/ponto/contratos/gastos-operacionais'),
  pagina('Cadastros', 'Relatórios de Contrato', '/ponto/metricas/relatorios-contrato', modulo('/ponto/metricas/relatorios-contrato')),
  pagina('Controladoria', 'Relatórios mensais', '/ponto/metricas/relatorios-mensais'),
  pagina('Controladoria', 'Previsão de Custo em Obra', '/ponto/metricas/previsao-custo-obra'),
  pagina('Controladoria', 'Previsão de Custo em Boletos', '/ponto/metricas/previsao-custo-boletos'),
  pagina('Controladoria', 'Pagamentos de OCs', '/ponto/metricas/pagamentos-ocs', permissao('/ponto/metricas/ocs-boleto-pix')),
  pagina('Controladoria', 'Folha de Pagamento', '/ponto/metricas/previa-folha'),

  pagina('Engenharia', 'Central de Chamados', '/ponto/sistema-gestao-os'),
  pagina('Engenharia', 'Planos de Manutenção', '/ponto/sistema-gestao-os/planos'),
  pagina('Engenharia', 'Relatórios de Chamados', '/ponto/sistema-gestao-os/relatorios'),
  pagina('Engenharia', 'Contratos', '/ponto/contratos', undefined, OBS_CONTRATO),
  pagina('Engenharia', 'Orçamentos', '/ponto/orcamentos', modulo('/ponto/orcamento'), OBS_CONTRATO),
  pagina('Engenharia', 'Relatórios Fotográficos', '/ponto/relatorios-fotograficos', modulo('/ponto/relatorios-fotograficos'), OBS_CONTRATO),
  pagina('Engenharia', 'Ordem de Serviço', '/ponto/andamento-da-os', ordemServico, OBS_CONTRATO),
  pagina('Engenharia', 'Solicitação de Materiais', '/ponto/solicitar-materiais'),
  pagina('Engenharia', 'Pleitos Gerados', '/ponto/pleitos-gerados'),
  pagina('Engenharia', 'Fichas de Demanda', '/ponto/aprovacao-fds'),
  pagina('Engenharia', 'Cronogramas', '/ponto/cronogramas'),
  pagina('Engenharia', 'Diários de Obra', '/ponto/diario-obra'),
  pagina('Engenharia', 'Caixinha', '/ponto/caixinha'),
  pagina('Engenharia', 'Entregas', '/ponto/recebimento-entregas', entregas, OBS_CONTRATO),
  pagina('Engenharia', 'Pedidos de Ferramentas', '/ponto/solicitar-ferramentas'),

  pagina('Contratos e Licitações', 'Espelhos de NF', '/ponto/espelho-nf'),
  pagina('Contratos e Licitações', 'Controle de Contratos', '/ponto/controle-contratos'),
  pagina('Contratos e Licitações', 'Licitações', '/ponto/licitacoes', licitacoes),
  pagina('Contratos e Licitações', 'PNCP', '/ponto/licitacoes-pncp', licitacoes),
  pagina('Contratos e Licitações', 'Responsáveis Técnicos', '/ponto/responsaveis-tecnicos'),
  pagina('Contratos e Licitações', 'Anuidades', '/ponto/controle-anuidade'),
  pagina('Contratos e Licitações', "ART's / Protocolos", '/ponto/controle-pagamentos-art'),
  pagina('Contratos e Licitações', 'Medições', '/ponto/contratos/medicao'),

  pagina('Jurídico', 'Processos', '/ponto/juridico/processos', permissao('/ponto/juridico/processos-ativos')),
  pagina('Jurídico', 'Solicitações - Fluig', '/ponto/juridico/solicitacoes-fluig'),
  pagina('Jurídico', 'Empreitas', '/ponto/empreiteiros', adminOu((p) => (p.empreiteiro ? 'Empreiteiro' : pode(p, '/ponto/empreiteiros') ? LIBERADO : null))),

  pagina('Suprimentos', 'Requisições de Materiais', '/ponto/gerenciar-materiais'),
  pagina('Suprimentos', 'Mapa de Cotação', '/ponto/mapa-cotacao'),
  pagina('Suprimentos', 'Ordens de Compra', '/ponto/ordem-de-compra'),
  pagina(
    'Suprimentos',
    'Ordens de Compra · Fluxo Conecta',
    '/ponto/controle/oc-fluxo-conecta',
    adminOu((p) => {
      if (pode(p, '/ponto/controle/oc-fluxo-conecta')) return LIBERADO;
      return !pode(p, '/ponto/controle/oc-fluxo-totvs') && pode(p, '/ponto/ordem-de-compra')
        ? 'Padrão (nenhum fluxo marcado)'
        : null;
    }),
    'Quem não tem nenhum fluxo marcado usa o Conecta.'
  ),
  pagina('Suprimentos', 'Ordens de Compra · Fluxo TOTVS', '/ponto/controle/oc-fluxo-totvs'),
  pagina('Suprimentos', 'Controle de Boletos', '/ponto/controle-boletos'),
  pagina('Suprimentos', 'Controle de Entregas', '/ponto/controle-entregas'),
  pagina('Suprimentos', 'Entregas Logística', '/ponto/entregas-logistica'),
  pagina('Suprimentos', 'Estoque', '/ponto/estoque'),
  pagina('Suprimentos', 'Furo de Estoque', '/ponto/furo-estoque'),
  pagina('Suprimentos', 'Ajuste de Estoque', '/ponto/ajuste-estoque'),
  pagina('Suprimentos', 'Fichas de Demanda', '/ponto/fds-aprovadas'),
  pagina('Suprimentos', 'Fila de Abastecimento', '/ponto/solicitacoes-combustivel'),
  pagina('Suprimentos', 'Gestão da Frota', '/ponto/solicitacoes-reserva-veiculos'),
  pagina('Suprimentos', 'Pedidos de Ferramentas', '/ponto/solicitacoes-ferramentas'),

  pagina('Cadastros', 'Estrutura e Ativos', '/ponto/sistema-gestao-os/locais', modulo('/ponto/sistema-gestao-os/locais')),
  pagina('Cadastros', 'Equipamentos', '/ponto/sistema-gestao-os/equipamentos', modulo('/ponto/sistema-gestao-os/equipamentos')),
  pagina('Cadastros', 'Tipos de Serviço', '/ponto/sistema-gestao-os/tipos-servico', modulo('/ponto/sistema-gestao-os/tipos-servico')),
  pagina('Cadastros', 'Equipes de Serviço', '/ponto/sistema-gestao-os/equipes', modulo('/ponto/sistema-gestao-os/equipes')),
  pagina('Cadastros', 'Rede Credenciada', '/ponto/sistema-gestao-os/credenciadas', modulo('/ponto/sistema-gestao-os/credenciadas')),
  pagina('Cadastros', 'Treinamentos', '/ponto/treinamentos/administracao', modulo('/ponto/treinamentos/administracao')),
  pagina('Cadastros', 'Fornecedores', '/ponto/fornecedores', modulo('/ponto/fornecedores')),
  pagina('Cadastros', 'Materiais e Serviços', '/ponto/materiais-construcao', modulo('/ponto/materiais-construcao')),
  pagina('Cadastros', 'Condições de Pagamento', '/ponto/condicoes-pagamento', modulo('/ponto/condicoes-pagamento')),
  pagina('Cadastros', 'Veículos', '/ponto/veiculos', modulo('/ponto/veiculos')),
  pagina('Cadastros', 'Postos de Combustível', '/ponto/regioes-postos-combustivel', modulo('/ponto/regioes-postos-combustivel')),
  pagina('Cadastros', 'Centros de Custo', '/ponto/centros-custo', modulo('/ponto/centros-custo')),
  pagina('Cadastros', 'Locais de Estoque', '/ponto/locais-estoque', modulo('/ponto/locais-estoque')),
  pagina('Cadastros', 'Natureza Orçamentária', '/ponto/natureza-orcamentaria', modulo('/ponto/natureza-orcamentaria')),
  pagina('Cadastros', 'Prestadores de Serviço', '/ponto/prestadores-servico', modulo('/ponto/espelho-nf/prestadores-servico')),
  pagina('Cadastros', 'Tomadores de Serviço', '/ponto/tomadores-servico', modulo('/ponto/espelho-nf/tomadores-servico')),
  pagina('Cadastros', 'Contas Bancárias', '/ponto/contas-bancarias', modulo('/ponto/espelho-nf/contas-bancarias')),
  pagina('Cadastros', 'Regras Tributárias', '/ponto/codigos-tributarios', modulo('/ponto/espelho-nf/codigos-tributarios')),
  pagina('Cadastros', 'Formulários', '/ponto/formularios', modulo('/ponto/formularios')),
  pagina('Cadastros', 'Notícias', '/ponto/noticias', modulo('/ponto/noticias')),

  pagina('Registros de Ponto', 'Registros de Ponto', '/ponto', (p) => (p.batePonto ? 'Bate ponto' : null)),
];

const listar = (nomes: string[]) => nomes.join(', ');

/** Permissão que só vale com contrato / centro de custo escolhido. */
const comEscopo =
  (href: string, rotulo: string, escopo: (p: Pessoa) => string[]): Regra =>
  adminOu((p) => {
    if (!pode(p, href)) return null;
    const nomes = escopo(p);
    return nomes.length
      ? `${LIBERADO} · ${rotulo}: ${listar(nomes)}`
      : `Marcado, mas sem ${rotulo.toLowerCase()} escolhido (não vale)`;
  });

const FD = '/ponto/controle/aprovar-fichas-demanda';
const COMBUSTIVEL = '/ponto/controle/aprovar-combustivel';
const EMPREITA = '/ponto/controle/aprovar-medicoes-empreita';
const RESTRITAS = '/ponto/controle/aprovar-solicitacoes-restritas-dp';
const VER_SOLICITACOES = '/ponto/controle/ver-solicitacoes-internas-cc';
const DESTRANCAR = '/ponto/controle/destrancar-orcamento-fd';
const ESPELHO = '/ponto/controle/aprovar-espelho-nf';
const OC_GESTOR = '/ponto/controle/aprovar-oc-gestor';
const RM = '/ponto/controle/aprovar-requisicoes-materiais';

/** Ações da aba «Controle» com regra própria. As demais seguem só a caixinha marcada. */
const REGRAS_CONTROLE: Record<string, { regra: Regra; observacao?: string }> = {
  '/ponto/controle/alterar-permissoes': {
    regra: adminOu((p) => {
      if (pode(p, '/ponto/controle/alterar-permissoes')) return LIBERADO;
      return pode(p, '/ponto/permissoes') || p.acoes.has(`${k('/ponto/permissoes')}:ver`)
        ? 'Permissão antiga «Permissões»'
        : null;
    }),
  },
  '/ponto/controle/alterar-senha-funcionarios': {
    regra: adminOu((p) =>
      pode(p, '/ponto/controle/alterar-senha-funcionarios') ||
      p.acoes.has(`${k('/ponto/controle/alterar-senha-funcionarios')}:ver`)
        ? LIBERADO
        : null
    ),
  },
  [FD]: { regra: comEscopo(FD, 'Contrato', (p) => p.contratosFd) },
  [COMBUSTIVEL]: { regra: comEscopo(COMBUSTIVEL, 'Contrato', (p) => p.contratosCombustivel) },
  [DESTRANCAR]: { regra: comEscopo(DESTRANCAR, 'Centro de custo', (p) => p.centrosDestrancar) },
  [VER_SOLICITACOES]: {
    regra: comEscopo(VER_SOLICITACOES, 'Centro de custo', (p) => p.centrosVerSolicitacoes),
  },
  [RESTRITAS]: {
    regra: adminOu((p) => {
      if (!pode(p, RESTRITAS)) return null;
      return p.centrosRestritas.length
        ? `${LIBERADO} · Centro de custo: ${listar(p.centrosRestritas)}`
        : `${LIBERADO} · nenhum centro de custo escolhido`;
    }),
  },
  [ESPELHO]: {
    regra: adminOu((p) => {
      if (!pode(p, ESPELHO)) return null;
      return p.centrosEspelhoNf.length
        ? `${LIBERADO} · Centro de custo: ${listar(p.centrosEspelhoNf)}`
        : LIBERADO;
    }),
  },
  [EMPREITA]: {
    regra: adminOu((p) => {
      if (p.contratosGestor.length) return `Gestor de contrato: ${listar(p.contratosGestor)}`;
      return comEscopo(EMPREITA, 'Contrato', (x) => x.contratosEmpreita)(p);
    }),
  },
  [RM]: {
    regra: adminOu((p) => {
      if (p.contratosGestor.length) return `Gestor de contrato: ${listar(p.contratosGestor)}`;
      return pode(p, RM) ? LIBERADO : null;
    }),
  },
  [OC_GESTOR]: {
    regra: adminOu((p) =>
      p.contratosGestor.length ? `Gestor de contrato: ${listar(p.contratosGestor)}` : null
    ),
    observacao: 'Vale quem está como Gestor na aba Contratos. A caixinha do Controle não conta.',
  },
};

/** Mesma ordem da aba «Controle» da tela de permissão. */
const ORDEM_CONTROLE = ['Geral', 'Solicitações Internas', 'Aprovações', 'Ordem de Compra', 'Gestão de OS'];
const posicao = (grupo: string) => {
  const i = ORDEM_CONTROLE.indexOf(grupo);
  return i < 0 ? ORDEM_CONTROLE.length : i;
};

/** Vem do cadastro de módulos: ação nova no Controle aparece aqui sozinha. */
const ACOES: Pagina[] = PERMISSION_MODULES.filter(
  (m) => m.category === 'Controle' && !m.href.startsWith('/ponto/controle/oc-fluxo-')
)
  .map((m) => ({
    grupo: m.group ?? 'Geral',
    nome: m.name,
    href: m.href,
    regra: REGRAS_CONTROLE[m.href]?.regra ?? permissao(m.href),
    observacao: REGRAS_CONTROLE[m.href]?.observacao,
  }))
  .sort((a, b) => posicao(a.grupo) - posicao(b.grupo));

/** Colunas da aba «Contratos» da tela de permissão (fora Liberado, Gestor e Comprador). */
const ABAS_CONTRATO = [
  ['accessResumo', 'Resumo'],
  ['accessProducaoSemanal', 'Prod. Sem.'],
  ['accessOrdemServico', 'O.S.'],
  ['accessPleitos', 'Pleitos'],
  ['accessFaturamento', 'Faturamento'],
  ['accessFluig', 'Fluig'],
  ['accessObras', 'Obras'],
  ['accessEmpreiteiros', 'Empreit.'],
] as const;

const COLUNAS_CONTRATO = ['Liberado', 'Gestor', ...ABAS_CONTRATO.map(([, rotulo]) => rotulo), 'Comprador'];

const contar = (linhas: { userId: string }[]) => {
  const mapa = new Map<string, number>();
  for (const l of linhas) mapa.set(l.userId, (mapa.get(l.userId) ?? 0) + 1);
  return mapa;
};

const agrupar = <T extends { userId: string }>(linhas: T[], nome: (l: T) => string) => {
  const mapa = new Map<string, string[]>();
  for (const l of linhas) mapa.set(l.userId, [...(mapa.get(l.userId) ?? []), nome(l)]);
  for (const nomes of mapa.values()) nomes.sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return mapa;
};

async function carregar() {
  const doContrato = { select: { userId: true, contract: { select: { name: true } } } } as const;
  const doCentro = { select: { userId: true, costCenter: { select: { name: true } } } } as const;
  const [
    usuarios,
    permissoes,
    contratos,
    gestores,
    fd,
    combustivel,
    empreita,
    designados,
    restritas,
    verSolicitacoes,
    espelhoNf,
    destrancar,
    listaContratos,
  ] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        employee: { select: { position: true, department: true, requiresTimeClock: true } },
        empreiteiro: { select: { id: true } },
      },
    }),
    prisma.userPermission.findMany({
      where: { allowed: true },
      select: { userId: true, module: true, action: true },
    }),
    prisma.userContractPermission.findMany({
      select: {
        userId: true,
        contractId: true,
        accessLiberado: true,
        accessComprador: true,
        ...(Object.fromEntries(ABAS_CONTRATO.map(([campo]) => [campo, true])) as Record<
          (typeof ABAS_CONTRATO)[number][0],
          true
        >),
      },
    }),
    prisma.userDpApprovalContract.findMany({
      select: { userId: true, contractId: true, contract: { select: { name: true } } },
    }),
    prisma.userFdApprovalContract.findMany(doContrato),
    prisma.userFuelApprovalContract.findMany(doContrato),
    prisma.userEmpreiteiroApprovalContract.findMany(doContrato),
    prisma.fluigWorkflowApproverViewer.findMany({ select: { userId: true } }),
    prisma.userRestrictedDpApprovalCostCenter.findMany(doCentro),
    prisma.userDpRequestViewCostCenter.findMany(doCentro),
    prisma.userEspelhoNfApprovalCostCenter.findMany(doCentro),
    prisma.userOrcamentoUnlockCostCenter.findMany(doCentro),
    prisma.contract.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, costCenter: { select: { name: true } } },
    }),
  ]);

  const acesso = new Map<string, Set<string>>();
  const acoes = new Map<string, Set<string>>();
  for (const linha of permissoes) {
    if (!acoes.has(linha.userId)) acoes.set(linha.userId, new Set());
    acoes.get(linha.userId)!.add(`${linha.module}:${linha.action}`);
    if (linha.action !== PERMISSION_ACCESS_ACTION) continue;
    if (!acesso.has(linha.userId)) acesso.set(linha.userId, new Set());
    acesso.get(linha.userId)!.add(linha.module);
  }

  const liberados = contar(contratos.filter((c) => c.accessLiberado));
  const comOs = contar(contratos.filter((c) => c.accessOrdemServico));
  const contrato = (l: { contract: { name: string } }) => l.contract.name;
  const centro = (l: { costCenter: { name: string } }) => l.costCenter.name;
  const gestor = agrupar(gestores, contrato);
  const contratosFd = agrupar(fd, contrato);
  const contratosCombustivel = agrupar(combustivel, contrato);
  const contratosEmpreita = agrupar(empreita, contrato);
  const centrosRestritas = agrupar(restritas, centro);
  const centrosVerSolicitacoes = agrupar(verSolicitacoes, centro);
  const centrosEspelhoNf = agrupar(espelhoNf, centro);
  const centrosDestrancar = agrupar(destrancar, centro);
  const aprovadorDesignado = contar(designados);

  const pessoas = usuarios.map((u) => {
    const admin = (u.employee?.position || '').toLowerCase() === 'administrador';
    const setor = u.employee?.department?.trim() || '';
    const empreiteiro = Boolean(u.empreiteiro) || (!u.employee && !admin);
    const dados: Pessoa = {
      admin,
      empreiteiro,
      socio: isSetorSocios(setor),
      setor,
      batePonto: !empreiteiro && u.employee?.requiresTimeClock !== false,
      acesso: acesso.get(u.id) ?? new Set(),
      acoes: acoes.get(u.id) ?? new Set(),
      contratosLiberados: liberados.get(u.id) ?? 0,
      temContratoComOs: comOs.has(u.id),
      contratosGestor: gestor.get(u.id) ?? [],
      contratosFd: contratosFd.get(u.id) ?? [],
      contratosCombustivel: contratosCombustivel.get(u.id) ?? [],
      contratosEmpreita: contratosEmpreita.get(u.id) ?? [],
      centrosRestritas: centrosRestritas.get(u.id) ?? [],
      centrosVerSolicitacoes: centrosVerSolicitacoes.get(u.id) ?? [],
      centrosEspelhoNf: centrosEspelhoNf.get(u.id) ?? [],
      centrosDestrancar: centrosDestrancar.get(u.id) ?? [],
      aprovadorDesignado: aprovadorDesignado.has(u.id),
    };
    return { id: u.id, nome: u.name, setor, dados };
  });

  return { pessoas, contratos, gestores, listaContratos };
}

/** Empreiteiro vinculado só abre a tela de Empreitas. */
const avaliar = (pg: Pagina, dados: Pessoa): string | null =>
  dados.empreiteiro ? (pg.href === '/ponto/empreiteiros' ? 'Empreiteiro' : null) : pg.regra(dados);

/** Permissão da própria página: é só ela que o «Remover» tira. */
function chaveDe(pg: Pagina): string {
  const chaves = pg.regra.chaves;
  return k(chaves && !chaves.includes(pg.href) ? chaves[0] : pg.href);
}

function semAChave(p: Pessoa, chave: string): Pessoa {
  return {
    ...p,
    acesso: new Set([...p.acesso].filter((m) => m !== chave)),
    acoes: new Set([...p.acoes].filter((a) => !a.startsWith(`${chave}:`))),
  };
}

const PADRAO_DE_TODOS = new Set<string>(DEFAULT_EMPLOYEE_ACCESS_MODULE_KEYS);

/**
 * 'sim': dá para tirar a permissão por aqui. 'padrao': todo colaborador tem e ela volta sozinha.
 * null: o acesso vem de outro lugar (administrador, setor, contrato, aberto a todos).
 */
function podeRemover(pg: Pagina, dados: Pessoa, motivo: string): 'sim' | 'padrao' | null {
  if (dados.admin || dados.empreiteiro) return null;
  const chave = chaveDe(pg);
  const marcada = dados.acesso.has(chave) || [...dados.acoes].some((a) => a.startsWith(`${chave}:`));
  if (!marcada || avaliar(pg, semAChave(dados, chave)) === motivo) return null;
  return PADRAO_DE_TODOS.has(chave) ? 'padrao' : 'sim';
}

/** Contratos / centros de custo escolhidos dentro de cada permissão do Controle. */
const ESCOPOS: Record<string, (userId: string) => PromiseLike<unknown>> = {
  [k(FD)]: (userId) => prisma.userFdApprovalContract.deleteMany({ where: { userId } }),
  [k(COMBUSTIVEL)]: (userId) => prisma.userFuelApprovalContract.deleteMany({ where: { userId } }),
  [k(EMPREITA)]: (userId) => prisma.userEmpreiteiroApprovalContract.deleteMany({ where: { userId } }),
  [k(RESTRITAS)]: (userId) => prisma.userRestrictedDpApprovalCostCenter.deleteMany({ where: { userId } }),
  [k(VER_SOLICITACOES)]: (userId) => prisma.userDpRequestViewCostCenter.deleteMany({ where: { userId } }),
  [k(ESPELHO)]: (userId) => prisma.userEspelhoNfApprovalCostCenter.deleteMany({ where: { userId } }),
  [k(DESTRANCAR)]: (userId) => prisma.userOrcamentoUnlockCostCenter.deleteMany({ where: { userId } }),
};

/**
 * Tira de uma pessoa a permissão de uma página ou ação. Com `simular`, só diz o que aconteceria.
 * Devolve null quando não há o que remover.
 */
export async function removerAcesso(userId: string, href: string, simular: boolean) {
  const alvo = [...PAGINAS, ...ACOES].find((pg) => pg.href === href);
  if (!alvo) return null;
  const { pessoas } = await carregar();
  const pessoa = pessoas.find((p) => p.id === userId);
  if (!pessoa) return null;
  const motivo = avaliar(alvo, pessoa.dados);
  if (!motivo || podeRemover(alvo, pessoa.dados, motivo) !== 'sim') return null;

  const chave = chaveDe(alvo);
  const depois = semAChave(pessoa.dados, chave);
  const resultado = {
    pessoa: pessoa.nome,
    pagina: alvo.nome,
    /** Preenchido quando a pessoa continua com acesso por outro motivo. */
    continua: avaliar(alvo, depois),
    /** Outras páginas e ações que dependem da mesma permissão. */
    tambemPerde: [...PAGINAS, ...ACOES]
      .filter((pg) => pg !== alvo && avaliar(pg, pessoa.dados) && !avaliar(pg, depois))
      .map((pg) => `${pg.grupo} · ${pg.nome}`),
  };
  if (!simular) {
    await prisma.userPermission.deleteMany({ where: { userId, module: chave } });
    await ESCOPOS[chave]?.(userId);
  }
  return resultado;
}

export async function montarRelatorioAcessos() {
  const { pessoas, contratos, gestores, listaContratos } = await carregar();

  const calcular = (itens: Pagina[]) =>
    itens.map((pg) => ({
      grupo: pg.grupo,
      nome: pg.nome,
      href: pg.href,
      observacao: pg.observacao ?? null,
      /** [posição em `usuarios`, motivo, dá para remover] */
      acessos: pessoas.reduce<[number, string, 'sim' | 'padrao' | null][]>((lista, pessoa, indice) => {
        const motivo = avaliar(pg, pessoa.dados);
        if (motivo) lista.push([indice, motivo, podeRemover(pg, pessoa.dados, motivo)]);
        return lista;
      }, []),
    }));

  const chave = (userId: string, contractId: string) => `${userId}:${contractId}`;
  const marcacoes = new Map(contratos.map((c) => [chave(c.userId, c.contractId), c]));
  const gestorDe = new Set(gestores.map((g) => chave(g.userId, g.contractId)));

  return {
    usuarios: pessoas.map(({ id, nome, setor }) => ({ id, nome, setor })),
    paginas: calcular(PAGINAS),
    controle: calcular(ACOES),
    colunasContrato: COLUNAS_CONTRATO,
    contratos: listaContratos.map((contratoAtual) => ({
      id: contratoAtual.id,
      nome: contratoAtual.name,
      centroCusto: contratoAtual.costCenter?.name ?? '',
      acessos: pessoas.reduce<{ usuario: number; marcas: string[]; admin: boolean; semPagina: boolean }[]>(
        (lista, pessoa, usuario) => {
          const { dados, id } = pessoa;
          if (dados.empreiteiro) return lista;
          if (dados.admin) {
            lista.push({ usuario, marcas: COLUNAS_CONTRATO, admin: true, semPagina: false });
            return lista;
          }
          const linha = marcacoes.get(chave(id, contratoAtual.id));
          const marcas: string[] = [];
          if (linha?.accessLiberado) marcas.push('Liberado');
          if (gestorDe.has(chave(id, contratoAtual.id))) marcas.push('Gestor');
          // As abas do contrato só valem com o Liberado.
          if (linha?.accessLiberado) {
            for (const [campo, rotulo] of ABAS_CONTRATO) if (linha[campo]) marcas.push(rotulo);
          }
          if (linha?.accessComprador) marcas.push('Comprador');
          if (marcas.length) {
            const semPagina = Boolean(linha?.accessLiberado) && !pode(dados, '/ponto/contratos');
            lista.push({ usuario, marcas, admin: false, semPagina });
          }
          return lista;
        },
        []
      ),
    })),
  };
}
