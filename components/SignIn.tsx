"use client";
import { useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export default function SignIn({ supabase }: { supabase: SupabaseClient }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    });
    setBusy(false);
    if (!error) return;
    if (/api key/i.test(error.message))
      setError("Supabase rejected the app's key. Check NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel, then redeploy.");
    else if (/invalid login/i.test(error.message)) setError("That email and password do not match an account.");
    else if (/not confirmed/i.test(error.message))
      setError("This account is not confirmed. In Supabase, delete it and add it again with Auto Confirm User ticked.");
    else if (/fetch|network/i.test(error.message))
      setError("The database did not answer. Check the project is not paused in Supabase and that NEXT_PUBLIC_SUPABASE_URL is right.");
    else setError(error.message);
  }

  return (
    <main className="gate">
      <form className="label-card" onSubmit={submit}>
        <h1>Museum Map</h1>
        <p>Things worth remembering from museums, pinned where you saw them.</p>
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="small">Accounts are added by the owner of this map.</p>
      </form>
    </main>
  );
}
