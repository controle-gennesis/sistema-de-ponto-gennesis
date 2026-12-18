'use client';

import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { FileSearch, FileText, Trash2, Upload } from 'lucide-react';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';
import { AppUnderlineTabButton, AppUnderlineTabList } from '@/components/ui/AppTabButton';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { GestaoOsFileViewerModal, canViewFile } from '@/components/gestao-os/GestaoOsFileViewer';
import { GestaoOsAssinaturasButton, signatureKey, useSignatureCounts } from '@/components/gestao-os/GestaoOsAssinaturas';
import { GestaoOsQuantitativosButton, canExtractQuantities } from '@/components/gestao-os/GestaoOsQuantitativos';
import { GestaoOsFileAccessButton, RestrictedBadge, useGestaoOsFileAccess } from '@/components/gestao-os/GestaoOsFileAccess';
import {
  DOCUMENT_KIND_LABELS,
  STATUS_LABELS,
  type GestaoOsDocument,
  type GestaoOsDocumentKind
} from '@/app/ponto/sistema-gestao-os/gestaoOsTypes';

/** Ficha do imóvel (req 08): dados, histórico (alterações + OS) e documentos. */

type Ficha = {
  building: {
    id: string;
    name: string;
    code: string | null;
    isActive: boolean;
    company: { id: string; name: string } | null;
    branch: { id: string; name: string } | null;
    costCenter: { id: string; code: string; name: string } | null;
    propertyTypeLabel: string | null;
    areaM2: number | null;
    postalCode: string | null;
    street: string | null;
    streetNumber: string | null;
    complement: string | null;
    district: string | null;
    city: string | null;
    state: string | null;
    address: string | null;
    latitude: number | null;
    longitude: number | null;
    responsibleName: string | null;
    phone: string | null;
    email: string | null;
    people: { responsible: string | null; preposto: string | null; manager: string | null; fiscal: string | null };
    createdAt: string;
    updatedAt: string;
  };
  structure: { sectors: number; places: number; assets: number };
  totals: { workOrders: number; open: number; approvedBudgetTotal: number };
  changes: Array<{
    id: string;
    at: string;
    kind: string;
    byName: string | null;
    entries: Array<{ field: string; label: string; from: string | null; to: string | null }>;
  }>;
  workOrders: Array<{
    id: string;
    number: number;
    isOs: boolean;
    status: string;
    category: string;
    description: string;
    location: string | null;
    openedAt: string;
    approvedBudgetTotal: number | null;
  }>;
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const d = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');

/** Linha de documento do imóvel: cadeado de acesso e "Documento restrito" para quem não pode abrir. */
function FichaDocRow({ doc, canEdit, onRemove, signCount }: { doc: GestaoOsDocument; canEdit: boolean; onRemove: () => void; signCount?: number }) {
  const access = useGestaoOsFileAccess(doc.fileUrl);
  const [viewing, setViewing] = useState(false);
  const blocked = access.restricted && !access.canOpen;
  const info = (
    <>
      <FileText className="h-4 w-4 shrink-0 text-gray-400" />
      <span className="truncate">{doc.title}</span>
      <span className="shrink-0 text-xs text-gray-500">
        {DOCUMENT_KIND_LABELS[doc.kind]}
        {doc.createdAt ? ` · ${d(doc.createdAt)}` : ''}
        {doc.uploadedBy?.name ? ` · ${doc.uploadedBy.name}` : ''}
      </span>
    </>
  );
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      {blocked ? (
        <span className="flex min-w-0 items-center gap-2 text-sm text-gray-900 dark:text-gray-100">{info}</span>
      ) : (
        <a
          href={resolveApiMediaUrl(doc.fileUrl)}
          target="_blank"
          rel="noreferrer"
          className="flex min-w-0 items-center gap-2 text-sm text-gray-900 hover:underline dark:text-gray-100"
        >
          {info}
        </a>
      )}
      <div className="flex shrink-0 items-center gap-1">
        {blocked ? <RestrictedBadge /> : null}
        {!blocked && canViewFile(doc.title, doc.fileUrl) ? (
          <button
            type="button"
            title="Visualizar no sistema"
            onClick={() => setViewing(true)}
            className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-700"
          >
            <FileSearch className="h-4 w-4" />
          </button>
        ) : null}
        {viewing ? (
          <GestaoOsFileViewerModal url={doc.fileUrl} name={doc.title} onClose={() => setViewing(false)} />
        ) : null}
        <GestaoOsFileAccessButton url={doc.fileUrl} status={access} />
        {!blocked && canExtractQuantities(null, doc.fileUrl) ? <GestaoOsQuantitativosButton url={doc.fileUrl} name={doc.title} /> : null}
        {!blocked ? (
          <GestaoOsAssinaturasButton url={doc.fileUrl} name={doc.title} documentId={doc.id} canNewVersion={canEdit} count={signCount} />
        ) : null}
        {canEdit ? (
          <button
            type="button"
            title="Remover"
            onClick={() => {
              if (window.confirm('Remover este documento?')) onRemove();
            }}
            className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-700"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </li>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="mb-0.5 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p className="text-sm text-gray-900 dark:text-gray-100">{value || '—'}</p>
    </div>
  );
}

type TabId = 'dados' | 'historico' | 'documentos';

export function GestaoOsBuildingFichaModal({
  buildingId,
  canEdit,
  onClose
}: {
  buildingId: string;
  canEdit: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<TabId>('dados');
  const fileRef = useRef<HTMLInputElement>(null);
  const [docKind, setDocKind] = useState<GestaoOsDocumentKind>('OTHER');

  const { data, isLoading } = useQuery({
    queryKey: ['gestao-os-building-ficha', buildingId],
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: Ficha }>(`/gestao-os/cadastros/buildings/${buildingId}/ficha`);
      return res.data.data;
    }
  });

  const docsKey = ['gestao-os-building-docs', buildingId];
  const { data: docs = [] } = useQuery({
    queryKey: docsKey,
    queryFn: async () => {
      const res = await api.get<{ success: boolean; data: GestaoOsDocument[] }>('/gestao-os/documents', {
        params: { buildingId }
      });
      return res.data?.data ?? [];
    }
  });

  const signCounts = useSignatureCounts(docs.map((x) => x.fileUrl));

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      const up = await api.post('/gestao-os/upload-attachment', form, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const f = up.data?.data;
      if (!f?.url) throw new Error('Falha no envio do arquivo');
      await api.post('/gestao-os/documents', {
        title: file.name.replace(/\.[^.]+$/, ''),
        fileUrl: f.url,
        fileName: f.name ?? file.name,
        mimeType: f.mimeType ?? file.type,
        kind: docKind,
        buildingId
      });
    },
    onSuccess: () => {
      toast.success('Documento anexado ao imóvel.');
      void qc.invalidateQueries({ queryKey: docsKey });
    },
    onError: (e: unknown) => {
      const msg = (e as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message;
      toast.error(msg || (e as Error)?.message || 'Não foi possível anexar o documento.');
    }
  });

  const remove = useMutation({
    mutationFn: async (id: string) => api.delete(`/gestao-os/documents/${id}`),
    onSuccess: () => {
      toast.success('Documento removido.');
      void qc.invalidateQueries({ queryKey: docsKey });
    },
    onError: () => toast.error('Não foi possível remover o documento.')
  });

  const b = data?.building;
  const address = b
    ? [
        [b.street, b.streetNumber].filter(Boolean).join(', '),
        b.complement,
        b.district,
        [b.city, b.state].filter(Boolean).join(' - '),
        b.postalCode ? `CEP ${b.postalCode}` : ''
      ]
        .filter(Boolean)
        .join(' · ') || b.address
    : null;

  return (
    <Modal isOpen onClose={onClose} title={b ? `Ficha do imóvel — ${b.name}` : 'Ficha do imóvel'} size="2xl">
      {isLoading || !data || !b ? (
        <p className="p-6 text-sm text-gray-500">Carregando…</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-700/40">
              <p className="text-xl font-semibold text-gray-900 dark:text-gray-100">{data.totals.workOrders}</p>
              <p className="text-xs text-gray-500">chamados/OS</p>
            </div>
            <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-700/40">
              <p className="text-xl font-semibold text-gray-900 dark:text-gray-100">{data.totals.open}</p>
              <p className="text-xs text-gray-500">em aberto</p>
            </div>
            <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-700/40">
              <p className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                {brl(data.totals.approvedBudgetTotal)}
              </p>
              <p className="text-xs text-gray-500">orçamentos aprovados</p>
            </div>
          </div>

          <AppUnderlineTabList>
            {(
              [
                ['dados', 'Dados'],
                ['historico', 'Histórico'],
                ['documentos', `Documentos (${docs.length})`]
              ] as Array<[TabId, string]>
            ).map(([id, label]) => (
              <AppUnderlineTabButton key={id} active={tab === id} onClick={() => setTab(id)}>
                {label}
              </AppUnderlineTabButton>
            ))}
          </AppUnderlineTabList>

          {tab === 'dados' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Nome" value={b.name} />
              <Field label="Código" value={b.code} />
              <Field label="Situação" value={b.isActive ? 'Ativo' : 'Inativo'} />
              <Field label="Tipo do imóvel" value={b.propertyTypeLabel} />
              <Field label="Área construída" value={b.areaM2 != null ? `${b.areaM2.toLocaleString('pt-BR')} m²` : null} />
              <Field
                label="Unidade organizacional"
                value={b.costCenter ? `${b.costCenter.code} - ${b.costCenter.name}` : null}
              />
              <div className="sm:col-span-2">
                <Field label="Endereço" value={address} />
              </div>
              <Field
                label="Coordenadas"
                value={b.latitude != null && b.longitude != null ? `${b.latitude}, ${b.longitude}` : null}
              />
              <Field label="Filial" value={b.branch?.name} />
              <Field label="Responsável" value={b.people.responsible} />
              <Field label="Preposto" value={b.people.preposto} />
              <Field label="Gestor" value={b.people.manager} />
              <Field label="Fiscal" value={b.people.fiscal} />
              <Field label="Contato" value={[b.responsibleName, b.phone, b.email].filter(Boolean).join(' · ')} />
              <Field
                label="Estrutura"
                value={`${data.structure.sectors} andar(es) · ${data.structure.places} local(is) · ${data.structure.assets} ativo(s)`}
              />
              <Field label="Cadastrado em" value={d(b.createdAt)} />
            </div>
          ) : null}

          {tab === 'historico' ? (
            <div className="space-y-6">
              <section>
                <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Alterações no cadastro
                </h3>
                {data.changes.length === 0 ? (
                  <p className="text-sm text-gray-500">Nenhuma alteração registrada ainda.</p>
                ) : (
                  <ul className="space-y-3">
                    {data.changes.map((c) => (
                      <li key={c.id} className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                        <p className="text-xs text-gray-500">
                          {dt(c.at)} · {c.byName || 'Usuário'} · {c.kind === 'CREATE' ? 'Cadastro' : 'Alteração'}
                        </p>
                        <ul className="mt-1 space-y-0.5 text-sm text-gray-800 dark:text-gray-200">
                          {c.entries.map((e, i) => (
                            <li key={i}>
                              <span className="font-medium">{e.label}:</span>{' '}
                              {c.kind === 'CREATE' ? (
                                e.to
                              ) : (
                                <>
                                  <span className="text-gray-500 line-through">{e.from ?? '—'}</span> → {e.to ?? '—'}
                                </>
                              )}
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section>
                <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
                  Chamados e OS deste imóvel
                </h3>
                {data.workOrders.length === 0 ? (
                  <p className="text-sm text-gray-500">Nenhum chamado ou OS neste imóvel.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="text-xs uppercase text-gray-500">
                        <tr>
                          <th className="py-1 pr-3">Nº</th>
                          <th className="py-1 pr-3">Data</th>
                          <th className="py-1 pr-3">Serviço</th>
                          <th className="py-1 pr-3">Situação</th>
                          <th className="py-1 text-right">Orçamento aprovado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.workOrders.map((o) => (
                          <tr key={o.id} className="border-t border-gray-100 dark:border-gray-700">
                            <td className="py-1.5 pr-3">{o.isOs ? `OS ${o.number}` : `Chamado ${o.number}`}</td>
                            <td className="py-1.5 pr-3">{d(o.openedAt)}</td>
                            <td className="max-w-[220px] truncate py-1.5 pr-3" title={o.description}>
                              {o.category}
                            </td>
                            <td className="py-1.5 pr-3">
                              {STATUS_LABELS[o.status as keyof typeof STATUS_LABELS] ?? o.status}
                            </td>
                            <td className="py-1.5 text-right">
                              {o.approvedBudgetTotal != null ? brl(o.approvedBudgetTotal) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          ) : null}

          {tab === 'documentos' ? (
            <div className="space-y-3">
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={docKind}
                    onChange={(e) => setDocKind(e.target.value as GestaoOsDocumentKind)}
                    className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800"
                  >
                    {Object.entries(DOCUMENT_KIND_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <input
                    ref={fileRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) upload.mutate(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={upload.isPending}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    <Upload className="h-4 w-4" />
                    {upload.isPending ? 'Enviando…' : 'Anexar documento'}
                  </button>
                </div>
              ) : null}
              {docs.length === 0 ? (
                <p className="text-sm text-gray-500">Nenhum documento anexado a este imóvel.</p>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                  {docs.map((doc) => (
                    <FichaDocRow key={doc.id} doc={doc} canEdit={canEdit} onRemove={() => remove.mutate(doc.id)} signCount={signCounts[signatureKey(doc.fileUrl)]} />
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
