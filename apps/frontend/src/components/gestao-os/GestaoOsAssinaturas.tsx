'use client';

import React, { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FilePlus2, PenLine, ShieldAlert } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { Modal } from '@/components/ui/Modal';

/**
 * Assinatura eletrônica de documentos (POC 2.10, req 35).
 * Botão (com selo de quantas assinaturas o arquivo tem) que abre a janela para assinar, ver quem assinou e
 * conferir se cada assinatura ainda vale para a versão atual. Documentos de imóvel aceitam "nova versão".
 */

type Signature = {
  id: string;
  purpose: string;
  purposeLabel: string;
  comment: string | null;
  signerName: string;
  signerPosition: string | null;
  signedAt: string;
  documentVersion: number | null;
  sha256: string;
  status: 'VALIDA' | 'INVALIDADA_VERSAO' | 'INVALIDADA_ALTERADO' | 'ARQUIVO_INDISPONIVEL';
  reason: string;
};
type Detail = {
  url: string;
  documentId: string | null;
  title: string | null;
  currentVersion: number | null;
  currentSha256: string | null;
  versions: { version: number; fileName: string | null; createdAt: string; createdByName: string | null; note: string | null; current: boolean }[];
  purposes: { value: string; label: string }[];
  signatures: Signature[];
  validCount: number;
};

const inputClass =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'medium' });
const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message || (e as Error)?.message || fallback;

function StatusBadge({ s }: { s: Signature['status'] }) {
  if (s === 'VALIDA')
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-200">
        <CheckCircle2 className="h-3.5 w-3.5" /> Válida
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-900/40 dark:text-red-200">
      <ShieldAlert className="h-3.5 w-3.5" /> {s === 'ARQUIVO_INDISPONIVEL' ? 'Não conferida' : 'Invalidada'}
    </span>
  );
}

function AssinaturasModal({
  url,
  name,
  documentId,
  canNewVersion,
  onClose
}: {
  url: string;
  name: string;
  documentId?: string | null;
  canNewVersion?: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const queryKey = ['gestao-os-assinaturas', documentId ?? url];
  const [purpose, setPurpose] = useState('');
  const [comment, setComment] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const { data, isLoading, error } = useQuery({
    queryKey,
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: async () =>
      (await api.get<{ data: Detail }>('/gestao-os/assinaturas', { params: documentId ? { documentId } : { url } })).data.data
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey });
    void qc.invalidateQueries({ queryKey: ['gestao-os-assinaturas-resumo'] });
    void qc.invalidateQueries({ queryKey: ['gestao-os-building-docs'] });
  };

  const sign = useMutation({
    mutationFn: async () =>
      api.post('/gestao-os/assinaturas', { url, documentId: documentId ?? undefined, purpose, comment, password }),
    onSuccess: () => {
      toast.success('Documento assinado.');
      setPassword('');
      setComment('');
      refresh();
    },
    onError: (e) => {
      setPassword('');
      toast.error(errMsg(e, 'Não foi possível assinar.'));
    }
  });

  const newVersion = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      const up = await api.post('/gestao-os/upload-attachment', form, { headers: { 'Content-Type': 'multipart/form-data' } });
      const f = up.data?.data;
      if (!f?.url) throw new Error('Falha no envio do arquivo');
      await api.post(`/gestao-os/assinaturas/documentos/${documentId}/versoes`, {
        fileUrl: f.url,
        fileName: f.name ?? file.name,
        mimeType: f.mimeType ?? file.type,
        note
      });
    },
    onSuccess: () => {
      toast.success('Nova versão enviada. As assinaturas anteriores ficaram invalidadas.');
      setNote('');
      if (fileRef.current) fileRef.current.value = '';
      refresh();
    },
    onError: (e) => toast.error(errMsg(e, 'Não foi possível enviar a nova versão.'))
  });

  return (
    <Modal isOpen onClose={onClose} title={`Assinaturas · ${name}`} size="xl">
      {isLoading ? (
        <p className="py-6 text-sm text-gray-500">Conferindo o arquivo...</p>
      ) : error || !data ? (
        <p className="py-6 text-sm text-red-600">{errMsg(error, 'Não foi possível carregar as assinaturas.')}</p>
      ) : (
        <div className="space-y-5" data-assinaturas>
          <section className="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-700">
            <p className="font-semibold text-gray-900 dark:text-gray-100">
              {data.currentVersion ? `Versão atual: ${data.currentVersion}` : 'Arquivo'}
              {data.validCount > 0 ? (
                <span className="ml-2 text-green-700 dark:text-green-300" data-sign-resumo>
                  · {data.validCount} assinatura(s) válida(s) para esta versão
                </span>
              ) : (
                <span className="ml-2 text-amber-700 dark:text-amber-300" data-sign-resumo>
                  · sem assinatura válida para esta versão
                </span>
              )}
            </p>
            <p className="mt-1 break-all text-xs text-gray-500">
              Impressão digital do arquivo (SHA-256): <code data-sign-hash>{data.currentSha256 ?? 'indisponível'}</code>
            </p>
          </section>

          <section>
            <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Quem assinou</h4>
            {data.signatures.length === 0 ? (
              <p className="text-sm text-gray-600 dark:text-gray-400">Ninguém assinou ainda.</p>
            ) : (
              <ul className="space-y-2">
                {data.signatures.map((s) => (
                  <li key={s.id} className="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-700" data-assinatura data-status={s.status}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-gray-900 dark:text-gray-100">
                        {s.purposeLabel}
                        {s.documentVersion ? <span className="ml-2 font-normal text-gray-500">versão {s.documentVersion}</span> : null}
                      </p>
                      <StatusBadge s={s.status} />
                    </div>
                    <p className="mt-1 text-gray-700 dark:text-gray-200">
                      {s.signerName}
                      {s.signerPosition ? ` (${s.signerPosition})` : ''} · {when(s.signedAt)}
                    </p>
                    {s.comment ? <p className="mt-1 text-gray-600 dark:text-gray-300">“{s.comment}”</p> : null}
                    <p className="mt-1 text-xs text-gray-500">{s.reason}</p>
                    <p className="mt-1 break-all text-[11px] text-gray-400">SHA-256 na hora da assinatura: {s.sha256}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
            <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-gray-900 dark:text-gray-100">
              <PenLine className="h-4 w-4" /> Assinar esta versão
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Finalidade</span>
                <select className={inputClass} aria-label="Finalidade da assinatura" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
                  <option value="">Escolha…</option>
                  {data.purposes.map((p) => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Sua senha de acesso</span>
                <input
                  type="password"
                  name="assinatura-confirmacao"
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  className={inputClass}
                  aria-label="Senha para assinar"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Observação (opcional)</span>
                <input className={inputClass} name="assinatura-observacao" autoComplete="off" aria-label="Observação da assinatura" maxLength={300} value={comment} onChange={(e) => setComment(e.target.value)} />
              </label>
            </div>
            <p className="mt-2 text-xs text-gray-500">
              Ao assinar, o sistema registra seu nome, a data e a hora, a finalidade e a impressão digital do arquivo. Se o arquivo mudar
              depois, esta assinatura deixa de valer.
            </p>
            <button
              type="button"
              disabled={!purpose || !password || sign.isPending}
              onClick={() => sign.mutate()}
              className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {sign.isPending ? 'Assinando...' : 'Assinar documento'}
            </button>
          </section>

          {data.documentId ? (
            <section className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">Versões do documento</h4>
              {data.versions.length === 0 ? (
                <p className="text-sm text-gray-600 dark:text-gray-400">Só existe a versão original.</p>
              ) : (
                <ul className="mb-3 space-y-1 text-sm text-gray-700 dark:text-gray-200">
                  {data.versions.map((v) => (
                    <li key={v.version}>
                      <b>Versão {v.version}</b>
                      {v.current ? ' (atual)' : ''} · {when(v.createdAt)}
                      {v.createdByName ? ` · ${v.createdByName}` : ''}
                      {v.note ? ` · ${v.note}` : ''}
                    </li>
                  ))}
                </ul>
              )}
              {canNewVersion ? (
                <div className="space-y-2">
                  <input className={inputClass} aria-label="Motivo da nova versão" placeholder="O que mudou nesta versão (opcional)" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
                  <input ref={fileRef} type="file" className="hidden" aria-label="Arquivo da nova versão" onChange={(e) => { const f = e.target.files?.[0]; if (f) newVersion.mutate(f); }} />
                  <button
                    type="button"
                    disabled={newVersion.isPending}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                  >
                    <FilePlus2 className="h-4 w-4" /> {newVersion.isPending ? 'Enviando...' : 'Enviar nova versão'}
                  </button>
                  <p className="text-xs text-gray-500">A nova versão passa a ser a vigente. As assinaturas das versões anteriores ficam invalidadas.</p>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

/** Botão de assinatura de um arquivo. `count` é o selo com o número de assinaturas (opcional). */
export function GestaoOsAssinaturasButton({
  url,
  name,
  documentId,
  canNewVersion,
  count
}: {
  url: string;
  name: string;
  documentId?: string | null;
  canNewVersion?: boolean;
  count?: number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        title="Assinaturas eletrônicas"
        aria-label={`Assinaturas de ${name}`}
        onClick={() => setOpen(true)}
        className="relative rounded p-1.5 text-gray-500 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-700"
      >
        <PenLine className="h-5 w-5" />
        {count ? (
          <span className="absolute -right-0.5 -top-0.5 rounded-full bg-green-600 px-1 text-[10px] font-bold leading-4 text-white" data-sign-count>
            {count}
          </span>
        ) : null}
      </button>
      {open ? (
        <AssinaturasModal url={url} name={name} documentId={documentId} canNewVersion={canNewVersion} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

/** Mesmo caminho que o servidor usa para identificar o arquivo (sem endereço do site e sem parâmetros). */
export function signatureKey(url: string): string {
  const clean = (url || '').split(/[?#]/)[0];
  const i = clean.indexOf('/uploads/');
  return i >= 0 ? clean.slice(i) : clean;
}

/** Selos de assinatura de uma lista de arquivos (uma consulta só, sem ler os arquivos). */
export function useSignatureCounts(urls: string[]) {
  const key = [...new Set(urls.filter(Boolean).map(signatureKey))].sort();
  const { data } = useQuery({
    queryKey: ['gestao-os-assinaturas-resumo', key],
    enabled: key.length > 0,
    queryFn: async () => (await api.post<{ data: Record<string, number> }>('/gestao-os/assinaturas/resumo', { urls: key })).data.data
  });
  return data ?? {};
}
