"use client";
import { instagramSearch, webSearch } from "@/lib/link";

export type ArtistEntry = { name: string; link: string; note: string };

/** Who made it, where to find them, and the visitor's own notes. The searches open Google in a new tab. */
export default function ArtistFields({ value, onChange }: { value: ArtistEntry; onChange: (next: ArtistEntry) => void }) {
  const name = value.name.trim();
  const set = (key: keyof ArtistEntry) => (e: { target: { value: string } }) => onChange({ ...value, [key]: e.target.value });
  return (
    <>
      <label>
        Artist
        <input value={value.name} onChange={set("name")} maxLength={160} autoComplete="off" />
      </label>
      {name && (
        <div className="find-artist">
          <a className="secondary link" href={webSearch(name)} target="_blank" rel="noreferrer">Search the web</a>
          <a className="secondary link" href={instagramSearch(name)} target="_blank" rel="noreferrer">Search Instagram</a>
        </div>
      )}
      <label>
        Website or Instagram
        <input value={value.link} onChange={set("link")} maxLength={300} inputMode="url" autoCapitalize="none" autoCorrect="off" autoComplete="off" placeholder="@name or website" />
      </label>
      <label>
        Notes
        <textarea value={value.note} onChange={set("note")} maxLength={2000} rows={3} />
      </label>
    </>
  );
}
