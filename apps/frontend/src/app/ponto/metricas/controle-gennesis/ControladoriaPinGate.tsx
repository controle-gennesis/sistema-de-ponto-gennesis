'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Delete, Loader2, Lock } from 'lucide-react';
import api from '@/lib/api';
import { setControladoriaPinToken } from '@/lib/controladoriaPinToken';

type Status = { exigePin: boolean; horas: number };
type Desbloqueio = { token: string | null; expiraEm: string | null };

/**
 * Tela de proteção da Controladoria Gennesis (TV da diretoria). Para quem tem "Exigir PIN"
 * marcado, nada da página aparece antes do PIN certo: só a tela escura com o teclado.
 * Enquanto o PIN é digitado, a página vai carregando escondida por trás (o que não depende
 * do PIN), e o resto é buscado assim que o PIN é aceito. Volta a pedir ao recarregar,
 * quando a tela apaga (TV em espera) e 2 horas depois do último PIN.
 * Se não der para saber se o usuário precisa de PIN (servidor fora do ar), não mostra nada.
 */
export function ControladoriaPinGate({ children }: { children: () => React.ReactNode }) {
  const queryClient = useQueryClient();
  const statusQ = useQuery({
    queryKey: ['controladoria-pin-status'],
    queryFn: async () => (await api.get<{ data: Status }>('/metricas/controle-gennesis/pin/status')).data.data,
    staleTime: 0,
    gcTime: 0,
    retry: true,
    retryDelay: (n) => Math.min(2000 * (n + 1), 10_000),
  });
  const [expiraEm, setExpiraEm] = useState<number | null>(null);
  /** Muda a cada bloqueio: a página escondida é montada de novo, sem nada do que já mostrou. */
  const [montagem, setMontagem] = useState(0);

  const bloquear = useCallback(() => {
    setControladoriaPinToken(null);
    setExpiraEm(null);
    // Tira da memória da página tudo o que foi carregado enquanto estava liberado.
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'controladoria-pin-status' });
    setMontagem((m) => m + 1);
  }, [queryClient]);

  const exigePin = statusQ.data?.exigePin === true;
  const liberado = exigePin && expiraEm !== null && expiraEm > Date.now();

  // TV em espera ou tela apagada: bloqueia na hora.
  useEffect(() => {
    if (!exigePin) return;
    const aoMudar = () => {
      if (document.visibilityState === 'hidden') bloquear();
    };
    document.addEventListener('visibilitychange', aoMudar);
    window.addEventListener('pagehide', bloquear);
    return () => {
      document.removeEventListener('visibilitychange', aoMudar);
      window.removeEventListener('pagehide', bloquear);
    };
  }, [exigePin, bloquear]);

  // 2 horas depois do PIN: bloqueia de novo.
  useEffect(() => {
    if (expiraEm === null) return;
    const t = window.setTimeout(bloquear, Math.max(0, expiraEm - Date.now()));
    return () => window.clearTimeout(t);
  }, [expiraEm, bloquear]);

  // Ao sair da página, o token não fica para trás.
  useEffect(() => () => setControladoriaPinToken(null), []);

  // Ainda sem resposta (ou servidor fora do ar): tela escura, tentando de novo sozinha.
  if (!statusQ.data) {
    return (
      <TelaEscura>
        <Loader2 className="h-10 w-10 animate-spin text-gray-500" aria-hidden />
        {statusQ.failureCount > 0 ? (
          <p className="mt-4 text-base text-gray-500">Sem conexão com o servidor. Tentando de novo…</p>
        ) : null}
      </TelaEscura>
    );
  }
  if (!exigePin) return <>{children()}</>;

  return (
    <>
      {/* A página fica montada e escondida: carrega enquanto o PIN é digitado. */}
      <div key={montagem} hidden={!liberado} aria-hidden={!liberado}>
        {children()}
      </div>
      {liberado ? null : (
        <TecladoPin
          onDesbloqueado={(d) => {
            if (!d.token || !d.expiraEm) {
              void statusQ.refetch();
              return;
            }
            setControladoriaPinToken(d.token);
            setExpiraEm(new Date(d.expiraEm).getTime());
            // O que o servidor recusou sem o PIN é buscado agora, com o PIN.
            void queryClient.refetchQueries({ queryKey: ['controle-gennesis'] });
            void queryClient.refetchQueries({ predicate: (q) => q.state.status === 'error' });
          }}
        />
      )}
    </>
  );
}

function TelaEscura({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[9990] flex flex-col items-center justify-center overflow-hidden bg-[#05070d] px-6 text-gray-100">
      {/* Fundo: brilho vermelho suave e grade discreta. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60rem 40rem at 15% -10%, rgba(220,38,38,0.22), transparent 60%), radial-gradient(50rem 35rem at 110% 110%, rgba(127,29,29,0.28), transparent 60%)',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.6) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 75%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 30%, transparent 75%)',
        }}
      />
      <div className="relative flex flex-col items-center">{children}</div>
    </div>
  );
}

/** Hora e data grandes: na TV, a tela de PIN também serve de relógio. */
function Relogio() {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setAgora(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const data = agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="mb-5 text-center">
      <div className="text-5xl font-light tabular-nums tracking-tight text-white">
        {agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
      </div>
      <div className="mt-1 text-sm capitalize text-gray-400 sm:text-base">{data}</div>
    </div>
  );
}

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'apagar'] as const;

function TecladoPin({ onDesbloqueado }: { onDesbloqueado: (d: Desbloqueio) => void }) {
  const [pin, setPin] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [travadoAte, setTravadoAte] = useState<number | null>(null);
  const [agora, setAgora] = useState(() => Date.now());
  const primeiraTecla = useRef<HTMLButtonElement>(null);

  const travado = travadoAte !== null && travadoAte > agora;

  useEffect(() => {
    primeiraTecla.current?.focus();
  }, []);

  useEffect(() => {
    if (!travadoAte) return;
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [travadoAte]);

  const enviar = useCallback(
    async (valor: string) => {
      setEnviando(true);
      setErro(null);
      try {
        const res = await api.post<{ data: Desbloqueio }>('/metricas/controle-gennesis/pin/desbloquear', { pin: valor });
        onDesbloqueado(res.data.data);
      } catch (e) {
        const resp = (e as { response?: { status?: number; data?: { message?: string; data?: { travadoAte?: string | null } } } })
          ?.response;
        if (resp?.data?.data?.travadoAte) {
          setTravadoAte(new Date(resp.data.data.travadoAte).getTime());
          setAgora(Date.now());
        }
        setErro(resp?.data?.message || 'Não foi possível conferir o PIN.');
        setPin('');
      } finally {
        setEnviando(false);
      }
    },
    [onDesbloqueado]
  );

  const digitar = useCallback(
    (tecla: string) => {
      if (enviando || travado) return;
      if (tecla === 'apagar') {
        setPin((p) => p.slice(0, -1));
        return;
      }
      if (!/^\d$/.test(tecla)) return;
      if (pin.length >= 3) return;
      setErro(null);
      const novo = pin + tecla;
      setPin(novo);
      if (novo.length === 3) void enviar(novo);
    },
    [pin, enviando, travado, enviar]
  );

  // Teclas numéricas do controle remoto ou do teclado.
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        digitar(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        digitar('apagar');
      }
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [digitar]);

  const segundos = travadoAte ? Math.max(0, Math.ceil((travadoAte - agora) / 1000)) : 0;

  return (
    <TelaEscura>
      <style>{`
        @keyframes pin-tremer { 0%,100% { transform: translateX(0) } 20%,60% { transform: translateX(-10px) } 40%,80% { transform: translateX(10px) } }
        @keyframes pin-entrar { from { opacity: 0; transform: translateY(12px) scale(.98) } to { opacity: 1; transform: none } }
      `}</style>
      <Relogio />

      <div
        className="w-[22rem] max-w-[92vw] rounded-3xl border border-white/10 bg-white/[0.04] px-8 pb-6 pt-6 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl"
        style={{ animation: 'pin-entrar .35s ease-out' }}
      >
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-red-500 to-red-700 shadow-[0_10px_30px_-5px_rgba(220,38,38,0.6)]">
            <Lock className="h-6 w-6 text-white" aria-hidden />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-white sm:text-2xl">Controladoria Gennesis</h1>
          <p className="mt-1 text-sm text-gray-400">Digite o PIN para ver as informações</p>
        </div>

        <div
          key={erro ?? 'ok'}
          className="mt-5 flex justify-center gap-4"
          style={erro ? { animation: 'pin-tremer .4s ease-in-out' } : undefined}
          aria-live="polite"
          aria-label={`${pin.length} de 3 números digitados`}
        >
          {[0, 1, 2].map((i) => {
            const cheio = i < pin.length;
            return (
              <span
                key={i}
                className={`h-4 w-4 rounded-full transition-all duration-200 ${
                  erro
                    ? 'bg-red-500/80'
                    : cheio
                      ? 'scale-110 bg-red-500 shadow-[0_0_14px_rgba(239,68,68,0.9)]'
                      : 'bg-white/15 ring-1 ring-white/25'
                }`}
              />
            );
          })}
        </div>

        <p
          className={`mt-4 min-h-[2.5rem] text-center text-sm leading-5 ${
            travado || erro ? 'text-red-400' : 'text-gray-500'
          }`}
        >
          {travado
            ? `Muitas tentativas erradas. Tente de novo em ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}.`
            : enviando
              ? 'Conferindo…'
              : erro ?? ''}
        </p>

        <div className="mt-1 grid grid-cols-3 justify-items-center gap-3">
          {TECLAS.map((tecla, i) =>
            tecla === '' ? (
              <span key={i} />
            ) : (
              <button
                key={i}
                ref={i === 0 ? primeiraTecla : undefined}
                type="button"
                onClick={() => digitar(tecla)}
                disabled={enviando || travado}
                aria-label={tecla === 'apagar' ? 'Apagar' : tecla}
                className={`flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-medium outline-none transition duration-150 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0e16] active:scale-95 disabled:opacity-30 ${
                  tecla === 'apagar'
                    ? 'text-gray-400 hover:bg-white/5 hover:text-white'
                    : 'border border-white/10 bg-white/[0.06] text-white hover:border-white/20 hover:bg-white/[0.12]'
                }`}
              >
                {tecla === 'apagar' ? <Delete className="h-6 w-6" aria-hidden /> : tecla}
              </button>
            )
          )}
        </div>
      </div>

      <p className="mt-6 text-xs tracking-wide text-gray-600">Gennesis Engenharia · Conecta</p>
    </TelaEscura>
  );
}
