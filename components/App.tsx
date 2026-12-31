"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient, type Session } from "@supabase/supabase-js";
import type { PublicConfig } from "@/lib/config";
import { signupsAreOpen } from "@/lib/signups";
import type { Exhibit } from "@/lib/types";
import Account from "./Account";
import ExhibitDetail from "./ExhibitDetail";
import LookUp from "./LookUp";
import MapView, { type Pin } from "./MapView";
import SetupScreen from "./SetupScreen";
import SignIn from "./SignIn";

export default function App({ config, hasGemini }: { config: PublicConfig; hasGemini: boolean }) {
  const [supabase] = useState(() => createClient(config.url, config.key));
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [exhibits, setExhibits] = useState<Exhibit[] | null>(null);
  const [error, setError] = useState("");
  const [whose, setWhose] = useState<"mine" | "friends">("mine");
  const [view, setView] = useState<"look" | "map" | "saved">("look");
  const [museum, setMuseum] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [lookups, setLookups] = useState(0);
  const [account, setAccount] = useState(false);
  const [signupsOpen, setSignupsOpen] = useState(false);
  const userId = session?.user.id;

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setExhibits(null);
        setAccount(false);
        setOpen(null);
        setMuseum(null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    // If this check cannot run, sign-in itself reports the connection problem.
    signupsAreOpen(config).then(setSignupsOpen, () => {});
  }, [config]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("exhibits").select("*").order("created_at", { ascending: false });
    if (error) {
      setError(
        error.code === "PGRST205" || error.code === "42P01"
          ? "The database is connected but has no table yet. Run supabase/setup.sql in the Supabase SQL Editor, then try again."
          : "Your finds did not load. The Supabase project may be paused, or you may be offline.",
      );
      return;
    }
    const rows = data as Exhibit[];
    const paths = rows.flatMap((r) => (r.photo_path ? [r.photo_path] : []));
    if (paths.length) {
      const { data: signed } = await supabase.storage.from("exhibit-photos").createSignedUrls(paths, 3600);
      const urls = new Map(signed?.map((s) => [s.path, s.signedUrl]));
      for (const row of rows) if (row.photo_path) row.photo_url = urls.get(row.photo_path) || undefined;
    }
    setError("");
    setExhibits(rows);
  }, [supabase]);

  useEffect(() => {
    if (userId) load();
  }, [userId, load]);

  const shown = useMemo(
    () => (exhibits ?? []).filter((e) => (whose === "mine" ? e.user_id === userId : e.user_id !== userId)),
    [exhibits, whose, userId],
  );
  const pins = useMemo(() => {
    const groups = new Map<string, Pin>();
    for (const e of shown) {
      const pin = groups.get(e.museum_name);
      if (pin) pin.count += 1;
      else groups.set(e.museum_name, { key: e.museum_name, name: e.museum_name, lat: e.lat, lng: e.lng, count: 1 });
    }
    return [...groups.values()];
  }, [shown]);

  if (signupsOpen) return <SetupScreen signupsOpen />;
  if (session === undefined) return <main className="gate"><p role="status">Opening your map…</p></main>;
  if (!session) return <SignIn supabase={supabase} />;

  const words = query.trim().toLowerCase();
  const list = museum
    ? shown.filter((e) => e.museum_name === museum)
    : shown.filter((e) => `${e.title} ${e.museum_name} ${e.user_input ?? ""}`.toLowerCase().includes(words));
  const mine = (exhibits ?? []).filter((e) => e.user_id === userId);
  const current = exhibits?.find((e) => e.id === open);

  return (
    <div className="shell" data-view={view} data-museum={museum ? "yes" : "no"}>
      <header className="top">
        <h1>Museum Map</h1>
        <div className="segment whose" role="group" aria-label="Whose finds">
          {(["mine", "friends"] as const).map((w) => (
            <button key={w} type="button" aria-pressed={whose === w} onClick={() => { setWhose(w); setMuseum(null); }}>
              {w === "mine" ? "Mine" : "Friends"}
            </button>
          ))}
        </div>
        <button type="button" className="quiet" onClick={() => setAccount(true)}>Account</button>
      </header>

      <div className="segment tabs" role="group" aria-label="View">
        {([["look", "Look up"], ["map", "Map"], ["saved", "Saved"]] as const).map(([key, label]) => (
          <button key={key} type="button" className={`tab-${key}`} aria-pressed={view === key} onClick={() => { setView(key); setMuseum(null); }}>
            {label}
          </button>
        ))}
      </div>

      <section className="look-area" aria-label="Look up a piece">
        <LookUp
          key={`${userId}-${lookups}`}
          supabase={supabase}
          session={session}
          hasGemini={hasGemini}
          mine={mine}
          onReset={() => setLookups((n) => n + 1)}
          onSaved={async (id) => {
            setLookups((n) => n + 1);
            setWhose("mine");
            setMuseum(null);
            setView("map");
            await load();
            setOpen(id);
          }}
        />
      </section>

      <section className="map-area">
        <MapView pins={pins} selected={museum} onSelect={(key) => { setMuseum(key); setView("map"); }} label="Map of museums with saved finds" />
      </section>

      <section className="panel" aria-label="Saved finds">
        {museum && (
          <div className="panel-head">
            <h2>{museum}</h2>
            <button type="button" className="quiet" onClick={() => setMuseum(null)}>Show all</button>
          </div>
        )}
        {!museum && !error && shown.length > 3 && (
          <div className="search">
            <input type="search" aria-label="Search finds" placeholder="Search title or museum" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        )}
        {error ? (
          <div className="empty">
            <p className="error" role="alert">{error}</p>
            <button type="button" className="secondary" onClick={load}>Try again</button>
          </div>
        ) : !exhibits ? (
          <p className="empty" role="status">Loading finds…</p>
        ) : !list.length && shown.length ? (
          <p className="empty">No finds match that search.</p>
        ) : !list.length ? (
          <div className="empty">
            <h2>{whose === "mine" ? "Nothing on the wall yet" : "No shared finds yet"}</h2>
            <p>
              {whose === "mine"
                ? "Look something up, then choose Save to my map. Each museum gets a red dot."
                : "When a friend marks a find as visible to friends, it appears here."}
            </p>
          </div>
        ) : (
          <ul className="finds">
            {list.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setOpen(e.id)}>
                  {e.photo_url || e.wikipedia_thumb ? (
                    <img src={e.photo_url ?? e.wikipedia_thumb!} alt="" loading="lazy" />
                  ) : (
                    <span className="blank" aria-hidden="true" />
                  )}
                  <span>
                    <strong>{e.title}</strong>
                    <span>{e.museum_name}</span>
                    {whose === "mine" && e.visibility === "friends" && <span className="small">Shared with friends</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {current && (
        <ExhibitDetail
          exhibit={current}
          mine={current.user_id === userId}
          supabase={supabase}
          onClose={() => setOpen(null)}
          onChanged={load}
        />
      )}
      {account && <Account supabase={supabase} email={session.user.email ?? ""} onClose={() => setAccount(false)} />}
    </div>
  );
}
