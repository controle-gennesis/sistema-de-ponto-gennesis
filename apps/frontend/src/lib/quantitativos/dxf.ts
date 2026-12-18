import type { ExtractResult, ExtractedItem } from './types';

/**
 * Extração de quantitativos de desenhos DXF (POC req 44). Lê o texto do DXF, mede por camada o comprimento das
 * linhas, arcos e polilinhas, a área e o perímetro de polilinhas fechadas, conta círculos e blocos inseridos.
 * A unidade vem de $INSUNITS; sem ela, o resultado é preliminar e a tela pede a unidade.
 */

type Pair = [number, string];
type Entity = { type: string; layer: string; pairs: Pair[]; vertices?: Pair[][] };

const UNITS: Record<number, { label: string; factor: number }> = {
  1: { label: 'polegada', factor: 0.0254 },
  2: { label: 'pé', factor: 0.3048 },
  3: { label: 'milha', factor: 1609.344 },
  4: { label: 'milímetro', factor: 0.001 },
  5: { label: 'centímetro', factor: 0.01 },
  6: { label: 'metro', factor: 1 },
  7: { label: 'quilômetro', factor: 1000 },
  10: { label: 'jarda', factor: 0.9144 },
  14: { label: 'decímetro', factor: 0.1 }
};

export function dxfUnitOptions() {
  return [4, 5, 6, 14].map((code) => ({ code, label: UNITS[code].label, factorToMeters: UNITS[code].factor }));
}

function readPairs(text: string): Pair[] {
  const lines = text.split(/\r\n|\n|\r/);
  const pairs: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push([code, lines[i + 1].trim()]);
  }
  return pairs;
}

const num = (pairs: Pair[], code: number, from = 0): number | null => {
  for (let i = from; i < pairs.length; i++) if (pairs[i][0] === code) return parseFloat(pairs[i][1]);
  return null;
};
const str = (pairs: Pair[], code: number): string => pairs.find((p) => p[0] === code)?.[1] ?? '';

function parse(pairs: Pair[]) {
  let insunits: number | null = null;
  const entities: Entity[] = [];
  let section = '';
  let i = 0;
  while (i < pairs.length) {
    const [c, v] = pairs[i];
    if (c === 0 && v === 'SECTION') {
      section = pairs[i + 1]?.[1] ?? '';
      i += 2;
      continue;
    }
    if (c === 0 && v === 'ENDSEC') {
      section = '';
      i++;
      continue;
    }
    if (section === 'HEADER' && c === 9 && v === '$INSUNITS') {
      const val = pairs[i + 1];
      if (val && val[0] === 70) insunits = parseInt(val[1], 10);
      i += 2;
      continue;
    }
    if (section === 'ENTITIES' && c === 0) {
      const type = v;
      const body: Pair[] = [];
      i++;
      while (i < pairs.length && pairs[i][0] !== 0) body.push(pairs[i++]);
      const ent: Entity = { type, layer: str(body, 8) || '0', pairs: body };
      if (type === 'POLYLINE') {
        ent.vertices = [];
        while (i < pairs.length && pairs[i][0] === 0 && pairs[i][1] === 'VERTEX') {
          i++;
          const vb: Pair[] = [];
          while (i < pairs.length && pairs[i][0] !== 0) vb.push(pairs[i++]);
          ent.vertices.push(vb);
        }
        if (pairs[i] && pairs[i][0] === 0 && pairs[i][1] === 'SEQEND') {
          i++;
          while (i < pairs.length && pairs[i][0] !== 0) i++;
        }
      }
      entities.push(ent);
      continue;
    }
    i++;
  }
  return { insunits, entities };
}

type Pt = { x: number; y: number; bulge: number };

function lwPoints(e: Entity): Pt[] {
  const pts: Pt[] = [];
  let cur: Pt | null = null;
  for (const [c, v] of e.pairs) {
    if (c === 10) {
      cur = { x: parseFloat(v), y: 0, bulge: 0 };
      pts.push(cur);
    } else if (c === 20 && cur) cur.y = parseFloat(v);
    else if (c === 42 && cur) cur.bulge = parseFloat(v);
  }
  return pts;
}
function polyPoints(e: Entity): Pt[] {
  return (e.vertices ?? [])
    .filter((vb) => ((num(vb, 70) ?? 0) & 16) === 0)
    .map((vb) => ({ x: num(vb, 10) ?? 0, y: num(vb, 20) ?? 0, bulge: num(vb, 42) ?? 0 }));
}

/** Comprimento e área (com abaulamento) de uma sequência de vértices. */
function measurePath(pts: Pt[], closed: boolean) {
  let length = 0;
  let signedArea = 0;
  let segArea = 0;
  const n = pts.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    signedArea += a.x * b.y - b.x * a.y;
    if (a.bulge) {
      const theta = 4 * Math.atan(a.bulge);
      const r = chord / (2 * Math.sin(Math.abs(theta) / 2) || 1);
      length += r * Math.abs(theta);
      segArea += (r * r * (theta - Math.sin(theta))) / 2;
    } else length += chord;
  }
  return { length, area: Math.abs(signedArea / 2 + segArea) };
}

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

export function extractDxf(text: string, kind: 'DXF' | 'DWG', opts?: { factorToMeters?: number }): ExtractResult {
  const { insunits, entities } = parse(readPairs(text));
  const declared = insunits !== null && UNITS[insunits] ? { code: insunits, label: UNITS[insunits].label, factorToMeters: UNITS[insunits].factor } : null;
  const f = opts?.factorToMeters ?? declared?.factorToMeters ?? 1;
  const warnings: string[] = [];
  const details: string[] = [];

  if (!declared && !opts?.factorToMeters) {
    warnings.push('O desenho não informa a unidade (INSUNITS). Os valores abaixo supõem metros. Escolha a unidade correta do desenho e confira.');
  } else if (!declared) {
    details.push('Unidade escolhida pelo usuário (o desenho não a informa).');
  } else {
    details.push(`Unidade do desenho: ${declared.label}.`);
  }

  const layers = new Map<string, { length: number; area: number; perimeter: number; circles: number; open: number; closed: number }>();
  const layerOf = (l: string) => {
    if (!layers.has(l)) layers.set(l, { length: 0, area: 0, perimeter: 0, circles: 0, open: 0, closed: 0 });
    return layers.get(l)!;
  };
  const blocks = new Map<string, number>();
  const unsupported = new Map<string, number>();
  const read = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  for (const e of entities) {
    if (e.layer.toUpperCase() === 'DEFPOINTS') continue;
    switch (e.type) {
      case 'LINE': {
        const x1 = num(e.pairs, 10) ?? 0;
        const y1 = num(e.pairs, 20) ?? 0;
        const x2 = num(e.pairs, 11) ?? 0;
        const y2 = num(e.pairs, 21) ?? 0;
        layerOf(e.layer).length += Math.hypot(x2 - x1, y2 - y1);
        bump(read, 'LINE');
        break;
      }
      case 'ARC': {
        const r = num(e.pairs, 40) ?? 0;
        let a1 = num(e.pairs, 50) ?? 0;
        let a2 = num(e.pairs, 51) ?? 0;
        if (a2 <= a1) a2 += 360;
        layerOf(e.layer).length += r * ((a2 - a1) * Math.PI) / 180;
        bump(read, 'ARC');
        break;
      }
      case 'CIRCLE':
        layerOf(e.layer).circles += 1;
        bump(read, 'CIRCLE');
        break;
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const closed = ((num(e.pairs, 70) ?? 0) & 1) === 1;
        const pts = e.type === 'LWPOLYLINE' ? lwPoints(e) : polyPoints(e);
        if (pts.length < 2) break;
        const m = measurePath(pts, closed);
        const L = layerOf(e.layer);
        if (closed) {
          L.area += m.area;
          L.perimeter += m.length;
          L.closed += 1;
        } else {
          L.length += m.length;
          L.open += 1;
        }
        bump(read, e.type);
        break;
      }
      case 'INSERT': {
        const name = str(e.pairs, 2);
        if (name && !name.startsWith('*')) bump(blocks, name);
        bump(read, 'INSERT');
        break;
      }
      case 'TEXT':
      case 'MTEXT':
      case 'DIMENSION':
      case 'POINT':
      case 'ATTRIB':
      case 'VIEWPORT':
        break;
      default:
        bump(unsupported, e.type);
    }
  }

  const items: ExtractedItem[] = [];
  const sortedLayers = [...layers.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  for (const [layer, v] of sortedLayers) {
    if (v.length > 0)
      items.push({ key: `L:${layer}`, element: `Camada ${layer}`, measure: 'length', unit: 'm', quantity: round(v.length * f), note: `Soma de linhas, arcos e polilinhas abertas (${v.open} polilinha(s) aberta(s)).`, include: true });
    if (v.closed > 0) {
      items.push({ key: `A:${layer}`, element: `Camada ${layer}`, measure: 'area', unit: 'm²', quantity: round(v.area * f * f), note: `Área de ${v.closed} polilinha(s) fechada(s).`, include: true });
      items.push({ key: `P:${layer}`, element: `Camada ${layer}`, measure: 'perimeter', unit: 'm', quantity: round(v.perimeter * f), note: `Perímetro das ${v.closed} polilinha(s) fechada(s).`, include: false });
    }
    if (v.circles > 0)
      items.push({ key: `C:${layer}`, element: `Camada ${layer} (círculos)`, measure: 'count', unit: 'un', quantity: v.circles, note: 'Contagem de círculos.', include: true });
  }
  for (const [name, n] of [...blocks.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR')))
    items.push({ key: `B:${name}`, element: `Bloco ${name}`, measure: 'count', unit: 'un', quantity: n, note: 'Contagem de vezes que o bloco foi inserido.', include: true });

  if (unsupported.size) {
    warnings.push(
      `Elementos que não foram medidos: ${[...unsupported.entries()].map(([t, n]) => `${n} ${t}`).join(', ')}. Se forem relevantes, faça a medição manual.`
    );
  }
  if (!items.length) warnings.push('Nenhum elemento mensurável foi encontrado neste desenho. É preciso fazer o levantamento manual.');
  details.push(`Entidades lidas: ${[...read.entries()].map(([t, n]) => `${n} ${t}`).join(', ') || 'nenhuma'}.`);
  warnings.push('Só as camadas e blocos do desenho são identificados; o que cada um representa (parede, piso, ponto) precisa ser confirmado por quem conhece o projeto.');

  return { kind, items, warnings, details, drawingUnit: declared };
}
