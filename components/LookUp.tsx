"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { Article, Exhibit } from "@/lib/types";
import { shrinkPhoto, toBase64 } from "@/lib/photo";
import PlacePicker, { usedPlaces, type Place } from "./PlacePicker";

type Props = {
  supabase: SupabaseClient;
  session: Session;
  mine: Exhibit[];
  hasGemini: boolean;
  onSaved: (id: string) => void;
  onReset: () => void;
};

type Result = { articles: Article[]; notice: string; byAi: boolean; sure: boolean };
const SAME_VISIT_MS = 12 * 60 * 60 * 1000;

export default function LookUp({ supabase, session, mine, hasGemini, onSaved, onReset }: Props) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [chosen, setChosen] = useState<Article | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState<Place | null>(null);
  const [room, setRoom] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState<"" | "words" | "photo" | "save">("");
  const [error, setError] = useState("");
  const answer = useRef<HTMLElement>(null);

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  useEffect(() => { if (result) answer.current?.focus(); }, [result]);

  // Still in the same museum as the last save? Fill it in.
  const last = mine[0];
  const visiting = last && Date.now() - Date.parse(last.created_at) < SAME_VISIT_MS ? usedPlaces(mine)[0] : null;

  async function call(path: string, init?: RequestInit) {
    const { data } = await supabase.auth.getSession();
    const res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? session.access_token}` },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? "Something went wrong. Try again.");
    return body;
  }

  async function run(step: typeof busy, work: () => Promise<void>) {
    setBusy(step);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof TypeError ? "No connection. Check your signal and try again." : (e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function lookUp(request: { text: string; image?: string; ai?: boolean }) {
    const next: Result = await call("/api/identify", { method: "POST", body: JSON.stringify({ ...request, museum: visiting?.name }) });
    setSaving(false);
    choose(next.sure ? next.articles[0] : null);
    setResult(next);
  }

  function choose(article: Article | null) {
    setChosen(article);
    setTitle(article?.title ?? text.trim().slice(0, 160));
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
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      setText("");
      setResult(null);
      setChosen(null);
      if (hasGemini) await lookUp({ text: "", image: await toBase64(blob) });
      else {
        setTitle("");
        setResult({ articles: [], byAi: false, sure: false, notice: "Photo recognition is not set up yet, so type the name from the wall label." });
      }
    });

  const save = () =>
    run("save", async () => {
      if (!title.trim()) throw new Error("Give this find a title.");
      if (!place) throw new Error("Choose the museum first.");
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
      const { error } = await supabase.from("exhibits").insert({
        id,
        user_id: session.user.id,
        title: title.trim(),
        user_input: text.trim() || null,
        museum_name: place.name,
        room_note: room.trim() || null,
        lat: place.lat,
        lng: place.lng,
        wikipedia_title: chosen?.title ?? null,
        wikipedia_url: chosen?.url ?? null,
        wikipedia_summary: chosen?.summary.slice(0, 2000) ?? null,
        wikipedia_thumb: chosen?.thumb ?? null,
        photo_path: photoPath,
        visibility: shared ? "friends" : "private",
      });
      if (error) {
        if (photoPath) await supabase.storage.from("exhibit-photos").remove([photoPath]);
        throw new Error("It was not saved. Try again.");
      }
      onSaved(id);
    });

  const others = result?.articles.filter((a) => a.url !== chosen?.url) ?? [];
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
      <section className="ask">
        {!result && !busy && <h2>What are you looking at?</h2>}
        <form onSubmit={byWords}>
          <label>
            Name or description
            <input
              type="search"
              enterKeyHint="search"
              value={text}
              maxLength={300}
              onChange={(e) => setText(e.target.value)}
              placeholder="The Thinker"
            />
          </label>
          <button className="primary" disabled={Boolean(busy) || !text.trim()}>{busy === "words" ? "Looking…" : "Look up"}</button>
        </form>
        <div className="photo-row">
          {photoButton("Take a photo", true)}
          {photoButton("Choose a photo", false)}
        </div>
        {!result && !busy && <p className="small">For a photo, get the wall label in the picture if you can. It helps a lot.</p>}
      </section>

      {busy === "photo" && (
        <div className="working" role="status">
          {photo && <img src={photo.url} alt="" />}
          <p>Working out what this is…</p>
        </div>
      )}
      {error && !saving && <p className="error" role="alert">{error}</p>}

      {result && busy !== "photo" && (
        <section className="answer" ref={answer} tabIndex={-1} aria-label="Result">
          {result.notice && <p className="small" role="status">{result.notice}</p>}

          {chosen ? (
            <>
              <div className={photo && chosen.thumb ? "pair" : "single"}>
                {photo && <figure><img src={photo.url} alt="Your photo" /><figcaption>Your photo</figcaption></figure>}
                {chosen.thumb && <figure><img src={chosen.thumb} alt={chosen.title} /><figcaption>Wikipedia</figcaption></figure>}
              </div>
              <div>
                <h2>{chosen.title}</h2>
                {chosen.detail && <p className="detail">{chosen.detail}</p>}
              </div>
              <a className="primary" href={chosen.url} target="_blank" rel="noreferrer">Read on Wikipedia</a>
              {result.byAi && photo && <p className="small">This is a best guess from your photo, so compare the two pictures.</p>}
              <p className="summary">{chosen.summary}</p>
            </>
          ) : (
            <>
              {photo && <div className="single"><figure><img src={photo.url} alt="Your photo" /></figure></div>}
              {(hasGemini || !photo) && (
                <p>{others.length ? "No clear match" : "No article found"}. Try the exact title or the artist from the wall label.</p>
              )}
            </>
          )}

          {others.length > 0 && (
            <div className="stack">
              <h3>{chosen ? "Not this one?" : "Closest articles"}</h3>
              <ul className="results">
                {others.map((a) => (
                  <li key={a.url}>
                    <button type="button" onClick={() => { choose(a); answer.current?.scrollIntoView({ block: "start" }); }}>
                      {a.thumb ? <img src={a.thumb} alt="" /> : <span className="blank" aria-hidden="true" />}
                      <span><strong>{a.title}</strong><span>{a.detail || a.reason}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!photo && !result.byAi && hasGemini && text.trim() && (
            <button type="button" className="quiet start" disabled={Boolean(busy)} onClick={() => run("words", () => lookUp({ text, ai: true }))}>
              {busy === "words" ? "Asking Gemini…" : others.length ? "None of these? Ask Gemini" : "Ask Gemini instead"}
            </button>
          )}

          {!saving ? (
            <div className="row wrap">
              <button type="button" className="secondary" onClick={() => { setSaving(true); setPlace(place ?? visiting); }}>Save to my map</button>
              <button type="button" className="quiet start" onClick={onReset}>Look up something else</button>
            </div>
          ) : (
            <div className="stack save">
              <h3>Save to my map</h3>
              <label>
                Title
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
              </label>
              <PlacePicker mine={mine} place={place} onPlace={setPlace} call={call} />
              <label>
                Room or gallery (optional)
                <input value={room} onChange={(e) => setRoom(e.target.value)} maxLength={120} />
              </label>
              <label className="check">
                <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                Friends can see this, including the photo and note
              </label>
              {error && <p className="error" role="alert">{error}</p>}
              <button type="button" className="primary" disabled={Boolean(busy) || !place || !title.trim()} onClick={save}>
                {busy === "save" ? "Saving…" : place ? "Save" : "Choose a museum to save"}
              </button>
              <button type="button" className="quiet start" onClick={() => setSaving(false)}>Cancel</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
