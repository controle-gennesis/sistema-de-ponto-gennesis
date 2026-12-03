'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { CheckCheck, ImagePlus } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { gravarImagemFundo, lerImagensFundo } from './imagemFundoChat';
import { ChatPdfAttachmentCard } from './ChatPdfAttachmentCard';
import {
  incomingChatBubbleClass,
  ownChatBubbleClass,
  ownChatMetaTextClass,
  ownChatReadCheckClass,
} from './chatBubbleTheme';

const BOLHA_PADRAO = { claro: '#fde4e4', escuro: '#4a2529' };
const FUNDO_PADRAO = { claro: '#f4f6f8', escuro: '#111827' };

// O mapa só oferece tons claros, para o texto continuar legível.
const CLARO_MIN = 65;
const CLARO_MAX = 98;

/** Cores em hexadecimal; vazio quer dizer a cor padrão. */
export type TemaChat = { bolha: string; fundo: string; desenhos: boolean };
const TEMA_PADRAO: TemaChat = { bolha: '', fundo: '', desenhos: true };

const ehCor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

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

function paraHex({ h, s, l }: Hsl): string {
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

/** Versão da cor escolhida para o tema escuro. */
const escurecer = (hex: string, maxSaturacao: number, claridade: number) => {
  const { h, s } = paraHsl(hex);
  return paraHex({ h, s: Math.min(s, maxSaturacao), l: claridade });
};

/** Contraste entre duas cores (1 = iguais, 21 = preto no branco). */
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
        .padStart(2, '0')
    )
    .join('')}`;

/** Cores de letras, ícones e botões que dá para ler em cima do balão. */
function coresSobre(fundo: string) {
  const texto = contraste('#111827', fundo) >= contraste('#ffffff', fundo) ? '#111827' : '#ffffff';
  const claro = texto === '#111827';
  // Se a primeira opção não tiver contraste, tenta a próxima.
  const legivel = (opcoes: string[], minimo: number) => opcoes.find((c) => contraste(c, fundo) >= minimo) ?? texto;
  const { h, s } = paraHsl(fundo);
  const tom = (l: number) => paraHex({ h, s: Math.min(s, 70), l });
  return {
    texto,
    suave: legivel([misturar(texto, fundo, 0.72), misturar(texto, fundo, 0.86)], 4.5),
    destaque: legivel((claro ? [32, 24, 16] : [86, 93]).map(tom), 4.5),
    lida: legivel(claro ? ['#0369a1', '#0c4a6e'] : ['#7dd3fc', '#e0f2fe'], 3),
  };
}

/** Variáveis lidas pelo chatBubbleTheme quando a cor do balão é escolhida. */
function variaveisDoBalao(claro: string, escuro: string): Record<string, string> {
  const c = coresSobre(claro);
  const e = coresSobre(escuro);
  const { h, s } = paraHsl(claro);
  const forte = paraHex({ h, s: Math.min(s, 70), l: 32 });
  return {
    '--chat-texto': c.texto,
    '--chat-suave': c.suave,
    '--chat-destaque': c.destaque,
    '--chat-lida': c.lida,
    // O ícone fica num quadrado quase branco; o botão do áudio leva ícone branco.
    '--chat-icone': forte,
    '--chat-botao': forte,
    '--chat-onda': misturar(forte, claro, 0.4),
    '--chat-texto-escuro': e.texto,
    '--chat-suave-escuro': e.suave,
    '--chat-destaque-escuro': e.destaque,
    '--chat-lida-escuro': e.lida,
  };
}

/** Reduz a foto escolhida antes de guardar. */
async function reduzirImagem(arquivo: File): Promise<string> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
    const tela = document.createElement('canvas');
    tela.width = Math.round(img.width * escala);
    tela.height = Math.round(img.height * escala);
    const ctx = tela.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, 0, tela.width, tela.height);
    return tela.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

type TemaCompleto = { tema: TemaChat; imagem: string | null };
export type EscopoTema = 'conversa' | 'geral';

/** null quando não há nada guardado nessa chave. */
function lerTema(chave: string): TemaChat | null {
  try {
    const texto = localStorage.getItem(chave);
    if (!texto) return null;
    const salvo = JSON.parse(texto);
    return {
      bolha: ehCor(salvo.bolha) ? salvo.bolha : '',
      fundo: ehCor(salvo.fundo) ? salvo.fundo : '',
      desenhos: salvo.desenhos !== false,
    };
  } catch {
    return null;
  }
}

function guardarImagem(chave: string, imagem: string | null) {
  gravarImagemFundo(chave, imagem).catch(() => {
    toast.error('Não deu para guardar a imagem neste navegador. Ela vale só até recarregar.');
  });
}

/**
 * Temas guardados neste navegador: um geral e, se a pessoa quiser, um próprio
 * por conversa, que tem preferência sobre o geral.
 */
export function useTemaChat(userId: string | undefined, chatId: string | null | undefined) {
  // Fotos carregadas de uma vez só, para já estarem prontas ao trocar de conversa.
  const [imagens, setImagens] = useState<Record<string, string | null>>({});
  /** Muda quando um tema é salvo, para reler o que está guardado. */
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let atual = true;
    lerImagensFundo(userId)
      .then((salvas) => {
        if (atual) setImagens((novas) => ({ ...salvas, ...novas }));
      })
      .catch(() => {});
    return () => {
      atual = false;
    };
  }, [userId]);

  // Os temas são lidos durante o desenho: assim a conversa já aparece com a cor dela,
  // sem passar antes pela cor da anterior.
  const donoConversa = userId && chatId ? `${userId}:${chatId}` : null;
  const temaGeral = useMemo(
    () => (userId ? lerTema(`chat-tema:${userId}`) : null) ?? TEMA_PADRAO,
    [userId, versao]
  );
  const temaDaConversa = useMemo(
    () => (donoConversa ? lerTema(`chat-tema:${donoConversa}`) : null),
    [donoConversa, versao]
  );
  const imagemGeral = userId ? imagens[userId] ?? null : null;
  const imagemDaConversa = donoConversa ? imagens[donoConversa] ?? null : null;

  const geral = useMemo(() => ({ tema: temaGeral, imagem: imagemGeral }), [temaGeral, imagemGeral]);
  const proprio = useMemo(
    () => (temaDaConversa ? { tema: temaDaConversa, imagem: imagemDaConversa } : null),
    [temaDaConversa, imagemDaConversa]
  );

  const guardar = (dono: string, tema: TemaChat | null, imagem: string | null) => {
    try {
      if (tema) localStorage.setItem(`chat-tema:${dono}`, JSON.stringify(tema));
      else localStorage.removeItem(`chat-tema:${dono}`);
    } catch {
      toast.error('Não deu para guardar o tema neste navegador.');
    }
    setImagens((atuais) => ({ ...atuais, [dono]: imagem }));
    setVersao((v) => v + 1);
    guardarImagem(dono, imagem);
  };

  /** Aplica e guarda, no tema geral ou só nesta conversa. */
  const salvar = (escopo: EscopoTema, tema: TemaChat, imagem: string | null) => {
    const dono = escopo === 'geral' ? userId : donoConversa;
    if (dono) guardar(dono, tema, imagem);
  };

  /** Apaga o tema próprio da conversa, que volta a seguir o geral. */
  const usarGeral = () => {
    if (donoConversa) guardar(donoConversa, null, null);
  };

  const emUso = proprio ?? geral;
  return { geral, proprio, salvar, usarGeral, atributosTema: atributosDoTema(emUso.tema, emUso.imagem) };
}

/** Vai no elemento que envolve a conversa; o globals.css e as bolhas leem daqui. */
function atributosDoTema(tema: TemaChat, imagem: string | null) {
  const bolha = tema.bolha ? { claro: tema.bolha, escuro: escurecer(tema.bolha, 45, 22) } : BOLHA_PADRAO;
  const fundo = tema.fundo ? { claro: tema.fundo, escuro: escurecer(tema.fundo, 35, 9) } : FUNDO_PADRAO;

  return {
    'data-chat-tema': '',
    'data-chat-desenhos': tema.desenhos || imagem ? 'sim' : 'nao',
    'data-chat-cor': !imagem && tema.fundo ? 'sim' : undefined,
    'data-chat-imagem': imagem ? 'sim' : undefined,
    style: {
      '--chat-bolha': bolha.claro,
      '--chat-bolha-escura': bolha.escuro,
      // Na cor padrão ficam as cores originais (vermelho e cinza).
      ...(tema.bolha ? variaveisDoBalao(bolha.claro, bolha.escuro) : {}),
      '--chat-fundo': fundo.claro,
      '--chat-fundo-escuro': fundo.escuro,
      ...(imagem ? { '--chat-imagem': `url("${imagem}")` } : {}),
    } as React.CSSProperties,
  };
}

const arcoIris = (s: number, l: number) =>
  `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 360].map((h) => paraHex({ h, s, l })).join(', ')})`;

const limitar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Mapa de cor: na horizontal muda a cor, na vertical o quanto é clara. */
function MapaDeCor({ cor, onMudar }: { cor: string; onMudar: (cor: string) => void }) {
  // A posição fica em HSL aqui e só é lida da cor ao montar (a janela remonta quando a
  // cor vem de fora). Recalcular a partir do hexadecimal fazia a intensidade pular.
  const [hsl, setHsl] = useState<Hsl>(() => paraHsl(cor));

  const mudar = (parte: Partial<Hsl>) => {
    const novo = { ...hsl, ...parte };
    setHsl(novo);
    onMudar(paraHex(novo));
  };

  const apontar = (e: React.PointerEvent<HTMLDivElement>) => {
    const caixa = e.currentTarget.getBoundingClientRect();
    const x = limitar((e.clientX - caixa.left) / caixa.width, 0, 1);
    const y = limitar((e.clientY - caixa.top) / caixa.height, 0, 1);
    mudar({ h: x * 360, l: CLARO_MAX - y * (CLARO_MAX - CLARO_MIN) });
  };

  const trilhoRef = useRef<HTMLDivElement>(null);
  const apontarIntensidade = (e: React.PointerEvent) => {
    const caixa = trilhoRef.current?.getBoundingClientRect();
    if (caixa) mudar({ s: limitar((e.clientX - caixa.left) / caixa.width, 0, 1) * 100 });
  };

  const x = (hsl.h / 360) * 100;
  const y = limitar((CLARO_MAX - hsl.l) / (CLARO_MAX - CLARO_MIN), 0, 1) * 100;

  return (
    <div>
      <div
        className="relative h-40 cursor-crosshair touch-none select-none rounded-lg border border-gray-200 dark:border-gray-600"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          apontar(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) apontar(e);
        }}
      >
        <div className="absolute inset-0 rounded-lg" style={{ backgroundImage: arcoIris(hsl.s, CLARO_MIN) }} />
        <div
          className="absolute inset-0 rounded-lg"
          style={{
            backgroundImage: arcoIris(hsl.s, CLARO_MAX),
            maskImage: 'linear-gradient(to bottom, black, transparent)',
            WebkitMaskImage: 'linear-gradient(to bottom, black, transparent)',
          }}
        />
        <span
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
          style={{ left: `${x}%`, top: `${y}%`, backgroundColor: cor }}
        />
      </div>

      <div className="mt-3 flex items-center gap-3 text-sm text-gray-600 dark:text-gray-300">
        Intensidade
        {/* Barra própria: mostra do cinza até a cor viva, no tom escolhido. */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Intensidade da cor"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(hsl.s)}
          className="flex h-6 flex-1 cursor-pointer touch-none select-none items-center px-2.5 outline-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            apontarIntensidade(e);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) apontarIntensidade(e);
          }}
          onKeyDown={(e) => {
            const passo = e.key === 'ArrowRight' ? 5 : e.key === 'ArrowLeft' ? -5 : 0;
            if (!passo) return;
            e.preventDefault();
            mudar({ s: limitar(hsl.s + passo, 0, 100) });
          }}
        >
          <div
            ref={trilhoRef}
            className="relative h-3 w-full rounded-full border border-gray-200 dark:border-gray-600"
            style={{
              backgroundImage: `linear-gradient(to right, ${paraHex({ h: hsl.h, s: 0, l: 75 })}, ${paraHex({ h: hsl.h, s: 100, l: 75 })})`,
            }}
          >
            <span
              className="pointer-events-none absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
              style={{ left: `${hsl.s}%`, backgroundColor: paraHex({ h: hsl.h, s: hsl.s, l: 75 }) }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Conversa de exemplo, com as mesmas classes das mensagens de verdade. */
function Previa({ atributos }: { atributos: React.HTMLAttributes<HTMLDivElement> }) {
  const hora = (
    <>
      10:48
      <CheckCheck size={13} className={ownChatReadCheckClass} />
    </>
  );
  const minha = clsx('ml-auto w-fit max-w-[85%] rounded-xl rounded-tr-[4px] shadow-sm', ownChatBubbleClass);

  return (
    <div
      {...atributos}
      aria-hidden
      className="app-theme-bg pointer-events-none min-h-[320px] select-none overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700"
    >
      <div className="flex flex-col gap-2 p-3">
        <p className="mx-auto rounded-lg bg-white px-3 py-1 text-xs text-gray-600 shadow-sm dark:bg-gray-800 dark:text-gray-300">
          Hoje
        </p>
        <div
          className={clsx('w-fit max-w-[85%] rounded-xl rounded-tl-[4px] px-3.5 py-2 text-sm shadow-sm', incomingChatBubbleClass)}
        >
          Bom dia! Conseguiu ver o arquivo?
          <span className="ml-3 text-[11px] text-gray-500 dark:text-gray-400">10:47</span>
        </div>
        <div className={clsx(minha, 'px-3.5 py-2 text-sm')}>
          Bom dia! Segue aqui.
          <span className={clsx('ml-3 inline-flex items-center gap-1 text-[11px]', ownChatMetaTextClass)}>{hora}</span>
        </div>
        <div className={clsx(minha, '!w-full overflow-hidden')}>
          <ChatPdfAttachmentCard
            fileName="Relatório.pdf"
            fileSize={64400}
            typeLabel="PDF"
            isOwn
            preencher
            meta={hora}
            onOpen={() => {}}
            onSave={() => {}}
          />
        </div>
      </div>
    </div>
  );
}

export function TemaConversaModal({
  isOpen,
  onClose,
  geral,
  proprio,
  onSalvar,
  onUsarGeral,
  apenasGeral = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  geral: TemaCompleto;
  proprio: TemaCompleto | null;
  onSalvar: (escopo: EscopoTema, tema: TemaChat, imagem: string | null) => void;
  onUsarGeral: () => void;
  /** Aberta fora de uma conversa: mexe só no tema geral. */
  apenasGeral?: boolean;
}) {
  // Rascunho: a conversa só muda ao apertar "Pronto". Fechar no X descarta.
  const [escopo, setEscopo] = useState<EscopoTema>('conversa');
  const [tema, setTema] = useState(geral.tema);
  const [imagem, setImagem] = useState(geral.imagem);
  const [versao, setVersao] = useState(0);
  const origem = escopo === 'geral' ? geral : proprio ?? geral;

  const carregar = (de: TemaCompleto) => {
    setTema(de.tema);
    setImagem(de.imagem);
    setVersao((v) => v + 1);
  };

  useEffect(() => {
    if (!isOpen) return;
    setEscopo(apenasGeral ? 'geral' : 'conversa');
    carregar(apenasGeral ? geral : proprio ?? geral);
  }, [isOpen, apenasGeral, geral, proprio]);

  const escolherEscopo = (novo: EscopoTema) => {
    setEscopo(novo);
    carregar(novo === 'geral' ? geral : proprio ?? geral);
  };
  const onMudar = (parte: Partial<TemaChat>) => setTema((atual) => ({ ...atual, ...parte }));
  const titulo = 'mb-3 text-sm font-semibold text-gray-900 dark:text-gray-100';
  const arquivoRef = useRef<HTMLInputElement>(null);
  const [alvo, setAlvo] = useState<'bolha' | 'fundo'>('bolha');

  const cores = {
    bolha: tema.bolha || BOLHA_PADRAO.claro,
    fundo: tema.fundo || FUNDO_PADRAO.claro,
  };

  const mudarCor = (cor: string) => {
    if (alvo === 'fundo' && imagem) setImagem(null);
    onMudar({ [alvo]: cor });
  };

  const escolherArquivo = async (arquivo: File | undefined) => {
    if (!arquivo) return;
    try {
      setImagem(await reduzirImagem(arquivo));
    } catch {
      toast.error('Não foi possível abrir essa imagem.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={apenasGeral ? 'Tema do chat' : 'Tema da conversa'}
      size="xl"
      elevated
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              carregar({ tema: TEMA_PADRAO, imagem: null });
            }}
          >
            Restaurar padrão
          </Button>
          <Button
            type="button"
            variant="error"
            onClick={() => {
              // Sem mudança, não cria um tema próprio para a conversa.
              const mudou =
                imagem !== origem.imagem ||
                tema.bolha !== origem.tema.bolha ||
                tema.fundo !== origem.tema.fundo ||
                tema.desenhos !== origem.tema.desenhos;
              if (mudou) onSalvar(escopo, tema, imagem);
              onClose();
            }}
          >
            Pronto
          </Button>
        </>
      }
    >
      <div className={clsx(!apenasGeral && 'mb-5')}>
        <div className={clsx(apenasGeral && 'hidden')}>
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-700/60">
          {(
            [
              { id: 'conversa', nome: 'Só esta conversa' },
              { id: 'geral', nome: 'Todas as conversas' },
            ] as const
          ).map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={escopo === o.id}
              onClick={() => escolherEscopo(o.id)}
              className={clsx(
                'rounded-md py-1.5 text-sm font-medium transition-colors',
                escopo === o.id
                  ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100'
                  : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
              )}
            >
              {o.nome}
            </button>
          ))}
        </div>
        </div>
        {escopo === 'conversa' && proprio && (
          <button
            type="button"
            onClick={onUsarGeral}
            className="mt-2 text-xs font-semibold text-red-600 hover:underline dark:text-red-400"
          >
            Usar o tema geral
          </button>
        )}
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="min-w-0">
          <p className={titulo}>Cores</p>
          <div className="mb-3 grid grid-cols-2 gap-2">
            {(
              [
                { id: 'bolha', nome: 'Suas mensagens' },
                { id: 'fundo', nome: 'Fundo' },
              ] as const
            ).map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={alvo === o.id}
                onClick={() => setAlvo(o.id)}
                className={clsx(
                  'flex items-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-medium text-gray-900 dark:text-gray-100',
                  alvo === o.id ? 'border-red-600' : 'border-gray-200 dark:border-gray-600'
                )}
              >
                <span
                  className="h-6 w-6 shrink-0 rounded-md border border-gray-300 dark:border-gray-500"
                  style={{ backgroundColor: cores[o.id] }}
                />
                {o.nome}
              </button>
            ))}
          </div>
          {(['bolha', 'fundo'] as const).map((id) => (
            <div key={`${id}-${versao}`} className={clsx(alvo !== id && 'hidden')}>
              <MapaDeCor cor={cores[id]} onMudar={mudarCor} />
            </div>
          ))}

          <p className={clsx(titulo, 'mt-6')}>Imagem de fundo</p>
          <div className="flex items-center gap-3">
            {imagem && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imagem} alt="Fundo escolhido" className="h-11 w-16 rounded-lg border-2 border-red-600 object-cover" />
            )}
            <Button type="button" variant="outline" onClick={() => arquivoRef.current?.click()}>
              <ImagePlus size={16} className="mr-2" />
              {imagem ? 'Trocar imagem' : 'Adicionar imagem'}
            </Button>
            {imagem && (
              <Button type="button" variant="ghost" onClick={() => setImagem(null)}>
                Remover
              </Button>
            )}
            <input
              ref={arquivoRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                void escolherArquivo(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>

          <Checkbox
            className="mt-6"
            label="Mostrar os desenhos no fundo"
            checked={tema.desenhos && !imagem}
            disabled={Boolean(imagem)}
            onChange={(desenhos) => onMudar({ desenhos })}
          />
        </div>
        <div className="flex min-w-0 flex-col">
          <p className={titulo}>Pré-visualização</p>
          <div className="flex flex-1 flex-col [&>*]:flex-1">
            <Previa atributos={atributosDoTema(tema, imagem)} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
