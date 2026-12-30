import { jsPDF } from 'jspdf';
import { EXPORT_COMPANY, loadPdfGennesisLogoStrip } from './exportBrandingLogos';
import {
  rotuloMesCurto,
  type NaturezaMensal
} from '@/app/ponto/contratos/controle-geral/contratoNaturezaMensal';

/**
 * PDF do histórico de gastos do contrato por mês × natureza orçamentária (paisagem, só o logo da Gennesis).
 * Todos os meses ficam numa tabela só (A4 paisagem; A3 paisagem se não couber). Só com muitos meses
 * as colunas seguem em partes, e a coluna Total sai na última.
 */
export type ExportContratoNaturezaMensalPdfInput = {
  contrato: string;
  periodoLabel: string;
  dados: NaturezaMensal;
  /** Meses do período selecionado, divisor da coluna Média do resumo (padrão: meses da tabela). */
  mesesPeriodo?: number;
  generatedAt?: Date;
  /** Quadros do topo do modal; com eles (ou com os gráficos) a 1ª página vira o resumo do contrato. */
  resumo?: { faturado?: number; gastos: number; recebido: number; lucro: number };
  /**
   * Boletos em aberto do Controle de Boletos (vencidos e a vencer; os pagos já estão nos gastos).
   * Com ele, o bloco do contrato no Resumo dos contratos ganha um quadro com esses valores.
   */
  boletos?: BoletosEmAbertoResumo;
  /** Séries dos dois gráficos do modal (acumulado e por mês). */
  graficos?: { acumulado: PontoGrafico[]; mensal: PontoGrafico[] };
};

export type BoletosEmAbertoResumo = { vencidos: number; aVencer: number };

export type PontoGrafico = {
  label: string;
  entrada: number;
  saida: number;
  valor: number;
  faturado?: number;
};

type Rgb = [number, number, number];
const COR_FATURADO: Rgb = [217, 119, 6];
const COR_RECEBIDO: Rgb = [22, 163, 74];
const COR_GASTOS: Rgb = [220, 38, 38];
const COR_LUCRO: Rgb = [37, 99, 235];

const brlMoeda = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });

function valorEixo(n: number): string {
  const a = Math.abs(n);
  const sinal = n < 0 ? '-' : '';
  if (a >= 1_000_000) return `${sinal}${(a / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}M`;
  if (a >= 1_000) return `${sinal}${Math.round(a / 1_000)}k`;
  return `${sinal}${Math.round(a)}`;
}

/** Valor curto do rótulo no fim da linha (ex.: R$ 4,39 mi · R$ 228,6 mil). */
function valorRotulo(n: number): string {
  const a = Math.abs(n);
  const sinal = n < 0 ? '-' : '';
  if (a >= 1_000_000) return `${sinal}R$ ${(a / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
  if (a >= 1_000) return `${sinal}R$ ${(a / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
  return `${sinal}R$ ${a.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}

/** Passo "redondo" do eixo (1, 2, 2,5 ou 5 × potência de 10). */
function passoRedondo(bruto: number): number {
  if (!(bruto > 0)) return 1;
  const pot = Math.pow(10, Math.floor(Math.log10(bruto)));
  const f = bruto / pot;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pot;
}

function desenharQuadros(
  doc: jsPDF,
  x: number,
  y: number,
  largura: number,
  resumo: NonNullable<ExportContratoNaturezaMensalPdfInput['resumo']>
): number {
  const quadros: Array<{ rotulo: string; valor: number; cor: Rgb }> = [];
  if (resumo.faturado != null) quadros.push({ rotulo: 'Faturado', valor: resumo.faturado, cor: COR_FATURADO });
  quadros.push({ rotulo: 'Gastos', valor: resumo.gastos, cor: COR_GASTOS });
  quadros.push({ rotulo: 'Recebido', valor: resumo.recebido, cor: COR_RECEBIDO });
  quadros.push({ rotulo: 'Lucro líquido', valor: resumo.lucro, cor: resumo.lucro >= 0 ? COR_RECEBIDO : COR_GASTOS });
  const gap = 4;
  const h = 15;
  const w = (largura - gap * (quadros.length - 1)) / quadros.length;
  quadros.forEach((q, i) => {
    const qx = x + i * (w + gap);
    doc.setDrawColor(215, 215, 215);
    doc.setFillColor(248, 248, 248);
    doc.roundedRect(qx, y, w, h, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 110);
    doc.text(q.rotulo, qx + 4, y + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...q.cor);
    doc.text(brlMoeda(q.valor), qx + 4, y + 11.8);
  });
  return y + h;
}

function desenharGrafico(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  titulo: string,
  subtitulo: string,
  pontos: PontoGrafico[],
  sufixo: string
) {
  doc.setDrawColor(215, 215, 215);
  doc.roundedRect(x, y, w, h, 1.5, 1.5, 'S');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(25, 25, 25);
  doc.text(titulo, x + 4, y + 6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(110, 110, 110);
  doc.text(subtitulo, x + 4, y + 10.5);

  const comFaturado = pontos.some((p) => p.faturado != null);
  const series: Array<{ chave: keyof PontoGrafico; rotulo: string; cor: Rgb }> = [
    ...(comFaturado ? [{ chave: 'faturado' as const, rotulo: `Faturado (${sufixo})`, cor: COR_FATURADO }] : []),
    { chave: 'entrada', rotulo: `Recebidos (${sufixo})`, cor: COR_RECEBIDO },
    { chave: 'saida', rotulo: `Gastos (${sufixo})`, cor: COR_GASTOS },
    { chave: 'valor', rotulo: `Lucro líquido (${sufixo})`, cor: COR_LUCRO }
  ];

  const area = { x: x + 16, y: y + 14, w: w - 44, h: h - 27 };
  if (pontos.length === 0) {
    doc.setFontSize(8);
    doc.text('Sem dados no período.', x + w / 2, y + h / 2, { align: 'center' });
    return;
  }

  // Escala do eixo Y com passos redondos, sempre incluindo o zero.
  let min = 0;
  let max = 0;
  for (const p of pontos) {
    for (const s of series) {
      const v = Number(p[s.chave] ?? 0);
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (max === min) max = min + 1;
  const passo = passoRedondo((max - min) / 5);
  const yMin = Math.floor(min / passo) * passo;
  const yMax = Math.ceil(max / passo) * passo;
  const py = (v: number) => area.y + area.h - ((v - yMin) / (yMax - yMin)) * area.h;
  const px = (i: number) =>
    pontos.length === 1 ? area.x + area.w / 2 : area.x + (i / (pontos.length - 1)) * area.w;

  doc.setFontSize(6.5);
  doc.setLineWidth(0.15);
  for (let v = yMin; v <= yMax + passo / 2; v += passo) {
    const yy = py(v);
    doc.setDrawColor(v === 0 ? 170 : 228, v === 0 ? 170 : 228, v === 0 ? 170 : 228);
    doc.line(area.x, yy, area.x + area.w, yy);
    doc.setTextColor(120, 120, 120);
    doc.text(valorEixo(v), area.x - 1.5, yy + 1, { align: 'right' });
  }
  const cadaQuantos = Math.max(1, Math.ceil(pontos.length / Math.max(6, Math.floor(area.w / 14))));
  pontos.forEach((p, i) => {
    if (i % cadaQuantos !== 0 && i !== pontos.length - 1) return;
    doc.setTextColor(120, 120, 120);
    doc.text(p.label, px(i), area.y + area.h + 4, { align: 'center' });
  });

  for (const s of series) {
    doc.setDrawColor(...s.cor);
    doc.setFillColor(...s.cor);
    doc.setLineWidth(0.5);
    for (let i = 1; i < pontos.length; i++) {
      doc.line(px(i - 1), py(Number(pontos[i - 1][s.chave] ?? 0)), px(i), py(Number(pontos[i][s.chave] ?? 0)));
    }
    if (pontos.length <= 24) {
      pontos.forEach((p, i) => doc.circle(px(i), py(Number(p[s.chave] ?? 0)), 0.55, 'F'));
    }
  }
  doc.setLineWidth(0.2);

  // Valor no último ponto de cada linha; rótulos próximos são afastados para não se sobrepor.
  const ultimo = pontos.length - 1;
  const rotulos = series
    .map((s) => {
      const v = Number(pontos[ultimo][s.chave] ?? 0);
      return { s, v, yPonto: py(v), yTexto: py(v) };
    })
    .sort((a, b) => a.yPonto - b.yPonto);
  const espaco = 3.2;
  for (let i = 1; i < rotulos.length; i++) {
    if (rotulos[i].yTexto - rotulos[i - 1].yTexto < espaco) rotulos[i].yTexto = rotulos[i - 1].yTexto + espaco;
  }
  const excesso = rotulos.length ? rotulos[rotulos.length - 1].yTexto - (area.y + area.h + 1) : 0;
  if (excesso > 0) for (const r of rotulos) r.yTexto -= excesso;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  const xFim = px(ultimo);
  for (const r of rotulos) {
    doc.setDrawColor(...r.s.cor);
    doc.setTextColor(...r.s.cor);
    if (Math.abs(r.yTexto - r.yPonto) > 0.8) doc.line(xFim + 0.8, r.yPonto, xFim + 2.5, r.yTexto);
    doc.text(valorRotulo(r.v), xFim + 3, r.yTexto + 1);
  }
  doc.setFont('helvetica', 'normal');

  // Legenda centralizada embaixo.
  doc.setFontSize(7);
  const larguras = series.map((s) => doc.getTextWidth(s.rotulo) + 9);
  let lx = x + (w - larguras.reduce((a, b) => a + b, 0)) / 2;
  const ly = y + h - 3;
  series.forEach((s, i) => {
    doc.setDrawColor(...s.cor);
    doc.setLineWidth(0.6);
    doc.line(lx, ly - 1, lx + 5, ly - 1);
    doc.setLineWidth(0.2);
    doc.setTextColor(...s.cor);
    doc.text(s.rotulo, lx + 6.5, ly);
    lx += larguras[i];
  });
}

const MARGEM = 10;
const NAT_W_MIN = 58;
const NAT_W_MAX = 72;
const COL_W_MIN = 15.5;
const COL_W_MAX = 26;
const TOTAL_W = 19;

/** Escolhe o papel e quantos meses cabem por parte (o ideal é todos numa parte só). */
function escolherLayout(qtdMeses: number): { formato: 'a4' | 'a3'; mesesPorParte: number } {
  const n = Math.max(1, qtdMeses);
  for (const [formato, largura] of [['a4', 297], ['a3', 420]] as const) {
    const util = largura - 2 * MARGEM - NAT_W_MIN - TOTAL_W;
    if (util / n >= COL_W_MIN) return { formato, mesesPorParte: n };
  }
  const util = 420 - 2 * MARGEM - NAT_W_MIN - TOTAL_W;
  return { formato: 'a3', mesesPorParte: Math.max(1, Math.floor(util / COL_W_MIN)) };
}

const brl = (n: number) =>
  n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 1ª página(s): resumo de todos os contratos do relatório. Um bloco por contrato com só as linhas
 * dos grupos (1.3.1 Pessoal…) e o Total do mês; depois dos meses, Total e Média (total ÷ meses do
 * período selecionado). Mesmo visual da tabela detalhada.
 */
function desenharResumoContratos(
  doc: jsPDF,
  inputs: ExportContratoNaturezaMensalPdfInput[],
  logo: { dataUrl: string; wMm: number; hMm: number } | null
) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = MARGEM;
  const util = pageW - 2 * margin;
  const rowH = 5.2;
  const limite = pageH - 12;
  const periodoLabel = inputs[0]?.periodoLabel ?? '';
  // Só as linhas dos grupos (rótulos curtos): a coluna de natureza pode ser mais estreita.
  const natMin = 44;

  const cabecalho = (): number => {
    let y = 8;
    const altura = Math.max(logo?.hMm ?? 0, 15);
    if (logo) doc.addImage(logo.dataUrl, 'PNG', margin, y, logo.wMm, logo.hMm);
    const xTexto = margin + (logo ? logo.wMm + 6 : 0);
    const meio = y + altura / 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(20, 20, 20);
    doc.text('Resumo dos contratos', xTexto, meio - 0.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(70, 70, 70);
    doc.text(EXPORT_COMPANY, xTexto, meio + 4.6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    doc.text(`${inputs.length} contrato${inputs.length === 1 ? '' : 's'}`, pageW - margin, meio - 0.8, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(80, 80, 80);
    doc.text(periodoLabel, pageW - margin, meio + 4.6, { align: 'right' });
    y += altura + 5;
    return y;
  };

  doc.setPage(1);
  let y = cabecalho();

  /**
   * Quadro pequeno à direita do título: boletos em aberto do Controle de Boletos. Só vencidos e a
   * vencer — os pagos já entram nos gastos pelo financeiro. Alinha à borda direita da tabela,
   * sem encostar no título. Devolve a largura usada.
   */
  const quadroBoletos = (
    b: BoletosEmAbertoResumo,
    yTopo: number,
    larguraTabela: number,
    larguraTitulo: number
  ): number => {
    const partes: Array<{ texto: string; cor: [number, number, number]; negrito: boolean }> = [
      { texto: 'Boletos em aberto', cor: [90, 90, 90], negrito: true },
      { texto: `Vencidos ${brlMoeda(b.vencidos)}`, cor: [200, 30, 30], negrito: false },
      { texto: `A vencer ${brlMoeda(b.aVencer)}`, cor: [190, 100, 0], negrito: false },
      { texto: `Total ${brlMoeda(b.vencidos + b.aVencer)}`, cor: [20, 20, 20], negrito: true }
    ];
    const fonte = 7;
    const pad = 2;
    const sep = 3.2;
    doc.setFontSize(fonte);
    const larguras = partes.map((pt) => {
      doc.setFont('helvetica', pt.negrito ? 'bold' : 'normal');
      return doc.getTextWidth(pt.texto);
    });
    const largura = larguras.reduce((a, w) => a + w, 0) + sep * (partes.length - 1) + 2 * pad;
    const altura = 5.6;
    const direita = Math.min(margin + util, Math.max(margin + larguraTabela, margin + larguraTitulo + 6 + largura));
    const x0 = direita - largura;
    doc.setFillColor(255, 247, 237);
    doc.setDrawColor(251, 191, 120);
    doc.setLineWidth(0.25);
    doc.roundedRect(x0, yTopo, largura, altura, 1.2, 1.2, 'FD');
    let x = x0 + pad;
    partes.forEach((pt, i) => {
      doc.setFont('helvetica', pt.negrito ? 'bold' : 'normal');
      doc.setTextColor(...pt.cor);
      doc.text(pt.texto, x, yTopo + 3.8);
      x += larguras[i] + sep;
      if (i < partes.length - 1) {
        doc.setDrawColor(251, 191, 120);
        doc.line(x - sep / 2, yTopo + 1.2, x - sep / 2, yTopo + altura - 1.2);
      }
    });
    doc.setLineWidth(0.2);
    return largura;
  };

  const desenharBloco = (
    tituloBloco: string,
    dados: NaturezaMensal,
    divisor: number,
    destaque = false,
    boletos?: BoletosEmAbertoResumo
  ) => {
    // Meses por parte: Total e Média entram só na última.
    const extrasW = 2 * TOTAL_W;
    const cabem = Math.max(1, Math.floor((util - natMin - extrasW) / COL_W_MIN));
    const partes: string[][] = [];
    for (let i = 0; i < Math.max(1, dados.meses.length); i += cabem) partes.push(dados.meses.slice(i, i + cabem));
    const linhasPorParte = dados.grupos.length + 2; // cabeçalho + grupos + total

    partes.forEach((meses, p) => {
      const ultima = p === partes.length - 1;
      const colunas = [...meses, ...(ultima ? ['__total', '__media'] : [])];
      const qtd = Math.max(1, meses.length);
      const colW = Math.min(COL_W_MAX, (util - natMin - (ultima ? extrasW : 0)) / qtd);
      const extraW = ultima ? Math.max(TOTAL_W, colW) : 0;
      const natW = Math.min(NAT_W_MAX, util - colW * qtd - (ultima ? 2 * extraW : 0));
      const larguraColuna = (c: string) => (c === '__total' || c === '__media' ? extraW : colW);
      const xDireita = (i: number) => {
        let x = margin + natW;
        for (let k = 0; k <= i; k++) x += larguraColuna(colunas[k]);
        return x - 1.2;
      };
      const larguraTabela = xDireita(colunas.length - 1) + 1.2 - margin;
      const fonteValor = colW >= 19 ? 7 : 6.4;

      // O bloco do contrato não se divide entre páginas.
      const alturaBloco = 8 + (linhasPorParte + 0.2) * rowH + 6;
      if (y + alturaBloco > limite) {
        doc.addPage();
        y = cabecalho();
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(20, 20, 20);
      const titulo = `${tituloBloco}${partes.length > 1 ? ` · parte ${p + 1} de ${partes.length}` : ''}`;
      if (destaque) {
        // Linha de separação antes do total geral.
        doc.setDrawColor(60, 60, 60);
        doc.setLineWidth(0.4);
        doc.line(margin, y - 1.5, margin + util, y - 1.5);
        doc.setLineWidth(0.2);
      }
      let larguraQuadro = 0;
      if (boletos && p === 0) {
        larguraQuadro = quadroBoletos(boletos, y - 0.3, larguraTabela, doc.getTextWidth(titulo)) + 4;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(20, 20, 20);
      }
      doc.text(doc.splitTextToSize(titulo, util - larguraQuadro)[0] as string, margin, y + 4);
      y += boletos && p === 0 ? 7 : 6;

      doc.setFillColor(235, 235, 235);
      doc.rect(margin, y, larguraTabela, rowH + 1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fonteValor + 0.5);
      doc.setTextColor(40, 40, 40);
      doc.text('Natureza orçamentária', margin + 1.5, y + 4.2);
      colunas.forEach((c, i) => {
        const rotulo = c === '__total' ? 'Total' : c === '__media' ? `Média (÷${divisor})` : rotuloMesCurto(c);
        doc.text(rotulo, xDireita(i), y + 4.2, { align: 'right' });
      });
      y += rowH + 1;

      const linha = (rotulo: string, valores: Record<string, number>, total: number, estilo: 'grupo' | 'total') => {
        doc.setFillColor(estilo === 'total' ? 220 : 245, estilo === 'total' ? 220 : 245, estilo === 'total' ? 220 : 245);
        doc.rect(margin, y, larguraTabela, rowH, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fonteValor);
        doc.setTextColor(30, 30, 30);
        doc.text(doc.splitTextToSize(rotulo, natW - 2)[0] as string, margin + 1.5, y + 3.7);
        colunas.forEach((c, i) => {
          const v = c === '__total' ? total : c === '__media' ? total / divisor : valores[c] ?? 0;
          doc.text(Math.abs(v) < 0.005 ? '—' : brl(v), xDireita(i), y + 3.7, { align: 'right' });
        });
        doc.setDrawColor(225, 225, 225);
        doc.line(margin, y + rowH, margin + larguraTabela, y + rowH);
        y += rowH;
      };

      for (const g of dados.grupos) linha(g.label, g.subtotalPorMes, g.subtotal, 'grupo');
      linha('Total do mês', dados.totalPorMes, dados.total, 'total');
      y += 6;
    });
  };

  for (const input of inputs) {
    desenharBloco(
      input.contrato,
      input.dados,
      Math.max(1, input.mesesPeriodo ?? input.dados.meses.length),
      false,
      input.boletos
    );
  }

  // Fim do resumo: soma de todos os contratos, por grupo e por mês.
  if (inputs.length > 1) {
    const meses = [...new Set(inputs.flatMap((i) => i.dados.meses))].sort();
    const porGrupo = new Map<string, { porMes: Record<string, number>; total: number }>();
    const totalPorMes: Record<string, number> = {};
    let total = 0;
    for (const input of inputs) {
      for (const g of input.dados.grupos) {
        const acc = porGrupo.get(g.label) ?? { porMes: {}, total: 0 };
        for (const [m, v] of Object.entries(g.subtotalPorMes)) acc.porMes[m] = (acc.porMes[m] ?? 0) + v;
        acc.total += g.subtotal;
        porGrupo.set(g.label, acc);
      }
      for (const [m, v] of Object.entries(input.dados.totalPorMes)) totalPorMes[m] = (totalPorMes[m] ?? 0) + v;
      total += input.dados.total;
    }
    const grupos = [...porGrupo.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true }))
      .map(([label, acc]) => ({ label, linhas: [], subtotalPorMes: acc.porMes, subtotal: acc.total }));
    const divisor = Math.max(1, ...inputs.map((i) => i.mesesPeriodo ?? i.dados.meses.length));
    desenharBloco(
      `Total de todos os contratos (${inputs.length})`,
      { meses, grupos, totalPorMes, total },
      divisor,
      true,
      inputs.some((i) => i.boletos)
        ? {
            vencidos: inputs.reduce((s, i) => s + (i.boletos?.vencidos ?? 0), 0),
            aVencer: inputs.reduce((s, i) => s + (i.boletos?.aVencer ?? 0), 0)
          }
        : undefined
    );
  }
}

export async function exportContratoNaturezaMensalPdf(input: ExportContratoNaturezaMensalPdfInput): Promise<void> {
  return exportContratosNaturezaMensalPdf([input]);
}

/**
 * Vários contratos no mesmo PDF: cada um sai igual ao PDF individual (resumo com gráficos e
 * depois a tabela por natureza), um depois do outro, com numeração de páginas contínua.
 */
export async function exportContratosNaturezaMensalPdf(inputs: ExportContratoNaturezaMensalPdfInput[]): Promise<void> {
  if (inputs.length === 0) return;
  const layout = escolherLayout(Math.max(...inputs.map((i) => i.dados.meses.length)));
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: layout.formato });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = MARGEM;
  const logo = await loadPdfGennesisLogoStrip(15).catch(() => null);
  const geradoEm = (inputs[0].generatedAt ?? new Date()).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  let primeiraPagina = true;
  const novaPagina = () => {
    if (primeiraPagina) primeiraPagina = false;
    else doc.addPage();
  };

  desenharResumoContratos(doc, inputs, logo);
  primeiraPagina = false;

  for (const input of inputs) {
    const { contrato, periodoLabel, dados } = input;
    // Partes de meses (a última leva a coluna Total).
    const partes: string[][] = [];
    for (let i = 0; i < Math.max(1, dados.meses.length); i += layout.mesesPorParte) {
      partes.push(dados.meses.slice(i, i + layout.mesesPorParte));
    }

    const rowH = 5.2;

    const cabecalho = (parte: number, titulo = 'Histórico de gastos por natureza orçamentária') => {
      let y = 8;
      const altura = Math.max(logo?.hMm ?? 0, 15);
      // Logo à esquerda; ao lado, o nome do relatório e o da empresa.
      if (logo) {
        doc.addImage(logo.dataUrl, 'PNG', margin, y, logo.wMm, logo.hMm);
      }
      const xTexto = margin + (logo ? logo.wMm + 6 : 0);
      const meio = y + altura / 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.setTextColor(20, 20, 20);
      doc.text(titulo, xTexto, meio - 0.8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(70, 70, 70);
      doc.text(EXPORT_COMPANY, xTexto, meio + 4.6);
      // Contrato e período à direita.
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(30, 30, 30);
      doc.text(`Contrato: ${contrato}`, pageW - margin, meio - 0.8, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(80, 80, 80);
      doc.text(
        `${periodoLabel}${parte >= 0 && partes.length > 1 ? ` · parte ${parte + 1} de ${partes.length}` : ''}`,
        pageW - margin,
        meio + 4.6,
        { align: 'right' }
      );
      y += altura + 5;
      return y;
    };

    // 1ª página: quadros e os dois gráficos do modal; a tabela começa na página seguinte.
    const temResumo = Boolean(input.resumo || input.graficos);
    if (temResumo) {
      novaPagina();
      let y = cabecalho(-1, 'Histórico do contrato');
      const largura = pageW - 2 * margin;
      if (input.resumo) y = desenharQuadros(doc, margin, y, largura, input.resumo) + 5;
      if (input.graficos) {
        // Um abaixo do outro, largura toda: acumulado em cima, por mês embaixo.
        const gap = 4;
        const w = largura;
        const h = (pageH - y - 12 - gap) / 2;
        const comFaturado = input.graficos.acumulado.some((p) => p.faturado != null);
        const nomes = comFaturado ? 'Faturado, recebidos, gastos e lucro líquido' : 'Recebidos, gastos e lucro líquido';
        desenharGrafico(doc, margin, y, w, h, 'Evolução mensal (acumulado)', `${nomes} acumulados mês a mês.`, input.graficos.acumulado, 'acumulado');
        desenharGrafico(doc, margin, y + h + gap, w, h, 'Evolução mensal — por mês', `${nomes} de cada mês.`, input.graficos.mensal, 'mês');
      }
    }

    for (let p = 0; p < partes.length; p++) {
      novaPagina();
      const meses = partes[p];
      const ultimaParte = p === partes.length - 1;
      const colunas = [...meses, ...(ultimaParte ? ['__total'] : [])];
      // Largura: meses dividem o espaço; a coluna Total é um pouco maior (valores do período todo).
      const util = pageW - 2 * margin;
      const totalW = ultimaParte ? TOTAL_W : 0;
      const qtdMeses = Math.max(1, meses.length);
      const colW = Math.min(COL_W_MAX, (util - NAT_W_MIN - totalW) / qtdMeses);
      const totalEfetivo = ultimaParte ? Math.max(totalW, colW) : 0;
      const natW = Math.min(NAT_W_MAX, util - totalEfetivo - colW * qtdMeses);
      const larguraColuna = (i: number) => (colunas[i] === '__total' ? totalEfetivo : colW);
      const xDireita = (i: number) => {
        let x = margin + natW;
        for (let k = 0; k <= i; k++) x += larguraColuna(k);
        return x - 1.2;
      };
      const larguraTabela = xDireita(colunas.length - 1) + 1.2 - margin;
      const fonteValor = colW >= 19 ? 7 : 6.4;
      let y = cabecalho(p);

      const desenharCabecalhoTabela = () => {
        doc.setFillColor(235, 235, 235);
        doc.rect(margin, y, larguraTabela, rowH + 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(fonteValor + 0.5);
        doc.setTextColor(40, 40, 40);
        doc.text('Natureza orçamentária', margin + 1.5, y + 4.2);
        colunas.forEach((c, i) => {
          const x = xDireita(i);
          doc.text(c === '__total' ? 'Total' : rotuloMesCurto(c), x, y + 4.2, { align: 'right' });
        });
        y += rowH + 1;
      };

      const linha = (
        rotulo: string,
        valores: Record<string, number>,
        total: number,
        estilo: 'grupo' | 'linha' | 'total'
      ) => {
        if (y + rowH > pageH - 12) {
          doc.addPage();
          y = cabecalho(p);
          desenharCabecalhoTabela();
        }
        if (estilo !== 'linha') {
          doc.setFillColor(estilo === 'total' ? 220 : 245, estilo === 'total' ? 220 : 245, estilo === 'total' ? 220 : 245);
          doc.rect(margin, y, larguraTabela, rowH, 'F');
        }
        doc.setFont('helvetica', estilo === 'linha' ? 'normal' : 'bold');
        doc.setFontSize(fonteValor);
        doc.setTextColor(30, 30, 30);
        const texto = doc.splitTextToSize(estilo === 'linha' ? `   ${rotulo}` : rotulo, natW - 2)[0] as string;
        doc.text(texto, margin + 1.5, y + 3.7);
        colunas.forEach((c, i) => {
          const v = c === '__total' ? total : valores[c] ?? 0;
          const x = xDireita(i);
          doc.text(Math.abs(v) < 0.005 ? '—' : brl(v), x, y + 3.7, { align: 'right' });
        });
        doc.setDrawColor(225, 225, 225);
        doc.line(margin, y + rowH, margin + larguraTabela, y + rowH);
        y += rowH;
      };

      desenharCabecalhoTabela();
      for (const g of dados.grupos) {
        const unicaIgual = g.linhas.length === 1 && g.linhas[0].natureza === g.label;
        if (unicaIgual) {
          linha(g.label, g.subtotalPorMes, g.subtotal, 'grupo');
          continue;
        }
        linha(g.label, g.subtotalPorMes, g.subtotal, 'grupo');
        for (const l of g.linhas) linha(l.natureza, l.porMes, l.total, 'linha');
      }
      linha('Total do mês', dados.totalPorMes, dados.total, 'total');
    }
  }

  // Rodapé com empresa, data e página.
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 120);
    doc.text(`${EXPORT_COMPANY} · Gerado em ${geradoEm}`, margin, pageH - 5);
    doc.text(`Página ${i} de ${paginas}`, pageW - margin, pageH - 5, { align: 'right' });
  }

  const nomeArquivo =
    inputs.length === 1
      ? `historico-naturezas-${inputs[0].contrato.replace(/[^\w\d-]+/g, '-').replace(/-+/g, '-').toLowerCase()}.pdf`
      : `historico-naturezas-${inputs.length}-contratos.pdf`;
  doc.save(nomeArquivo);
}
