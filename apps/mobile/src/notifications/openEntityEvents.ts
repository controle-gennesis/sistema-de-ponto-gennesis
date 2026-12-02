import { useEffect, useState } from 'react';
import { DeviceEventEmitter, type EmitterSubscription } from 'react-native';

/** Assunto da notificação que a tela de destino deve abrir (a modal do próprio item). */
export type OpenEntityKind = 'fuel' | 'reservation' | 'dp' | 'workorder' | 'approvals';

export type OpenEntityRequest = { kind: OpenEntityKind; entityId?: string };

const EVENT = 'open-entity:request';
const PENDENTE_MS = 20000;

/** Pedido guardado até a tela de destino montar (o toque pode abrir o app do zero). */
let pendente: (OpenEntityRequest & { em: number }) | null = null;

/** Pede para abrir um item. Vale mesmo que a tela ainda não esteja montada. */
export function requestOpenEntity(req: OpenEntityRequest) {
  pendente = { ...req, em: Date.now() };
  DeviceEventEmitter.emit(EVENT, req);
}

function pegarPendente(kind: OpenEntityKind): OpenEntityRequest | null {
  if (!pendente || pendente.kind !== kind) return null;
  if (Date.now() - pendente.em > PENDENTE_MS) {
    pendente = null;
    return null;
  }
  const { kind: k, entityId } = pendente;
  pendente = null;
  return { kind: k, entityId };
}

export function onOpenEntity(kind: OpenEntityKind, handler: (req: OpenEntityRequest) => void): EmitterSubscription {
  return DeviceEventEmitter.addListener(EVENT, (req: OpenEntityRequest) => {
    if (req.kind !== kind) return;
    pegarPendente(kind);
    handler(req);
  });
}

/**
 * Abre a modal do item pedido por uma notificação: espera a lista carregar, procura o item pelo id
 * e chama `abrir`. Sem item na lista dentro de alguns segundos, o pedido é descartado.
 */
export function useAbrirItemDaNotificacao<T extends { id: string }>(
  kind: OpenEntityKind,
  itens: readonly T[],
  abrir: (item: T) => void,
) {
  const [idDesejado, setIdDesejado] = useState<string | null>(null);

  useEffect(() => {
    const inicial = pegarPendente(kind);
    if (inicial?.entityId) setIdDesejado(inicial.entityId);
    const sub = onOpenEntity(kind, (req) => {
      if (req.entityId) setIdDesejado(req.entityId);
    });
    return () => sub.remove();
  }, [kind]);

  useEffect(() => {
    if (!idDesejado) return;
    const item = itens.find((i) => i.id === idDesejado);
    if (item) {
      setIdDesejado(null);
      abrir(item);
    }
  }, [idDesejado, itens, abrir]);

  useEffect(() => {
    if (!idDesejado) return;
    const t = setTimeout(() => setIdDesejado(null), PENDENTE_MS);
    return () => clearTimeout(t);
  }, [idDesejado]);
}

/** Para telas sem item (ex.: Aprovações): roda `abrir` quando houver pedido do tipo. */
export function useAbrirPorNotificacao(kind: OpenEntityKind, abrir: () => void) {
  useEffect(() => {
    if (pegarPendente(kind)) abrir();
    const sub = onOpenEntity(kind, () => abrir());
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
}
