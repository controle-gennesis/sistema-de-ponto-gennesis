import { jsPDF } from 'jspdf';
import { EXPORT_COMPANY, loadPdfGennesisLogoStrip } from './exportBrandingLogos';
import {
  calcularMeioAMeio,
  calcularMetasCusto,
  calcularMetasEntrada,
  formatarPctMeta,
  formatarPctMetaCusto,
  type MetaLucro
} from '@/app/ponto/contratos/controle-geral/metaEntrada';

/**
 * PDF "Indicadores e metas por contrato" (Gastos Operacionais): um quadro por contrato, agrupado
 * por polo, com os indicadores (faturado, gastos, recebido, lucro líquido) em cima e as metas de
 * entrada e de custo embaixo — os mesmos números do modal do contrato. Só o logo da Gennesis.
 */

export type IndicadoresMetasContrato = {
  contrato: string;
  faturado?: number;
  gastos: number;
  recebido: number;
  lucro: number;
};

export type ExportIndicadoresMetasPdfInput = {
  periodoLabel: string;
  grupos: Array<{ polo: string; contratos: IndicadoresMetasContrato[] }>;
  generatedAt?: Date;
};

type Rgb = [number, number, number];

const MARGEM = 12;
const COR_FAIXA: Rgb = [17, 24, 39];
const COR_DESTAQUE: Rgb = [190, 30, 45];
const COR_BORDA: Rgb = [226, 232, 240];
const COR_FUNDO_INDICADOR: Rgb = [248, 250, 252];
const COR_ROTULO: Rgb = [100, 116, 139];
const COR_TEXTO: Rgb = [15, 23, 42];
const VERDE: Rgb = [22, 163, 74];
const VERMELHO: Rgb = [220, 38, 38];
const AMBAR: Rgb = [217, 119, 6];

const ALTURA_CARD = 89;
const ALTURA_META = 25;
const ALTURA_LEGENDA = 4.5;
const ESPACO_CARD = 4;
const ALTURA_POLO = 9;

/** A fonte padrão do PDF não tem o sinal de menos tipográfico (U+2212). */
function semMenosTipografico(t: string): string {
  return t.replace(/\u2212/g, '-');
}

function pct2(v: number): string {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function moeda(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
}

function tinta(c: Rgb, forca: number): Rgb {
  return c.map((v) => Math.round(255 - (255 - v) * forca)) as Rgb;
}

/** Escreve o texto e reduz a fonte até caber na largura. */
function textoAjustado(
  doc: jsPDF,
  texto: string,
  x: number,
  y: number,
  larguraMax: number,
  tamanho: number,
  opcoes?: { align?: 'left' | 'right' | 'center' }
) {
  let t = tamanho;
  doc.setFontSize(t);
  while (t > 5.5 && doc.getTextWidth(texto) > larguraMax) {
    t -= 0.25;
    doc.setFontSize(t);
  }
  doc.text(texto, x, y, opcoes);
}

function truncar(doc: jsPDF, texto: string, larguraMax: number): string {
  if (doc.getTextWidth(texto) <= larguraMax) return texto;
  let t = texto;
  while (t.length > 1 && doc.getTextWidth(`${t}…`) > larguraMax) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export async function exportIndicadoresMetasPdf(input: ExportIndicadoresMetasPdfInput): Promise<void> {
  const grupos = input.grupos.filter((g) => g.contratos.length > 0);
  if (grupos.length === 0) return;
  const totalContratos = grupos.reduce((s, g) => s + g.contratos.length, 0);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const largura = pageW - 2 * MARGEM;
  const limiteY = pageH - 14;
  const logo = await loadPdfGennesisLogoStrip(13).catch(() => null);
  const geradoEm = (input.generatedAt ?? new Date()).toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  });

  const cabecalhoCompleto = (): number => {
    const altura = 34;
    doc.setFillColor(...COR_FAIXA);
    doc.rect(0, 0, pageW, altura, 'F');
    doc.setFillColor(...COR_DESTAQUE);
    doc.rect(0, altura, pageW, 1.2, 'F');

    let xTexto = MARGEM;
    if (logo) {
      const padX = 3;
      const padY = 2.5;
      const caixaW = logo.wMm + 2 * padX;
      const caixaH = logo.hMm + 2 * padY;
      const caixaY = (altura - caixaH) / 2;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(MARGEM, caixaY, caixaW, caixaH, 2, 2, 'F');
      doc.addImage(logo.dataUrl, 'PNG', MARGEM + padX, caixaY + padY, logo.wMm, logo.hMm);
      xTexto = MARGEM + caixaW + 6;
    }

    const xDireita = pageW - MARGEM;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    doc.text(EXPORT_COMPANY, xDireita, 13, { align: 'right' });
    doc.setTextColor(148, 163, 184);
    doc.text(`Gerado em ${geradoEm}`, xDireita, 18, { align: 'right' });
    doc.text(`${totalContratos} contrato${totalContratos === 1 ? '' : 's'}`, xDireita, 23, { align: 'right' });
    const larguraDireita = Math.max(
      doc.getTextWidth(EXPORT_COMPANY),
      doc.getTextWidth(`Gerado em ${geradoEm}`)
    );
    const larguraTitulo = xDireita - larguraDireita - 6 - xTexto;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(255, 255, 255);
    textoAjustado(doc, 'Indicadores e metas por contrato', xTexto, 15.5, larguraTitulo, 16);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(203, 213, 225);
    textoAjustado(doc, `Gastos operacionais · ${input.periodoLabel}`, xTexto, 22, larguraTitulo, 9);
    return altura + 1.2 + 7;
  };

  const cabecalhoContinuacao = (): number => {
    const altura = 13;
    doc.setFillColor(...COR_FAIXA);
    doc.rect(0, 0, pageW, altura, 'F');
    doc.setFillColor(...COR_DESTAQUE);
    doc.rect(0, altura, pageW, 0.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text('Indicadores e metas por contrato', MARGEM, 8.4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    doc.text(input.periodoLabel, pageW - MARGEM, 8.4, { align: 'right' });
    return altura + 0.8 + 6;
  };

  const desenharPolo = (y: number, polo: string, qtd: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...COR_TEXTO);
    const rotulo = `Polo ${polo}`;
    doc.text(rotulo, MARGEM, y + 4.5);
    const w = doc.getTextWidth(rotulo);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...COR_ROTULO);
    doc.text(`· ${qtd} contrato${qtd === 1 ? '' : 's'}`, MARGEM + w + 2, y + 4.5);
    doc.setDrawColor(...COR_DESTAQUE);
    doc.setLineWidth(0.5);
    doc.line(MARGEM, y + 6.5, MARGEM + 18, y + 6.5);
    doc.setDrawColor(...COR_BORDA);
    doc.setLineWidth(0.2);
    doc.line(MARGEM + 18, y + 6.5, MARGEM + largura, y + 6.5);
  };

  const desenharCard = (y: number, c: IndicadoresMetasContrato, polo: string) => {
    const pad = 3;
    const gap = 2.5;
    doc.setDrawColor(...COR_BORDA);
    doc.setLineWidth(0.3);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(MARGEM, y, largura, ALTURA_CARD, 2, 2, 'FD');

    // Nome do contrato e etiqueta do polo.
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    const etiqueta = polo;
    const etiquetaW = doc.getTextWidth(etiqueta) + 4;
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(MARGEM + largura - pad - etiquetaW, y + 2.6, etiquetaW, 4.2, 1, 1, 'F');
    doc.setTextColor(...COR_ROTULO);
    doc.text(etiqueta, MARGEM + largura - pad - etiquetaW / 2, y + 5.6, { align: 'center' });
    doc.setFontSize(10);
    doc.setTextColor(...COR_TEXTO);
    doc.text(truncar(doc, c.contrato, largura - 2 * pad - etiquetaW - 4), MARGEM + pad, y + 6);

    const colW = (largura - 2 * pad - 3 * gap) / 4;

    // Linha de cima: indicadores.
    const yInd = y + 9;
    const altInd = 14;
    const indicadores: Array<{ rotulo: string; valor: string; cor: Rgb }> = [
      { rotulo: 'Faturado', valor: c.faturado == null ? '—' : moeda(c.faturado), cor: AMBAR },
      { rotulo: 'Gastos', valor: moeda(Math.abs(c.gastos)), cor: VERMELHO },
      { rotulo: 'Recebido', valor: moeda(c.recebido), cor: VERDE },
      { rotulo: 'Lucro líquido', valor: moeda(c.lucro), cor: c.lucro >= 0 ? VERDE : VERMELHO }
    ];
    indicadores.forEach((ind, i) => {
      const x = MARGEM + pad + i * (colW + gap);
      doc.setFillColor(...COR_FUNDO_INDICADOR);
      doc.roundedRect(x, yInd, colW, altInd, 1.2, 1.2, 'F');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(...COR_ROTULO);
      doc.text(ind.rotulo, x + 2.5, yInd + 4.6);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...ind.cor);
      textoAjustado(doc, ind.valor, x + 2.5, yInd + 10.6, colW - 5, 11);
    });

    // Linhas de baixo: meta de entrada e meta de custo, cada quadro com o meio a meio.
    const desenharLinhaMetas = (
      yLinha: number,
      legenda: string,
      quadros: Array<{
        meta: MetaLucro;
        atingida: boolean;
        principal: string;
        rodape: string;
      }>
    ): number => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...COR_TEXTO);
      doc.text(legenda, MARGEM + pad, yLinha + 3.2);
      const yMeta = yLinha + ALTURA_LEGENDA;
      quadros.forEach((q, i) => {
        const x = MARGEM + pad + i * (colW + gap);
        const cor = q.atingida ? VERDE : q.meta.rgb;
        doc.setFillColor(...tinta(cor, 0.07));
        doc.roundedRect(x, yMeta, colW, ALTURA_META, 1.2, 1.2, 'F');
        doc.setFillColor(...cor);
        doc.rect(x, yMeta, colW, 1.1, 'F');
        doc.circle(x + 3.4, yMeta + 4.9, 0.9, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...COR_ROTULO);
        doc.text(q.meta.rotulo, x + 5.4, yMeta + 5.6);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...cor);
        textoAjustado(doc, semMenosTipografico(q.principal), x + 2.5, yMeta + 11.6, colW - 5, 12);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...COR_ROTULO);
        textoAjustado(doc, q.rodape, x + 2.5, yMeta + 16.2, colW - 5, 6.8);
        const mm = q.atingida ? null : calcularMeioAMeio(c.gastos, c.recebido, q.meta);
        if (mm) {
          doc.setTextColor(148, 163, 184);
          const rec = mm.recebidoPct == null ? '—' : `+${pct2(mm.recebidoPct)}%`;
          textoAjustado(doc, `receb. ${rec} · gasto -${pct2(mm.gastoPct)}%`, x + 2.5, yMeta + 21, colW - 5, 6);
        }
      });
      return yMeta + ALTURA_META;
    };

    const yEntrada = yInd + altInd + gap;
    const fimEntrada = desenharLinhaMetas(
      yEntrada,
      'Meta de entrada · aumento no recebido',
      calcularMetasEntrada(c.gastos, c.recebido).map((r) => ({
        meta: r.meta,
        atingida: r.atingida,
        principal: formatarPctMeta(r),
        rodape: r.atingida
          ? 'Meta já atingida'
          : r.semBase
            ? 'Sem recebimentos no período'
            : `Necessário: ${moeda(r.necessario)}`
      }))
    );
    desenharLinhaMetas(
      fimEntrada + gap,
      'Meta de custo · redução nos gastos',
      calcularMetasCusto(c.gastos, c.recebido).map((r) => ({
        meta: r.meta,
        atingida: r.atingida,
        principal: formatarPctMetaCusto(r),
        rodape: r.atingida
          ? 'Meta já atingida'
          : r.semBase
            ? 'Sem recebimentos no período'
            : `Gasto máximo: ${moeda(r.gastoMaximo)}`
      }))
    );
  };

  let y = cabecalhoCompleto();
  const novaPagina = () => {
    doc.addPage();
    y = cabecalhoContinuacao();
  };

  for (const grupo of grupos) {
    // O título do polo não fica sozinho no fim da página.
    if (y + ALTURA_POLO + ALTURA_CARD > limiteY) novaPagina();
    desenharPolo(y, grupo.polo, grupo.contratos.length);
    y += ALTURA_POLO + 1;
    for (const c of grupo.contratos) {
      if (y + ALTURA_CARD > limiteY) novaPagina();
      desenharCard(y, c, grupo.polo);
      y += ALTURA_CARD + ESPACO_CARD;
    }
    y += 3;
  }

  // Rodapé com numeração.
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COR_BORDA);
    doc.setLineWidth(0.2);
    doc.line(MARGEM, pageH - 10, pageW - MARGEM, pageH - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COR_ROTULO);
    doc.text(EXPORT_COMPANY, MARGEM, pageH - 6);
    doc.text(`Página ${p} de ${total}`, pageW - MARGEM, pageH - 6, { align: 'right' });
  }

  const hoje = new Date().toISOString().slice(0, 10);
  doc.save(`indicadores-e-metas-${hoje}.pdf`);
}
