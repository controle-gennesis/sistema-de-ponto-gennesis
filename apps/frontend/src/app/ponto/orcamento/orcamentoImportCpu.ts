/**
 * Leitor do orçamento em Excel com abas SINTÉTICA + MEMORIAL DE CÁLCULO + CPU (próprias e banco de dados).
 * Traz as composições (analítico), a memória e o desconto por insumo e renumera os itens em sequência.
 */
import * as XLSX from 'xlsx';
import type { ItemServico, LinhaAnaliticoComposicao, ServicoPadrao } from './OrcamentoPageView';
import type { DimensoesItem, LinhaMedicao, RotulosColunasMedicao, TipoUnidadeFormula } from './orcamentoMedicaoTypes';

/** Numeração da planilha: `s:<serviço>`, `b:<blocoKey>` (vazio = sem número) e `<itemKey>`. */
export type NumeracaoPlanilha = Record<string, string>;

/** Item citado numa pendência: número da planilha e o que ele passou a ser no sistema. */
export type ItemPendenciaImportacao = {
  numeroPlanilha: string;
  numeroSistema: string;
  codigo: string;
  banco: string;
  descricao: string;
  detalhe?: string;
};

/** Ponto da planilha que a pessoa precisa conferir depois da importação. */
export type PendenciaImportacao = {
  tipo: 'sem_composicao' | 'memoria_diferente' | 'desconto_diferente' | 'total_diferente';
  itens: ItemPendenciaImportacao[];
  /** Texto próprio (quando não há lista de itens). */
  mensagem?: string;
};

export type OrcamentoCpuImportado = {
  servicos: ServicoPadrao[];
  quantidadesPorItem: Record<string, number>;
  dimensoesPorItem: Record<string, DimensoesItem>;
  observacoesPorItem: Record<string, string>;
  numeracao: NumeracaoPlanilha;
  /** Chaves `<itemKey>|insumo|<i>` (ou `<itemKey>`) que não recebem o desconto. */
  insumosSemDesconto: string[];
  descontoPercentual: string;
  bdiPercentual: string;
  descricao: string;
  osNumeroPasta: string;
  avisos: string[];
  pendencias: PendenciaImportacao[];
};

type Linha = unknown[];

/**
 * Numera tudo em sequência, sem os saltos da planilha (2.1.3, 2.1.5 → 2.1.3, 2.1.4).
 * Roda depois de casar composições e memória, que são localizadas pelo número original.
 */
function renumerarEmSequencia(servicos: ServicoPadrao[], numeracao: NumeracaoPlanilha): void {
  servicos.forEach((servico, i) => {
    const main = i + 1;
    numeracao[`s:${servico.nome}`] = String(main);
    // Todo bloco tem subtítulo: o que a planilha não traz leva o nome do próprio serviço.
    servico.subtitulos.forEach((bloco, b) => {
      const blocoKey = `${servico.id}|${bloco.id}`;
      const numeroBloco = `${main}.${b + 1}`;
      numeracao[`b:${blocoKey}`] = numeroBloco;
      bloco.itens.forEach((item, k) => {
        numeracao[`${blocoKey}|${item.chave}`] = `${numeroBloco}.${k + 1}`;
      });
    });
  });
}

/** Número de cada serviço: o da importação; serviços acrescentados depois continuam a sequência. */
export function numerarServicos(
  blocos: ReadonlyArray<{ servicoNome: string }>,
  numeracao?: NumeracaoPlanilha
): Map<string, number> {
  const out = new Map<string, number>();
  const daPlanilha = blocos.map((b) => Number(numeracao?.[`s:${b.servicoNome}`]) || 0);
  let proximo = Math.max(0, ...daPlanilha);
  blocos.forEach((b, i) => {
    if (!out.has(b.servicoNome)) out.set(b.servicoNome, daPlanilha[i] || ++proximo);
  });
  return out;
}

/** Número do subtítulo; vazio quando os itens ficam direto no serviço (3.1, 3.2…). */
export function numeroDoBloco(
  numeracao: NumeracaoPlanilha | undefined,
  blocoKey: string,
  main: number,
  subIdx: number
): string {
  return numeracao?.[`b:${blocoKey}`] ?? `${main}.${subIdx}`;
}

/** Número do item: o da planilha, ou a posição dentro do subtítulo. */
export function numeroDoItem(
  numeracao: NumeracaoPlanilha | undefined,
  itemKey: string,
  numeroBloco: string,
  main: number,
  posicao: number
): string {
  return numeracao?.[itemKey] ?? `${numeroBloco || main}.${posicao}`;
}

export function parseNumeracaoPlanilha(raw: unknown): NumeracaoPlanilha | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const entradas = Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string');
  return entradas.length ? comSubtituloEmTodoBloco(Object.fromEntries(entradas)) : undefined;
}

/**
 * Orçamentos importados antes de todo bloco ter subtítulo guardaram `b:` vazio e os itens direto no
 * serviço (9.1, 9.2). Renumera o serviço afetado para 9.1 (subtítulo) → 9.1.1, 9.1.2.
 */
function comSubtituloEmTodoBloco(numeracao: NumeracaoPlanilha): NumeracaoPlanilha {
  const semNumero = Object.keys(numeracao).filter((k) => k.startsWith('b:') && !numeracao[k]);
  if (!semNumero.length) return numeracao;
  const comparar = (a: string, b: string) => numeracao[a].localeCompare(numeracao[b], 'pt-BR', { numeric: true });
  const out = { ...numeracao };
  for (const servicoId of new Set(semNumero.map((k) => k.slice(2).split('|')[0]))) {
    const blocos = new Map<string, string[]>();
    const itens = Object.keys(numeracao)
      .filter((k) => k.startsWith(`${servicoId}|`))
      .sort(comparar);
    for (const k of itens) {
      const blocoKey = k.split('|').slice(0, 2).join('|');
      blocos.set(blocoKey, [...(blocos.get(blocoKey) ?? []), k]);
    }
    const main = itens.length ? numeracao[itens[0]].split('.')[0] : '';
    Array.from(blocos).forEach(([blocoKey, chaves], b) => {
      out[`b:${blocoKey}`] = `${main}.${b + 1}`;
      chaves.forEach((k, i) => {
        out[k] = `${main}.${b + 1}.${i + 1}`;
      });
    });
  }
  return out;
}

const texto = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim();
const normal = (v: unknown): string =>
  texto(v)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const numero = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const percentual = (v: number): string => String(Math.round(v * 1000000) / 10000).replace('.', ',');
const moeda = (v: number): string => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const linhasDaAba = (wb: XLSX.WorkBook, nome: string): Linha[] =>
  XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, defval: '', raw: true }) as Linha[];

/** Aba com o cabeçalho ITEM / DESCRIÇÃO / QUANTIDADE nas primeiras linhas (a do orçamento). */
function abaTemCabecalhoDoOrcamento(wb: XLSX.WorkBook, nome: string): boolean {
  return linhasDaAba(wb, nome)
    .slice(0, 60)
    .some((r) => {
      const c = r.map(normal);
      // Orçamento: ITEM, CÓDIGO, DESCRIÇÃO e QUANTIDADE (um cronograma ou resumo não tem CÓDIGO).
      return (
        c.includes('item') &&
        c.some((x) => x.startsWith('codigo')) &&
        c.some((x) => x.startsWith('descri')) &&
        c.some((x) => x.startsWith('quant'))
      );
    });
}

function nomesDasAbas(wb: XLSX.WorkBook) {
  const memorial = wb.SheetNames.find((n) => normal(n).includes('memor'));
  const cpus = wb.SheetNames.filter((n) => /^cpu\b/.test(normal(n)));
  // A aba do orçamento nem sempre se chama «sintética» (ex.: «ORÇAMENTO - 5º PAVIMENTO»).
  const sintetica =
    wb.SheetNames.find((n) => normal(n).includes('sintetic')) ??
    wb.SheetNames.find((n) => n !== memorial && !cpus.includes(n) && normal(n).includes('orcament') && abaTemCabecalhoDoOrcamento(wb, n)) ??
    wb.SheetNames.find((n) => n !== memorial && !cpus.includes(n) && abaTemCabecalhoDoOrcamento(wb, n));
  return { sintetica, memorial, cpus };
}

export function planilhaTemFormatoCpu(wb: XLSX.WorkBook): boolean {
  const { sintetica, cpus } = nomesDasAbas(wb);
  return !!sintetica && cpus.length > 0;
}

type CpuItem = {
  linhas: LinhaAnaliticoComposicao[];
  semDesconto: boolean[];
};

/** Cada bloco começa numa linha «<item> | Código | Banco | Descrição | …». */
function lerCpus(wb: XLSX.WorkBook, abas: string[]): Map<string, CpuItem> {
  const out = new Map<string, CpuItem>();
  // Próprias primeiro: é a ordem em que as fórmulas da planilha procuram.
  const ordenadas = [...abas].sort((a) => (normal(a).includes('propri') ? -1 : 1));
  for (const aba of ordenadas) {
    const rows = linhasDaAba(wb, aba);
    for (let i = 0; i < rows.length; i++) {
      const cab = rows[i].map(normal);
      const item = texto(rows[i][0]);
      if (cab[1] !== 'codigo' || !/^\d/.test(item) || out.has(item)) continue;

      const iQuant = cab.findIndex((c) => c.startsWith('quant'));
      const iValor = cab.findIndex((c, k) => k > iQuant && c.startsWith('valor unit') && !c.includes('total'));
      const iTotal = cab.findIndex((c, k) => k > iQuant && (c === 'total' || c === 'valor unit. total'));
      const iSemDesc = cab.findIndex((c) => c.startsWith('itens sem desconto'));
      const iTipo = cab.indexOf('tipo');
      if (iQuant < 0 || iTotal < 0) continue;

      const cpu: CpuItem = { linhas: [], semDesconto: [] };
      let principal = false;
      for (let j = i + 1; j < rows.length; j++) {
        const row = rows[j];
        if (normal(row[1]) === 'codigo' || row.every((c) => texto(c) === '')) break;
        const tipoLinha = normal(row[0]);
        if (!tipoLinha.startsWith('composicao') && !tipoLinha.startsWith('insumo')) continue;
        // A primeira «Composição» é a própria composição do item.
        if (!principal && tipoLinha === 'composicao') {
          principal = true;
          continue;
        }
        const descricao = texto(row[3]);
        if (!descricao) continue;
        const tipo = normal(row[iTipo]);
        const desc = normal(descricao);
        const maoDeObra =
          tipo.includes('mao de obra') ||
          desc.includes('com encargos complementares') ||
          /^(servente|pedreiro|ajudante|pintor|eletricista|encanador|carpinteiro)\b/.test(desc);
        const quantidade = numero(row[iQuant]);
        const precoUnitario = numero(row[iValor]);
        const total = numero(row[iTotal]) || quantidade * precoUnitario;
        cpu.linhas.push({
          categoria: maoDeObra ? 'MÃO DE OBRA' : 'MATERIAL',
          descricao,
          unidade: texto(row[iQuant - 1]) || 'un',
          quantidade,
          precoUnitario,
          total,
          codigo: texto(row[1]) || undefined,
          banco: texto(row[2]) || undefined,
          tipoLabel: tipoLinha.startsWith('insumo')
            ? 'Insumo'
            : tipoLinha.includes('auxiliar')
              ? 'Composição auxiliar'
              : 'Composição',
          oficial: true,
        });
        cpu.semDesconto.push(iSemDesc >= 0 && texto(row[iSemDesc]) !== '');
      }
      out.set(item, cpu);
    }
  }
  return out;
}

function tipoDaUnidade(unidade: string): TipoUnidadeFormula {
  const u = normal(unidade).replace(/[\s^*]/g, '').replace('²', '2').replace('³', '3');
  if (u === 'm3') return 'm3';
  if (u === 'm2') return 'm2';
  if (u === 'm') return 'm';
  return 'un';
}

/** Blocos «<item> | descrição | und», seguidos do cabeçalho C/L/H/… e das linhas de medição. */
function lerMemorial(wb: XLSX.WorkBook, aba: string): Map<string, DimensoesItem> {
  const rows = linhasDaAba(wb, aba);
  const out = new Map<string, DimensoesItem>();
  for (let i = 0; i + 1 < rows.length; i++) {
    const item = texto(rows[i][0]);
    const cab = rows[i + 1].map(texto);
    if (!/^\d+(\.\w+)+$/.test(item) || !normal(cab[1]).startsWith('descricao')) continue;

    const iSub = cab.findIndex((c) => normal(c) === 'subtotal');
    if (iSub < 0) continue;
    const iA = iSub - 2;
    const iV = iSub - 1;

    // Colunas de medida: pelo nome quando é C/L/H/N; as demais viram % / N renomeados ou detalhe.
    const medidas = cab.map((_, k) => k).filter((k) => k >= 2 && k < iA && cab[k]);
    const coluna: Partial<Record<'C' | 'L' | 'H' | 'N' | 'pct', number>> = {};
    for (const k of medidas) {
      const nome = cab[k].toUpperCase();
      if (nome === 'C' || nome === 'L' || nome === 'H' || nome === 'N') coluna[nome] = k;
      else if (nome === '%') coluna.pct = k;
    }
    const usadas = () => new Set(Object.values(coluna));
    for (const [campo, posicao] of [['H', 4], ['pct', 5], ['N', 7]] as const) {
      if (coluna[campo] == null && medidas.includes(posicao) && !usadas().has(posicao)) coluna[campo] = posicao;
    }
    const rotulos: RotulosColunasMedicao = {};
    for (const campo of ['C', 'L', 'H', 'N', 'pct'] as const) {
      const k = coluna[campo];
      if (k != null && cab[k] !== (campo === 'pct' ? '%' : campo)) rotulos[campo] = cab[k];
    }
    const extras = medidas.filter((k) => !usadas().has(k));

    const linhas: LinhaMedicao[] = [];
    let j = i + 2;
    for (; j < rows.length && texto(rows[j][0]) === ''; j++) {
      const row = rows[j];
      const descricao = texto(row[1]);
      const val = (k: number | undefined) => (k == null ? 0 : numero(row[k]));
      const temNumero = row.slice(2, iSub + 1).some((c) => typeof c === 'number' && c !== 0);
      if (!descricao && !temNumero) continue;
      const detalhes = extras
        .filter((k) => texto(row[k]) !== '')
        .map((k) => `${cab[k]}: ${typeof row[k] === 'number' ? (row[k] as number).toLocaleString('pt-BR') : texto(row[k])}`)
        .join(' · ');
      const base = { C: val(coluna.C), L: val(coluna.L), H: val(coluna.H), N: val(coluna.N), empolamento: val(coluna.pct) };
      if (!temNumero) {
        linhas.push({ ...base, descricao, cabecalhoSecao: true });
        continue;
      }
      linhas.push({
        ...base,
        descricao,
        ...(detalhes ? { detalhes } : {}),
        ...(numero(row[iA]) !== 0 ? { aManual: numero(row[iA]) } : {}),
        ...(numero(row[iV]) !== 0 ? { vManual: numero(row[iV]) } : {}),
        // O subtotal da planilha é o que vale (inclui descontos, trocas, meses…).
        subtotalManual: numero(row[iSub]),
      });
    }
    if (linhas.length > 0) {
      out.set(item, {
        tipoUnidade: tipoDaUnidade(texto(rows[i][2])),
        linhas,
        ...(Object.keys(rotulos).length > 0 ? { rotulosColunas: rotulos } : {}),
      });
    }
    i = j - 1;
  }
  return out;
}

/** Valor à direita (ou depois dos dois-pontos) de um rótulo do cabeçalho da planilha. */
function valorDoCabecalho(rows: Linha[], rotulo: string, ate: number): unknown {
  for (const row of rows.slice(0, ate)) {
    for (let c = 0; c < row.length; c++) {
      const cel = texto(row[c]);
      if (!normal(cel).startsWith(rotulo)) continue;
      const depois = cel.slice(cel.indexOf(':') + 1).trim();
      if (cel.includes(':') && depois) return depois;
      return row.slice(c + 1, c + 4).find((v) => texto(v) !== '') ?? '';
    }
  }
  return '';
}

const bancoProprio = (banco: unknown): boolean => normal(banco).startsWith('proprio');

/**
 * Regra dos orçamentos do CONFEA 508 e 516: quem decide é o banco de cada insumo. Insumo de banco
 * (SINAPI, SBC…) fica marcado, mesmo dentro de composição própria; insumo Próprio fica desmarcado.
 * Sem analítico, vale o banco do próprio item.
 */
function semDescontoPorBanco(
  servicos: ServicoPadrao[],
  insumosDoItem: (item: ItemServico) => ReadonlyArray<{ banco?: string }> = (item) => item.analiticoLinhas ?? []
): string[] {
  const out: string[] = [];
  for (const servico of servicos) {
    for (const bloco of servico.subtitulos) {
      for (const item of bloco.itens) {
        const itemKey = `${servico.id}|${bloco.id}|${item.chave}`;
        const insumos = insumosDoItem(item);
        if (insumos.length === 0 && bancoProprio(item.banco)) out.push(itemKey);
        insumos.forEach((insumo, i) => {
          // Insumo sem banco informado segue o da composição, como na grade.
          if (bancoProprio(insumo.banco ?? item.banco)) out.push(`${itemKey}|insumo|${i}`);
        });
      }
    }
  }
  return out;
}

/** Contratos cujos orçamentos seguem o padrão da planilha do CONFEA (508 e 516). */
export function ehContratoConfea(nome: string): boolean {
  return /confea\s*-?\s*(508|516)(?!\d)/.test(normal(nome));
}

/**
 * O mesmo padrão da importação por planilha para um orçamento que veio de outra origem (Orçafascio):
 * numeração em sequência com subtítulo em todo bloco e desconto decidido pelo banco de cada insumo.
 */
export function padraoConfea(
  servicos: ServicoPadrao[],
  insumosDoItem: (item: ItemServico) => ReadonlyArray<{ banco?: string }>
): { numeracao: NumeracaoPlanilha; insumosSemDesconto: string[] } {
  const numeracao: NumeracaoPlanilha = {};
  renumerarEmSequencia(servicos, numeracao);
  return { numeracao, insumosSemDesconto: semDescontoPorBanco(servicos, insumosDoItem) };
}

export function lerOrcamentoCpu(wb: XLSX.WorkBook): OrcamentoCpuImportado {
  const abas = nomesDasAbas(wb);
  const rows = linhasDaAba(wb, abas.sintetica!);
  const iCab = rows.findIndex((r) => {
    const c = r.map(normal);
    return c.includes('item') && c.some((x) => x.startsWith('descri')) && c.some((x) => x.startsWith('quant'));
  });
  if (iCab < 0) throw new Error('cabeçalho da aba sintética não encontrado');

  const cab = rows[iCab].map(normal);
  const col = (teste: (c: string) => boolean) => cab.findIndex(teste);
  const iItem = cab.indexOf('item');
  const iDesc = col((c) => c.startsWith('descri'));
  const iUnd = col((c) => c.startsWith('unid') || c === 'und');
  const iQtd = col((c) => c.startsWith('quant'));
  const iPu = col((c) => c.startsWith('preco unit') && !c.includes('desconto'));
  const iPuDesc = col((c) => c.startsWith('preco unit') && c.includes('desconto'));
  const iTotalDesc = col((c) => c.startsWith('total') && c.includes('desconto'));
  const iObs = col((c) => c.startsWith('observa'));
  let iCodigo = col((c) => c.startsWith('codigo'));
  let iBanco = col((c) => c === 'banco');
  if (iDesc < 0 || iCodigo < 0 || iBanco < 0 || iPu < 0) throw new Error('colunas da aba sintética não reconhecidas');
  // Há planilhas com os títulos CÓDIGO e BANCO trocados: o banco é a coluna quase sempre sem números.
  const semDigito = (k: number) => rows.slice(iCab + 1).filter((r) => texto(r[k]) && !/\d/.test(texto(r[k]))).length;
  if (semDigito(iCodigo) > semDigito(iBanco)) [iCodigo, iBanco] = [iBanco, iCodigo];

  const doConfea = rows.slice(0, iCab).some((r) => /confea\s*-?\s*(508|516)(?!\d)/.test(normal(r.join(' '))));
  const desconto = numero(valorDoCabecalho(rows, 'desconto', iCab));
  const bdi = numero(valorDoCabecalho(rows, 'bdi', iCab));
  const cpus = lerCpus(wb, abas.cpus);
  const memorial = abas.memorial ? lerMemorial(wb, abas.memorial) : new Map<string, DimensoesItem>();

  const out: OrcamentoCpuImportado = {
    servicos: [],
    quantidadesPorItem: {},
    dimensoesPorItem: {},
    observacoesPorItem: {},
    numeracao: {},
    insumosSemDesconto: [],
    descontoPercentual: percentual(desconto),
    bdiPercentual: percentual(bdi),
    descricao: texto(valorDoCabecalho(rows, 'demanda', iCab)).slice(0, 240),
    osNumeroPasta: texto(valorDoCabecalho(rows, 'n° da os', iCab) || valorDoCabecalho(rows, 'nº da os', iCab)),
    avisos: [],
    pendencias: [],
  };

  const titulos = new Map<string, string>();
  const servicos = new Map<string, ServicoPadrao>();
  const semCpu: string[] = [];
  const descontoDiferente: string[] = [];
  const quantidadeDiferente: string[] = [];
  const infoPorItem = new Map<string, { itemKey: string; codigo: string; banco: string; descricao: string; quantidade: number }>();
  const somaMemoriaPorItem = new Map<string, number>();
  let somaComDesconto = 0;
  let totalDeclarado = 0;

  for (let r = iCab + 1; r < rows.length; r++) {
    const row = rows[r];
    const item = texto(row[iItem]);
    const descricao = texto(row[iDesc]);
    if (!item) {
      // Fica a última linha encontrada: na exportação, «valor total com desconto» vem depois de «com BDI».
      if (row.some((c) => /^(total geral|valor total com (bdi|desconto))/.test(normal(c)))) {
        totalDeclarado = [...row].reverse().map(numero).find((v) => v > 0) ?? 0;
      }
      continue;
    }
    const codigo = texto(row[iCodigo]).replace(/^0$/, '');
    const banco = texto(row[iBanco]);
    const temQuantidade = typeof row[iQtd] === 'number';
    if (!codigo && !banco && !temQuantidade) {
      if (descricao) titulos.set(item, descricao);
      continue;
    }
    if (!descricao) continue;

    const partes = item.split('.');
    const numeroServico = partes[0];
    const nomeServico = titulos.get(numeroServico) || `Serviço ${numeroServico}`;
    // Bloco = título mais próximo acima do item (2.1, 10.3.1…). Sem subtítulo, usa o nome do serviço.
    let numeroBloco = '';
    for (let n = partes.length - 1; n > 1; n--) {
      const candidato = partes.slice(0, n).join('.');
      if (titulos.has(candidato)) {
        numeroBloco = candidato;
        break;
      }
    }
    // «Louças e metais - Banheiros» quando há mais de um nível de subtítulo.
    const nomesBloco = numeroBloco
      .split('.')
      .map((_, n) => (n === 0 ? '' : titulos.get(partes.slice(0, n + 1).join('.')) ?? ''))
      .filter(Boolean);
    const nomeBloco = nomesBloco.join(' - ') || nomeServico;

    let servico = servicos.get(numeroServico);
    if (!servico) {
      servico = { id: crypto.randomUUID(), nome: nomeServico, subtitulos: [] };
      servicos.set(numeroServico, servico);
      out.numeracao[`s:${nomeServico}`] = numeroServico;
    }
    let bloco = servico.subtitulos.find((s) => s.nome === nomeBloco);
    if (!bloco) {
      bloco = { id: crypto.randomUUID(), nome: nomeBloco, itens: [] };
      servico.subtitulos.push(bloco);
      out.numeracao[`b:${servico.id}|${bloco.id}`] = numeroBloco;
    }

    const preco = numero(row[iPu]);
    const quantidade = numero(row[iQtd]);
    const cpu = cpus.get(item);
    if (!cpu && codigo) semCpu.push(item);

    const base = `${codigo}${banco}`.replace(/[\s|]+/g, '') || `item${item}`;
    let chave = base;
    // Mesmo código duas vezes no bloco: cada linha continua sendo um item próprio.
    for (let n = 2; bloco.itens.some((x) => x.chave === chave); n++) chave = `${base}~${n}`;

    const linhas = cpu?.linhas ?? [];
    const somaLinhas = linhas.reduce((s, l) => s + l.total, 0);
    const somaMo = linhas.filter((l) => l.categoria === 'MÃO DE OBRA').reduce((s, l) => s + l.total, 0);
    const mo = somaLinhas > 0 ? preco * (somaMo / somaLinhas) : 0;
    const itemServico: ItemServico = {
      chave,
      codigo,
      banco,
      descricao,
      precoUnitario: preco,
      ...(linhas.length > 0
        ? { analiticoLinhas: linhas, maoDeObraUnitario: mo, materialUnitario: preco - mo, moMatOrcafascio: true }
        : {}),
      ...(iUnd >= 0 && texto(row[iUnd]) ? { unidade: texto(row[iUnd]) } : {}),
      quantidadeImportada: quantidade,
    };
    bloco.itens.push(itemServico);

    const itemKey = `${servico.id}|${bloco.id}|${chave}`;
    out.numeracao[itemKey] = item;
    infoPorItem.set(item, { itemKey, codigo, banco, descricao, quantidade });
    out.quantidadesPorItem[itemKey] = quantidade;
    const obs = iObs >= 0 ? texto(row[iObs]) : '';
    if (obs) out.observacoesPorItem[itemKey] = obs;

    const memoria = memorial.get(item);
    if (memoria) {
      out.dimensoesPorItem[itemKey] = memoria;
      const somaMemoria = memoria.linhas.reduce((s, l) => s + (l.cabecalhoSecao ? 0 : l.subtotalManual ?? 0), 0);
      if (Math.abs(somaMemoria - quantidade) > 0.01) {
        quantidadeDiferente.push(item);
        somaMemoriaPorItem.set(item, somaMemoria);
      }
    }

    // Desconto: segue o preço com desconto da planilha, marcando os insumos que ficam de fora.
    const precoComDesconto = iPuDesc >= 0 && typeof row[iPuDesc] === 'number' ? (row[iPuDesc] as number) : null;
    const semDesconto = precoComDesconto != null && preco > 0 && Math.abs(precoComDesconto - preco) < 0.005;
    if (linhas.length === 0) {
      if (semDesconto) out.insumosSemDesconto.push(itemKey);
    } else {
      linhas.forEach((_, k) => {
        if (semDesconto || cpu!.semDesconto[k]) out.insumosSemDesconto.push(`${itemKey}|insumo|${k}`);
      });
    }
    if (precoComDesconto != null && preco > 0) {
      const fora = semDesconto
        ? somaLinhas
        : linhas.reduce((s, l, k) => s + (cpu!.semDesconto[k] ? l.total : 0), 0);
      const fracao = semDesconto ? 0 : somaLinhas > 0 ? 1 - fora / somaLinhas : 1;
      const esperado = preco * (1 - desconto * fracao);
      if (!doConfea && Math.abs(esperado - precoComDesconto) * quantidade > 1) {
        descontoDiferente.push(item);
      }
    }
    if (iTotalDesc >= 0) somaComDesconto += numero(row[iTotalDesc]);
  }

  out.servicos = Array.from(servicos.values());
  renumerarEmSequencia(out.servicos, out.numeracao);
  if (doConfea) out.insumosSemDesconto = semDescontoPorBanco(out.servicos);

  const lista = (itens: string[]) => `${itens.slice(0, 8).join(', ')}${itens.length > 8 ? '…' : ''}`;
  if (totalDeclarado > 0 && Math.abs(somaComDesconto - totalDeclarado) > 1) {
    out.avisos.push(
      `O TOTAL GERAL da planilha é ${moeda(totalDeclarado)}, mas a soma dos itens é ${moeda(somaComDesconto)}.`
    );
  }
  if (semCpu.length) out.avisos.push(`Sem composição na aba CPU (nº da planilha): ${lista(semCpu)}.`);
  if (descontoDiferente.length) out.avisos.push(`Confira o desconto dos itens ${lista(descontoDiferente)} (nº da planilha).`);
  if (quantidadeDiferente.length) {
    out.avisos.push(`Memória de cálculo diferente da quantidade nos itens ${lista(quantidadeDiferente)} (nº da planilha).`);
  }

  // As mesmas divergências em forma de lista, para a janela de conferência (já com o número que o item tem no sistema).
  const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 });
  const itensDaPendencia = (numeros: string[], detalhe?: (n: string) => string | undefined): ItemPendenciaImportacao[] =>
    numeros.map((n) => {
      const info = infoPorItem.get(n);
      const d = detalhe?.(n);
      return {
        numeroPlanilha: n,
        numeroSistema: info ? out.numeracao[info.itemKey] ?? '' : '',
        codigo: info?.codigo ?? '',
        banco: info?.banco ?? '',
        descricao: info?.descricao ?? '',
        ...(d ? { detalhe: d } : {}),
      };
    });
  if (totalDeclarado > 0 && Math.abs(somaComDesconto - totalDeclarado) > 1) {
    out.pendencias.push({
      tipo: 'total_diferente',
      itens: [],
      mensagem: `O TOTAL GERAL escrito na planilha é ${moeda(totalDeclarado)}, mas a soma dos itens dá ${moeda(somaComDesconto)}.`,
    });
  }
  if (semCpu.length) out.pendencias.push({ tipo: 'sem_composicao', itens: itensDaPendencia(semCpu) });
  if (descontoDiferente.length) out.pendencias.push({ tipo: 'desconto_diferente', itens: itensDaPendencia(descontoDiferente) });
  if (quantidadeDiferente.length) {
    out.pendencias.push({
      tipo: 'memoria_diferente',
      itens: itensDaPendencia(quantidadeDiferente, (n) => {
        const soma = somaMemoriaPorItem.get(n);
        const qtd = infoPorItem.get(n)?.quantidade;
        return soma != null && qtd != null ? `Memória de cálculo: ${fmt(soma)} · Quantidade no orçamento: ${fmt(qtd)}` : undefined;
      }),
    });
  }
  return out;
}
