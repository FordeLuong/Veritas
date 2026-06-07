'use client';

import React, { useEffect, useState } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import { cn } from '@/lib/utils';
import 'leaflet/dist/leaflet.css';

// Fix for Leaflet default icon issues in React
const DefaultIcon = L.icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

L.Marker.prototype.options.icon = DefaultIcon;

interface ParcelMapProps {
  lat: number;
  lng: number;
  zoom?: number;
  className?: string;
}

// Component to handle map centering when coordinates change
function RecenterMap({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng]);
  }, [lat, lng, map]);
  return null;
}

export default function ParcelMap({ lat, lng, zoom = 16, className = "" }: ParcelMapProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return (
      <div className={`bg-slate-100 animate-pulse rounded-lg flex items-center justify-center ${className}`}>
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Đang tải bản đồ...</span>
      </div>
    );
  }

  return (
    <div className={cn(
      "relative overflow-hidden rounded-xl border border-border bg-background transition-pro",
      className
    )} style={{ boxShadow: 'var(--shadow-raised)' }}>
      <MapContainer 
        center={[lat, lng]} 
        zoom={zoom} 
        scrollWheelZoom={false}
        className="h-full w-full z-0 font-sans"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Marker position={[lat, lng]}>
          <Popup>
            <div className="text-[11px] font-bold text-foreground">
              Vị trí thửa đất
              <hr className="my-1 border-border" />
              <span className="font-mono text-primary">{lat.toFixed(6)}, {lng.toFixed(6)}</span>
            </div>
          </Popup>
        </Marker>
        <RecenterMap lat={lat} lng={lng} />
      </MapContainer>
      
      {/* Professional Data Engine Label */}
      <div className="absolute bottom-3 left-3 z-[1000] bg-card border border-border px-2.5 py-1 rounded shadow-sm flex items-center gap-2 surface-raised">
        <div className="w-1.5 h-1.5 bg-primary rounded-full animate-pulse" />
        <span className="text-[9px] font-black text-foreground uppercase tracking-widest leading-none">
          VERITAS SPATIAL ENGINE
        </span>
      </div>
    </div>
  );
}
