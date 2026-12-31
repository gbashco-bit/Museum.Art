import type { SupabaseClient } from "@supabase/supabase-js";

/** Calls one of this app's own routes as the signed-in user. */
export async function call(supabase: SupabaseClient, path: string, init?: RequestInit) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Something went wrong. Try again.");
  return body;
}

export const problem = (e: unknown) =>
  e instanceof TypeError ? "No connection. Check your signal and try again." : (e as Error).message;
