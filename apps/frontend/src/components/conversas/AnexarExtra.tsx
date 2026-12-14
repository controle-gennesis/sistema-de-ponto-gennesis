'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { BarChart3, CalendarClock, CalendarDays, ClipboardList, FileImage, FileSpreadsheet, LocateFixed, MapPin, Megaphone, RotateCw, Search, UserRound, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Checkbox } from '@/components/ui/Checkbox';
import { FotoPessoa } from './FotoPessoa';
import type { Ponto } from './MapaEscolher';
import type { NovoExtra, TipoExtra } from './chatExtras';
import { EscolherFicha, EscolherOrcamento } from './ReferenciaExtra';

const MapaEscolher = dynamic(() => import('./MapaEscolher'), { ssr: false });

export type PessoaDoChat = { id: string; name: string; email?: string | null; foto?: string | null; setor?: string | null };

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-red-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const rotulo = 'mb-1 block text-xs font-semibold text-gray-500 dark:text-gray-400';

/** Menu do "+": arquivos ou uma das mensagens especiais. */
export function MenuAnexar({
  onArquivo,
  onExtra,
  onFechar,
  onAgendar,
  onComunicado,
}: {
  onArquivo: () => void;
  onExtra: (tipo: TipoExtra) => void;
  onAgendar?: () => void;
  /** Só em grupos. */
  onComunicado?: () => void;
  onFechar: () => void;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onFechar]);

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onFechar} aria-hidden />
      <div
        role="menu"
        className="absolute bottom-full left-0 z-50 mb-2 w-56 overflow-hidden rounded-2xl border border-gray-200 bg-white py-1 shadow-xl dark:border-gray-700 dark:bg-gray-800"
      >
        {(
          [
            ['Fotos e documentos', FileImage, '#0a7cff', onArquivo],
            ['Localização', MapPin, '#06c995', () => onExtra('location')],
            ['Contato', UserRound, '#6b7280', () => onExtra('contact')],
            ['Enquete', BarChart3, '#f0a30a', () => onExtra('poll')],
            ['Evento', CalendarDays, '#e4113c', () => onExtra('event')],
            ['Orçamento', FileSpreadsheet, '#0ea5e9', () => onExtra('orcamento')],
            ['Ficha de demanda', ClipboardList, '#f97316', () => onExtra('ficha')],
            ...(onComunicado ? [['Comunicado', Megaphone, '#7c3aed', onComunicado] as const] : []),
            ...(onAgendar ? [['Agendar mensagem', CalendarClock, '#0d9488', onAgendar] as const] : []),
          ] as const
        ).map(([nome, Icone, cor, acao]) => (
          <button
            key={nome}
            type="button"
            role="menuitem"
            onClick={() => {
              onFechar();
              acao();
            }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-700/70"
          >
            <Icone size={18} style={{ color: cor }} />
            {nome}
          </button>
        ))}
      </div>
    </>
  );
}

type FormProps = { enviando: boolean; onEnviar: (extra: NovoExtra) => void };

function Enviar({ children, disabled, onClick }: { children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function Enquete({ enviando, onEnviar }: FormProps) {
  const [pergunta, setPergunta] = useState('');
  const [opcoes, setOpcoes] = useState(['', '']);
  const [varias, setVarias] = useState(false);
  const preenchidas = [...new Set(opcoes.map((o) => o.trim()).filter(Boolean))];
  const mudar = (i: number, texto: string) =>
    setOpcoes((atuais) => {
      const novas = atuais.map((o, n) => (n === i ? texto : o));
      if (novas[novas.length - 1]!.trim() && novas.length < 12) novas.push('');
      return novas;
    });

  return (
    <div className="space-y-3">
      <label className="block">
        <span className={rotulo}>Pergunta</span>
        <input className={campo} value={pergunta} maxLength={300} placeholder="Faça uma pergunta" onChange={(e) => setPergunta(e.target.value)} autoFocus />
      </label>
      <div className="space-y-2">
        <span className={rotulo}>Opções</span>
        {opcoes.map((o, i) => (
          <div key={i} className="flex items-center gap-2">
            <input className={campo} value={o} maxLength={120} placeholder={`Opção ${i + 1}`} onChange={(e) => mudar(i, e.target.value)} />
            {opcoes.length > 2 && o && (
              <button type="button" aria-label="Remover opção" onClick={() => setOpcoes((l) => l.filter((_, n) => n !== i))} className="text-gray-400 hover:text-red-600">
                <X size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
      <Checkbox checked={varias} onChange={setVarias} label="Permitir várias respostas" />
      <Enviar
        disabled={enviando || !pergunta.trim() || preenchidas.length < 2}
        onClick={() => onEnviar({ type: 'poll', question: pergunta.trim(), options: preenchidas, multiple: varias })}
      >
        Enviar enquete
      </Enviar>
    </div>
  );
}

function Evento({ enviando, onEnviar }: FormProps) {
  const [titulo, setTitulo] = useState('');
  const [quando, setQuando] = useState('');
  const [local, setLocal] = useState('');
  const [descricao, setDescricao] = useState('');
  return (
    <div className="space-y-3">
      <label className="block">
        <span className={rotulo}>Nome do evento</span>
        <input className={campo} value={titulo} maxLength={120} placeholder="Ex.: Reunião de obra" onChange={(e) => setTitulo(e.target.value)} autoFocus />
      </label>
      <label className="block">
        <span className={rotulo}>Data e hora</span>
        <input type="datetime-local" className={campo} value={quando} onChange={(e) => setQuando(e.target.value)} />
      </label>
      <label className="block">
        <span className={rotulo}>Local (opcional)</span>
        <input className={campo} value={local} maxLength={200} placeholder="Ex.: Sala de reunião" onChange={(e) => setLocal(e.target.value)} />
      </label>
      <label className="block">
        <span className={rotulo}>Descrição (opcional)</span>
        <textarea className={campo} rows={3} value={descricao} maxLength={500} placeholder="Detalhes do evento" onChange={(e) => setDescricao(e.target.value)} />
      </label>
      <Enviar
        disabled={enviando || !titulo.trim() || !quando}
        onClick={() =>
          onEnviar({ type: 'event', title: titulo.trim(), startsAt: new Date(quando).toISOString(), local: local.trim(), description: descricao.trim() })
        }
      >
        Enviar evento
      </Enviar>
    </div>
  );
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function Contato({ enviando, onEnviar, pessoas }: FormProps & { pessoas: PessoaDoChat[] }) {
  const [busca, setBusca] = useState('');
  const visiveis = pessoas.filter((p) => semAcento(`${p.name} ${p.setor ?? ''}`).includes(semAcento(busca)));
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input className={`${campo} pl-9`} value={busca} placeholder="Buscar pessoa..." onChange={(e) => setBusca(e.target.value)} autoFocus />
      </div>
      <div className="h-80 overflow-y-auto">
        {visiveis.map((p) => (
          <button
            key={p.id}
            type="button"
            disabled={enviando}
            onClick={() => onEnviar({ type: 'contact', userId: p.id })}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            <FotoPessoa foto={p.foto} className="h-9 w-9" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">{p.name}</span>
              {p.setor && <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{p.setor}</span>}
            </span>
          </button>
        ))}
        {!visiveis.length && <p className="py-6 text-center text-sm text-gray-500">Nenhuma pessoa encontrada</p>}
      </div>
    </div>
  );
}

/** Mapa para escolher o ponto e, embaixo, os locais que são enviados com um clique (como no app). */
function Localizacao({ enviando, onEnviar }: FormProps) {
  const [aqui, setAqui] = useState<(Ponto & { precisao: number }) | null>(null);
  const [marcado, setMarcado] = useState<Ponto | null>(null);
  const [falha, setFalha] = useState('');
  const [localizando, setLocalizando] = useState(false);
  const [nome, setNome] = useState('');

  const localizar = useCallback(() => {
    if (!navigator.geolocation) {
      setFalha('Seu navegador não informa a localização.');
      return;
    }
    setLocalizando(true);
    setFalha('');
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setAqui({ lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy });
        setLocalizando(false);
      },
      () => {
        setFalha('Não foi possível obter a localização. Libere o acesso no navegador.');
        setLocalizando(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }, []);

  useEffect(() => localizar(), [localizar]);

  const enviar = (p: Ponto) => onEnviar({ type: 'location', lat: p.lat, lng: p.lng, label: nome.trim() });

  const linha = (icone: ReactNode, titulo: string, detalhe: string, ponto: Ponto) => (
    <button
      type="button"
      disabled={enviando}
      onClick={() => enviar(ponto)}
      className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-gray-50 disabled:opacity-50 dark:hover:bg-gray-800"
    >
      <span className="flex w-7 shrink-0 justify-center">{icone}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">{titulo}</span>
        <span className="block truncate text-xs text-gray-500 dark:text-gray-400">{detalhe}</span>
      </span>
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="relative isolate z-0 flex h-72 items-center justify-center overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800">
        {aqui ? (
          <MapaEscolher aqui={aqui} marcado={marcado} onMarcar={setMarcado} />
        ) : (
          <span className="px-6 text-center text-sm text-gray-500">{falha || 'Buscando sua localização…'}</span>
        )}
      </div>
      <label className="block">
        <span className={rotulo}>Nome do local (opcional)</span>
        <input className={campo} value={nome} maxLength={200} placeholder="Ex.: Canteiro de obras" onChange={(e) => setNome(e.target.value)} />
      </label>
      {aqui && (
        <div className="divide-y divide-gray-200 overflow-hidden rounded-xl border border-gray-200 dark:divide-gray-700 dark:border-gray-700">
          {linha(<LocateFixed size={22} className="text-red-600" />, 'Localização atual', `Precisão de ${Math.round(aqui.precisao)} m`, aqui)}
          {marcado && linha(<MapPin size={20} className="text-gray-700 dark:text-gray-200" />, 'Local marcado no mapa', 'Clique para enviar este ponto', marcado)}
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          setMarcado(null);
          localizar();
        }}
        disabled={localizando}
        className="flex w-full items-center justify-center gap-2 text-xs font-semibold text-gray-500 hover:text-gray-800 disabled:opacity-50 dark:text-gray-400 dark:hover:text-gray-200"
      >
        <RotateCw size={14} className={localizando ? 'animate-spin' : ''} />
        Atualizar localização
      </button>
    </div>
  );
}

const TITULOS: Record<TipoExtra, string> = {
  poll: 'Nova enquete',
  contact: 'Enviar contato',
  event: 'Novo evento',
  location: 'Enviar localização',
  // O comunicado tem janela própria (RecursosDoChat).
  announcement: 'Novo comunicado',
  orcamento: 'Enviar orçamento',
  ficha: 'Enviar ficha de demanda',
};

/** Janela de criação de enquete, contato, evento ou localização. */
export function CriarExtraModal({
  tipo,
  pessoas,
  enviando,
  onClose,
  onEnviar,
}: FormProps & { tipo: TipoExtra | null; pessoas: PessoaDoChat[]; onClose: () => void }) {
  if (!tipo) return null;
  return (
    <Modal isOpen onClose={onClose} title={TITULOS[tipo]} size={tipo === 'location' ? 'md' : 'sm'}>
      {tipo === 'poll' && <Enquete enviando={enviando} onEnviar={onEnviar} />}
      {tipo === 'event' && <Evento enviando={enviando} onEnviar={onEnviar} />}
      {tipo === 'contact' && <Contato enviando={enviando} onEnviar={onEnviar} pessoas={pessoas} />}
      {tipo === 'location' && <Localizacao enviando={enviando} onEnviar={onEnviar} />}
      {tipo === 'orcamento' && <EscolherOrcamento enviando={enviando} onEnviar={onEnviar} />}
      {tipo === 'ficha' && <EscolherFicha enviando={enviando} onEnviar={onEnviar} />}
    </Modal>
  );
}
