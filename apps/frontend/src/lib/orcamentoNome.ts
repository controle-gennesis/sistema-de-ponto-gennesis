import { composeOsNumeroPasta } from '@/lib/orcamentoOsSync';

// Nome do orçamento como aparece na tela dele (breadcrumb e arquivo baixado).

/** Separa código e descrição do nome da lista: `DESC (26/7736)` ou `2026/XX — DESC`. */
export function partesNomeOrcamentoLista(nome: string): { codigo: string; descricao: string } {
  const raw = String(nome ?? '').trim();
  if (!raw) return { codigo: '', descricao: '' };
  const sufixo = raw.match(/^(.*)\s*\(([^)]+)\)\s*$/);
  if (sufixo) {
    const descricao = sufixo[1].trim();
    const codigo = sufixo[2].trim();
    if (descricao && codigo) return { codigo, descricao };
  }
  const prefixo = raw.match(/^(\d{2,4}\s*\/\s*[A-Za-z0-9._-]+)\s*[—–-]\s+(.+)$/);
  if (prefixo) {
    return { codigo: prefixo[1].replace(/\s+/g, ''), descricao: prefixo[2].trim() };
  }
  return { codigo: '', descricao: raw };
}

export function codigoFromNomeOrcamento(nome: string): string {
  return partesNomeOrcamentoLista(nome).codigo;
}

export function nomeOrcamentoSemCodigoSufixo(nome: string): string {
  const { descricao } = partesNomeOrcamentoLista(nome);
  return descricao || String(nome ?? '').trim();
}

export function sanitizarTrechoArquivo(texto: string): string {
  return String(texto ?? '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function montarNomeArquivoOrcamento(opts: {
  tipo: string;
  codigo?: string;
  descricao?: string;
  ext: string;
  /** Omite o prefixo do tipo («Orcamento - ») do nome do arquivo. */
  semTipo?: boolean;
}): string {
  const codigoBruto = sanitizarTrechoArquivo(String(opts.codigo || '').replace(/\//g, '-'));
  // "XX-2026 - Nº74" vira "Nº74 - XX-2026": o nº da pasta abre o nome do arquivo.
  const pastaPrimeiro = codigoBruto.match(/^(.+?)\s*-\s*(N[ºo°.]?\s*\d+)$/i);
  const codigo = pastaPrimeiro ? `${pastaPrimeiro[2].replace(/\s+/g, '')} - ${pastaPrimeiro[1].trim()}` : codigoBruto;
  const descricao = sanitizarTrechoArquivo(opts.descricao || '');
  if (opts.semTipo) {
    // Padrão do orçamento: "79_XX.2026_TAG - DESCRIÇÃO" (nº da pasta sem "Nº", ponto entre sigla e ano,
    // "_" entre as partes, sem o prefixo "Orcamento - ").
    const numPasta = pastaPrimeiro ? pastaPrimeiro[2].replace(/\D+/g, '') : '';
    const sigla = (pastaPrimeiro ? pastaPrimeiro[1] : codigoBruto).replace(/\s*-\s*/g, '.').replace(/\s+/g, '');
    const desc = descricao.replace(/^Or[cç]amento\s*-\s*/i, '').trim();
    const nome = [numPasta, sigla, desc.toLowerCase() === opts.tipo.toLowerCase() ? '' : desc]
      .filter(Boolean)
      .join('_')
      .slice(0, 120)
      .trim();
    return `${nome || opts.tipo}.${opts.ext}`;
  }
  // O nº da pasta vem primeiro; depois o tipo do arquivo e a descrição.
  const partes: string[] = [];
  if (codigo) partes.push(codigo);
  if (!opts.semTipo) partes.push(opts.tipo);
  if (descricao && descricao.toLowerCase() !== opts.tipo.toLowerCase()) partes.push(descricao);
  const base = partes.join(' - ').slice(0, 120).trim() || opts.tipo;
  return `${base}.${opts.ext}`;
}

/**
 * Nome do orçamento no breadcrumb a partir dos dados da lista (nome, OS e pasta):
 * o mesmo que aparece com o orçamento aberto, ex.: «79_XX.2026_PISOS E LUMINÁRIAS».
 */
export function nomeOrcamentoBreadcrumb(o: { nome?: string; osCodigo?: string; numeroPasta?: string }): string {
  const nome = String(o.nome ?? '');
  const codigo = composeOsNumeroPasta(o.osCodigo || '', o.numeroPasta || '') || codigoFromNomeOrcamento(nome);
  return montarNomeArquivoOrcamento({
    tipo: 'Orcamento',
    semTipo: true,
    codigo,
    descricao: nomeOrcamentoSemCodigoSufixo(nome),
    ext: 'xlsx',
  }).replace(/\.xlsx$/i, '');
}
