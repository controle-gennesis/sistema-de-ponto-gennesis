import type jsPDF from 'jspdf';
import {
  exportControleGeralContratosPdf,
  type ExportControleGeralContratosPdfInput,
} from '@/lib/exportControleGeralContratosPdf';
import { DIMENSOES, type ResumoFolha } from '@/lib/previaFolhaResumo';
import type { Grupo as GrupoBoletos } from '@/components/controladoria/BoletosViews';
import {
  ccPreenchido,
  formatarValor,
  totalDaPergunta,
  type GrupoCc,
  type Pergunta,
  type Relatorio,
} from '@/components/controladoria/PrevisaoObraViews';

/**
 * PDF completo do Controle Gennesis: Custo e Faturamento (mesma tabela do módulo), Folha de Pagamento
 * (por empresa, polo e centro de custo, com os eventos), Previsão de Custo Boletos (mês a mês) e
 * Previsão de Custo em Obra (totais e respostas) e Combustível (gasto por contrato). Só o logo da Gennesis.
 */
export type ControleGennesisPdfInput = {
  /** Card do total do mês (folha + previsão de custo em obra + boletos + combustível). */
  totalMes: { periodo: string; linhas: { rotulo: string; valor: number }[]; total: number };
  custo: { periodo: string; dados: ExportControleGeralContratosPdfInput | null; aviso?: string };
  folha: { periodo: string; resumo: ResumoFolha | null; aviso?: string };
  boletos: { periodo: string; hoje: string; grupos: GrupoBoletos[]; aviso?: string };
  obra: {
    periodo: string;
    perguntas: Pergunta[];
    totaisDoPeriodo: Relatorio[];
    grupos: GrupoCc[];
    noPeriodo: (r: Relatorio) => boolean;
    aviso?: string;
  };
  combustivel: {
    periodo: string;
    linhas: { contrato: string; valor: number; litros: number; qtd: number }[];
    valor: number;
    litros: number;
    qtd: number;
    precoMedio: number;
    aviso?: string;
  };
};

const BRAND_RED: [number, number, number] = [185, 28, 28];
const HEAD_BG: [number, number, number] = [209, 213, 219];
const ROW_ALT: [number, number, number] = [248, 249, 250];
const TOTAL_BG: [number, number, number] = [241, 245, 249];
const SUB_BG: [number, number, number] = [255, 251, 235];
const MUTED: [number, number, number] = [75, 85, 99];
const BLACK: [number, number, number] = [0, 0, 0];
const FOOTER_RESERVE = 14;
const ROW_H = 6;

type Col = { label: string; width: number; align?: 'left' | 'right' | 'center' };
type Linha = { cells: string[]; estilo?: 'total' | 'sub' | 'evento' };

const brl = (v: number) => (v < 0 ? '- ' : '') + 'R$ ' + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : '—');
const semCodigo = (v: string) => v.replace(/^\s*[A-Z0-9]{1,6}\s+-\s+/i, '').trim();

function bottom(doc: jsPDF, margin: number) {
  return doc.internal.pageSize.getHeight() - margin - FOOTER_RESERVE;
}

function garantir(doc: jsPDF, y: number, margin: number, altura: number): number {
  if (y + altura <= bottom(doc, margin)) return y;
  doc.addPage();
  return margin;
}

function cortar(doc: jsPDF, texto: string, largura: number): string {
  if (doc.getTextWidth(texto) <= largura) return texto;
  let t = texto;
  while (t.length > 1 && doc.getTextWidth(t + '…') > largura) t = t.slice(0, -1);
  return t + '…';
}

/** Título de seção (nova página quando não cabe). */
function tituloSecao(doc: jsPDF, y: number, margin: number, titulo: string, periodo: string, novaPagina: boolean): number {
  if (novaPagina) {
    doc.addPage();
    y = margin;
  }
  y = garantir(doc, y, margin, 20);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...BRAND_RED);
  doc.text(titulo, margin, y + 4);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text(periodo, margin, y + 9);
  return y + 13;
}

function subtitulo(doc: jsPDF, y: number, margin: number, texto: string, direita?: string): number {
  y = garantir(doc, y, margin, 16);
  const largura = doc.internal.pageSize.getWidth() - margin * 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...BLACK);
  doc.text(cortar(doc, texto, largura - 60), margin, y + 4);
  if (direita) doc.text(direita, margin + largura, y + 4, { align: 'right' });
  return y + 7;
}

function aviso(doc: jsPDF, y: number, margin: number, texto: string): number {
  y = garantir(doc, y, margin, 8);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text(texto, margin, y + 3);
  return y + 8;
}

/** Tabela simples com cabeçalho repetido a cada página. */
function tabela(doc: jsPDF, y: number, margin: number, cols: Col[], linhas: Linha[]): number {
  const largura = doc.internal.pageSize.getWidth() - margin * 2;
  const soma = cols.reduce((s, c) => s + c.width, 0);
  const ws = cols.map((c) => (c.width / soma) * largura);
  const xs = ws.map((_, i) => margin + ws.slice(0, i).reduce((s, w) => s + w, 0));

  const cabecalho = (yy: number) => {
    doc.setFillColor(...HEAD_BG);
    doc.rect(margin, yy, largura, ROW_H, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...BLACK);
    cols.forEach((c, i) => {
      const x = c.align === 'right' ? xs[i] + ws[i] - 1.5 : c.align === 'center' ? xs[i] + ws[i] / 2 : xs[i] + 1.5;
      doc.text(cortar(doc, c.label, ws[i] - 3), x, yy + 4, { align: c.align ?? 'left' });
    });
    return yy + ROW_H;
  };

  y = garantir(doc, y, margin, ROW_H * 2);
  y = cabecalho(y);
  linhas.forEach((l, n) => {
    if (y + ROW_H > bottom(doc, margin)) {
      doc.addPage();
      y = cabecalho(margin);
    }
    const bg = l.estilo === 'total' ? TOTAL_BG : l.estilo === 'sub' ? SUB_BG : n % 2 === 1 ? ROW_ALT : null;
    if (bg) {
      doc.setFillColor(...bg);
      doc.rect(margin, y, largura, ROW_H, 'F');
    }
    doc.setFont('helvetica', l.estilo === 'total' || l.estilo === 'sub' ? 'bold' : 'normal');
    doc.setFontSize(l.estilo === 'evento' ? 7 : 7.5);
    doc.setTextColor(...(l.estilo === 'evento' ? MUTED : BLACK));
    l.cells.forEach((cell, i) => {
      const c = cols[i];
      const recuo = l.estilo === 'evento' && i === 0 ? 5 : 1.5;
      const x = c.align === 'right' ? xs[i] + ws[i] - 1.5 : c.align === 'center' ? xs[i] + ws[i] / 2 : xs[i] + recuo;
      doc.text(cortar(doc, cell, ws[i] - recuo - 1.5), x, y + 4, { align: c.align ?? 'left' });
    });
    y += ROW_H;
  });
  return y + 4;
}

function secaoTotalMes(doc: jsPDF, y: number, margin: number, t: ControleGennesisPdfInput['totalMes']): number {
  y = tituloSecao(doc, y, margin, 'Total do mês', `${t.periodo} — folha + previsão de custo em obra + boletos vencidos e a vencer no mês + combustível`, false);
  y = tabela(
    doc,
    y,
    margin,
    [{ label: 'Parcela', width: 70 }, { label: 'Valor', width: 20, align: 'right' }],
    [...t.linhas.map((l) => ({ cells: [l.rotulo, brl(l.valor)] })), { cells: ['Total do mês', brl(t.total)], estilo: 'total' as const }]
  );
  return y + 2;
}

function secaoFolha(doc: jsPDF, y: number, margin: number, f: ControleGennesisPdfInput['folha']): number {
  y = tituloSecao(doc, y, margin, 'Folha de Pagamento', f.periodo, true);
  if (!f.resumo) return aviso(doc, y, margin, f.aviso || 'Sem dados da folha.');
  for (const d of DIMENSOES) {
    const dados = f.resumo[d.key];
    y = subtitulo(doc, y, margin, d.aba, `${dados.colaboradores.toLocaleString('pt-BR')} colaboradores · ${brl(dados.resultado)}`);
    const linhas: Linha[] = [];
    for (const l of dados.linhas) {
      linhas.push({
        cells: [l.nome, l.colaboradores.toLocaleString('pt-BR'), brl(l.resultado), `${l.pct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`],
        estilo: 'sub',
      });
      for (const e of l.eventos) {
        linhas.push({ cells: [`${e.tipo === 'P' ? 'Provento' : 'Desconto'} · ${semCodigo(e.nome)}`, '', brl(e.valor), ''], estilo: 'evento' });
      }
    }
    linhas.push({ cells: ['Total', dados.colaboradores.toLocaleString('pt-BR'), brl(dados.resultado), '100,0%'], estilo: 'total' });
    y = tabela(
      doc,
      y,
      margin,
      [
        { label: d.coluna, width: 60 },
        { label: 'Colaboradores', width: 12, align: 'center' },
        { label: 'Resultado da folha', width: 16, align: 'right' },
        { label: '% do total', width: 10, align: 'right' },
      ],
      linhas
    );
  }
  return y;
}

function secaoBoletos(doc: jsPDF, y: number, margin: number, b: ControleGennesisPdfInput['boletos']): number {
  y = tituloSecao(doc, y, margin, 'Previsão de Custo Boletos', b.periodo, true);
  if (b.aviso) return aviso(doc, y, margin, b.aviso);
  if (!b.grupos.length) return aviso(doc, y, margin, 'Nenhum boleto vencido ou a vencer.');
  const total = b.grupos.reduce((s, g) => s + g.total, 0);
  const resumo: Linha[] = b.grupos.map((g) => ({ cells: [g.titulo, String(g.boletos.length), brl(g.total)] }));
  resumo.push({ cells: ['Total', String(b.grupos.reduce((s, g) => s + g.boletos.length, 0)), brl(total)], estilo: 'total' });
  y = subtitulo(doc, y, margin, 'Resumo mês a mês');
  y = tabela(doc, y, margin, [{ label: 'Grupo', width: 60 }, { label: 'Boletos', width: 12, align: 'center' }, { label: 'Valor', width: 20, align: 'right' }], resumo);

  for (const g of b.grupos) {
    y = subtitulo(doc, y, margin, g.tipo === 'mes' ? `Vencimento ${g.titulo}` : g.titulo, brl(g.total));
    const porCc = new Map<string, { qtd: number; total: number }>();
    for (const x of g.boletos) {
      const k = x.centroCusto || 'Sem centro de custo';
      const a = porCc.get(k) ?? { qtd: 0, total: 0 };
      a.qtd += 1;
      a.total += x.valor;
      porCc.set(k, a);
    }
    y = tabela(
      doc,
      y,
      margin,
      [{ label: 'Centro de custo', width: 60 }, { label: 'Boletos', width: 12, align: 'center' }, { label: 'Subtotal', width: 20, align: 'right' }],
      [...porCc.entries()].sort((p, q) => q[1].total - p[1].total).map(([cc, a]) => ({ cells: [cc.toUpperCase(), String(a.qtd), brl(a.total)] }))
    );
    y = tabela(
      doc,
      y,
      margin,
      [
        { label: 'Vencimento', width: 11 },
        { label: 'Fornecedor', width: 34 },
        { label: 'Centro de custo', width: 30 },
        { label: 'OC', width: 9 },
        { label: 'NF', width: 9 },
        { label: 'Condição', width: 14 },
        { label: 'Valor', width: 14, align: 'right' },
      ],
      g.boletos.map((x) => ({
        cells: [dataBr(x.vencimento), x.fornecedor || '—', (x.centroCusto || '—').toUpperCase(), x.oc || '—', x.nf || '—', x.condicaoPagamento || '—', brl(x.valor)],
      }))
    );
  }
  return y;
}

function secaoObra(doc: jsPDF, y: number, margin: number, o: ControleGennesisPdfInput['obra']): number {
  y = tituloSecao(doc, y, margin, 'Previsão de Custo em Obra', o.periodo, true);
  if (o.aviso) return aviso(doc, y, margin, o.aviso);
  const valorTotal = (p: Pergunta, rel: Relatorio[]) => {
    const t = p.numerica ? totalDaPergunta(p, rel) : null;
    return t ? formatarValor(t.valor, p.tipo) + (p.tipo === 'percent' ? ' (média)' : '') : '—';
  };
  const colsTotais: Col[] = [{ label: 'Pergunta', width: 70 }, { label: 'Total', width: 20, align: 'right' }];

  y = subtitulo(doc, y, margin, 'Total de todos os contratos', `${o.totaisDoPeriodo.length} relatório(s)`);
  y = tabela(doc, y, margin, colsTotais, o.perguntas.map((p) => ({ cells: [p.titulo, valorTotal(p, o.totaisDoPeriodo)] })));

  // Situação de cada centro de custo na competência escolhida.
  const situacao = o.grupos.map((cc) => ({ cc, ok: ccPreenchido(cc, o.noPeriodo) }));
  if (situacao.length) {
    const feitos = situacao.filter((s) => s.ok).length;
    y = subtitulo(doc, y, margin, 'Preenchimento por centro de custo', `${feitos} de ${situacao.length} preenchidos`);
    y = tabela(
      doc,
      y,
      margin,
      [{ label: 'Centro de custo', width: 70 }, { label: `Situação (${o.periodo})`, width: 20, align: 'center' }],
      situacao.map((s) => ({ cells: [s.cc.label, s.ok ? 'Preenchido' : 'Não preenchido'] }))
    );
  }

  for (const { cc, ok } of situacao) {
    y = garantir(doc, y, margin, 30);
    y = subtitulo(doc, y, margin, cc.label, ok ? 'Preenchido' : 'Não preenchido');
    for (const ct of cc.contratos) {
      const doPeriodo = ct.relatorios.filter(o.noPeriodo);
      y = subtitulo(
        doc,
        y,
        margin,
        `Total do contrato ${ct.contractName}${ct.contractNumber ? ` nº ${ct.contractNumber}` : ''}`,
        `${doPeriodo.length} relatório(s)`
      );
      y = tabela(doc, y, margin, colsTotais, o.perguntas.map((p) => ({ cells: [p.titulo, valorTotal(p, doPeriodo)] })));
    }
    for (const mes of cc.meses) {
      for (const r of mes.relatorios) {
        y = subtitulo(doc, y, margin, `Competência ${mes.label} · ${r.contractName}`, `Preenchido por ${r.responsavel || '—'}`);
        y = tabela(
          doc,
          y,
          margin,
          [{ label: 'Pergunta', width: 55 }, { label: 'Resposta', width: 35, align: 'right' }],
          o.perguntas.map((p) => {
            const resp = r.respostas[p.key];
            const txt = typeof resp?.valor === 'number' ? formatarValor(resp.valor, p.tipo) : resp?.resposta || '—';
            return { cells: [p.titulo, resp?.complemento ? `${txt} (${resp.complemento})` : txt] };
          })
        );
      }
    }
  }
  return y;
}

function secaoCombustivel(doc: jsPDF, y: number, margin: number, c: ControleGennesisPdfInput['combustivel']): number {
  y = tituloSecao(doc, y, margin, 'Combustível', `${c.periodo} — abastecimentos concluídos (litros × preço do litro)`, true);
  if (c.aviso) return aviso(doc, y, margin, c.aviso);
  if (!c.linhas.length) return aviso(doc, y, margin, 'Nenhum abastecimento concluído nesse período.');
  const litros = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L`;
  const preco = c.precoMedio.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 3, maximumFractionDigits: 3 });
  y = subtitulo(doc, y, margin, 'Gasto por contrato', `${c.qtd} abastecimento(s) · preço médio ${preco}/L`);
  const pct = (v: number) => `${(c.valor > 0 ? (v / c.valor) * 100 : 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  return tabela(
    doc,
    y,
    margin,
    [
      { label: 'Contrato', width: 50 },
      { label: 'Abastecimentos', width: 12, align: 'center' },
      { label: 'Litros', width: 12, align: 'right' },
      { label: 'Gasto', width: 16, align: 'right' },
      { label: '% do total', width: 10, align: 'right' },
    ],
    [
      ...c.linhas.map((l) => ({ cells: [l.contrato, String(l.qtd), litros(l.litros), brl(l.valor), pct(l.valor)] })),
      { cells: ['Total', String(c.qtd), litros(c.litros), brl(c.valor), '100,0%'], estilo: 'total' as const },
    ]
  );
}

export async function exportControleGennesisPdf(input: ControleGennesisPdfInput): Promise<void> {
  const base: ExportControleGeralContratosPdfInput = input.custo.dados ?? {
    groups: [],
    contractCount: 0,
    grandSummary: {
      faturamento: 0,
      liquido: 0,
      recebido: 0,
      contaVinculada: null,
      tetoOrcamentario: 0,
      gastos: 0,
      tetoMinusGasto: null,
      gastoTetoPercent: '—',
      lucroLiquido: 0,
      gastoFatPercent: '—',
      gastoRecPercent: '—',
    },
  };
  await exportControleGeralContratosPdf({
    ...base,
    title: 'Controle Gennesis',
    sectionTitle: `Custo e Faturamento — ${input.custo.periodo}`,
    emptyNote: input.custo.dados ? undefined : input.custo.aviso || 'Custo e Faturamento ainda não carregou.',
    prependSections: (doc, y, margin) => secaoTotalMes(doc, y, margin, input.totalMes),
    appendSections: (doc, y, margin) => {
      y = secaoFolha(doc, y, margin, input.folha);
      y = secaoBoletos(doc, y, margin, input.boletos);
      y = secaoObra(doc, y, margin, input.obra);
      return secaoCombustivel(doc, y, margin, input.combustivel);
    },
  });
}
