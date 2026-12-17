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
  consultadoEm: string;
};

const norm = (s: string) => s.trim().toUpperCase();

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
  const rows = await comOrigemTotvs({ origem: 'outra', detalhe: 'centros_custo' }, () =>
    fetchRmConsultaRows('003', 'TOTVS_RM_CENTROSCUSTO_PATH')
  );

  const existentes = await prisma.costCenter.findMany({ select: { code: true } });
  const jaTem = new Set(existentes.map((c) => norm(c.code)));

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
    novos.push({ code, name, active: lerAtivo(row), coligada: pickRmField(row, 'CODCOLIGADA', 'COLIGADA') });
  }

  novos.sort((a, b) => a.code.localeCompare(b.code, 'pt-BR', { numeric: true }));
  return {
    novos,
    totalNoTotvs: rows.length,
    jaCadastrados,
    ignorados,
    colunas: rows[0] ? Object.keys(rows[0]) : [],
    consultadoEm: new Date().toISOString(),
  };
}

/** Cadastra só os códigos escolhidos; quem já existe é pulado (nunca duplica nem sobrescreve). */
export async function adicionarCentrosCustoDoTotvs(
  itens: Array<{ code: string; name: string; active?: boolean }>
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
    await prisma.costCenter.create({ data: { code, name, isActive: item.active !== false } });
    criados += 1;
  }
  return { criados, jaExistiam };
}
