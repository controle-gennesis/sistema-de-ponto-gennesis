'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, FileText, Loader2, Trash2, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { clsx } from 'clsx';
import api from '@/lib/api';
import { Card, CardContent } from '@/components/ui/Card';
import { resolveApiMediaUrl } from '@/lib/resolveMediaUrl';

export const CATEGORIAS_DOCUMENTO = [
  'Edital',
  'Termo de referência',
  'Planilha orçamentária',
  'Anexos do edital',
  'Atestados',
  'Outros',
];

const LIMITE_MB = 50;

export type DocumentoLicitacao = {
  id: string;
  originalName: string;
  mimeType?: string;
  size: number;
  url?: string;
  storagePath?: string;
  categoria?: string | null;
  userId?: string | null;
  userName?: string | null;
  createdAt: string;
};

type PdfClaude = {
  nome?: string | null;
  url?: string | null;
  enviadoEm?: string | null;
  enviadoPorNome?: string | null;
};

type Props = {
  licitacaoId: string;
  documentos: DocumentoLicitacao[];
  pdfClaude?: PdfClaude | null;
  /** Só lista os anexos (fases seguintes): sem aba "Anexar" e sem excluir. */
  somenteLeitura?: boolean;
  /** Aba controlada por fora (as abas ficam no topo da tela): esconde as abas internas. */
  abaExterna?: 'anexados' | 'anexar';
  /** Chamado depois de anexar com sucesso. */
  onEnviado?: () => void;
};

type Pendente = { key: string; file: File; categoria: string; status: 'espera' | 'enviando' | 'erro'; erro?: string };

function tamanho(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function apiMessage(err: unknown, fallback: string): string {
  return (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
}

/** Categoria sugerida pelo nome do arquivo (a pessoa pode trocar). */
function sugerirCategoria(nome: string): string {
  const n = nome.toLowerCase();
  if (n.includes('termo') && n.includes('refer')) return 'Termo de referência';
  if (n.includes('planilha') || n.includes('orcament') || n.includes('orçament')) return 'Planilha orçamentária';
  if (n.includes('atestado')) return 'Atestados';
  if (n.includes('anexo')) return 'Anexos do edital';
  if (n.includes('edital')) return 'Edital';
  return 'Outros';
}

export function LicitacaoDocumentosPanel({
  licitacaoId,
  documentos,
  pdfClaude,
  somenteLeitura = false,
  abaExterna,
  onEnviado,
}: Props) {
  const queryClient = useQueryClient();
  const [abaInterna, setAba] = useState<'anexados' | 'anexar'>('anexados');
  const aba = abaExterna ?? abaInterna;
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const { data: userData } = useQuery({
    queryKey: ['user'],
    queryFn: async () => (await api.get('/auth/me')).data,
  });
  const meuId: string = typeof userData?.data?.id === 'string' ? userData.data.id : '';
  const souAdmin = Boolean(userData?.data?.isAdmin);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['licitacoes'] });

  const removerMutation = useMutation({
    mutationFn: async (documentoId: string) => {
      await api.delete(`/licitacoes/${licitacaoId}/documentos/${documentoId}`);
    },
    onSuccess: () => {
      toast.success('Documento excluído.');
      void refresh();
    },
    onError: (err) => toast.error(apiMessage(err, 'Não foi possível excluir o documento.')),
  });

  const total = documentos.length + (pdfClaude?.url ? 1 : 0);

  function adicionar(lista: FileList | File[]) {
    const novos: Pendente[] = [];
    for (const file of Array.from(lista)) {
      if (file.size > LIMITE_MB * 1024 * 1024) {
        toast.error(`"${file.name}" passa de ${LIMITE_MB} MB. Para arquivos maiores, use o link da pasta do Drive.`);
        continue;
      }
      novos.push({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        categoria: sugerirCategoria(file.name),
        status: 'espera',
      });
    }
    if (novos.length) setPendentes((prev) => [...prev, ...novos]);
  }

  async function enviarTodos() {
    if (enviando) return;
    setEnviando(true);
    let enviados = 0;
    for (const item of pendentes) {
      if (item.status === 'enviando') continue;
      setPendentes((prev) => prev.map((p) => (p.key === item.key ? { ...p, status: 'enviando', erro: undefined } : p)));
      try {
        const body = new FormData();
        body.append('categoria', item.categoria);
        body.append('file', item.file);
        await api.post(`/licitacoes/${licitacaoId}/documentos`, body, { timeout: 300_000 });
        enviados += 1;
        setPendentes((prev) => prev.filter((p) => p.key !== item.key));
      } catch (err) {
        setPendentes((prev) =>
          prev.map((p) =>
            p.key === item.key ? { ...p, status: 'erro', erro: apiMessage(err, 'Falha ao enviar.') } : p,
          ),
        );
      }
    }
    setEnviando(false);
    if (enviados > 0) {
      toast.success(enviados === 1 ? 'Documento anexado.' : `${enviados} documentos anexados.`);
      void refresh();
      setAba('anexados');
      onEnviado?.();
    }
  }

  const abas = somenteLeitura
    ? ([['anexados', `Documentos anexados (${total})`]] as const)
    : ([
        ['anexados', `Documentos anexados (${total})`],
        ['anexar', 'Anexar documentos'],
      ] as const);

  return (
    <Card padding="none" className="shadow-sm">
      <CardContent className="space-y-3 px-5 py-4">
        <div
          className={clsx(
            'flex flex-wrap items-center gap-1 border-b border-gray-200 dark:border-gray-700',
            abaExterna && 'hidden',
          )}
        >
          {abas.map(([id, rotulo]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAba(id)}
              className={clsx(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
                aba === id
                  ? 'border-red-600 text-red-600'
                  : 'border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400',
              )}
            >
              {rotulo}
            </button>
          ))}
        </div>

        {aba === 'anexados' ? (
          total === 0 ? (
            <p className="py-4 text-center text-sm text-gray-500">
              Nenhum documento anexado ainda.
              {somenteLeitura ? '' : ' Use a aba "Anexar documentos" para enviar o edital e os anexos.'}
            </p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {pdfClaude?.url ? (
                <li className="flex flex-wrap items-center gap-3 py-2.5">
                  <FileText className="h-5 w-5 shrink-0 text-red-600" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                      {pdfClaude.nome || 'Análise Claude.pdf'}
                    </p>
                    <p className="text-xs text-gray-500">
                      <span className="mr-2 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-950/50 dark:text-red-300">
                        Análise Claude
                      </span>
                      {[
                        pdfClaude.enviadoPorNome,
                        pdfClaude.enviadoEm ? new Date(pdfClaude.enviadoEm).toLocaleDateString('pt-BR') : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <Acoes url={resolveApiMediaUrl(pdfClaude.url)} nome={pdfClaude.nome || 'Análise Claude.pdf'} />
                </li>
              ) : null}
              {documentos.map((d) => {
                const podeExcluir = !somenteLeitura && (souAdmin || (!!meuId && d.userId === meuId));
                return (
                  <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5">
                    <FileText className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100" title={d.originalName}>
                        {d.originalName}
                      </p>
                      <p className="text-xs text-gray-500">
                        {d.categoria ? (
                          <span className="mr-2 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300">
                            {d.categoria}
                          </span>
                        ) : null}
                        {[
                          tamanho(d.size),
                          d.userName,
                          d.createdAt ? new Date(d.createdAt).toLocaleDateString('pt-BR') : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Acoes url={resolveApiMediaUrl(d.url ?? d.storagePath)} nome={d.originalName} />
                    {podeExcluir ? (
                      <button
                        type="button"
                        title="Excluir"
                        disabled={removerMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`Excluir "${d.originalName}"?`)) removerMutation.mutate(d.id);
                        }}
                        className="rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/30"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )
        ) : (
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setArrastando(true);
              }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastando(false);
                adicionar(e.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
              className={clsx(
                'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-8 text-center',
                arrastando
                  ? 'border-red-500 bg-red-50 dark:bg-red-950/20'
                  : 'border-gray-300 hover:border-red-400 dark:border-gray-600',
              )}
            >
              <Upload className="h-6 w-6 text-gray-400" aria-hidden />
              <p className="text-sm font-medium text-gray-700 dark:text-gray-200">
                Arraste os arquivos aqui ou clique para escolher
              </p>
              <p className="text-xs text-gray-500">
                PDF, Word, Excel, imagens e TXT · até {LIMITE_MB} MB cada. Para arquivos maiores, use o link da pasta
                do Drive.
              </p>
              <input
                ref={inputRef}
                type="file"
                multiple
                className="hidden"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.xlsx,.xls,.csv,.doc,.docx"
                onChange={(e) => {
                  if (e.target.files) adicionar(e.target.files);
                  e.target.value = '';
                }}
              />
            </div>

            {pendentes.length > 0 ? (
              <>
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-gray-800 dark:border-gray-700">
                  {pendentes.map((item) => (
                    <li key={item.key} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      <FileText className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-gray-900 dark:text-gray-100">{item.file.name}</p>
                        <p className={clsx('text-xs', item.status === 'erro' ? 'text-red-600' : 'text-gray-500')}>
                          {item.status === 'erro' ? item.erro : tamanho(item.file.size)}
                        </p>
                      </div>
                      <select
                        value={item.categoria}
                        disabled={item.status === 'enviando'}
                        onChange={(e) =>
                          setPendentes((prev) =>
                            prev.map((p) => (p.key === item.key ? { ...p, categoria: e.target.value } : p)),
                          )
                        }
                        className="h-9 rounded-lg border border-gray-300 bg-white px-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
                      >
                        {CATEGORIAS_DOCUMENTO.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      {item.status === 'enviando' ? (
                        <Loader2 className="h-4 w-4 animate-spin text-red-600" aria-label="Enviando" />
                      ) : (
                        <button
                          type="button"
                          title="Remover da lista"
                          onClick={() => setPendentes((prev) => prev.filter((p) => p.key !== item.key))}
                          className="rounded-lg p-1.5 text-gray-400 hover:text-red-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={enviando}
                  onClick={() => void enviarTodos()}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  {enviando
                    ? 'Enviando...'
                    : `Anexar ${pendentes.length} ${pendentes.length === 1 ? 'arquivo' : 'arquivos'}`}
                </button>
              </>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Baixa o arquivo sem sair da tela (o atributo download não vale para outro endereço). */
async function baixar(url: string, nome: string) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('falhou');
    const blob = await res.blob();
    const local = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = local;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(local), 10_000);
  } catch {
    toast.error('Não foi possível baixar o arquivo.');
  }
}

function Acoes({ url, nome }: { url?: string; nome: string }) {
  if (!url) return null;
  return (
    <div className="flex items-center gap-1">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        title="Ver"
        className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"
      >
        <Eye className="h-4 w-4" />
      </a>
      <button
        type="button"
        title="Baixar"
        onClick={() => void baixar(url, nome)}
        className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"
      >
        <Download className="h-4 w-4" />
      </button>
    </div>
  );
}
