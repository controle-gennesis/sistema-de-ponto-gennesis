'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ClipboardList, Download, ExternalLink, FileSpreadsheet, FileText, RotateCcw, Save, Truck, Wrench, X } from 'lucide-react';
import {
  exportarMapaCotacao,
  type MapaCotacaoExportFd,
  type MapaCotacaoExportFdSolicitado,
} from '@/lib/exportMapaCotacao';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { Loading } from '@/components/ui/Loading';
import { CadastroListLoading } from '@/components/ui/CadastroListSummary';
import { Modal } from '@/components/ui/Modal';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { downloadUploadFile } from '@/lib/downloadUploadFile';
import { diluirDescontoOc } from '@/lib/diluirDescontoOc';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { usePermissions } from '@/hooks/usePermissions';
import { PaymentConditionSelect, type PaymentConditionRow } from '@/components/oc/PaymentConditionSelect';
import {
  OC_NOTES_TOTVS_MAX,
  OC_PIX_KEY_TYPE_OPTIONS,
  OcCostCenterField,
  OcFilialField,
  OcStockLocationField,
  formatOcCostCenterLabel,
  getOcSupplierLabel,
} from '@/components/oc/OcPurchaseOrderFormFields';
import { searchOcSuppliers } from '@/components/oc/searchOcSuppliers';
import {
  TOTVS_FREIGHT_TYPES,
  TOTVS_OC_PAYMENT_AVISTA,
  TOTVS_OC_PAYMENT_AVISTA_LABEL,
  resolveTotvsFilialFromCostCenter,
} from '@/lib/ocTotvsDestination';
import { SingleSelectSearchDropdown } from '@/components/ui/SingleSelectSearchDropdown';
import {
  FinancialControlAttachmentsField,
  uploadNamedAttachments,
} from '@/components/financeiro/FinancialControlAttachmentsField';
import { MultiSelectSearchDropdown } from '@/components/ui/MultiSelectSearchDropdown';
import { StringSingleSelectDropdown } from '@/components/ui/StringSingleSelectDropdown';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { getListTableRowClassName } from '@/components/ui/listTableUi';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import {
  formatUnitPriceBr,
  maskCurrencyInputBrOrEmpty,
  maskUnitPriceInputBr,
  parseUnitPriceInputBr,
} from '@/lib/maskCurrencyBr';
import {
  materialItemLabel,
  materialProductCode,
  rmContractDisplay,
  rmOsDisplay,
  rmSolicitante,
} from '../gerenciar-materiais/_lib/display';
import { formatRmListDisplayId } from '../gerenciar-materiais/_lib/rmListDisplay';
import type { MaterialRequest as MaterialRequestBase } from '../gerenciar-materiais/_lib/types';
import {
  getCoveredRmItemIds,
  getRmItemCoverageCounts,
  rmHasOpenItemsForProcurement,
} from '@/lib/rmProcurementCoverage';
import { describeRmItemProcurementNote, type RmItemProcurementNote } from '@/lib/rmProcurementCoverage';
import { buildSupplierPaymentPrefill } from '@/lib/supplierPaymentPrefill';
import {
  FdPedidosResumoModal,
  statusOcResumo,
  RM_STATUS,
  fmtMoeda,
  ocsEnviadasTotvs,
  type ItemResumo,
  type OcPagaResumo,
} from '@/components/engenharia/FdPedidosResumoModal';
import {
  ocDestinationLabel,
  resolveOcDestinationFromCostCenter,
  type OcDestination,
} from '@/lib/ocTotvsDestination';

/**
 * Detalhamento do solicitante (observação do item da RM). Pedidos antigos da FD gravavam
 * "FD 1.1.1 — descrição" automaticamente: esse texto não é detalhamento e fica de fora.
 */
function detalhamentoSolicitante(item: { notes?: string | null; observation?: string | null }): string {
  const bruto = String(item.notes ?? item.observation ?? '').trim();
  if (!bruto) return '';
  return bruto
    .split(' | ')
    .map((p) => p.trim())
    .filter((p) => p && !/^FD\s+\S+\s+—\s/.test(p))
    .join(' | ');
}

type MaterialRequestItem = {
  id: string;
  status?: string | null;
  procurementNote?: RmItemProcurementNote | null;
  quantity: number;
  unit: string;
  observation?: string;
  notes?: string;
  /** Referência da RM (quanto deveria pagar) — só exibição no mapa, não vai pra OC. */
  unitPrice?: number | null;
  totalPrice?: number | null;
  avgPaidUnitPrice?: number | null;
  material: {
    id: string;
    name?: string | null;
    code?: string;
    sinapiCode?: string | null;
    description?: string;
    avgPaidUnitPrice?: number | null;
  };
};

function itemAvgPaidUnitPrice(item: MaterialRequestItem): number | null {
  const raw = item.avgPaidUnitPrice ?? item.material?.avgPaidUnitPrice ?? null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/** Valor unitário de referência da RM (média como padrão; pode ter sido alterado na solicitação). */
function itemReferenceUnitPrice(item: MaterialRequestItem): number | null {
  if (item.unitPrice != null && item.unitPrice !== undefined) {
    const fromRm = Number(item.unitPrice);
    if (Number.isFinite(fromRm) && fromRm >= 0) return Math.round(fromRm * 100) / 100;
  }
  return itemAvgPaidUnitPrice(item);
}

type MaterialRequest = MaterialRequestBase & {
  status: 'APPROVED' | string;
  items: MaterialRequestItem[];
};

type PurchaseOrderLite = {
  status: string;
  materialRequestId?: string;
  materialRequest?: { id?: string };
  supplierId?: string;
  supplier?: { id?: string };
  items?: Array<{ materialRequestItemId?: string | null }>;
};

type Supplier = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  bank?: string | null;
  agency?: string | null;
  account?: string | null;
  accountDigit?: string | null;
  pixKeyType?: string | null;
  pixKey?: string | null;
  tradeName?: string | null;
  cnpj?: string | null;
  state?: string | null;
};

type PurchaseOrderCreateInput = {
  materialRequestId: string;
  supplierId: string;
  items: Array<{
    materialRequestItemId?: string | null;
    materialId: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    notes?: string | null;
  }>;
  paymentType: string;
  paymentCondition: string;
  paymentDetails: string | undefined;
  notes: string | undefined;
  amountToPay: number;
  boletoAttachmentUrl?: string;
  boletoAttachmentName?: string;
};

function parseCurrencyBR(input: string): number | null {
  return parseUnitPriceInputBr(input);
}

function parseMapUnitPrice(input: string): number | null {
  return parseUnitPriceInputBr(input);
}

function formatCurrencyBR(v: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
}

/** Preço unitário da cotação: até 5 casas (ex. R$ 0,03230). */
function formatMapUnitPriceBR(v: number): string {
  return formatUnitPriceBr(v);
}

/** CNPJ (14 dígitos) ou CPF (11) do fornecedor com máscara; outro formato sai como está. */
function formatCnpjFornecedor(raw?: string | null): string {
  const txt = String(raw ?? '').trim();
  const d = txt.replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return txt;
}

function formatDateTimeBR(dateString: string) {
  return new Date(dateString).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

const mapFieldCls =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm tabular-nums text-gray-900 placeholder:text-gray-400 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

const mapClickDisplayCls =
  'mx-auto inline-flex h-8 min-w-[4.5rem] max-w-[8rem] items-center justify-center rounded-lg px-2 text-center text-sm font-medium tabular-nums text-gray-900 transition-colors hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 dark:text-gray-100 dark:hover:bg-gray-700/60';

const mapClickInputCls = `${mapFieldCls} mx-auto block max-w-[9.5rem] text-center`;

/**
 * Setas ↑/↓ nos valores do mapa: vai para a célula de cima/baixo da mesma coluna do fornecedor
 * (preços dos itens, depois Frete e Desconto). Devolve false quando não há célula naquela direção.
 */
function irParaValorVizinhoMapa(coluna: string, linha: number, delta: 1 | -1): boolean {
  const alvo = linha + delta;
  if (alvo < 0) return false;
  const td = document.querySelector<HTMLTableCellElement>(
    `td[data-map-price-col="${CSS.escape(coluna)}"][data-map-price-row="${alvo}"]`
  );
  if (!td) return false;
  const input = td.querySelector('input');
  if (input) {
    input.focus();
    input.select();
  } else {
    td.querySelector('button')?.click();
  }
  return true;
}

/** Setas ←/→ nos valores do mapa: vai para a célula do fornecedor ao lado, na mesma linha. */
function irParaValorAoLadoMapa(origem: HTMLElement, delta: 1 | -1): boolean {
  const td = origem.closest('td[data-map-price-row]');
  const linha = td?.closest('tr');
  if (!td || !linha) return false;
  const celulas = Array.from(linha.querySelectorAll<HTMLTableCellElement>('td[data-map-price-row]'));
  const alvo = celulas[celulas.indexOf(td as HTMLTableCellElement) + delta];
  if (!alvo) return false;
  const input = alvo.querySelector('input');
  if (input) {
    input.focus();
    input.select();
  } else {
    alvo.querySelector('button')?.click();
  }
  return true;
}

/** Trata as 4 setas numa célula de valor do mapa (↑/↓ mesma coluna, ←/→ fornecedor ao lado). */
function navegarComSetasMapa(
  e: React.KeyboardEvent<HTMLElement>,
  coluna: string | undefined,
  linha: number | undefined,
  antesDeSair?: () => void
): boolean {
  if (coluna == null || linha == null) return false;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    antesDeSair?.();
    irParaValorVizinhoMapa(coluna, linha, e.key === 'ArrowDown' ? 1 : -1);
    return true;
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    const origem = e.currentTarget;
    antesDeSair?.();
    irParaValorAoLadoMapa(origem, e.key === 'ArrowRight' ? 1 : -1);
    return true;
  }
  return false;
}

function MapFreightCell({
  value,
  onChange,
  ariaLabel,
  borderClassName = '',
  navColuna,
  navLinha,
}: {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  borderClassName?: string;
  /** Coluna (fornecedor) e linha (depois dos itens) para andar com as setas ↑/↓. */
  navColuna?: string;
  navLinha?: number;
}) {
  const amount = parseMapUnitPrice(value);
  const isEmpty = amount == null;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const showInput = isEmpty || editing;

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [editing]);

  const commit = (next = draft) => {
    onChange(next);
    setEditing(false);
  };

  const fillCls =
    'absolute inset-0 flex flex-col items-center justify-center px-2 bg-transparent';

  return (
    <td
      data-map-price-col={navColuna}
      data-map-price-row={navLinha}
      className={`relative h-px p-0 align-middle ${borderClassName}`}
    >
      {showInput ? (
        <div className={fillCls}>
          <input
            ref={inputRef}
            type="text"
            inputMode="numeric"
            aria-label={ariaLabel}
            value={draft}
            placeholder="R$ 0,00"
            onChange={(e) => setDraft(maskCurrencyInputBrOrEmpty(e.target.value))}
            onBlur={() => commit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraft(value);
                setEditing(false);
              } else {
                navegarComSetasMapa(e, navColuna, navLinha, () => commit());
              }
            }}
            className={mapClickInputCls}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          onKeyDown={(e) => {
            navegarComSetasMapa(e, navColuna, navLinha);
          }}
          className={`${fillCls} text-sm font-medium tabular-nums text-gray-900 transition-colors hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-500 dark:text-gray-100 dark:hover:bg-gray-700/40`}
          aria-label={ariaLabel}
          title="Clique para editar"
        >
          {formatCurrencyBR(amount!)}
        </button>
      )}
    </td>
  );
}

function MapSupplierPriceCell({
  value,
  onChange,
  ariaLabel,
  isWinner,
  quantity,
  borderClassName = '',
  navColuna,
  navLinha,
}: {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  isWinner: boolean;
  quantity: number;
  borderClassName?: string;
  /** Coluna (fornecedor) e linha (item) para andar entre os preços com as setas ↑/↓. */
  navColuna?: string;
  navLinha?: number;
}) {
  const unitPrice = parseMapUnitPrice(value);
  const isEmpty = unitPrice == null;
  const itemTotal = unitPrice == null ? null : unitPrice * quantity;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const showInput = isEmpty || editing;

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (!showInput) return;
    if (!editing && isEmpty) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [editing, showInput, isEmpty]);

  const commit = (next = draft) => {
    const parsed = parseMapUnitPrice(next);
    onChange(parsed == null ? '' : formatMapUnitPriceBR(parsed));
    setEditing(false);
  };

  const totalCls = isWinner
    ? 'text-xs font-medium tabular-nums text-emerald-600 dark:text-emerald-400/90'
    : 'text-xs tabular-nums text-gray-500 dark:text-gray-400';
  const unitCls = isWinner
    ? 'text-sm font-medium tabular-nums text-green-700 dark:text-green-300'
    : 'text-sm font-medium tabular-nums text-gray-900 dark:text-gray-100';
  const fillCls = `absolute inset-0 flex flex-col items-center justify-center gap-1 px-2 ${
    isWinner ? 'bg-green-50 dark:bg-green-950/35' : 'bg-transparent'
  }`;

  return (
    <td
      data-map-price-col={navColuna}
      data-map-price-row={navLinha}
      className={`relative h-px p-0 align-middle ${borderClassName} ${
        isWinner ? 'bg-green-50 dark:bg-green-950/35' : ''
      }`}
    >
      {showInput ? (
        <div className={fillCls}>
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            aria-label={ariaLabel}
            value={draft}
            placeholder="R$ 0,00"
            onChange={(e) => setDraft(maskUnitPriceInputBr(e.target.value))}
            onBlur={() => commit()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setDraft(value);
                setEditing(false);
              } else {
                navegarComSetasMapa(e, navColuna, navLinha, () => commit());
              }
            }}
            className={`${mapClickInputCls} ${
              isWinner
                ? 'border-green-300 text-green-800 dark:border-green-700 dark:text-green-200'
                : ''
            }`}
          />
          {(() => {
            const draftPrice = parseMapUnitPrice(draft);
            if (draftPrice == null) return null;
            return (
              <p className={totalCls}>{formatCurrencyBR(draftPrice * quantity)}</p>
            );
          })()}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            const n = parseMapUnitPrice(value);
            setDraft(n == null ? '' : maskUnitPriceInputBr(formatMapUnitPriceBR(n)));
            setEditing(true);
          }}
          onKeyDown={(e) => {
            navegarComSetasMapa(e, navColuna, navLinha);
          }}
          className={`${fillCls} transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-500 ${
            isWinner
              ? 'hover:bg-green-100/60 dark:hover:bg-green-900/40'
              : 'hover:bg-gray-50 dark:hover:bg-gray-700/40'
          }`}
          aria-label={ariaLabel}
          title="Clique para editar"
        >
          <span className={unitCls}>
            {unitPrice == null ? '—' : formatMapUnitPriceBR(unitPrice)}
          </span>
          <span className={totalCls}>
            {itemTotal == null ? '—' : formatCurrencyBR(itemTotal)}
          </span>
        </button>
      )}
    </td>
  );
}

function MapClickToEditNumber({
  value,
  min,
  max,
  onChange,
  ariaLabel,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (next: number) => void;
  ariaLabel: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [editing]);

  const commit = () => {
    const n = parseFloat(draft.replace(',', '.'));
    if (!Number.isNaN(n)) {
      onChange(Math.min(Math.max(n, min), max));
    }
    setEditing(false);
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={mapClickDisplayCls}
        aria-label={ariaLabel}
        title="Clique para editar"
      >
        {value}
      </button>
    );
  }

  return (
    <input
      ref={inputRef}
      type="number"
      min={min}
      max={max}
      step="any"
      aria-label={ariaLabel}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(String(value));
          setEditing(false);
        }
      }}
      className={`${mapClickInputCls} [appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none`}
    />
  );
}

const mapPaymentSegmentCls = (active: boolean) =>
  `w-full rounded-lg border px-3 py-2.5 text-center text-sm font-medium transition-colors focus:outline-none ${
    active
      ? 'border-red-600 bg-red-50 text-red-800 dark:border-red-500 dark:bg-red-950/40 dark:text-red-200'
      : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700/80'
  }`;

const mapLabelCls = 'mb-2 block text-sm font-medium text-gray-700 dark:text-gray-300';

const mapDestinationSegmentCls = (active: boolean, selectable = false) =>
  `w-full rounded-lg border px-3 py-2.5 text-center text-sm font-medium ${
    selectable ? 'cursor-pointer transition-colors hover:border-red-400' : 'cursor-default'
  } ${
    active
      ? 'border-red-600 bg-red-50 text-red-800 dark:border-red-500 dark:bg-red-950/40 dark:text-red-200'
      : 'border-gray-300 bg-gray-50 text-gray-500 dark:border-gray-600 dark:bg-gray-900/40 dark:text-gray-400'
  }`;

const OC_TYPE_AVISTA = 'AVISTA';
const OC_TYPE_BOLETO = 'BOLETO';
const OC_TYPE_CARTAO = 'CARTAO';

function paymentConditionDefault(paymentType: string): string {
  if (paymentType === OC_TYPE_AVISTA) return TOTVS_OC_PAYMENT_AVISTA;
  if (paymentType === OC_TYPE_CARTAO) return 'AVISTA';
  return 'BOLETO_30';
}

function maskCpfInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  return digits
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d)/, '$1.$2')
    .replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}

function maskCnpjInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

/** Celular BR: (DD) 9XXXX-XXXX */
function maskCelularInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 2) return digits.length ? `(${digits}` : '';
  if (digits.length <= 7) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function maskPixKeyByType(pixKeyType: string, raw: string): string {
  const type = pixKeyType.trim().toUpperCase();
  if (type === 'CPF') return maskCpfInput(raw);
  if (type === 'CNPJ') return maskCnpjInput(raw);
  if (type === 'CELULAR') return maskCelularInput(raw);
  return raw;
}

function pixKeyInputPlaceholder(pixKeyType: string): string {
  const type = pixKeyType.trim().toUpperCase();
  if (type === 'CPF') return '000.000.000-00';
  if (type === 'CNPJ') return '00.000.000/0001-00';
  if (type === 'CELULAR') return '(00) 90000-0000';
  return 'Informe a chave PIX';
}

function pixKeyInputMaxLength(pixKeyType: string): number | undefined {
  const type = pixKeyType.trim().toUpperCase();
  if (type === 'CPF') return 14;
  if (type === 'CNPJ') return 18;
  if (type === 'CELULAR') return 15;
  return undefined;
}

/** Descrição do orçamento como na lista de Orçamentos (nome sem o sufixo "(código)" final). */
function descricaoOrcamentoParaOc(nome: string | null | undefined): string {
  const n = String(nome || '').replace(/\s+/g, ' ').trim();
  return n.replace(/\s*\([^)]+\)\s*$/, '').trim() || n;
}

function emptyPaymentDraft(filial = '1') {
  return {
    paymentType: OC_TYPE_AVISTA,
    paymentCondition: paymentConditionDefault(OC_TYPE_AVISTA),
    paymentDetails: '',
    pixKeyType: '',
    pixKey: '',
    observations: '',
    historico: '',
    amountToPayStr: '',
    attachments: [] as Array<{ url: string; name: string }>,
    freightType: 'S',
    totvsCodFilial: filial,
    stockLocationId: '',
    totvsCodLoc: '',
  };
}

function scoreItem(params: {
  unitPrice: number;
  quantity: number;
  freight: number;
}): number {
  const { unitPrice, quantity, freight } = params;
  return unitPrice * quantity + freight;
}

export default function MapaCotacaoPage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [selectedRequestId, setSelectedRequestId] = useState<string>('');
  /** Com os dois fluxos de OC (Conecta e TOTVS), o destino é escolhido no modal Gerar OC. */
  const { ocFluxoConecta, ocFluxoTotvs } = usePermissions();
  const ocDestinoLivre = ocFluxoConecta && ocFluxoTotvs;
  const destinoOcDoFornecedor = (destinoEscolhido?: OcDestination | null): OcDestination | null =>
    ocDestinoLivre ? destinoEscolhido ?? null : ocFluxoTotvs ? 'TOTVS' : 'CONECTA';
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<Set<string>>(new Set());
  const [freightBySupplier, setFreightBySupplier] = useState<Record<string, string>>({});
  const [discountBySupplier, setDiscountBySupplier] = useState<Record<string, string>>({});
  const [unitPriceBySupplierItem, setUnitPriceBySupplierItem] = useState<Record<string, string>>({});

  const [quoteMapId, setQuoteMapId] = useState<string>('');
  const [showCorrectionConfirm, setShowCorrectionConfirm] = useState(false);
  const [correctionNote, setCorrectionNote] = useState('');

  const [ocModalSupplierId, setOcModalSupplierId] = useState<string | null>(null);
  /** Fornecedores cuja OC acabou de ser gerada nesta sessão (antes do refetch das OCs) */
  const [generatedOcSupplierIds, setGeneratedOcSupplierIds] = useState<Set<string>>(new Set());

  /** Quantidade a comprar na OC por item da SC (≤ solicitado na SC). Afeta totais e vencedor. */
  const [ocItemQtyByItemId, setOcItemQtyByItemId] = useState<Record<string, number>>({});

  /** Itens que o comprador confirmou como "não cotado": sem vencedor e fora das OCs. */
  const [naoCotadoItemIds, setNaoCotadoItemIds] = useState<Set<string>>(new Set());

  /** Nome/detalhe do item para o fornecedor (`supplierId:itemId`). Vai para notes do item da OC. */
  const [supplierItemDetailByKey, setSupplierItemDetailByKey] = useState<Record<string, string>>({});

  const [paymentDraftBySupplier, setPaymentDraftBySupplier] = useState<
    Record<
      string,
      {
        paymentType: string;
        paymentCondition: string;
        paymentDetails: string;
        pixKeyType: string;
        pixKey: string;
        observations: string;
        historico: string;
        /** Último texto preenchido automaticamente (só é trocado enquanto o usuário não editou). */
        observationsAuto?: string;
        historicoAuto?: string;
        /** Destino da OC (só para quem tem os dois fluxos). */
        destino?: OcDestination | null;
        amountToPayStr: string;
        attachments: Array<{ url: string; name: string }>;
        freightType?: string;
        totvsCodFilial?: string;
        stockLocationId?: string;
        totvsCodLoc?: string;
      }
    >
  >({});
  const [uploadingOcAttachments, setUploadingOcAttachments] = useState(false);

  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => {
      const res = await api.get('/auth/me');
      return res.data;
    }
  });

  const { data: requestsData, isLoading: loadingRequests } = useQuery({
    queryKey: ['material-requests-approved-map'],
    queryFn: async () => {
      const res = await api.get('/material-requests', {
        // paraMapaCotacao: o Comprador também vê as RMs dos contratos em que é Comprador.
        params: { status: 'APPROVED', limit: 200, summary: '1', paraMapaCotacao: '1' },
      });
      return res.data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const { data: ordersData } = useQuery({
    queryKey: ['purchase-orders', 'list-summary'],
    queryFn: async () => {
      const res = await api.get('/purchase-orders', {
        params: { limit: 500, summary: '1', paraMapaCotacao: '1' },
      });
      return res.data;
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const { data: boletoPaymentConditions } = useQuery({
    queryKey: ['payment-conditions', 'BOLETO'],
    queryFn: async () => {
      const res = await api.get('/payment-conditions', {
        params: { paymentType: 'BOLETO', activeOnly: 'true' }
      });
      return (res.data?.data || []) as PaymentConditionRow[];
    }
  });

  const allOrders: PurchaseOrderLite[] = ordersData?.data || [];

  const rawApprovedRequestsForCoverage: MaterialRequest[] =
    requestsData?.data?.requests || requestsData?.data || [];

  /** Filtros do quadro (não ficam salvos: ao entrar na página, sempre "Todos"). */
  const [ccFiltroRm, setCcFiltroRm] = useState('');
  const [ufFornecedor, setUfFornecedor] = useState('');

  /** RMs cujos itens já estão todos cobertos por OC ativa (não entram no seletor). */
  const materialRequestIdsFullyCovered = useMemo(() => {
    const ordersByRm = new Map<string, PurchaseOrderLite[]>();
    for (const o of allOrders) {
      const mid = o.materialRequestId ?? o.materialRequest?.id;
      if (!mid) continue;
      const list = ordersByRm.get(mid) ?? [];
      list.push(o);
      ordersByRm.set(mid, list);
    }
    const s = new Set<string>();
    for (const r of rawApprovedRequestsForCoverage) {
      if (r.status !== 'APPROVED') continue;
      const orders = ordersByRm.get(r.id) ?? [];
      if (!rmHasOpenItemsForProcurement(r, orders)) s.add(r.id);
    }
    return s;
  }, [allOrders, rawApprovedRequestsForCoverage]);

  const rawApprovedRequests: MaterialRequest[] = rawApprovedRequestsForCoverage;

  /**
   * Lista elegível: RMs aprovadas com itens ainda sem OC ativa.
   * Mantém a RM selecionada mesmo após a 1ª OC, para permitir gerar OC dos demais fornecedores vencedores.
   */
  const approvedRequests = useMemo(
    () =>
      rawApprovedRequests.filter(
        (r) =>
          r.status === 'APPROVED' &&
          (r.id === selectedRequestId || !materialRequestIdsFullyCovered.has(r.id))
      ),
    [rawApprovedRequests, materialRequestIdsFullyCovered, selectedRequestId]
  );

  /**
   * Vindo de Requisições de Materiais ("Abrir no mapa de cotação"): `?rm=<id>` já escolhe a RM.
   * Espera RMs e OCs carregarem, senão uma RM toda coberta por OC pareceria disponível.
   */
  const rmDaUrlAplicadaRef = useRef(false);
  useEffect(() => {
    if (rmDaUrlAplicadaRef.current) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const rmId = params.get('rm');
    if (!rmId) {
      rmDaUrlAplicadaRef.current = true;
      return;
    }
    if (!requestsData || !ordersData) return;
    rmDaUrlAplicadaRef.current = true;
    params.delete('rm');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    if (approvedRequests.some((r) => r.id === rmId)) {
      setSelectedRequestId(rmId);
    } else {
      toast.error('Essa requisição não está disponível no mapa de cotação (já tem OC em todos os itens ou não está aprovada).');
    }
  }, [requestsData, ordersData, approvedRequests]);

  const materialRequestOptions = useMemo(() => {
    const ordersByRm = new Map<string, PurchaseOrderLite[]>();
    for (const o of allOrders) {
      const mid = o.materialRequestId ?? o.materialRequest?.id;
      if (!mid) continue;
      const list = ordersByRm.get(mid) ?? [];
      list.push(o);
      ordersByRm.set(mid, list);
    }

    return approvedRequests
      .filter((r) => !ccFiltroRm || r.id === selectedRequestId || String(r.costCenter?.id || '') === ccFiltroRm)
      .map((r) => {
      const rm = formatRmListDisplayId(r.requestNumber) || r.id.slice(0, 8);
      const os = rmOsDisplay(r);
      const contract = rmContractDisplay(r);
      const solicitante = rmSolicitante(r)?.name?.trim() || '';
      const costCenter = r.costCenter?.name?.trim() || '';
      const date = r.createdAt ? formatDateTimeBR(r.createdAt) : '';
      const orders = ordersByRm.get(r.id) ?? [];
      const counts = getRmItemCoverageCounts(
        {
          id: r.id,
          status: String(r.status || ''),
          items: r.items,
          _count: (r as unknown as { _count?: { items?: number } })._count,
        },
        orders
      );
      const { total: totalCount, pending: pendingCount, cancelled: cancelledCount } = counts;

      let qtyText: string | null = null;
      if (totalCount != null && pendingCount != null) {
        if (pendingCount > 0) {
          qtyText = `${totalCount} ${totalCount === 1 ? 'item' : 'itens'} · ${pendingCount} pendente${
            pendingCount === 1 ? '' : 's'
          }`;
        } else if (cancelledCount != null && cancelledCount > 0) {
          qtyText = `${totalCount} ${totalCount === 1 ? 'item' : 'itens'} · ${cancelledCount} cancelado${
            cancelledCount === 1 ? '' : 's'
          }`;
        } else {
          qtyText = `${totalCount} ${totalCount === 1 ? 'item' : 'itens'}`;
        }
      } else if (pendingCount != null && pendingCount > 0) {
        qtyText = `${pendingCount} ${pendingCount === 1 ? 'item pendente' : 'itens pendentes'}`;
      } else if (cancelledCount != null && cancelledCount > 0) {
        qtyText = `${cancelledCount} ${cancelledCount === 1 ? 'item cancelado' : 'itens cancelados'}`;
      } else if (totalCount != null) {
        qtyText = `${totalCount} ${totalCount === 1 ? 'item' : 'itens'}`;
      }
      const peopleDateLine = [solicitante || null, date || null]
        .filter(Boolean)
        .join(' - ');

      // OS (código e pasta do pleito, como no contrato), obra e código da FD de origem.
      const pleitoOs = r.service_orders?.pleitos?.find((p) => (p.divSe || '').trim());
      // Só a OS de verdade (código e pasta do pleito). O texto livre da RM pode ter o nome da obra
      // (RM pela FD sem OS encontrada), então não serve como OS.
      const osTexto = pleitoOs
        ? [pleitoOs.divSe?.trim(), pleitoOs.folderNumber?.trim() ? `Nº${pleitoOs.folderNumber.trim()}` : '']
            .filter(Boolean)
            .join(' - ')
        : '';
      const obraTexto = String((r as MaterialRequest & { obra?: string | null }).obra || '').trim();
      const fdTexto = String(r.demandSheet || '').trim();
      const origemLine = [
        osTexto ? `OS ${osTexto}` : null,
        obraTexto ? `Obra ${obraTexto}` : null,
        fdTexto ? `FD ${fdTexto}` : null,
      ]
        .filter(Boolean)
        .join(' · ');

      return {
        value: r.id,
        label: contract !== '—' ? `RM ${rm} - ${contract}` : `RM ${rm}`,
        description:
          [origemLine || null, qtyText, peopleDateLine || null].filter(Boolean).join('\n') || undefined,
        searchText: [
          rm,
          os,
          osTexto,
          obraTexto,
          fdTexto,
          contract,
          solicitante,
          costCenter,
          date,
          r.description,
          r.id,
        ]
          .filter(Boolean)
          .join(' '),
      };
    });
  }, [approvedRequests, allOrders, ccFiltroRm, selectedRequestId]);

  /** Centros de custo das RMs aguardando cotação (filtro da requisição). */
  const ccRmOptions = useMemo(() => {
    const porId = new Map<string, string>();
    for (const r of approvedRequests) {
      const id = String(r.costCenter?.id || '');
      if (!id || porId.has(id)) continue;
      porId.set(id, (r.costCenter?.name || r.costCenter?.code || id).trim());
    }
    return [...porId.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR', { sensitivity: 'base' }));
  }, [approvedRequests]);

  /** RMs aguardando cotação (sem contar a selecionada que já tem OC em todos os itens). */
  const totalRmsAguardando = useMemo(
    () => approvedRequests.filter((r) => !materialRequestIdsFullyCovered.has(r.id)).length,
    [approvedRequests, materialRequestIdsFullyCovered]
  );

  const [supplierSearch, setSupplierSearch] = useState('');
  const handleSupplierSearchChange = useCallback((query: string) => {
    setSupplierSearch(query);
  }, []);
  const [selectedSuppliersById, setSelectedSuppliersById] = useState<Record<string, Supplier>>({});

  /** Só os estados (UF) que têm fornecedor ativo cadastrado. */
  const { data: ufsComFornecedor = [] } = useQuery({
    queryKey: ['suppliers-estados'],
    queryFn: async () => {
      const res = await api.get('/suppliers/estados');
      return ((res.data?.data ?? []) as string[]).filter(Boolean);
    },
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });

  const { data: suppliersSearchData } = useQuery({
    queryKey: ['suppliers-map', supplierSearch.trim(), ufFornecedor],
    queryFn: async () => {
      const rows = await searchOcSuppliers(supplierSearch, { state: ufFornecedor });
      return rows as Supplier[];
    },
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    const rows = suppliersSearchData || [];
    if (rows.length === 0) return;
    setSelectedSuppliersById((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const row of rows) {
        if (!selectedSupplierIds.has(row.id)) continue;
        if (next[row.id]?.id === row.id && next[row.id]?.name === row.name) continue;
        next[row.id] = row;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [suppliersSearchData, selectedSupplierIds]);

  const suppliers: Supplier[] = useMemo(() => {
    const byId = new Map<string, Supplier>();
    for (const s of Object.values(selectedSuppliersById)) byId.set(s.id, s);
    for (const s of suppliersSearchData || []) byId.set(s.id, s);
    return Array.from(byId.values());
  }, [suppliersSearchData, selectedSuppliersById]);

  const supplierOptions = useMemo(
    () =>
      suppliers.map((s) => {
        // Só o nome do fornecedor (o código continua valendo na busca).
        const label = s.tradeName?.trim() || s.name?.trim() || s.code;
        const cnpj = formatCnpjFornecedor(s.cnpj);
        return {
          value: s.id,
          label,
          ...(cnpj ? { description: `CNPJ ${cnpj}` } : {}),
          searchText: `${s.code ?? ''} ${s.name} ${s.tradeName ?? ''} ${s.cnpj ?? ''} ${String(s.cnpj ?? '').replace(/\D/g, '')}`,
        };
      }),
    [suppliers]
  );

  const { data: selectedRequestFull, isLoading: loadingSelectedRequest } = useQuery({
    queryKey: ['material-request-detail', selectedRequestId],
    queryFn: async () => {
      const res = await api.get(`/material-requests/${selectedRequestId}`, {
        params: { paraMapaCotacao: '1' },
      });
      return (res.data?.data ?? res.data) as MaterialRequest;
    },
    enabled: !!selectedRequestId,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const selectedRequestRaw =
    selectedRequestFull?.id === selectedRequestId ? selectedRequestFull : null;

  // FD associada à RM selecionada (para o botão "Itens solicitados da FD").
  // O custo estimado 40% é gravado quando alguém abre a FD no orçamento (outra aba): ao voltar
  // para o mapa a consulta é refeita e, enquanto faltar valor, confere a cada 5 s por até 2 min.
  const fdAssocDesdeRef = useRef<{ rmId: string | null; desde: number }>({ rmId: null, desde: 0 });
  if (fdAssocDesdeRef.current.rmId !== selectedRequestId) {
    fdAssocDesdeRef.current = { rmId: selectedRequestId, desde: Date.now() };
  }
  useEffect(() => {
    const recomecar = () => {
      if (document.visibilityState === 'visible') fdAssocDesdeRef.current.desde = Date.now();
    };
    window.addEventListener('focus', recomecar);
    document.addEventListener('visibilitychange', recomecar);
    return () => {
      window.removeEventListener('focus', recomecar);
      document.removeEventListener('visibilitychange', recomecar);
    };
  }, []);
  const { data: fdAssociation, isLoading: carregandoFdAssociation } = useQuery({
    queryKey: ['fd-association-by-rm', selectedRequestId],
    queryFn: async () => {
      const res = await api.get(`/demand-sheet-approvals/by-material-request/${selectedRequestId}`);
      return res.data?.data as {
        fdId: string;
        codFichaDemanda: string;
        orcamentoId?: string | null;
        contratoId?: string | null;
        fichaDemandaPct?: number | null;
        fdArquivo?: { name: string; url: string } | null;
        itens?: {
          fdItemKey: string;
          fdItem: string;
          descricao: string;
          quantidadeFd: number | null;
          unidadeFd: string;
          etapa: string;
          custoEstimado40: number | null;
          materiais: { materialId: string; materialLabel: string; quantity: number; unit: string }[];
          alertas: string[];
        }[];
      } | null;
    },
    enabled: !!selectedRequestId,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const itens = query.state.data?.itens;
      const faltaCusto = !!itens?.some((it) => it.custoEstimado40 == null);
      if (!faltaCusto) return false;
      return Date.now() - fdAssocDesdeRef.current.desde < 120_000 ? 5_000 : false;
    },
  });
  /** Orçamento que gerou a FD da RM (descrição e OS) — preenche Observações/Histórico da OC. */
  const { data: orcamentoDaFd, isFetching: carregandoOrcamentoDaFd } = useQuery({
    queryKey: ['fd-orcamento', fdAssociation?.fdId],
    queryFn: async () => {
      const res = await api.get(`/demand-sheet-approvals/${fdAssociation!.fdId}/orcamento`);
      return (res.data?.data ?? null) as { nome: string | null; osCodigo?: string | null } | null;
    },
    enabled: !!fdAssociation?.fdId,
    staleTime: 5 * 60_000,
  });
  const [baixandoFd, setBaixandoFd] = useState(false);
  const [fdResumoOpen, setFdResumoOpen] = useState(false);
  useEffect(() => { setFdResumoOpen(false); }, [selectedRequestId]);

  const coveredItemIdsForSelected = useMemo(() => {
    if (!selectedRequestId) return new Set<string>();
    const orders = allOrders.filter(
      (o) => (o.materialRequestId ?? o.materialRequest?.id) === selectedRequestId
    );
    const summaryRequest = rawApprovedRequestsForCoverage.find((r) => r.id === selectedRequestId);
    const requestForCoverage = selectedRequestRaw ?? summaryRequest;
    if (!requestForCoverage) {
      return getCoveredRmItemIds({ id: selectedRequestId, status: 'APPROVED' }, orders);
    }
    return getCoveredRmItemIds(
      {
        id: requestForCoverage.id,
        status: String(requestForCoverage.status || ''),
        items: requestForCoverage.items,
        _count: (requestForCoverage as { _count?: { items?: number } })._count,
        purchaseOrders: (requestForCoverage as { purchaseOrders?: PurchaseOrderLite[] }).purchaseOrders,
      },
      orders
    );
  }, [allOrders, selectedRequestId, selectedRequestRaw, rawApprovedRequestsForCoverage]);

  /** Itens ainda sem OC ativa — mapa de cotação só trabalha com estes. */
  const selectedRequest = useMemo(() => {
    if (!selectedRequestRaw) return null;
    const openItems = (selectedRequestRaw.items ?? []).filter(
      (i) =>
        !coveredItemIdsForSelected.has(i.id) &&
        i.status !== 'CANCELLED' &&
        i.status !== 'IN_REVIEW'
    );
    return { ...selectedRequestRaw, items: openItems };
  }, [selectedRequestRaw, coveredItemIdsForSelected]);

  /** Enquanto houver vencedor sem OC (ou o modal da OC aberto), a RM escolhida não é limpa. */
  const manterRmSelecionadaRef = useRef(false);
  useEffect(() => {
    if (!selectedRequestId) return;
    if (manterRmSelecionadaRef.current) return;
    if (!approvedRequests.some((r) => r.id === selectedRequestId)) {
      setSelectedRequestId('');
    }
  }, [approvedRequests, selectedRequestId]);

  useEffect(() => {
    // Trocar a requisição cria um mapa diferente
    setQuoteMapId('');
  }, [selectedRequestId]);

  useEffect(() => {
    if (!selectedRequest) {
      setOcItemQtyByItemId({});
      return;
    }
    setOcItemQtyByItemId(
      Object.fromEntries((selectedRequest.items ?? []).map((i) => [i.id, Number(i.quantity)]))
    );
  }, [selectedRequest?.id]);

  // Só ao trocar a requisição (não incluir `suppliers` aqui: o array era recriado a cada render e limpava a seleção a cada clique).
  useEffect(() => {
    if (!selectedRequestId) return;
    setSelectedSupplierIds(new Set());
    setSelectedSuppliersById({});
    setSupplierSearch('');
    setFreightBySupplier({});
    setDiscountBySupplier({});
    setUnitPriceBySupplierItem({});
    setSupplierItemDetailByKey({});
    setNaoCotadoItemIds(new Set());
    setPaymentDraftBySupplier({});
    setOcModalSupplierId(null);
    setGeneratedOcSupplierIds(new Set());
  }, [selectedRequestId]);

  // --- Rascunho do mapa (um por RM, para todos os compradores) ---
  type RascunhoMapaDados = {
    supplierIds: string[];
    suppliers: Record<string, Supplier>;
    unitPriceBySupplierItem: Record<string, string>;
    freightBySupplier: Record<string, string>;
    discountBySupplier: Record<string, string>;
    ocItemQtyByItemId: Record<string, number>;
    supplierItemDetailByKey: Record<string, string>;
    naoCotadoItemIds?: string[];
  };
  const [rascunhoInfo, setRascunhoInfo] = useState<{ updatedByName: string | null; updatedAt: string } | null>(null);
  const [rascunhoUltimoSalvo, setRascunhoUltimoSalvo] = useState<string | null>(null);
  const [rascunhoBaselinePendente, setRascunhoBaselinePendente] = useState(false);
  const [salvandoRascunho, setSalvandoRascunho] = useState(false);
  const rascunhoAplicadoParaRef = React.useRef<string>('');

  const { data: rascunhoServidor, isFetched: rascunhoBuscado } = useQuery({
    queryKey: ['quote-map-rascunho', selectedRequestId],
    queryFn: async () => {
      const res = await api.get(`/quote-maps/rascunho/${selectedRequestId}`);
      return (res.data?.data ?? null) as
        | { data: RascunhoMapaDados; updatedByName: string | null; updatedAt: string }
        | null;
    },
    enabled: !!selectedRequestId,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const fotografiaRascunho = useMemo(
    () =>
      JSON.stringify({
        s: Array.from(selectedSupplierIds).sort(),
        p: unitPriceBySupplierItem,
        f: freightBySupplier,
        d: discountBySupplier,
        q: ocItemQtyByItemId,
        t: supplierItemDetailByKey,
        n: Array.from(naoCotadoItemIds).sort(),
      }),
    [selectedSupplierIds, unitPriceBySupplierItem, freightBySupplier, discountBySupplier, ocItemQtyByItemId, supplierItemDetailByKey, naoCotadoItemIds]
  );

  useEffect(() => {
    rascunhoAplicadoParaRef.current = '';
    setRascunhoInfo(null);
    setRascunhoUltimoSalvo(null);
  }, [selectedRequestId]);

  // Ao abrir a RM: carrega o rascunho salvo (depois que os itens da RM chegaram e a tela foi zerada).
  useEffect(() => {
    if (!selectedRequestId || !rascunhoBuscado) return;
    if (!selectedRequest || selectedRequest.id !== selectedRequestId) return;
    if (rascunhoAplicadoParaRef.current === selectedRequestId) return;
    rascunhoAplicadoParaRef.current = selectedRequestId;
    const r = rascunhoServidor?.data;
    if (r) {
      const ids = (r.supplierIds || []).filter(Boolean);
      setSelectedSupplierIds(new Set(ids));
      setSelectedSuppliersById(r.suppliers || {});
      setUnitPriceBySupplierItem(r.unitPriceBySupplierItem || {});
      setFreightBySupplier(r.freightBySupplier || {});
      setDiscountBySupplier(r.discountBySupplier || {});
      setSupplierItemDetailByKey(r.supplierItemDetailByKey || {});
      {
        const abertos = new Set((selectedRequest.items ?? []).map((it) => it.id));
        setNaoCotadoItemIds(new Set((r.naoCotadoItemIds ?? []).filter((id) => abertos.has(id))));
      }
      // Quantidade só dos itens ainda abertos, limitada à quantidade da RM.
      setOcItemQtyByItemId((prev) => {
        const next = { ...prev };
        for (const it of selectedRequest.items ?? []) {
          const salvo = Number(r.ocItemQtyByItemId?.[it.id]);
          if (Number.isFinite(salvo) && salvo > 0) next[it.id] = Math.min(salvo, Number(it.quantity));
        }
        return next;
      });
      setRascunhoInfo({ updatedByName: rascunhoServidor?.updatedByName ?? null, updatedAt: rascunhoServidor!.updatedAt });
    }
    setRascunhoBaselinePendente(true);
  }, [selectedRequestId, rascunhoBuscado, rascunhoServidor, selectedRequest]);

  // Ponto de partida para saber se há alterações não salvas.
  useEffect(() => {
    if (!rascunhoBaselinePendente) return;
    setRascunhoBaselinePendente(false);
    setRascunhoUltimoSalvo(fotografiaRascunho);
  }, [rascunhoBaselinePendente, fotografiaRascunho]);

  const rascunhoAlterado =
    !!selectedRequestId && rascunhoUltimoSalvo !== null && fotografiaRascunho !== rascunhoUltimoSalvo;

  // Avisa ao sair da página com alterações não salvas.
  useEffect(() => {
    if (!rascunhoAlterado) return;
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [rascunhoAlterado]);

  const salvarRascunho = async () => {
    if (!selectedRequestId) return;
    setSalvandoRascunho(true);
    try {
      const ids = Array.from(selectedSupplierIds);
      const suppliersSalvos: Record<string, Supplier> = {};
      for (const id of ids) {
        const s = selectedSuppliersById[id] || suppliers.find((x) => x.id === id);
        if (s) suppliersSalvos[id] = s;
      }
      const dados: RascunhoMapaDados = {
        supplierIds: ids,
        suppliers: suppliersSalvos,
        unitPriceBySupplierItem,
        freightBySupplier,
        discountBySupplier,
        ocItemQtyByItemId,
        supplierItemDetailByKey,
        naoCotadoItemIds: Array.from(naoCotadoItemIds),
      };
      const res = await api.put(`/quote-maps/rascunho/${selectedRequestId}`, { data: dados });
      const info = res.data?.data as { updatedByName: string | null; updatedAt: string } | undefined;
      setRascunhoInfo(info ? { updatedByName: info.updatedByName ?? null, updatedAt: info.updatedAt } : null);
      setRascunhoUltimoSalvo(fotografiaRascunho);
      queryClient.setQueryData(['quote-map-rascunho', selectedRequestId], {
        data: dados,
        updatedByName: info?.updatedByName ?? null,
        updatedAt: info?.updatedAt ?? new Date().toISOString(),
      });
      toast.success('Rascunho salvo.');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string; message?: string } } })?.response?.data;
      toast.error(msg?.error || msg?.message || 'Não foi possível salvar o rascunho.');
    } finally {
      setSalvandoRascunho(false);
    }
  };

  const descartarRascunho = async () => {
    if (!selectedRequestId) return;
    if (!window.confirm('Descartar o rascunho desta RM? Os preços, fretes e fornecedores salvos serão apagados.')) return;
    try {
      await api.delete(`/quote-maps/rascunho/${selectedRequestId}`);
      queryClient.setQueryData(['quote-map-rascunho', selectedRequestId], null);
      setSelectedSupplierIds(new Set());
      setSelectedSuppliersById({});
      setFreightBySupplier({});
      setDiscountBySupplier({});
      setUnitPriceBySupplierItem({});
      setSupplierItemDetailByKey({});
      setNaoCotadoItemIds(new Set());
      if (selectedRequest) {
        setOcItemQtyByItemId(
          Object.fromEntries((selectedRequest.items ?? []).map((i) => [i.id, Number(i.quantity)]))
        );
      }
      setRascunhoInfo(null);
      setRascunhoBaselinePendente(true);
      toast.success('Rascunho descartado.');
    } catch {
      toast.error('Não foi possível descartar o rascunho.');
    }
  };

  /** Se a cobertura mudou (ex.: item devolvido à RM), libera gerar OC de novo para o fornecedor. */
  const openItemIdsKey = useMemo(
    () =>
      (selectedRequest?.items ?? [])
        .map((i) => i.id)
        .sort()
        .join(','),
    [selectedRequest?.items]
  );

  useEffect(() => {
    setGeneratedOcSupplierIds(new Set());
  }, [openItemIdsKey]);

  useEffect(() => {
    if (!selectedRequest) return;
    if (selectedSupplierIds.size === 0) return;

    // inicializa fretes e preços unitários como vazio (não sobrescreve se já existir)
    setFreightBySupplier((prev) => {
      const next = { ...prev };
      for (const supId of Array.from(selectedSupplierIds)) {
        if (next[supId] === undefined) next[supId] = '';
      }
      return next;
    });

    setDiscountBySupplier((prev) => {
      const next = { ...prev };
      for (const supId of Array.from(selectedSupplierIds)) {
        if (next[supId] === undefined) next[supId] = '';
      }
      return next;
    });

    setUnitPriceBySupplierItem((prev) => {
      const next = { ...prev };
      for (const item of selectedRequest.items) {
        for (const supId of Array.from(selectedSupplierIds)) {
          const key = `${supId}:${item.id}`;
          if (next[key] === undefined) next[key] = '';
        }
      }
      return next;
    });
  }, [selectedRequest, selectedSupplierIds]);

  const formatCurrencyInputValue = (raw: string): string => {
    const n = parseCurrencyBR(raw);
    if (n == null) return raw;
    return formatCurrencyBR(n);
  };

  const ocItems = selectedRequest?.items ?? [];

  const winnersByItem = useMemo(() => {
    if (!selectedRequest) return [];
    const list: Array<{
      itemId: string;
      winnerSupplierId: string;
      winnerScore: number;
      winnerUnitPrice: number;
      /** Dois ou mais fornecedores com o mesmo preço unitário (centavos) neste item. */
      technicalTie: boolean;
      itemUnit: string;
      itemQuantity: number;
      perSupplier: Array<{
        supplierId: string;
        unitPrice: number | null;
        itemTotal: number | null;
        freight: number;
        score: number | null;
      }>;
    }> = [];

    for (const item of selectedRequest.items) {
      const perSupplier = [];
      let best: {
        supplierId: string;
        score: number;
        unitPrice: number;
      } | null = null;

      const quantity = ocItemQtyByItemId[item.id] ?? Number(item.quantity);
      // "Não cotado": o item fica sem vencedor e fora das OCs.
      if (naoCotadoItemIds.has(item.id)) continue;

      for (const supplierId of Array.from(selectedSupplierIds)) {
        const key = `${supplierId}:${item.id}`;
        const precoDigitado = parseMapUnitPrice(unitPriceBySupplierItem[key] ?? '');
        // Preço zerado não é cotação: não vence nem vai para a OC a R$ 0,00.
        const unitPrice = precoDigitado != null && precoDigitado > 0 ? precoDigitado : null;
        const freight = parseMapUnitPrice(freightBySupplier[supplierId] ?? '') ?? 0;

        const itemTotal = unitPrice == null ? null : unitPrice * quantity;
        const score = unitPrice == null ? null : scoreItem({ unitPrice, quantity, freight });
        perSupplier.push({
          supplierId,
          unitPrice,
          itemTotal,
          freight,
          score
        });

        if (score != null) {
          if (!best || score < best.score) {
            best = { supplierId, score, unitPrice: unitPrice! };
          } else if (score === best.score) {
            // tie-break: menor unitPrice
            if (unitPrice! < best.unitPrice) {
              best = { supplierId, score, unitPrice: unitPrice! };
            }
          }
        }
      }

      if (!best) continue;

      const unitPriceCounts = new Map<number, number>();
      for (const p of perSupplier) {
        if (p.unitPrice == null) continue;
        const micros = Math.round(p.unitPrice * 100000);
        unitPriceCounts.set(micros, (unitPriceCounts.get(micros) ?? 0) + 1);
      }
      let technicalTie = false;
      unitPriceCounts.forEach((count) => {
        if (count >= 2) technicalTie = true;
      });

      list.push({
        itemId: item.id,
        winnerSupplierId: best.supplierId,
        winnerScore: best.score,
        winnerUnitPrice: best.unitPrice,
        technicalTie,
        itemUnit: item.unit,
        itemQuantity: quantity,
        perSupplier
      });
    }

    return list;
  }, [selectedRequest, selectedSupplierIds, freightBySupplier, unitPriceBySupplierItem, ocItemQtyByItemId, naoCotadoItemIds]);

  const wonItemsBySupplier = useMemo(() => {
    const map: Record<string, typeof ocItems> = {};
    for (const s of Array.from(selectedSupplierIds)) map[s] = [];

    for (const w of winnersByItem) {
      const item = ocItems.find((i) => i.id === w.itemId);
      if (!item) continue;
      map[w.winnerSupplierId] = map[w.winnerSupplierId] || [];
      map[w.winnerSupplierId].push(item);
    }

    return map;
  }, [winnersByItem, ocItems, selectedSupplierIds]);

  const computedSupplierTotals = useMemo(() => {
    const out: Record<string, { itemsTotal: number; freight: number; discount: number; amountToPay: number }> = {};
    for (const supplierId of Array.from(selectedSupplierIds)) {
      const freight = parseMapUnitPrice(freightBySupplier[supplierId] ?? '') ?? 0;
      const discount = parseMapUnitPrice(discountBySupplier[supplierId] ?? '') ?? 0;
      const items = wonItemsBySupplier[supplierId] ?? [];
      let itemsTotal = 0;
      for (const item of items) {
        const key = `${supplierId}:${item.id}`;
        const unitPrice = parseMapUnitPrice(unitPriceBySupplierItem[key] ?? '');
        if (unitPrice == null) continue;
        const q = ocItemQtyByItemId[item.id] ?? Number(item.quantity);
        itemsTotal += unitPrice * q;
      }
      const base = itemsTotal + freight;
      const amountToPay = Math.max(0, Math.round((base - discount) * 100) / 100);
      out[supplierId] = { itemsTotal, freight, discount, amountToPay };
    }
    return out;
  }, [selectedSupplierIds, wonItemsBySupplier, freightBySupplier, discountBySupplier, unitPriceBySupplierItem, ocItemQtyByItemId]);

  const [isGenerating, setIsGenerating] = useState(false);
  /** "Gerar todas as OCs": vencedores em abas no mesmo modal, gerados um a um. */
  const [ocFila, setOcFila] = useState<string[] | null>(null);
  /** OCs já geradas nesta fila (a marcação "OC gerada" da tabela é zerada quando os itens da RM recarregam). */
  const [ocFilaGeradas, setOcFilaGeradas] = useState<Set<string>>(new Set());

  /** Vencedores (com itens ganhos) que ainda não têm OC. */
  const vencedoresSemOc = useMemo(
    () =>
      Array.from(selectedSupplierIds).filter(
        (id) => (wonItemsBySupplier[id] ?? []).length > 0 && !generatedOcSupplierIds.has(id)
      ),
    [selectedSupplierIds, wonItemsBySupplier, generatedOcSupplierIds]
  );
  manterRmSelecionadaRef.current =
    Boolean(ocModalSupplierId) || isGenerating || ocFila !== null || vencedoresSemOc.length > 0;

  /** Pagamento inicial do fornecedor (valor sugerido e dados bancários), sem sobrescrever o que já foi digitado. */
  const prepararPagamentoOc = (supplierId: string) => {
    setPaymentDraftBySupplier((prev) => {
      if (prev[supplierId]) return prev;
      const totals = computedSupplierTotals[supplierId];
      const suggested = totals ? formatCurrencyBR(totals.amountToPay) : '';
      const bankPrefill = buildSupplierPaymentPrefill(suppliers.find((s) => s.id === supplierId) ?? {});
      return {
        ...prev,
        [supplierId]: {
          ...emptyPaymentDraft(suggestedTotvsFilial),
          amountToPayStr: suggested,
          paymentDetails: bankPrefill.paymentDetails,
          pixKeyType: bankPrefill.pixKeyType,
          pixKey: bankPrefill.pixKey,
        },
      };
    });
  };

  const abrirTodasAsOcs = () => {
    const fila = [...vencedoresSemOc];
    if (fila.length === 0) return;
    fila.forEach(prepararPagamentoOc);
    setOcFilaGeradas(new Set());
    setOcFila(fila);
    setOcModalSupplierId(fila[0]!);
  };

  // --- Exportar o mapa (PDF/Excel, retrato/paisagem): exatamente o que está na tela ---
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportFormato, setExportFormato] = useState<'pdf' | 'excel'>('pdf');
  const [exportOrientacao, setExportOrientacao] = useState<'landscape' | 'portrait'>('landscape');
  const [exportando, setExportando] = useState(false);

  const exportarMapa = async () => {
    if (!selectedRequestId || ocItems.length === 0) return;
    setExportando(true);
    try {
      const fornecedorIds = Array.from(selectedSupplierIds);
      const nomeFornecedor = (id: string) => {
        const sup = suppliers.find((x) => x.id === id);
        // Só o nome (sem o código) para a coluna do fornecedor não ficar larga.
        return sup ? sup.tradeName?.trim() || sup.name : id;
      };
      const itens = ocItems.map((item) => {
        const qtdOc = ocItemQtyByItemId[item.id] ?? Number(item.quantity);
        const winner = winnersByItem.find((w) => w.itemId === item.id) || null;
        const winnerUnit =
          winner?.winnerSupplierId != null
            ? parseMapUnitPrice(unitPriceBySupplierItem[`${winner.winnerSupplierId}:${item.id}`] ?? '')
            : null;
        return {
          codigo: materialProductCode(item.material) || '',
          material: materialItemLabel(item),
          detalhamento: detalhamentoSolicitante(item) || undefined,
          unidade: item.unit || '',
          qtdRm: Number(item.quantity),
          qtdOc,
          valorReferencia: itemReferenceUnitPrice(item),
          precos: fornecedorIds.map((sid) => parseMapUnitPrice(unitPriceBySupplierItem[`${sid}:${item.id}`] ?? '')),
          vencedor: winner?.winnerSupplierId ? nomeFornecedor(winner.winnerSupplierId) : '',
          vencedorUnitario: winnerUnit,
          vencedorTotal: winnerUnit == null ? null : Math.round(winnerUnit * qtdOc * 100) / 100,
          empateTecnico: !!winner?.technicalTie,
        };
      });
      const fornecedores = fornecedorIds.map((sid) => {
        const won = (wonItemsBySupplier[sid] ?? []).length;
        const totals = computedSupplierTotals[sid];
        return {
          nome: nomeFornecedor(sid),
          frete: parseMapUnitPrice(freightBySupplier[sid] ?? ''),
          desconto: parseMapUnitPrice(discountBySupplier[sid] ?? ''),
          valorTotal: won > 0 && totals ? totals.amountToPay : null,
          ordemCompra: generatedOcSupplierIds.has(sid) ? 'OC gerada' : won > 0 ? 'Pendente' : '—',
        };
      });
      // PDF: itens da FD (painel do mapa) e o que já foi solicitado da FD (modal "Itens já solicitados").
      let fd: MapaCotacaoExportFd | null = null;
      if (exportFormato === 'pdf' && fdAssociation?.fdId) {
        const codigo = fdAssociation.codFichaDemanda || 'Ficha de Demanda';
        let solicitados: MapaCotacaoExportFd['solicitados'];
        try {
          const res = await api.get(`/demand-sheet-approvals/${fdAssociation.fdId}/pedidos-resumo`);
          const resumo = res.data?.data as
            | { itens: ItemResumo[]; ocsPagas?: OcPagaResumo[]; totalOcsPagas?: number }
            | undefined;
          const itensResumo = resumo?.itens ?? [];
          const porRm = new Map<string, MapaCotacaoExportFdSolicitado>();
          for (const it of itensResumo) {
            if (!porRm.has(it.rm.id)) {
              porRm.set(it.rm.id, {
                rm: {
                  requestNumber: it.rm.requestNumber,
                  status: it.rm.status ? RM_STATUS[it.rm.status] ?? it.rm.status : '',
                },
                itens: [],
              });
            }
            porRm.get(it.rm.id)!.itens.push({
              fdItem: it.fdItem,
              descricao: it.descricao,
              quantidadeFd: it.quantidadeFd,
              unidadeFd: it.unidadeFd,
              alertas: it.alertas,
              materiais: it.materiais.map((m) => ({
                materialLabel: m.materialLabel,
                quantity: m.quantity,
                unit: m.unit,
                detalhamento: m.detalhamento,
                // Só OC enviada ao TOTVS; antes disso o item segue "Aguardando OC".
                ocs: ocsEnviadasTotvs(m.ocs).map((oc) => ({
                  orderNumber: oc.orderNumber,
                  status: statusOcResumo(oc),
                  totvsIdMov: oc.totvsIdMov,
                  valorPago:
                    oc.pago && oc.valorPago != null
                      ? fmtMoeda(oc.valorPago)
                      : oc.totvsIdMov != null
                        ? 'Aguardando validação'
                        : '—',
                })),
              })),
            });
          }
          solicitados = {
            grupos: Array.from(porRm.values()),
            totalItens: itensResumo.length,
            comOc: itensResumo.filter((i) => i.materiais.some((m) => ocsEnviadasTotvs(m.ocs).length > 0)).length,
            ocsPagas: resumo?.ocsPagas?.length ?? 0,
            totalPago: resumo?.totalOcsPagas ?? 0,
          };
        } catch {
          toast.error('Não foi possível carregar os itens já solicitados da FD; o PDF sai sem essa parte.');
        }
        fd = {
          codigo,
          itens: (fdAssociation.itens ?? []).map((it) => ({
            fdItem: it.fdItem,
            descricao: it.descricao,
            quantidadeFd: it.quantidadeFd,
            unidadeFd: it.unidadeFd,
            custoEstimado40: it.custoEstimado40,
            alertas: it.alertas,
            materiais: it.materiais,
          })),
          solicitados,
        };
      }
      await exportarMapaCotacao({
        fd,
        formato: exportFormato,
        orientacao: exportOrientacao,
        titulo: `Mapa de cotação · ${selectedRequestLabel}`,
        subtitulo: [selectedRequestLabel, selectedCostCenterName].filter(Boolean).join(' · '),
        // Ex.: Mapa-cotacao-RM23-MINISTERIO-DA-CULTURA-DF
        arquivoBase: ['Mapa-cotacao', selectedRequestLabel.replace(/\s+/g, ''), selectedCostCenterName]
          .filter((p) => p && p !== '—')
          .join('-'),
        itens,
        fornecedores,
      });
      setExportModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível exportar o mapa.');
    } finally {
      setExportando(false);
    }
  };

  const clearMapSelection = () => {
    setSelectedRequestId('');
    setQuoteMapId('');
    setSelectedSupplierIds(new Set());
    setOcModalSupplierId(null);
    setFreightBySupplier({});
    setDiscountBySupplier({});
    setUnitPriceBySupplierItem({});
    setSupplierItemDetailByKey({});
    setNaoCotadoItemIds(new Set());
    setPaymentDraftBySupplier({});
    setGeneratedOcSupplierIds(new Set());
    setOcItemQtyByItemId({});
  };

  const selectedCostCenterName =
    selectedRequestRaw?.costCenter?.name?.trim() ||
    approvedRequests.find((r) => r.id === selectedRequestId)?.costCenter?.name?.trim() ||
    '';
  const suggestedTotvsFilial = String(
    resolveTotvsFilialFromCostCenter(
      selectedRequestRaw?.costCenter ||
        approvedRequests.find((r) => r.id === selectedRequestId)?.costCenter
    )
  );

  /** Texto padrão de Observações (cabe nos 60 do TOTVS) e Histórico (completo): centro de custo | OS | descrição do orçamento. */
  const textoPadraoOc = useMemo(() => {
    const cc = selectedCostCenterName;
    const os = String(orcamentoDaFd?.osCodigo || '').trim();
    const descricao = descricaoOrcamentoParaOc(orcamentoDaFd?.nome);
    // Vírgula como separador (barra vertical pode não ser aceita no TOTVS).
    const fixo = [cc, os ? `OS ${os}` : ''].filter(Boolean).join(', ');
    const semObs = [fixo, descricao].filter(Boolean).join(', ');
    let observacao = semObs;
    // Histórico: + observação da engenharia no pedido da FD. Passando de 500, corta primeiro a descrição do
    // orçamento (depois centro de custo/OS), para a observação chegar inteira.
    const obsEng = String(selectedRequestRaw?.observacaoSolicitante || '').replace(/\s+/g, ' ').trim();
    let historico = semObs;
    if (obsEng) {
      // Observação com o limite cheio (500) vai sem o rótulo, para caber inteira.
      const sufixo = `Obs.: ${obsEng}`.length <= 500 ? `Obs.: ${obsEng}` : obsEng;
      // Observação duas linhas abaixo do cabeçalho.
      historico = [semObs, sufixo].filter(Boolean).join('\n\n');
      if (historico.length > 500) {
        const resto = 500 - sufixo.length - 2;
        const corte = resto > 0 ? semObs.slice(0, resto).replace(/[\s,]+$/, '') : '';
        historico = corte ? `${corte}\n\n${sufixo}` : sufixo;
      }
    }
    if (observacao.length > OC_NOTES_TOTVS_MAX) {
      const prefixo = fixo ? `${fixo}, ` : '';
      const espaco = OC_NOTES_TOTVS_MAX - prefixo.length;
      observacao =
        espaco > 0 && descricao
          ? `${prefixo}${descricao.slice(0, espaco).replace(/[\s,]+$/, '')}`
          : fixo.slice(0, OC_NOTES_TOTVS_MAX).replace(/[\s,]+$/, '');
    }
    return { observacao, historico: historico.slice(0, 500) };
  }, [selectedCostCenterName, orcamentoDaFd, selectedRequestRaw?.observacaoSolicitante]);
  const textoPadraoOcPronto =
    !!selectedCostCenterName && !carregandoFdAssociation && !carregandoOrcamentoDaFd;

  // Ao abrir o modal Gerar OC, preenche Observações/Histórico enquanto o usuário não editou os campos.
  useEffect(() => {
    if (!ocModalSupplierId || !textoPadraoOcPronto) return;
    const sid = ocModalSupplierId;
    setPaymentDraftBySupplier((prev) => {
      const atual = prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial);
      // Intocado: nunca preenchido e vazio, ou ainda igual ao último texto automático (se o usuário apagou, fica vazio).
      const podeObs =
        atual.observationsAuto === undefined ? !atual.observations : atual.observations === atual.observationsAuto;
      const podeHist =
        atual.historicoAuto === undefined ? !atual.historico : atual.historico === atual.historicoAuto;
      if (!podeObs && !podeHist) return prev;
      const observations = podeObs ? textoPadraoOc.observacao : atual.observations;
      const historico = podeHist ? textoPadraoOc.historico : atual.historico;
      if (prev[sid] && observations === atual.observations && historico === atual.historico) return prev;
      return {
        ...prev,
        [sid]: {
          ...atual,
          observations,
          historico,
          observationsAuto: podeObs ? textoPadraoOc.observacao : atual.observationsAuto,
          historicoAuto: podeHist ? textoPadraoOc.historico : atual.historicoAuto,
        },
      };
    });
  }, [ocModalSupplierId, textoPadraoOcPronto, textoPadraoOc, suggestedTotvsFilial]);

  const selectedRequestLabel = useMemo(() => {
    if (!selectedRequestId) return '';
    const r = approvedRequests.find((x) => x.id === selectedRequestId);
    if (!r) return '—';
    return `RM ${formatRmListDisplayId(r.requestNumber)}`;
  }, [approvedRequests, selectedRequestId]);

  const sendToCorrectionMutation = useMutation({
    mutationFn: async ({ id, note }: { id: string; note: string }) => {
      const res = await api.patch(`/material-requests/${id}/status`, {
        status: 'IN_REVIEW',
        correctionNote: note,
        paraMapaCotacao: true,
      });
      return res.data as { message?: string };
    },
    onSuccess: async (data) => {
      toast.success(
        data?.message || 'RM enviada para correção. O solicitante poderá editar os itens.'
      );
      setShowCorrectionConfirm(false);
      setCorrectionNote('');
      clearMapSelection();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['material-requests-approved-map'] }),
        queryClient.invalidateQueries({ queryKey: ['material-requests'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['material-requests-manage'], refetchType: 'all' }),
        queryClient.invalidateQueries({ queryKey: ['approval-notification-counts'] }),
      ]);
    },
    onError: (error: { response?: { data?: { message?: string } } }) => {
      toast.error(error.response?.data?.message || 'Erro ao enviar RM para correção');
    },
  });

  const generateOrdersMutation = useMutation({
    mutationFn: async (supplierId: string) => {
      if (!selectedRequest) throw new Error('Selecione uma requisição na fase RMs Aprovadas.');
      // Destino pelo fluxo de OC do usuário: com os dois, escolha obrigatória no modal; com um, fixo nele.
      const ocDestination = destinoOcDoFornecedor(paymentDraftBySupplier[supplierId]?.destino);
      if (!ocDestination) throw new Error('Selecione o destino da OC (Conecta ou TOTVS).');
      if (ocDestination === 'TOTVS' && paymentDraftBySupplier[supplierId]?.paymentType === OC_TYPE_CARTAO) {
        throw new Error('OC TOTVS não aceita pagamento no cartão. Escolha À vista ou Boleto.');
      }
      if (generatedOcSupplierIds.has(supplierId)) {
        throw new Error(
          'OC já gerada para este fornecedor neste mapa. Se devolveu um item à RM, recarregue ou monte a cotação de novo.'
        );
      }
      if ((wonItemsBySupplier[supplierId] ?? []).length === 0) {
        throw new Error('Este fornecedor não venceu nenhum item da cotação.');
      }
      {
        const comVencedor = new Set(winnersByItem.map((w) => w.itemId));
        const semPreco = ocItems.filter((it) => !comVencedor.has(it.id) && !naoCotadoItemIds.has(it.id));
        if (semPreco.length > 0) {
          const nomes = semPreco
            .map((it) => [materialProductCode(it.material), materialItemLabel(it)].filter(Boolean).join(' — '))
            .join('; ');
          throw new Error(
            `Sem preço cotado: ${nomes}. Informe o preço ou marque "Não cotado" no item para deixá-lo fora da OC.`
          );
        }
      }
      const suppliersToGenerate = [supplierId];
      setIsGenerating(true);

      try {
        // 1) Garantir que existe um mapa no banco
        let mapId = quoteMapId;
        if (!mapId) {
          const created = await api.post('/quote-maps', { materialRequestId: selectedRequest.id });
          mapId = created.data?.data?.id;
          if (!mapId) throw new Error('Falha ao criar mapa de cotação');
          setQuoteMapId(mapId);
        }

        // 2) Salvar cotações + frete no banco (isso recalcula vencedor por item no backend)
        const selectedSupplierIdsArr = Array.from(selectedSupplierIds);
        const freightBySupplierPayload: Record<string, number> = {};
        const discountBySupplierPayload: Record<string, number> = {};
        for (const sid of selectedSupplierIdsArr) {
          const nome = suppliers.find((s) => s.id === sid)?.name ?? 'fornecedor selecionado';
          const rawFrete = freightBySupplier[sid] ?? '';
          const parsed = parseMapUnitPrice(rawFrete);
          // Campo vazio = sem frete (0), igual ao resumo exibido na tela
          const f = rawFrete.trim() === '' ? 0 : parsed;
          if (f == null || f < 0) {
            throw new Error(
              `Frete inválido para "${nome}". Use um valor numérico válido (ex.: 0,00 ou 8,00).`
            );
          }
          const rawDesconto = discountBySupplier[sid] ?? '';
          const parsedDiscount = parseMapUnitPrice(rawDesconto);
          const d = rawDesconto.trim() === '' ? 0 : parsedDiscount;
          if (d == null || d < 0) {
            throw new Error(`Desconto inválido para "${nome}".`);
          }
          const totals = computedSupplierTotals[sid];
          if (totals && d > totals.itemsTotal + totals.freight + 0.001) {
            throw new Error(`Desconto de "${nome}" é maior que itens + frete.`);
          }
          freightBySupplierPayload[sid] = f;
          discountBySupplierPayload[sid] = d;
        }

        const unitPricesPayload: Array<{
          supplierId: string;
          materialRequestItemId: string;
          unitPrice: number;
        }> = [];

        for (const sid of selectedSupplierIdsArr) {
          for (const item of selectedRequest.items) {
            if (naoCotadoItemIds.has(item.id)) continue;
            const key = `${sid}:${item.id}`;
            const u = parseMapUnitPrice(unitPriceBySupplierItem[key] ?? '');
            if (u == null || u <= 0) continue; // vazio ou zerado: não conta para vitória
            unitPricesPayload.push({
              supplierId: sid,
              materialRequestItemId: item.id,
              unitPrice: u,
            });
          }
        }

        const itemQuantitiesForSave: Record<string, number> = {};
        for (const it of selectedRequest.items) {
          const maxQ = Number(it.quantity);
          const q = ocItemQtyByItemId[it.id] ?? maxQ;
          itemQuantitiesForSave[it.id] = Math.min(Math.max(q, 0.0001), maxQ);
        }

        await api.put(`/quote-maps/${mapId}/quotes`, {
          supplierIds: selectedSupplierIdsArr,
          freightBySupplier: freightBySupplierPayload,
          discountBySupplier: discountBySupplierPayload,
          unitPrices: unitPricesPayload,
          itemQuantities: itemQuantitiesForSave,
          naoCotadoItemIds: Array.from(naoCotadoItemIds),
        });

        // 3) Preparar pagamento do fornecedor da modal
        const totals = computedSupplierTotals[supplierId];
        const supplierName = suppliers.find((s) => s.id === supplierId)?.name ?? 'fornecedor';
        const fallbackDraft = {
          paymentType: OC_TYPE_AVISTA,
          paymentCondition: paymentConditionDefault(OC_TYPE_AVISTA),
          paymentDetails: '',
          pixKeyType: '',
          pixKey: '',
          observations: '',
          historico: '',
          amountToPayStr: totals ? String(totals.amountToPay) : '',
          attachments: [],
          freightType: 'S',
          totvsCodFilial: suggestedTotvsFilial,
          stockLocationId: '',
          totvsCodLoc: '',
        };

        const draft = paymentDraftBySupplier[supplierId] ?? fallbackDraft;
        const paymentType = draft.paymentType ?? OC_TYPE_AVISTA;
        const paymentCondition =
          paymentType === OC_TYPE_AVISTA
            ? TOTVS_OC_PAYMENT_AVISTA
            : draft.paymentCondition ?? paymentConditionDefault(paymentType);

        if (paymentType === OC_TYPE_AVISTA) {
          if (!draft.paymentDetails?.trim()) {
            throw new Error(`Informe os dados do pagamento para "${supplierName}".`);
          }
          if (!draft.pixKeyType?.trim()) {
            throw new Error(`Informe o tipo de chave PIX para "${supplierName}".`);
          }
          const pixKey = (draft.pixKey || '').trim();
          if (!pixKey) {
            throw new Error(`Informe a chave PIX para "${supplierName}".`);
          }
          const pixDigits = pixKey.replace(/\D/g, '');
          const pixType = draft.pixKeyType.trim().toUpperCase();
          if (pixType === 'CPF' && pixDigits.length !== 11) {
            throw new Error(
              `Chave PIX (CPF) inválida para "${supplierName}". Informe os 11 dígitos.`
            );
          }
          if (pixType === 'CNPJ' && pixDigits.length !== 14) {
            throw new Error(
              `Chave PIX (CNPJ) inválida para "${supplierName}". Informe os 14 dígitos.`
            );
          }
        }
        if (paymentType === OC_TYPE_CARTAO) {
          if (!draft.paymentDetails?.trim()) {
            throw new Error(`Informe os dados do pagamento para "${supplierName}".`);
          }
        }
        if (!draft.stockLocationId?.trim() && !draft.totvsCodLoc?.trim()) {
          throw new Error(`Informe o local de estoque para "${supplierName}".`);
        }

        const paymentBySupplierPayload = [
          {
            supplierId,
            paymentType,
            paymentCondition,
            paymentDetails: draft.paymentDetails?.trim() || undefined,
            pixKeyType: paymentType === OC_TYPE_AVISTA ? draft.pixKeyType?.trim() || undefined : undefined,
            pixKey: paymentType === OC_TYPE_AVISTA ? draft.pixKey?.trim() || undefined : undefined,
            observations: draft.observations?.trim() || undefined,
            historico: draft.historico?.trim() || undefined,
            totvsDestination: ocDestination,
            amountToPay: totals?.amountToPay,
            attachments: draft.attachments?.length ? draft.attachments : undefined,
            freightType: draft.freightType || 'S',
            totvsCodFilial: draft.totvsCodFilial || suggestedTotvsFilial,
            stockLocationId: draft.stockLocationId || undefined,
            totvsCodLoc: draft.totvsCodLoc || undefined,
          },
        ];

        // 4) Gerar a OC no backend
        const itemNotesBySupplierItem: Record<string, string> = {};
        const won = wonItemsBySupplier[supplierId] ?? [];
        for (const item of won) {
          const key = `${supplierId}:${item.id}`;
          // Sem edição no mapa, vale o detalhamento do solicitante.
          const detail = (supplierItemDetailByKey[key] ?? detalhamentoSolicitante(item)).trim();
          if (detail) itemNotesBySupplierItem[key] = detail;
        }

        const result = await api.post(
          `/quote-maps/${mapId}/generate`,
          {
            generateSupplierIds: suppliersToGenerate,
            paymentBySupplier: paymentBySupplierPayload,
            itemQuantities: itemQuantitiesForSave,
            itemNotesBySupplierItem,
          },
          { timeout: 60_000 }
        );

        return result.data;
      } finally {
        setIsGenerating(false);
      }
    },
    onSuccess: (_data, supplierId) => {
      const geradas = new Set([...generatedOcSupplierIds, ...ocFilaGeradas]);
      geradas.add(supplierId);
      setOcFilaGeradas((prev) => new Set(prev).add(supplierId));
      const proxima = (ocFila ?? []).find((id) => !geradas.has(id));
      if (ocFila && proxima) {
        setOcModalSupplierId(proxima);
      } else {
        setOcModalSupplierId(null);
        setOcFila(null);
      }
      setGeneratedOcSupplierIds((prev) => {
        const next = new Set(prev);
        next.add(supplierId);
        return next;
      });
      // Todos os itens com vencedor e todos os vencedores com OC: o rascunho da RM não serve mais.
      const restantes = vencedoresSemOc.filter((id) => id !== supplierId);
      const itensComVencedor = new Set(
        Object.values(wonItemsBySupplier).flatMap((lista) => (lista ?? []).map((it) => it.id))
      );
      const todosItensComVencedor = (selectedRequest?.items ?? []).every(
        (it) => itensComVencedor.has(it.id) || naoCotadoItemIds.has(it.id)
      );
      if (selectedRequestId && restantes.length === 0 && todosItensComVencedor) {
        const rmId = selectedRequestId;
        void api
          .delete(`/quote-maps/rascunho/${rmId}`)
          .then(() => {
            queryClient.setQueryData(['quote-map-rascunho', rmId], null);
            setRascunhoInfo(null);
            setRascunhoBaselinePendente(true);
          })
          .catch(() => undefined);
      }
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      queryClient.invalidateQueries({ queryKey: ['material-requests'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['material-requests-manage'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['material-requests-approved-map'], refetchType: 'all' });
      queryClient.invalidateQueries({ queryKey: ['material-request-detail'], refetchType: 'all' });
      const orders = (_data?.data?.orders || _data?.orders || []) as Array<{
        totvsIdMov?: number | null;
        totvsSendError?: string | null;
      }>;
      const idMovs = orders.map((o) => o.totvsIdMov).filter((n): n is number => Number(n) > 0);
      const totvsErrors = orders.map((o) => o.totvsSendError).filter((msg): msg is string => Boolean(msg?.trim()));
      if (totvsErrors.length) {
        toast.success('OC gerada no Conecta.');
        toast.error(
          `OC não enviada ao TOTVS — está em "TOTVS - OC's não enviadas" para ajuste e envio. ${totvsErrors[0]}`,
          { duration: 8000 }
        );
        return;
      }
      toast.success(
        idMovs.length
          ? `OC gerada e enviada ao TOTVS. IdMov ${idMovs.join(', ')}`
          : 'OC gerada com sucesso!'
      );
    },
    onError: (error: any) => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      const apiMsg =
        error?.response?.data?.message ||
        error?.response?.data?.error ||
        error?.message;
      toast.error(apiMsg || 'Erro ao gerar OC', { duration: 8000 });
    },
  });

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  const handleLogout = () => {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    router.push('/auth/login');
  };

  if (loadingUser) {
    return (
      <ProtectedRoute route="/ponto/mapa-cotacao">
        <MainLayout userRole={user.role || 'EMPLOYEE'} userName={user.name} onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute route="/ponto/mapa-cotacao">
      <MainLayout userRole={user.role || 'EMPLOYEE'} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title="Mapa de Cotação"
            description="Compare preços entre fornecedores e gere ordens de compra por vencedor."
          />

          <Card>
            <CardHeader className="border-b-0 pb-1">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex-shrink-0 rounded-lg bg-red-100 p-2 sm:p-3 dark:bg-red-950/40">
                    <Truck className="h-5 w-5 text-red-600 sm:h-6 sm:w-6 dark:text-red-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-gray-900 dark:text-gray-100">
                      RM's Aprovadas
                      {!loadingRequests && totalRmsAguardando > 0 ? (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950/50 dark:text-red-300">
                          {totalRmsAguardando} aguardando cotação
                        </span>
                      ) : null}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      Escolha a requisição e os fornecedores para montar o mapa
                    </p>
                  </div>
                </div>
                <div className={cadastroListClasses.cardToolbar}>
                  <button
                    type="button"
                    onClick={() => {
                      setCorrectionNote('');
                      setShowCorrectionConfirm(true);
                    }}
                    disabled={!selectedRequestId || sendToCorrectionMutation.isPending}
                    title={
                      selectedRequestId
                        ? 'Enviar RM para correção'
                        : 'Selecione uma RM para enviar à correção'
                    }
                    aria-label="Enviar RM para correção"
                    className="inline-flex h-10 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 text-sm font-medium text-amber-800 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/40"
                  >
                    <Wrench className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="hidden sm:inline">Correção</span>
                  </button>
                  <button
                    type="button"
                    onClick={clearMapSelection}
                    title="Limpar"
                    aria-label="Limpar seleção"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-4">
              {loadingRequests ? (
                <CadastroListLoading message="Carregando RMs..." />
              ) : approvedRequests.length === 0 ? (
                <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50/80 px-6 py-12 text-center dark:border-gray-600 dark:bg-gray-900/30">
                  <Truck className="mx-auto mb-3 h-10 w-10 text-gray-400 dark:text-gray-500" />
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                    Nenhuma requisição em RMs Aprovadas aguardando cotação
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
                  <div className="min-w-0 rounded-xl border border-gray-200 bg-gray-50/60 p-4 dark:border-gray-700 dark:bg-gray-900/30">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">Requisição de Material *</span>
                      <StringSingleSelectDropdown
                        value={ccFiltroRm}
                        onChange={setCcFiltroRm}
                        options={ccRmOptions}
                        allowEmpty
                        emptyOptionLabel="Todos os centros de custo"
                        placeholder="Todos os centros de custo"
                        searchPlaceholder="Pesquisar centro de custo..."
                        emptyOptionsMessage="Nenhum centro de custo."
                        className="w-full sm:w-60"
                        menuAlign="end"
                      />
                    </div>
                    <SingleSelectSearchDropdown
                      value={selectedRequestId}
                      onChange={(id: string) => {
                        if (id && id !== selectedRequestId) {
                          queryClient.invalidateQueries({ queryKey: ['material-request-detail', id] });
                          queryClient.invalidateQueries({ queryKey: ['purchase-orders', 'list-summary'] });
                        }
                        setSelectedRequestId(id);
                      }}
                      options={materialRequestOptions}
                      allowEmpty={false}
                      placeholder="Selecione uma requisição (RMs Aprovadas)"
                      searchPlaceholder="Pesquisar..."
                      emptyOptionsMessage="Nenhuma requisição disponível."
                      emptySearchMessage="Nenhuma requisição encontrada."
                      listMaxHeight={320}
                      noFocusRing
                      hideFocus
                    />
                    {(() => {
                      const opt = materialRequestOptions.find((o) => o.value === selectedRequestId);
                      if (!opt) {
                        return (
                          <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                            {materialRequestOptions.length} requisição(ões) {ccFiltroRm ? 'neste centro de custo' : 'aguardando cotação'}.
                          </p>
                        );
                      }
                      return (
                        <div className="mt-3 rounded-lg border border-gray-200 bg-white px-3 py-2.5 dark:border-gray-700 dark:bg-gray-800">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">{opt.label}</p>
                              {opt.description ? (
                                <p className="mt-0.5 whitespace-pre-line text-xs text-gray-600 dark:text-gray-300">{opt.description}</p>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {fdAssociation?.orcamentoId && fdAssociation?.contratoId ? (
                                <a
                                  href={`/ponto/orcamentos/${fdAssociation.contratoId}/${fdAssociation.orcamentoId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-600 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50"
                                  title="Abrir o orçamento da FD em outra aba"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  Orçamento
                                </a>
                              ) : null}
                              {fdAssociation?.fdArquivo?.url ? (
                                <button
                                  type="button"
                                  disabled={baixandoFd}
                                  onClick={async () => {
                                    const arq = fdAssociation.fdArquivo;
                                    if (!arq?.url) return;
                                    setBaixandoFd(true);
                                    try {
                                      await downloadUploadFile(arq.url, arq.name || `${fdAssociation.codFichaDemanda || 'Ficha de demanda'}.xlsx`);
                                    } catch {
                                      toast.error('Não foi possível baixar a ficha de demanda.');
                                    } finally {
                                      setBaixandoFd(false);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-60 dark:border-blue-600 dark:bg-blue-900/30 dark:text-blue-300 dark:hover:bg-blue-900/50"
                                  title={`Baixar a ficha de demanda ${fdAssociation.codFichaDemanda || ''}`}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  {baixandoFd ? 'Baixando...' : 'Baixar FD'}
                                </button>
                              ) : null}
                              {fdAssociation?.fdId ? (
                                <button
                                  type="button"
                                  onClick={() => setFdResumoOpen(true)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                                  title={`Ver itens já solicitados da FD ${fdAssociation.codFichaDemanda || ''}`}
                                >
                                  <ClipboardList className="h-3.5 w-3.5" />
                                  Itens da FD
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                  <div className="min-w-0 rounded-xl border border-gray-200 bg-gray-50/60 p-4 dark:border-gray-700 dark:bg-gray-900/30">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">Fornecedores</span>
                      <StringSingleSelectDropdown
                        value={ufFornecedor}
                        onChange={setUfFornecedor}
                        options={ufsComFornecedor}
                        allowEmpty
                        emptyOptionLabel="Todos os estados"
                        placeholder="Todos os estados"
                        searchPlaceholder="Pesquisar UF..."
                        emptyOptionsMessage="Nenhum estado."
                        className="w-full sm:w-44"
                        menuAlign="end"
                      />
                    </div>
                    <MultiSelectSearchDropdown
                      options={supplierOptions}
                      selected={Array.from(selectedSupplierIds)}
                      onChange={(ids) => {
                        const next = new Set(ids);
                        setSelectedSupplierIds(next);
                        setSelectedSuppliersById((prev) => {
                          const kept: Record<string, Supplier> = {};
                          for (const id of next) {
                            const fromSearch = (suppliersSearchData || []).find((s) => s.id === id);
                            kept[id] = fromSearch || prev[id] || ({ id, code: '', name: id, isActive: true } as Supplier);
                          }
                          return kept;
                        });
                      }}
                      onSearchChange={handleSupplierSearchChange}
                      filterLocally={false}
                      placeholder="Selecione fornecedores para comparar..."
                      searchPlaceholder="Digite nome, fantasia ou CNPJ..."
                      emptyOptionsMessage={
                        ufFornecedor ? `Nenhum fornecedor em ${ufFornecedor}.` : 'Digite para buscar fornecedores.'
                      }
                      emptySearchMessage="Nenhum fornecedor encontrado."
                      listMaxHeight={280}
                      noFocusRing
                      hideFocus
                    />
                    {selectedSupplierIds.size > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {Array.from(selectedSupplierIds).map((id) => {
                          const s = selectedSuppliersById[id] || suppliers.find((x) => x.id === id);
                          const nome = s ? s.tradeName?.trim() || s.name?.trim() || s.code || id : id;
                          return (
                            <span
                              key={id}
                              className="inline-flex max-w-full items-center gap-1 rounded-full border border-gray-300 bg-white py-0.5 pl-2.5 pr-1 text-xs font-medium text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
                            >
                              <span className="truncate">
                                {nome}
                                {s?.state ? ` (${s.state})` : ''}
                              </span>
                              <button
                                type="button"
                                aria-label={`Tirar ${nome}`}
                                title="Tirar"
                                onClick={() => {
                                  const next = new Set(selectedSupplierIds);
                                  next.delete(id);
                                  setSelectedSupplierIds(next);
                                  setSelectedSuppliersById((prev) => {
                                    const kept = { ...prev };
                                    delete kept[id];
                                    return kept;
                                  });
                                }}
                                className="rounded-full p-0.5 text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:hover:bg-gray-700 dark:hover:text-gray-100"
                              >
                                <X className="h-3 w-3" aria-hidden />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                        Nenhum fornecedor escolhido para comparar.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {fdAssociation?.itens && fdAssociation.itens.length > 0 && selectedRequestId ? (
            <Card className={cadastroListClasses.card}>
              <CardHeader className={cadastroListClasses.cardHeader}>
                <div className={cadastroListClasses.cardHeaderRow}>
                  <div className={cadastroListClasses.cardHeaderIconRow}>
                    <div className="flex-shrink-0 rounded-lg bg-amber-100 p-2 sm:p-3 dark:bg-amber-900/30">
                      <FileText className="h-5 w-5 text-amber-700 sm:h-6 sm:w-6 dark:text-amber-400" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                        Itens da FD
                      </h3>
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        {fdAssociation.codFichaDemanda || 'Ficha de Demanda'}
                        {' · Custo estimado 40%'}
                      </p>
                    </div>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="px-0 pb-0">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="text-gray-500 dark:text-gray-400">
                      <tr className="border-b border-gray-200 dark:border-gray-700">
                        <th className="px-3 py-2 font-medium">Etapa</th>
                        <th className="px-3 py-2 font-medium">Item da FD</th>
                        <th className="whitespace-nowrap px-3 py-2 font-medium">Qtd. FD</th>
                        <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Custo est. 40%</th>
                        <th className="px-3 py-2 font-medium">Material</th>
                        <th className="whitespace-nowrap px-3 py-2 text-right font-medium">Qtd. pedida</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fdAssociation.itens.map((it) => {
                        const atencao = it.alertas.length > 0;
                        const linhas = it.materiais.length > 0 ? it.materiais : [null];
                        return linhas.map((m, idx) => (
                          <tr
                            key={`${it.fdItemKey}-${idx}`}
                            className={`border-b border-gray-100 align-top last:border-0 dark:border-gray-800 ${
                              atencao ? 'bg-red-50/70 dark:bg-red-950/25' : ''
                            }`}
                          >
                            {idx === 0 && (
                              <>
                                <td className="px-3 py-2 text-[11px] uppercase text-gray-500 dark:text-gray-400" rowSpan={linhas.length}>
                                  {it.etapa}
                                </td>
                                <td className="px-3 py-2" rowSpan={linhas.length}>
                                  <p className={`font-medium ${atencao ? 'text-red-800 dark:text-red-200' : 'text-gray-900 dark:text-gray-100'}`}>
                                    <span className="mr-1.5 tabular-nums opacity-70">{it.fdItem}</span>
                                    {it.descricao}
                                  </p>
                                  {atencao && (
                                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-red-700 dark:text-red-300">
                                      <AlertTriangle className="h-3 w-3" aria-hidden />
                                      {it.alertas.map((a) => a === '1:N' ? 'vários materiais' : a === 'unidade' ? 'unidade diferente da FD' : a).join(' e ')}
                                    </p>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-700 dark:text-gray-300" rowSpan={linhas.length}>
                                  {it.quantidadeFd != null
                                    ? `${Number(it.quantidadeFd).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} ${it.unidadeFd}`
                                    : '—'}
                                </td>
                                <td
                                  className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-900 dark:text-gray-100"
                                  rowSpan={linhas.length}
                                  title={it.custoEstimado40 == null ? 'Abra a FD no orçamento para registrar o custo estimado do item.' : undefined}
                                >
                                  {it.custoEstimado40 != null
                                    ? Number(it.custoEstimado40).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })
                                    : '—'}
                                </td>
                              </>
                            )}
                            <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                              {m?.materialLabel || '—'}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-gray-900 dark:text-gray-100">
                              {m ? `${Number(m.quantity).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} ${m.unit}` : '—'}
                            </td>
                          </tr>
                        ));
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          ) : null}

              <Card className={cadastroListClasses.card}>
                <CardHeader className={cadastroListClasses.cardHeader}>
                  <div className={cadastroListClasses.cardHeaderRow}>
                    <div className={cadastroListClasses.cardHeaderIconRow}>
                      <div className="flex-shrink-0 rounded-lg bg-green-100 p-2 sm:p-3 dark:bg-green-900/30">
                        <FileSpreadsheet className="h-5 w-5 text-green-700 sm:h-6 sm:w-6 dark:text-green-400" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                          Cotações
                        </h3>
                        <p className="text-sm text-gray-600 dark:text-gray-400">
                          Preços, quantidades e vencedor por item da SC
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    {selectedRequestId ? (
                      <div className="flex flex-col items-end text-xs leading-tight">
                        {rascunhoAlterado ? (
                          <span className="font-medium text-amber-600 dark:text-amber-400">Alterações não salvas</span>
                        ) : null}
                        {rascunhoInfo ? (
                          <span className="text-gray-500 dark:text-gray-400">
                            Rascunho{rascunhoInfo.updatedByName ? ` de ${rascunhoInfo.updatedByName.split(' ')[0]}` : ''},{' '}
                            {formatDateTimeBR(rascunhoInfo.updatedAt)} ·{' '}
                            <button
                              type="button"
                              onClick={() => void descartarRascunho()}
                              className="font-medium text-red-600 hover:underline dark:text-red-400"
                            >
                              Descartar rascunho
                            </button>
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void salvarRascunho()}
                      disabled={!selectedRequestId || !selectedRequest || salvandoRascunho || selectedSupplierIds.size === 0}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                      title={
                        selectedSupplierIds.size === 0
                          ? 'Escolha a RM e os fornecedores para salvar o rascunho'
                          : 'Salvar o mapa para continuar depois'
                      }
                    >
                      <Save className="h-4 w-4" aria-hidden />
                      {salvandoRascunho ? 'Salvando…' : 'Salvar rascunho'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportModalOpen(true)}
                      disabled={!selectedRequestId || !selectedRequest || ocItems.length === 0}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                      title={selectedRequestId ? 'Exportar o mapa em PDF ou Excel' : 'Escolha uma RM para exportar'}
                    >
                      <Download className="h-4 w-4" aria-hidden />
                      Exportar
                    </button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  {!selectedRequestId ? (
                    <div className="py-8 text-center">
                      <FileSpreadsheet className="mx-auto mb-4 h-12 w-12 text-gray-400 dark:text-gray-500" />
                      <p className="text-gray-500 dark:text-gray-400">Lista de cotações vazia</p>
                      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                        Escolha uma requisição de Material acima para ver os itens.
                      </p>
                    </div>
                  ) : loadingSelectedRequest || !selectedRequest ? (
                    <CadastroListLoading message="Carregando itens da RM..." />
                  ) : (
                    <>
                      {(selectedRequestRaw?.items ?? []).some((i) => i.status === 'CANCELLED') ? (
                        <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-700 dark:bg-gray-900/40">
                          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                            Itens cancelados nesta RM (fora da cotação)
                          </p>
                          <ul className="mt-1 space-y-1">
                            {(selectedRequestRaw?.items ?? [])
                              .filter((i) => i.status === 'CANCELLED')
                              .map((i) => (
                                <li key={i.id} className="text-xs text-gray-600 dark:text-gray-300">
                                  <span className="font-medium">{materialItemLabel(i)}</span> ({Number(i.quantity)} {i.unit || ''})
                                  {describeRmItemProcurementNote(i.procurementNote)
                                    ? `. ${describeRmItemProcurementNote(i.procurementNote)}`
                                    : ''}
                                </li>
                              ))}
                          </ul>
                        </div>
                      ) : null}
                  <div className="table-scroll">
                          <table className={`${cadastroListClasses.table} min-w-[40rem] !table-auto text-sm`}>
                            <thead className="border-b border-gray-200 dark:border-gray-700">
                              <tr>
                                <th className={`${cadastroListClasses.thCenter} w-12`}>Item</th>
                                <th className={`${cadastroListClasses.th} whitespace-nowrap`}>Código</th>
                                <th className={`${cadastroListClasses.th} min-w-[18rem]`}>Material</th>
                                <th className={cadastroListClasses.thCenter}>Unidade</th>
                                <th className={cadastroListClasses.thCenter}>Qtd. RM</th>
                                <th className={cadastroListClasses.thCenter}>Qtd. OC</th>
                                <th
                                  className={cadastroListClasses.thCenter}
                                  title="Referência da RM — não entra na OC"
                                >
                                  Valor referência
                                </th>
                                {Array.from(selectedSupplierIds).map((supplierId, supplierIndex, supplierIds) => {
                                  const sup = suppliers.find((x) => x.id === supplierId);
                                  return (
                                    <th
                                      key={supplierId}
                                      // Largura fixa: nome longo quebra em até 2 linhas (completo ao passar o mouse).
                                      className={`${cadastroListClasses.thCenter} w-[10rem] min-w-[10rem] max-w-[10rem] normal-case tracking-normal border-l border-gray-200 dark:border-gray-700 ${
                                        supplierIndex === supplierIds.length - 1
                                          ? 'border-r border-gray-200 dark:border-gray-700'
                                          : ''
                                      }`}
                                      title={sup ? `${sup.code ? `${sup.code} - ` : ''}${sup.tradeName?.trim() || sup.name}` : supplierId}
                                    >
                                      <span className="line-clamp-2 whitespace-normal break-words text-xs leading-snug text-gray-800 dark:text-gray-200">
                                        {sup ? sup.tradeName?.trim() || sup.name : supplierId}
                                      </span>
                                      {formatCnpjFornecedor(sup?.cnpj) ? (
                                        // flex + justify-center: o CNPJ (mais largo que a coluna) fica centralizado, sem pender para a direita.
                                        <span className="mt-0.5 flex justify-center whitespace-nowrap text-[11px] font-normal tabular-nums text-gray-500 dark:text-gray-400">
                                          {formatCnpjFornecedor(sup?.cnpj)}
                                        </span>
                                      ) : null}
                                    </th>
                                  );
                                })}
                                <th className={cadastroListClasses.thCenter}>Vencedor</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                              {ocItems.map((item, itemIndex) => {
                                const winner = winnersByItem.find((w) => w.itemId === item.id) || null;
                                const winnerSupplier = suppliers.find((s) => s.id === winner?.winnerSupplierId);
                                const unitLabel = item.unit || '-';
                                const maxQty = Number(item.quantity);
                                const qty = ocItemQtyByItemId[item.id] ?? maxQty;
                                const refUnit = itemReferenceUnitPrice(item);
                                const winnerUnit =
                                  winner?.winnerSupplierId != null
                                    ? parseMapUnitPrice(
                                        unitPriceBySupplierItem[`${winner.winnerSupplierId}:${item.id}`] ?? ''
                                      )
                                    : null;
                                const winnerTotal =
                                  winnerUnit == null ? null : winnerUnit * qty;
                                const naoCotado = naoCotadoItemIds.has(item.id);

                                return (
                                  <tr
                                    key={item.id}
                                    className={`${getListTableRowClassName(false)} ${
                                      naoCotado ? 'bg-gray-50 text-gray-400 dark:bg-gray-900/50' : ''
                                    }`}
                                  >
                                    <td className={`${cadastroListClasses.tdCenter} tabular-nums font-medium text-gray-800 dark:text-gray-200`}>
                                      {itemIndex + 1}
                                    </td>
                                    <td className={`${cadastroListClasses.td} whitespace-nowrap tabular-nums text-gray-700 dark:text-gray-300`}>
                                      {materialProductCode(item.material) || '—'}
                                    </td>
                                    <td className={cadastroListClasses.td}>
                                      <p className="font-medium text-gray-900 dark:text-gray-100">
                                        {materialItemLabel(item)}
                                      </p>
                                      {detalhamentoSolicitante(item) ? (
                                        <p className="mt-0.5 text-xs font-bold text-gray-700 dark:text-gray-200">
                                          Detalhamento do solicitante: {detalhamentoSolicitante(item)}
                                        </p>
                                      ) : null}
                                      {item.procurementNote?.kind === 'RETURNED' ? (
                                        <p className="mt-1 inline-block rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                                          {describeRmItemProcurementNote(item.procurementNote)}
                                        </p>
                                      ) : null}
                                      <label
                                        className="mt-1.5 flex w-fit cursor-pointer select-none items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300"
                                        title="Confirma que este item não foi cotado: fica sem vencedor e não vai para nenhuma OC. Continua pendente na RM."
                                      >
                                        <input
                                          type="checkbox"
                                          checked={naoCotado}
                                          onChange={(e) => {
                                            const marcar = e.target.checked;
                                            setNaoCotadoItemIds((prev) => {
                                              const next = new Set(prev);
                                              if (marcar) next.add(item.id);
                                              else next.delete(item.id);
                                              return next;
                                            });
                                          }}
                                          className="h-3.5 w-3.5 rounded border-gray-300 text-red-600 focus:ring-red-500 dark:border-gray-600"
                                        />
                                        Não cotado — não vai para OC
                                      </label>
                                    </td>
                                    <td className={cadastroListClasses.tdCenter}>{unitLabel}</td>
                                    <td className={`${cadastroListClasses.tdCenter} tabular-nums font-medium`}>
                                      {maxQty}
                                    </td>
                                    <td className={cadastroListClasses.tdCenter}>
                                      <MapClickToEditNumber
                                        value={qty}
                                        min={0.0001}
                                        max={maxQty}
                                        ariaLabel="Quantidade na OC"
                                        onChange={(q) =>
                                          setOcItemQtyByItemId((prev) => ({ ...prev, [item.id]: q }))
                                        }
                                      />
                                    </td>
                                    <td
                                      className={`${cadastroListClasses.tdCenter} tabular-nums text-gray-600 dark:text-gray-300`}
                                    >
                                      {refUnit == null ? '—' : formatCurrencyBR(refUnit)}
                                    </td>

                                    {Array.from(selectedSupplierIds).map((supplierId, supplierIndex, supplierIds) => {
                                      const key = `${supplierId}:${item.id}`;
                                      const isWinner = winner?.winnerSupplierId === supplierId;
                                      const borderCls = `border-l border-gray-200 dark:border-gray-700 ${
                                        supplierIndex === supplierIds.length - 1
                                          ? 'border-r border-gray-200 dark:border-gray-700'
                                          : ''
                                      }`;

                                      return (
                                        <MapSupplierPriceCell
                                          key={supplierId}
                                          value={unitPriceBySupplierItem[key] ?? ''}
                                          quantity={qty}
                                          isWinner={isWinner}
                                          borderClassName={borderCls}
                                          navColuna={supplierId}
                                          navLinha={itemIndex}
                                          ariaLabel={`Valor unitário ${suppliers.find((x) => x.id === supplierId)?.name ?? supplierId}`}
                                          onChange={(next) => {
                                            setUnitPriceBySupplierItem((prev) => ({
                                              ...prev,
                                              [key]: next,
                                            }));
                                          }}
                                        />
                                      );
                                    })}

                                    <td className={cadastroListClasses.tdCenter}>
                                      {winnerSupplier && winner ? (
                                        <div className="flex min-w-0 flex-col items-center gap-0.5">
                                          <span className="max-w-full truncate text-xs font-semibold text-green-700 dark:text-green-300">
                                            {winnerSupplier.name}
                                          </span>
                                          <span className="text-sm font-medium tabular-nums text-green-700 dark:text-green-300">
                                            {winnerUnit == null
                                              ? '—'
                                              : formatMapUnitPriceBR(winnerUnit)}
                                          </span>
                                          <span className="text-xs tabular-nums text-emerald-600 dark:text-emerald-400/90">
                                            {winnerTotal == null
                                              ? '—'
                                              : formatCurrencyBR(winnerTotal)}
                                          </span>
                                          {winner.technicalTie ? (
                                            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                                              Empate técnico
                                            </span>
                                          ) : null}
                                        </div>
                                      ) : naoCotado ? (
                                        <span className="text-xs font-medium text-gray-500 dark:text-gray-400">
                                          Não cotado
                                          <br />
                                          fora da OC
                                        </span>
                                      ) : (
                                        <span className="text-gray-400 dark:text-gray-500">—</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                              {selectedSupplierIds.size > 0 ? (
                                <tr className="border-t border-gray-200 bg-gray-50/80 dark:border-gray-700 dark:bg-gray-900/40">
                                  <td
                                    colSpan={7}
                                    className={`${cadastroListClasses.td} text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`}
                                  >
                                    Frete
                                  </td>
                                  {Array.from(selectedSupplierIds).map((supplierId, supplierIndex, supplierIds) => {
                                    const sup = suppliers.find((x) => x.id === supplierId);
                                    const borderCls = `border-l border-gray-200 dark:border-gray-700 ${
                                      supplierIndex === supplierIds.length - 1
                                        ? 'border-r border-gray-200 dark:border-gray-700'
                                        : ''
                                    }`;
                                    return (
                                      <MapFreightCell
                                        key={`frete-${supplierId}`}
                                        value={freightBySupplier[supplierId] ?? ''}
                                        borderClassName={borderCls}
                                        navColuna={supplierId}
                                        navLinha={ocItems.length}
                                        ariaLabel={`Frete ${sup?.name ?? supplierId}`}
                                        onChange={(next) => {
                                          setFreightBySupplier((prev) => ({
                                            ...prev,
                                            [supplierId]: next,
                                          }));
                                        }}
                                      />
                                    );
                                  })}
                                  <td className={cadastroListClasses.tdCenter} />
                                </tr>
                              ) : null}
                              {selectedSupplierIds.size > 0 ? (
                                <tr className="border-t border-gray-200 bg-gray-50/80 dark:border-gray-700 dark:bg-gray-900/40">
                                  <td
                                    colSpan={7}
                                    className={`${cadastroListClasses.td} text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`}
                                  >
                                    Desconto
                                  </td>
                                  {Array.from(selectedSupplierIds).map((supplierId, supplierIndex, supplierIds) => {
                                    const sup = suppliers.find((x) => x.id === supplierId);
                                    const borderCls = `border-l border-gray-200 dark:border-gray-700 ${
                                      supplierIndex === supplierIds.length - 1
                                        ? 'border-r border-gray-200 dark:border-gray-700'
                                        : ''
                                    }`;
                                    return (
                                      <MapFreightCell
                                        key={`desconto-${supplierId}`}
                                        value={discountBySupplier[supplierId] ?? ''}
                                        borderClassName={borderCls}
                                        navColuna={supplierId}
                                        navLinha={ocItems.length + 1}
                                        ariaLabel={`Desconto ${sup?.name ?? supplierId}`}
                                        onChange={(next) => {
                                          setDiscountBySupplier((prev) => ({
                                            ...prev,
                                            [supplierId]: next,
                                          }));
                                        }}
                                      />
                                    );
                                  })}
                                  <td className={cadastroListClasses.tdCenter} />
                                </tr>
                              ) : null}
                              {selectedSupplierIds.size > 0 ? (
                                <tr className="border-t border-gray-200 bg-gray-50/80 dark:border-gray-700 dark:bg-gray-900/40">
                                  <td
                                    colSpan={7}
                                    className={`${cadastroListClasses.td} text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`}
                                  >
                                    Valor total
                                  </td>
                                  {Array.from(selectedSupplierIds).map((supplierId, supplierIndex, supplierIds) => {
                                    const wonCount = (wonItemsBySupplier[supplierId] ?? []).length;
                                    const totals = computedSupplierTotals[supplierId];
                                    const borderCls = `border-l border-gray-200 dark:border-gray-700 ${
                                      supplierIndex === supplierIds.length - 1
                                        ? 'border-r border-gray-200 dark:border-gray-700'
                                        : ''
                                    }`;
                                    return (
                                      <td
                                        key={`total-${supplierId}`}
                                        className={`${cadastroListClasses.tdCenter} ${borderCls}`}
                                      >
                                        {wonCount > 0 && totals ? (
                                          <span className="text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                                            {formatCurrencyBR(totals.amountToPay)}
                                          </span>
                                        ) : (
                                          <span className="text-gray-400 dark:text-gray-500">—</span>
                                        )}
                                      </td>
                                    );
                                  })}
                                  <td className={cadastroListClasses.tdCenter} />
                                </tr>
                              ) : null}
                              {selectedSupplierIds.size > 0 ? (
                                <tr className="border-t border-gray-200 dark:border-gray-700">
                                  <td
                                    colSpan={7}
                                    className={`${cadastroListClasses.td} text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400`}
                                  >
                                    <div className="flex flex-wrap items-center gap-3">
                                      <span>Ordem de compra</span>
                                      {vencedoresSemOc.length >= 2 ? (
                                        <button
                                          type="button"
                                          onClick={abrirTodasAsOcs}
                                          className="inline-flex h-8 items-center rounded-lg bg-red-600 px-3 text-xs font-semibold normal-case tracking-normal text-white transition-colors hover:bg-red-700"
                                        >
                                          Gerar todas as OCs ({vencedoresSemOc.length})
                                        </button>
                                      ) : null}
                                    </div>
                                  </td>
                                  {Array.from(selectedSupplierIds).map((supplierId, supplierIndex, supplierIds) => {
                                    const wonCount = (wonItemsBySupplier[supplierId] ?? []).length;
                                    const totals = computedSupplierTotals[supplierId];
                                    const alreadyHasOc = generatedOcSupplierIds.has(supplierId);
                                    const borderCls = `border-l border-gray-200 dark:border-gray-700 ${
                                      supplierIndex === supplierIds.length - 1
                                        ? 'border-r border-gray-200 dark:border-gray-700'
                                        : ''
                                    }`;
                                    return (
                                      <td
                                        key={`gerar-oc-${supplierId}`}
                                        className={`${cadastroListClasses.tdCenter} ${borderCls}`}
                                      >
                                        {alreadyHasOc ? (
                                          <span className="inline-flex h-8 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                                            OC gerada
                                          </span>
                                        ) : wonCount > 0 ? (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              prepararPagamentoOc(supplierId);
                                              setOcFila(null);
                                              setOcModalSupplierId(supplierId);
                                            }}
                                            className="inline-flex h-8 items-center rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                                          >
                                            Gerar OC
                                          </button>
                                        ) : (
                                          <span className="text-gray-400 dark:text-gray-500">—</span>
                                        )}
                                      </td>
                                    );
                                  })}
                                  <td className={cadastroListClasses.tdCenter} />
                                </tr>
                              ) : null}
                            </tbody>
                          </table>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
        </PageStack>

        {(() => {
          const sid = ocModalSupplierId;
          if (!sid) return null;
          const sup = suppliers.find((s) => s.id === sid);
          const totals = computedSupplierTotals[sid];
          const itemsWon = wonItemsBySupplier[sid] ?? [];
          const draft = paymentDraftBySupplier[sid] ?? emptyPaymentDraft(suggestedTotvsFilial);
          const payType = draft.paymentType ?? OC_TYPE_AVISTA;
          const paymentConditionValue =
            draft.paymentCondition ?? paymentConditionDefault(payType);
          // OC TOTVS com desconto: o desconto vai diluído nos preços (mesma conta do envio) — mostra original × com desconto.
          const descontoOc = parseMapUnitPrice(discountBySupplier[sid] ?? '') ?? 0;
          const diluicaoOc =
            destinoOcDoFornecedor(draft.destino) === 'TOTVS' && descontoOc > 0
              ? diluirDescontoOc(
                  itemsWon.map((it) => ({
                    id: it.id,
                    quantidade: ocItemQtyByItemId[it.id] ?? Number(it.quantity),
                    precoUnitario: parseMapUnitPrice(unitPriceBySupplierItem[`${sid}:${it.id}`] ?? '') ?? 0,
                  })),
                  descontoOc
                )
              : null;
          const precoComDescontoPorItem = new Map(
            diluicaoOc?.aplicado ? diluicaoOc.items.map((it) => [it.id, it.precoUnitario] as const) : []
          );
          const closeOcModal = () => {
            if (isGenerating) return;
            setOcModalSupplierId(null);
            setOcFila(null);
          };

          return (
            <Modal
              isOpen={Boolean(ocModalSupplierId)}
              onClose={closeOcModal}
              title={
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-semibold text-gray-900 dark:text-gray-100">
                    {ocFila && ocFila.length > 1 && ocFila.includes(sid)
                      ? `Gerar OC ${ocFila.indexOf(sid) + 1} de ${ocFila.length} - ${sup?.tradeName?.trim() || sup?.name || 'Fornecedor'}`
                      : `Gerar OC - ${sup?.tradeName?.trim() || sup?.name || 'Fornecedor'}`}
                  </h3>
                  {totals ? (
                    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-gray-500 dark:text-gray-400">
                      <span>
                        Frete:{' '}
                        <span className="font-medium text-gray-800 dark:text-gray-200">
                          {formatCurrencyBR(totals.freight)}
                        </span>
                      </span>
                      <span>
                        Desconto:{' '}
                        <span className="font-medium text-gray-800 dark:text-gray-200">
                          {formatCurrencyBR(totals.discount)}
                        </span>
                      </span>
                      <span>
                        Itens:{' '}
                        <span className="font-medium text-gray-800 dark:text-gray-200">
                          {formatCurrencyBR(totals.itemsTotal)}
                        </span>
                      </span>
                      <span>
                        Total OC:{' '}
                        <span className="font-medium text-gray-800 dark:text-gray-200">
                          {formatCurrencyBR(totals.amountToPay)}
                        </span>
                      </span>
                    </p>
                  ) : null}
                </div>
              }
              size="5xl"
              contentOverflowVisible
            >
              <div className="space-y-5">
                {ocFila && ocFila.length > 1 ? (
                  <div className="-mt-1 space-y-3 border-b-2 border-gray-200 pb-4 dark:border-gray-700">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                        {ocFila.length} OCs para gerar · uma por fornecedor
                      </p>
                      <p className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        {ocFila.filter((id) => ocFilaGeradas.has(id) || generatedOcSupplierIds.has(id)).length} de{' '}
                        {ocFila.length} gerada(s)
                      </p>
                    </div>
                    <div
                      className="grid gap-2"
                      style={{ gridTemplateColumns: `repeat(${Math.min(ocFila.length, 4)}, minmax(0, 1fr))` }}
                      role="tablist"
                      aria-label="OCs a gerar"
                    >
                      {ocFila.map((id, idx) => {
                        const ativo = id === sid;
                        const feita = ocFilaGeradas.has(id) || generatedOcSupplierIds.has(id);
                        const s = suppliers.find((x) => x.id === id);
                        const t = computedSupplierTotals[id];
                        return (
                          <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={ativo}
                            disabled={isGenerating || feita}
                            onClick={() => setOcModalSupplierId(id)}
                            className={`relative flex min-w-0 flex-col items-start gap-1 rounded-xl border-2 px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed ${
                              feita
                                ? 'border-emerald-400 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/40'
                                : ativo
                                  ? 'border-red-600 bg-red-50 shadow-sm dark:border-red-500 dark:bg-red-950/40'
                                  : 'border-gray-200 bg-white hover:border-gray-400 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-gray-500'
                            }`}
                          >
                            <span
                              className={`text-[11px] font-bold uppercase tracking-wider ${
                                feita
                                  ? 'text-emerald-700 dark:text-emerald-300'
                                  : ativo
                                    ? 'text-red-700 dark:text-red-300'
                                    : 'text-gray-500 dark:text-gray-400'
                              }`}
                            >
                              OC {idx + 1} de {ocFila.length} · {feita ? '✓ Gerada' : ativo ? 'Preenchendo' : 'Pendente'}
                            </span>
                            <span className="w-full truncate text-sm font-semibold text-gray-900 dark:text-gray-100">
                              {s ? s.tradeName?.trim() || s.name : id}
                            </span>
                            {t ? (
                              <span className="text-xs tabular-nums text-gray-600 dark:text-gray-300">
                                {formatCurrencyBR(t.amountToPay)}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                <div>
                  <span className={mapLabelCls}>
                    Destino da OC{ocDestinoLivre ? <span className="text-red-600"> *</span> : null}
                  </span>
                  <div
                    role="radiogroup"
                    aria-label="Destino da OC"
                    aria-required={ocDestinoLivre}
                    className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                  >
                    {(['CONECTA', 'TOTVS'] as const).map((option) => {
                      const active = destinoOcDoFornecedor(draft.destino) === option;
                      const selectable = ocDestinoLivre && !isGenerating;
                      return (
                        <button
                          key={option}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={!selectable}
                          onClick={() =>
                            setPaymentDraftBySupplier((prev) => {
                              const atual = prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial);
                              // OC TOTVS não tem pagamento no cartão: volta para À vista.
                              const semCartao =
                                option === 'TOTVS' && atual.paymentType === OC_TYPE_CARTAO
                                  ? {
                                      paymentType: OC_TYPE_AVISTA,
                                      paymentCondition: paymentConditionDefault(OC_TYPE_AVISTA),
                                    }
                                  : {};
                              return { ...prev, [sid]: { ...atual, destino: option, ...semCartao } };
                            })
                          }
                          className={mapDestinationSegmentCls(active, selectable)}
                        >
                          {ocDestinationLabel(option)}
                        </button>
                      );
                    })}
                  </div>
                  <p
                    className={`mt-1 text-xs ${
                      destinoOcDoFornecedor(draft.destino)
                        ? 'text-gray-500 dark:text-gray-400'
                        : 'font-medium text-red-600 dark:text-red-400'
                    }`}
                  >
                    {!destinoOcDoFornecedor(draft.destino)
                      ? 'Obrigatório: escolha se a OC segue no Conecta ou vai para o TOTVS.'
                      : destinoOcDoFornecedor(draft.destino) === 'CONECTA'
                        ? 'Segue o fluxo de aprovação no Conecta.'
                        : 'Enviada ao TOTVS ao gerar, sem aprovação no Conecta.'}
                  </p>
                </div>

                <div>
                  <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                    Itens da OC
                  </h4>
                  <div className="table-scroll rounded-lg border border-gray-200 dark:border-gray-700">
                    <table className={`${cadastroListClasses.table} !table-auto text-sm`}>
                      <thead className="border-b border-gray-200 bg-gray-50/80 dark:border-gray-700 dark:bg-gray-900/40">
                        <tr>
                          <th className={`${cadastroListClasses.thCenter} w-12`}>Item</th>
                          <th className={`${cadastroListClasses.th} whitespace-nowrap`}>Código</th>
                          <th className={cadastroListClasses.th}>Material</th>
                          <th className={`${cadastroListClasses.th} min-w-[12rem]`}>Detalhamento</th>
                          <th className={cadastroListClasses.thCenter}>Unidade</th>
                          <th className={cadastroListClasses.thCenter}>Qtd. OC</th>
                          <th className={cadastroListClasses.thNumeric}>Valor unit.</th>
                          {precoComDescontoPorItem.size > 0 ? (
                            <th className={`${cadastroListClasses.thNumeric} whitespace-nowrap`}>Valor c/ desc.</th>
                          ) : null}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800">
                        {itemsWon.map((item) => {
                          const itemNo = ocItems.findIndex((i) => i.id === item.id) + 1;
                          const unitLabel = item.unit || '-';
                          const maxQty = Number(item.quantity);
                          const qty = ocItemQtyByItemId[item.id] ?? maxQty;
                          const priceKey = `${sid}:${item.id}`;
                          const unitParsed = parseMapUnitPrice(
                            unitPriceBySupplierItem[priceKey] ?? ''
                          );
                          const detailKey = `${sid}:${item.id}`;
                          return (
                            <tr key={item.id} className={getListTableRowClassName(false)}>
                              <td
                                className={`${cadastroListClasses.tdCenter} tabular-nums font-medium text-gray-800 dark:text-gray-200`}
                              >
                                {itemNo > 0 ? itemNo : '—'}
                              </td>
                              <td className={`${cadastroListClasses.td} whitespace-nowrap tabular-nums text-gray-700 dark:text-gray-300`}>
                                {materialProductCode(item.material) || '—'}
                              </td>
                              <td className={cadastroListClasses.td}>
                                <p className="font-medium text-gray-900 dark:text-gray-100">
                                  {materialItemLabel(item)}
                                </p>
                                {detalhamentoSolicitante(item) ? (
                                  <p className="mt-0.5 text-xs font-bold text-gray-700 dark:text-gray-200">
                                    Detalhamento do solicitante: {detalhamentoSolicitante(item)}
                                  </p>
                                ) : null}
                              </td>
                              <td className={cadastroListClasses.td}>
                                <input
                                  type="text"
                                  value={supplierItemDetailByKey[detailKey] ?? detalhamentoSolicitante(item)}
                                  onChange={(e) => {
                                    const next = e.target.value;
                                    setSupplierItemDetailByKey((prev) => ({
                                      ...prev,
                                      [detailKey]: next,
                                    }));
                                  }}
                                  placeholder="Opcional"
                                  className={`${mapFieldCls} min-w-[10rem]`}
                                  aria-label={`Detalhamento do item para ${sup?.name ?? 'fornecedor'}`}
                                />
                              </td>
                              <td className={cadastroListClasses.tdCenter}>{unitLabel}</td>
                              <td
                                className={`${cadastroListClasses.tdCenter} tabular-nums font-medium`}
                              >
                                {qty}
                              </td>
                              <td
                                className={`${cadastroListClasses.tdNumeric} tabular-nums font-medium text-gray-900 dark:text-gray-100`}
                              >
                                {unitParsed == null ? '—' : formatMapUnitPriceBR(unitParsed)}
                              </td>
                              {precoComDescontoPorItem.size > 0 ? (
                                <td
                                  className={`${cadastroListClasses.tdNumeric} tabular-nums font-medium text-emerald-700 dark:text-emerald-300`}
                                >
                                  {precoComDescontoPorItem.has(item.id)
                                    ? `R$ ${precoComDescontoPorItem
                                        .get(item.id)!
                                        .toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`
                                    : '—'}
                                </td>
                              ) : null}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {diluicaoOc?.aplicado ? (
                    <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">
                      No TOTVS o desconto de <strong>{formatCurrencyBR(diluicaoOc.desconto)}</strong> vai diluído nos
                      preços dos itens (o frete não muda). Itens: original{' '}
                      <strong>{formatCurrencyBR(diluicaoOc.totalOriginal)}</strong> → com desconto{' '}
                      <strong>{formatCurrencyBR(diluicaoOc.totalComDesconto)}</strong>. O valor original e o com
                      desconto ficam registrados no histórico da OC no TOTVS.
                    </p>
                  ) : null}
                </div>

                <OcFilialField
                  value={draft.totvsCodFilial || suggestedTotvsFilial}
                  onChange={(code) => {
                    setPaymentDraftBySupplier((prev) => ({
                      ...prev,
                      [sid]: {
                        ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                        totvsCodFilial: code,
                        stockLocationId: '',
                        totvsCodLoc: '',
                      },
                    }));
                  }}
                  labelClassName={mapLabelCls}
                />

                <OcCostCenterField
                  label={formatOcCostCenterLabel(
                    selectedRequestRaw?.costCenter ||
                      approvedRequests.find((r) => r.id === selectedRequestId)?.costCenter
                  )}
                  labelClassName={mapLabelCls}
                />

                <OcStockLocationField
                  value={draft.stockLocationId}
                  costCenterId={
                    (selectedRequestRaw?.costCenter ||
                      approvedRequests.find((r) => r.id === selectedRequestId)?.costCenter)?.id
                  }
                  filial={draft.totvsCodFilial || suggestedTotvsFilial}
                  labelClassName={mapLabelCls}
                  onChange={(loc) => {
                    setPaymentDraftBySupplier((prev) => ({
                      ...prev,
                      [sid]: {
                        ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                        stockLocationId: loc?.id || '',
                        totvsCodLoc: loc?.code || '',
                      },
                    }));
                  }}
                />

                <div>
                  <span className={mapLabelCls}>Tipo de Frete *</span>
                  <SingleSelectSearchDropdown
                    value={draft.freightType || 'S'}
                    onChange={(v) => {
                      setPaymentDraftBySupplier((prev) => ({
                        ...prev,
                        [sid]: {
                          ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                          freightType: v,
                        },
                      }));
                    }}
                    options={TOTVS_FREIGHT_TYPES.map((row) => ({
                      value: row.code,
                      label: row.label,
                      searchText: `${row.code} ${row.label}`,
                    }))}
                    allowEmpty={false}
                    placeholder="Selecione..."
                    searchPlaceholder="Pesquisar..."
                    noFocusRing
                  />
                </div>

                <div>
                  <h4 className="mb-3 text-sm font-semibold text-gray-900 dark:text-gray-100">
                    Pagamento
                  </h4>
                  <div className="space-y-4">
                <div>
                  <span className={mapLabelCls}>Tipo de pagamento *</span>
                  <div
                    role="radiogroup"
                    aria-label="Tipo de pagamento"
                    className="grid max-w-md grid-cols-3 gap-2"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={payType === OC_TYPE_AVISTA}
                      onClick={() => {
                        setPaymentDraftBySupplier((prev) => ({
                          ...prev,
                          [sid]: {
                            ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                            paymentType: OC_TYPE_AVISTA,
                            paymentCondition: paymentConditionDefault(OC_TYPE_AVISTA),
                          },
                        }));
                      }}
                      className={mapPaymentSegmentCls(payType === OC_TYPE_AVISTA)}
                    >
                      À vista
                    </button>
                    {/* OC TOTVS não tem pagamento no cartão: a opção nem aparece. */}
                    {destinoOcDoFornecedor(draft.destino) !== 'TOTVS' ? (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={payType === OC_TYPE_CARTAO}
                      onClick={() => {
                        setPaymentDraftBySupplier((prev) => ({
                          ...prev,
                          [sid]: {
                            ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                            paymentType: OC_TYPE_CARTAO,
                            paymentCondition: paymentConditionDefault(OC_TYPE_CARTAO),
                            pixKeyType: '',
                            pixKey: '',
                          },
                        }));
                      }}
                      className={mapPaymentSegmentCls(payType === OC_TYPE_CARTAO)}
                    >
                      Cartão
                    </button>
                    ) : null}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={payType === OC_TYPE_BOLETO}
                      onClick={() => {
                        setPaymentDraftBySupplier((prev) => ({
                          ...prev,
                          [sid]: {
                            ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                            paymentType: OC_TYPE_BOLETO,
                            paymentCondition: paymentConditionDefault(OC_TYPE_BOLETO),
                            pixKeyType: '',
                            pixKey: '',
                          },
                        }));
                      }}
                      className={mapPaymentSegmentCls(payType === OC_TYPE_BOLETO)}
                    >
                      Boleto
                    </button>
                  </div>
                </div>

                {payType === OC_TYPE_AVISTA ? (
                  <div>
                    <span className={mapLabelCls}>Condição de pagamento *</span>
                    <div
                      className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-900/40 dark:text-gray-100"
                      aria-readonly="true"
                    >
                      {TOTVS_OC_PAYMENT_AVISTA_LABEL}
                    </div>
                  </div>
                ) : null}

                {payType === OC_TYPE_BOLETO ? (
                  <div>
                    <label htmlFor={`pc-modal-${sid}`} className={mapLabelCls}>
                      Condição de pagamento *
                    </label>
                    <PaymentConditionSelect
                      id={`pc-modal-${sid}`}
                      key={`pc-modal-${sid}-${payType}`}
                      paymentType="BOLETO"
                      value={paymentConditionValue}
                      onChange={(v) => {
                        setPaymentDraftBySupplier((prev) => ({
                          ...prev,
                          [sid]: {
                            ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                            paymentCondition: v,
                          },
                        }));
                      }}
                      hideFocus
                      // OC TOTVS: só as condições importadas do TOTVS.
                      somenteTotvs={destinoOcDoFornecedor(draft.destino) === 'TOTVS'}
                    />
                  </div>
                ) : null}

                <div>
                  <label htmlFor={`amount-modal-${sid}`} className={mapLabelCls}>
                    Valor total (R$) *
                  </label>
                  <input
                    id={`amount-modal-${sid}`}
                    type="text"
                    inputMode="decimal"
                    value={(() => {
                      const s = paymentDraftBySupplier[sid]?.amountToPayStr;
                      if (s !== undefined && s !== '') return s;
                      return totals ? formatCurrencyBR(totals.amountToPay) : '';
                    })()}
                    onChange={(e) => {
                      setPaymentDraftBySupplier((prev) => ({
                        ...prev,
                        [sid]: {
                          ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                          amountToPayStr: e.target.value,
                        },
                      }));
                    }}
                    onBlur={() => {
                      const raw =
                        paymentDraftBySupplier[sid]?.amountToPayStr ??
                        (totals ? String(totals.amountToPay) : '');
                      const formatted = formatCurrencyInputValue(raw);
                      setPaymentDraftBySupplier((prev) => ({
                        ...prev,
                        [sid]: {
                          ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                          amountToPayStr: formatted,
                        },
                      }));
                    }}
                    placeholder="0,00"
                    className={mapFieldCls}
                  />
                </div>

                <div>
                  <label htmlFor={`pay-details-modal-${sid}`} className={mapLabelCls}>
                    Dados do pagamento{
                      payType === OC_TYPE_AVISTA || payType === OC_TYPE_CARTAO ? ' *' : ''
                    }
                  </label>
                  <textarea
                    id={`pay-details-modal-${sid}`}
                    value={paymentDraftBySupplier[sid]?.paymentDetails ?? ''}
                    onChange={(e) => {
                      setPaymentDraftBySupplier((prev) => ({
                        ...prev,
                        [sid]: {
                          ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                          paymentDetails: e.target.value,
                        },
                      }));
                    }}
                    rows={3}
                    placeholder={
                      payType === OC_TYPE_AVISTA || payType === OC_TYPE_CARTAO
                        ? 'Conta, agência, favorecido, etc.'
                        : 'Conta, PIX, agência, favorecido, etc.'
                    }
                    className={`${mapFieldCls} min-h-[5rem] resize-y`}
                  />
                </div>

                {payType === OC_TYPE_AVISTA ? (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(10rem,1fr)_minmax(0,2.2fr)]">
                    <div>
                      <label htmlFor={`pix-type-modal-${sid}`} className={mapLabelCls}>
                        Tipo de Chave Pix *
                      </label>
                      <SingleSelectSearchDropdown
                        value={paymentDraftBySupplier[sid]?.pixKeyType ?? ''}
                        onChange={(v) => {
                          setPaymentDraftBySupplier((prev) => {
                            const current = prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial);
                            return {
                              ...prev,
                              [sid]: {
                                ...current,
                                pixKeyType: v,
                                pixKey: maskPixKeyByType(v, current.pixKey),
                              },
                            };
                          });
                        }}
                        options={OC_PIX_KEY_TYPE_OPTIONS}
                        allowEmpty
                        placeholder="Selecione..."
                        searchPlaceholder="Pesquisar..."
                        noFocusRing
                        hideFocus
                      />
                    </div>
                    <div>
                      <label htmlFor={`pix-key-modal-${sid}`} className={mapLabelCls}>
                        Chave Pix *
                      </label>
                      <input
                        id={`pix-key-modal-${sid}`}
                        type="text"
                        value={paymentDraftBySupplier[sid]?.pixKey ?? ''}
                        onChange={(e) => {
                          const pixType = paymentDraftBySupplier[sid]?.pixKeyType ?? '';
                          const next = maskPixKeyByType(pixType, e.target.value);
                          setPaymentDraftBySupplier((prev) => ({
                            ...prev,
                            [sid]: {
                              ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                              pixKey: next,
                            },
                          }));
                        }}
                        placeholder={pixKeyInputPlaceholder(
                          paymentDraftBySupplier[sid]?.pixKeyType ?? ''
                        )}
                        maxLength={pixKeyInputMaxLength(
                          paymentDraftBySupplier[sid]?.pixKeyType ?? ''
                        )}
                        className={mapFieldCls}
                      />
                    </div>
                  </div>
                ) : null}

                <div>
                  <label htmlFor={`obs-modal-${sid}`} className={mapLabelCls}>
                    Observações
                  </label>
                  <textarea
                    id={`obs-modal-${sid}`}
                    value={paymentDraftBySupplier[sid]?.observations ?? ''}
                    onChange={(e) => {
                      setPaymentDraftBySupplier((prev) => ({
                        ...prev,
                        [sid]: {
                          ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                          observations: e.target.value,
                        },
                      }));
                    }}
                    rows={2}
                    placeholder="Observações gerais da OC"
                    className={`${mapFieldCls} min-h-[4rem] resize-y`}
                  />
                </div>

                <div>
                  <label htmlFor={`map-historico-${sid}`} className={mapLabelCls}>
                    Histórico
                  </label>
                  <textarea
                    id={`map-historico-${sid}`}
                    value={paymentDraftBySupplier[sid]?.historico ?? ''}
                    maxLength={500}
                    onChange={(e) => {
                      setPaymentDraftBySupplier((prev) => ({
                        ...prev,
                        [sid]: {
                          ...(prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial)),
                          historico: e.target.value.slice(0, 500),
                        },
                      }));
                    }}
                    rows={4}
                    placeholder="Histórico da OC (vai para o TOTVS)"
                    className={`${mapFieldCls} min-h-[4rem] resize-y`}
                  />
                  <p className="mt-1 text-right text-xs text-gray-500 dark:text-gray-400">
                    {(paymentDraftBySupplier[sid]?.historico ?? '').length}/500
                  </p>
                </div>

                <div>
                  <span className={mapLabelCls}>Anexar arquivos</span>
                  <FinancialControlAttachmentsField
                    files={paymentDraftBySupplier[sid]?.attachments ?? []}
                    uploading={uploadingOcAttachments}
                    disabled={isGenerating}
                    onFilesSelect={async (files) => {
                      if (!files.length) return;
                      setUploadingOcAttachments(true);
                      try {
                        const uploaded = await uploadNamedAttachments(
                          '/purchase-orders/upload-attachment',
                          files
                        );
                        setPaymentDraftBySupplier((prev) => {
                          const current = prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial);
                          return {
                            ...prev,
                            [sid]: {
                              ...current,
                              attachments: [...(current.attachments || []), ...uploaded],
                            },
                          };
                        });
                        toast.success(
                          uploaded.length > 1
                            ? `${uploaded.length} arquivos enviados`
                            : 'Arquivo enviado'
                        );
                      } catch (e: unknown) {
                        const err = e as { response?: { data?: { message?: string } }; message?: string };
                        toast.error(
                          err.response?.data?.message || err.message || 'Não foi possível enviar o arquivo'
                        );
                      } finally {
                        setUploadingOcAttachments(false);
                      }
                    }}
                    onRemove={(index) => {
                      setPaymentDraftBySupplier((prev) => {
                        const current = prev[sid] ?? emptyPaymentDraft(suggestedTotvsFilial);
                        return {
                          ...prev,
                          [sid]: {
                            ...current,
                            attachments: (current.attachments || []).filter((_, i) => i !== index),
                          },
                        };
                      });
                    }}
                  />
                </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
                  <button
                    type="button"
                    onClick={closeOcModal}
                    disabled={isGenerating}
                    className="inline-flex h-10 items-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => generateOrdersMutation.mutate(sid)}
                    className="inline-flex h-10 items-center rounded-lg border border-red-200 bg-red-50 px-4 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40"
                  >
                    {isGenerating ? 'Gerando…' : 'Gerar OC'}
                  </button>
                </div>
              </div>
            </Modal>
          );
        })()}

          <Modal
            isOpen={exportModalOpen}
            onClose={() => {
              if (!exportando) setExportModalOpen(false);
            }}
            title="Exportar mapa de cotação"
            size="md"
            confirmBeforeClose={false}
          >
            <div className="space-y-5">
              <div>
                <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Formato</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'pdf', label: 'PDF' },
                      { id: 'excel', label: 'Excel' },
                    ] as const
                  ).map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => setExportFormato(op.id)}
                      className={`rounded-lg border-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
                        exportFormato === op.id
                          ? 'border-red-500 bg-red-50 text-red-700 dark:border-red-500 dark:bg-red-950/30 dark:text-red-300'
                          : 'border-gray-200 text-gray-700 hover:border-gray-300 dark:border-gray-600 dark:text-gray-300 dark:hover:border-gray-500'
                      }`}
                    >
                      {op.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-2 text-sm font-medium text-gray-700 dark:text-gray-300">Orientação</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'landscape', label: 'Paisagem' },
                      { id: 'portrait', label: 'Retrato' },
                    ] as const
                  ).map((op) => (
                    <button
                      key={op.id}
                      type="button"
                      onClick={() => setExportOrientacao(op.id)}
                      className={`rounded-lg border-2 px-3 py-2.5 text-sm font-semibold transition-colors ${
                        exportOrientacao === op.id
                          ? 'border-red-500 bg-red-50 text-red-700 dark:border-red-500 dark:bg-red-950/30 dark:text-red-300'
                          : 'border-gray-200 text-gray-700 hover:border-gray-300 dark:border-gray-600 dark:text-gray-300 dark:hover:border-gray-500'
                      }`}
                    >
                      {op.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                  {exportFormato === 'pdf'
                    ? 'Em retrato, as colunas ficam mais estreitas para caber na folha.'
                    : 'No Excel, vale para a impressão da planilha.'}
                </p>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Sai o mapa como está na tela, com os fornecedores selecionados.
              </p>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setExportModalOpen(false)}
                  disabled={exportando}
                  className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 disabled:opacity-50 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => void exportarMapa()}
                  disabled={exportando}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" aria-hidden />
                  {exportando ? 'Exportando…' : 'Exportar'}
                </button>
              </div>
            </div>
          </Modal>

          <Modal
            isOpen={showCorrectionConfirm}
            onClose={() => {
              if (sendToCorrectionMutation.isPending) return;
              setShowCorrectionConfirm(false);
              setCorrectionNote('');
            }}
            title="Enviar para correção"
            size="sm"
            confirmBeforeClose={false}
          >
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
              Deseja enviar a {selectedRequestLabel || 'RM selecionada'} para correção? Se ela ainda
              tiver outros itens em uma ordem de compra, só os itens deste mapa vão para correção
              de quantidade. A ordem de compra não muda. O solicitante ajusta a quantidade e o item
              volta ao mapa.
            </p>
            <div className="mb-6">
              <label
                htmlFor="mapa-correction-note"
                className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300"
              >
                Observação *
              </label>
              <textarea
                id="mapa-correction-note"
                value={correctionNote}
                onChange={(e) => setCorrectionNote(e.target.value)}
                rows={4}
                maxLength={4000}
                placeholder="Descreva o que precisa ser alterado..."
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-amber-500 focus:outline-none focus:ring-1 focus:ring-amber-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:placeholder:text-gray-500"
                disabled={sendToCorrectionMutation.isPending}
              />
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowCorrectionConfirm(false);
                  setCorrectionNote('');
                }}
                disabled={sendToCorrectionMutation.isPending}
                className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!selectedRequestId) return;
                  const note = correctionNote.trim();
                  if (!note) {
                    toast.error('Informe o que precisa ser alterado na correção');
                    return;
                  }
                  sendToCorrectionMutation.mutate({ id: selectedRequestId, note });
                }}
                disabled={
                  !selectedRequestId ||
                  !correctionNote.trim() ||
                  sendToCorrectionMutation.isPending
                }
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {sendToCorrectionMutation.isPending ? 'Enviando…' : 'Enviar para correção'}
              </button>
            </div>
          </Modal>

          {fdAssociation?.fdId ? (
            <FdPedidosResumoModal
              isOpen={fdResumoOpen}
              onClose={() => setFdResumoOpen(false)}
              fdApprovalId={fdAssociation.fdId}
              insumos={[]}
            />
          ) : null}
      </MainLayout>
    </ProtectedRoute>
  );
}

