'use client';

import React, { useState } from 'react';
import { Activity, AlertTriangle, CalendarCheck, ClipboardList, Download, Eye, FileSearch, Loader2, Paperclip, Timer, Trash2, Wrench, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api, { LARGE_FILE_UPLOAD_TIMEOUT_MS } from '@/lib/api';
import { GestaoOsAttachmentsField } from '@/components/gestao-os/GestaoOsAttachmentsField';
import { exportGestaoOsPdf, gestaoOsPdfFileName, openGestaoOsPdf } from '@/lib/exportGestaoOsPdf';
import { CheckboxIndicator } from '@/components/ui/Checkbox';
import { DatePickerField } from '@/components/ui/DatePickerField';
import { TimePickerField } from '@/components/ui/TimePickerField';
import { AppModalTabButton } from '@/components/ui/AppTabButton';
import { useModalRequestClose } from '@/components/ui/Modal';
import type { MultiSelectSearchOption } from '@/components/ui/MultiSelectSearchDropdown';
import { OcAttachmentActions } from '@/components/oc/OcAttachmentActions';
import { GestaoOsFileViewerModal, canViewFile } from '@/components/gestao-os/GestaoOsFileViewer';
import {
  GestaoOsFileAccessButton,
  RestrictedBadge,
  hasFileAccessControl,
  useGestaoOsFileAccess,
} from '@/components/gestao-os/GestaoOsFileAccess';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { FilterStatCard } from '@/components/ui/FilterStatCard';
import { cadastroListClasses } from '@/components/ui/RowActionMenu';
import { resolveApiMediaUrl, isOpenableMediaUrl } from '@/lib/resolveMediaUrl';
import type { DpTimelineStep } from '@/lib/dpRequestTimeline';
import {
  type GestaoOsAttachment,
  type GestaoOsChecklistResponseItem,
  type GestaoOsMaintenanceType,
  type GestaoOsPriority,
  type GestaoOsStatus,
  type GestaoOsWorkOrder,
  GESTAO_OS_SLA_BADGE,
  GESTAO_OS_SLA_LABEL,
  PRIORITY_LABELS,
  MAINTENANCE_TYPE_LABELS,
  ORIGIN_LABELS,
  SAC_KIND_LABELS,
  STATUS_LABELS,
  DOC_TYPE_LABELS,
  type GestaoOsDocType,
  formatGestaoOsLabel,
  formatGestaoOsDuration,
  liveGestaoOsExecutionMs,
  warrantyState,
  gestaoOsSlaState,
  gestaoOsStatusBadgeClass
} from '@/app/ponto/sistema-gestao-os/gestaoOsTypes';

export const GESTAO_OS_FORM_LABEL_CLS =
  'mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300';

function isoToYmd(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoToHm(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function ymdHmToIso(ymd: string, hm: string): string | null {
  if (!ymd) return null;
  const [h, m] = (hm || '00:00').split(':').map(Number);
  const d = new Date(
    Number(ymd.slice(0, 4)),
    Number(ymd.slice(5, 7)) - 1,
    Number(ymd.slice(8, 10)),
    Number.isFinite(h) ? h : 0,
    Number.isFinite(m) ? m : 0,
    0,
    0
  );
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export type GestaoOsTechnicianOption = {
  id: string;
  name: string;
  cpf?: string | null;
  profilePhotoUrl?: string | null;
  openCount?: number;
  overdueCount?: number;
};

function formatGestaoOsCpf(cpf?: string | null) {
  const digits = (cpf || '').replace(/\D/g, '');
  if (digits.length === 11) {
    return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  }
  return cpf?.trim() || '—';
}

function technicianLoadSegments(tech: GestaoOsTechnicianOption): Array<{
  text: string;
  className: string;
}> {
  const openCount = tech.openCount ?? 0;
  const overdueCount = tech.overdueCount ?? 0;
  const segments: Array<{ text: string; className: string }> = [];
  if (openCount <= 0) {
    segments.push({
      text: 'Livre',
      className: 'text-emerald-600 dark:text-emerald-300'
    });
    return segments;
  }
  segments.push({
    text: openCount === 1 ? '1 chamado aberto' : `${openCount} chamados abertos`,
    className: 'text-sky-700 dark:text-sky-300'
  });
  if (overdueCount > 0) {
    segments.push({
      text: overdueCount === 1 ? '1 atrasado' : `${overdueCount} atrasados`,
      className: 'text-rose-600 dark:text-rose-300'
    });
  }
  return segments;
}

export function gestaoOsTechnicianSelectOptions(
  technicians: GestaoOsTechnicianOption[]
): MultiSelectSearchOption[] {
  return technicians.map((tech) => {
    const initials = tech.name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    const cpfLabel = formatGestaoOsCpf(tech.cpf);
    const statusSegments = technicianLoadSegments(tech);
    return {
      value: tech.id,
      label: tech.name,
      description: cpfLabel,
      searchText: `${tech.name} ${tech.cpf || ''} ${cpfLabel} ${statusSegments
        .map((s) => s.text)
        .join(' ')} livre aberto atrasado`,
      avatarUrl: resolveApiMediaUrl(tech.profilePhotoUrl ?? null),
      avatarFallback: initials || '?',
      statusSegments
    };
  });
}

export const PRIORITY_TEXT_CLS: Record<GestaoOsPriority, string> = {
  LOW: 'text-slate-600 dark:text-slate-300',
  MEDIUM: 'text-sky-700 dark:text-sky-300',
  HIGH: 'text-orange-700 dark:text-orange-300',
  URGENT: 'text-rose-700 font-semibold dark:text-rose-300'
};

export function GestaoOsRequiredMark() {
  return <span className="ml-0.5 text-red-600 dark:text-red-400">*</span>;
}

export function GestaoOsDetailSection({
  title,
  description,
  children
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="border-b border-gray-200 pb-2 dark:border-gray-700">
        <h3 className="text-sm font-semibold tracking-tight text-gray-900 dark:text-gray-50">
          {title}
        </h3>
        {description ? (
          <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

export function GestaoOsInfoList({
  rows
}: {
  rows: Array<{ label: string; value: React.ReactNode; stacked?: boolean }>;
}) {
  return (
    <dl className="divide-y divide-gray-200 dark:divide-gray-700">
      {rows.map((row) => (
        <div
          key={row.label}
          className={
            row.stacked
              ? 'flex flex-col gap-1.5 py-3'
              : 'flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6'
          }
        >
          <dt className="shrink-0 text-xs font-medium text-gray-500 dark:text-gray-400">
            {row.label}
          </dt>
          <dd
            className={
              row.stacked
                ? 'min-w-0 text-left text-sm text-gray-900 dark:text-gray-100'
                : 'min-w-0 text-sm text-gray-900 dark:text-gray-100 sm:text-right'
            }
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function GestaoOsChecklistField({
  items,
  onToggle,
  onItemChange,
  onUploadPhoto,
  uploadingPhoto = false,
  readOnly = false,
  allRequired = false,
  evidence = false
}: {
  items: GestaoOsChecklistResponseItem[];
  onToggle?: (index: number, checked: boolean) => void;
  onItemChange?: (index: number, patch: Partial<GestaoOsChecklistResponseItem>) => void;
  onUploadPhoto?: (file: File) => Promise<string | null | undefined>;
  uploadingPhoto?: boolean;
  readOnly?: boolean;
  allRequired?: boolean;
  evidence?: boolean;
}) {
  const done = items.filter((item) => item.checked).length;
  const locked = readOnly || !onToggle;
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const formatWhen = (value?: string | null) => {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const uploadFor = async (index: number, field: 'beforePhotoUrl' | 'afterPhotoUrl', file?: File) => {
    if (!file || !onUploadPhoto || !onItemChange) return;
    const key = `${index}-${field}`;
    setBusyKey(key);
    try {
      const url = await onUploadPhoto(file);
      if (url) onItemChange(index, { [field]: url });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {done} de {items.length} {items.length === 1 ? 'item' : 'itens'}{' '}
        {done === 1 ? 'concluído' : 'concluídos'}
        {evidence ? ' · foto antes/depois e horário por item' : ''}
      </p>
      <ul className="space-y-2">
        {items.map((item, idx) => (
          <li
            key={item.id || `${item.label}-${idx}`}
            className="rounded-lg border border-gray-200 bg-gray-50/80 px-3 py-2.5 dark:border-gray-700 dark:bg-gray-900/40"
          >
            <label
              className={`group flex items-start gap-3 ${
                locked ? 'cursor-default' : 'cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={!!item.checked}
                disabled={locked}
                onChange={(e) => onToggle?.(idx, e.target.checked)}
              />
              <CheckboxIndicator
                checked={!!item.checked}
                disabled={locked}
                className="mt-0.5"
              />
              <span className="min-w-0 text-sm leading-snug text-gray-800 dark:text-gray-200">
                {item.label}
                {item.required || allRequired ? (
                  <span className="ml-1 text-xs font-semibold text-red-600 dark:text-red-400">
                    *
                  </span>
                ) : null}
              </span>
            </label>
            {evidence ? (
              <div className="mt-3 space-y-3 pl-8">
                {locked ? (
                  <p className="text-[11px] text-gray-500 dark:text-gray-400">
                    Início {formatWhen(item.startedAt)} · Fim {formatWhen(item.completedAt)}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400">
                        Início — data
                      </label>
                      <DatePickerField
                        value={isoToYmd(item.startedAt)}
                        onChange={(ymd) =>
                          onItemChange?.(idx, {
                            startedAt: ymdHmToIso(ymd, isoToHm(item.startedAt) || '08:00')
                          })
                        }
                        noFocusRing
                        aria-label="Data de início do item"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400">
                        Início — hora
                      </label>
                      <TimePickerField
                        value={isoToHm(item.startedAt)}
                        onChange={(hm) =>
                          onItemChange?.(idx, {
                            startedAt: ymdHmToIso(
                              isoToYmd(item.startedAt) || isoToYmd(new Date().toISOString()),
                              hm
                            )
                          })
                        }
                        stepMinutes={5}
                        allowEmpty
                        noFocusRing
                        aria-label="Hora de início do item"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400">
                        Fim — data
                      </label>
                      <DatePickerField
                        value={isoToYmd(item.completedAt)}
                        onChange={(ymd) =>
                          onItemChange?.(idx, {
                            completedAt: ymdHmToIso(ymd, isoToHm(item.completedAt) || isoToHm(item.startedAt) || '18:00')
                          })
                        }
                        noFocusRing
                        aria-label="Data de fim do item"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-400">
                        Fim — hora
                      </label>
                      <TimePickerField
                        value={isoToHm(item.completedAt)}
                        onChange={(hm) =>
                          onItemChange?.(idx, {
                            completedAt: ymdHmToIso(
                              isoToYmd(item.completedAt) ||
                                isoToYmd(item.startedAt) ||
                                isoToYmd(new Date().toISOString()),
                              hm
                            )
                          })
                        }
                        stepMinutes={5}
                        allowEmpty
                        noFocusRing
                        aria-label="Hora de fim do item"
                      />
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {(['beforePhotoUrl', 'afterPhotoUrl'] as const).map((field) => {
                    const url = item[field];
                    const label = field === 'beforePhotoUrl' ? 'Antes' : 'Depois';
                    const resolved = url ? resolveApiMediaUrl(url) : null;
                    return (
                      <div key={field} className="space-y-1">
                        {resolved ? (
                          <img
                            src={resolved}
                            alt={label}
                            className="h-16 w-full rounded-md object-cover"
                          />
                        ) : (
                          <div className="flex h-16 items-center justify-center rounded-md border border-dashed border-gray-300 text-[11px] text-gray-400 dark:border-gray-600">
                            Foto {label.toLowerCase()}
                          </div>
                        )}
                        {!locked && onUploadPhoto ? (
                          <label className="block cursor-pointer text-center text-[11px] font-medium text-red-600 dark:text-red-400">
                            {busyKey === `${idx}-${field}` || uploadingPhoto
                              ? 'Enviando…'
                              : url
                                ? `Trocar ${label.toLowerCase()}`
                                : `Enviar ${label.toLowerCase()}`}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              disabled={Boolean(busyKey) || uploadingPhoto}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                void uploadFor(idx, field, file);
                                e.currentTarget.value = '';
                              }}
                            />
                          </label>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Área rolável do checklist nas abas Segurança / Execução. */
export function GestaoOsChecklistScrollPane({ children }: { children: React.ReactNode }) {
  return <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>;
}

export function GestaoOsAttachmentPills({ files }: { files: GestaoOsAttachment[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((file) => (
        <a
          key={file.url}
          href={resolveApiMediaUrl(file.url) ?? '#'}
          target="_blank"
          rel="noreferrer"
          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition-colors hover:border-red-300 hover:text-red-700 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-200 dark:hover:border-red-800 dark:hover:text-red-300"
        >
          <Paperclip className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{file.name}</span>
        </a>
      ))}
    </div>
  );
}

function GestaoOsDocSection({
  title,
  children
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-0 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      <div className="border-b border-gray-200 pb-3 dark:border-gray-700">
        <h3 className="text-sm font-semibold tracking-tight text-gray-900 dark:text-gray-50">
          {title}
        </h3>
      </div>
      <div className="divide-y divide-gray-200 dark:divide-gray-700">{children}</div>
    </section>
  );
}

function GestaoOsDocumentItem({
  label,
  subtitle,
  url,
  fileName,
  pending = false,
  onView,
  onDownload,
  onRemove,
  children,
}: {
  onRemove?: () => void;
  children?: React.ReactNode;
  label: string;
  subtitle?: string;
  url?: string | null;
  fileName?: string | null;
  pending?: boolean;
  onView?: () => void | Promise<void>;
  onDownload?: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState<'view' | 'download' | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const trimmedUrl = (url || '').trim();
  const fileAccess = useGestaoOsFileAccess(trimmedUrl);
  const blockedByAccess = fileAccess.restricted && !fileAccess.canOpen;
  const hasGeneratedActions = Boolean(onView || onDownload);
  const canOpenUrl = isOpenableMediaUrl(trimmedUrl);
  const isPending = pending || (!hasGeneratedActions && !canOpenUrl);
  const isPlaceholderOnly = Boolean(trimmedUrl) && !canOpenUrl && !hasGeneratedActions;
  const actionBtnCls =
    'inline-flex items-center justify-center rounded-md p-1.5 text-red-600 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40 dark:hover:text-red-300';

  const runAction = async (kind: 'view' | 'download', action?: () => void | Promise<void>) => {
    if (!action) return;
    setBusy(kind);
    try {
      await action();
    } catch {
      toast.error(kind === 'view' ? 'Não foi possível abrir o PDF.' : 'Não foi possível baixar o PDF.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 py-3 first:pt-3 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{label}</p>
        {subtitle ? (
          <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>
        ) : null}
        {isPlaceholderOnly ? (
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Confirmado no aplicativo (sem imagem anexada)
          </p>
        ) : null}
        {children}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {isPending && !isPlaceholderOnly ? (
          <span className="rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
            Pendente
          </span>
        ) : hasGeneratedActions ? (
          <>
            {onView ? (
              <button
                type="button"
                className={actionBtnCls}
                disabled={busy !== null}
                title="Ver"
                aria-label={`Ver ${label}`}
                onClick={() => void runAction('view', onView)}
              >
                {busy === 'view' ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Eye className="h-5 w-5" />
                )}
              </button>
            ) : null}
            {onDownload ? (
              <button
                type="button"
                className={actionBtnCls}
                disabled={busy !== null}
                title="Baixar"
                aria-label={`Baixar ${label}`}
                onClick={() => void runAction('download', onDownload)}
              >
                {busy === 'download' ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Download className="h-5 w-5" />
                )}
              </button>
            ) : null}
          </>
        ) : blockedByAccess ? (
          <RestrictedBadge />
        ) : canOpenUrl ? (
          <OcAttachmentActions
            url={trimmedUrl}
            fileName={fileName || label}
            variant="buttons"
          />
        ) : null}
        {!hasGeneratedActions && canOpenUrl && !blockedByAccess && canViewFile(fileName, trimmedUrl) ? (
          <button
            type="button"
            className={actionBtnCls}
            title="Visualizar no sistema"
            aria-label={`Visualizar ${label}`}
            onClick={() => setViewerOpen(true)}
          >
            <FileSearch className="h-5 w-5" />
          </button>
        ) : null}
        {viewerOpen ? (
          <GestaoOsFileViewerModal url={trimmedUrl} name={fileName} onClose={() => setViewerOpen(false)} />
        ) : null}
        {hasFileAccessControl(trimmedUrl) ? (
          <GestaoOsFileAccessButton url={trimmedUrl} status={fileAccess} />
        ) : null}
        {onRemove ? (
          <button
            type="button"
            className={actionBtnCls}
            title="Excluir"
            aria-label={`Excluir ${label}`}
            onClick={onRemove}
          >
            <Trash2 className="h-5 w-5" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function attachmentDetails(file: GestaoOsAttachment) {
  const when = file.uploadedAt
    ? new Date(file.uploadedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
    : '';
  return [file.phase ? STATUS_LABELS[file.phase] : '', file.uploadedByName, when]
    .filter(Boolean)
    .join(' · ');
}

/** Envio de novos arquivos em uma OS já aberta. */
function GestaoOsAddAttachments({ workOrderId }: { workOrderId: string }) {
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [docType, setDocType] = useState<GestaoOsDocType | ''>('');

  const send = async (selected: File[]) => {
    setUploading(true);
    const attachments: GestaoOsAttachment[] = [];
    try {
      for (const file of selected) {
        const form = new FormData();
        form.append('file', file);
        const res = await api.post('/gestao-os/upload-attachment', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: LARGE_FILE_UPLOAD_TIMEOUT_MS,
        });
        const data = res.data?.data;
        if (data?.url) {
          attachments.push({
            url: data.url,
            name: data.name || file.name,
            mimeType: data.mimeType,
            ...(docType ? { docType } : {}),
          });
        }
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Falha no envio do arquivo');
    }
    try {
      // Grava o que já subiu, mesmo que um dos arquivos tenha falhado.
      if (attachments.length) {
        await api.post(`/gestao-os/${workOrderId}/attachments`, { attachments });
        await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', workOrderId] });
        toast.success(`${attachments.length} arquivo(s) anexado(s)`);
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível anexar à OS');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
        Tipo do documento
        <select
          value={docType}
          onChange={(event) => setDocType(event.target.value as GestaoOsDocType | '')}
          className="mt-1 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        >
          <option value="">Anexo comum</option>
          {(Object.keys(DOC_TYPE_LABELS) as GestaoOsDocType[]).map((type) => (
            <option key={type} value={type}>
              {DOC_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>
      <GestaoOsAttachmentsField
        files={[]}
        uploading={uploading}
        onFilesSelect={(selected) => void send(selected)}
        onRemove={() => undefined}
      />
    </div>
  );
}

/** Situação da análise de um documento técnico e botões do gestor. */
function GestaoOsDocReview({
  workOrderId,
  file,
}: {
  workOrderId: string;
  file: GestaoOsAttachment;
}) {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  if (!file.docType) return null;

  const reviews = file.reviews ?? [];
  const last = reviews[reviews.length - 1];
  const situation = last ? (last.status === 'VALIDATED' ? 'Validado' : 'Rejeitado') : 'Pendente';
  const tone =
    situation === 'Validado'
      ? 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300'
      : situation === 'Rejeitado'
        ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300';
  const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  const send = async (status: 'VALIDATED' | 'REJECTED') => {
    setSaving(true);
    try {
      await api.post(`/gestao-os/${workOrderId}/attachments/review`, {
        url: file.url,
        status,
        reason: reason.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', workOrderId] });
      toast.success(status === 'VALIDATED' ? 'Documento validado' : 'Documento rejeitado');
      setRejecting(false);
      setReason('');
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível registrar a análise');
    } finally {
      setSaving(false);
    }
  };

  const btn = 'rounded-lg border px-2.5 py-1 text-xs font-semibold disabled:opacity-50';

  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-200">
          {DOC_TYPE_LABELS[file.docType]}
        </span>
        <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${tone}`}>{situation}</span>
        {file.canReview && !rejecting ? (
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => void send('VALIDATED')}
              className={`${btn} border-green-300 text-green-700 hover:bg-green-50 dark:border-green-800/60 dark:text-green-300 dark:hover:bg-green-950/30`}
            >
              Validar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setRejecting(true)}
              className={`${btn} border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800/60 dark:text-red-300 dark:hover:bg-red-950/30`}
            >
              Rejeitar
            </button>
          </>
        ) : null}
      </div>
      {rejecting ? (
        <div className="space-y-2">
          <textarea
            autoFocus
            rows={2}
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Motivo da rejeição (obrigatório)"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setRejecting(false);
                setReason('');
              }}
              className={`${btn} border-gray-300 text-gray-700 dark:border-gray-600 dark:text-gray-200`}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving || reason.trim().length < 5}
              onClick={() => void send('REJECTED')}
              className={`${btn} border-red-600 bg-red-600 text-white hover:bg-red-700`}
            >
              {saving ? 'Salvando...' : 'Confirmar rejeição'}
            </button>
          </div>
        </div>
      ) : null}
      {reviews.map((review, index) => (
        <p key={`${review.at}-${index}`} className="text-xs text-gray-500 dark:text-gray-400">
          {review.status === 'VALIDATED' ? 'Validado' : 'Rejeitado'} por {review.byName || '—'} em{' '}
          {when(review.at)}
          {review.reason ? `. Motivo: ${review.reason}` : ''}
        </p>
      ))}
    </div>
  );
}

/** Pede o motivo antes de excluir um anexo. */
function GestaoOsRemoveAttachment({
  workOrderId,
  file,
  onClose,
}: {
  workOrderId: string;
  file: GestaoOsAttachment;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const remove = async () => {
    setSaving(true);
    try {
      await api.post(`/gestao-os/${workOrderId}/attachments/remove`, {
        url: file.url,
        reason: reason.trim(),
      });
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', workOrderId] });
      toast.success('Arquivo excluído');
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível excluir');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-red-300 bg-red-50 p-4 dark:border-red-800/60 dark:bg-red-950/30">
      <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
        Excluir "{file.name}". Por quê?
      </p>
      <textarea
        autoFocus
        rows={3}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Informe o motivo (obrigatório)"
        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-white disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={saving || reason.trim().length < 5}
          className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
        >
          {saving ? 'Excluindo...' : 'Excluir arquivo'}
        </button>
      </div>
    </div>
  );
}

/** Andamento da execução: registrar evolução e consultar em ordem cronológica. */
export function GestaoOsProgressTab({ detail }: { detail: GestaoOsWorkOrder }) {
  const queryClient = useQueryClient();
  const logs = Array.isArray(detail.progressLogs) ? detail.progressLogs : [];
  const current = logs.length ? logs[logs.length - 1].percent : 0;
  const canRegister =
    Boolean(detail.canAddProgress) &&
    (detail.status === 'IN_PROGRESS' || detail.status === 'WAITING_PARTS');
  const [description, setDescription] = useState('');
  const [percent, setPercent] = useState('');
  const [photos, setPhotos] = useState<GestaoOsAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  const upload = async (selected: File[]) => {
    setUploading(true);
    try {
      const sent: GestaoOsAttachment[] = [];
      for (const file of selected) {
        const form = new FormData();
        form.append('file', file);
        const res = await api.post('/gestao-os/upload-attachment', form, {
          headers: { 'Content-Type': 'multipart/form-data' },
          timeout: LARGE_FILE_UPLOAD_TIMEOUT_MS,
        });
        const data = res.data?.data;
        if (data?.url) sent.push({ url: data.url, name: data.name || file.name, mimeType: data.mimeType });
      }
      setPhotos((prev) => [...prev, ...sent]);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Falha no envio da foto');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.post(`/gestao-os/${detail.id}/progress`, {
        description: description.trim(),
        percent: Number(percent),
        photos,
      });
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', detail.id] });
      toast.success('Andamento registrado');
      setDescription('');
      setPercent('');
      setPhotos([]);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível registrar o andamento');
    } finally {
      setSaving(false);
    }
  };

  const percentNumber = Number(percent);
  const percentOk =
    percent !== '' && Number.isInteger(percentNumber) && percentNumber >= current && percentNumber <= 100;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Execução: {current}%</p>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Fase da OS: {STATUS_LABELS[detail.status]}
          </span>
        </div>
        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
          <div className="h-full rounded-full bg-red-600" style={{ width: `${current}%` }} />
        </div>
      </div>

      {canRegister ? (
        <div className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Registrar andamento</p>
          <textarea
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="O que foi feito (ex.: fundação concluída)"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          />
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
            % executado (atual: {current}%)
            <input
              type="number"
              min={current}
              max={100}
              step={1}
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              className="mt-1 block w-32 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            />
          </label>
          <GestaoOsAttachmentsField
            files={photos}
            uploading={uploading}
            onFilesSelect={(selected) => void upload(selected)}
            onRemove={(url) => setPhotos((prev) => prev.filter((item) => item.url !== url))}
            label="Clique ou arraste as fotos"
            hint="Opcional. PNG ou JPG"
            accept="image/*"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || uploading || description.trim().length < 3 || !percentOk}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Registrar andamento'}
            </button>
          </div>
        </div>
      ) : null}

      {logs.length === 0 ? (
        <GestaoOsEmptyTab>Nenhum andamento registrado nesta OS.</GestaoOsEmptyTab>
      ) : (
        <GestaoOsDocSection title="Registros">
          {logs.map((entry) => (
            <div key={entry.id} className="py-3 first:pt-3 last:pb-0">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {entry.percent}% · {entry.description}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {[when(entry.at), entry.byName, entry.phase ? STATUS_LABELS[entry.phase] : '']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {entry.photos?.length ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {entry.photos.map((photo) => (
                    <a
                      key={photo.url}
                      href={resolveApiMediaUrl(photo.url) ?? '#'}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={resolveApiMediaUrl(photo.url) ?? ''}
                        alt={photo.name}
                        className="h-16 w-16 rounded-lg border border-gray-200 object-cover dark:border-gray-700"
                      />
                    </a>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </GestaoOsDocSection>
      )}
    </div>
  );
}

const INSPECTION_STATUS_LABEL: Record<string, string> = {
  OPEN: 'Aberta',
  IN_TREATMENT: 'Em tratamento',
  RESOLVED: 'Resolvida',
};
const INSPECTION_STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200',
  IN_TREATMENT: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  RESOLVED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
};

function InspectionEvidences({ files }: { files?: Array<{ url: string; name: string; mimeType?: string }> }) {
  if (!files?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((file) => {
        const href = resolveApiMediaUrl(file.url) ?? '#';
        const isImage = (file.mimeType ?? '').startsWith('image/');
        return isImage ? (
          <a key={file.url} href={href} target="_blank" rel="noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={href}
              alt={file.name}
              className="h-16 w-16 rounded-lg border border-gray-200 object-cover dark:border-gray-700"
            />
          </a>
        ) : (
          <a
            key={file.url}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-gray-200 px-2 py-1 text-xs text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
          >
            {file.name}
          </a>
        );
      })}
    </div>
  );
}

async function uploadInspectionFiles(selected: File[]): Promise<GestaoOsAttachment[]> {
  const sent: GestaoOsAttachment[] = [];
  for (const file of selected) {
    const form = new FormData();
    form.append('file', file);
    const res = await api.post('/gestao-os/upload-attachment', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: LARGE_FILE_UPLOAD_TIMEOUT_MS,
    });
    const data = res.data?.data;
    if (data?.url) sent.push({ url: data.url, name: data.name || file.name, mimeType: data.mimeType });
  }
  return sent;
}

/** Fiscalização técnica: constatações, inconformidades, evidências e providências. */
export function GestaoOsInspectionTab({ detail }: { detail: GestaoOsWorkOrder }) {
  const queryClient = useQueryClient();
  const list = Array.isArray(detail.inspections) ? detail.inspections : [];
  const canRegister =
    Boolean(detail.canInspect) &&
    ['IN_PROGRESS', 'WAITING_PARTS', 'REWORK', 'COMPLETED'].includes(detail.status);
  const canAct = Boolean(detail.canInspect) && detail.status !== 'CLOSED' && detail.status !== 'CANCELLED';
  const [kind, setKind] = useState<'OBSERVATION' | 'NONCONFORMITY'>('OBSERVATION');
  const [description, setDescription] = useState('');
  const [evidences, setEvidences] = useState<GestaoOsAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'all' | 'open'>('all');
  const [actionFor, setActionFor] = useState<string | null>(null);
  const [actionText, setActionText] = useState('');
  const [actionStatus, setActionStatus] = useState<'IN_TREATMENT' | 'RESOLVED'>('IN_TREATMENT');

  const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', detail.id] });

  const upload = async (selected: File[]) => {
    setUploading(true);
    try {
      const sent = await uploadInspectionFiles(selected);
      setEvidences((prev) => [...prev, ...sent]);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Falha no envio do arquivo');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.post(`/gestao-os/${detail.id}/inspections`, {
        kind,
        description: description.trim(),
        evidences,
      });
      await refresh();
      toast.success('Fiscalização registrada');
      setDescription('');
      setEvidences([]);
      setKind('OBSERVATION');
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível registrar');
    } finally {
      setSaving(false);
    }
  };

  const saveAction = async (inspectionId: string) => {
    setSaving(true);
    try {
      await api.post(`/gestao-os/${detail.id}/inspections/action`, {
        inspectionId,
        text: actionText.trim(),
        status: actionStatus,
      });
      await refresh();
      toast.success('Providência registrada');
      setActionFor(null);
      setActionText('');
      setActionStatus('IN_TREATMENT');
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível registrar a providência');
    } finally {
      setSaving(false);
    }
  };

  const visible = list.filter((item) =>
    filter === 'open' ? item.kind === 'NONCONFORMITY' && item.status !== 'RESOLVED' : true
  );
  const openCount = list.filter((item) => item.kind === 'NONCONFORMITY' && item.status !== 'RESOLVED').length;
  const inputClass =
    'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

  return (
    <div className="space-y-4">
      {canRegister ? (
        <div className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
          <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Registrar fiscalização</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['OBSERVATION', 'Constatação ou observação'],
                ['NONCONFORMITY', 'Inconformidade'],
              ] as const
            ).map(([value, text]) => (
              <button
                key={value}
                type="button"
                onClick={() => setKind(value)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  kind === value
                    ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
                }`}
              >
                {text}
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={
              kind === 'NONCONFORMITY'
                ? 'Descreva a inconformidade encontrada'
                : 'Descreva o que foi constatado na fiscalização'
            }
            className={inputClass}
          />
          <GestaoOsAttachmentsField
            files={evidences}
            uploading={uploading}
            onFilesSelect={(selected) => void upload(selected)}
            onRemove={(url) => setEvidences((prev) => prev.filter((item) => item.url !== url))}
            label="Clique ou arraste as evidências"
            hint="Opcional. Fotos, vídeos ou documentos"
            accept="image/*,video/*,application/pdf"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || uploading || description.trim().length < 5}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Registrar'}
            </button>
          </div>
        </div>
      ) : null}

      {list.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['all', `Todos (${list.length})`],
              ['open', `Inconformidades abertas (${openCount})`],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              onClick={() => setFilter(value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                filter === value
                  ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300'
                  : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
              }`}
            >
              {text}
            </button>
          ))}
        </div>
      ) : null}

      {visible.length === 0 ? (
        <GestaoOsEmptyTab>
          {list.length === 0 ? 'Nenhuma fiscalização registrada nesta OS.' : 'Nenhum registro neste filtro.'}
        </GestaoOsEmptyTab>
      ) : (
        <GestaoOsDocSection title="Registros">
          {[...visible].reverse().map((entry) => (
            <div key={entry.id} className="py-3 first:pt-3 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                  {entry.kind === 'NONCONFORMITY' ? 'Inconformidade' : 'Constatação'}
                </span>
                {entry.status ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${INSPECTION_STATUS_STYLE[entry.status]}`}
                  >
                    {INSPECTION_STATUS_LABEL[entry.status]}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm font-medium text-gray-900 dark:text-gray-100">{entry.description}</p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {[when(entry.at), entry.byName, entry.phase ? STATUS_LABELS[entry.phase] : '']
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <InspectionEvidences files={entry.evidences} />

              {entry.actions?.length ? (
                <div className="mt-3 space-y-2 border-l-2 border-gray-200 pl-3 dark:border-gray-700">
                  {entry.actions.map((action) => (
                    <div key={action.id}>
                      <p className="text-sm text-gray-800 dark:text-gray-200">
                        <span className="font-semibold">Providência:</span> {action.text}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {[when(action.at), action.byName, INSPECTION_STATUS_LABEL[action.status]]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      <InspectionEvidences files={action.evidences} />
                    </div>
                  ))}
                </div>
              ) : null}

              {canAct && entry.kind === 'NONCONFORMITY' && entry.status !== 'RESOLVED' ? (
                actionFor === entry.id ? (
                  <div className="mt-3 space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={actionText}
                      onChange={(event) => setActionText(event.target.value)}
                      placeholder="Providência adotada"
                      className={inputClass}
                    />
                    <select
                      value={actionStatus}
                      onChange={(event) => setActionStatus(event.target.value as 'IN_TREATMENT' | 'RESOLVED')}
                      className={inputClass}
                    >
                      <option value="IN_TREATMENT">Em tratamento</option>
                      <option value="RESOLVED">Resolvida</option>
                    </select>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setActionFor(null)}
                        className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveAction(entry.id)}
                        disabled={saving || actionText.trim().length < 3}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {saving ? 'Salvando...' : 'Registrar providência'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActionFor(entry.id);
                      setActionText('');
                      setActionStatus('IN_TREATMENT');
                    }}
                    className="mt-2 text-xs font-semibold text-red-600 hover:underline dark:text-red-400"
                  >
                    Registrar providência
                  </button>
                )
              ) : null}
            </div>
          ))}
        </GestaoOsDocSection>
      )}
    </div>
  );
}

export function GestaoOsDocumentsTab({ detail }: { detail: GestaoOsWorkOrder }) {
  const [removing, setRemoving] = useState<GestaoOsAttachment | null>(null);
  const [docFilter, setDocFilter] = useState<'all' | 'tech' | 'pending'>('all');
  const removed = Array.isArray(detail.deletedAttachments) ? detail.deletedAttachments : [];
  const open = detail.status !== 'CLOSED' && detail.status !== 'CANCELLED';
  const allFiles = Array.isArray(detail.attachments) ? detail.attachments : [];
  const hasTechDocs = allFiles.some((file) => file.docType);
  const files = allFiles.filter((file) =>
    docFilter === 'all'
      ? true
      : docFilter === 'tech'
        ? Boolean(file.docType)
        : Boolean(file.docType) && !(file.reviews && file.reviews.length)
  );
  const hasSignatures = Boolean(detail.signatureRequesterUrl || detail.signatureTechnicianUrl);
  const hasSafetyPhoto = Boolean(detail.safetyPhotoUrl);
  const hasStartPhoto = Boolean(detail.startPhotoUrl);
  const hasEndPhoto = Boolean(detail.endPhotoUrl);
  const pdfName = gestaoOsPdfFileName(detail);

  return (
    <div className="space-y-4">
      {open ? <GestaoOsAddAttachments workOrderId={detail.id} /> : null}

      {removing ? (
        <GestaoOsRemoveAttachment
          workOrderId={detail.id}
          file={removing}
          onClose={() => setRemoving(null)}
        />
      ) : null}

      {hasTechDocs ? (
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['all', 'Todos'],
              ['tech', 'ART, CAT e licenças'],
              ['pending', 'Só pendentes'],
            ] as const
          ).map(([value, text]) => (
            <button
              key={value}
              type="button"
              onClick={() => setDocFilter(value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                docFilter === value
                  ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300'
                  : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
              }`}
            >
              {text}
            </button>
          ))}
        </div>
      ) : null}

      <GestaoOsDocSection title="Anexos">
        <GestaoOsDocumentItem
          label="PDF"
          subtitle={pdfName}
          fileName={pdfName}
          onView={() => openGestaoOsPdf(detail)}
          onDownload={() => exportGestaoOsPdf(detail)}
        />
        {files.map((file, index) => (
          <GestaoOsDocumentItem
            key={file.url}
            label={files.length > 1 ? `Arquivo ${index + 1}` : 'Arquivo'}
            subtitle={[file.name || 'Anexo', attachmentDetails(file)].filter(Boolean).join(' · ')}
            url={file.url}
            fileName={file.name}
            onRemove={open && file.canRemove ? () => setRemoving(file) : undefined}
          >
            <GestaoOsDocReview workOrderId={detail.id} file={file} />
          </GestaoOsDocumentItem>
        ))}
      </GestaoOsDocSection>

      {removed.length > 0 ? (
        <GestaoOsDocSection title="Excluídos">
          {removed.map((file, index) => (
            <div key={`${file.deletedAt}-${index}`} className="py-3 first:pt-3 last:pb-0">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                {file.url ? (
                  <a
                    href={resolveApiMediaUrl(file.url) ?? '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {file.name}
                  </a>
                ) : (
                  file.name
                )}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Excluído por {file.deletedByName || '—'}
                {file.deletedAt
                  ? ` em ${new Date(file.deletedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`
                  : ''}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Motivo: {file.deleteReason}
              </p>
            </div>
          ))}
        </GestaoOsDocSection>
      ) : null}

      {hasSafetyPhoto || hasStartPhoto || hasEndPhoto ? (
        <GestaoOsDocSection title="Registros fotográficos">
          {hasSafetyPhoto ? (
            <GestaoOsDocumentItem
              label="Foto de EPIs"
              subtitle="Equipamentos de proteção"
              url={detail.safetyPhotoUrl ?? undefined}
              fileName="foto-epis.jpg"
            />
          ) : null}
          {hasStartPhoto ? (
            <GestaoOsDocumentItem
              label="Início da execução"
              subtitle="Foto de campo"
              url={detail.startPhotoUrl ?? undefined}
              fileName="foto-inicio.jpg"
            />
          ) : null}
          {hasEndPhoto ? (
            <GestaoOsDocumentItem
              label="Conclusão"
              subtitle="Foto de campo"
              url={detail.endPhotoUrl ?? undefined}
              fileName="foto-conclusao.jpg"
            />
          ) : null}
        </GestaoOsDocSection>
      ) : null}

      {hasSignatures ? (
        <GestaoOsDocSection title="Assinaturas">
          {detail.signatureRequesterUrl ? (
            <GestaoOsDocumentItem
              label="Solicitante"
              subtitle="Assinatura"
              url={detail.signatureRequesterUrl}
              fileName="assinatura-solicitante.png"
            />
          ) : null}
          {detail.signatureTechnicianUrl ? (
            <GestaoOsDocumentItem
              label="Técnico"
              subtitle="Assinatura"
              url={detail.signatureTechnicianUrl}
              fileName="assinatura-tecnico.png"
            />
          ) : null}
        </GestaoOsDocSection>
      ) : null}
    </div>
  );
}

const GESTAO_OS_TERMINAL = new Set(['CLOSED', 'CANCELLED']);

function formatGestaoOsLeadTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 min';
  const totalMinutes = Math.floor(ms / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes}min`);
  return parts.join(' ');
}

function gestaoOsEventNote(note?: string | null): string | undefined {
  const text = note?.trim();
  if (!text || text === 'Chamado aberto') return undefined;
  return text;
}

function buildGestaoOsTimeline(
  events: NonNullable<GestaoOsWorkOrder['events']>,
  status: GestaoOsWorkOrder['status']
): DpTimelineStep[] {
  const now = Date.now();
  const mapLead = (from: number, to: number) => formatGestaoOsLeadTime(Math.max(0, to - from));
  if (events.length === 0) return [];

  const steps: DpTimelineStep[] = [];
  const first = events[0];
  const t0 = new Date(first.createdAt).getTime();

  steps.push({
    key: `ev-${first.id}-created`,
    title: 'Abertura do chamado',
    from: t0,
    to: t0,
    done: true,
    isOngoing: false,
    leadTime: mapLead(t0, t0),
    note: gestaoOsEventNote(first.note),
    actorName: first.actor?.name
  });

  if (events.length === 1) {
    if (!GESTAO_OS_TERMINAL.has(status)) {
      steps.push({
        key: `ongoing-${status}`,
        title: STATUS_LABELS[status] ?? status,
        from: t0,
        to: now,
        done: false,
        isOngoing: true,
        leadTime: mapLead(t0, now)
      });
    }
    return steps;
  }

  for (let i = 1; i < events.length; i++) {
    const prev = events[i - 1];
    const cur = events[i];
    const tPrev = new Date(prev.createdAt).getTime();
    const tCur = new Date(cur.createdAt).getTime();
    const isLast = i === events.length - 1;

    steps.push({
      key: `ev-${cur.id}-phase-${prev.toStatus}`,
      title: STATUS_LABELS[prev.toStatus] ?? prev.toStatus,
      from: tPrev,
      to: tCur,
      done: true,
      isOngoing: false,
      leadTime: mapLead(tPrev, tCur),
      note: gestaoOsEventNote(cur.note),
      actorName: cur.actor?.name
    });

    if (GESTAO_OS_TERMINAL.has(cur.toStatus)) {
      steps.push({
        key: `ev-${cur.id}-terminal-${cur.toStatus}`,
        title: STATUS_LABELS[cur.toStatus] ?? cur.toStatus,
        from: tCur,
        to: tCur,
        done: true,
        isOngoing: false,
        leadTime: mapLead(tCur, tCur)
      });
      continue;
    }

    if (isLast) {
      steps.push({
        key: `ongoing-${cur.toStatus}`,
        title: STATUS_LABELS[cur.toStatus] ?? cur.toStatus,
        from: tCur,
        to: now,
        done: false,
        isOngoing: true,
        leadTime: mapLead(tCur, now)
      });
    }
  }

  return steps;
}

function stripResponsibleFromNote(note: string) {
  return note
    .split(/\r?\n/)
    .filter((line) => !/^\s*respons[aá]vel\s*:/i.test(line))
    .join('\n')
    .trim();
}

function GestaoOsTimelineField({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
      <dt className="shrink-0 text-xs font-medium text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="min-w-0 whitespace-pre-wrap break-words text-sm text-gray-900 dark:text-gray-100 sm:text-right">
        {children}
      </dd>
    </div>
  );
}

const PROVIDER_STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Ativa',
  SUSPENDED: 'Suspensa',
  INACTIVE: 'Inativa',
  DESCREDENCIADA: 'Descredenciada',
};

const formatCnpj = (value: string | null | undefined) => {
  const d = String(value ?? '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d;
};

/** Empresa executora da OS (rede credenciada): só empresas ativas podem ser escolhidas. */
export function GestaoOsProviderField({ detail }: { detail: GestaoOsWorkOrder }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(detail.providerId ?? '');
  const [saving, setSaving] = useState(false);
  const closed = detail.status === 'CLOSED' || detail.status === 'CANCELLED';
  const { data: providers = [], isLoading } = useQuery({
    queryKey: ['gestao-os-providers-available'],
    enabled: editing,
    queryFn: async () => {
      const res = await api.get('/gestao-os/cadastros/providers', { params: { available: 1 } });
      return (res.data?.data ?? []) as Array<{
        id: string;
        name: string;
        document: string | null;
        specialties?: Array<{ id: string; name: string }>;
      }>;
    },
  });
  const category = String(detail.category ?? '').toLowerCase();
  const sorted = [...providers]
    .map((p) => ({
      ...p,
      matches: (p.specialties ?? []).some((s) => s.name.toLowerCase() === category),
    }))
    .sort((a, b) => Number(b.matches) - Number(a.matches) || a.name.localeCompare(b.name));

  const save = async () => {
    setSaving(true);
    try {
      await api.patch(`/gestao-os/${detail.id}`, { providerId: value || null });
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', detail.id] });
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-timeline', detail.id] });
      toast.success(value ? 'Empresa executora definida' : 'Empresa executora removida');
      setEditing(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível salvar a empresa executora');
    } finally {
      setSaving(false);
    }
  };

  const provider = detail.provider ?? null;
  return (
    <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-50">Empresa executora</p>
        {detail.canSetProvider && !closed && !editing ? (
          <button
            type="button"
            onClick={() => {
              setValue(detail.providerId ?? '');
              setEditing(true);
            }}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
          >
            {provider ? 'Trocar' : 'Definir'}
          </button>
        ) : null}
      </div>
      {provider ? (
        <p className="mt-1 text-sm text-gray-700 dark:text-gray-300">
          {provider.name}
          {provider.document ? ` · CNPJ ${formatCnpj(provider.document)}` : ''}
          {provider.status !== 'ACTIVE' ? (
            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
              {PROVIDER_STATUS_LABEL[provider.status] ?? provider.status}
            </span>
          ) : null}
        </p>
      ) : (
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Nenhuma empresa definida.</p>
      )}
      {editing ? (
        <div className="mt-3 space-y-2">
          <select
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          >
            <option value="">Sem empresa (execução própria)</option>
            {detail.provider && !sorted.some((p) => p.id === detail.provider?.id) ? (
              <option value={detail.provider.id}>
                {detail.provider.name} · atual (
                {PROVIDER_STATUS_LABEL[detail.provider.status] ?? detail.provider.status})
              </option>
            ) : null}
            {sorted.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · CNPJ {formatCnpj(p.document)}
                {p.matches ? ` · atende ${detail.category}` : ''}
              </option>
            ))}
          </select>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {isLoading
              ? 'Carregando empresas...'
              : 'Só aparecem empresas ativas na rede credenciada. As que atendem a categoria da OS vêm primeiro.'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={save}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditing(false)}
              className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
            >
              Cancelar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const LIFECYCLE_STEPS = [
  { id: 'OPEN', label: 'Aberta' },
  { id: 'UNDER_REVIEW', label: 'Em Análise' },
  { id: 'APPROVED', label: 'Aprovada' },
  { id: 'IN_PROGRESS', label: 'Em Execução' },
  { id: 'COMPLETED', label: 'Concluída' },
  { id: 'CLOSED', label: 'Encerrada' },
] as const;
const LIFECYCLE_INDEX: Record<string, number> = {
  OPEN: 0,
  UNDER_REVIEW: 1,
  APPROVED: 2,
  SAFETY_CHECK: 2,
  IN_PROGRESS: 3,
  WAITING_PARTS: 3,
  REWORK: 3,
  COMPLETED: 4,
  CLOSED: 5,
};
const SUSPENDABLE = ['UNDER_REVIEW', 'APPROVED', 'SAFETY_CHECK', 'IN_PROGRESS', 'WAITING_PARTS', 'REWORK'];
const REVERTABLE = ['UNDER_REVIEW', 'APPROVED', 'SAFETY_CHECK', 'IN_PROGRESS', 'WAITING_PARTS', 'COMPLETED', 'REWORK'];

/** Faixa do ciclo da OS: etapas feitas, atual e pendentes; Suspender, Retomar e Voltar etapa. */
export function GestaoOsLifecycleBar({ detail }: { detail: GestaoOsWorkOrder }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<null | 'suspend' | 'revert'>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const list = Array.isArray(detail.suspensions) ? detail.suspensions : [];
  const open = list.find((item) => !item.resumedAt) ?? null;
  const cancelled = detail.status === 'CANCELLED';
  const index = LIFECYCLE_INDEX[detail.status] ?? 0;
  const canSuspendNow = Boolean(detail.canSuspend) && !open && SUSPENDABLE.includes(detail.status);
  const canRevertNow = Boolean(detail.canRevertStep) && !open && REVERTABLE.includes(detail.status);
  const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  const run = async (path: string, body: Record<string, unknown>, okMessage: string) => {
    setBusy(true);
    try {
      await api.post(`/gestao-os/${detail.id}/${path}`, body);
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-detail', detail.id] });
      await queryClient.invalidateQueries({ queryKey: ['gestao-os-timeline', detail.id] });
      await queryClient.invalidateQueries({ queryKey: ['gestao-os'] });
      toast.success(okMessage);
      setMode(null);
      setReason('');
    } catch (err: any) {
      toast.error(err?.response?.data?.message ?? 'Não foi possível concluir a ação');
    } finally {
      setBusy(false);
    }
  };

  const buttonClass =
    'rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800';

  return (
    <div className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700">
      {cancelled ? (
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">OS cancelada</p>
      ) : (
        <ol className="flex items-start">
          {LIFECYCLE_STEPS.map((step, i) => {
            const done = i < index || detail.status === 'CLOSED';
            const current = i === index && detail.status !== 'CLOSED';
            return (
              <li key={step.id} className="flex min-w-0 flex-1 flex-col items-center text-center">
                <div className="flex w-full items-center">
                  <span className={`h-0.5 flex-1 ${i === 0 ? 'bg-transparent' : done || current ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-700'}`} />
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      done
                        ? 'bg-green-500 text-white'
                        : current
                          ? 'bg-red-600 text-white'
                          : 'bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-300'
                    }`}
                  >
                    {done ? '✓' : i + 1}
                  </span>
                  <span className={`h-0.5 flex-1 ${i === LIFECYCLE_STEPS.length - 1 ? 'bg-transparent' : done ? 'bg-green-500' : 'bg-gray-200 dark:bg-gray-700'}`} />
                </div>
                <span
                  className={`mt-1 px-0.5 text-[11px] leading-tight ${
                    current ? 'font-semibold text-gray-900 dark:text-gray-50' : 'text-gray-500 dark:text-gray-400'
                  }`}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {!cancelled && LIFECYCLE_STEPS[index]?.id !== detail.status && detail.status !== 'CLOSED' ? (
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Fase atual: {STATUS_LABELS[detail.status]}
        </p>
      ) : null}

      {open ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="font-semibold">
            OS suspensa desde {when(open.at)}
            {open.byName ? ` por ${open.byName}` : ''}. O prazo (SLA) está parado.
          </p>
          <p className="mt-0.5">Motivo: {open.reason}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {open && detail.canSuspend ? (
          <button type="button" disabled={busy} className={buttonClass} onClick={() => run('resume', {}, 'OS retomada')}>
            Retomar OS
          </button>
        ) : null}
        {canSuspendNow ? (
          <button type="button" className={buttonClass} onClick={() => { setMode('suspend'); setReason(''); }}>
            Suspender
          </button>
        ) : null}
        {canRevertNow ? (
          <button type="button" className={buttonClass} onClick={() => { setMode('revert'); setReason(''); }}>
            Voltar etapa
          </button>
        ) : null}
      </div>

      {mode ? (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
            {mode === 'suspend' ? 'Motivo da suspensão' : 'Justificativa para voltar a etapa'}
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={500}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || reason.trim().length < 3}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              onClick={() =>
                mode === 'suspend'
                  ? run('suspend', { reason: reason.trim() }, 'OS suspensa')
                  : run('revert-step', { reason: reason.trim() }, 'Etapa revertida')
              }
            >
              {busy ? 'Salvando...' : 'Confirmar'}
            </button>
            <button type="button" disabled={busy} className={buttonClass} onClick={() => setMode(null)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

type GestaoOsActivityItem = {
  id: string;
  at: string;
  kind: string;
  title: string;
  detail?: string;
  byName?: string;
  phase?: string;
};

const ACTIVITY_FILTERS: ReadonlyArray<{ id: string; label: string; kinds: string[] | null }> = [
  { id: 'all', label: 'Tudo', kinds: null },
  { id: 'docs', label: 'Documentos', kinds: ['ATTACHMENT', 'ATTACHMENT_REMOVED', 'REVIEW'] },
  { id: 'exec', label: 'Execução e fiscalização', kinds: ['PROGRESS', 'INSPECTION', 'INSPECTION_ACTION'] },
  { id: 'data', label: 'Alterações de dados', kinds: ['DATA_CHANGE', 'STATUS', 'SUSPENSION', 'RESUME'] },
  { id: 'schedule', label: 'Cronograma e medições', kinds: ['SCHEDULE', 'MEASUREMENT'] },
  { id: 'comments', label: 'Comentários', kinds: ['COMMENT', 'COMMENT_REMOVED'] },
];

/** Registro de tudo o que aconteceu na OS: documentos, andamentos, fiscalização, dados e comentários. */
export function GestaoOsActivityLog({ workOrderId }: { workOrderId: string }) {
  const [filter, setFilter] = useState('all');
  const { data, isLoading } = useQuery({
    queryKey: ['gestao-os-timeline', workOrderId],
    queryFn: async () => {
      const res = await api.get(`/gestao-os/${workOrderId}/timeline`);
      return (res.data?.data ?? []) as GestaoOsActivityItem[];
    },
    staleTime: 10_000,
  });
  const kinds = ACTIVITY_FILTERS.find((item) => item.id === filter)?.kinds ?? null;
  const items = (data ?? []).filter((item) => !kinds || kinds.includes(item.kind));
  const when = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  return (
    <div className="mt-6 space-y-3">
      <h3 className="text-sm font-semibold tracking-tight text-gray-900 dark:text-gray-50">
        Registro de atividades
      </h3>
      <div className="flex flex-wrap gap-2">
        {ACTIVITY_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
              filter === item.id
                ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-300'
                : 'border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">Carregando...</p>
      ) : items.length === 0 ? (
        <GestaoOsEmptyTab>Nenhuma atividade neste filtro.</GestaoOsEmptyTab>
      ) : (
        <ol className="divide-y divide-gray-200 rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
          {[...items].reverse().map((item) => (
            <li key={item.id} className="px-4 py-3">
              <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{item.title}</p>
              {item.detail ? (
                <p className="mt-0.5 whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-300">
                  {item.detail}
                </p>
              ) : null}
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {[when(item.at), item.byName].filter(Boolean).join(' · ')}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function GestaoOsHistoryList({
  events,
  status,
  formatDateTime
}: {
  events: NonNullable<GestaoOsWorkOrder['events']>;
  status: GestaoOsWorkOrder['status'];
  formatDateTime: (value: string | null | undefined) => string;
}) {
  const steps = buildGestaoOsTimeline(events, status);
  const badgeBase =
    'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap';

  return (
    <div className="space-y-4">
      {steps.map((step) => {
        const note = stripResponsibleFromNote(step.note || '');
        const sameInstant = step.from === step.to;
        const badge = step.isOngoing
          ? `${badgeBase} bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-200`
          : sameInstant
            ? null
            : `${badgeBase} bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300`;
        const badgeLabel = step.isOngoing ? 'Em andamento' : step.leadTime;

        return (
          <section
            key={step.key}
            className="rounded-xl border border-gray-200 p-4 dark:border-gray-700"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-3 dark:border-gray-700">
              <h3 className="text-sm font-semibold tracking-tight text-gray-900 dark:text-gray-50">
                {step.title}
              </h3>
              {badge ? (
                <span className={badge} title={badgeLabel}>
                  {badgeLabel}
                </span>
              ) : null}
            </div>
            <dl className="divide-y divide-gray-200 dark:divide-gray-700">
              {sameInstant ? (
                <GestaoOsTimelineField label="Data">
                  {formatDateTime(new Date(step.from).toISOString())}
                </GestaoOsTimelineField>
              ) : (
                <>
                  <GestaoOsTimelineField label="Início">
                    {formatDateTime(new Date(step.from).toISOString())}
                  </GestaoOsTimelineField>
                  <GestaoOsTimelineField label="Término">
                    {step.isOngoing
                      ? 'Em andamento'
                      : formatDateTime(new Date(step.to).toISOString())}
                  </GestaoOsTimelineField>
                </>
              )}
              {step.actorName ? (
                <GestaoOsTimelineField label="Responsável">{step.actorName}</GestaoOsTimelineField>
              ) : null}
              {note ? <GestaoOsTimelineField label="Obs.">{note}</GestaoOsTimelineField> : null}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

export function GestaoOsModalFooter({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-6 !-mb-6 mt-6 flex items-center justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
      {children}
    </div>
  );
}

export function GestaoOsEmptyTab({ children }: { children: React.ReactNode }) {
  return (
    <p className="py-10 text-center text-sm text-gray-400 dark:text-gray-500">{children}</p>
  );
}

export type GestaoOsAssetHistory = {
  asset: {
    id: string;
    name: string;
    category: string | null;
    code: string | null;
    warrantyEndsAt?: string | null;
  };
  totalOrders: number;
  recurrence90dCount?: number;
  correctiveCount: number;
  preventiveCount: number;
  openCount: number;
  mtbfHours: number | null;
  lastPreventive: {
    id: string;
    displayNumber: number;
    osNumber: number | null;
    openedAt: string;
    completedAt: string | null;
  } | null;
  recent?: Array<{
    id: string;
    displayNumber: number;
    osNumber: number | null;
    status: GestaoOsStatus;
    maintenanceType: GestaoOsMaintenanceType | null;
    category: string;
    openedAt: string;
  }>;
};

function formatMtbf(hours: number | null) {
  if (hours == null) {
    return { value: '—', hint: 'Com 2+ corretivas' };
  }
  if (hours >= 48) {
    const days = Math.round((hours / 24) * 10) / 10;
    return {
      value: `${String(days).replace('.', ',')} d`,
      hint: 'Tempo médio entre falhas'
    };
  }
  return {
    value: `${String(hours).replace('.', ',')} h`,
    hint: 'Tempo médio entre falhas'
  };
}

function formatHistoryDate(value: string | null | undefined) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatHistoryAgo(value: string | null | undefined) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const days = Math.max(0, Math.round((Date.now() - d.getTime()) / 86_400_000));
  if (days === 0) return 'hoje';
  if (days === 1) return 'há 1 dia';
  if (days < 30) return `há ${days} dias`;
  const months = Math.max(1, Math.round(days / 30));
  if (months < 12) return months === 1 ? 'há 1 mês' : `há ${months} meses`;
  const years = Math.max(1, Math.round(days / 365));
  return years === 1 ? 'há 1 ano' : `há ${years} anos`;
}

export function GestaoOsAssetHistoryCard({
  history,
  currentId,
  onOpenWorkOrder
}: {
  history: GestaoOsAssetHistory;
  currentId?: string | null;
  onOpenWorkOrder?: (id: string) => void;
}) {
  const mtbf = formatMtbf(history.mtbfHours);
  const lastPrevAt = history.lastPreventive
    ? history.lastPreventive.completedAt ?? history.lastPreventive.openedAt
    : null;
  const mixTotal = history.correctiveCount + history.preventiveCount;
  const corrPct = mixTotal > 0 ? (history.correctiveCount / mixTotal) * 100 : 0;
  const prevPct = mixTotal > 0 ? (history.preventiveCount / mixTotal) * 100 : 0;
  const recent = (history.recent || []).slice(0, 4);
  const subtitle = [history.asset.name, history.asset.code, history.asset.category]
    .filter(Boolean)
    .join(' · ');
  const warranty = warrantyState(history.asset.warrantyEndsAt);
  const warrantyLabel = history.asset.warrantyEndsAt
    ? new Date(history.asset.warrantyEndsAt).toLocaleDateString('pt-BR')
    : null;

  return (
    <Card className={cadastroListClasses.card}>
      <CardHeader className={cadastroListClasses.cardHeader}>
        <div className={cadastroListClasses.cardHeaderRow}>
          <div className={cadastroListClasses.cardHeaderIconRow}>
            <div className="rounded-lg bg-red-100 p-2 dark:bg-red-900/30 sm:p-3">
              <Activity className="h-5 w-5 text-red-600 dark:text-red-400 sm:h-6 sm:w-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Histórico do ativo
              </h3>
              <p className="truncate text-sm text-gray-600 dark:text-gray-400">{subtitle}</p>
              {warranty && warrantyLabel ? (
                <p
                  className={`mt-0.5 text-xs font-medium ${
                    warranty === 'expired'
                      ? 'text-rose-700 dark:text-rose-300'
                      : warranty === 'expiring'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  Garantia {warranty === 'expired' ? 'vencida em' : 'até'} {warrantyLabel}
                </p>
              ) : null}
            </div>
          </div>
          {history.openCount > 0 ? (
            <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              {history.openCount} aberta{history.openCount === 1 ? '' : 's'}
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              Sem OS aberta
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className={cadastroListClasses.cardContent}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FilterStatCard
            label="MTBF"
            count={mtbf.value}
            subtitle={mtbf.hint}
            icon={Timer}
            iconBg="bg-sky-100 dark:bg-sky-900/30"
            iconColor="text-sky-600 dark:text-sky-400"
            size="sm"
          />
          <FilterStatCard
            label="Últ. preventiva"
            count={lastPrevAt ? formatHistoryDate(lastPrevAt) : 'Nunca'}
            subtitle={
              lastPrevAt ? formatHistoryAgo(lastPrevAt) ?? undefined : 'Nenhuma preventiva neste ativo'
            }
            icon={CalendarCheck}
            iconBg="bg-emerald-100 dark:bg-emerald-900/30"
            iconColor="text-emerald-600 dark:text-emerald-400"
            size="sm"
          />
          <FilterStatCard
            label="Total de OS"
            count={history.totalOrders}
            subtitle={
              history.openCount > 0
                ? `${history.openCount} em andamento`
                : 'Nenhuma em andamento'
            }
            icon={ClipboardList}
            iconBg="bg-red-100 dark:bg-red-900/30"
            iconColor="text-red-600 dark:text-red-400"
            size="sm"
          />
          <FilterStatCard
            label="Corretivas / prev."
            count={`${history.correctiveCount} / ${history.preventiveCount}`}
            subtitle={mixTotal === 0 ? 'Ainda sem mix' : `${Math.round(corrPct)}% corretivas`}
            icon={Wrench}
            iconBg="bg-orange-100 dark:bg-orange-900/30"
            iconColor="text-orange-600 dark:text-orange-400"
            size="sm"
          />
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-gray-500 dark:text-gray-400">
            <span>Mix de manutenção</span>
            <span>
              {history.correctiveCount} corret. · {history.preventiveCount} prev.
            </span>
          </div>
          <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
            {mixTotal === 0 ? (
              <span className="h-full w-full bg-gray-200 dark:bg-gray-600" />
            ) : (
              <>
                {corrPct > 0 ? (
                  <span
                    className="h-full bg-red-500/80 dark:bg-red-400/80"
                    style={{ width: `${corrPct}%` }}
                  />
                ) : null}
                {prevPct > 0 ? (
                  <span
                    className="h-full bg-emerald-500/80 dark:bg-emerald-400/70"
                    style={{ width: `${prevPct}%` }}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>

        {recent.length > 0 ? (
          <ul className="mt-4 divide-y divide-gray-200 dark:divide-gray-700">
            {recent.map((row) => {
              const current = row.id === currentId;
              const typeLabel = row.maintenanceType
                ? MAINTENANCE_TYPE_LABELS[row.maintenanceType]
                : null;
              const content = (
                <>
                  <span className="min-w-0 truncate font-medium text-gray-800 dark:text-gray-100">
                    {formatGestaoOsLabel(row)}
                    {typeLabel ? (
                      <span className="font-normal text-gray-500 dark:text-gray-400">
                        {' '}
                        · {typeLabel}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-gray-500 dark:text-gray-400">
                    <span>{STATUS_LABELS[row.status]}</span>
                    <span className="tabular-nums text-gray-400 dark:text-gray-500">
                      {formatHistoryDate(row.openedAt)}
                    </span>
                  </span>
                </>
              );
              if (!onOpenWorkOrder || current) {
                return (
                  <li
                    key={row.id}
                    className={`flex items-center justify-between gap-3 py-2.5 text-xs ${
                      current ? 'rounded-md bg-red-50/70 px-2 dark:bg-red-950/20' : ''
                    }`}
                  >
                    {content}
                  </li>
                );
              }
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => onOpenWorkOrder(row.id)}
                    className="-mx-1 flex w-[calc(100%+0.5rem)] items-center justify-between gap-3 rounded-md px-1 py-2.5 text-left text-xs transition-colors hover:bg-gray-50 dark:hover:bg-gray-800/70"
                  >
                    {content}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function GestaoOsSignaturesBlock({
  requesterUrl,
  technicianUrl
}: {
  requesterUrl?: string | null;
  technicianUrl?: string | null;
}) {
  if (!requesterUrl && !technicianUrl) return null;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {requesterUrl ? (
        <div>
          <p className="mb-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">Solicitante</p>
          <img
            src={resolveApiMediaUrl(requesterUrl) ?? undefined}
            alt="Assinatura do solicitante"
            className="max-h-28 rounded-lg border border-gray-200 bg-white object-contain dark:border-gray-700"
          />
        </div>
      ) : null}
      {technicianUrl ? (
        <div>
          <p className="mb-1.5 text-xs font-medium text-gray-500 dark:text-gray-400">Técnico</p>
          <img
            src={resolveApiMediaUrl(technicianUrl) ?? undefined}
            alt="Assinatura do técnico"
            className="max-h-28 rounded-lg border border-gray-200 bg-white object-contain dark:border-gray-700"
          />
        </div>
      ) : null}
    </div>
  );
}

export function GestaoOsDetailModalChrome({
  title,
  tabs,
  activeTab,
  onTabChange,
  onClose,
  fillBody = false,
  children
}: {
  title: React.ReactNode;
  tabs: Array<{ id: string; label: string }>;
  activeTab: string;
  onTabChange: (id: string) => void;
  onClose: () => void;
  fillBody?: boolean;
  children: React.ReactNode;
}) {
  const requestCloseFromModal = useModalRequestClose();
  const handleClose = requestCloseFromModal ?? onClose;

  return (
    <div
      className={
        fillBody
          ? 'flex h-full min-h-0 flex-1 flex-col overflow-hidden'
          : 'flex min-h-0 flex-col overflow-hidden'
      }
    >
      <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-4 pb-2">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold text-gray-900 dark:text-gray-100">
            {title}
          </h2>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-700"
          aria-label="Fechar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div
        className="shrink-0 border-b border-gray-200 px-5 dark:border-gray-700"
        role="tablist"
        aria-label="Seções do chamado"
      >
        <div className="table-scroll -mb-px flex gap-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <AppModalTabButton
                key={tab.id}
                active={active}
                onClick={() => onTabChange(tab.id)}
                className="shrink-0 px-3 py-2.5 text-sm"
              >
                {tab.label}
              </AppModalTabButton>
            );
          })}
        </div>
      </div>

      <div
        className={
          fillBody
            ? 'flex min-h-0 flex-1 flex-col overflow-hidden px-5 pt-4 pb-4'
            : 'min-h-0 flex-1 overflow-y-auto px-5 py-4'
        }
      >
        {children}
      </div>
    </div>
  );
}

export function GestaoOsRecurrenceBanner({
  count,
  predicted
}: {
  count?: number | null;
  predicted?: boolean;
}) {
  const n = Number(count) || 0;
  if (n < 3) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-100">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        <span className="font-semibold">
          {predicted ? `Esta será a ${n}ª OS` : `${n}ª OS`} neste ativo em 90 dias.
        </span>{' '}
        Recorrência alta — vale checar causa raiz e o histórico.
      </p>
    </div>
  );
}

export function GestaoOsChamadoResumo({
  detail,
  formatDateTime,
  showRequester = true
}: {
  detail: GestaoOsWorkOrder;
  formatDateTime: (value: string | null | undefined) => string;
  showRequester?: boolean;
}) {
  const slaState = gestaoOsSlaState(detail);

  const infoRows: Array<{ label: string; value: React.ReactNode; stacked?: boolean }> = [
    { label: 'Chamado', value: `#${detail.displayNumber}` },
    {
      label: 'Status',
      value: (
        <span className={gestaoOsStatusBadgeClass(detail.status)}>
          {STATUS_LABELS[detail.status]}
        </span>
      )
    },
    {
      label: 'Prioridade',
      value: (
        <span className={PRIORITY_TEXT_CLS[detail.priority]}>
          {PRIORITY_LABELS[detail.priority]}
        </span>
      )
    },
    { label: 'Categoria', value: detail.category || '—' },
    { label: 'Unidade responsável', value: detail.responsibleUnit || '—' }
  ];

  if (detail.origin && detail.origin !== 'REQUEST') {
    infoRows.push({
      label: 'Canal',
      value:
        detail.origin === 'SAC' && detail.sacKind
          ? `${ORIGIN_LABELS[detail.origin]} · ${SAC_KIND_LABELS[detail.sacKind]}`
          : ORIGIN_LABELS[detail.origin]
    });
  }

  if (detail.maintenanceType) {
    infoRows.push({
      label: 'Tipo',
      value: MAINTENANCE_TYPE_LABELS[detail.maintenanceType]
    });
  }

  if (showRequester) {
    infoRows.push({
      label: 'Solicitante',
      value: detail.requester?.name || '—'
    });
  }

  infoRows.push(
    { label: 'Abertura', value: formatDateTime(detail.openedAt) },
    {
      label: 'Responsável',
      value: detail.assignee?.name || (
        <span className="text-gray-500 dark:text-gray-400">Não atribuído</span>
      )
    }
  );

  if (detail.teamUserIds && detail.teamUserIds.length > 1) {
    infoRows.push({
      label: 'Equipe',
      value: `${detail.teamUserIds.length} profissionais alocados`
    });
  }

  if (detail.fiscalRating) {
    infoRows.push({
      label: 'Ateste do fiscal',
      value: `Nota ${detail.fiscalRating}${detail.fiscalRatingComment ? ` · ${detail.fiscalRatingComment}` : ''}`
    });
  }

  if (detail.dueAt || slaState || detail.slaHoursApplied != null) {
    infoRows.push({
      label: 'Prazo (SLA)',
      value: (
        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
          {detail.dueAt ? <span>{formatDateTime(detail.dueAt)}</span> : null}
          {slaState ? (
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${GESTAO_OS_SLA_BADGE[slaState]}`}
            >
              {GESTAO_OS_SLA_LABEL[slaState]}
            </span>
          ) : null}
          {detail.slaHoursApplied != null ? (
            <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300">
              SLA {detail.slaHoursApplied}h
            </span>
          ) : null}
        </span>
      )
    });
  }

  const executionMs = liveGestaoOsExecutionMs(detail);
  if (executionMs > 0 || detail.startedAt) {
    infoRows.push({
      label: 'Tempo de execução',
      value: (
        <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
          <span>{formatGestaoOsDuration(executionMs)}</span>
          {detail.startedAt ? (
            <span className="text-xs text-gray-500 dark:text-gray-400">
              início {formatDateTime(detail.startedAt)}
            </span>
          ) : null}
        </span>
      )
    });
  }

  if (detail.relatedWorkOrderId) {
    infoRows.push({
      label: 'OS relacionada',
      value: (
        <span className="font-mono text-xs text-gray-700 dark:text-gray-300">
          {detail.relatedWorkOrderId}
        </span>
      )
    });
  }

  if (detail.parts && detail.parts.length > 0) {
    infoRows.push({
      label: 'Peças',
      value: `${detail.parts.length} item(ns) · ${(
        detail.partsTotalCost ?? 0
      ).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
    });
  }

  if (detail.description?.trim()) {
    infoRows.push({
      label: 'Descrição',
      value: (
        <span className="whitespace-pre-wrap leading-relaxed">{detail.description}</span>
      ),
      stacked: true
    });
  }

  return (
    <div className="space-y-4 text-sm">
      <GestaoOsRecurrenceBanner count={detail.recurrence90dCount} />
      <div className="overflow-hidden">
        <div className="border-b border-gray-200 pb-4 pt-1 dark:border-gray-700">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400">Local / Ativo</p>
          <p className="mt-1 break-words text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-50">
            {detail.locationLabel || '—'}
          </p>
        </div>
        <GestaoOsInfoList rows={infoRows} />
      </div>
    </div>
  );
}
