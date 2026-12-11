import api from '@/lib/api';

/** Estrutura organizacional (req 03): Órgão → Unidade → Prédio → Setor → Local. */
export type EstruturaPredio = {
  id: string;
  name: string;
  code: string | null;
  isActive: boolean;
  workOrders: number;
  users: number;
  sectors: Array<{ id: string; name: string; places: Array<{ id: string; name: string }> }>;
};
export type EstruturaUnidade = {
  id: string;
  name: string;
  code: string | null;
  isActive: boolean;
  users: number;
  predios: EstruturaPredio[];
};
export type EstruturaOrgao = {
  id: string;
  name: string;
  code: string | null;
  isActive: boolean;
  users: number;
  unidades: EstruturaUnidade[];
  prediosSemUnidade: EstruturaPredio[];
};
export type EstruturaTree = { orgaos: EstruturaOrgao[]; prediosSemOrgao: EstruturaPredio[] };

export const fetchEstrutura = async () => (await api.get('/gestao-os/estrutura/tree')).data?.data as EstruturaTree;

export type ScopeLevel = 'ORGAO' | 'UNIDADE' | 'PREDIO';
export type ScopeItem = { level: ScopeLevel; levelLabel: string; targetId: string; name: string };

/** Opções para escolher a abrangência, com recuo por nível. */
export function scopeOptions(tree: EstruturaTree | undefined) {
  const out: Array<{ value: string; label: string; level: ScopeLevel; targetId: string }> = [];
  const add = (level: ScopeLevel, targetId: string, label: string) => out.push({ value: `${level}:${targetId}`, label, level, targetId });
  for (const o of tree?.orgaos ?? []) {
    if (!o.isActive) continue;
    add('ORGAO', o.id, `Órgão: ${o.name} (tudo abaixo)`);
    for (const u of o.unidades) {
      if (!u.isActive) continue;
      add('UNIDADE', u.id, `   Unidade: ${u.name}`);
      for (const p of u.predios) if (p.isActive) add('PREDIO', p.id, `      Prédio: ${p.name}`);
    }
    for (const p of o.prediosSemUnidade) if (p.isActive) add('PREDIO', p.id, `   Prédio: ${p.name}`);
  }
  for (const p of tree?.prediosSemOrgao ?? []) if (p.isActive) add('PREDIO', p.id, `Prédio: ${p.name}`);
  return out;
}
