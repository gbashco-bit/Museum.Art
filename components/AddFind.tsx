"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { Article, Exhibit, Museum } from "@/lib/types";
import { shrinkPhoto, toBase64 } from "@/lib/photo";
import Dialog from "./Dialog";
import MapView from "./MapView";

type Props = {
  supabase: SupabaseClient;
  session: Session;
  mine: Exhibit[];
  hasGemini: boolean;
  onClose: () => void;
  onSaved: (id: string) => void;
};

type Place = { name: string; lat: number; lng: number };
const RECENT_MS = 12 * 60 * 60 * 1000;

function locate(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("unsupported"));
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 12000, maximumAge: 60000, enableHighAccuracy: true });
  });
}

export default function AddFind({ supabase, session, mine, hasGemini, onClose, onSaved }: Props) {
  const used: Place[] = [];
  for (const e of mine)
    if (used.length < 4 && !used.some((p) => p.name === e.museum_name)) used.push({ name: e.museum_name, lat: e.lat, lng: e.lng });
  const last = mine[0];

  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [text, setText] = useState("");
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [chosen, setChosen] = useState<Article | null>(null);
  const [title, setTitle] = useState("");
  const [notice, setNotice] = useState("");
  const [place, setPlace] = useState<Place | null>(
    // Still in the same museum? Keep it filled in for the next find.
    last && Date.now() - Date.parse(last.created_at) < RECENT_MS ? used[0] : null,
  );
  const [museumQuery, setMuseumQuery] = useState("");
  const [museums, setMuseums] = useState<Museum[] | null>(null);
  const [manual, setManual] = useState(false);
  const [manualName, setManualName] = useState("");
  const [manualSpot, setManualSpot] = useState<{ lat: number; lng: number } | null>(null);
  const [focus, setFocus] = useState(last ? { lat: last.lat, lng: last.lng, zoom: 11 } : null);
  const [room, setRoom] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState<"" | "photo" | "identify" | "museums" | "save">("");
  const [error, setError] = useState("");
  const results = useRef<HTMLElement>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => { if (articles) results.current?.scrollIntoView({ block: "start" }); }, [articles]);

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

  const choosePhoto = (file?: File) =>
    file &&
    run("photo", async () => {
      const small = await shrinkPhoto(file).catch(() => {
        throw new Error("That photo could not be opened. Try a JPG or PNG.");
      });
      setPhoto(small);
      setPreview(URL.createObjectURL(small));
    });

  const identify = (event: FormEvent) => {
    event.preventDefault();
    return run("identify", async () => {
      const image = photo && hasGemini ? await toBase64(photo) : undefined;
      const result = !text.trim() && !image
        ? { articles: [], notice: "Photo recognition is not set up yet. Type a name or description to search." }
        : await call("/api/identify", { method: "POST", body: JSON.stringify({ text, museum: place?.name, image }) });
      setArticles(result.articles);
      setNotice(result.notice);
      pick(result.articles[0] ?? null);
    });
  };

  function pick(article: Article | null) {
    setChosen(article);
    setTitle(article?.title ?? text.trim().slice(0, 80));
  }

  const findMuseum = () =>
    run("museums", async () => {
      if (!museumQuery.trim()) throw new Error("Type a museum name first.");
      setMuseums((await call(`/api/museums?q=${encodeURIComponent(museumQuery)}`)).museums);
    });

  const nearMe = () =>
    run("museums", async () => {
      const { coords } = await locate().catch(() => {
        throw new Error("Your location is not available. Search by name instead.");
      });
      setMuseums((await call(`/api/museums?lat=${coords.latitude}&lng=${coords.longitude}`)).museums);
    });

  const useMyLocation = () =>
    run("museums", async () => {
      const { coords } = await locate().catch(() => {
        throw new Error("Your location is not available. Tap the map instead.");
      });
      setManualSpot({ lat: coords.latitude, lng: coords.longitude });
      setFocus({ lat: coords.latitude, lng: coords.longitude, zoom: 16 });
    });

  const target: Place | null =
    place ?? (manual && manualName.trim() && manualSpot ? { name: manualName.trim(), ...manualSpot } : null);

  const save = () =>
    run("save", async () => {
      if (!title.trim()) throw new Error("Give this find a title.");
      if (!target) throw new Error("Choose the museum first.");
      const id = crypto.randomUUID();
      const photoPath = photo ? `${session.user.id}/${id}.jpg` : null;
      if (photo && photoPath) {
        const { error } = await supabase.storage.from("exhibit-photos").upload(photoPath, photo, { contentType: "image/jpeg" });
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
        museum_name: target.name,
        room_note: room.trim() || null,
        lat: target.lat,
        lng: target.lng,
        wikipedia_title: chosen?.title ?? null,
        wikipedia_url: chosen?.url ?? null,
        wikipedia_summary: chosen?.summary ?? null,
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

  return (
    <Dialog title="Add a find" onClose={onClose}>
      <form className="stack" onSubmit={identify}>
        <h3>What did you like?</h3>
        {preview && <img className="preview" src={preview} alt="Your photo" />}
        <label className="file">
          <input type="file" accept="image/*" onChange={(e) => choosePhoto(e.target.files?.[0])} />
          <span>{busy === "photo" ? "Preparing photo…" : photo ? "Change photo" : "Take or choose a photo"}</span>
        </label>
        {!hasGemini && !articles && <p className="small">Photos are saved, but recognizing them needs a Gemini key in Vercel.</p>}
        <label>
          Name or description
          <textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Blue wave with Mount Fuji behind it"
          />
        </label>
        <button className={articles ? "secondary" : "primary"} disabled={Boolean(busy) || (!photo && !text.trim())}>
          {busy === "identify" ? "Looking it up…" : articles ? "Search again" : "Find the article"}
        </button>
      </form>

      {error && !articles && <p className="error" role="alert">{error}</p>}

      {articles && (
        <>
          <section className="stack" ref={results}>
            <h3>Which article fits?</h3>
            {notice && <p className="small" role="status">{notice}</p>}
            {!articles.length && <p>No article found. Try other words, or save it without one.</p>}
            <div role="radiogroup" aria-label="Article" className="options">
              {articles.map((a) => (
                <label key={a.url} className="option">
                  <input type="radio" name="article" checked={chosen?.url === a.url} onChange={() => pick(a)} />
                  {a.thumb && <img src={a.thumb} alt="" />}
                  <span>
                    <strong>{a.title}</strong>
                    <span className="clamp">{a.reason || a.summary}</span>
                  </span>
                </label>
              ))}
              <label className="option">
                <input type="radio" name="article" checked={!chosen} onChange={() => pick(null)} />
                <span>Save without an article</span>
              </label>
            </div>
            {chosen && <a href={chosen.url} target="_blank" rel="noreferrer">Check the article on Wikipedia</a>}
            <label>
              Title
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
            </label>
          </section>

          <section className="stack">
            <h3>Where was it?</h3>
            {place ? (
              <div className="chosen">
                <strong>{place.name}</strong>
                <button type="button" className="quiet" onClick={() => setPlace(null)}>Change</button>
              </div>
            ) : (
              <>
                {used.length > 0 && !manual && (
                  <div className="row wrap" aria-label="Museums you used before">
                    {used.map((p) => (
                      <button type="button" className="secondary" key={p.name} onClick={() => setPlace(p)}>{p.name}</button>
                    ))}
                  </div>
                )}
                {!manual && (
                  <>
                    <label>
                      Museum name
                      <input
                        type="search"
                        value={museumQuery}
                        onChange={(e) => setMuseumQuery(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); findMuseum(); } }}
                        placeholder="Frye Art Museum"
                      />
                    </label>
                    <div className="row wrap">
                      <button type="button" className="secondary" disabled={Boolean(busy)} onClick={findMuseum}>
                        {busy === "museums" ? "Searching…" : "Search"}
                      </button>
                      <button type="button" className="secondary" disabled={Boolean(busy)} onClick={nearMe}>Museums near me</button>
                    </div>
                    {museums && !museums.length && <p>No museums found. Try the full name, or place it yourself.</p>}
                    {museums && museums.length > 0 && (
                      <ul className="results">
                        {museums.map((m) => (
                          <li key={m.name}>
                            <button type="button" onClick={() => setPlace({ name: m.name, lat: m.lat!, lng: m.lng! })}>
                              <strong>{m.name}</strong>
                              <span>{m.detail}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
                {manual && (
                  <>
                    <label>
                      Museum name
                      <input value={manualName} onChange={(e) => setManualName(e.target.value)} />
                    </label>
                    <p className="small">Zoom in, then tap where the museum is. Tap again to move the dot.</p>
                    <div className="mini-map">
                      <MapView
                        label="Tap to place the museum"
                        pins={manualSpot ? [{ key: "spot", name: manualName || "Museum", count: 1, ...manualSpot }] : []}
                        focus={focus}
                        onPick={(lat, lng) => setManualSpot({ lat, lng })}
                      />
                    </div>
                    <button type="button" className="secondary" onClick={useMyLocation}>Use my location</button>
                  </>
                )}
                <button type="button" className="quiet start" onClick={() => setManual(!manual)}>
                  {manual ? "Search by name instead" : "Place it on the map myself"}
                </button>
              </>
            )}
            <label>
              Room or gallery (optional)
              <input value={room} onChange={(e) => setRoom(e.target.value)} maxLength={120} />
            </label>
            <label className="check">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
              Friends can see this, including the photo and note
            </label>
          </section>

          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" className="primary" disabled={Boolean(busy) || !target || !title.trim()} onClick={save}>
            {busy === "save" ? "Saving…" : target ? "Save to map" : "Choose a museum to save"}
          </button>
        </>
      )}
    </Dialog>
  );
}
