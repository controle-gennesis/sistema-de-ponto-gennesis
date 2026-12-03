/**
 * Tempo de um áudio anexado. O app do celular não consegue ler o WEBM que o navegador grava
 * (nem o cabeçalho dele traz a duração), então quem mede é o servidor.
 */

// Elementos do WEBM que têm outros dentro: basta entrar neles.
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const CLUSTER = 0x1f43b675;
const BLOCK_GROUP = 0xa0;
const ENTRAR = new Set([SEGMENT, INFO, CLUSTER, BLOCK_GROUP]);

/** Número de tamanho variável do EBML. `comMarca` mantém o bit que indica o tamanho (usado nos IDs). */
function vint(b: Buffer, pos: number, comMarca: boolean) {
  const primeiro = b[pos];
  if (!primeiro) return null;
  let bytes = 1;
  while (!(primeiro & (0x80 >> (bytes - 1)))) bytes++;
  if (pos + bytes > b.length) return null;
  let valor = comMarca ? primeiro : primeiro & (0xff >> bytes);
  for (let i = 1; i < bytes; i++) valor = valor * 256 + b[pos + i];
  return { valor, bytes };
}

const inteiro = (b: Buffer) => b.reduce((total, byte) => total * 256 + byte, 0);

function segundosDoWebm(b: Buffer): number | null {
  let pos = 0;
  let escala = 1_000_000; // nanossegundos por unidade de tempo
  let declarada = 0;
  let grupo = 0;
  let ultimo = 0;

  while (pos < b.length) {
    const id = vint(b, pos, true);
    if (!id) break;
    const tamanho = vint(b, pos + id.bytes, false);
    if (!tamanho) break;
    const inicio = pos + id.bytes + tamanho.bytes;
    // O navegador grava sem saber o tamanho final; nesses elementos só dá para entrar.
    if (ENTRAR.has(id.valor)) {
      pos = inicio;
      continue;
    }
    const fim = inicio + tamanho.valor;
    if (fim > b.length) break;
    const dados = b.subarray(inicio, fim);

    if (id.valor === 0x2ad7b1) escala = inteiro(dados) || escala;
    else if (id.valor === 0x4489 && dados.length >= 4) declarada = dados.length === 8 ? dados.readDoubleBE(0) : dados.readFloatBE(0);
    else if (id.valor === 0xe7) {
      grupo = inteiro(dados);
      ultimo = Math.max(ultimo, grupo);
    } else if (id.valor === 0xa3 || id.valor === 0xa1) {
      const faixa = vint(dados, 0, false);
      if (faixa && dados.length >= faixa.bytes + 2) ultimo = Math.max(ultimo, grupo + dados.readInt16BE(faixa.bytes));
    }
    pos = fim;
  }

  const unidades = declarada || ultimo;
  return unidades ? (unidades * escala) / 1_000_000_000 : null;
}

/** MP4/M4A: a duração fica no bloco `mvhd`. */
function segundosDoMp4(b: Buffer): number | null {
  const achou = b.indexOf('mvhd');
  if (achou < 0) return null;
  const versao = b[achou + 4];
  const base = achou + 8;
  if (base + (versao === 1 ? 28 : 16) > b.length) return null;
  const escala = b.readUInt32BE(base + (versao === 1 ? 16 : 8));
  const total = versao === 1 ? Number(b.readBigUInt64BE(base + 20)) : b.readUInt32BE(base + 12);
  return escala && total ? total / escala : null;
}

export function duracaoDoAudio(conteudo: Buffer): number | null {
  if (conteudo.length > 4 && conteudo.readUInt32BE(0) === 0x1a45dfa3) return segundosDoWebm(conteudo);
  if (conteudo.subarray(4, 8).toString('latin1') === 'ftyp') return segundosDoMp4(conteudo);
  return null;
}
