import {
  normalizeContractOrderKey,
  normalizeGastosOperacionaisContractName
} from './gastosOperacionaisContractOrder';

/**
 * Contratos retirados do PDF de indicadores e metas. Fica gravado no navegador e só muda quando
 * o usuário marca/desmarca na janela de seleção; contrato novo entra no relatório.
 */
const STORAGE_KEY = 'indicadores-metas-pdf-retirados';

export function chaveContratoIndicadores(contract: string): string {
  return normalizeContractOrderKey(normalizeGastosOperacionaisContractName(contract));
}

export function carregarRetiradosIndicadores(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string' && v.length > 0));
  } catch {
    return new Set();
  }
}

export function salvarRetiradosIndicadores(retirados: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    if (retirados.size === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(retirados).sort()));
  } catch {
    // Sem armazenamento (modo privado cheio etc.): o relatório sai, só não lembra a escolha.
  }
}
