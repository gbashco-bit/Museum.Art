"use client";
import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Exhibit } from "@/lib/types";
import Dialog from "./Dialog";

type Props = {
  exhibit: Exhibit;
  mine: boolean;
  supabase: SupabaseClient;
  onClose: () => void;
  onChanged: () => void;
};

export default function ExhibitDetail({ exhibit, mine, supabase, onClose, onChanged }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const image = exhibit.photo_url ?? exhibit.wikipedia_thumb;

  async function setShared(shared: boolean) {
    setBusy(true);
    setError("");
    const { error } = await supabase
      .from("exhibits")
      .update({ visibility: shared ? "friends" : "private" })
      .eq("id", exhibit.id);
    setBusy(false);
    if (error) setError("That change was not saved. Try again.");
    else onChanged();
  }

  async function remove() {
    setBusy(true);
    setError("");
    const { error } = await supabase.from("exhibits").delete().eq("id", exhibit.id);
    if (error) {
      setBusy(false);
      setError("It was not deleted. Try again.");
      return;
    }
    if (exhibit.photo_path) await supabase.storage.from("exhibit-photos").remove([exhibit.photo_path]);
    onChanged();
    onClose();
  }

  return (
    <Dialog title={exhibit.title} onClose={onClose}>
      {image && <img className="hero" src={image} alt={exhibit.title} />}
      <p className="where">
        {exhibit.museum_name}
        {exhibit.room_note && `, ${exhibit.room_note}`}
        <span>{new Date(exhibit.created_at).toLocaleDateString(undefined, { dateStyle: "long" })}</span>
      </p>
      {exhibit.user_input && <p className="note">{mine ? "Your note" : "Their note"}: {exhibit.user_input}</p>}
      {exhibit.wikipedia_summary && <p>{exhibit.wikipedia_summary}</p>}
      {exhibit.wikipedia_url ? (
        <a className="primary" href={exhibit.wikipedia_url} target="_blank" rel="noreferrer">Read on Wikipedia</a>
      ) : (
        <p className="small">Saved without an article.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {mine && (
        <div className="owner">
          <label className="check">
            <input
              type="checkbox"
              checked={exhibit.visibility === "friends"}
              disabled={busy}
              onChange={(e) => setShared(e.target.checked)}
            />
            Friends can see this, including the photo and note
          </label>
          {confirming ? (
            <div className="row">
              <button type="button" className="danger" disabled={busy} onClick={remove}>Delete for good</button>
              <button type="button" className="quiet" onClick={() => setConfirming(false)}>Keep it</button>
            </div>
          ) : (
            <button type="button" className="quiet" onClick={() => setConfirming(true)}>Delete</button>
          )}
        </div>
      )}
    </Dialog>
  );
}
