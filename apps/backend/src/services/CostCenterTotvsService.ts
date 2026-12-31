import { prisma } from '../lib/prisma';
import { comOrigemTotvs } from '../lib/totvsRequestLog';
import { fetchRmConsultaRows, pickRmField } from '../lib/totvsRmConsulta';

export type CentroCustoTotvs = {
  code: string;
  name: string;
  /** Vem como ativo no TOTVS (se a consulta não trouxer a coluna, fica true). */
  active: boolean;
  /** Código que o TOTVS manda junto, quando houver (ex.: coligada). */
  coligada: string;
  /** Polo sugerido pelo código (vazio se não deu para saber). */
  polo: string;
};

export type CentrosCustoTotvsResultado = {
  /** Só os que ainda não existem aqui, sem repetir código. */
  novos: CentroCustoTotvs[];
  totalNoTotvs: number;
  jaCadastrados: number;
  /** Linhas sem código ou sem nome, ignoradas. */
  ignorados: number;
  /** Nomes das colunas da consulta (ajuda a conferir se a consulta é a certa). */
  colunas: string[];
  /** Polos que já existem nos centros cadastrados (para escolher na lista). */
  polos: string[];
  consultadoEm: string;
};

const norm = (s: string) => s.trim().toUpperCase();

/**
 * Descobre o polo pelo código: os códigos seguem um desenho (ex.: 02.02.01.01.xxx = RN), então olha os centros
 * já cadastrados com o mesmo começo de código (do mais específico para o mais geral) e usa o polo mais comum.
 */
function criarSugestorDePolo(cadastrados: Array<{ code: string; polo: string | null }>) {
  const porPrefixo = new Map<string, Map<string, number>>();
  for (const c of cadastrados) {
    const polo = (c.polo ?? '').trim();
    if (!polo) continue;
    const partes = c.code.trim().split('.');
    for (let n = Math.min(4, partes.length - 1); n >= 2; n--) {
      const chave = partes.slice(0, n).join('.');
      const contagem = porPrefixo.get(chave) ?? new Map<string, number>();
      contagem.set(polo, (contagem.get(polo) ?? 0) + 1);
      porPrefixo.set(chave, contagem);
    }
  }
  return (code: string): string => {
    const partes = code.trim().split('.');
    for (let n = Math.min(4, partes.length - 1); n >= 2; n--) {
      const contagem = porPrefixo.get(partes.slice(0, n).join('.'));
      if (!contagem) continue;
      let melhor = '';
      let max = 0;
      for (const [polo, qtd] of contagem) if (qtd > max) { melhor = polo; max = qtd; }
      if (melhor) return melhor;
    }
    return '';
  };
}

const ESTADO_PARA_UF: Record<string, string> = {
  ACRE: 'AC', ALAGOAS: 'AL', AMAPA: 'AP', AMAZONAS: 'AM', BAHIA: 'BA', CEARA: 'CE', 'DISTRITO FEDERAL': 'DF',
  'ESPIRITO SANTO': 'ES', GOIAS: 'GO', MARANHAO: 'MA', 'MATO GROSSO DO SUL': 'MS', 'MATO GROSSO': 'MT',
  'MINAS GERAIS': 'MG', PARA: 'PA', PARAIBA: 'PB', PARANA: 'PR', PERNAMBUCO: 'PE', PIAUI: 'PI',
  'RIO DE JANEIRO': 'RJ', 'RIO GRANDE DO NORTE': 'RN', 'RIO GRANDE DO SUL': 'RS', RONDONIA: 'RO', RORAIMA: 'RR',
  'SANTA CATARINA': 'SC', 'SAO PAULO': 'SP', SERGIPE: 'SE', TOCANTINS: 'TO',
};

/**
 * Polo que vem na coluna POLO da consulta. Aceita a sigla (DF, GO) ou o nome ("POLO PARANÁ", "Goiás")
 * e devolve sempre a sigla do estado. Vazio se não vier ou não der para reconhecer.
 */
function lerPoloDaConsulta(row: Record<string, unknown>): string {
  const bruto = pickRmField(row, 'POLO');
  if (!bruto) return '';
  const texto = bruto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (/^[A-Z]{2}$/.test(texto)) return texto;
  return ESTADO_PARA_UF[texto.replace(/^POLO /, '')] ?? '';
}

const coligadaDe = (row: Record<string, unknown>) => pickRmField(row, 'CODCOLIGADA', 'COLIGADA');

/** Coligada 1 (a matriz) primeiro: se o mesmo código existir em mais de uma coligada, vale a dela. */
function ordenarPorColigada(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const peso = (r: Record<string, unknown>) => {
    const c = Number(coligadaDe(r));
    return c === 1 ? -1 : Number.isFinite(c) ? c : 9999;
  };
  return [...rows].sort((a, b) => peso(a) - peso(b));
}

/**
 * Acha o polo pela árvore de códigos, sem depender de coluna na consulta: o polo é o centro de nível 2
 * (ex.: 02.06) cujo nome começa com "POLO" (ex.: "POLO PARANÁ" → PR). Vale para todos os centros abaixo dele.
 */
function criarResolvedorDePoloPelaArvore(rows: Record<string, unknown>[]) {
  // O mesmo código pode existir em mais de uma coligada com nomes diferentes (02.06 = Paraná numa e Goiás em outra),
  // então o centro de nível 2 é procurado na MESMA coligada da linha.
  const nomePorCodigo = new Map<string, string>();
  for (const row of rows) {
    const code = pickRmField(row, 'CODCCUSTO', 'CODCENTROCUSTO', 'CODCENTRODECUSTO', 'CODIGO', 'CODCC', 'ID');
    const name = pickRmField(row, 'NOME', 'DESCRICAO', 'NOMECCUSTO', 'NOMECENTROCUSTO');
    const chave = `${coligadaDe(row)}|${norm(code)}`;
    if (code && name && !nomePorCodigo.has(chave)) nomePorCodigo.set(chave, name);
  }
  return (code: string, coligada: string): string => {
    const prefixo = code.trim().split('.').slice(0, 2).join('.');
    const nome = nomePorCodigo.get(`${coligada}|${norm(prefixo)}`);
    if (!nome) return '';
    const texto = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
    if (!texto.startsWith('POLO ')) return '';
    return ESTADO_PARA_UF[texto.slice(5)] ?? '';
  };
}

function lerAtivo(row: Record<string, unknown>): boolean {
  const v = pickRmField(row, 'ATIVO', 'INATIVO', 'STATUS', 'SITUACAO');
  if (!v) return true;
  const chave = Object.keys(row).find((k) => /^(ATIVO|INATIVO|STATUS|SITUACAO)$/.test(k.toUpperCase().replace(/[\s_./-]/g, '')));
  const inativoPorNome = chave ? /^INATIVO$/.test(chave.toUpperCase().replace(/[\s_./-]/g, '')) : false;
  const verdadeiro = /^(1|T|TRUE|S|SIM|Y|A|ATIVO)$/i.test(v);
  return inativoPorNome ? !verdadeiro : verdadeiro;
}

/**
 * Lê a consulta de centros de custo do RM (somente leitura) e devolve só os códigos que ainda não existem
 * no sistema. Nada é gravado aqui: quem escolhe o que entra é o usuário.
 */
export async function buscarCentrosCustoNovosDoTotvs(): Promise<CentrosCustoTotvsResultado> {
  const rows = ordenarPorColigada(
    await comOrigemTotvs({ origem: 'outra', detalhe: 'centros_custo' }, () =>
      fetchRmConsultaRows('003', 'TOTVS_RM_CENTROSCUSTO_PATH')
    )
  );

  const existentes = await prisma.costCenter.findMany({ select: { code: true, polo: true } });
  const jaTem = new Set(existentes.map((c) => norm(c.code)));
  const sugerirPolo = criarSugestorDePolo(existentes);
  const poloPelaArvore = criarResolvedorDePoloPelaArvore(rows);
  const polos = [...new Set(existentes.map((c) => (c.polo ?? '').trim()).filter(Boolean))].sort();

  const vistos = new Set<string>();
  const novos: CentroCustoTotvs[] = [];
  let ignorados = 0;
  let jaCadastrados = 0;

  for (const row of rows) {
    const code = pickRmField(row, 'CODCCUSTO', 'CODCENTROCUSTO', 'CODCENTRODECUSTO', 'CODIGO', 'CODCC', 'ID');
    const name = pickRmField(row, 'NOME', 'DESCRICAO', 'NOMECCUSTO', 'NOMECENTROCUSTO');
    if (!code || !name) {
      ignorados += 1;
      continue;
    }
    const chave = norm(code);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    if (jaTem.has(chave)) {
      jaCadastrados += 1;
      continue;
    }
    novos.push({ code, name, active: lerAtivo(row), coligada: pickRmField(row, 'CODCOLIGADA', 'COLIGADA'), polo: lerPoloDaConsulta(row) || poloPelaArvore(code, coligadaDe(row)) || sugerirPolo(code) });
  }

  novos.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
  return {
    novos,
    totalNoTotvs: rows.length,
    jaCadastrados,
    ignorados,
    colunas: rows[0] ? Object.keys(rows[0]) : [],
    polos,
    consultadoEm: new Date().toISOString(),
  };
}

/**
 * Atualiza o polo dos centros de custo que já existem aqui, de acordo com a coluna POLO da consulta do RM.
 * Só mexe no polo; se a consulta não trouxer polo para um centro, o que está cadastrado fica como está.
 */
export async function atualizarPolosCentrosCustoDoTotvs(): Promise<{
  atualizados: number;
  jaIguais: number;
  semPoloNoTotvs: number;
  naoCadastrados: number;
  /** Se deu para descobrir o polo de algum centro (pela coluna POLO ou pela árvore de códigos). */
  colunaPoloNaConsulta: boolean;
  /** Colunas que a consulta devolveu (ajuda a ver qual consulta o sistema está lendo). */
  colunas: string[];
  linhasNoTotvs: number;
}> {
  const rows = ordenarPorColigada(
    await comOrigemTotvs({ origem: 'outra', detalhe: 'centros_custo' }, () =>
      fetchRmConsultaRows('003', 'TOTVS_RM_CENTROSCUSTO_PATH')
    )
  );
  const poloPelaArvore = criarResolvedorDePoloPelaArvore(rows);
  let achouAlgumPolo = false;

  const existentes = await prisma.costCenter.findMany({ select: { id: true, code: true, polo: true } });
  const porCodigo = new Map(existentes.map((c) => [norm(c.code), c]));

  let atualizados = 0;
  let jaIguais = 0;
  let semPoloNoTotvs = 0;
  let naoCadastrados = 0;
  const vistos = new Set<string>();

  for (const row of rows) {
    const code = pickRmField(row, 'CODCCUSTO', 'CODCENTROCUSTO', 'CODCENTRODECUSTO', 'CODIGO', 'CODCC', 'ID');
    if (!code) continue;
    const chave = norm(code);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const atual = porCodigo.get(chave);
    if (!atual) {
      naoCadastrados += 1;
      continue;
    }
    const polo = lerPoloDaConsulta(row) || poloPelaArvore(code, coligadaDe(row));
    if (polo) achouAlgumPolo = true;
    if (!polo) {
      semPoloNoTotvs += 1;
      continue;
    }
    if ((atual.polo ?? '').trim() === polo) {
      jaIguais += 1;
      continue;
    }
    await prisma.costCenter.update({ where: { id: atual.id }, data: { polo } });
    atualizados += 1;
  }
  return { atualizados, jaIguais, semPoloNoTotvs, naoCadastrados, colunaPoloNaConsulta: achouAlgumPolo, colunas: rows[0] ? Object.keys(rows[0]) : [], linhasNoTotvs: rows.length };
}

/** Cadastra só os códigos escolhidos; quem já existe é pulado (nunca duplica nem sobrescreve). */
export async function adicionarCentrosCustoDoTotvs(
  itens: Array<{ code: string; name: string; active?: boolean; polo?: string }>
): Promise<{ criados: number; jaExistiam: number }> {
  let criados = 0;
  let jaExistiam = 0;
  const feitos = new Set<string>();
  for (const item of itens) {
    const code = String(item.code ?? '').trim();
    const name = String(item.name ?? '').trim();
    if (!code || !name || feitos.has(norm(code))) continue;
    feitos.add(norm(code));
    const existe = await prisma.costCenter.findFirst({ where: { code: { equals: code, mode: 'insensitive' } } });
    if (existe) {
      jaExistiam += 1;
      continue;
    }
    await prisma.costCenter.create({ data: { code, name, polo: String(item.polo ?? '').trim() || null, isActive: item.active !== false },
    });
    criados += 1;
  }
  return { criados, jaExistiam };
}
