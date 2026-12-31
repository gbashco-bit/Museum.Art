"use client";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { About } from "@/lib/types";
import { call, problem } from "@/lib/call";

type Props = {
  supabase: SupabaseClient;
  id: string | null;
  /** Wikipedia article to take the background from, if there is one. */
  title: string | null;
  url: string | null;
  museum: { id?: string | null; name: string };
};

/** Facts, background and artist for one piece. */
export default function More({ supabase, id, title, url, museum }: Props) {
  const [about, setAbout] = useState<About | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const { id: museumId, name } = museum;

  useEffect(() => {
    let current = true;
    setAbout(null);
    setError("");
    const params = new URLSearchParams({ id: id ?? "", title: title ?? "", museumId: museumId ?? "", museum: name });
    call(supabase, `/api/about?${params}`).then(
      (data) => current && setAbout(data),
      (e) => current && setError(problem(e)),
    );
    return () => { current = false; };
  }, [supabase, id, title, museumId, name, tries]);

  if (error)
    return (
      <div className="stack">
        <p className="error" role="alert">{error}</p>
        <button type="button" className="quiet start" onClick={() => setTries((n) => n + 1)}>Try again</button>
      </div>
    );
  if (!about) return <p className="small" role="status">Loading more about this piece…</p>;

  const { facts, sections, artist } = about;
  return (
    <div className="more">
      {about.here && <p className="here">Listed in the collection at {name}</p>}
      {facts.length > 0 && (
        <dl>
          {facts.map((f) => (
            <div key={f.name}><dt>{f.name}</dt><dd>{f.value}</dd></div>
          ))}
        </dl>
      )}
      {sections.length > 0 && (
        <section>
          <h3>Background</h3>
          {sections.map((s) => (
            <details key={s.heading}>
              <summary>{s.heading}</summary>
              {s.text.split("\n").map((line, i) => <p key={i}>{line}</p>)}
            </details>
          ))}
        </section>
      )}
      {artist && (
        <section>
          <h3>About the artist</h3>
          <div className="artist">
            {artist.thumb && <img src={artist.thumb} alt={artist.title} />}
            <div>
              <strong>{artist.title}</strong>
              <p className="small">{artist.detail}</p>
            </div>
          </div>
          <p className="summary">{artist.summary}</p>
          <a href={artist.url!} target="_blank" rel="noreferrer">Read about {artist.title} on Wikipedia</a>
        </section>
      )}
      {(url || artist || facts.length > 0) && (
        <p className="small">
          Text from Wikipedia, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA</a>. Facts from Wikidata.
        </p>
      )}
    </div>
  );
}
