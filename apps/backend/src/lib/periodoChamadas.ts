/**
 * Início do período das telas "Chamadas ao Fluig/TOTVS".
 * `hoje=1`: dia de hoje no calendário (00:00 em Brasília até agora).
 * Senão, `days` dias para trás, contados a partir de agora (1 = últimas 24 horas).
 */
export function inicioDoPeriodoChamadas(query: { days?: unknown; hoje?: unknown }): { desde: Date; dias: number } {
  if (String(query.hoje ?? '') === '1') {
    // Brasília não tem horário de verão: UTC-3 o ano todo.
    const dia = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    return { desde: new Date(`${dia}T00:00:00-03:00`), dias: 1 };
  }
  const dias = Math.min(365, Math.max(1, Number(query.days) || 30));
  return { desde: new Date(Date.now() - dias * 24 * 60 * 60 * 1000), dias };
}
