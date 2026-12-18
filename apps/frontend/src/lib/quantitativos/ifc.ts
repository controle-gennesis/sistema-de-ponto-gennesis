import type { ExtractResult, ExtractedItem, QuantityMeasure } from './types';

/**
 * Extração de quantitativos de modelos IFC (POC req 44). Conta os elementos por tipo (paredes, portas, lajes...)
 * e soma as quantidades que o próprio modelo grava (IfcElementQuantity: comprimento, área, volume, peso),
 * convertendo para metros pelo prefixo da unidade de comprimento do projeto.
 */

const CLASS_LABEL: Record<string, string> = {
  IFCWALL: 'Paredes',
  IFCWALLSTANDARDCASE: 'Paredes',
  IFCSLAB: 'Lajes e pisos',
  IFCCOLUMN: 'Pilares',
  IFCBEAM: 'Vigas',
  IFCDOOR: 'Portas',
  IFCWINDOW: 'Janelas',
  IFCROOF: 'Coberturas',
  IFCSTAIR: 'Escadas',
  IFCSTAIRFLIGHT: 'Lances de escada',
  IFCRAILING: 'Guarda-corpos',
  IFCFOOTING: 'Fundações (sapatas)',
  IFCPILE: 'Estacas',
  IFCCOVERING: 'Revestimentos e forros',
  IFCPLATE: 'Chapas e painéis',
  IFCMEMBER: 'Peças estruturais',
  IFCCURTAINWALL: 'Fachadas cortina',
  IFCPIPESEGMENT: 'Tubulações',
  IFCPIPEFITTING: 'Conexões de tubulação',
  IFCDUCTSEGMENT: 'Dutos',
  IFCCABLESEGMENT: 'Cabos e eletrodutos',
  IFCCABLECARRIERSEGMENT: 'Eletrocalhas',
  IFCFLOWTERMINAL: 'Pontos e terminais (louças, luminárias, tomadas)',
  IFCLIGHTFIXTURE: 'Luminárias',
  IFCSANITARYTERMINAL: 'Louças e metais sanitários',
  IFCFURNISHINGELEMENT: 'Mobiliário',
  IFCBUILDINGELEMENTPROXY: 'Elementos genéricos'
};

const MEASURE_OF_TYPE: Record<string, QuantityMeasure> = {
  IFCQUANTITYLENGTH: 'length',
  IFCQUANTITYAREA: 'area',
  IFCQUANTITYVOLUME: 'volume',
  IFCQUANTITYWEIGHT: 'weight',
  IFCQUANTITYCOUNT: 'count'
};
/** Quantidades "líquidas" vêm marcadas; as brutas ficam desmarcadas para não duplicar o mesmo elemento. */
const PREFERRED = /^(Net|Net[A-Z]|Length|Area|Volume|Count|Height|Width)/i;

const SI_PREFIX: Record<string, number> = { MILLI: 0.001, CENTI: 0.01, DECI: 0.1, KILO: 1000 };
const UNIT: Record<QuantityMeasure, ExtractedItem['unit']> = { length: 'm', perimeter: 'm', area: 'm²', volume: 'm³', weight: 'kg', count: 'un' };
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const val = (x: any) => (x && typeof x === 'object' && 'value' in x ? x.value : x);

export async function extractIfc(buffer: ArrayBuffer | Uint8Array, wasmPath = '/wasm/', absolute = true): Promise<ExtractResult> {
  const WebIFC: any = await import('web-ifc');
  const api = new WebIFC.IfcAPI();
  api.SetWasmPath(wasmPath, absolute);
  await api.Init();
  const model = api.OpenModel(buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer));
  const warnings: string[] = [];
  const details: string[] = [];
  try {
    const nameOf = (id: number): string => String(api.GetNameFromTypeCode(api.GetLineType(model, id)) ?? '').toUpperCase();

    // Unidade de comprimento do projeto (fator para metros).
    let f = 1;
    let unitFound = false;
    const si = api.GetLineIDsWithType(model, WebIFC.IFCSIUNIT);
    for (let i = 0; i < si.size(); i++) {
      const u = api.GetLine(model, si.get(i));
      if (val(u.UnitType) === 'LENGTHUNIT') {
        const p = val(u.Prefix);
        f = p ? SI_PREFIX[String(p)] ?? 1 : 1;
        unitFound = true;
        details.push(`Unidade de comprimento do projeto: ${p ? ({ MILLI: 'milí', CENTI: 'centí', DECI: 'decí', KILO: 'quilô' } as Record<string, string>)[String(p)] ?? '' : ''}metro.`);
      }
    }
    if (!unitFound) {
      const conv = api.GetLineIDsWithType(model, WebIFC.IFCCONVERSIONBASEDUNIT);
      if (conv.size() > 0) warnings.push('O modelo usa unidade não métrica (ex.: polegada/pé). As quantidades foram lidas como metros: confira antes de usar.');
      else warnings.push('O modelo não informa a unidade de comprimento. As quantidades supõem metros: confira antes de usar.');
    }
    const factor: Record<QuantityMeasure, number> = { length: f, perimeter: f, area: f * f, volume: f * f * f, weight: 1, count: 1 };

    // Quantidades gravadas: elemento -> lista de {nome, medida, valor}.
    type Q = { name: string; measure: QuantityMeasure; value: number };
    const qOfSet = new Map<number, Q[]>();
    const sets = api.GetLineIDsWithType(model, WebIFC.IFCELEMENTQUANTITY);
    for (let i = 0; i < sets.size(); i++) {
      const set = api.GetLine(model, sets.get(i));
      const list: Q[] = [];
      for (const ref of set.Quantities ?? []) {
        const id = val(ref);
        const q = api.GetLine(model, id);
        const kind = nameOf(id);
        const measure = MEASURE_OF_TYPE[kind];
        if (!measure) continue;
        const raw = val(q.LengthValue ?? q.AreaValue ?? q.VolumeValue ?? q.WeightValue ?? q.CountValue);
        const n = Number(raw);
        if (!Number.isFinite(n)) continue;
        list.push({ name: String(val(q.Name) ?? ''), measure, value: n * factor[measure] });
      }
      qOfSet.set(sets.get(i), list);
    }
    const qOfElement = new Map<number, Q[]>();
    const rels = api.GetLineIDsWithType(model, WebIFC.IFCRELDEFINESBYPROPERTIES);
    for (let i = 0; i < rels.size(); i++) {
      const rel = api.GetLine(model, rels.get(i));
      const defId = val(rel.RelatingPropertyDefinition);
      const qs = qOfSet.get(defId);
      if (!qs || !qs.length) continue;
      const objs = Array.isArray(rel.RelatedObjects) ? rel.RelatedObjects : [rel.RelatedObjects];
      for (const o of objs) {
        const oid = val(o);
        qOfElement.set(oid, [...(qOfElement.get(oid) ?? []), ...qs]);
      }
    }

    // Elementos por classe.
    const items: ExtractedItem[] = [];
    const byLabel = new Map<string, number[]>();
    for (const cls of Object.keys(CLASS_LABEL)) {
      const code = (WebIFC as any)[cls];
      if (code === undefined) continue;
      const ids = api.GetLineIDsWithType(model, code);
      for (let i = 0; i < ids.size(); i++) {
        const label = CLASS_LABEL[cls];
        byLabel.set(label, [...(byLabel.get(label) ?? []), ids.get(i)]);
      }
    }
    // Proxy genérico e peças sem classe de interesse ficam como aviso, não como item definitivo.
    let withQuantities = 0;
    let withoutQuantities = 0;
    for (const [label, ids] of [...byLabel.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))) {
      items.push({ key: `N:${label}`, element: label, measure: 'count', unit: 'un', quantity: ids.length, note: `Contagem de elementos no modelo (${ids.length}).`, include: true });
      const sums = new Map<string, { measure: QuantityMeasure; total: number; n: number }>();
      for (const id of ids) {
        const qs = qOfElement.get(id);
        if (!qs || !qs.length) {
          withoutQuantities++;
          continue;
        }
        withQuantities++;
        for (const q of qs) {
          if (q.measure === 'count') continue;
          const k = `${q.measure}|${q.name}`;
          const cur = sums.get(k) ?? { measure: q.measure, total: 0, n: 0 };
          cur.total += q.value;
          cur.n += 1;
          sums.set(k, cur);
        }
      }
      const chosen = new Set<QuantityMeasure>();
      const ordered = [...sums.entries()].sort((a, b) => Number(PREFERRED.test(b[0].split('|')[1])) - Number(PREFERRED.test(a[0].split('|')[1])));
      for (const [k, s] of ordered) {
        const name = k.split('|')[1];
        // Altura e largura somadas não fazem sentido como quantitativo; ficam fora.
        if (/^(Height|Width|Depth|Thickness)/i.test(name)) continue;
        const take = !chosen.has(s.measure) && PREFERRED.test(name);
        if (take) chosen.add(s.measure);
        items.push({
          key: `Q:${label}:${k}`,
          element: `${label} · ${name}`,
          measure: s.measure,
          unit: UNIT[s.measure],
          quantity: round(s.total),
          note: `Soma de "${name}" gravado no modelo, em ${s.n} de ${ids.length} elemento(s).${s.n < ids.length ? ' Alguns elementos não têm este valor: o total pode estar incompleto.' : ''}`,
          include: take && s.n === ids.length
        });
      }
    }
    details.push(`${items.filter((i) => i.measure === 'count').length} tipo(s) de elemento encontrados; ${withQuantities} elemento(s) com quantidades gravadas no modelo.`);
    if (withoutQuantities > 0)
      warnings.push(`${withoutQuantities} elemento(s) não trazem quantidades gravadas (área, volume ou comprimento); só a contagem deles é confiável. Medições dependem de levantamento manual ou de exportar o modelo com as quantidades.`);
    if (!items.length) warnings.push('Nenhum elemento de construção reconhecido no modelo. É preciso fazer o levantamento manual.');
    warnings.push('Os valores vêm do que o programa de projeto gravou no IFC; a conferência pelo responsável técnico é obrigatória antes de usar.');
    return { kind: 'IFC', items, warnings, details };
  } finally {
    try {
      api.CloseModel(model);
    } catch {
      /* ignora */
    }
  }
}
