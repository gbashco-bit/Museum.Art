import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getConfig } from "./config";
import { signupsAreOpen } from "./signups";

/**
 * Only signed-in people may use the API routes, and only while public sign-ups are off,
 * so strangers cannot spend the free quota. Returns a client acting as that person, or null.
 */
export async function signedInClient(request: Request): Promise<SupabaseClient | null> {
  const { config } = getConfig();
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!config || !token) return null;
  const supabase = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const [{ data, error }, open] = await Promise.all([
    supabase.auth.getUser(token),
    signupsAreOpen(config).catch(() => true),
  ]);
  return !error && data.user && !open ? supabase : null;
}
