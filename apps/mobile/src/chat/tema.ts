import { useGuardado } from './armazenamento';

/** Cores em hexadecimal; vazio quer dizer a cor padrão. `imagem` é um arquivo no aparelho. */
export type TemaChat = { bolha: string; fundo: string; desenhos: boolean; imagem: string };
export const TEMA_PADRAO: TemaChat = { bolha: '', fundo: '', desenhos: true, imagem: '' };

type Hsl = { h: number; s: number; l: number };

function paraHsl(hex: string): Hsl {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  if (!d) return { h: 0, s: 0, l: l * 100 };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: s * 100, l: l * 100 };
}

export function paraHex({ h, s, l }: Hsl): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const canal = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${canal(0)}${canal(8)}${canal(4)}`;
}

const escurecer = (hex: string, maxSaturacao: number, claridade: number) => {
  const { h, s } = paraHsl(hex);
  return paraHex({ h, s: Math.min(s, maxSaturacao), l: claridade });
};

function contraste(a: string, b: string): number {
  const luz = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [maior, menor] = [luz(a), luz(b)].sort((x, y) => y - x);
  return (maior + 0.05) / (menor + 0.05);
}

const misturar = (a: string, b: string, parteDeA: number) =>
  `#${[1, 3, 5]
    .map((i) =>
      Math.round(parseInt(a.slice(i, i + 2), 16) * parteDeA + parseInt(b.slice(i, i + 2), 16) * (1 - parteDeA))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

export type CoresDoBalao = { fundo: string; texto: string; suave: string; destaque: string; lida: string };

/** Letras, ícones e confirmação de leitura que dá para ler em cima do balão. */
function coresSobre(fundo: string): CoresDoBalao {
  const texto = contraste('#111827', fundo) >= contraste('#ffffff', fundo) ? '#111827' : '#ffffff';
  const claro = texto === '#111827';
  const legivel = (opcoes: string[], minimo: number) => opcoes.find((c) => contraste(c, fundo) >= minimo) ?? texto;
  const { h, s } = paraHsl(fundo);
  const tom = (l: number) => paraHex({ h, s: Math.min(s, 70), l });
  return {
    fundo,
    texto,
    suave: legivel([misturar(texto, fundo, 0.72), misturar(texto, fundo, 0.86)], 4.5),
    destaque: legivel((claro ? [32, 24, 16] : [86, 93]).map(tom), 4.5),
    lida: legivel(claro ? ['#0369a1', '#0c4a6e'] : ['#7dd3fc', '#e0f2fe'], 3),
  };
}

export function coresDoTema(tema: TemaChat, escuro: boolean) {
  const bolha = tema.bolha
    ? escuro
      ? escurecer(tema.bolha, 45, 22)
      : tema.bolha
    : escuro
      ? '#4a2529'
      : '#fde4e4';
  const fundo = tema.fundo
    ? escuro
      ? escurecer(tema.fundo, 35, 9)
      : tema.fundo
    : escuro
      ? '#111827'
      : '#f4f6f8';
  return { minha: coresSobre(bolha), deles: coresSobre(escuro ? '#1f2937' : '#ffffff'), fundo };
}

const MATIZES = [0, 25, 45, 90, 140, 175, 200, 220, 255, 285, 320];

/** Mapa de cores: só tons claros, para o texto continuar legível. Uma linha por intensidade. */
export const MAPA_DE_CORES: string[][] = [
  { s: 95, l: 94 },
  { s: 85, l: 87 },
  { s: 75, l: 78 },
  { s: 65, l: 68 },
].map(({ s, l }) => [...MATIZES.map((h) => paraHex({ h, s, l })), paraHex({ h: 220, s: 12, l })]);

type Guardado = TemaChat | null;

/** Cada conversa pode ter o seu tema; sem ele, vale o geral. */
export function useTemaChat(userId: string, chatId?: string) {
  const [geral, gravarGeral] = useGuardado<Guardado>(userId ? `chat-tema:${userId}` : null, null);
  const [proprio, gravarProprio] = useGuardado<Guardado>(
    userId && chatId ? `chat-tema:${userId}:${chatId}` : null,
    null,
  );
  return {
    tema: { ...TEMA_PADRAO, ...(proprio ?? geral ?? {}) },
    temProprio: Boolean(proprio),
    salvar: (tema: TemaChat, escopo: 'conversa' | 'geral') => {
      if (escopo === 'conversa') {
        gravarProprio(tema);
        return;
      }
      gravarGeral(tema);
      gravarProprio(null);
    },
    usarGeral: () => gravarProprio(null),
  };
}
