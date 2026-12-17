import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import {
  pathToModuleKey,
  PERMISSION_ACCESS_ACTION,
  PERMISSION_MODULE_CRUD_ACTIONS,
  PERMISSION_MODULE_KEYS_OPEN_ACCESS,
} from '@sistema-ponto/permission-modules';
import api from '@/lib/api';
import {
  AUTH_TOKEN_REFRESHED_EVENT,
  forceAuthRedirect,
  hasStoredAuthToken,
} from '@/lib/authSession';
import { resolveWorkflowApproverNameKey } from '@/lib/fluigWorkflowApproval';
import { isSociosDepartment, isSociosBlockedCollaborationPath } from '@/lib/sociosCollaborationAccess';
import { authService } from '@/lib/auth';
import { EMPREITEIROS_PATH, isEmpreiteiroAllowedPath } from '@/lib/postLoginPath';

type PermissionItem = { module: string; action: string };

const pk = pathToModuleKey;
const FLUIG_APROVADORES_CONTROLE_KEY = pk('/ponto/controle/gerenciar-aprovadores-fluig');

function resolveEmployeeDepartment(user: { employee?: { department?: string | null } | null } | null | undefined): string | undefined {
  const fromApi = user?.employee?.department;
  if (typeof fromApi === 'string' && fromApi.trim()) return fromApi.trim();
  try {
    const stored = authService.getUser()?.employee?.department;
    if (typeof stored === 'string' && stored.trim()) return stored.trim();
  } catch {
    // ignore
  }
  return undefined;
}

function normalizeDepartmentLabel(value?: string | null): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Mesma regra do backend (`position` case-insensitive). */
function isAdministratorPosition(position?: string | null): boolean {
  return normalizeDepartmentLabel(position) === 'administrador';
}

export function usePermissions() {
  const queryClient = useQueryClient();

  const {
    data: userData,
    isLoading: isLoadingUser,
    isError: isUserError,
    error: userError,
  } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me', {
        headers: {
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      });
      const body = res.data;
      // Mantém localStorage alinhado ao /auth/me (setor atualizado sem precisar relogar)
      if (body?.data && typeof window !== 'undefined') {
        try {
          const remember = Boolean(localStorage.getItem('token'));
          authService.setUser(body.data, remember);
        } catch {
          // ignore quota / private mode
        }
      }
      return body;
    },
    staleTime: 30_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: () => hasStoredAuthToken(),
    retry: (failureCount, error) => {
      const status = (error as { response?: { status?: number } })?.response?.status;
      if (status === 429 || status === 401 || status === 403) return false;
      return failureCount < 1;
    },
  });

  useEffect(() => {
    const refreshUser = () => {
      void queryClient.invalidateQueries({ queryKey: ['user'] });
      void queryClient.invalidateQueries({ queryKey: ['me-permissions'] });
    };

    window.addEventListener(AUTH_TOKEN_REFRESHED_EVENT, refreshUser);
    return () => window.removeEventListener(AUTH_TOKEN_REFRESHED_EVENT, refreshUser);
  }, [queryClient]);

  useEffect(() => {
    if (typeof window === 'undefined' || isLoadingUser) return;
    if (userData?.data) return;
    if (window.location.pathname.startsWith('/auth/')) return;

    const status = (userError as { response?: { status?: number } } | undefined)?.response?.status;

    if (!hasStoredAuthToken()) {
      forceAuthRedirect();
      return;
    }

    if (isUserError && (status === 401 || status === 403)) {
      forceAuthRedirect();
    }
  }, [isLoadingUser, isUserError, userData, userError]);

  const user = userData?.data;
  const userPosition = user?.employee?.position;
  const userDepartment = resolveEmployeeDepartment(user);
  const isAdministrator = isAdministratorPosition(userPosition);

  const { data: permissionData, isPending: permissionsPending } = useQuery({
    // Isola cache por usuário — evita flash de permissões do login anterior
    queryKey: ['me-permissions', user?.id ?? 'anonymous'],
    queryFn: async () => {
      const res = await api.get('/permissions/me');
      return res.data?.data;
    },
    enabled: !!user?.id,
  });

  const isLoading = isLoadingUser || (!!user?.id && permissionsPending);

  const allowedSet = new Set<string>(
    ((permissionData?.permissions || []) as PermissionItem[])
      .filter((p) => p.action === PERMISSION_ACCESS_ACTION)
      .map((p) => p.module)
  );
  const allowedActionSet = new Set<string>(
    ((permissionData?.permissions || []) as PermissionItem[]).map((p) => `${p.module}:${p.action}`)
  );

  const allowedContractIds: string[] = permissionData?.allowedContractIds ?? [];
  const allowedContractIdSet = new Set(allowedContractIds);
  const dpApprovalContractIds: string[] = permissionData?.dpApprovalContractIds ?? [];
  const dpApprovalContractIdSet = new Set(dpApprovalContractIds);
  const restrictedDpApprovalCostCenterIds: string[] =
    permissionData?.restrictedDpApprovalCostCenterIds ?? [];
  const restrictedDpApprovalCostCenterIdSet = new Set(restrictedDpApprovalCostCenterIds);
  const fdApprovalContractIds: string[] = permissionData?.fdApprovalContractIds ?? [];
  const fdApprovalContractIdSet = new Set(fdApprovalContractIds);
  const fuelApprovalContractIds: string[] = permissionData?.fuelApprovalContractIds ?? [];
  const fuelApprovalContractIdSet = new Set(fuelApprovalContractIds);
  const empreiteiroApprovalContractIds: string[] = permissionData?.empreiteiroApprovalContractIds ?? [];
  const espelhoNfApprovalCostCenterIds: string[] =
    permissionData?.espelhoNfApprovalCostCenterIds ?? [];
  const espelhoNfApprovalSeesAll = isAdministrator || !!permissionData?.isAdmin;
  const orcamentoUnlockCostCenterIds: string[] = permissionData?.orcamentoUnlockCostCenterIds ?? [];
  const gestorCostCenterIds: string[] = permissionData?.gestorCostCenterIds ?? [];
  const isUnbUser = !!permissionData?.isUnbUser;
  const unbCostCenterIds: string[] = permissionData?.unbCostCenterIds ?? [];
  /**
   * Escopo de estoque do /permissions/me.
   * `undefined` = ainda não veio da API; `null` = sem restrição; `string[]` = CCs liberados.
   */
  const stockAllowedCostCenterIds =
    isAdministrator || permissionData?.isAdmin
      ? null
      : permissionData && Object.prototype.hasOwnProperty.call(permissionData, 'stockAllowedCostCenterIds')
        ? ((permissionData as { stockAllowedCostCenterIds?: string[] | null }).stockAllowedCostCenterIds ??
          [])
        : undefined;
  const hideContractOrcamento = !!permissionData?.hideContractOrcamento;

  type ContractModuleFlagRow = {
    orcamento: boolean;
    ordemServico: boolean;
    producaoSemanal: boolean;
    pleitos: boolean;
    faturamento: boolean;
    resumo: boolean;
    fluig?: boolean;
    obras?: boolean;
    empreiteiros?: boolean;
    comprador?: boolean;
  };
  const contractModuleFlags: Record<string, ContractModuleFlagRow> =
    (permissionData?.contractModuleFlags as Record<string, ContractModuleFlagRow> | undefined) ?? {};

  const fluigApproverFullAccess =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    !!permissionData?.fluigApproverFullAccess;
  const fluigApproverNameKeys: string[] = permissionData?.fluigApproverNameKeys ?? [];
  const fluigApproverNameKeySet = new Set(fluigApproverNameKeys);
  const canManageFluigApproverViewers =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    !!permissionData?.canManageFluigApproverViewers;
  const canAccessFluigApproversRoute =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    allowedSet.has(FLUIG_APROVADORES_CONTROLE_KEY) ||
    fluigApproverNameKeys.length > 0;

  const canAccessFluigApprover = (nameKey: string) => {
    if (permissionsPending) return false;
    if (fluigApproverFullAccess) return true;
    return fluigApproverNameKeySet.has(resolveWorkflowApproverNameKey(nameKey));
  };

  const filterFluigApprovers = <T extends { nameKey: string }>(items: readonly T[]): T[] => {
    if (permissionsPending) return [];
    if (fluigApproverFullAccess) return [...items];
    return items.filter((item) => fluigApproverNameKeySet.has(item.nameKey));
  };

  const orcamentoModuleKey = pk('/ponto/orcamento');
  const hasOrdemServicoViaAnyAllowedContract = Object.values(contractModuleFlags).some(
    (f) => f?.ordemServico === true
  );

  const empreiteirosKey = pk(EMPREITEIROS_PATH);
  const isCredenciada = (user as { agent?: { agentType?: string } } | undefined)?.agent?.agentType === 'CREDENCIADA';
  const isLinkedEmpreiteiro =
    Boolean(user?.empreiteiro?.id) ||
    Boolean(user?.id && !user?.employee && !isAdministrator && !isCredenciada);

  const can = (moduleKey: string) => {
    if (isLinkedEmpreiteiro) {
      return moduleKey === empreiteirosKey;
    }
    if (isAdministrator || permissionData?.isAdmin) {
      return true;
    }
    return allowedSet.has(moduleKey);
  };
  const canAction = (moduleKey: string, action: string) => {
    if (isLinkedEmpreiteiro) {
      return moduleKey === empreiteirosKey && allowedActionSet.has(`${moduleKey}:${action}`);
    }
    if (isAdministrator || permissionData?.isAdmin) return true;
    return allowedActionSet.has(`${moduleKey}:${action}`);
  };
  /** Acesso ao módulo: `acesso` (coluna Ver) ou qualquer ação granular gravada. */
  const canAccessModule = (moduleKey: string) =>
    can(moduleKey) ||
    PERMISSION_MODULE_CRUD_ACTIONS.some((action) => canAction(moduleKey, action));

  /** Acesso a um contrato específico (requer módulo Contratos + autorização explícita). */
  const canAccessContract = (contractId: string) => {
    if (isAdministrator || permissionData?.isAdmin) return true;
    if (!can(pk('/ponto/contratos'))) return false;
    return allowedContractIdSet.has(contractId);
  };

  const isDepartmentPessoal = userDepartment?.toLowerCase().includes('departamento pessoal') || 
                               userDepartment?.toLowerCase().includes('pessoal');

  const isDepartmentProjetos = userDepartment?.toLowerCase().includes('projetos');

  const isDepartmentFinanceiro = userDepartment?.toLowerCase().includes('financeiro');

  const isDepartmentContabil = userDepartment?.toLowerCase().includes('contabil');

  const isDepartmentCompras = userDepartment?.toLowerCase().includes('compras');

  const isDepartmentJuridico =
    userDepartment?.toLowerCase().includes('jurídico') ||
    userDepartment?.toLowerCase().includes('juridico');

  const contratosLicitacoesDept = normalizeDepartmentLabel(userDepartment);
  const isDepartmentContratosLicitacoes =
    contratosLicitacoesDept.includes('contratos e licitacoes') ||
    contratosLicitacoesDept.includes('licitacao');

  const isDepartmentSocios = isSociosDepartment(userDepartment);
  /**
   * Chat, agenda, flow e tasks (kanban) — ocultos/bloqueados só para quem tem
   * setor «Sócios» no cadastro do funcionário. Enquanto o usuário carrega, não libera
   * (evita flash dos atalhos para Sócios).
   */
  const canAccessCollaborationTools =
    !isLoadingUser && !!user && !isDepartmentSocios && !isLinkedEmpreiteiro;
  /** Drive: liberado para todos (inclusive Sócios), exceto empreiteiro vinculado. */
  const canAccessDrive = !isLoadingUser && !!user && !isLinkedEmpreiteiro;

  const employeesKey = pk('/ponto/funcionarios');
  const contractsKey = pk('/ponto/contratos');
  /** Ações granulares persistidas além do `acesso` do módulo (matriz Ver/Criar/Editar/Excluir). */
  const EMPLOYEE_MODULE_CRUD = ['ver', 'criar', 'editar', 'excluir'] as const;
  const isElevatedUser = isAdministrator || !!permissionData?.isAdmin;
  const hasEmployeeAcesso = can(employeesKey);
  /**
   * Com matriz granular, o salvamento ainda grava `acesso` no módulo (payload base).
   * Nesse caso o `acesso` não pode liberar criar/excluir — só as linhas `ponto_funcionarios:criar` etc.
   * Cadastro antigo: só `acesso`, sem linhas CRUD → mantém comportamento de “módulo inteiro”.
   */
  const hasEmployeeGranular =
    !isElevatedUser &&
    EMPLOYEE_MODULE_CRUD.some((a) => allowedActionSet.has(`${employeesKey}:${a}`));
  /** Qualquer permissão no módulo (rota / botões da lista). */
  const canAccessEmployeesModule =
    hasEmployeeAcesso ||
    canAction(employeesKey, 'ver') ||
    canAction(employeesKey, 'criar') ||
    canAction(employeesKey, 'editar') ||
    canAction(employeesKey, 'excluir');

  const canViewEmployees = hasEmployeeGranular
    ? EMPLOYEE_MODULE_CRUD.some((a) => canAction(employeesKey, a))
    : hasEmployeeAcesso;
  const canCreateEmployees = hasEmployeeGranular
    ? canAction(employeesKey, 'criar')
    : hasEmployeeAcesso;
  const canEditEmployees = hasEmployeeGranular
    ? canAction(employeesKey, 'editar')
    : hasEmployeeAcesso;
  const canDeleteEmployees = hasEmployeeGranular
    ? canAction(employeesKey, 'excluir')
    : hasEmployeeAcesso;

  /**
   * Contratos: mutações só com ação explícita (criar/editar/excluir).
   * A coluna «Ver» da matriz grava `acesso` (e/ou `ver`) — isso libera a tela,
   * mas NÃO pode liberar editar/excluir (bug antigo: só `acesso` = módulo inteiro).
   */
  const canCreateContracts = canAction(contractsKey, 'criar');
  const canEditContracts = canAction(contractsKey, 'editar');
  const canDeleteContracts = canAction(contractsKey, 'excluir');

  /** Rescisão / alteração função-salário: admin, equipe DP (gerenciar), Controle «criar solicitações restritas» ou Gestor DP no contrato/CC. */
  const canCreateSensitiveDpRequestType = (
    contractId: string | null | undefined,
    relatedContractIds?: string[]
  ) => {
    if (isAdministrator || permissionData?.isAdmin) return true;
    if (can(pk('/ponto/gerenciar-solicitacoes-dp'))) return true;
    if (can(pk('/ponto/controle/criar-tipos-restritos-dp'))) return true;
    const ids = relatedContractIds?.length ? relatedContractIds : contractId ? [contractId] : [];
    return ids.some((id) => dpApprovalContractIdSet.has(id));
  };

  const canApproveRestrictedDpRequests =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/aprovar-solicitacoes-restritas-dp'));

  /** Tela / API de aprovações DP (Solicitações Internas): permissão Controle ou legada.
   * Ser gestor de contrato libera RM/OC, mas não esta aba. */
  const canAccessDpApproverPages =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    canApproveRestrictedDpRequests ||
    can(pk('/ponto/controle/aprovar-solicitacoes-dp'));

  /** Aprovação de FD: admin, ou permissão Controle + ao menos um contrato/CC liberado. */
  const canApproveFd =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    (can(pk('/ponto/controle/aprovar-fichas-demanda')) && fdApprovalContractIds.length > 0);

  /** Bloco «Espelhos da Nota Fiscal» na tela de Aprovações: aprovação pelo Controle. */
  const canApproveEspelhoNf =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/aprovar-espelho-nf'));

  /** Destrancar orçamento + FD: administrador ou Controle → Aprovações → Destrancar orçamento e FD no centro de custo. */
  const canUnlockOrcamento = (costCenterId: string | null | undefined) =>
    isAdministrator ||
    !!permissionData?.isAdmin ||
    (!!costCenterId &&
      can(pk('/ponto/controle/destrancar-orcamento-fd')) &&
      orcamentoUnlockCostCenterIds.includes(String(costCenterId)));

  /**
   * Aprovar/devolver medições de entrega e aditivos de empreita: só o gestor do centro de custo
   * (coluna «Gestor» em Contratos) e o administrador. O backend filtra a fila pelos centros de custo dele.
   */
  const canApproveEmpreiteiroDaily =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    dpApprovalContractIds.length > 0 ||
    (can(pk('/ponto/controle/aprovar-medicoes-empreita')) && empreiteiroApprovalContractIds.length > 0);

  const canApproveOcCompras =
    isAdministrator || !!permissionData?.isAdmin || can(pk('/ponto/controle/aprovar-oc-compras'));
  /** Fluxo de OC (Suprimentos › Ordens de Compra). Admin: os dois. Nenhum marcado: só Conecta. */
  const ocFluxoAdmin = isAdministrator || !!permissionData?.isAdmin;
  const ocFluxoTotvs = ocFluxoAdmin || can(pk('/ponto/controle/oc-fluxo-totvs'));
  const ocFluxoConecta =
    ocFluxoAdmin || can(pk('/ponto/controle/oc-fluxo-conecta')) || !ocFluxoTotvs;
  const canApproveOcDiretoria =
    isAdministrator || !!permissionData?.isAdmin || can(pk('/ponto/controle/aprovar-oc-diretoria'));
  const hasLegacyRmApproveControle =
    !isAdministrator &&
    !permissionData?.isAdmin &&
    can(pk('/ponto/controle/aprovar-requisicoes-materiais'));
  /** Aprovação OC fase gestor: somente gestor do contrato (coluna Gestor) ou admin. */
  const canApproveOcGestor =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    dpApprovalContractIds.length > 0;
  const canApproveOc = canApproveOcCompras || canApproveOcDiretoria || canApproveOcGestor;

  /** Ações por aba do fluxo de OC (Controle). Admin libera todas. */
  const canActOcAttachBoleto =
    isAdministrator || !!permissionData?.isAdmin || can(pk('/ponto/controle/oc-anexar-boleto'));
  const canActOcPayment =
    isAdministrator || !!permissionData?.isAdmin || can(pk('/ponto/controle/oc-pagamento'));
  const canActOcValidateProof =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/oc-validar-comprovante'));
  const canActOcProofCorrection =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/oc-corrigir-comprovante'));
  const canActOcAttachNf =
    isAdministrator || !!permissionData?.isAdmin || can(pk('/ponto/controle/oc-anexar-nf'));
  const canActOcCorrection =
    isAdministrator || !!permissionData?.isAdmin || can(pk('/ponto/controle/oc-correcao'));
  /** Controle: devolver item da OC à RM. */
  const canReturnOcItemToRmPermission =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/oc-devolver-item-rm'));

  /** Controle — Gestão de OS (manutenção predial). */
  const canGestaoOsAnalisar =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/gestao-os-analisar'));
  const canGestaoOsExecutar =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/gestao-os-executar'));
  const canGestaoOsEncerrar =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/gestao-os-encerrar'));
  const canGestaoOsCadastros =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    canAccessModule(pk('/ponto/sistema-gestao-os/locais')) ||
    canAccessModule(pk('/ponto/sistema-gestao-os/estrutura')) ||
    canAccessModule(pk('/ponto/sistema-gestao-os/equipamentos')) ||
    canAccessModule(pk('/ponto/sistema-gestao-os/tipos-servico')) ||
    canAccessModule(pk('/ponto/sistema-gestao-os/equipes'));

  /** Aprovação de RMs: gestor por contrato ou permissão legada Controle. */
  const canApproveMaterialRequests =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    dpApprovalContractIds.length > 0 ||
    can(pk('/ponto/controle/aprovar-requisicoes-materiais'));

  /**
   * Escopo de centros de custo do gestor de contrato.
   * undefined = sem filtro (admin ou permissão legada Controle).
   * string[] = centros de custo dos contratos em que é gestor.
   */
  /** Gestor UNB: o backend já restringe a fila. Filtrar de novo por id do contrato escondia RM/OC UNB. */
  const skipGestorCostCenterClientFilter = isUnbUser || unbCostCenterIds.length > 0;

  const rmGestorScopedCostCenterIds: string[] | undefined =
    isAdministrator || !!permissionData?.isAdmin
      ? undefined
      : hasLegacyRmApproveControle
        ? undefined
        : dpApprovalContractIds.length > 0
          ? skipGestorCostCenterClientFilter
            ? undefined
            : gestorCostCenterIds
          : undefined;

  const ocGestorScopedCostCenterIds: string[] | undefined =
    isAdministrator || !!permissionData?.isAdmin
      ? undefined
      : dpApprovalContractIds.length > 0
        ? skipGestorCostCenterClientFilter
          ? undefined
          : gestorCostCenterIds
        : undefined;

  /** Alias legado — mesmo escopo da RM (aprovação por contrato). */
  const gestorScopedCostCenterIds = rmGestorScopedCostCenterIds;

  /** Bloco «Fila de Abastecimento» na tela de Aprovações (permissão Controle + contratos). */
  const canApproveFuel =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    (can(pk('/ponto/controle/aprovar-combustivel')) && fuelApprovalContractIds.length > 0);

  /** Custos/valores nos cards do Kanban (permissão Controle ou admin). */
  const canViewKanbanValues =
    isAdministrator ||
    !!permissionData?.isAdmin ||
    can(pk('/ponto/controle/ver-valores-kanban'));


  /**
   * Página Orçamentos: exige o módulo liberado na matriz Acesso.
   * Quais contratos aparecem para criar/importar orçamentos continua dependendo dos contratos liberados.
   */
  const canAccessOrcamentoRoutePage =
    isElevatedUser ||
    can(orcamentoModuleKey) ||
    canAccessModule(orcamentoModuleKey);

  /**
   * Página Relatórios Fotográficos: exige o módulo liberado na matriz Acesso.
   * Contratos exibidos = contratos com Liberado (igual a FD e Orçamentos).
   */
  const relatoriosFotograficosKey = pk('/ponto/relatorios-fotograficos');
  const canAccessRelatoriosFotograficosPage =
    isElevatedUser || can(relatoriosFotograficosKey) || canAccessModule(relatoriosFotograficosKey);

  /**
   * Tela global «Ordem de Serviço»:
   * exige Ver/acesso do módulo na aba Acesso + checklist O.S. em pelo menos um contrato liberado.
   * (Antes ignorava a matriz Acesso e liberava só com Contratos + flag O.S.)
   */
  const canAccessOsRoutePage =
    isElevatedUser ||
    (can(pk('/ponto/andamento-da-os')) &&
      can(pk('/ponto/contratos')) &&
      hasOrdemServicoViaAnyAllowedContract);

  /**
   * Recebimento de entregas:
   * exige Ver/acesso do módulo na aba Acesso + ao menos um contrato liberado.
   */
  const canAccessRecebimentoEntregasRoutePage =
    isElevatedUser ||
    (can(pk('/ponto/recebimento-entregas')) &&
      can(pk('/ponto/contratos')) &&
      allowedContractIds.length > 0);

  /** Métricas → Relatórios de Contrato: só a linha da matriz, sem herdar Contratos. */
  const relatoriosContratoKey = pk('/ponto/metricas/relatorios-contrato');
  const canAccessRelatoriosContratoPage =
    isElevatedUser ||
    can(relatoriosContratoKey) ||
    PERMISSION_MODULE_CRUD_ACTIONS.some((action) => canAction(relatoriosContratoKey, action));

  const licitacoesKey = pk('/ponto/licitacoes');
  const licitacoesPncpKey = pk('/ponto/licitacoes-pncp');
  /**
   * Licitações / Banco CATs: matriz Acesso, coluna Ver, ou setor «Contratos e Licitações».
   * PNCP entra na mesma família (consulta pública do mesmo time).
   */
  const canAccessLicitacoesPage =
    isElevatedUser ||
    isDepartmentContratosLicitacoes ||
    canAccessModule(licitacoesKey) ||
    canAccessModule(licitacoesPncpKey);

  const canAccessContractOrdemServicoTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return (
      canAccessContract(contractId) && contractModuleFlags[contractId]?.ordemServico === true
    );
  };

  const canAccessContractProducaoSemanalTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return (
      canAccessContract(contractId) && contractModuleFlags[contractId]?.producaoSemanal === true
    );
  };

  const canAccessContractOrcamentoTab = (contractId: string) => {
    if (hideContractOrcamento) return false;
    if (isElevatedUser) return true;
    // Como Caixinha/FD: contratos visíveis = Liberado na aba Contratos.
    return allowedContractIdSet.has(contractId);
  };

  /** Relatórios do contrato: módulo Relatórios Fotográficos (Acesso) + contrato Liberado. Reuniões seguem o Liberado. */
  const canAccessContractRelatoriosTab = (contractId: string) =>
    isElevatedUser || (canAccessRelatoriosFotograficosPage && canAccessContract(contractId));

  const canAccessContractReunioesTab = (contractId: string) =>
    isElevatedUser || canAccessContract(contractId);

  const canAccessContractPleitosTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return canAccessContract(contractId) && contractModuleFlags[contractId]?.pleitos === true;
  };

  const canAccessContractFaturamentoTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return canAccessContract(contractId) && contractModuleFlags[contractId]?.faturamento === true;
  };

  const canAccessContractFluigTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return canAccessContract(contractId) && contractModuleFlags[contractId]?.fluig === true;
  };

  /** Aba «Empreiteiros» do contrato: coluna própria na matriz de contratos. */
  const canAccessContractEmpreiteirosTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return canAccessContract(contractId) && contractModuleFlags[contractId]?.empreiteiros === true;
  };

  const canAccessContractObrasTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return canAccessContract(contractId) && contractModuleFlags[contractId]?.obras === true;
  };

  const canAccessContractResumoTab = (contractId: string) => {
    if (isElevatedUser) return true;
    return canAccessContract(contractId) && contractModuleFlags[contractId]?.resumo === true;
  };

  /** Gestor do contrato (coluna Gestor): libera as abas Controle Geral e Dados. */
  const isContractGestor = (contractId: string) =>
    isElevatedUser || (canAccessContract(contractId) && dpApprovalContractIdSet.has(contractId));

  const finalPermissions = {
    canAccessPayroll: can(pk('/ponto/folha-pagamento')) || can(pk('/relatorios/alocacao')),
    /** Acesso ao módulo Funcionários (inclui granularidade definida na tela de permissões). */
    canManageEmployees: canAccessEmployeesModule,
    canViewEmployees,
    canCreateEmployees,
    canEditEmployees,
    canDeleteEmployees,
    canViewReports: can(pk('/ponto/dashboard')),
    canManageVacations:
      can(pk('/ponto/gerenciar-ferias')) ||
      can(pk('/ponto/ferias')) ||
      can(pk('/ponto/gerenciar-feriados')),
    canManageAbsences:
      can(pk('/ponto/atestados')) || can(pk('/ponto/gerenciar-atestados')),
    canManageBankHours: can(pk('/ponto/banco-horas')),
    canViewBirthdays: true,
    canRegisterTime: !isLinkedEmpreiteiro,
    canViewDashboard: can(pk('/ponto/dashboard')),
    canCreateContracts,
    canEditContracts,
    canDeleteContracts,
  };

  return {
    user,
    isLinkedEmpreiteiro,
    isAuthenticated: !!user,
    userPosition,
    userDepartment,
    isAdministrator,
    isElevatedUser,
    isDepartmentPessoal,
    isDepartmentProjetos,
    isDepartmentFinanceiro,
    isDepartmentContabil,
    isDepartmentCompras,
    isDepartmentJuridico,
    isDepartmentContratosLicitacoes,
    isDepartmentSocios,
    canAccessCollaborationTools,
    canAccessDrive,
    permissions: finalPermissions,
    can,
    canAction,
    canAccessModule,
    allowedContractIds,
    dpApprovalContractIds,
    restrictedDpApprovalCostCenterIds,
    restrictedDpApprovalCostCenterIdSet,
    fdApprovalContractIds,
    fdApprovalContractIdSet,
    fuelApprovalContractIds,
    fuelApprovalContractIdSet,
    empreiteiroApprovalContractIds,
    espelhoNfApprovalCostCenterIds,
    espelhoNfApprovalSeesAll,
    canApproveRestrictedDpRequests,
    gestorCostCenterIds,
    isUnbUser,
    unbCostCenterIds,
    stockAllowedCostCenterIds,
    gestorScopedCostCenterIds,
    ocGestorScopedCostCenterIds,
    canCreateSensitiveDpRequestType,
    canAccessDpApproverPages,
    canApproveFd,
    canApproveEspelhoNf,
    canUnlockOrcamento,
    canApproveEmpreiteiroDaily,
    canApproveOc,
    canApproveOcCompras,
    canApproveOcDiretoria,
    canApproveOcGestor,
    ocFluxoConecta,
    ocFluxoTotvs,
    canActOcAttachBoleto,
    canActOcPayment,
    canActOcValidateProof,
    canActOcProofCorrection,
    canActOcAttachNf,
    canActOcCorrection,
    canReturnOcItemToRmPermission,
    canGestaoOsAnalisar,
    canGestaoOsExecutar,
    canGestaoOsEncerrar,
    canGestaoOsCadastros,
    canApproveMaterialRequests,
    canApproveFuel,
    canViewKanbanValues,
    canAccessContract,
    contractModuleFlags,
    canAccessOrcamentoRoutePage,
    canAccessRelatoriosFotograficosPage,
    canAccessOsRoutePage,
    canAccessRecebimentoEntregasRoutePage,
    canAccessRelatoriosContratoPage,
    canAccessLicitacoesPage,
    canAccessContractOrcamentoTab,
    canAccessContractRelatoriosTab,
    canAccessContractReunioesTab,
    canAccessContractPleitosTab,
    canAccessContractFaturamentoTab,
    canAccessContractFluigTab,
    canAccessContractEmpreiteirosTab,
    canAccessContractObrasTab,
    canAccessContractResumoTab,
    isContractGestor,
    canAccessContractOrdemServicoTab,
    canAccessContractProducaoSemanalTab,
    fluigApproverFullAccess,
    fluigApproverNameKeys,
    canManageFluigApproverViewers,
    canAccessFluigApproversRoute,
    canAccessFluigApprover,
    filterFluigApprovers,
    isLoading,
    canAccessPayroll: finalPermissions.canAccessPayroll,
    canManageEmployees: finalPermissions.canManageEmployees,
    canViewReports: finalPermissions.canViewReports,
    canManageVacations: finalPermissions.canManageVacations,
    canManageAbsences: finalPermissions.canManageAbsences,
    canManageBankHours: finalPermissions.canManageBankHours,
    canViewBirthdays: finalPermissions.canViewBirthdays,
    canRegisterTime: finalPermissions.canRegisterTime,
    canViewDashboard: finalPermissions.canViewDashboard,
    canCreateContracts: finalPermissions.canCreateContracts,
    canEditContracts: finalPermissions.canEditContracts,
    canDeleteContracts: finalPermissions.canDeleteContracts,
    canViewEmployees: finalPermissions.canViewEmployees,
    canCreateEmployees: finalPermissions.canCreateEmployees,
    canEditEmployees: finalPermissions.canEditEmployees,
    canDeleteEmployees: finalPermissions.canDeleteEmployees,
  };
}

export function useRoutePermission(route: string) {
  const {
    permissions,
    isLoading,
    isElevatedUser,
    isDepartmentPessoal,
    isDepartmentProjetos,
    isDepartmentFinanceiro,
    isDepartmentContabil,
    isDepartmentCompras,
    isDepartmentJuridico,
    canAccessCollaborationTools,
    isLinkedEmpreiteiro,
    can,
    canAccessModule,
    canAccessContract,
    dpApprovalContractIds,
    canApproveRestrictedDpRequests,
    canApproveFd,
    canApproveFuel,
    canApproveEspelhoNf,
    canApproveOc,
    canApproveMaterialRequests,
    canApproveEmpreiteiroDaily,
    canAccessOrcamentoRoutePage,
    canAccessRelatoriosFotograficosPage,
    canAccessOsRoutePage,
    canAccessRecebimentoEntregasRoutePage,
    canAccessRelatoriosContratoPage,
    canAccessLicitacoesPage,
    fluigApproverNameKeys,
    canAccessFluigApproversRoute,
  } = usePermissions();

  const OPEN_ACCESS = new Set(PERMISSION_MODULE_KEYS_OPEN_ACCESS);

  if (isLoading) {
    return { hasAccess: false, isLoading: true, canAccessContract };
  }

  if (isLinkedEmpreiteiro) {
    return {
      hasAccess: isEmpreiteiroAllowedPath(route),
      isLoading: false,
      canAccessContract,
    };
  }

  // Setor Sócios: sem chat, agenda, flow nem tasks (o Drive fica liberado), nem as páginas gerais bloqueadas
  if (!canAccessCollaborationTools && isSociosBlockedCollaborationPath(route)) {
    return { hasAccess: false, isLoading: false, canAccessContract };
  }

  // Drive / Kanban / Flow: liberados para qualquer usuário autenticado (exceto Sócios acima)
  if (OPEN_ACCESS.has(pk(route))) {
    if (isLinkedEmpreiteiro) {
      return { hasAccess: false, isLoading: false, canAccessContract };
    }
    return { hasAccess: true, isLoading: false, canAccessContract };
  }

  const isAdministrator = isElevatedUser;

  const routePermissions: Record<string, boolean> = {
    '/ponto': !isLinkedEmpreiteiro && (isAdministrator || permissions.canRegisterTime),
    '/ponto/painel-do-sistema': isAdministrator || permissions.canViewDashboard,
    '/ponto/agenda': canAccessCollaborationTools,
    '/ponto/conversas': canAccessCollaborationTools,
    /** Fallback se o dist de permission-modules estiver desatualizado (OPEN_ACCESS). */
    '/ponto/central-de-ajuda': !isLinkedEmpreiteiro,
    /**
     * Aprovações: a página aparece para quem precisa decidir algum bloco.
     * Fichas de Demanda: só Controle → Aprovar Fichas de Demanda + contratos (não usa Gestor).
     */
    '/ponto/aprovacoes':
      isAdministrator ||
      canApproveRestrictedDpRequests ||
      can(pk('/ponto/controle/aprovar-solicitacoes-dp')) ||
      canApproveFd ||
      canApproveEspelhoNf ||
      canApproveFuel ||
      canApproveOc ||
      canApproveMaterialRequests ||
      canApproveEmpreiteiroDaily,
    '/ponto/funcionarios': isAdministrator || permissions.canManageEmployees,
    '/ponto/aniversariantes': isAdministrator || can(pk('/ponto/aniversariantes')),
    '/ponto/seguranca-do-trabalho': isAdministrator || can(pk('/ponto/seguranca-do-trabalho')),
    '/ponto/solicitacoes-fluig': isAdministrator || can(pk('/ponto/solicitacoes-fluig')),
    '/ponto/atestados': isAdministrator || can(pk('/ponto/atestados')),
    '/ponto/gerenciar-atestados': isAdministrator || can(pk('/ponto/gerenciar-atestados')),
    '/ponto/solicitacoes': isAdministrator || can(pk('/ponto/solicitacoes')),
    '/ponto/gerenciar-solicitacoes': isAdministrator || can(pk('/ponto/gerenciar-solicitacoes')),
    '/ponto/solicitacoes-gerais': isAdministrator || can(pk('/ponto/solicitacoes-dp')),
    '/ponto/gerenciar-solicitacoes-gerais':
      isAdministrator || can(pk('/ponto/gerenciar-solicitacoes-dp')),
    '/ponto/gerenciar-solicitacoes-adm-tst':
      isAdministrator || can(pk('/ponto/gerenciar-solicitacoes-adm-tst')),
    '/ponto/solicitacoes-contabilidade':
      isAdministrator || isDepartmentPessoal || can(pk('/ponto/solicitacoes-contabilidade')),
    '/ponto/dp-contabilidade': isAdministrator || can(pk('/ponto/dp-contabilidade')),
    '/ponto/ferias': isAdministrator || can(pk('/ponto/ferias')),
    '/ponto/gerenciar-ferias': isAdministrator || permissions.canManageVacations,
    '/ponto/gerenciar-feriados': isAdministrator || can(pk('/ponto/gerenciar-feriados')),
    '/ponto/banco-horas': isAdministrator || permissions.canManageBankHours,
    '/ponto/folha-pagamento': isAdministrator || permissions.canAccessPayroll,
    '/relatorios/alocacao': isAdministrator || permissions.canAccessPayroll,
    '/ponto/centros-custo': isAdministrator || canAccessModule(pk('/ponto/centros-custo')),
    '/ponto/locais-estoque': isAdministrator || canAccessModule(pk('/ponto/locais-estoque')),
    '/ponto/materiais-construcao': isAdministrator || canAccessModule(pk('/ponto/materiais-construcao')),
    '/ponto/andamento-da-os': canAccessOsRoutePage,
    '/ponto/meus-chamados': isAdministrator || can(pk('/ponto/meus-chamados')),
    /** Área reservada da localidade — mesmo público de Meus Chamados, escopo vem do backend. */
    '/ponto/meus-chamados/relatorios':
      isAdministrator ||
      can(pk('/ponto/meus-chamados')) ||
      can(pk('/ponto/sistema-gestao-os')) ||
      can(pk('/ponto/sistema-gestao-os/relatorios')) ||
      canAccessModule(pk('/ponto/sistema-gestao-os/locais')) ||
      canAccessModule(pk('/ponto/sistema-gestao-os/equipes')),
    '/ponto/auditoria': isAdministrator || can(pk('/ponto/auditoria')),
    '/ponto/sistema-gestao-os': isAdministrator || can(pk('/ponto/sistema-gestao-os')),
    '/ponto/sistema-gestao-os/planos':
      isAdministrator || can(pk('/ponto/sistema-gestao-os/planos')),
    '/ponto/sistema-gestao-os/demonstrativo':
      isAdministrator ||
      can(pk('/ponto/sistema-gestao-os')) ||
      can(pk('/ponto/sistema-gestao-os/relatorios')) ||
      can(pk('/ponto/controle/gestao-os-validar-orcamento')) ||
      can(pk('/ponto/controle/gestao-os-aprovar-orcamento')),
    '/ponto/sistema-gestao-os/previsoes':
      isAdministrator ||
      can(pk('/ponto/sistema-gestao-os')) ||
      can(pk('/ponto/sistema-gestao-os/relatorios')) ||
      can(pk('/ponto/controle/gestao-os-validar-orcamento')) ||
      can(pk('/ponto/controle/gestao-os-aprovar-orcamento')),
    '/ponto/sistema-gestao-os/integracao-bi': isAdministrator,
    '/ponto/sistema-gestao-os/acervo':
      isAdministrator ||
      can(pk('/ponto/sistema-gestao-os')) ||
      can(pk('/ponto/sistema-gestao-os/relatorios')) ||
      can(pk('/ponto/controle/gestao-os-validar-orcamento')) ||
      can(pk('/ponto/controle/gestao-os-aprovar-orcamento')),
    '/ponto/sistema-gestao-os/painel':
      isAdministrator ||
      can(pk('/ponto/sistema-gestao-os')) ||
      can(pk('/ponto/sistema-gestao-os/relatorios')) ||
      can(pk('/ponto/controle/gestao-os-validar-orcamento')) ||
      can(pk('/ponto/controle/gestao-os-aprovar-orcamento')),
    '/ponto/sistema-gestao-os/referencias':
      isAdministrator ||
      can(pk('/ponto/sistema-gestao-os')) ||
      can(pk('/ponto/controle/gestao-os-validar-orcamento')) ||
      can(pk('/ponto/controle/gestao-os-aprovar-orcamento')),
    '/ponto/sistema-gestao-os/relatorios':
      isAdministrator || can(pk('/ponto/sistema-gestao-os/relatorios')),
    '/ponto/sistema-gestao-os/locais':
      isAdministrator || canAccessModule(pk('/ponto/sistema-gestao-os/locais')),
    '/ponto/sistema-gestao-os/estrutura':
      isAdministrator || canAccessModule(pk('/ponto/sistema-gestao-os/estrutura')),
    '/ponto/sistema-gestao-os/equipamentos':
      isAdministrator || canAccessModule(pk('/ponto/sistema-gestao-os/equipamentos')),
    '/ponto/sistema-gestao-os/tipos-servico':
      isAdministrator || canAccessModule(pk('/ponto/sistema-gestao-os/tipos-servico')),
    '/ponto/sistema-gestao-os/equipes':
      isAdministrator || canAccessModule(pk('/ponto/sistema-gestao-os/equipes')),
    '/ponto/sistema-gestao-os/orcamentos':
      isAdministrator ||
      canAccessModule(pk('/ponto/controle/gestao-os-validar-orcamento')) ||
      canAccessModule(pk('/ponto/controle/gestao-os-aprovar-orcamento')) ||
      canAccessModule(pk('/ponto/controle/gestao-os-analisar')),
    '/ponto/sistema-gestao-os/credenciadas':
      isAdministrator || canAccessModule(pk('/ponto/sistema-gestao-os/credenciadas')),
    /** Cursos publicados ficam abertos a todo funcionário autenticado. */
    '/ponto/treinamentos': !isLinkedEmpreiteiro,
    '/ponto/treinamentos/administracao':
      isAdministrator || canAccessModule(pk('/ponto/treinamentos/administracao')),
    /** Parâmetros globais do ponto (cerca virtual) — apenas administradores. */
    '/ponto/configuracoes-ponto': isAdministrator,
    /** Relatório de quem abre cada página — apenas administradores. */
    '/ponto/acessos-por-pagina': isAdministrator,
    '/ponto/permissoes': true,
    '/ponto/perfis-acesso':
      isAdministrator || can(pk('/ponto/permissoes')) || can(pk('/ponto/controle/alterar-permissoes')),
    '/ponto/conversas-whatsapp': isAdministrator || !!isDepartmentProjetos,
    '/ponto/central-de-atendimentos': isAdministrator || !!isDepartmentProjetos,
    '/ponto/financeiro': isAdministrator || can(pk('/ponto/financeiro')),
    '/ponto/financeiro/analise-extrato':
      isAdministrator || can(pk('/ponto/financeiro/analise-extrato')),
    '/ponto/financeiro/gestao-solicitacoes':
      isAdministrator || can(pk('/ponto/financeiro/gestao-solicitacoes')),
    '/ponto/fluig/aprovacoes-workflow':
      isAdministrator || can(pk('/ponto/fluig/aprovacoes-workflow')),
    '/ponto/fluig/aprovadores': canAccessFluigApproversRoute,
    '/ponto/orcamento': canAccessOrcamentoRoutePage,
    '/ponto/orcamentos': canAccessOrcamentoRoutePage,
    '/ponto/contratos': isAdministrator || can(pk('/ponto/contratos')),
    '/ponto/relatorios-fotograficos': canAccessRelatoriosFotograficosPage,
    '/ponto/contratos/controle-geral': isAdministrator || can(pk('/ponto/contratos/controle-geral')),
    '/ponto/contratos/socios': isAdministrator || can(pk('/ponto/contratos/socios')),
    '/ponto/contratos/gastos-operacionais':
      isAdministrator || can(pk('/ponto/contratos/gastos-operacionais')),
    '/ponto/metricas/relatorios-contrato': canAccessRelatoriosContratoPage,
    // key estável (legado `ponto_metricas_ocs-boleto-pix`) — rota atualizada sem invalidar permissões no banco
    '/ponto/metricas/pagamentos-ocs':
      isAdministrator || can(pk('/ponto/metricas/ocs-boleto-pix')),
    '/ponto/metricas/previa-folha': isAdministrator || can(pk('/ponto/metricas/previa-folha')),
    '/ponto/metricas/relatorios-mensais': isAdministrator || can(pk('/ponto/metricas/relatorios-mensais')),
    '/ponto/metricas/previsao-custo-obra': isAdministrator || can(pk('/ponto/metricas/previsao-custo-obra')),
    '/ponto/metricas/controle-gennesis': isAdministrator || can(pk('/ponto/metricas/controle-gennesis')),
    '/ponto/metricas/analise-abastecimento': isAdministrator || can(pk('/ponto/metricas/analise-abastecimento')),
    '/ponto/metricas/agenda-pagamentos': isAdministrator || can(pk('/ponto/metricas/agenda-pagamentos')),
    '/ponto/metricas/previsao-custo-boletos': isAdministrator || can(pk('/ponto/metricas/previsao-custo-boletos')),
    '/ponto/pleitos-gerados': isAdministrator || can(pk('/ponto/pleitos-gerados')),
    '/ponto/aprovacao-fds': isAdministrator || can(pk('/ponto/aprovacao-fds')),
    '/ponto/cronogramas': isAdministrator || can(pk('/ponto/cronogramas')),
    '/ponto/diario-obra': isAdministrator || can(pk('/ponto/diario-obra')),
    '/ponto/caixinha': isAdministrator || can(pk('/ponto/caixinha')),
    '/ponto/recebimento-entregas': canAccessRecebimentoEntregasRoutePage,
    '/ponto/espelho-nf': isAdministrator || can(pk('/ponto/espelho-nf')),
    '/ponto/prestadores-servico':
      isAdministrator || canAccessModule(pk('/ponto/espelho-nf/prestadores-servico')),
    '/ponto/tomadores-servico':
      isAdministrator || canAccessModule(pk('/ponto/espelho-nf/tomadores-servico')),
    '/ponto/contas-bancarias':
      isAdministrator || canAccessModule(pk('/ponto/espelho-nf/contas-bancarias')),
    '/ponto/codigos-tributarios':
      isAdministrator || canAccessModule(pk('/ponto/espelho-nf/codigos-tributarios')),
    '/ponto/licitacoes': canAccessLicitacoesPage,
    '/ponto/licitacoes-pncp': canAccessLicitacoesPage,
    '/ponto/responsaveis-tecnicos': isAdministrator || can(pk('/ponto/responsaveis-tecnicos')),
    '/ponto/controle-contratos': isAdministrator || can(pk('/ponto/controle-contratos')),
    '/ponto/controle-anuidade': isAdministrator || can(pk('/ponto/controle-anuidade')),
    '/ponto/controle-pagamentos-art': isAdministrator || can(pk('/ponto/controle-pagamentos-art')),
    '/ponto/contratos/medicao': isAdministrator || can(pk('/ponto/contratos/medicao')),
    '/ponto/solicitar-materiais': isAdministrator || can(pk('/ponto/solicitar-materiais')),
    '/ponto/solicitar-ferramentas':
      isAdministrator || can(pk('/ponto/solicitar-ferramentas')),
    '/ponto/gerenciar-materiais': isAdministrator || can(pk('/ponto/gerenciar-materiais')),
    '/ponto/mapa-cotacao': isAdministrator || can(pk('/ponto/mapa-cotacao')),
    '/ponto/ordem-de-compra': isAdministrator || can(pk('/ponto/ordem-de-compra')),
    '/ponto/controle-entregas': isAdministrator || can(pk('/ponto/controle-entregas')),
    '/ponto/entregas-logistica': isAdministrator || can(pk('/ponto/entregas-logistica')),
    '/ponto/entrega-logistica': isAdministrator || can(pk('/ponto/entrega-logistica')),
    '/ponto/estoque': isAdministrator || can(pk('/ponto/estoque')),
    '/ponto/ajuste-estoque': isAdministrator || can(pk('/ponto/ajuste-estoque')),
    '/ponto/furo-estoque': isAdministrator || can(pk('/ponto/furo-estoque')),
    '/ponto/fds-aprovadas': isAdministrator || can(pk('/ponto/fds-aprovadas')),
    '/ponto/solicitacoes-combustivel':
      isAdministrator || can(pk('/ponto/solicitacoes-combustivel')),
    '/ponto/solicitacoes-reserva-veiculos':
      isAdministrator || can(pk('/ponto/solicitacoes-reserva-veiculos')),
    '/ponto/solicitacoes-ferramentas':
      isAdministrator || can(pk('/ponto/solicitacoes-ferramentas')),
    '/ponto/fornecedores': isAdministrator || canAccessModule(pk('/ponto/fornecedores')),
    '/ponto/veiculos': isAdministrator || canAccessModule(pk('/ponto/veiculos')),
    '/ponto/regioes-postos-combustivel':
      isAdministrator || canAccessModule(pk('/ponto/regioes-postos-combustivel')),
    '/ponto/reserva-veiculos': isAdministrator || can(pk('/ponto/reserva-veiculos')),
    '/ponto/solicitar-combustivel': isAdministrator || can(pk('/ponto/solicitar-combustivel')),
    '/ponto/condicoes-pagamento': isAdministrator || canAccessModule(pk('/ponto/condicoes-pagamento')),
    // Obras deixou de ser módulo da matriz de Acesso: o cadastro fica na aba Obras do contrato (permissão por contrato).
    '/ponto/obras': isAdministrator,
    '/ponto/empreiteiros': isAdministrator || can(pk('/ponto/empreiteiros')),
    '/ponto/natureza-orcamentaria': isAdministrator || canAccessModule(pk('/ponto/natureza-orcamentaria')),
    '/ponto/formularios': isAdministrator || canAccessModule(pk('/ponto/formularios')),
    '/ponto/noticias': isAdministrator || canAccessModule(pk('/ponto/noticias')),
    /** Respostas à Gennecy: só administrador. */
    '/ponto/avaliacoes-sistema': isAdministrator,
    '/ponto/juridico/processos': isAdministrator || can(pk('/ponto/juridico/processos-ativos')),
    '/ponto/juridico/processos/dashboard':
      isAdministrator || can(pk('/ponto/juridico/processos-ativos')),
    '/ponto/juridico/processos-ativos': isAdministrator || can(pk('/ponto/juridico/processos-ativos')),
    '/ponto/juridico/processos-ativos/dashboard':
      isAdministrator || can(pk('/ponto/juridico/processos-ativos')),
    '/ponto/juridico/solicitacoes-fluig':
      isAdministrator || can(pk('/ponto/juridico/solicitacoes-fluig')),
    '/ponto/financeiro/controle-financeiro':
      isAdministrator || can(pk('/ponto/financeiro/controle-financeiro')),
    '/ponto/controle-boletos':
      isAdministrator || can(pk('/ponto/controle-boletos')),
    '/ponto/controle-boletos/dashboard':
      isAdministrator || can(pk('/ponto/controle-boletos')),
    '/ponto/financeiro/receitas': isAdministrator || can(pk('/ponto/financeiro/receitas')),
    '/ponto/financeiro/espelhos-aprovados':
      isAdministrator || can(pk('/ponto/financeiro/espelhos-aprovados')),
    '/ponto/financeiro/controle-nfs':
      isAdministrator || can(pk('/ponto/financeiro/controle-nfs')),
    '/ponto/financeiro/nfs-recebidas':
      isAdministrator || can(pk('/ponto/financeiro/nfs-recebidas')),
  };

  return {
    hasAccess: routePermissions[route] ?? false,
    isLoading: false,
    canAccessContract,
  };
}
