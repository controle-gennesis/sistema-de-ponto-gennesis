export type RecebidoMensalByGastosContractEntry = {
  contract: string;
  month: number;
  year: number;
  recebido: number;
};

/** Valor Bruto das NF's por mês de emissão (planilha de NF's). */
export type FaturadoMensalByGastosContractEntry = {
  contract: string;
  month: number;
  year: number;
  faturado: number;
};
