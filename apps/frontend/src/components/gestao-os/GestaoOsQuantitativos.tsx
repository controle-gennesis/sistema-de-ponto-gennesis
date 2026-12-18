'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Link2, Ruler, Search, Trash2, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '@/lib/api';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';
import { Modal } from '@/components/ui/Modal';
import { extractDxf, dxfUnitOptions } from '@/lib/quantitativos/dxf';
import { extractIfc } from '@/lib/quantitativos/ifc';
import type { ExtractResult } from '@/lib/quantitativos/types';

/**
 * Quantitativos de projetos (POC 2.11, req 44).
 * Extrai do arquivo (IFC, DXF ou DWG) os elementos mensuráveis com unidade e quantidade, guarda o resultado
 * vinculado ao arquivo (hash), deixa o responsável ajustar, associar à base de preços e conferir, e só então
 * leva os itens ao orçamento de uma OS.
 */

type Item = {
  id: string;
  element: string;
  measure: string;
  unit: string;
  extractedQuantity: number;
  quantity: number;
  adjusted: boolean;
  note: string | null;
  included: boolean;
  referenceCode: string | null;
  referenceBase: string | null;
  referenceDesc: string | null;
  referenceUnit: string | null;
};
type Levantamento = {
  id: string;
  fileKind: string;
  fileSha256: string;
  fileChanged: boolean;
  fileUnavailable: boolean;
  status: 'PRELIMINAR' | 'CONFERIDO' | 'INCORPORADO';
  statusLabel: string;
  warnings: string[];
  details: string[];
  createdByName: string;
  createdAt: string;
  checkedByName: string | null;
  checkedAt: string | null;
  checkNote: string | null;
  budgetId: string | null;
  items: Item[];
};
type RefInfo = { base: string; code: string; description: string; unit: string | null; price: number };

const EXTS = ['ifc', 'dxf', 'dwg'];
export const canExtractQuantities = (name?: string | null, url?: string | null) => {
  const m = /\.([a-z0-9]+)(?:\?|$)/i.exec(url || '') ?? /\.([a-z0-9]+)(?:\?|$)/i.exec(name || '');
  return !!m && EXTS.includes(m[1].toLowerCase());
};

const inputClass =
  'rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const btn =
  'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const when = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short' });
const fmtQty = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } }; message?: string })?.response?.data?.message || (e as Error)?.message || fallback;

export function GestaoOsQuantitativosButton({ url, name }: { url: string; name: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        title="Quantitativos do projeto"
        aria-label={`Quantitativos de ${name}`}
        onClick={() => setOpen(true)}
        className="rounded p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
      >
        <Ruler className="h-5 w-5" />
      </button>
      {open ? <QuantitativosModal url={url} name={name} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function RefPicker({ onPick, onClose }: { onPick: (r: RefInfo) => void; onClose: () => void }) {
  const [base, setBase] = useState('SINAPI');
  const [q, setQ] = useState('');
  const { data = [], isFetching } = useQuery<RefInfo[]>({
    queryKey: ['quant-ref-search', base, q],
    enabled: q.trim().length >= 2,
    queryFn: async () => (await api.get('/gestao-os/referencias/search', { params: { base, uf: 'RN', q } })).data?.data ?? []
  });
  return (
    <div className="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-2 dark:border-gray-700 dark:bg-gray-900/40">
      <div className="flex flex-wrap items-center gap-2">
        <select className={inputClass} value={base} onChange={(e) => setBase(e.target.value)} aria-label="Base de preços">
          <option value="SINAPI">SINAPI</option>
          <option value="SBC">SBC</option>
        </select>
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2 top-2.5 h-4 w-4 text-gray-400" />
          <input
            className={`${inputClass} w-full pl-8`}
            placeholder="Buscar composição ou material (código ou texto)"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoFocus
            autoComplete="off"
          />
        </div>
        <button type="button" className="text-xs text-gray-500 underline" onClick={onClose}>
          Fechar
        </button>
      </div>
      {q.trim().length >= 2 ? (
        <ul className="mt-2 max-h-48 divide-y divide-gray-200 overflow-auto rounded border border-gray-200 bg-white text-xs dark:divide-gray-700 dark:border-gray-700 dark:bg-gray-800">
          {isFetching ? <li className="p-2 text-gray-500">Buscando…</li> : null}
          {!isFetching && !data.length ? <li className="p-2 text-gray-500">Nada encontrado nesta base.</li> : null}
          {data.map((r) => (
            <li key={`${r.base}-${r.code}`}>
              <button type="button" className="block w-full px-2 py-1.5 text-left hover:bg-red-50 dark:hover:bg-gray-700" onClick={() => onPick(r)}>
                <span className="font-semibold">{r.code}</span> · {r.description}
                <span className="ml-1 text-gray-500">
                  ({r.unit ?? '—'} · {money(r.price)})
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function QuantitativosModal({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const ext = (/\.([a-z0-9]+)(?:\?|$)/i.exec(url)?.[1] ?? '').toLowerCase();
  const key = ['quant', url];
  const { data = [], isLoading } = useQuery<Levantamento[]>({
    queryKey: key,
    queryFn: async () => (await api.get('/gestao-os/levantamentos', { params: { url } })).data?.data ?? []
  });
  const refresh = () => qc.invalidateQueries({ queryKey: key });

  const [draft, setDraft] = useState<ExtractResult | null>(null);
  const [dxfText, setDxfText] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');

  const extract = async () => {
    setExtracting(true);
    setExtractError('');
    setDraft(null);
    try {
      const res = await fetch(resolveApiMediaUrl(url) || '');
      if (res.status === 403) throw new Error('Documento restrito. Você não tem permissão para abrir este arquivo.');
      if (!res.ok) throw new Error('Não foi possível carregar o arquivo.');
      const buf = await res.arrayBuffer();
      if (ext === 'ifc') setDraft(await extractIfc(buf));
      else if (ext === 'dxf') {
        const text = new TextDecoder('utf-8').decode(buf);
        setDxfText(text);
        setDraft(extractDxf(text, 'DXF'));
      } else if (ext === 'dwg') {
        const { LibreDwg } = await import('@mlightcad/libredwg-web');
        const lib = await LibreDwg.create('/wasm');
        const dxf = lib.dwg_write_dxf(buf);
        if (!dxf) throw new Error('Não foi possível converter este DWG para ler as medidas.');
        const text = typeof dxf === 'string' ? dxf : new TextDecoder('utf-8').decode(dxf as unknown as Uint8Array);
        setDxfText(text);
        setDraft(extractDxf(text, 'DWG'));
      } else throw new Error('Formato não suportado. Use IFC, DXF ou DWG.');
    } catch (e) {
      setExtractError(errMsg(e, 'Não foi possível extrair os quantitativos deste arquivo.'));
    } finally {
      setExtracting(false);
    }
  };
  const [unitCode, setUnitCode] = useState('');
  const reExtractWithUnit = (code: string) => {
    setUnitCode(code);
    const opt = dxfUnitOptions().find((o) => String(o.code) === code);
    if (dxfText && opt) setDraft(extractDxf(dxfText, draft?.kind === 'DWG' ? 'DWG' : 'DXF', { factorToMeters: opt.factorToMeters }));
  };

  const save = useMutation({
    mutationFn: async () =>
      api.post('/gestao-os/levantamentos', {
        url,
        fileName: name,
        kind: draft!.kind,
        items: draft!.items,
        warnings: draft!.warnings,
        details: draft!.details
      }),
    onSuccess: () => {
      toast.success('Levantamento salvo como preliminar. Confira as linhas antes de usar.');
      setDraft(null);
      refresh();
    },
    onError: (e) => toast.error(errMsg(e, 'Falha ao salvar o levantamento'))
  });

  return (
    <Modal isOpen onClose={onClose} title={`Quantitativos · ${name}`} size="xl">
      <div className="space-y-5" data-quantitativos>
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Mede os elementos do projeto e mostra unidade e quantidade. O resultado é <strong>preliminar</strong> até um
          responsável conferir; só depois pode virar itens do orçamento.
        </p>

        {!draft ? (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={extract} disabled={extracting} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>
              <Ruler className="h-4 w-4" /> {extracting ? 'Lendo o projeto…' : data.length ? 'Extrair de novo' : 'Extrair quantitativos'}
            </button>
            {extractError ? <span className="text-sm text-red-600">{extractError}</span> : null}
          </div>
        ) : (
          <section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/30" data-draft>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4" /> Resultado da leitura do {draft.kind} (ainda não salvo)
            </h3>
            {draft.kind !== 'IFC' ? (
              <label className="flex flex-wrap items-center gap-2 text-sm">
                <span>Unidade do desenho:</span>
                <select
                  className={inputClass}
                  value={unitCode || (draft.drawingUnit ? String(draft.drawingUnit.code) : '')}
                  onChange={(e) => reExtractWithUnit(e.target.value)}
                >
                  {!draft.drawingUnit && !unitCode ? <option value="">Não informada (supõe metros)</option> : null}
                  {dxfUnitOptions().map((o) => (
                    <option key={o.code} value={o.code}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-gray-600 dark:text-gray-400">Se os valores parecerem pequenos ou grandes demais, troque a unidade.</span>
              </label>
            ) : null}
            <ResultTable items={draft.items} />
            <Notes warnings={draft.warnings} details={draft.details} />
            <div className="flex gap-2">
              <button type="button" onClick={() => save.mutate()} disabled={save.isPending || !draft.items.length} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>
                {save.isPending ? 'Salvando…' : 'Salvar como preliminar'}
              </button>
              <button type="button" onClick={() => setDraft(null)} className={`${btn} border border-gray-300 text-gray-700 dark:border-gray-600 dark:text-gray-200`}>
                Cancelar
              </button>
            </div>
          </section>
        )}

        {isLoading ? <p className="text-sm text-gray-500">Carregando levantamentos…</p> : null}
        {data.map((l, idx) => (
          <LevantamentoCard key={l.id} l={l} defaultOpen={idx === 0} onChanged={refresh} />
        ))}
        {!isLoading && !data.length && !draft ? (
          <p className="text-sm text-gray-500">Nenhum levantamento salvo para este arquivo ainda.</p>
        ) : null}
      </div>
    </Modal>
  );
}

function ResultTable({ items }: { items: { element: string; measure: string; unit: string; quantity: number; note: string; include: boolean }[] }) {
  if (!items.length) return <p className="text-sm text-gray-600">Nenhum elemento mensurável encontrado.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500 dark:bg-gray-900/40">
          <tr>
            <th className="px-3 py-2">Elemento</th>
            <th className="px-3 py-2 text-right">Quantidade</th>
            <th className="px-3 py-2">Un.</th>
            <th className="px-3 py-2">Como foi obtido</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i} className="border-t border-gray-100 dark:border-gray-700">
              <td className="px-3 py-1.5">{it.element}</td>
              <td className="px-3 py-1.5 text-right font-semibold">{fmtQty(it.quantity)}</td>
              <td className="px-3 py-1.5">{it.unit}</td>
              <td className="px-3 py-1.5 text-xs text-gray-500">{it.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Notes({ warnings, details }: { warnings: string[]; details: string[] }) {
  return (
    <div className="space-y-1 text-xs">
      {warnings.map((w, i) => (
        <p key={i} className="flex gap-1.5 text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
        </p>
      ))}
      {details.map((d, i) => (
        <p key={i} className="text-gray-500">
          {d}
        </p>
      ))}
    </div>
  );
}

const STATUS_STYLE: Record<Levantamento['status'], string> = {
  PRELIMINAR: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  CONFERIDO: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200',
  INCORPORADO: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200'
};

function LevantamentoCard({ l, defaultOpen, onChanged }: { l: Levantamento; defaultOpen: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const editable = l.status === 'PRELIMINAR';
  const [edits, setEdits] = useState<Record<string, { quantity?: string; included?: boolean }>>({});
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [osSearch, setOsSearch] = useState('');
  const [osId, setOsId] = useState('');
  const dirty = Object.keys(edits).length > 0;

  const put = useMutation({
    mutationFn: async (items: Array<Record<string, unknown>>) => api.put(`/gestao-os/levantamentos/${l.id}/itens`, { items }),
    onSuccess: () => {
      setEdits({});
      onChanged();
    },
    onError: (e) => toast.error(errMsg(e, 'Falha ao salvar'))
  });
  const act = useMutation({
    mutationFn: async (a: { path: string; body?: unknown; method?: 'post' | 'delete' }) =>
      a.method === 'delete' ? api.delete(`/gestao-os/levantamentos/${l.id}`) : api.post(`/gestao-os/levantamentos/${l.id}/${a.path}`, a.body ?? {}),
    onSuccess: (res, a) => {
      if (a.path === 'incorporar') {
        const n = res.data?.data?.budgetNumber;
        toast.success(n ? `Itens incluídos no orçamento nº ${n}.` : 'Itens incluídos no orçamento.');
      } else if (a.path === 'conferir') toast.success('Levantamento conferido.');
      onChanged();
    },
    onError: (e) => toast.error(errMsg(e, 'Não foi possível concluir'))
  });

  const saveEdits = () =>
    put.mutate(
      Object.entries(edits).map(([id, v]) => ({
        id,
        ...(v.quantity !== undefined ? { quantity: Number(v.quantity.replace(',', '.')) } : {}),
        ...(v.included !== undefined ? { included: v.included } : {})
      }))
    );
  const setEdit = (id: string, patch: { quantity?: string; included?: boolean }) =>
    setEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const { data: oses = [] } = useQuery<Array<{ id: string; displayNumber?: number | null; osNumber?: number | null; description?: string | null; status?: string }>>({
    queryKey: ['quant-os', osSearch],
    enabled: l.status === 'CONFERIDO' && osSearch.trim().length >= 1,
    queryFn: async () => (await api.get('/gestao-os', { params: { search: osSearch.trim(), limit: 8 } })).data?.data ?? []
  });

  const included = useMemo(() => l.items.filter((i) => i.included), [l.items]);
  const unlinked = included.filter((i) => !i.referenceCode).length;

  return (
    <section className="rounded-xl border border-gray-200 dark:border-gray-700" data-levantamento={l.status}>
      <button type="button" className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left" onClick={() => setOpen((o) => !o)}>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[l.status]}`}>{l.statusLabel}</span>
        <span className="text-sm font-medium">
          {l.fileKind} · {l.items.length} linha(s)
        </span>
        <span className="text-xs text-gray-500">
          {l.createdByName}, {when(l.createdAt)}
        </span>
        {l.fileChanged ? (
          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">Arquivo alterado depois da extração</span>
        ) : null}
      </button>
      {open ? (
        <div className="space-y-3 border-t border-gray-100 p-4 dark:border-gray-700">
          <p className="break-all text-xs text-gray-500">
            Origem: este arquivo, versão com SHA-256 <span className="font-mono">{l.fileSha256}</span>
          </p>
          {l.fileChanged ? (
            <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">
              O arquivo foi alterado depois desta extração. Este levantamento não vale mais para a versão atual; extraia de novo.
            </p>
          ) : null}
          {editable ? (
            <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              Resultado preliminar: exige conferência do responsável técnico antes de ir para o orçamento.
            </p>
          ) : null}
          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500 dark:bg-gray-900/40">
                <tr>
                  <th className="px-2 py-2">Usar</th>
                  <th className="px-2 py-2">Elemento</th>
                  <th className="px-2 py-2 text-right">Quantidade</th>
                  <th className="px-2 py-2">Un.</th>
                  <th className="px-2 py-2">Composição / material</th>
                </tr>
              </thead>
              <tbody>
                {l.items.map((it) => {
                  const e = edits[it.id] ?? {};
                  const inc = e.included ?? it.included;
                  return (
                    <React.Fragment key={it.id}>
                      <tr className={`border-t border-gray-100 align-top dark:border-gray-700 ${inc ? '' : 'opacity-50'}`}>
                        <td className="px-2 py-1.5">
                          <input type="checkbox" disabled={!editable} checked={inc} onChange={(ev) => setEdit(it.id, { included: ev.target.checked })} aria-label={`Usar ${it.element}`} />
                        </td>
                        <td className="px-2 py-1.5">
                          {it.element}
                          {it.note ? <p className="text-[11px] text-gray-500">{it.note}</p> : null}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          {editable ? (
                            <input
                              className={`${inputClass} w-28 text-right`}
                              inputMode="decimal"
                              value={e.quantity ?? String(it.quantity).replace('.', ',')}
                              onChange={(ev) => setEdit(it.id, { quantity: ev.target.value })}
                              aria-label={`Quantidade de ${it.element}`}
                            />
                          ) : (
                            <span className="font-semibold">{fmtQty(it.quantity)}</span>
                          )}
                          {it.adjusted ? <p className="text-[11px] text-amber-700">ajustado (extraído: {fmtQty(it.extractedQuantity)})</p> : null}
                        </td>
                        <td className="px-2 py-1.5">{it.unit}</td>
                        <td className="px-2 py-1.5">
                          {it.referenceCode ? (
                            <p className="text-xs">
                              <span className="font-semibold">
                                {it.referenceBase} {it.referenceCode}
                              </span>{' '}
                              {it.referenceDesc} <span className="text-gray-500">({it.referenceUnit ?? '—'})</span>
                            </p>
                          ) : (
                            <span className="text-xs text-gray-500">sem composição</span>
                          )}
                          {editable ? (
                            <button type="button" className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline" onClick={() => setPickFor(pickFor === it.id ? null : it.id)}>
                              <Link2 className="h-3 w-3" /> {it.referenceCode ? 'Trocar' : 'Associar'}
                            </button>
                          ) : null}
                        </td>
                      </tr>
                      {pickFor === it.id ? (
                        <tr>
                          <td colSpan={5} className="px-2 pb-2">
                            <RefPicker
                              onClose={() => setPickFor(null)}
                              onPick={(r) => {
                                put.mutate([{ id: it.id, referenceCode: r.code, referenceBase: r.base }]);
                                setPickFor(null);
                              }}
                            />
                          </td>
                        </tr>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Notes warnings={l.warnings} details={l.details} />

          {editable ? (
            <div className="space-y-2">
              {dirty ? (
                <button type="button" className={`${btn} border border-red-600 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40`} disabled={put.isPending} onClick={saveEdits}>
                  Salvar ajustes
                </button>
              ) : null}
              <div className="flex flex-wrap items-end gap-2">
                <input className={`${inputClass} min-w-[240px] flex-1`} placeholder="Observação da conferência (opcional)" value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
                <button type="button" className={`${btn} bg-green-600 text-white hover:bg-green-700`} disabled={act.isPending || dirty || l.fileChanged} title={dirty ? 'Salve os ajustes antes' : undefined} onClick={() => act.mutate({ path: 'conferir', body: { note } })}>
                  <CheckCircle2 className="h-4 w-4" /> Conferido
                </button>
                <button type="button" className={`${btn} border border-gray-300 text-gray-700 dark:border-gray-600 dark:text-gray-200`} disabled={act.isPending} onClick={() => confirm('Descartar este levantamento?') && act.mutate({ path: '', method: 'delete' })}>
                  <Trash2 className="h-4 w-4" /> Descartar
                </button>
              </div>
            </div>
          ) : null}

          {l.status === 'CONFERIDO' ? (
            <div className="space-y-2">
              <p className="text-sm text-green-800 dark:text-green-200">
                Conferido por <strong>{l.checkedByName}</strong> em {l.checkedAt ? when(l.checkedAt) : ''}.{l.checkNote ? ` ${l.checkNote}` : ''}
              </p>
              {unlinked > 0 ? <p className="text-xs text-amber-800">{unlinked} linha(s) marcada(s) ainda sem composição: reabra para associar antes de incorporar.</p> : null}
              <div className="flex flex-wrap items-center gap-2">
                <input className={`${inputClass} w-64`} placeholder="Buscar a OS pelo número ou assunto" value={osSearch} onChange={(e) => { setOsSearch(e.target.value); setOsId(''); }} autoComplete="off" />
                {oses.length && !osId ? (
                  <select className={inputClass} value={osId} onChange={(e) => setOsId(e.target.value)} aria-label="OS de destino">
                    <option value="">Escolha a OS…</option>
                    {oses.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.osNumber ? `OS ${o.osNumber}` : `Chamado ${o.displayNumber ?? ''}`} · {(o.description ?? '').slice(0, 60)}
                      </option>
                    ))}
                  </select>
                ) : null}
                <button type="button" className={`${btn} bg-red-600 text-white hover:bg-red-700`} disabled={act.isPending || !osId || l.fileChanged || unlinked > 0} onClick={() => act.mutate({ path: 'incorporar', body: { workOrderId: osId } })}>
                  Incorporar ao orçamento
                </button>
                <button type="button" className={`${btn} border border-gray-300 text-gray-700 dark:border-gray-600 dark:text-gray-200`} disabled={act.isPending} onClick={() => act.mutate({ path: 'reabrir' })}>
                  <Undo2 className="h-4 w-4" /> Reabrir
                </button>
              </div>
            </div>
          ) : null}
          {l.status === 'INCORPORADO' ? (
            <p className="text-sm text-blue-800 dark:text-blue-200">Itens incluídos no orçamento da OS, com o arquivo de origem anexado. Conferido por {l.checkedByName}.</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
