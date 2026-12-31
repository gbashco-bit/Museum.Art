import type { PublicConfig } from "./config";

/** True when strangers could create their own account, which would let them see shared finds. */
export async function signupsAreOpen({ url, key }: PublicConfig): Promise<boolean> {
  const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, cache: "no-store" });
  if (!res.ok) throw new Error("Supabase settings did not load");
  return (await res.json()).disable_signup !== true;
}
