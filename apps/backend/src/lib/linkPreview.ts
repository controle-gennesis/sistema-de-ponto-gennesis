/**
 * Título, descrição e imagem de um link colado no chat. Quem escolhe o endereço é o usuário, então
 * só vale site público: nada de rede interna, outras portas ou redirecionamento para dentro.
 */
import http from 'http';
import https from 'https';
import dns from 'dns';
import net from 'net';

export type PreviaDeLink = { url: string; title: string; description: string | null; image: string | null; site: string };

const bloqueados = new net.BlockList();
for (const [rede, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
] as const) bloqueados.addSubnet(rede, bits, 'ipv4');
for (const [rede, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) {
  bloqueados.addSubnet(rede, bits, 'ipv6');
}
const publicosV6 = new net.BlockList();
publicosV6.addSubnet('2000::', 3, 'ipv6');

export function enderecoPublico(ip: string): boolean {
  const versao = net.isIP(ip);
  if (versao === 4) return !bloqueados.check(ip, 'ipv4');
  if (versao === 6) return publicosV6.check(ip, 'ipv6') && !bloqueados.check(ip, 'ipv6');
  return false;
}

/** Confere o IP na hora de conectar, para o nome não apontar para outro lugar depois da checagem. */
const resolver: net.LookupFunction = (host, options, callback) => {
  dns.lookup(host, { all: true }, (erro, enderecos) => {
    if (erro) return callback(erro, '', 4);
    if (!enderecos.length || enderecos.some((e) => !enderecoPublico(e.address))) {
      return callback(new Error('Endereço não permitido'), '', 4);
    }
    if ((options as { all?: boolean }).all) return (callback as any)(null, enderecos);
    callback(null, enderecos[0].address, enderecos[0].family);
  });
};

function baixar(endereco: string, saltos = 0): Promise<{ html: string; url: URL }> {
  return new Promise((resolve, reject) => {
    const url = new URL(endereco);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || (net.isIP(host) && !enderecoPublico(host))) {
      return reject(new Error('Endereço não permitido'));
    }
    const pedido = (url.protocol === 'https:' ? https : http).get(
      url,
      {
        lookup: resolver,
        timeout: 5000,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)', Accept: 'text/html', 'Accept-Encoding': 'identity' },
      },
      (res) => {
        const destino = res.headers.location;
        if (destino && res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
          res.destroy();
          if (saltos >= 3) return reject(new Error('Muitos redirecionamentos'));
          return resolve(baixar(new URL(destino, url).toString(), saltos + 1));
        }
        if (res.statusCode !== 200 || !String(res.headers['content-type']).includes('text/html')) {
          res.destroy();
          return reject(new Error('Sem prévia'));
        }
        const partes: Buffer[] = [];
        let total = 0;
        const pronto = () => resolve({ html: Buffer.concat(partes).toString('utf8'), url });
        res.on('data', (parte: Buffer) => {
          partes.push(parte);
          total += parte.length;
          // O que interessa está no começo da página.
          if (total > 300_000) {
            res.destroy();
            pronto();
          }
        });
        res.on('end', pronto);
        res.on('error', reject);
      },
    );
    // Página que pinga devagar também tem prazo.
    const prazo = setTimeout(() => pedido.destroy(new Error('Demorou demais')), 8000);
    pedido.on('close', () => clearTimeout(prazo));
    pedido.on('timeout', () => pedido.destroy(new Error('Demorou demais')));
    pedido.on('error', reject);
  });
}

const entidades: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const limpar = (t: string, max: number) =>
  t
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (tudo, e: string) => {
      if (e[0] !== '#') return entidades[e.toLowerCase()] ?? tudo;
      const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tudo;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

function meta(html: string, nome: string): string {
  const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${nome}["'][^>]*>`, 'i').exec(html)?.[0];
  return (tag && /content=(?:"([^"]*)"|'([^']*)')/i.exec(tag)?.slice(1).find(Boolean)) || '';
}

const guardadas = new Map<string, { previa: PreviaDeLink | null; ate: number }>();

export async function previaDoLink(endereco: string): Promise<PreviaDeLink | null> {
  const guardada = guardadas.get(endereco);
  if (guardada && guardada.ate > Date.now()) return guardada.previa;
  let previa: PreviaDeLink | null = null;
  try {
    const { html, url } = await baixar(endereco);
    const title = limpar(meta(html, 'og:title') || /<title[^>]*>([^<]*)/i.exec(html)?.[1] || '', 150);
    const imagem = meta(html, 'og:image');
    const absoluta = imagem ? new URL(limpar(imagem, 600), url) : null;
    if (title) {
      previa = {
        url: endereco,
        title,
        description: limpar(meta(html, 'og:description') || meta(html, 'description'), 220) || null,
        image: absoluta?.protocol === 'https:' ? absoluta.toString() : null,
        site: url.hostname.replace(/^www\./, ''),
      };
    }
  } catch {
    previa = null;
  }
  if (guardadas.size > 500) guardadas.clear();
  guardadas.set(endereco, { previa, ate: Date.now() + 6 * 3600_000 });
  return previa;
}
