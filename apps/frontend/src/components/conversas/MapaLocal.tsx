'use client';

import * as L from 'leaflet';
import { MapContainer, Marker, TileLayer } from 'react-leaflet';

const PINO = L.divIcon({
  className: '',
  iconSize: [26, 34],
  iconAnchor: [13, 34],
  html: '<svg width="26" height="34" viewBox="0 0 24 32"><path d="M12 0C5.4 0 0 5.3 0 11.8 0 20.7 12 32 12 32s12-11.3 12-20.2C24 5.3 18.6 0 12 0z" fill="#dc2626"/><circle cx="12" cy="12" r="4.5" fill="#fff"/></svg>',
});

/** Mapa parado, só para mostrar o ponto. */
export default function MapaLocal({ lat, lng }: { lat: number; lng: number }) {
  return (
    <MapContainer
      key={`${lat},${lng}`}
      center={[lat, lng]}
      zoom={16}
      className="h-full w-full"
      zoomControl={false}
      dragging={false}
      scrollWheelZoom={false}
      doubleClickZoom={false}
      touchZoom={false}
      keyboard={false}
      attributionControl={false}
    >
      <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Marker position={[lat, lng]} icon={PINO} interactive={false} />
    </MapContainer>
  );
}
