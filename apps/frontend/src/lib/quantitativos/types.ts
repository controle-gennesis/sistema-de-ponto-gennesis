/** Quantitativos extraídos de projetos (POC req 44). */
export type QuantityMeasure = 'length' | 'area' | 'perimeter' | 'volume' | 'weight' | 'count';

export type ExtractedItem = {
  /** Chave estável da linha (tipo + camada/elemento + medida). */
  key: string;
  /** Rótulo do elemento mensurado, ex.: "Camada PAREDES" ou "Portas". */
  element: string;
  measure: QuantityMeasure;
  unit: 'm' | 'm²' | 'm³' | 'kg' | 'un';
  quantity: number;
  /** Como o número foi obtido (aparece na tela para a conferência). */
  note: string;
  /** Vem marcada para entrar no levantamento? (ex.: valores brutos ficam desmarcados quando há os líquidos) */
  include: boolean;
};

export type ExtractResult = {
  kind: 'DXF' | 'DWG' | 'IFC';
  items: ExtractedItem[];
  /** Avisos que impedem tratar o resultado como definitivo (unidade ausente, tipos não medidos etc.). */
  warnings: string[];
  /** Resumo do que foi usado do documento (unidade, escala, tipos de entidade lidos). */
  details: string[];
  /** DXF/DWG: unidade declarada pelo desenho; null = não informada (a tela pede para escolher). */
  drawingUnit?: { code: number; label: string; factorToMeters: number } | null;
};
