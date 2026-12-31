"use client";
import { useState } from "react";
import type { Exhibit, Museum } from "@/lib/types";
import MapView from "./MapView";

export type Place = { name: string; lat: number; lng: number };

type Props = {
  mine: Exhibit[];
  place: Place | null;
  onPlace: (place: Place | null) => void;
  call: (path: string) => Promise<{ museums: Museum[] }>;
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

export default function PlacePicker({ mine, place, onPlace, call }: Props) {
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
      setError(e instanceof TypeError ? "No connection. Check your signal and try again." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const search = () =>
    run(async () => {
      if (!query.trim()) throw new Error("Type a museum name first.");
      setMuseums((await call(`/api/museums?q=${encodeURIComponent(query)}`)).museums);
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
      setMuseums((await call(`/api/museums?lat=${lat}&lng=${lng}`)).museums);
    });

  const pinHere = () =>
    run(async () => {
      const at = await here("Tap the map instead.");
      setFocus({ ...at, zoom: 16 });
      setManualPlace(name, at);
    });

  function setManualPlace(nextName: string, nextSpot: typeof spot) {
    setName(nextName);
    setSpot(nextSpot);
    onPlace(nextName.trim() && nextSpot ? { name: nextName.trim(), ...nextSpot } : null);
  }

  if (place && !manual)
    return (
      <div className="chosen">
        <strong>{place.name}</strong>
        <button type="button" className="quiet" onClick={() => onPlace(null)}>Change</button>
      </div>
    );

  return (
    <>
      {manual ? (
        <>
          <label>
            Museum name
            <input value={name} onChange={(e) => setManualPlace(e.target.value, spot)} />
          </label>
          <p className="small">Zoom in, then tap where the museum is. Tap again to move the dot.</p>
          <div className="mini-map">
            <MapView
              label="Tap to place the museum"
              pins={spot ? [{ key: "spot", name: name || "Museum", count: 1, ...spot }] : []}
              focus={focus}
              onPick={(lat, lng) => setManualPlace(name, { lat, lng })}
            />
          </div>
          <button type="button" className="secondary" disabled={busy} onClick={pinHere}>Use my location</button>
        </>
      ) : (
        <>
          {used.length > 0 && (
            <div className="row wrap" role="group" aria-label="Museums you used before">
              {used.map((p) => (
                <button type="button" className="secondary" key={p.name} onClick={() => onPlace(p)}>{p.name}</button>
              ))}
            </div>
          )}
          <label>
            Museum name
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }}
              placeholder="Frye Art Museum"
            />
          </label>
          <div className="row wrap">
            <button type="button" className="secondary" disabled={busy} onClick={search}>{busy ? "Searching…" : "Search"}</button>
            <button type="button" className="secondary" disabled={busy} onClick={nearMe}>Museums near me</button>
          </div>
          {museums && !museums.length && <p>No museums found. Try the full name, or place it yourself.</p>}
          {museums && museums.length > 0 && (
            <ul className="results">
              {museums.map((m) => (
                <li key={m.name}>
                  <button type="button" onClick={() => onPlace({ name: m.name, lat: m.lat!, lng: m.lng! })}>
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
      <button type="button" className="quiet start" onClick={() => { setManual(!manual); onPlace(null); }}>
        {manual ? "Search by name instead" : "Place it on the map myself"}
      </button>
    </>
  );
}
