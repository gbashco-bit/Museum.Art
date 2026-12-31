"use client";
import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { call, problem } from "@/lib/call";
import type { Exhibit, Museum } from "@/lib/types";
import MapView from "./MapView";

export type Place = { id?: string | null; name: string; lat: number; lng: number };

type Props = {
  supabase: SupabaseClient;
  mine: Exhibit[];
  onPlace: (place: Place) => void;
};

function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 12000, maximumAge: 60000, enableHighAccuracy: true });
  });
}

/** The last few museums used, most recent first. */
export function usedPlaces(mine: Exhibit[]): Place[] {
  const used: Place[] = [];
  for (const e of mine)
    if (used.length < 4 && !used.some((p) => p.name === e.museum_name)) used.push({ name: e.museum_name, lat: e.lat, lng: e.lng });
  return used;
}

export default function PlacePicker({ supabase, mine, onPlace }: Props) {
  const used = usedPlaces(mine);
  const [query, setQuery] = useState("");
  const [museums, setMuseums] = useState<Museum[] | null>(null);
  const [manual, setManual] = useState(false);
  const [name, setName] = useState("");
  const [spot, setSpot] = useState<{ lat: number; lng: number } | null>(null);
  const [focus, setFocus] = useState(used[0] ? { lat: used[0].lat, lng: used[0].lng, zoom: 11 } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }

  const search = () =>
    run(async () => {
      if (!query.trim()) throw new Error("Type a museum name first.");
      setMuseums((await call(supabase, `/api/museums?q=${encodeURIComponent(query)}`)).museums);
    });

  const here = async (otherwise: string) => {
    const { coords } = await locate().catch(() => {
      throw new Error(`Your location is not available. ${otherwise}`);
    });
    return { lat: coords.latitude, lng: coords.longitude };
  };

  const nearMe = () =>
    run(async () => {
      const { lat, lng } = await here("Search by name instead.");
      setMuseums((await call(supabase, `/api/museums?lat=${lat}&lng=${lng}`)).museums);
    });

  const pinHere = () =>
    run(async () => {
      const at = await here("Tap the map instead.");
      setFocus({ ...at, zoom: 16 });
      setSpot(at);
    });

  return (
    <>
      {manual ? (
        <>
          <label>
            Museum name
            <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
          </label>
          <p className="small">Zoom in, then tap where the museum is. Tap again to move the dot.</p>
          <div className="mini-map">
            <MapView
              label="Tap to place the museum"
              pins={spot ? [{ key: "spot", name: name || "Museum", count: 1, ...spot }] : []}
              focus={focus}
              onPick={(lat, lng) => setSpot({ lat, lng })}
            />
          </div>
          <button type="button" className="secondary" disabled={busy} onClick={pinHere}>Use my location</button>
          <button type="button" className="primary" disabled={!name.trim() || !spot} onClick={() => spot && onPlace({ name: name.trim(), ...spot })}>
            Use this place
          </button>
        </>
      ) : (
        <>
          <button type="button" className="primary" disabled={busy} onClick={nearMe}>{busy ? "Searching…" : "Find museums near me"}</button>
          {used.length > 0 && (
            <div className="row wrap" role="group" aria-label="Museums you used before">
              {used.map((p) => (
                <button type="button" className="secondary" key={p.name} onClick={() => onPlace(p)}>{p.name}</button>
              ))}
            </div>
          )}
          <label>
            Or type its name
            <input
              type="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }}
              placeholder="Frye Art Museum"
            />
          </label>
          <button type="button" className="secondary" disabled={busy} onClick={search}>Search</button>
          {museums && !museums.length && <p>No museums found. Try the full name, or place it yourself.</p>}
          {museums && museums.length > 0 && (
            <ul className="results">
              {museums.map((m) => (
                <li key={m.name}>
                  <button type="button" onClick={() => onPlace({ id: m.id, name: m.name, lat: m.lat!, lng: m.lng! })}>
                    <strong>{m.name}</strong>
                    <span>{m.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="quiet start" onClick={() => { setManual(!manual); setError(""); }}>
        {manual ? "Search by name instead" : "Place it on the map myself"}
      </button>
    </>
  );
}
