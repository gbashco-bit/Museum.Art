import { createClient } from "@supabase/supabase-js";
import { getConfig } from "./config";

/** Only signed-in people may use the API routes, so strangers cannot spend the free quota. */
export async function isSignedIn(request: Request) {
  const { config } = getConfig();
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!config || !token) return false;
  const supabase = createClient(config.url, config.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.auth.getUser(token);
  return !error && Boolean(data.user);
}
