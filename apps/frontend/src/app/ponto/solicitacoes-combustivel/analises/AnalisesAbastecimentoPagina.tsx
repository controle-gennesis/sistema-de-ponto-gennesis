'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { format, parseISO, startOfMonth } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  CalendarDays,
  Car,
  Droplets,
  Filter,
  Building2,
  Fuel,
  Gauge,
  Loader2,
  MoreVertical,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { Modal } from '@/components/ui/Modal';
import { FilterMultiSelectField } from '@/components/ui/FilterMultiSelectField';
import {
  downloadFuelAnalysesPdf,
  downloadFuelAnalysesWord,
  type FuelAnalysesExport,
} from '@/lib/exportFuelAnalysesReport';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { MainLayout } from '@/components/layout/MainLayout';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { Loading } from '@/components/ui/Loading';
import { ListPageHeader, PageStack } from '@/components/ui/pageLayout';
import { CadastroListEmpty } from '@/components/ui/CadastroListSummary';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { useTheme } from '@/context/ThemeContext';
import api from '@/lib/api';
import { useRoutePermission } from '@/hooks/usePermissions';

type FuelRefuelRequest = {
  id: string;
  displayNumber: number;
  requestedAt: string;
  refuelDate: string;
  driverName: string;
  vehiclePlate: string;
  vehicleType?: 'PRIVATE' | 'COMPANY' | null;
  status: string;
  litersRefueled?: string | number | null;
  pricePerLiter?: string | number | null;
  refuelReportedAt?: string | null;
  costCenter?: string | null;
  requester: { id: string; name: string; email: string };
  contract?: {
    id: string;
    name: string;
    number: string;
  } | null;
};

const CHART_PALETTE = [
  '#2563eb',
  '#0f766e',
  '#c2410c',
  '#7c3aed',
  '#b45309',
  '#be185d',
  '#0369a1',
  '#4d7c0f',
  '#dc2626',
  '#334155',
];

/** Intervalo entre o início da animação de uma barra e a seguinte (ms). */
const BAR_STAGGER_MS = 110;
/** Duração do crescimento de cada barra e da subida do valor (ms). */
const BAR_GROW_MS = 850;

type BarShapeProps = {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  index?: number;
  fill?: string;
  payload?: Record<string, unknown>;
};

/**
 * Barra que cresce da esquerda para a direita, uma depois da outra (a animação é CSS, em globals.css).
 * Anima de novo quando o valor da barra muda (ex.: trocou o período).
 */
function growingBarShape(valueKey: string) {
  return function GrowingBar(props: unknown) {
    const p = props as BarShapeProps;
    const x = Number(p.x ?? 0);
    const y = Number(p.y ?? 0);
    const width = Math.max(0, Number(p.width ?? 0));
    const height = Math.max(0, Number(p.height ?? 0));
    const index = Number(p.index ?? 0);
    const radius = Math.min(6, height / 2, width);
    const value = String(p.payload?.[valueKey] ?? width);
    return (
      <g
        key={`${index}-${value}`}
        className="chart-bar-grow"
        style={{ animationDelay: `${index * BAR_STAGGER_MS}ms`, animationDuration: `${BAR_GROW_MS}ms` }}
      >
        <path
          d={`M${x},${y} H${x + width - radius} Q${x + width},${y} ${x + width},${y + radius} V${y + height - radius} Q${x + width},${y + height} ${x + width - radius},${y + height} H${x} Z`}
          fill={p.fill}
        />
      </g>
    );
  };
}

type CountUpLabelProps = {
  x?: number | string;
  y?: number | string;
  width?: number | string;
  height?: number | string;
  value?: number | string | null;
  index?: number;
};

/** Valor ao lado da barra que sobe de zero até o total, no mesmo ritmo da barra. */
function CountUpLabel({
  x,
  y,
  width,
  height,
  value,
  index = 0,
  color,
  format,
}: CountUpLabelProps & { color: string; format: (v: number) => string }) {
  const target = Number(value ?? 0);
  const [shown, setShown] = React.useState(0);
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(target);
      return;
    }
    let frame = 0;
    let start = 0;
    const delay = index * BAR_STAGGER_MS;
    const tick = (now: number) => {
      if (!start) start = now;
      const t = Math.min(1, Math.max(0, (now - start - delay) / BAR_GROW_MS));
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(target * eased);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    setShown(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, index]);
  const left = Number(x ?? 0) + Number(width ?? 0) + 6;
  const middle = Number(y ?? 0) + Number(height ?? 0) / 2;
  return (
    <text x={left} y={middle} dy={4} fill={color} fontSize={11}>
      {format(shown)}
    </text>
  );
}

function toNum(v: string | number | null | undefined): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function totalValue(
  liters: string | number | null | undefined,
  price: string | number | null | undefined,
): number | null {
  const l = toNum(liters);
  const p = toNum(price);
  if (l == null || p == null) return null;
  return l * p;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatCurrencyCompact(value: number) {
  if (Math.abs(value) >= 1_000_000) {
    return `R$ ${(value / 1_000_000).toFixed(1)} mi`;
  }
  if (Math.abs(value) >= 1_000) {
    return `R$ ${(value / 1_000).toFixed(1)} mil`;
  }
  return formatCurrency(value);
}

function formatLiters(value: number) {
  return `${new Intl.NumberFormat('pt-BR', {
    maximumFractionDigits: 1,
  }).format(value)} L`;
}

function formatPrice(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  }).format(value);
}

function resolveRowDate(row: FuelRefuelRequest): Date | null {
  // Mesma data da Fila de Abastecimento: a data marcada para abastecer (ou a do pedido).
  const dateRaw = row.refuelDate || row.requestedAt;
  if (!dateRaw) return null;
  try {
    const dte = typeof dateRaw === 'string' ? parseISO(dateRaw) : new Date(dateRaw);
    return Number.isNaN(dte.getTime()) ? null : dte;
  } catch {
    return null;
  }
}

function resolveRowYmd(row: FuelRefuelRequest): string | null {
  const dte = resolveRowDate(row);
  if (!dte) return null;
  const y = dte.getFullYear();
  const m = String(dte.getMonth() + 1).padStart(2, '0');
  const d = String(dte.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Nome do condutor como digitado, sem espaços sobrando. */
function driverDisplayName(row: FuelRefuelRequest): string {
  return row.driverName?.replace(/\s+/g, ' ').trim() || 'Sem condutor';
}

/**
 * Chave do condutor no ranking: ignora maiúsculas, acentos e espaços extras,
 * para "José Alef" e "José alef" contarem como a mesma pessoa.
 */
function driverKey(row: FuelRefuelRequest): string {
  return driverDisplayName(row)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function shortContractName(row: FuelRefuelRequest): string {
  const raw = row.contract?.name?.trim() || row.costCenter?.trim() || row.contract?.number?.trim() || 'Sem contrato';
  const numberPrefix = raw.match(/^(\d+\/\d+)\s*[—–-]\s*(.+)$/);
  if (numberPrefix?.[2]) return numberPrefix[2].trim();
  const codePrefix = raw.match(/^([\d.]+)\s*[—–-]\s*(.+)$/);
  if (codePrefix?.[2]) return codePrefix[2].trim();
  return raw.length > 28 ? `${raw.slice(0, 26)}…` : raw;
}

/** Mesmo nome usado nos grupos de cota (nome do contrato; sem contrato, o centro de custo). */
function contractFilterKey(row: FuelRefuelRequest): string {
  return row.contract?.name?.trim() || row.contract?.number?.trim() || row.costCenter?.trim() || 'Sem contrato';
}

function useChartTheme() {
  const { isDark } = useTheme();
  return {
    chartTick: isDark ? '#9ca3af' : '#6b7280',
    chartGrid: isDark ? '#374151' : '#e5e7eb',
    pieStroke: isDark ? '#1f2937' : '#ffffff',
    tipStyle: {
      background: isDark ? 'rgba(31,41,55,0.96)' : 'rgba(255,255,255,0.96)',
      border: `1px solid ${isDark ? '#4b5563' : '#e5e7eb'}`,
      borderRadius: 10,
      color: isDark ? '#f3f4f6' : '#111827',
      fontSize: 12,
    } as React.CSSProperties,
    // Sem isto o valor sai na cor da barra (ou preto) e some no tema escuro.
    tipItemStyle: { color: isDark ? '#ffffff' : '#111827', fontWeight: 600 } as React.CSSProperties,
    /** Faixa de destaque atrás da barra sob o mouse. */
    barCursor: { fill: 'rgba(128,128,128,0.12)' },
  };
}

function ChartCard({
  title,
  subtitle,
  Icon,
  children,
  className,
}: {
  title: string;
  subtitle: string;
  Icon: LucideIcon;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={`${cadastroListClasses.card} ${className ?? ''}`.trim()}>
      <CardHeader className={cadastroListClasses.cardHeader}>
        <div className={cadastroListClasses.cardHeaderIconRow}>
          <div className="shrink-0 rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
            <Icon className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" aria-hidden />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100 sm:text-lg">
              {title}
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400">{subtitle}</p>
          </div>
        </div>
      </CardHeader>
      <CardContent className={cadastroListClasses.cardContent}>{children}</CardContent>
    </Card>
  );
}

type FuelQuotaGroup = {
  ownerContractId: string;
  ownerName: string;
  contractNames?: string[];
  contractIds?: string[];
  weeks?: Array<{ weekStart: string; weekEnd: string; amountReais: number }>;
  weeklyBudgetReais: number | null;
  urgencyReais?: number | null;
  usedReais: number;
  remainingReais: number | null;
  unlimited: boolean;
};

function quotaContractNames(group: FuelQuotaGroup): string[] {
  const names = (group.contractNames ?? []).map((name) => name.trim()).filter(Boolean);
  return names.length > 0 ? names : [group.ownerName];
}

function formatWeekLabel(isoStart?: string, isoEnd?: string) {
  if (!isoStart || !isoEnd) return 'esta semana';
  const start = new Date(isoStart);
  const end = new Date(new Date(isoEnd).getTime() - 1);
  return `${format(start, 'dd/MM', { locale: ptBR })} a ${format(end, 'dd/MM', { locale: ptBR })}`;
}

function WeeklyQuotaPanel({
  groups,
  weekStart,
  weekEnd,
  isLoading,
}: {
  groups: FuelQuotaGroup[];
  weekStart?: string;
  weekEnd?: string;
  isLoading: boolean;
}) {
  const visible = groups.filter((g) => !g.unlimited || g.usedReais > 0);
  return (
    <ChartCard
      title="Disponível na semana"
      subtitle={`Quanto ainda resta da cota de cada contrato (${formatWeekLabel(weekStart, weekEnd)}).`}
      Icon={CalendarDays}
    >
      {isLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          Nenhuma cota semanal configurada. Defina em Configurar cotas.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
                <th className="py-2 pr-3">Contrato</th>
                <th className="w-[26%] py-2 px-3">Uso da cota</th>
                <th className="py-2 px-3 text-right">Cota</th>
                <th className="py-2 px-3 text-right">Urgência</th>
                <th className="py-2 px-3 text-right">Usado</th>
                <th className="py-2 pl-3 text-right">Disponível</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {visible.map((g) => {
                const remainingRaw = g.remainingReais;
                // Só marca estouro a partir de 1 centavo (evita -R$ 0,00 / -R$ 0,01 por cupom).
                const over = remainingRaw != null && remainingRaw <= -0.01;
                const remaining =
                  remainingRaw != null && remainingRaw > -0.01 && remainingRaw < 0
                    ? 0
                    : remainingRaw;
                const urgency = g.urgencyReais && g.urgencyReais > 0 ? g.urgencyReais : 0;
                const budgetWithUrgency = (g.weeklyBudgetReais ?? 0) + urgency;
                const usedPct =
                  !g.unlimited && budgetWithUrgency > 0
                    ? (g.usedReais / budgetWithUrgency) * 100
                    : 0;
                const barPct = Math.max(0, Math.min(100, usedPct));
                return (
                  <tr key={g.ownerContractId}>
                    <td className="py-2.5 pr-3">
                      <div className="space-y-0.5">
                        {quotaContractNames(g).map((name, index) => (
                          <div
                            key={`${g.ownerContractId}-${index}`}
                            className="font-medium text-gray-900 dark:text-gray-100"
                          >
                            {name}
                          </div>
                        ))}
                      </div>
                      {quotaContractNames(g).length > 1 ? (
                        <div className="mt-0.5 text-[11px] text-gray-400 dark:text-gray-500">
                          Dividem a mesma cota
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3">
                      {!g.unlimited && g.weeklyBudgetReais ? (
                        <div className="flex items-center gap-2">
                          <div className="h-2.5 min-w-[80px] flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700/70">
                            <div
                              className={`h-full rounded-full transition-[width] duration-700 ${
                                over || usedPct >= 90
                                  ? 'bg-red-500'
                                  : usedPct >= 70
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                              }`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span
                            className={`w-10 shrink-0 text-right text-xs font-medium tabular-nums ${
                              over || usedPct >= 90
                                ? 'text-red-600 dark:text-red-400'
                                : usedPct >= 70
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-gray-600 dark:text-gray-300'
                            }`}
                          >
                            {Math.round(usedPct)}%
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400 dark:text-gray-500">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-3 text-right tabular-nums text-gray-600 dark:text-gray-300">
                      {g.unlimited ? 'Sem limite' : formatCurrency(g.weeklyBudgetReais ?? 0)}
                    </td>
                    <td
                      className={`whitespace-nowrap py-2.5 px-3 text-right tabular-nums ${
                        !g.unlimited && urgency > 0
                          ? 'font-medium text-amber-600 dark:text-amber-400'
                          : 'text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      {g.unlimited || urgency <= 0 ? '—' : formatCurrency(urgency)}
                    </td>
                    <td className="whitespace-nowrap py-2.5 px-3 text-right tabular-nums text-gray-600 dark:text-gray-300">
                      {formatCurrency(g.usedReais)}
                    </td>
                    <td
                      className={`whitespace-nowrap py-2.5 pl-3 text-right text-sm font-semibold tabular-nums ${
                        g.unlimited
                          ? 'text-gray-500 dark:text-gray-400'
                          : over || usedPct >= 90
                            ? 'text-red-600 dark:text-red-400'
                            : usedPct >= 70
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {g.unlimited ? '—' : formatCurrency(remaining ?? 0)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </ChartCard>
  );
}

function UrgencyByContractChart({
  groups,
  isLoading,
  periodLabel,
  onSelect,
}: {
  groups: FuelQuotaGroup[];
  isLoading: boolean;
  periodLabel?: string;
  onSelect?: (group: FuelQuotaGroup) => void;
}) {
  const theme = useChartTheme();
  const rows = groups
    .filter((g) => !g.unlimited && (g.urgencyReais ?? 0) > 0)
    .map((g) => {
      const cota = g.weeklyBudgetReais ?? 0;
      const urgencia = g.urgencyReais ?? 0;
      const contractNames = quotaContractNames(g);
      return {
        group: g,
        name: g.ownerContractId,
        contractNames,
        fullName: contractNames.join(' · '),
        urgencia,
        cota,
        acima: cota > 0 ? Math.round((urgencia / cota) * 100) : 0,
      };
    })
    .sort((a, b) => b.urgencia - a.urgencia || b.acima - a.acima);
  const axisWidth = Math.min(
    280,
    Math.max(140, ...rows.flatMap((row) => row.contractNames.map((name) => name.length * 6.6 + 16)))
  );
  const rowHeight = rows.some((row) => row.contractNames.length > 1) ? 64 : 48;

  return (
    <ChartCard
      title="Urgências por contrato"
      subtitle={
        periodLabel
          ? `Urgência lançada de ${periodLabel}. Clique no contrato ou na barra para ver as semanas e os abastecimentos.`
          : 'Urgência lançada em todo o período. Clique no contrato ou na barra para ver as semanas e os abastecimentos.'
      }
      Icon={TrendingUp}
    >
      {isLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
          Nenhuma urgência neste período.
        </p>
      ) : (
        <div className="w-full" style={{ height: Math.max(180, rows.length * rowHeight) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 72, left: 8, bottom: 4 }}>
              <CartesianGrid stroke={theme.chartGrid} strokeDasharray="3 3" horizontal={false} />
              <XAxis
                type="number"
                tick={{ fill: theme.chartTick, fontSize: 11 }}
                tickFormatter={(v) => formatCurrencyCompact(Number(v))}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={axisWidth}
                tick={(tickProps) => {
                  const { x, y, payload } = tickProps as {
                    x?: number;
                    y?: number;
                    payload?: { value?: string };
                  };
                  const row = rows.find((item) => item.name === payload?.value);
                  const lines = row?.contractNames ?? [];
                  const startDy = lines.length > 1 ? -((lines.length - 1) * 7) : 4;
                  return (
                    <text
                      x={x}
                      y={y}
                      textAnchor="end"
                      fill={theme.chartTick}
                      fontSize={11}
                      className="cursor-pointer hover:underline"
                      style={{ cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (row) onSelect?.(row.group);
                      }}
                    >
                      {lines.map((line, index) => (
                        <tspan key={`${line}-${index}`} x={x} dy={index === 0 ? startDy : 14}>
                          {line}
                        </tspan>
                      ))}
                    </text>
                  );
                }}
              />
              <Tooltip
                contentStyle={theme.tipStyle}
                itemStyle={theme.tipItemStyle}
                formatter={(value, _name, item) => {
                  const row = item?.payload as { cota?: number; acima?: number } | undefined;
                  const urgencia = formatCurrency(Number(value ?? 0));
                  const detalhe =
                    row?.cota
                      ? `${urgencia} · ${row.acima ?? 0}% acima da cota de ${formatCurrency(row.cota)}`
                      : urgencia;
                  return [detalhe, 'Urgência'];
                }}
                labelFormatter={(_, payload) =>
                  (payload?.[0]?.payload as { fullName?: string } | undefined)?.fullName ?? ''
                }
              />
              <Bar
                dataKey="urgencia"
                radius={[0, 6, 6, 0]}
                maxBarSize={22}
                cursor="pointer"
                isAnimationActive={false}
                shape={growingBarShape('urgencia')}
                onClick={(data) => {
                  const payload = data as { group?: FuelQuotaGroup; payload?: { group?: FuelQuotaGroup } };
                  const group = payload.payload?.group ?? payload.group;
                  if (group) onSelect?.(group);
                }}
              >
                {rows.map((row, i) => (
                  <Cell key={row.fullName} fill={i === 0 ? '#dc2626' : '#d97706'} />
                ))}
                <LabelList
                  dataKey="urgencia"
                  content={(labelProps) => (
                    <CountUpLabel
                      {...(labelProps as CountUpLabelProps)}
                      color={theme.chartTick}
                      format={formatCurrency}
                    />
                  )}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </ChartCard>
  );
}

function RankList({
  rows,
  formatValue,
  onSelect,
}: {
  rows: Array<{ key: string; label: string; value: number; meta?: string }>;
  formatValue: (n: number) => string;
  onSelect?: (row: { key: string; label: string }) => void;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="space-y-3">
      {rows.map((row, i) => {
        const widthPct = Math.min(100, Math.max(6, Math.round((row.value / max) * 100)));
        const color = CHART_PALETTE[i % CHART_PALETTE.length];
        const interactive = Boolean(onSelect);
        return (
          <button
            key={row.key}
            type="button"
            disabled={!interactive}
            onClick={() => onSelect?.({ key: row.key, label: row.label })}
            className={`w-full space-y-1.5 text-left ${
              interactive
                ? 'cursor-pointer rounded-lg px-1.5 py-1 -mx-1.5 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60'
                : 'cursor-default'
            }`}
            title={interactive ? `Ver solicitações de ${row.label}` : undefined}
          >
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-medium text-gray-800 dark:text-gray-200">
                <span className="mr-1.5 text-xs font-semibold text-gray-400">{i + 1}.</span>
                {row.label}
              </span>
              <span className="shrink-0 tabular-nums text-gray-700 dark:text-gray-300">
                {formatValue(row.value)}
                {row.meta ? (
                  <span className="ml-1.5 text-xs text-gray-400">{row.meta}</span>
                ) : null}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700/60">
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{ width: `${widthPct}%`, backgroundColor: color }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function buildInsights(rows: FuelRefuelRequest[]) {
  const completed = rows.filter((r) => r.status === 'COMPLETED');
  const withSpend = completed
    .map((r) => {
      const liters = toNum(r.litersRefueled);
      const price = toNum(r.pricePerLiter);
      const total = totalValue(r.litersRefueled, r.pricePerLiter);
      if (liters == null || price == null || total == null) return null;
      return { row: r, liters, price, total };
    })
    .filter((x): x is NonNullable<typeof x> => x != null);

  const totalSpend = withSpend.reduce((s, x) => s + x.total, 0);
  const totalLiters = withSpend.reduce((s, x) => s + x.liters, 0);
  const avgPrice =
    withSpend.length > 0
      ? withSpend.reduce((s, x) => s + x.price, 0) / withSpend.length
      : 0;
  const weightedAvgPrice = totalLiters > 0 ? totalSpend / totalLiters : 0;

  const byContract = new Map<string, { label: string; spend: number; liters: number; count: number }>();
  const byDriver = new Map<string, { spellings: Map<string, number>; spend: number; count: number }>();
  const byPlate = new Map<string, { label: string; spend: number; liters: number; count: number }>();
  const byVehicleType = { COMPANY: 0, PRIVATE: 0, OTHER: 0 };
  const byMonth = new Map<string, { label: string; spend: number; liters: number; count: number; priceSum: number }>();

  for (const item of withSpend) {
    const { row, liters, price, total } = item;

    const cKey = row.contract?.id || row.costCenter || 'none';
    const cLabel = shortContractName(row);
    const c = byContract.get(cKey) ?? { label: cLabel, spend: 0, liters: 0, count: 0 };
    c.spend += total;
    c.liters += liters;
    c.count += 1;
    byContract.set(cKey, c);

    const dKey = driverKey(row);
    const d = byDriver.get(dKey) ?? { spellings: new Map<string, number>(), spend: 0, count: 0 };
    const spelling = driverDisplayName(row);
    d.spellings.set(spelling, (d.spellings.get(spelling) ?? 0) + 1);
    d.spend += total;
    d.count += 1;
    byDriver.set(dKey, d);

    const pKey = row.vehiclePlate?.trim().toUpperCase() || 'SEM PLACA';
    const p = byPlate.get(pKey) ?? { label: pKey, spend: 0, liters: 0, count: 0 };
    p.spend += total;
    p.liters += liters;
    p.count += 1;
    byPlate.set(pKey, p);

    if (row.vehicleType === 'COMPANY') byVehicleType.COMPANY += total;
    else if (row.vehicleType === 'PRIVATE') byVehicleType.PRIVATE += total;
    else byVehicleType.OTHER += total;

    const dte = resolveRowDate(row);
    if (dte) {
      const monthStart = startOfMonth(dte);
      const mKey = format(monthStart, 'yyyy-MM');
      const mLabel = format(monthStart, "MMM/yy", { locale: ptBR });
      const m = byMonth.get(mKey) ?? {
        label: mLabel,
        spend: 0,
        liters: 0,
        count: 0,
        priceSum: 0,
      };
      m.spend += total;
      m.liters += liters;
      m.count += 1;
      m.priceSum += price;
      byMonth.set(mKey, m);
    }
  }

  const topContracts = [...byContract.entries()]
    .map(([key, v]) => ({ key, label: v.label, value: v.spend, meta: `${v.count}×` }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const contractBars = topContracts.map((c) => ({
    key: c.key,
    name: c.label.length > 18 ? `${c.label.slice(0, 16)}…` : c.label,
    fullName: c.label,
    gasto: Math.round(c.value * 100) / 100,
  }));

  const topDrivers = [...byDriver.entries()]
    .map(([key, v]) => {
      // Mostra a grafia mais usada do nome.
      const label = [...v.spellings.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? key;
      return { key, label, value: v.spend, meta: `${v.count}×` };
    })
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const topPlates = [...byPlate.values()]
    .map((v) => ({
      key: v.label,
      label: v.label,
      value: v.spend,
      meta: formatLiters(v.liters),
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const vehiclePie = [
    { name: 'Frota', value: Math.round(byVehicleType.COMPANY * 100) / 100 },
    { name: 'Particular', value: Math.round(byVehicleType.PRIVATE * 100) / 100 },
    { name: 'Não informado', value: Math.round(byVehicleType.OTHER * 100) / 100 },
  ].filter((x) => x.value > 0);

  const monthly = [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([, v]) => ({
      label: v.label,
      gasto: Math.round(v.spend * 100) / 100,
      litros: Math.round(v.liters * 10) / 10,
      precoMedio: v.count > 0 ? Math.round((v.priceSum / v.count) * 1000) / 1000 : 0,
      abastecimentos: v.count,
    }));

  const avgTicket = withSpend.length > 0 ? totalSpend / withSpend.length : 0;

  return {
    completedCount: completed.length,
    reportedCount: withSpend.length,
    totalSpend,
    totalLiters,
    avgPrice,
    weightedAvgPrice,
    avgTicket,
    topContracts,
    contractBars,
    topDrivers,
    topPlates,
    vehiclePie,
    monthly,
  };
}

type RankDrillDown = {
  kind: 'driver' | 'plate' | 'contract';
  key: string;
  label: string;
};

/** Conteúdo da análise. `abrirNaFila`: clicar num abastecimento abre a fila do Suprimentos. */
function AnalisesCombustivelContent({ abrirNaFila }: { abrirNaFila: boolean }) {
  const router = useRouter();
  const theme = useChartTheme();
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedContracts, setSelectedContracts] = useState<string[]>([]);
  const [openFilterField, setOpenFilterField] = useState<'contract' | null>(null);
  const [isFiltersModalOpen, setIsFiltersModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [rankDrillDown, setRankDrillDown] = useState<RankDrillDown | null>(null);
  const [urgencyDrillDown, setUrgencyDrillDown] = useState<FuelQuotaGroup | null>(null);

  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['fuel-refuel-requests-analytics'],
    queryFn: async () => {
      const res = await api.get('/fuel-refuel-requests');
      return (res.data?.data || []) as FuelRefuelRequest[];
    },
    staleTime: 30_000,
  });

  const { data: quotaData, isLoading: loadingQuota } = useQuery({
    queryKey: ['fuel-quota-balances'],
    queryFn: async () => {
      const res = await api.get('/fuel-refuel-requests/quota-balances');
      return res.data?.data as {
        weekStart: string;
        weekEnd: string;
        groups: FuelQuotaGroup[];
      };
    },
    staleTime: 15_000,
  });

  const { data: allUrgencyGroups = [], isLoading: loadingUrgency } = useQuery({
    queryKey: ['fuel-urgency-chart', dateFrom, dateTo],
    queryFn: async () => {
      const res = await api.get('/fuel-refuel-requests/quota-urgency-chart', {
        params: {
          ...(dateFrom ? { from: dateFrom } : {}),
          ...(dateTo ? { to: dateTo } : {}),
        },
      });
      return (res.data?.data?.groups || []) as FuelQuotaGroup[];
    },
    staleTime: 15_000,
  });

  const urgencyPeriodLabel = (() => {
    const fmt = (ymd: string) => {
      const [year, month, day] = ymd.split('-');
      return `${day}/${month}/${year}`;
    };
    if (dateFrom && dateTo) return `${fmt(dateFrom)} a ${fmt(dateTo)}`;
    if (dateFrom) return `${fmt(dateFrom)} em diante`;
    if (dateTo) return `até ${fmt(dateTo)}`;
    return '';
  })();

  const contractOptions = useMemo(() => {
    const names = new Set<string>(rows.map(contractFilterKey));
    for (const group of quotaData?.groups ?? []) quotaContractNames(group).forEach((name) => names.add(name));
    return Array.from(names)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'))
      .map((name) => ({ value: name, label: name }));
  }, [rows, quotaData]);

  /** Grupo de cota entra se algum dos seus contratos estiver selecionado (a cota é dividida). */
  const matchesContractFilter = (group: FuelQuotaGroup) =>
    selectedContracts.length === 0 ||
    quotaContractNames(group).some((name) => selectedContracts.includes(name));

  const urgencyGroups = allUrgencyGroups.filter(matchesContractFilter);

  const weeklyQuotaCard = (
    <WeeklyQuotaPanel
      groups={(quotaData?.groups ?? []).filter(matchesContractFilter)}
      weekStart={quotaData?.weekStart}
      weekEnd={quotaData?.weekEnd}
      isLoading={loadingQuota}
    />
  );

  const filteredRows = useMemo(() => {
    if (!dateFrom && !dateTo && selectedContracts.length === 0) return rows;
    return rows.filter((row) => {
      if (selectedContracts.length > 0 && !selectedContracts.includes(contractFilterKey(row))) return false;
      if (!dateFrom && !dateTo) return true;
      const ymd = resolveRowYmd(row);
      if (!ymd) return false;
      if (dateFrom && ymd < dateFrom) return false;
      if (dateTo && ymd > dateTo) return false;
      return true;
    });
  }, [rows, dateFrom, dateTo, selectedContracts]);

  const insights = useMemo(() => buildInsights(filteredRows), [filteredRows]);
  const hasPeriodFilter = Boolean(dateFrom || dateTo);
  const hasFilter = hasPeriodFilter || selectedContracts.length > 0;
  const exportReport: FuelAnalysesExport = {
    periodLabel: [urgencyPeriodLabel || 'Todo o período', selectedContracts.join(', ')]
      .filter(Boolean)
      .join(' · '),
    summary: [
      { label: 'Gasto total', value: formatCurrency(insights.totalSpend) },
      { label: 'Litros abastecidos', value: formatLiters(insights.totalLiters) },
      { label: 'Ticket médio', value: formatCurrency(insights.avgTicket) },
      { label: 'Preço médio / L', value: formatPrice(insights.weightedAvgPrice) },
      { label: 'Média simples / L', value: formatPrice(insights.avgPrice) },
      { label: 'Concluídas', value: String(insights.completedCount) },
      { label: 'Concluídas com valor', value: String(insights.reportedCount) },
    ],
    tables: [
      {
        title: 'Urgências por contrato',
        headers: ['Contrato', 'Urgência', 'Cota semanal'],
        rows: urgencyGroups
          .filter((group) => !group.unlimited && (group.urgencyReais ?? 0) > 0)
          .map((group) => [
            quotaContractNames(group).join(' · '),
            formatCurrency(group.urgencyReais ?? 0),
            formatCurrency(group.weeklyBudgetReais ?? 0),
          ]),
      },
      {
        title: 'Gasto por contrato',
        headers: ['Contrato', 'Gasto', 'Abastecimentos'],
        rows: insights.topContracts.map((item) => [
          item.label,
          formatCurrency(item.value),
          item.meta,
        ]),
      },
      {
        title: 'Evolução mensal',
        headers: ['Mês', 'Gasto', 'Litros', 'Preço médio', 'Abastecimentos'],
        rows: insights.monthly.map((item) => [
          item.label,
          formatCurrency(item.gasto),
          formatLiters(item.litros),
          formatPrice(item.precoMedio),
          String(item.abastecimentos),
        ]),
      },
      {
        title: 'Frota e particular',
        headers: ['Tipo', 'Gasto'],
        rows: insights.vehiclePie.map((item) => [item.name, formatCurrency(item.value)]),
      },
      {
        title: 'Condutores',
        headers: ['Condutor', 'Gasto', 'Abastecimentos'],
        rows: insights.topDrivers.map((item) => [
          item.label,
          formatCurrency(item.value),
          item.meta,
        ]),
      },
      {
        title: 'Veículos',
        headers: ['Placa', 'Gasto', 'Litros'],
        rows: insights.topPlates.map((item) => [
          item.label,
          formatCurrency(item.value),
          item.meta,
        ]),
      },
    ],
  };

  const drillDownRequests = useMemo(() => {
    if (!rankDrillDown) return [];
    return filteredRows
      .filter((r) => r.status === 'COMPLETED')
      .filter((r) => {
        if (rankDrillDown.kind === 'driver') {
          return driverKey(r) === rankDrillDown.key;
        }
        if (rankDrillDown.kind === 'plate') {
          return (r.vehiclePlate?.trim().toUpperCase() || 'SEM PLACA') === rankDrillDown.key;
        }
        const cKey = r.contract?.id || r.costCenter || 'none';
        return cKey === rankDrillDown.key;
      })
      .map((r) => {
        const liters = toNum(r.litersRefueled);
        const total = totalValue(r.litersRefueled, r.pricePerLiter);
        return { row: r, liters, total };
      })
      .filter((x) => x.liters != null && x.total != null)
      .sort((a, b) => {
        const da = resolveRowDate(a.row)?.getTime() ?? 0;
        const db = resolveRowDate(b.row)?.getTime() ?? 0;
        return db - da;
      });
  }, [filteredRows, rankDrillDown]);

  const openRequestInQueue = (id: string, searchHint: string) => {
    if (!abrirNaFila) return;
    const params = new URLSearchParams({
      q: searchHint,
      card: 'CONCLUDED',
      open: id,
    });
    router.push(`/ponto/solicitacoes-combustivel?${params.toString()}`);
  };

  /** Abastecimentos concluídos do grupo nas semanas em que houve urgência. */
  const urgencyRequests = useMemo(() => {
    if (!urgencyDrillDown) return [];
    const contractIds = new Set(urgencyDrillDown.contractIds ?? [urgencyDrillDown.ownerContractId]);
    const weeks = urgencyDrillDown.weeks ?? [];
    return rows
      .filter((r) => r.status === 'COMPLETED' && r.contract?.id && contractIds.has(r.contract.id))
      .filter((r) => {
        const ymd = resolveRowYmd(r);
        return !!ymd && weeks.some((w) => ymd >= w.weekStart && ymd <= w.weekEnd);
      })
      .map((r) => ({
        row: r,
        liters: toNum(r.litersRefueled),
        total: totalValue(r.litersRefueled, r.pricePerLiter),
      }))
      .sort((a, b) => (resolveRowDate(b.row)?.getTime() ?? 0) - (resolveRowDate(a.row)?.getTime() ?? 0));
  }, [rows, urgencyDrillDown]);

  const fmtYmd = (ymd: string) => {
    const [year, month, day] = ymd.split('-');
    return `${day}/${month}/${year}`;
  };

  const urgencyDrillDownModal = (
    <Modal
      isOpen={Boolean(urgencyDrillDown)}
      onClose={() => setUrgencyDrillDown(null)}
      title={`Urgência: ${urgencyDrillDown ? quotaContractNames(urgencyDrillDown).join(' · ') : ''}`}
      size="lg"
    >
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-sm text-gray-500 dark:text-gray-400">
            Semanas em que a urgência foi lançada.
          </p>
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
            {(urgencyDrillDown?.weeks ?? []).map((week) => (
              <li
                key={week.weekStart}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
              >
                <span className="text-gray-700 dark:text-gray-200">
                  {fmtYmd(week.weekStart)} a {fmtYmd(week.weekEnd)}
                </span>
                <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                  {formatCurrency(week.amountReais)}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="mb-2 text-sm text-gray-500 dark:text-gray-400">
            Abastecimentos concluídos nessas semanas. Clique para abrir na fila.
          </p>
          {urgencyRequests.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-500">
              Nenhum abastecimento nessas semanas.
            </p>
          ) : (
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
              {urgencyRequests.map(({ row, liters, total }) => {
                const when = resolveRowDate(row);
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() =>
                        openRequestInQueue(row.id, row.vehiclePlate || String(row.displayNumber))
                      }
                      className="flex w-full items-start justify-between gap-3 px-3 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                          #{row.displayNumber}
                          <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">
                            {when ? format(when, 'dd/MM/yyyy', { locale: ptBR }) : '—'}
                          </span>
                        </p>
                        <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
                          {[row.driverName, row.vehiclePlate, shortContractName(row)]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </p>
                      </div>
                      <div className="shrink-0 text-right text-sm tabular-nums">
                        <p className="font-semibold text-gray-800 dark:text-gray-200">
                          {formatCurrency(total ?? 0)}
                        </p>
                        <p className="text-xs text-gray-400">{formatLiters(liters ?? 0)}</p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );

  const rankDrillDownModal = (
    <Modal
      isOpen={Boolean(rankDrillDown)}
      onClose={() => setRankDrillDown(null)}
      title={
        rankDrillDown?.kind === 'driver'
          ? `Condutor: ${rankDrillDown.label}`
          : rankDrillDown?.kind === 'plate'
            ? `Veículo: ${rankDrillDown.label}`
            : rankDrillDown?.kind === 'contract'
              ? `Contrato: ${rankDrillDown.label}`
              : 'Solicitações'
      }
      size="lg"
    >
      <div className="space-y-3">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          Abastecimentos concluídos no período filtrado. Clique para abrir na fila.
        </p>
        {drillDownRequests.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">Nenhuma solicitação encontrada.</p>
        ) : (
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
            {drillDownRequests.map(({ row, liters, total }) => {
              const when = resolveRowDate(row);
              const whenLabel = when
                ? format(when, 'dd/MM/yyyy', { locale: ptBR })
                : '—';
              const searchHint =
                rankDrillDown?.kind === 'plate'
                  ? row.vehiclePlate
                  : rankDrillDown?.kind === 'contract'
                    ? shortContractName(row)
                    : row.driverName || String(row.displayNumber);
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => openRequestInQueue(row.id, searchHint)}
                    className="flex w-full items-start justify-between gap-3 px-3 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/60"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                        #{row.displayNumber}
                        <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">
                          {whenLabel}
                        </span>
                      </p>
                      <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">
                        {rankDrillDown?.kind === 'contract'
                          ? [row.driverName, row.vehiclePlate].filter(Boolean).join(' · ') || '—'
                          : shortContractName(row)}
                        {rankDrillDown?.kind === 'driver' && row.vehiclePlate
                          ? ` · ${row.vehiclePlate}`
                          : null}
                        {rankDrillDown?.kind === 'plate' && row.driverName
                          ? ` · ${row.driverName}`
                          : null}
                      </p>
                    </div>
                    <div className="shrink-0 text-right text-sm tabular-nums">
                      <p className="font-semibold text-gray-800 dark:text-gray-200">
                        {formatCurrency(total ?? 0)}
                      </p>
                      <p className="text-xs text-gray-400">{formatLiters(liters ?? 0)}</p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
      </div>
    );
  }

  const periodFilterBar = (
    <div className="relative flex items-center justify-center">
      <div className={cadastroListClasses.filterIconButtonWrap}>
        <button
          type="button"
          onClick={() => setIsFiltersModalOpen(true)}
          className={`${cadastroListClasses.filterIconButton} transition-colors ${
            hasFilter
              ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40'
              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700'
          }`}
          aria-label="Abrir filtros"
          title={hasFilter ? 'Filtros ativos' : 'Filtros'}
        >
          <Filter className="h-4 w-4" />
          {hasFilter ? (
            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-900" />
          ) : null}
        </button>
      </div>
      <div className="absolute right-0 top-0">
        <div className="relative">
          <div className={cadastroListClasses.filterIconButtonWrap}>
            <button
              type="button"
              onClick={() => setExportMenuOpen((open) => !open)}
              className={`${cadastroListClasses.filterIconButton} border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700`}
              aria-label="Exportar relatório"
              aria-expanded={exportMenuOpen}
              aria-haspopup="menu"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          </div>
          {exportMenuOpen ? (
            <>
              <button
                type="button"
                className="fixed inset-0 z-40 cursor-default"
                aria-label="Fechar menu"
                onClick={() => setExportMenuOpen(false)}
              />
              <div
                role="menu"
                className="absolute right-0 top-full z-50 mt-1 w-36 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-lg dark:border-gray-700 dark:bg-gray-800"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void downloadFuelAnalysesWord(exportReport);
                  }}
                  className="flex w-full items-center px-3 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Word
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void downloadFuelAnalysesPdf(exportReport);
                  }}
                  className="flex w-full items-center border-t border-gray-200 px-3 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  PDF
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );

  const filtersModal = (
    <Modal
      isOpen={isFiltersModalOpen}
      onClose={() => setIsFiltersModalOpen(false)}
      title="Filtros"
      size="md"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <span className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
              De
            </span>
            <DatePickerField
              value={dateFrom}
              onChange={setDateFrom}
              placeholder="dd/mm/aaaa"
              noFocusRing
              className="w-full"
              aria-label="Período inicial"
            />
          </div>
          <div className="min-w-0">
            <span className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Até
            </span>
            <DatePickerField
              value={dateTo}
              onChange={setDateTo}
              placeholder="dd/mm/aaaa"
              noFocusRing
              className="w-full"
              aria-label="Período final"
            />
          </div>
        </div>
        <FilterMultiSelectField
          fieldKey="contract"
          label="Contrato"
          icon={Building2}
          options={contractOptions}
          selected={selectedContracts}
          onChange={setSelectedContracts}
          openField={openFilterField}
          onOpenField={setOpenFilterField}
          placeholder="Todos os contratos"
          searchPlaceholder="Buscar contrato"
          emptyOptionsMessage="Nenhum contrato disponível."
          emptySearchMessage="Nenhum contrato encontrado."
          listMaxHeight={220}
        />
        <div className="flex justify-end gap-2 border-t border-gray-200 pt-4 dark:border-gray-700">
          <button
            type="button"
            onClick={() => {
              setDateFrom('');
              setDateTo('');
              setSelectedContracts([]);
              setOpenFilterField(null);
            }}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            Limpar
          </button>
          <button
            type="button"
            onClick={() => setIsFiltersModalOpen(false)}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            Aplicar
          </button>
        </div>
      </div>
    </Modal>
  );

  if (isError) {
    return (
      <div className="space-y-6">
        {periodFilterBar}
        {filtersModal}
        {weeklyQuotaCard}
        <div className="py-16 text-center">
          <p className="text-gray-600 dark:text-gray-400">Não foi possível carregar os dados.</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-3 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (insights.reportedCount === 0) {
    return (
      <div className="space-y-6">
        {periodFilterBar}
        {filtersModal}
        {weeklyQuotaCard}
        <CadastroListEmpty
          icon={Fuel}
          title={hasFilter ? 'Sem abastecimentos com esses filtros' : 'Ainda sem abastecimentos concluídos'}
          hint={
            hasFilter
              ? 'Tente ajustar os filtros.'
              : 'Quando houver relatórios com litros e preço por litro, os gráficos aparecem aqui.'
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {periodFilterBar}
      {filtersModal}
      {weeklyQuotaCard}
      <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-4">
        <FilterStatCard
          icon={Wallet}
          label="Gasto total"
          count={formatCurrency(insights.totalSpend)}
          subtitle={`${insights.reportedCount} abastecimentos com valor`}
          iconBg="bg-emerald-100 dark:bg-emerald-900/30"
          iconColor="text-emerald-600 dark:text-emerald-400"
        />
        <FilterStatCard
          icon={Droplets}
          label="Litros abastecidos"
          count={formatLiters(insights.totalLiters)}
          subtitle={`Ticket médio ${formatCurrency(insights.avgTicket)}`}
          iconBg="bg-sky-100 dark:bg-sky-900/30"
          iconColor="text-sky-600 dark:text-sky-400"
        />
        <FilterStatCard
          icon={Gauge}
          label="Preço médio / L"
          count={formatPrice(insights.weightedAvgPrice)}
          subtitle={`Média simples ${formatPrice(insights.avgPrice)}`}
          iconBg="bg-amber-100 dark:bg-amber-900/30"
          iconColor="text-amber-600 dark:text-amber-400"
        />
        <FilterStatCard
          icon={Fuel}
          label="Concluídas"
          count={insights.completedCount}
          subtitle="Solicitações finalizadas"
          iconBg="bg-blue-100 dark:bg-blue-900/30"
          iconColor="text-blue-600 dark:text-blue-400"
        />
      </div>

      <UrgencyByContractChart
        groups={urgencyGroups}
        isLoading={loadingUrgency}
        periodLabel={urgencyPeriodLabel || undefined}
        onSelect={setUrgencyDrillDown}
      />

      <div className="grid w-full grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-2">
        <ChartCard
          title="Gasto por contrato"
          subtitle="Clique no contrato ou na barra para ver as solicitações."
          Icon={Wallet}
        >
          {insights.contractBars.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500">Sem dados de contrato.</p>
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={insights.contractBars}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                >
                  <CartesianGrid stroke={theme.chartGrid} strokeDasharray="3 3" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: theme.chartTick, fontSize: 11 }}
                    tickFormatter={(v) => formatCurrencyCompact(Number(v))}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={110}
                    tick={(tickProps) => {
                      const { x, y, payload } = tickProps;
                      const item = insights.contractBars.find((b) => b.name === payload.value);
                      return (
                        <text
                          x={x}
                          y={y}
                          dy={4}
                          textAnchor="end"
                          fill={theme.chartTick}
                          fontSize={11}
                          className="cursor-pointer hover:underline"
                          style={{ cursor: 'pointer' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!item) return;
                            setRankDrillDown({
                              kind: 'contract',
                              key: item.key,
                              label: item.fullName,
                            });
                          }}
                        >
                          {payload.value}
                        </text>
                      );
                    }}
                  />
                  <Tooltip
                    contentStyle={theme.tipStyle}
                    itemStyle={theme.tipItemStyle}
                    formatter={(value) => [formatCurrency(Number(value ?? 0)), 'Gasto']}
                    cursor={theme.barCursor}
                    labelFormatter={(_, payload) =>
                      (payload?.[0]?.payload as { fullName?: string } | undefined)?.fullName ?? ''
                    }
                  />
                  <Bar
                    dataKey="gasto"
                    radius={[0, 6, 6, 0]}
                    maxBarSize={22}
                    cursor="pointer"
                    isAnimationActive={false}
                    shape={growingBarShape('gasto')}
                    onClick={(data) => {
                      const payload = data as {
                        key?: string;
                        fullName?: string;
                        payload?: { key?: string; fullName?: string };
                      };
                      const row = payload.payload ?? payload;
                      if (!row.key) return;
                      setRankDrillDown({
                        kind: 'contract',
                        key: row.key,
                        label: row.fullName || row.key,
                      });
                    }}
                  >
                    {insights.contractBars.map((_, i) => (
                      <Cell key={i} fill={CHART_PALETTE[i % CHART_PALETTE.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Evolução mensal de gastos"
          subtitle="Quanto foi gasto e quantos litros por mês."
          Icon={TrendingUp}
        >
          {insights.monthly.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500">Sem série mensal ainda.</p>
          ) : (
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={insights.monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="fuelSpendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2563eb" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#2563eb" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={theme.chartGrid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tick={{ fill: theme.chartTick, fontSize: 11 }} />
                  <YAxis
                    yAxisId="spend"
                    tick={{ fill: theme.chartTick, fontSize: 11 }}
                    tickFormatter={(v) => formatCurrencyCompact(Number(v))}
                    width={64}
                  />
                  <YAxis
                    yAxisId="liters"
                    orientation="right"
                    tick={{ fill: theme.chartTick, fontSize: 11 }}
                    tickFormatter={(v) => `${v}L`}
                    width={48}
                  />
                  <Tooltip
                    contentStyle={theme.tipStyle}
                    itemStyle={theme.tipItemStyle}
                    formatter={(value, name) => {
                      const numValue = Number(value ?? 0);
                      if (name === 'gasto') return [formatCurrency(numValue), 'Gasto'];
                      if (name === 'litros') return [formatLiters(numValue), 'Litros'];
                      return [numValue, name];
                    }}
                  />
                  <Legend />
                  <Area
                    yAxisId="spend"
                    type="monotone"
                    dataKey="gasto"
                    name="gasto"
                    stroke="#2563eb"
                    fill="url(#fuelSpendGrad)"
                    strokeWidth={2.5}
                    animationDuration={1600}
                    animationEasing="ease-out"
                  />
                  <Line
                    yAxisId="liters"
                    type="monotone"
                    dataKey="litros"
                    name="litros"
                    stroke="#0f766e"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    animationDuration={1600}
                    animationEasing="ease-out"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-2">
        <ChartCard
          title="Preço médio do litro"
          subtitle="Variação do R$/L ao longo dos meses (média dos abastecimentos)."
          Icon={Gauge}
        >
          {insights.monthly.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500">Sem histórico de preço.</p>
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={insights.monthly} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={theme.chartGrid} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tick={{ fill: theme.chartTick, fontSize: 11 }} />
                  <YAxis
                    tick={{ fill: theme.chartTick, fontSize: 11 }}
                    tickFormatter={(v) => `R$ ${Number(v).toFixed(2)}`}
                    domain={['auto', 'auto']}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={theme.tipStyle}
                    itemStyle={theme.tipItemStyle}
                    formatter={(value) => [formatPrice(Number(value ?? 0)), 'Preço médio/L']}
                  />
                  <Line
                    type="monotone"
                    dataKey="precoMedio"
                    stroke="#c2410c"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#c2410c' }}
                    activeDot={{ r: 6 }}
                    animationDuration={1600}
                    animationEasing="ease-out"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        <ChartCard
          title="Frota × particular"
          subtitle="Distribuição do gasto por tipo de veículo."
          Icon={Car}
        >
          {insights.vehiclePie.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-500">Sem dados de tipo de veículo.</p>
          ) : (
            <div className="h-[280px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={insights.vehiclePie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={92}
                    paddingAngle={3}
                    stroke={theme.pieStroke}
                    strokeWidth={2}
                    animationDuration={1100}
                    animationEasing="ease-out"
                  >
                    {insights.vehiclePie.map((_, i) => (
                      <Cell key={i} fill={CHART_PALETTE[i % CHART_PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={theme.tipStyle}
                    itemStyle={theme.tipItemStyle}
                    formatter={(value) => [formatCurrency(Number(value ?? 0)), 'Gasto']}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="grid w-full grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        <ChartCard
          title="Condutores com maior gasto"
          subtitle="Clique no nome para ver as solicitações."
          Icon={Users}
        >
          <RankList
            rows={insights.topDrivers}
            formatValue={formatCurrency}
            onSelect={({ key, label }) => setRankDrillDown({ kind: 'driver', key, label })}
          />
        </ChartCard>
        <ChartCard
          title="Veículos que mais consomem"
          subtitle="Clique na placa para ver as solicitações."
          Icon={Car}
        >
          <RankList
            rows={insights.topPlates}
            formatValue={formatCurrency}
            onSelect={({ key, label }) => setRankDrillDown({ kind: 'plate', key, label })}
          />
        </ChartCard>
      </div>
      {rankDrillDownModal}
      {urgencyDrillDownModal}
    </div>
  );
}

/**
 * Tela da Análise de Abastecimento. Usada em Suprimentos (fila de abastecimento) e na Controladoria;
 * `route` é a rota cuja permissão libera a página.
 */
export function AnalisesAbastecimentoPagina({
  route,
  titulo = 'Análises de Abastecimento',
}: {
  route: string;
  /** Título no topo da página (na Controladoria: Registro de Abastecimento). */
  titulo?: string;
}) {
  // Quem não tem a fila do Suprimentos só consulta: não abre o abastecimento na fila.
  const { hasAccess: podeAbrirFila } = useRoutePermission('/ponto/solicitacoes-combustivel');
  const { data: userData, isLoading: loadingUser } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.href = '/auth/login';
  };

  const user = userData?.data || { name: 'Usuário', role: 'EMPLOYEE' };

  if (loadingUser) {
    return (
      <ProtectedRoute route={route}>
        <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
          <Loading message="Carregando..." fullScreen size="lg" />
        </MainLayout>
      </ProtectedRoute>
    );
  }

  return (
    <ProtectedRoute route={route}>
      <MainLayout userRole={user.role} userName={user.name} onLogout={handleLogout}>
        <PageStack>
          <ListPageHeader
            title={titulo}
            description="Gastos por contrato, quem mais consome, preço médio do litro e tendências dos abastecimentos concluídos."
          />
          <AnalisesCombustivelContent abrirNaFila={podeAbrirFila} />
        </PageStack>
      </MainLayout>
    </ProtectedRoute>
  );
}
