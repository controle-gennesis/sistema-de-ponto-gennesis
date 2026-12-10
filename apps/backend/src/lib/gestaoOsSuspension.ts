export type GestaoOsSuspension = {
  id: string;
  at: string;
  byId: string;
  byName?: string;
  reason: string;
  phase?: string;
  resumedAt?: string;
  resumedById?: string;
  resumedByName?: string;
};

export function parseSuspensions(value: unknown): GestaoOsSuspension[] {
  return Array.isArray(value) ? (value as GestaoOsSuspension[]) : [];
}

export function findOpenSuspension(value: unknown): GestaoOsSuspension | null {
  return parseSuspensions(value).find((item) => !item.resumedAt) ?? null;
}
