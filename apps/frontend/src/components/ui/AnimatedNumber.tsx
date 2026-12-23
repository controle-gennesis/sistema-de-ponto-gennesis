'use client';

import React from 'react';
import { useAnimatedNumber } from '@/lib/chartAnimation';

/** Número que "conta" de onde estava até o valor novo (respeita "reduzir movimento"). */
export function AnimatedNumber({
  value,
  format,
  integer = false,
  durationMs = 800,
  delayMs = 0
}: {
  value: number;
  format?: (n: number) => string;
  /** Arredonda durante a contagem (para contadores inteiros). */
  integer?: boolean;
  durationMs?: number;
  delayMs?: number;
}) {
  const shown = useAnimatedNumber(value, delayMs, durationMs);
  const n = integer ? Math.round(shown) : shown;
  return <>{format ? format(n) : n.toLocaleString('pt-BR')}</>;
}
