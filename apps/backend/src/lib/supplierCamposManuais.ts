/**
 * Fornecedores: campo alterado à mão no Conecta não é sobrescrito pela sincronização do TOTVS.
 */

/** Só os campos que a sincronização grava; os demais (telefone, agência, conta…) ela não toca. */
const CAMPOS_DO_TOTVS = [
  'partyType',
  'tradeName',
  'name',
  'cnpj',
  'category',
  'street',
  'streetNumber',
  'neighborhood',
  'poBox',
  'email',
  'contactName',
  'state',
  'zipCode',
  'bank',
  'pixKeyType',
  'pixKey',
  'address',
  'isActive',
] as const;

type Dados = Record<string, unknown>;

function comparavel(campo: string, valor: unknown): string {
  const texto = String(valor ?? '').trim();
  // Máscara não conta como alteração.
  if (campo === 'cnpj' || campo === 'zipCode') return texto.replace(/\D/g, '');
  // O formulário preenche "Fornecedor" quando o tipo está vazio.
  if (campo === 'partyType') return texto || 'Fornecedor';
  return texto;
}

/** Junta aos campos já marcados os que esta edição realmente mudou. */
export function marcarCamposManuais(atuais: string[], antes: Dados, depois: Dados): string[] {
  const mudaram = CAMPOS_DO_TOTVS.filter((c) => comparavel(c, antes[c]) !== comparavel(c, depois[c]));
  return Array.from(new Set([...atuais, ...mudaram]));
}

/** Devolve o registro do TOTVS com os campos marcados trocados pelo valor que está no Conecta. */
export function manterCamposManuais<T extends object>(doTotvs: T, local: Dados & { manualFields?: string[] }): T {
  const resultado = { ...doTotvs } as Dados;
  for (const campo of local.manualFields ?? []) {
    if (campo in resultado) resultado[campo] = local[campo];
  }
  return resultado as T;
}
