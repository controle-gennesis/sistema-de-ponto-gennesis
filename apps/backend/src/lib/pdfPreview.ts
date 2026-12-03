import path from 'path';

/**
 * Transforma uma página de PDF em imagem. O app do celular não sabe desenhar PDF, então é o
 * servidor que desenha: serve tanto para a miniatura do balão quanto para o leitor dentro do app.
 */

export type PaginaDePdf = {
  imagem: string; // data:image/jpeg;base64,...
  largura: number;
  altura: number;
  paginas: number;
};

// O pdfjs só existe como módulo ES; assim o TypeScript não troca o import() por require().
const importar = new Function('caminho', 'return import(caminho)') as (caminho: string) => Promise<any>;

const guardadas = new Map<string, PaginaDePdf>();
const MAXIMO_GUARDADAS = 60;

export function paginaGuardada(chave: string) {
  return guardadas.get(chave) ?? null;
}

export async function desenharPaginaDoPdf(
  conteudo: Buffer,
  pagina: number,
  largura: number,
  chave: string,
): Promise<PaginaDePdf | null> {
  const pdfjs = await importar('pdfjs-dist/legacy/build/pdf.mjs');
  const pasta = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const carregando = pdfjs.getDocument({
    data: new Uint8Array(conteudo),
    standardFontDataUrl: `${path.join(pasta, 'standard_fonts')}/`,
    cMapUrl: `${path.join(pasta, 'cmaps')}/`,
    cMapPacked: true,
    isEvalSupported: false,
    verbosity: 0,
  });

  try {
    const pdf = await carregando.promise;
    if (pagina > pdf.numPages) return null;
    const folha = await pdf.getPage(pagina);
    const escala = largura / folha.getViewport({ scale: 1 }).width;
    // Página muito comprida não pode estourar a memória.
    const area = folha.getViewport({ scale: escala });
    const w = Math.floor(area.width);
    const h = Math.min(Math.floor(area.height), largura * 3);

    const { createCanvas } = require('@napi-rs/canvas');
    const tela = createCanvas(w, h);
    const contexto = tela.getContext('2d');
    contexto.fillStyle = '#ffffff';
    contexto.fillRect(0, 0, w, h);
    await folha.render({ canvasContext: contexto, viewport: area }).promise;

    const resultado: PaginaDePdf = {
      imagem: `data:image/jpeg;base64,${tela.toBuffer('image/jpeg', 80).toString('base64')}`,
      largura: w,
      altura: h,
      paginas: pdf.numPages,
    };
    if (guardadas.size >= MAXIMO_GUARDADAS) guardadas.delete(guardadas.keys().next().value as string);
    guardadas.set(chave, resultado);
    return resultado;
  } finally {
    await carregando.destroy();
  }
}
