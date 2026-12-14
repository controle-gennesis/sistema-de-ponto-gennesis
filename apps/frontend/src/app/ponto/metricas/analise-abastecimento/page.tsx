'use client';

import { AnalisesAbastecimentoPagina } from '../../solicitacoes-combustivel/analises/AnalisesAbastecimentoPagina';

/** Controladoria → Registro de Abastecimento: a mesma análise do Suprimentos, só consulta. */
export default function AnaliseAbastecimentoControladoriaPage() {
  return <AnalisesAbastecimentoPagina route="/ponto/metricas/analise-abastecimento" titulo="Registro de Abastecimento" />;
}
