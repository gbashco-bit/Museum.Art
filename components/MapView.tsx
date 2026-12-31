"use client";
import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";

export type Pin = { key: string; name: string; lat: number; lng: number; count: number };

type Props = {
  pins: Pin[];
  selected?: string | null;
  onSelect?: (key: string) => void;
  /** When set, tapping the map picks a place. */
  onPick?: (lat: number, lng: number) => void;
  /** Centres the map here whenever it changes. */
  focus?: { lat: number; lng: number; zoom: number } | null;
  label: string;
};

export default function MapView({ pins, selected, onSelect, onPick, focus, label }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState<{ L: typeof Leaflet; map: Leaflet.Map; layer: Leaflet.LayerGroup } | null>(null);
  const handlers = useRef({ onSelect, onPick });
  handlers.current = { onSelect, onPick };
  const fitted = useRef("");

  useEffect(() => {
    let map: Leaflet.Map | undefined;
    let observer: ResizeObserver | undefined;
    let cancelled = false;
    import("leaflet").then((module) => {
      if (cancelled || !box.current) return;
      const L = (module as unknown as { default?: typeof Leaflet }).default ?? module;
      map = L.map(box.current, { zoomControl: false, worldCopyJump: true }).setView([30, 5], 2);
      L.control.zoom({ position: "topright" }).addTo(map);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      }).addTo(map);
      map.on("click", (e: Leaflet.LeafletMouseEvent) => {
        const spot = e.latlng.wrap();
        handlers.current.onPick?.(spot.lat, spot.lng);
      });
      observer = new ResizeObserver(() => map?.invalidateSize());
      observer.observe(box.current);
      setReady({ L, map, layer: L.layerGroup().addTo(map) });
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const { L, map, layer } = ready;
    layer.clearLayers();
    for (const pin of pins) {
      const text = `${pin.name}${pin.count > 1 ? `, ${pin.count} finds` : ""}`;
      const dot = document.createElement("span");
      dot.className = pin.key === selected ? "dot on" : "dot";
      if (pin.count > 1) dot.textContent = String(pin.count);
      const marker = L.marker([pin.lat, pin.lng], {
        icon: L.divIcon({ className: "pin", html: dot, iconSize: [44, 44] }),
        title: text,
        alt: text,
        keyboard: Boolean(handlers.current.onSelect),
      }).addTo(layer);
      marker.on("click", () => handlers.current.onSelect?.(pin.key));
      marker.on("keypress", (e) => {
        if ((e as Leaflet.LeafletKeyboardEvent).originalEvent.key === "Enter") handlers.current.onSelect?.(pin.key);
      });
    }
    const signature = pins.map((p) => `${p.key}${p.lat}${p.lng}`).join("|");
    if (!handlers.current.onPick && signature && signature !== fitted.current) {
      fitted.current = signature;
      map.fitBounds(L.latLngBounds(pins.map((p) => [p.lat, p.lng])), { padding: [48, 48], maxZoom: 14, animate: false });
    }
  }, [ready, pins, selected]);

  useEffect(() => {
    if (ready && focus) ready.map.setView([focus.lat, focus.lng], focus.zoom, { animate: false });
  }, [ready, focus]);

  return <div ref={box} className="map" role="region" aria-label={label} />;
}
