'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import {
  buildGastosDetailRowsFromSheetRows,
  filterTotvsGastosDetailRowsForControleGeral,
  mergeControleGeralGastosDetailRows
} from './buildQueryGastosRows';
import { useGastosOperacionaisTotvsQuery } from './useGastosOperacionaisTotvsQuery';

/**
 * Dados do Custo e Faturamento (gastos TOTVS + planilha até 2024 + contratos), usados pelo módulo
 * e pelo Controladoria Gennesis.
 */
export interface ContractOverview {
  id: string;
  name: string;
  number: string;
  startDate: string;
  endDate: string;
  costCenter?: { id: string; code: string; name: string };
  valuePlusAddenda: number;
  qtdProducoesSemanais?: number;
  /** Valor bruto (NFs), todos os anos */
  faturamentoAcumulado: number;
  /** Valor bruto no ano do filtro (0 se filtro "Todos") */
  faturamentoAnual: number;
  /** Se false, a coluna anual deve exibir "—" */
  faturamentoAnualAplica?: boolean;
  totalProducaoSemanal: number;
  valorOrcado: number;
  pendenteFaturamento: number;
}

export function useCustoFaturamentoDados() {
  const [dataRefreshNonce, setDataRefreshNonce] = useState(0);

  const { data: overviewData } = useQuery({
    queryKey: ['contracts-overview', 'controle-geral-v2'],
    queryFn: async () => {
      const res = await api.get('/contracts/overview', {
        params: { skipAvailableYears: 1 }
      });
      return res.data;
    },
    staleTime: 5 * 60 * 1000
  });

  /** Prefetch do faturamento NFS em paralelo com TOTVS/planilha (mesma key do painel). */
  useQuery({
    queryKey: ['controle-geral-faturamento-by-contract-v24-conta-vinculada-total', [], [], 0],
    queryFn: async () => {
      const res = await api.get<{
        success: boolean;
        data?: {
          entries?: unknown[];
          recebidoMensalEntries?: unknown[];
        };
      }>('/controle-nfs/summary/faturamento-by-gastos-contract', {
        params: { refresh: 1 },
        timeout: 120_000
      });
      return {
        entries: res.data?.data?.entries ?? [],
        recebidoMensal: res.data?.data?.recebidoMensalEntries ?? []
      };
    },
    staleTime: 5 * 60 * 1000,
    retry: 1
  });

  /** Mesma query-key/processamento do módulo Gastos Operacionais (fonte TOTVS). */
  const {
    data: totvsGastosData,
    isLoading: loadingTotvsGastos,
    isFetching: fetchingTotvsGastos,
    isError: totvsGastosError,
    error: totvsGastosErrorObj,
    refetch: refetchTotvsGastos
  } = useGastosOperacionaisTotvsQuery();

  const {
    data: legacySheetData,
    isLoading: loadingLegacySheet,
    isFetching: fetchingLegacySheet,
    isError: legacySheetError,
    error: legacySheetErrorObj
  } = useQuery({
    queryKey: ['controle-geral-gastos-legacy-sheet-v19', dataRefreshNonce],
    queryFn: async () => {
      const refreshParams = dataRefreshNonce > 0 ? { refresh: 1 } : {};
      const sheetRes = await api.get<{
        success: boolean;
        data?: { rows?: string[][]; fetchedAt?: string };
      }>('/controle-nfs/sheet-data', {
        params: { sheetName: 'QUERY BASE DE GASTOS', ...refreshParams },
        timeout: 120_000
      });

      return {
        detailRows: buildGastosDetailRowsFromSheetRows(sheetRes.data?.data?.rows ?? []),
        fetchedAt: sheetRes.data?.data?.fetchedAt ?? new Date().toISOString()
      };
    },
    staleTime: 5 * 60 * 1000,
    retry: 1
  });

  const gastosDetailRows = useMemo(
    () =>
      mergeControleGeralGastosDetailRows(
        legacySheetData?.detailRows ?? [],
        totvsGastosData?.detailRows ?? []
      ),
    [legacySheetData?.detailRows, totvsGastosData?.detailRows]
  );

  const gastosNaturezaDetailRows = useMemo(
    () => filterTotvsGastosDetailRowsForControleGeral(totvsGastosData?.naturezaDetailRows ?? []),
    [totvsGastosData?.naturezaDetailRows]
  );

  const loadingGastos = loadingLegacySheet || loadingTotvsGastos;
  const refreshingGastos = fetchingLegacySheet || fetchingTotvsGastos;
  /** Só bloqueia o painel se as duas fontes falharem; aviso parcial vai na descrição. */
  const gastosError = Boolean(legacySheetError && totvsGastosError);
  const gastosFetchedAt = totvsGastosData?.fetchedAt ?? legacySheetData?.fetchedAt;
  const gastosErrorMessage = (() => {
    if (legacySheetError) {
      const err = legacySheetErrorObj as {
        response?: { data?: { message?: string } };
        message?: string;
      } | null;
      return (
        err?.response?.data?.message ??
        err?.message ??
        'Não foi possível carregar a planilha de gastos (até 2024).'
      );
    }
    if (totvsGastosError) {
      const err = totvsGastosErrorObj as {
        response?: { data?: { message?: string } };
        message?: string;
      } | null;
      return (
        err?.response?.data?.message ??
        err?.message ??
        'Não foi possível carregar os gastos TOTVS (a partir de 2025).'
      );
    }
    return 'Não foi possível carregar os gastos.';
  })();
  const gastosTotvsWarning = totvsGastosError
    ? 'A consulta ao TOTVS falhou. Os valores exibidos podem ser os últimos carregados.'
    : legacySheetError
      ? 'A consulta da planilha falhou. Os valores exibidos podem ser os últimos carregados.'
      : undefined;

  const rawList = (overviewData?.data ?? []) as ContractOverview[];

  const retry = () => {
    setDataRefreshNonce((n) => n + 1);
    void refetchTotvsGastos();
  };

  return {
    dataRefreshNonce,
    retry,
    gastosDetailRows,
    gastosNaturezaDetailRows,
    loadingGastos,
    refreshingGastos,
    gastosError,
    gastosFetchedAt,
    gastosErrorMessage,
    gastosTotvsWarning,
    rawList
  };
}
