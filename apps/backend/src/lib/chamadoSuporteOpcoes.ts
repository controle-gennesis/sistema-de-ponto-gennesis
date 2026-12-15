/** Perguntas que a Gennecy faz antes de abrir um chamado. A ordem é a numeração que a pessoa vê. */
export const SISTEMAS_CHAMADO = [
  { id: 'CONECTA', rotulo: 'Conecta', palavras: /conecta/i },
  { id: 'TOTVS', rotulo: 'TOTVS', palavras: /totvs|\brm\b/i },
  { id: 'FLUIG', rotulo: 'Fluig', palavras: /fluig/i },
  { id: 'OUTRO', rotulo: 'Outro (computador, e-mail, internet…)', palavras: /outr/i },
] as const;

export const TIPOS_CHAMADO = [
  { id: 'ERRO', rotulo: 'Erro', palavras: /err|bug|trav|caiu|n[aã]o (abre|funciona|carrega)/i },
  { id: 'ACESSO', rotulo: 'Acesso ou senha', palavras: /acess|senha|login|permiss|liber/i },
  { id: 'CADASTRO', rotulo: 'Cadastro', palavras: /cadastr/i },
  { id: 'DUVIDA', rotulo: 'Dúvida', palavras: /d[uú]vida|como (fa[cç]o|funciona)/i },
  { id: 'SUGESTAO', rotulo: 'Sugestão', palavras: /sugest|ideia|melhoria/i },
] as const;

export type SistemaChamado = (typeof SISTEMAS_CHAMADO)[number]['id'];
export type TipoChamado = (typeof TIPOS_CHAMADO)[number]['id'];

export const rotuloSistema = (id: string | null | undefined): string | null =>
  id === 'OUTRO' ? 'Outro' : (SISTEMAS_CHAMADO.find((s) => s.id === id)?.rotulo ?? null);
export const rotuloTipo = (id: string | null | undefined): string | null =>
  TIPOS_CHAMADO.find((t) => t.id === id)?.rotulo ?? null;

/** Aceita o número da opção ou o nome escrito. */
export function escolherOpcao<T extends { id: string; palavras: RegExp }>(opcoes: readonly T[], texto: string): T | null {
  const t = texto.trim();
  const n = t.match(/^(\d{1,2})\b/);
  if (n) return opcoes[Number(n[1]) - 1] ?? null;
  if (t.length > 40) return null;
  return opcoes.find((o) => o.palavras.test(t)) ?? null;
}

/** «1 — Conecta»: o chat do site mostra essas linhas como botões. */
export const linhasDeOpcoes = (rotulos: readonly string[]): string =>
  rotulos.map((r, i) => `${i + 1} — ${r}`).join('\n');
