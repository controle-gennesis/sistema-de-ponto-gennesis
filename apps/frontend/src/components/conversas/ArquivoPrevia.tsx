'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '@/lib/api';
import { loadPdfjs } from '@/lib/loadPdfjs';

/** Acima disso não vale baixar o arquivo só para mostrar a miniatura. */
const TAMANHO_MAXIMO = 15 * 1024 * 1024;

type Previa =
  | { tipo: 'pdf'; imagem: string }
  | { tipo: 'planilha'; linhas: string[][] }
  | { tipo: 'texto'; texto: string };

function tipoDoArquivo(nome: string): Previa['tipo'] | null {
  if (/\.pdf$/i.test(nome)) return 'pdf';
  if (/\.(xlsx|xlsm|xls|csv|ods)$/i.test(nome)) return 'planilha';
  if (/\.(docx|txt)$/i.test(nome)) return 'texto';
  return null;
}

async function gerarPrevia(url: string, nome: string, tipo: Previa['tipo']): Promise<Previa> {
  const resposta = await api.get('/chats/direct/attachments/download', {
    params: { url, fileName: nome },
    responseType: 'arraybuffer',
    timeout: 45000,
  });
  const dados = resposta.data as ArrayBuffer;

  if (tipo === 'pdf') {
    const pdfjs = await loadPdfjs();
    const pdf = await pdfjs.getDocument({ data: dados }).promise;
    const pagina = await pdf.getPage(1);
    const viewport = pagina.getViewport({ scale: 560 / pagina.getViewport({ scale: 1 }).width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    // Só o topo da página aparece no cartão.
    canvas.height = Math.min(Math.floor(viewport.height), 320);
    const contexto = canvas.getContext('2d');
    if (!contexto) throw new Error('sem canvas');
    await pagina.render({ canvasContext: contexto, viewport }).promise;
    return { tipo, imagem: canvas.toDataURL('image/jpeg', 0.8) };
  }

  if (tipo === 'planilha') {
    const XLSX = await import('xlsx');
    const pasta = XLSX.read(dados, { type: 'array', sheetRows: 12 });
    const aba = pasta.Sheets[pasta.SheetNames[0]];
    if (!aba) throw new Error('sem aba');
    const linhas = (XLSX.utils.sheet_to_json(aba, { header: 1, defval: '', blankrows: false, raw: false }) as unknown[][])
      .slice(0, 8)
      .map((linha) => linha.slice(0, 5).map((celula) => String(celula ?? '')));
    if (!linhas.length) throw new Error('planilha vazia');
    return { tipo, linhas };
  }

  let texto: string;
  if (/\.docx$/i.test(nome)) {
    const mammoth = await import('mammoth');
    texto = (await mammoth.extractRawText({ arrayBuffer: dados })).value;
  } else {
    texto = new TextDecoder().decode(dados);
  }
  texto = texto.trim().slice(0, 500);
  if (!texto) throw new Error('sem texto');
  return { tipo: 'texto', texto };
}

/**
 * Miniatura do conteúdo no topo do cartão de arquivo (PDF, planilha, Word e texto). Só baixa o
 * arquivo quando o cartão aparece na tela; se não der para gerar, o cartão fica sem a miniatura.
 */
export function ArquivoPrevia({
  url,
  fileName,
  fileSize,
  onOpen,
}: {
  url: string;
  fileName: string;
  fileSize?: number | null;
  onOpen?: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visivel, setVisivel] = useState(false);
  const tipo = (fileSize ?? 0) <= TAMANHO_MAXIMO ? tipoDoArquivo(fileName) : null;

  useEffect(() => {
    const elemento = ref.current;
    if (!tipo || !elemento) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (!entradas.some((e) => e.isIntersecting)) return;
        setVisivel(true);
        observador.disconnect();
      },
      { rootMargin: '200px' },
    );
    observador.observe(elemento);
    return () => observador.disconnect();
  }, [tipo]);

  const { data, isError } = useQuery({
    // Sem os parâmetros: links assinados mudam, o arquivo é o mesmo.
    queryKey: ['chat-previa-arquivo', url.split('?')[0]],
    queryFn: () => gerarPrevia(url, fileName, tipo!),
    enabled: Boolean(tipo) && visivel,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: false,
  });

  if (!tipo || isError) return null;

  return (
    <button
      ref={ref}
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      tabIndex={onOpen ? 0 : -1}
      aria-label={`Prévia de ${fileName}`}
      className="block h-24 w-full max-w-full overflow-hidden rounded-[9px] bg-white text-left text-gray-700 enabled:cursor-pointer disabled:cursor-default"
    >
      {!data ? (
        <span className="block h-full w-full animate-pulse bg-gray-200 dark:bg-gray-700" />
      ) : data.tipo === 'pdf' ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={data.imagem} alt="" className="block w-full" />
      ) : data.tipo === 'planilha' ? (
        <table className="w-full table-fixed border-collapse text-[9px] leading-tight">
          <tbody>
            {data.linhas.map((linha, i) => (
              <tr key={i} className={i === 0 ? 'bg-gray-100 font-semibold' : undefined}>
                {linha.map((celula, j) => (
                  <td key={j} className="h-4 truncate border border-gray-200 px-1">
                    {celula}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <span className="block whitespace-pre-wrap break-words px-2 py-1.5 text-[9px] leading-snug">{data.texto}</span>
      )}
    </button>
  );
}
