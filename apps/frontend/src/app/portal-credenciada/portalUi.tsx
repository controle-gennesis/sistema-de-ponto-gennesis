'use client';

import React from 'react';

/** Peças visuais compartilhadas do Portal da Credenciada. */

export const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-red-500 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
export const labelClass = 'mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300';
export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50';
export const btnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';
/** Botão vermelho-claro, igual ao de ação principal do restante do sistema. */
export const btnSoft =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-900/40';
export const cardClass =
  'relative overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800';

export const Req = () => <span className="text-red-500">*</span>;

export const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-';
export const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '-');
export const errMsg = (err: any, fallback: string) => err?.response?.data?.message ?? fallback;

export function initials(name?: string | null) {
  const parts = String(name ?? '')
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, ''))
    .filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Cartão com cabeçalho (ícone + título + ação opcional), no mesmo jeito dos cards do sistema. */
export function SectionCard({
  icon: Icon,
  title,
  subtitle,
  right,
  children,
  className = '',
  bodyClassName = 'p-4 sm:p-6',
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`${cardClass} ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-1 pt-4 sm:px-6 sm:pt-6">
        <div className="flex min-w-0 items-center gap-3">
          {Icon ? (
            <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
              <Icon className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
            </div>
          ) : null}
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
            {subtitle ? <p className="text-sm text-gray-600 dark:text-gray-400">{subtitle}</p> : null}
          </div>
        </div>
        {right}
      </div>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

const PILL_TONES = {
  gray: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200',
  green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200',
  red: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200',
} as const;
export type PillTone = keyof typeof PILL_TONES;

export function Pill({ tone = 'gray', children }: { tone?: PillTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${PILL_TONES[tone]}`}>
      {children}
    </span>
  );
}

export function osStatusTone(status: string): PillTone {
  if (status === 'CLOSED') return 'green';
  if (status === 'CANCELLED') return 'gray';
  if (status === 'IN_PROGRESS') return 'blue';
  if (status === 'WAITING_PARTS') return 'amber';
  return 'gray';
}

export function ProgressBar({ value }: { value: number | null }) {
  if (value == null) return <span className="text-sm text-gray-400">-</span>;
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
        <div className="h-full rounded-full bg-red-600" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200">{pct}%</span>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: string;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <div className="mb-3 rounded-full bg-gray-100 p-3 dark:bg-gray-800">
        <Icon className="h-6 w-6 text-gray-400" />
      </div>
      <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{title}</p>
      {hint ? <p className="mt-1 max-w-sm text-sm text-gray-500 dark:text-gray-400">{hint}</p> : null}
    </div>
  );
}
