"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { Article, Exhibit, Seen } from "@/lib/types";
import { call, problem } from "@/lib/call";
import { shrinkPhoto, toBase64 } from "@/lib/photo";
import { artistLink } from "@/lib/link";
import ArtistFields, { type ArtistEntry } from "./ArtistFields";
import More from "./More";
import PlacePicker, { type Place } from "./PlacePicker";

type Props = {
  supabase: SupabaseClient;
  session: Session;
  mine: Exhibit[];
  /** Saved finds have loaded, so museums used before can be offered. */
  ready: boolean;
  hasGemini: boolean;
  onSaved: () => Promise<void>;
  onOpen: (id: string) => void;
};

type Result = { articles: Article[]; notice: string; byAi: boolean; sure: boolean; seen: Seen | null };
const NO_ARTIST: ArtistEntry = { name: "", link: "", note: "" };
const VISIT_MS = 12 * 60 * 60 * 1000;

/** The museum stays chosen for the rest of the day, even if the phone closes the page. */
function currentVisit(key: string): Place | null {
  try {
    const { place, at } = JSON.parse(localStorage.getItem(key) ?? "null") ?? {};
    return place?.name && Date.now() - at < VISIT_MS ? place : null;
  } catch {
    return null;
  }
}

export default function LookUp({ supabase, session, mine, ready, hasGemini, onSaved, onOpen }: Props) {
  const visitKey = `museum-visit-${session.user.id}`;
  const [place, setPlace] = useState<Place | null>(() => currentVisit(visitKey));
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [chosen, setChosen] = useState<Article | null>(null);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState<ArtistEntry>(NO_ARTIST);
  /** The visitor chose to describe the piece instead of using a match. */
  const [own, setOwn] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "words" | "photo" | "save">("");
  const [error, setError] = useState("");
  const answer = useRef<HTMLElement>(null);
  const alternatives = useRef<HTMLDivElement>(null);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  useEffect(() => { if (result) answer.current?.focus(); }, [result]);

  function visit(next: Place | null) {
    clear();
    setPlace(next);
    try {
      if (next) localStorage.setItem(visitKey, JSON.stringify({ place: next, at: Date.now() }));
      else localStorage.removeItem(visitKey);
    } catch {
      // Private browsing can block storage. The museum is still kept until the page closes.
    }
  }

  function clear() {
    setText("");
    setPhoto(null);
    setResult(null);
    setChosen(null);
    setArtist(NO_ARTIST);
    setOwn(false);
    setSaved(null);
    setError("");
  }

  async function run(step: typeof busy, work: () => Promise<void>) {
    setBusy(step);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy("");
    }
  }

  async function lookUp(request: { text: string; image?: string; ai?: boolean }) {
    const next: Result = await call(supabase, "/api/identify", {
      method: "POST",
      body: JSON.stringify({ ...request, museum: place?.name, museumId: place?.id }),
    });
    choose(next.sure ? next.articles[0] : null, next.seen?.title || request.text);
    setArtist({ name: next.seen?.artist ?? "", link: next.seen?.link ?? "", note: "" });
    setResult(next);
  }

  function choose(article: Article | null, otherwise = "") {
    setSaved(null);
    setOwn(false);
    setChosen(article);
    setTitle((article?.title ?? otherwise).trim().slice(0, 160));
  }

  const byWords = (event: FormEvent) => {
    event.preventDefault();
    run("words", async () => {
      setPhoto(null);
      await lookUp({ text });
    });
  };

  const byPhoto = (file?: File) =>
    file &&
    run("photo", async () => {
      const blob = await shrinkPhoto(file).catch(() => {
        throw new Error("That photo could not be opened. Try a JPG or PNG.");
      });
      clear();
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      if (hasGemini) await lookUp({ text: "", image: await toBase64(blob) });
      else {
        setTitle("");
        setResult({ articles: [], byAi: false, sure: false, seen: null, notice: "Photo recognition is not set up yet, so type the name from the wall label." });
      }
    });

  const save = () =>
    run("save", async () => {
      if (!place) return;
      const link = chosen ? null : artistLink(artist.link);
      const id = crypto.randomUUID();
      const photoPath = photo ? `${session.user.id}/${id}.jpg` : null;
      if (photo && photoPath) {
        const { error } = await supabase.storage.from("exhibit-photos").upload(photoPath, photo.blob, { contentType: "image/jpeg" });
        if (error)
          throw new Error(
            /bucket|row-level|policy/i.test(error.message)
              ? "Photo storage is not set up. Run supabase/setup.sql in the Supabase SQL Editor."
              : "The photo did not upload. Try again.",
          );
      }
      const seen = result?.seen;
      const { error } = await supabase.from("exhibits").insert({
        id,
        user_id: session.user.id,
        title: title.trim(),
        user_input: text.trim() || null,
        museum_name: place.name,
        lat: place.lat,
        lng: place.lng,
        wikidata_id: chosen?.id ?? null,
        wikipedia_title: chosen?.url ? (chosen.about ?? chosen.title) : null,
        wikipedia_url: chosen?.url ?? null,
        wikipedia_summary: chosen?.summary.slice(0, 2000) || null,
        wikipedia_thumb: chosen?.thumb ?? null,
        photo_note: seen ? (seen.label ? `Wall label: ${seen.label}` : seen.about ? `Gemini's description: ${seen.about}` : null) : null,
        artist_name: chosen ? null : artist.name.trim() || null,
        artist_link: link,
        artist_note: chosen ? null : artist.note.trim() || null,
        photo_path: photoPath,
        visibility: "private",
      });
      if (error) {
        if (photoPath) await supabase.storage.from("exhibit-photos").remove([photoPath]);
        throw new Error(
          error.code === "PGRST204" || error.code === "42703"
            ? "The database needs an update. Run supabase/setup.sql again in the Supabase SQL Editor."
            : "It was not saved. Try again.",
        );
      }
      setSaved(id);
      await onSaved();
    });

  if (!place)
    return (
      <div className="lookup">
        <section className="ask">
          <h2>Which museum are you in?</h2>
          {ready ? <PlacePicker supabase={supabase} mine={mine} onPlace={visit} /> : <p className="small" role="status">Loading…</p>}
        </section>
      </div>
    );

  const others = result?.articles.filter((a) => a !== chosen) ?? [];
  const seen = result?.seen;
  const describing = !chosen && (own || !others.length);
  const photoButton = (label: string, camera: boolean) => (
    <label className={camera ? "file camera" : "file library"}>
      <input
        type="file"
        accept="image/*"
        capture={camera ? "environment" : undefined}
        disabled={Boolean(busy)}
        onChange={(e) => { byPhoto(e.target.files?.[0]); e.target.value = ""; }}
      />
      <span>{label}</span>
    </label>
  );

  return (
    <div className="lookup">
      <div className="visiting">
        <p><span>You are at</span><strong>{place.name}</strong></p>
        <button type="button" className="quiet" disabled={Boolean(busy)} onClick={() => visit(null)}>Change</button>
      </div>

      {(!result || busy === "photo" || (!chosen && !own && !seen?.title && !seen?.artist)) && (
        <section className="ask">
          {!busy && !result && <h2>What are you looking at?</h2>}
          <div className="photo-row">
            {photoButton("Take a photo", true)}
            {photoButton("Choose a photo", false)}
          </div>
          <form onSubmit={byWords}>
            <label>
              Or type its name
              <input type="search" enterKeyHint="search" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Title, artist or description" />
            </label>
            <button className="primary" disabled={Boolean(busy) || !text.trim()}>{busy === "words" ? "Looking…" : "Look up"}</button>
          </form>
          {!busy && !result && <p className="small">For a photo, get the wall label in the picture if you can. It helps a lot.</p>}
        </section>
      )}

      {busy === "photo" && (
        <div className="working" role="status">
          {photo && <img src={photo.url} alt="" />}
          <p>Working out what this is…</p>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {result && busy !== "photo" && (
        <section className="answer" ref={answer} tabIndex={-1} aria-label="Result">
          {result.notice && <p className="small" role="status">{result.notice}</p>}
          {(photo || chosen?.thumb) && (
            <div className={photo && chosen?.thumb ? "pair" : "single"}>
              {photo && <figure><img src={photo.url} alt="Your photo" /><figcaption>Your photo</figcaption></figure>}
              {chosen?.thumb && <figure><img src={chosen.thumb} alt={chosen.title} /><figcaption>Wikimedia</figcaption></figure>}
            </div>
          )}

          {chosen ? (
            <div>
              <h2>{chosen.title}</h2>
              {chosen.detail && <p className="detail">{chosen.detail}</p>}
              {others.length > 0 && (
                <button type="button" className="quiet start" onClick={() => alternatives.current?.scrollIntoView({ block: "start" })}>Not this one?</button>
              )}
            </div>
          ) : describing ? (
            <div>
              <h2>Save it with your own notes</h2>
              {!own && (hasGemini || !photo) && <p className="detail">{seen?.title || seen?.artist ? "It has no Wikipedia article that we could find." : "Nothing found on Wikipedia. Try another name above, or add what you know."}</p>}
            </div>
          ) : seen?.title ? (
            <div>
              <h2>{seen.title}</h2>
              {seen.artist && <p className="detail">{seen.artist}</p>}
            </div>
          ) : (
            <p>More than one piece could match.</p>
          )}

          {saved ? (
            <div className="saved" role="status">
              <strong>Saved to your map</strong>
              <button type="button" className="quiet" onClick={() => onOpen(saved)}>Open it</button>
            </div>
          ) : (chosen || describing) && (
            <>
              {describing && (
                <>
                  <label>
                    Title
                    <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Or a few words to remember it by" />
                  </label>
                  <ArtistFields value={artist} onChange={setArtist} />
                  {photo && (seen?.artist || seen?.link) && <p className="small">Gemini filled in what it could read from your photo. Check it before you save.</p>}
                </>
              )}
              <button type="button" className="primary" disabled={Boolean(busy) || !title.trim()} onClick={save}>
                {busy === "save" ? "Saving…" : "Save to my map"}
              </button>
            </>
          )}

          {seen?.label && <div className="label-text"><h3>From the wall label</h3><p>{seen.label}</p></div>}
          {seen?.about && (!chosen || chosen.about || !chosen.url) && (
            <div className="label-text"><h3>What Gemini sees</h3><p>{seen.about}</p><p className="small">Written by AI from your photo, so it can be wrong.</p></div>
          )}

          {chosen && (
            <>
              {chosen.about && chosen.about !== chosen.title && <h3>About {chosen.about}</h3>}
              {chosen.summary && <p>{chosen.summary}</p>}
              {result.byAi && photo && <p className="small">This is a best guess from your photo. Check it against the wall label.</p>}
              {chosen.url && (
                <a className="secondary link" href={chosen.url} target="_blank" rel="noreferrer">
                  {chosen.about ? `Read about ${chosen.about} on Wikipedia` : "Read on Wikipedia"}
                </a>
              )}
              <More supabase={supabase} id={chosen.id} title={chosen.url ? (chosen.about ?? chosen.title) : null} url={chosen.url} museum={place} />
            </>
          )}

          {others.length > 0 && (
            <div className="stack" ref={alternatives}>
              <h3>{chosen ? "Other matches" : "Which one is it?"}</h3>
              <ul className="results">
                {others.map((a) => (
                  <li key={a.id ?? a.url ?? a.title}>
                    <button type="button" disabled={Boolean(busy)} onClick={() => { choose(a); answer.current?.scrollIntoView({ block: "start" }); }}>
                      {a.thumb ? <img src={a.thumb} alt="" /> : <span className="blank" aria-hidden="true" />}
                      <span><strong>{a.title}</strong><span>{a.detail || a.reason}</span>{a.here && <span className="here">At this museum</span>}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!describing && !saved && (
            <button type="button" className="quiet start" disabled={Boolean(busy)} onClick={() => { choose(null, seen?.title || text); setOwn(true); answer.current?.scrollIntoView({ block: "start" }); }}>
              Not listed? Add it yourself
            </button>
          )}
          {!photo && !result.byAi && hasGemini && text.trim() && (
            <button type="button" className="quiet start" disabled={Boolean(busy)} onClick={() => run("words", () => lookUp({ text, ai: true }))}>
              {busy === "words" ? "Asking Gemini…" : others.length ? "None of these? Ask Gemini" : "Ask Gemini instead"}
            </button>
          )}
          <button type="button" className="secondary next" disabled={Boolean(busy)} onClick={clear}>Next piece</button>
        </section>
      )}
    </div>
  );
}
