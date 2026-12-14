'use client';

import * as L from 'leaflet';
import { useEffect, useRef } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { Crosshair } from 'lucide-react';

export type Ponto = { lat: number; lng: number };

const AQUI = L.divIcon({
  className: '',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
  html: '<div style="width:22px;height:22px;border-radius:11px;background:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.35)"><div style="width:16px;height:16px;border-radius:8px;background:#dc2626"></div></div>',
});

const PINO = L.divIcon({
  className: '',
  iconSize: [26, 34],
  iconAnchor: [13, 34],
  html: '<svg width="26" height="34" viewBox="0 0 24 32"><path d="M12 0C5.4 0 0 5.3 0 11.8 0 20.7 12 32 12 32s12-11.3 12-20.2C24 5.3 18.6 0 12 0z" fill="#111827"/><circle cx="12" cy="12" r="4.5" fill="#fff"/></svg>',
});

function Comportamento({ aqui, onMarcar }: { aqui: Ponto; onMarcar: (p: Ponto) => void }) {
  const mapa = useMap();
  useMapEvents({ click: (e) => onMarcar({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  // A janela abre com animação: o mapa precisa medir o próprio tamanho de novo depois dela.
  useEffect(() => {
    const t = window.setTimeout(() => mapa.invalidateSize(), 250);
    return () => window.clearTimeout(t);
  }, [mapa]);
  useEffect(() => {
    mapa.setView([aqui.lat, aqui.lng], mapa.getZoom());
  }, [mapa, aqui.lat, aqui.lng]);
  return null;
}

/** Mapa para escolher o ponto: clicar marca outro lugar, e a mira volta para onde você está. */
export default function MapaEscolher({
  aqui,
  marcado,
  onMarcar,
}: {
  aqui: Ponto;
  marcado: Ponto | null;
  onMarcar: (p: Ponto | null) => void;
}) {
  const mapa = useRef<L.Map>(null);
  return (
    <div className="relative h-full w-full">
      <MapContainer ref={mapa} center={[aqui.lat, aqui.lng]} zoom={17} className="h-full w-full" attributionControl={false}>
        <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Marker position={[aqui.lat, aqui.lng]} icon={AQUI} eventHandlers={{ click: () => onMarcar(null) }} />
        {marcado ? <Marker position={[marcado.lat, marcado.lng]} icon={PINO} interactive={false} /> : null}
        <Comportamento aqui={aqui} onMarcar={onMarcar} />
      </MapContainer>
      <button
        type="button"
        onClick={() => {
          onMarcar(null);
          mapa.current?.setView([aqui.lat, aqui.lng], 17);
        }}
        className="absolute bottom-3 right-3 z-[1000] flex h-11 w-11 items-center justify-center rounded-full bg-red-600 text-white shadow-md transition-colors hover:bg-red-700"
        title="Voltar para minha posição"
        aria-label="Voltar para minha posição"
      >
        <Crosshair size={22} />
      </button>
    </div>
  );
}
