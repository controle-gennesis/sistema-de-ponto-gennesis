/**
 * Fogos de artifício em tela cheia (Ano Novo, temporário).
 * Os foguetes sobem e explodem com rastros e brilho, em cores vivas que aparecem tanto no
 * tema claro quanto no escuro (sem escurecer a tela). Desenha num <canvas> sem pegar cliques
 * e se remove ao acabar.
 */
type Particula = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  vida: number;
  max: number;
  cor: string;
  tam: number;
  arrasto: number;
  grav: number;
  pisca: boolean;
  crepita: boolean;
  rastro: { x: number; y: number }[];
  rastroMax: number;
};
type Foguete = { x: number; y: number; vx: number; vy: number; alvoY: number; cor: string; cor2: string; tipo: string };

const PALETA = ['#ff9f0a', '#ff2d6f', '#6c4dff', '#00c2a0', '#ff6a00', '#1e9bff', '#ee2b2b', '#7ed321'];
const DOURADO = '#f5a300';

const sprites = new Map<string, HTMLCanvasElement>();
function sprite(cor: string) {
  let s = sprites.get(cor);
  if (s) return s;
  s = document.createElement('canvas');
  s.width = s.height = 64;
  const c = s.getContext('2d')!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, cor);
  g.addColorStop(0.22, cor);
  g.addColorStop(0.5, cor + '55');
  g.addColorStop(1, cor + '00');
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  sprites.set(cor, s);
  return s;
}

const LIMITE = 700;
let ativo: { estender: (ms: number) => void } | null = null;

export function soltarFogos(duracaoMs = 9000) {
  if (typeof document === 'undefined') return;
  if (ativo) {
    ativo.estender(duracaoMs);
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483000;pointer-events:none;';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }

  let W = 0;
  let H = 0;
  const ajustar = () => {
    const dpr = 1;
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  ajustar();
  window.addEventListener('resize', ajustar);

  const foguetes: Foguete[] = [];
  const particulas: Particula[] = [];
  const t0 = performance.now();
  let fim = t0 + duracaoMs;
  let proximo = t0 + 500;
  let anterior = t0;

  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  const escolher = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)];
  const escala = Math.max(0.65, Math.min(1.3, Math.min(W, H) / 800));

  const lancar = (xAlvo?: number) => {
    const x = xAlvo ?? rand(W * 0.12, W * 0.88);
    const alvoY = rand(H * 0.16, H * 0.46);
    const cor = escolher(PALETA);
    foguetes.push({
      x,
      y: H + 8,
      vx: rand(-18, 18),
      vy: -Math.sqrt(2 * 520 * (H - alvoY)) * 0.99,
      alvoY,
      cor,
      cor2: escolher(PALETA),
      tipo: escolher(['peonia', 'crisantemo', 'salgueiro', 'anel', 'coracao', 'duplo', 'estrela', 'espiral', 'saturno', 'flor', 'borboleta', 'chuva']),
    });
  };

  const nova = (p: Partial<Particula> & Pick<Particula, 'x' | 'y' | 'vx' | 'vy' | 'cor'>): Particula => ({
    vida: 0,
    max: 1.6,
    tam: 2,
    arrasto: 1.9,
    grav: 55,
    pisca: false,
    crepita: false,
    rastro: [],
    rastroMax: 9,
    ...p,
  });

  const explodir = (f: Foguete) => {
    const { x, y } = f;
    const V = rand(260, 340) * escala;
    const esfera = (n: number, cor: (i: number) => string, opts: Partial<Particula>) => {
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2);
        const z = rand(-1, 1);
        const r = Math.sqrt(1 - z * z); // projeção de uma esfera: borda mais densa, como no céu
        const v = V * (0.82 + Math.random() * 0.18);
        particulas.push(nova({ x, y, vx: Math.cos(a) * r * v, vy: Math.sin(a) * r * v, cor: cor(i), ...opts }));
      }
    };
    // formas desenhadas: cada ponto (x, y entre -1 e 1) vira uma partícula que sai nessa direção
    const contorno = (pts: [number, number][], cor: (i: number) => string, opts: Partial<Particula>, tamanho: number) => {
      pts.forEach(([px, py], i) => {
        particulas.push(nova({ x, y, vx: px * V * tamanho, vy: py * V * tamanho, cor: cor(i), ...opts }));
      });
    };
    switch (f.tipo) {
      case 'crisantemo':
        esfera(100, (i) => (i % 5 === 0 ? '#ffd23f' : f.cor), { max: rand(1.9, 2.4), rastroMax: 12, arrasto: 1.7, tam: 2.1, crepita: true });
        break;
      case 'salgueiro':
        esfera(60, () => DOURADO, { max: rand(2.6, 3.2), rastroMax: 11, arrasto: 2.6, grav: 70, tam: 1.9, pisca: false });
        break;
      case 'duplo':
        esfera(60, () => f.cor, { max: 1.9, rastroMax: 10 });
        esfera(40, () => f.cor2, { max: 1.7, rastroMax: 9 });
        break;
      case 'anel': {
        const inc = rand(0.35, 1);
        const rot = rand(0, Math.PI);
        for (let i = 0; i < 56; i++) {
          const a = (i / 56) * Math.PI * 2;
          const px = Math.cos(a) * V * 0.95;
          const py = Math.sin(a) * V * 0.95 * inc;
          particulas.push(
            nova({ x, y, vx: px * Math.cos(rot) - py * Math.sin(rot), vy: px * Math.sin(rot) + py * Math.cos(rot), cor: f.cor, max: 1.8, rastroMax: 8, arrasto: 1.7 })
          );
        }
        esfera(30, () => f.cor2, { max: 1.3, rastroMax: 6 });
        break;
      }
      case 'coracao':
        for (let i = 0; i < 64; i++) {
          const a = (i / 64) * Math.PI * 2;
          const s = (V * 0.95) / 17;
          particulas.push(
            nova({
              x,
              y,
              vx: s * 16 * Math.pow(Math.sin(a), 3),
              vy: -s * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)),
              cor: '#ff2d6f',
              max: 2,
              rastroMax: 8,
              arrasto: 1.9,
              grav: 40,
            })
          );
        }
        break;
      case 'estrela': {
        // estrela de 5 pontas: as partículas saem ao longo do contorno
        const rot = rand(-0.25, 0.25);
        const vert: [number, number][] = [];
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + (k * Math.PI) / 5 + rot;
          const r = k % 2 === 0 ? 1 : 0.42;
          vert.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
        const pts: [number, number][] = [];
        for (let k = 0; k < 10; k++) {
          const [ax, ay] = vert[k];
          const [bx, by] = vert[(k + 1) % 10];
          for (let j = 0; j < 7; j++) pts.push([ax + ((bx - ax) * j) / 7, ay + ((by - ay) * j) / 7]);
        }
        contorno(pts, () => '#ffb300', { max: 2, rastroMax: 8, arrasto: 1.9, grav: 35 }, 1.05);
        esfera(20, () => '#fff2a8', { max: 1.2, rastroMax: 5 });
        break;
      }
      case 'espiral': {
        // dois braços girando para fora, como um redemoinho
        const giro = Math.random() < 0.5 ? 1 : -1;
        const pts: [number, number][] = [];
        for (let braco = 0; braco < 2; braco++) {
          for (let j = 0; j < 36; j++) {
            const t = j / 36;
            const a = braco * Math.PI + giro * t * Math.PI * 2.4;
            pts.push([Math.cos(a) * (0.12 + t * 0.88), Math.sin(a) * (0.12 + t * 0.88)]);
          }
        }
        contorno(pts, (i) => (i < 36 ? f.cor : f.cor2), { max: 2.1, rastroMax: 10, arrasto: 1.8, grav: 30 }, 1);
        break;
      }
      case 'saturno': {
        // bola com um anel inclinado em volta
        esfera(46, () => f.cor, { max: 1.9, rastroMax: 9, arrasto: 1.9 });
        const rot = rand(-0.6, 0.6);
        const pts: [number, number][] = [];
        for (let k = 0; k < 54; k++) {
          const a = (k / 54) * Math.PI * 2;
          const px = Math.cos(a) * 1.25;
          const py = Math.sin(a) * 0.28;
          pts.push([px * Math.cos(rot) - py * Math.sin(rot), px * Math.sin(rot) + py * Math.cos(rot)]);
        }
        contorno(pts, () => '#ffd23f', { max: 2, rastroMax: 8, arrasto: 1.8, grav: 30 }, 0.9);
        break;
      }
      case 'flor': {
        // pétalas (curva de rosa) com miolo de outra cor
        const petalas = escolher([4, 5, 6]);
        const rot = rand(0, Math.PI);
        const pts: [number, number][] = [];
        const n = 84;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2;
          const r = Math.abs(Math.cos((petalas * a) / 2));
          pts.push([Math.cos(a + rot) * r, Math.sin(a + rot) * r]);
        }
        contorno(pts, () => f.cor, { max: 2, rastroMax: 8, arrasto: 1.8, grav: 35 }, 1);
        esfera(22, () => '#ffd23f', { max: 1.4, rastroMax: 6, arrasto: 2.6 });
        break;
      }
      case 'borboleta': {
        // curva da borboleta (simétrica, asas abertas)
        const pts: [number, number][] = [];
        const n = 96;
        for (let k = 0; k < n; k++) {
          const t = (k / n) * Math.PI * 12;
          const r = Math.exp(Math.sin(t)) - 2 * Math.cos(4 * t) + Math.pow(Math.sin((2 * t - Math.PI) / 24), 5);
          pts.push([(Math.sin(t) * r) / 4.2, (-Math.cos(t) * r) / 4.2]);
        }
        contorno(pts, (i) => (i % 2 === 0 ? f.cor : f.cor2), { max: 2.1, rastroMax: 8, arrasto: 1.8, grav: 30 }, 1);
        break;
      }
      case 'chuva':
        // cometas dourados que sobem em leque e caem em fios compridos
        for (let i = 0; i < 40; i++) {
          const a = -Math.PI / 2 + rand(-1.25, 1.25);
          const v = V * rand(0.35, 0.95);
          particulas.push(nova({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, cor: i % 4 === 0 ? '#fff2a8' : DOURADO, max: rand(2.8, 3.6), rastroMax: 16, arrasto: 1.6, grav: 120, tam: 1.8 }));
        }
        break;
      default:
        esfera(100, (i) => (i % 6 === 0 ? '#ffd23f' : f.cor), { max: rand(1.6, 2.2), rastroMax: 12, tam: 2.2, crepita: Math.random() < 0.4 });
    }
    // miolo brilhante
    for (let i = 0; i < 14; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(10, 70);
      particulas.push(nova({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, cor: '#ff9f0a', max: rand(0.5, 0.9), tam: 2.6, rastroMax: 3 }));
    }
  };

  const quadro = (agora: number) => {
    const dt = Math.min((agora - anterior) / 1000, 0.05);
    anterior = agora;
    const emCena = agora < fim;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);

    if (agora < fim - 1800 && agora >= proximo) {
      const rajada = Math.random() < 0.18 ? 2 : 1;
      for (let i = 0; i < rajada; i++) lancar();
      proximo = agora + rand(550, 1100);
    }

    // foguetes subindo
    for (let i = foguetes.length - 1; i >= 0; i--) {
      const f = foguetes[i];
      f.vy += 520 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      for (let k = 0; k < 1; k++) {
        particulas.push(
          nova({ x: f.x + rand(-1.5, 1.5), y: f.y, vx: rand(-22, 22), vy: rand(20, 90), cor: '#ff8a00', max: rand(0.35, 0.7), tam: 1.2, rastroMax: 2, arrasto: 2.5, grav: 120 })
        );
      }
      if (f.y <= f.alvoY || f.vy > -30) {
        explodir(f);
        foguetes.splice(i, 1);
        continue;
      }
      ctx.drawImage(sprite('#ff9f0a'), f.x - 7, f.y - 7, 14, 14);
    }

    // partículas: atualiza tudo e desenha em lotes por cor (poucas chamadas de desenho por quadro)
    const lotes = new Map<string, { p: Particula; f: number }[]>();
    for (let i = particulas.length - 1; i >= 0; i--) {
      const p = particulas[i];
      p.vida += dt;
      if (p.vida >= p.max) {
        if (p.crepita && particulas.length < LIMITE) {
          for (let k = 0; k < 2; k++) {
            particulas.push(nova({ x: p.x, y: p.y, vx: rand(-55, 55), vy: rand(-55, 55), cor: '#ff9f0a', max: rand(0.25, 0.5), tam: 1.3, rastroMax: 2, pisca: true, arrasto: 3 }));
          }
        }
        particulas.splice(i, 1);
        continue;
      }
      const d = Math.exp(-p.arrasto * dt);
      p.vx *= d;
      p.vy = p.vy * d + p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rastro.push({ x: p.x, y: p.y });
      if (p.rastro.length > p.rastroMax) p.rastro.shift();

      const r = 1 - p.vida / p.max;
      let f = Math.min(1, r * 2.2);
      if (p.pisca && Math.sin(p.vida * 38 + i) < -0.2) f = 0;
      if (f <= 0.04) continue;
      let l = lotes.get(p.cor);
      if (!l) lotes.set(p.cor, (l = []));
      l.push({ p, f });
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    lotes.forEach((lista, cor) => {
      ctx.strokeStyle = cor;
      ctx.fillStyle = cor;
      ctx.globalAlpha = 0.8;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (const { p, f } of lista) {
        const len = p.rastro.length;
        if (len < 2) continue;
        const n = Math.min(len, Math.max(2, Math.ceil(len * Math.min(1, f * 1.4))));
        const ini = len - n;
        ctx.moveTo(p.rastro[ini].x, p.rastro[ini].y);
        for (let k = ini + 1; k < len; k++) ctx.lineTo(p.rastro[k].x, p.rastro[k].y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      for (const { p, f } of lista) {
        const s = p.tam * (0.6 + 0.6 * f);
        ctx.moveTo(p.x + s, p.y);
        ctx.arc(p.x, p.y, s, 0, Math.PI * 2);
      }
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    if (emCena || particulas.length > 0 || foguetes.length > 0) {
      raf = requestAnimationFrame(quadro);
    } else {
      window.removeEventListener('resize', ajustar);
      canvas.remove();
      ativo = null;
    }
  };

  let raf = 0;
  ativo = {
    estender: (ms: number) => {
      fim = Math.max(fim, performance.now() + ms);
    },
  };
  lancar(W * 0.3);
  lancar(W * 0.7);
  raf = requestAnimationFrame(quadro);
}
