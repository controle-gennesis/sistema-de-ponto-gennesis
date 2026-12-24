import type { MedicoesOrcamento } from './OrcamentoMedicoesBoletimPainel';

/**
 * Memória de Medições: o que é medido em cada boletim (BM) é lançado por LINHA do memorial de cálculo do item
 * (ex.: «Engenheiro civil - execução» e «Engenheiro civil - orçamentista»). A aba Medições só mostra a soma.
 */

/** Linha do memorial de cálculo de um item (a posição `idx` é a da lista de linhas do memorial). */
export type LinhaMemorialMedicao = {
  idx: number;
  descricao: string;
  /** Texto da coluna «Detalhes» da linha no memorial de cálculo. */
  detalhes?: string;
  /** Quantidade da linha no memorial de cálculo (o máximo que pode ser medido nela). */
  qtd: number;
};

/** `qtdLinha[itemKey][idx da linha][boletimId]`. */
export type QtdPorLinha = Record<string, Record<string, number>>;

const EPS = 1e-6;

/**
 * Medições lançadas antes desta aba (quantidade por item): espalha o valor de cada boletim pelas linhas do
 * memorial, na ordem, até a quantidade de cada uma; o que sobrar fica na última. Assim os totais não mudam.
 */
export function distribuirLegado(
  linhas: LinhaMemorialMedicao[],
  legado: Record<string, number>
): QtdPorLinha {
  const out: QtdPorLinha = {};
  if (linhas.length === 0) return out;
  for (const [bmId, total] of Object.entries(legado)) {
    if (!(total > 0)) continue;
    let resta = total;
    linhas.forEach((ln, i) => {
      const ultima = i === linhas.length - 1;
      const parte = ultima ? resta : Math.min(resta, Math.max(0, ln.qtd));
      if (parte > EPS) {
        (out[String(ln.idx)] ??= {})[bmId] = parte;
        resta -= parte;
      }
    });
  }
  return out;
}

/** Medido por linha de um item: o que foi lançado na memória ou, se ainda não houve lançamento, o legado distribuído. */
export function qtdPorLinhaDoItem(
  itemKey: string,
  linhas: LinhaMemorialMedicao[],
  medicoes: MedicoesOrcamento
): QtdPorLinha {
  const guardado = medicoes.qtdLinha?.[itemKey];
  if (guardado) return guardado;
  const legado = medicoes.qtd[itemKey];
  if (legado && linhas.length > 0) return distribuirLegado(linhas, legado);
  return {};
}

/**
 * Medições "efetivas": a quantidade de cada item em cada boletim é a soma das linhas da Memória de Medições.
 * Item sem memorial fica zerado (não se mede direto no item).
 */
export function medicoesComQtdDaMemoria(
  medicoes: MedicoesOrcamento,
  linhasPorItem: Record<string, LinhaMemorialMedicao[]>
): MedicoesOrcamento {
  const qtd: MedicoesOrcamento['qtd'] = {};
  const qtdLinha: NonNullable<MedicoesOrcamento['qtdLinha']> = {};
  for (const [key, linhas] of Object.entries(linhasPorItem)) {
    if (linhas.length === 0) continue;
    const porLinha = qtdPorLinhaDoItem(key, linhas, medicoes);
    qtdLinha[key] = porLinha;
    const soma: Record<string, number> = {};
    for (const porBm of Object.values(porLinha)) {
      for (const [bmId, q] of Object.entries(porBm)) soma[bmId] = (soma[bmId] ?? 0) + (q || 0);
    }
    const limpa: Record<string, number> = {};
    for (const [bmId, q] of Object.entries(soma)) if (Math.abs(q) > EPS) limpa[bmId] = q;
    if (Object.keys(limpa).length) qtd[key] = limpa;
  }
  return { ...medicoes, qtd, qtdLinha };
}

/** Confere se lançar `valor` na linha cabe na quantidade da linha e na do item. Devolve a mensagem de erro, se não couber. */
export function validarLancamentoLinha(args: {
  linhas: LinhaMemorialMedicao[];
  porLinha: QtdPorLinha;
  idx: number;
  bmId: string;
  valor: number;
  qtdItem: number;
}): string | null {
  const { linhas, porLinha, idx, bmId, valor, qtdItem } = args;
  const linha = linhas.find((l) => l.idx === idx);
  if (!linha) return 'Linha do memorial não encontrada.';
  if (valor < 0) return 'A quantidade medida não pode ser negativa.';
  const outrosBm = Object.entries(porLinha[String(idx)] ?? {})
    .filter(([id]) => id !== bmId)
    .reduce((s, [, q]) => s + (q || 0), 0);
  const maxLinha = Math.max(0, linha.qtd - outrosBm);
  if (valor - maxLinha > EPS) {
    return `Passa da quantidade desta linha (${fmt(linha.qtd)}). Ainda dá para medir até ${fmt(maxLinha)} neste boletim.`;
  }
  let totalItem = 0;
  for (const [i, porBm] of Object.entries(porLinha)) {
    for (const [id, q] of Object.entries(porBm)) {
      if (i === String(idx) && id === bmId) continue;
      totalItem += q || 0;
    }
  }
  if (totalItem + valor - qtdItem > EPS) {
    return `Passa da quantidade do item (${fmt(qtdItem)}).`;
  }
  return null;
}

const fmt = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 4 });
