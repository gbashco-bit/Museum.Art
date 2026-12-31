"use client";
import { useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import Dialog from "./Dialog";

export default function Account({ supabase, email, onClose }: { supabase: SupabaseClient; email: string; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: String(new FormData(form).get("password")) });
    setBusy(false);
    setMessage(error ? error.message : "Password changed.");
    if (!error) form.reset();
  }

  return (
    <Dialog title="Account" onClose={onClose}>
      <p>Signed in as {email}</p>
      <form className="stack" onSubmit={change}>
        <label>
          New password
          <input name="password" type="password" minLength={8} autoComplete="new-password" required />
        </label>
        <button className="secondary" disabled={busy}>Change password</button>
        <p role="status" className="small">{message}</p>
      </form>
      <div className="owner">
        <button type="button" className="quiet" onClick={() => supabase.auth.signOut({ scope: "local" })}>Sign out</button>
      </div>
    </Dialog>
  );
}
