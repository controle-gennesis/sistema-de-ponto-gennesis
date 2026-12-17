import api from '@/lib/api';
import {
  loadGastosNaturezasConfigStore,
  replaceGastosNaturezasConfigStore,
  type GastosNaturezasConfigStore
} from './gastosOperacionaisNaturezasStore';

type NaturezasConfigApiResponse = {
  success: boolean;
  data?: GastosNaturezasConfigStore;
  message?: string;
};

/**
 * Última cópia do catálogo recebida do servidor neste navegador. Ao gravar, ela vai junto: o servidor
 * aplica só o que este navegador mudou desde então, sem apagar o que outras pessoas incluíram.
 */
const BASELINE_KEY = 'gastos-operacionais-naturezas-config-v1-servidor';

function readBaseline(): GastosNaturezasConfigStore | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GastosNaturezasConfigStore;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeBaseline(store: GastosNaturezasConfigStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BASELINE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota / private mode
  }
}

function receberDoServidor(data: GastosNaturezasConfigStore): GastosNaturezasConfigStore {
  const next = replaceGastosNaturezasConfigStore(data);
  writeBaseline(next);
  return next;
}

const assinatura = (s: GastosNaturezasConfigStore) =>
  JSON.stringify({
    m: [...s.mappings].map((m) => [m.totvsLabel, m.blockId, m.targetCanonicalLabel, m.asAlias, !!m.sumAsPositiveCredit]).sort(),
    b: [...(s.customBlocks ?? [])].map((b) => [b.id, b.code, b.label, b.parentLabels]).sort(),
    d: [...s.dismissedTotvsKeys].sort(),
    a: [...s.acknowledgedTotvsKeys].sort(),
    u: [...s.unlinkedConfiguredKeys].sort()
  });

export async function fetchGastosNaturezasConfigFromServer(): Promise<GastosNaturezasConfigStore> {
  const local = loadGastosNaturezasConfigStore();
  const baseline = readBaseline();

  const localHasData =
    local.mappings.length > 0 ||
    (local.customBlocks?.length ?? 0) > 0 ||
    local.acknowledgedTotvsKeys.length > 0;

  // Primeira vez neste navegador: soma ao servidor as inclusões guardadas aqui (nada é retirado).
  // Alterações locais que não chegaram ao servidor (ex.: falha de rede) também são enviadas.
  if ((!baseline && localHasData) || (baseline && assinatura(baseline) !== assinatura(local))) {
    return pushGastosNaturezasConfigToServer(local);
  }

  const res = await api.get<NaturezasConfigApiResponse>(
    '/contracts/gastos-operacionais/naturezas-config'
  );
  const data = res.data?.data;
  if (!data || typeof data !== 'object') {
    return local;
  }
  return receberDoServidor(data);
}

export async function pushGastosNaturezasConfigToServer(
  store: GastosNaturezasConfigStore = loadGastosNaturezasConfigStore()
): Promise<GastosNaturezasConfigStore> {
  const res = await api.put<NaturezasConfigApiResponse>(
    '/contracts/gastos-operacionais/naturezas-config',
    { store, baseline: readBaseline() }
  );
  const data = res.data?.data;
  if (!data || typeof data !== 'object') {
    return store;
  }
  return receberDoServidor(data);
}
