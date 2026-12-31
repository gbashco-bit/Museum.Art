// Read on the server at request time, then only the public values reach the browser.
export type PublicConfig = { url: string; key: string };

const clean = (value?: string) => (value ?? "").trim().replace(/^["']|["']$/g, "").trim();

function isSecretKey(key: string) {
  if (key.startsWith("sb_secret_")) return true;
  try {
    const payload = JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString());
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export function getConfig(): { config: PublicConfig | null; problems: string[]; hasGemini: boolean } {
  const problems: string[] = [];
  const rawUrl = clean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const key = clean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
  let url = "";

  if (!rawUrl) {
    problems.push("NEXT_PUBLIC_SUPABASE_URL is missing.");
  } else {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.hostname === "supabase.com") {
        problems.push("NEXT_PUBLIC_SUPABASE_URL is the dashboard address. Use the Project URL that ends in .supabase.co.");
      } else {
        url = parsed.origin;
      }
    } catch {
      problems.push("NEXT_PUBLIC_SUPABASE_URL is not a full web address. It should start with https://");
    }
  }

  if (!key) problems.push("NEXT_PUBLIC_SUPABASE_ANON_KEY is missing.");
  else if (isSecretKey(key))
    problems.push("NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret key. Replace it with the publishable (anon) key.");

  return {
    config: problems.length ? null : { url, key },
    problems,
    hasGemini: Boolean(clean(process.env.GEMINI_API_KEY)),
  };
}

export const geminiKey = () => clean(process.env.GEMINI_API_KEY);
export const geminiModel = () => clean(process.env.GEMINI_MODEL) || "gemini-3.5-flash-lite";
