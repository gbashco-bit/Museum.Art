import { signedInClient } from "@/lib/auth";
import { geminiKey, geminiModel } from "@/lib/config";
import { museumId, merge, searchCollection } from "@/lib/wikidata";
import { closestTitle, getArticle, plain, searchArt } from "@/lib/wikipedia";
import type { Article, Seen } from "@/lib/types";

export const maxDuration = 60;

type Guess = { article: string; exact: boolean; reason: string };
type Reply = { seen: Seen; guesses: Guess[] };

const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Title of this piece, from the wall label if visible. Empty if unknown" },
    artist: { type: "string", description: "Artist, maker or culture. Empty if unknown" },
    label: { type: "string", description: "Wall label text, copied exactly. Empty if no label is readable" },
    link: { type: "string", description: "The artist's website or @Instagram name, only if it is printed or written in the photo. Empty otherwise" },
    about: { type: "string", description: "Two or three plain sentences on what the piece shows and how it is made" },
    candidates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          article: { type: "string", description: "Exact English Wikipedia article title" },
          exact: { type: "boolean", description: "True only if the article is about this very piece" },
          reason: { type: "string", description: "One short sentence on why it matches" },
        },
        required: ["article", "exact", "reason"],
      },
    },
  },
  required: ["title", "artist", "label", "link", "about", "candidates"],
};

async function askGemini(text: string, museum: string, image?: string): Promise<Reply> {
  const parts: unknown[] = [
    {
      text: [
        "A visitor in a museum is looking at a painting, sculpture or other piece and wants to know about it. Identify it, and give up to 3 English Wikipedia article titles, best match first.",
        "Prefer the article about the exact object. If it probably has no article of its own, use the artist, maker, culture, species or object type.",
        "If it looks like the work of an independent artist who has no article, return no candidates. Still give the title, artist, and any website or Instagram name you can read.",
        "Read any wall label visible in the photo. Do not claim certainty you do not have. Leave out anything you cannot see or do not know, and return no candidates if you cannot tell.",
        `Museum: ${museum || "not given"}`,
        `Visitor's note: ${text || "none, use the photo"}`,
      ].join("\n"),
    },
  ];
  if (image) parts.push({ inlineData: { mimeType: "image/jpeg", data: image } });

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(geminiModel())}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey() },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: SCHEMA, maxOutputTokens: 4096 },
      }),
      signal: AbortSignal.timeout(40000),
    },
  );
  if (!res.ok) {
    console.error("gemini failed", res.status, (await res.text()).slice(0, 400));
    if (res.status === 429) throw new Error("The free photo-recognition limit is used up for now.");
    if (res.status === 400 || res.status === 401 || res.status === 403)
      throw new Error("Google rejected the Gemini key. Check GEMINI_API_KEY in Vercel.");
    if (res.status === 404) throw new Error("The Gemini model name is wrong. Remove GEMINI_MODEL in Vercel to use the default.");
    throw new Error("Photo recognition is not responding.");
  }
  const data = await res.json();
  const answer = (data.candidates?.[0]?.content?.parts ?? [])
    .filter((p: { thought?: boolean }) => !p.thought)
    .map((p: { text?: string }) => p.text ?? "")
    .join("");
  const parsed = JSON.parse(answer);
  const field = (name: string, max: number) => (typeof parsed[name] === "string" ? parsed[name].trim().slice(0, max) : "");
  return {
    seen: { title: field("title", 160), artist: field("artist", 160), label: field("label", 1200), about: field("about", 800), link: field("link", 300) },
    guesses: (Array.isArray(parsed.candidates) ? parsed.candidates : []).filter((c: Guess) => typeof c?.article === "string").slice(0, 3),
  };
}

async function resolve(guess: Guess, seen: Seen): Promise<Article | null> {
  let article = await getArticle(guess.article);
  if (!article) {
    const closest = await closestTitle(guess.article);
    article = closest ? await getArticle(closest) : null;
  }
  if (!article) return null;
  // The piece has no article of its own, so keep its name and link to the artist or subject.
  if (!guess.exact && seen.title && plain(seen.title) !== plain(article.title))
    return { ...article, title: seen.title, detail: seen.artist, thumb: null, about: article.title, reason: guess.reason };
  return { ...article, reason: guess.reason };
}

export async function POST(request: Request) {
  const supabase = await signedInClient(request);
  if (!supabase) return Response.json({ error: "Please sign in again." }, { status: 401 });

  const body = await request.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 1000) : "";
  const museum = typeof body?.museum === "string" ? body.museum.trim().slice(0, 200) : "";
  const place = typeof body?.museumId === "string" ? body.museumId : "";
  const image = typeof body?.image === "string" ? body.image : undefined;
  if (!text && !image) return Response.json({ error: "Add a photo, a name or a description." }, { status: 400 });
  if (image && (image.length > 3_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image)))
    return Response.json({ error: "That photo could not be read. Try another one." }, { status: 400 });

  // Typed words go straight to Wikipedia. Gemini is used only for photos, or when the visitor asks for it.
  const useAi = Boolean(image) || body?.ai === true;
  let guesses: Guess[] = [];
  let seen: Seen | null = null;
  let notice = "";
  if (useAi && !geminiKey()) {
    notice = "Photo recognition needs GEMINI_API_KEY in Vercel.";
  } else if (useAi) {
    try {
      const { data: allowed, error } = await supabase.rpc("use_ai_lookup");
      if (error) throw new Error("Photo recognition is off until supabase/setup.sql has been run.");
      if (!allowed) throw new Error("This map has used its 100 photo lookups for today.");
      ({ guesses, seen } = await askGemini(text, museum, image));
      if (!guesses.length && !seen.title && !seen.artist) notice = "Gemini could not tell what this is.";
    } catch (error) {
      notice = error instanceof Error && !(error instanceof SyntaxError) && error.name !== "TimeoutError"
        ? error.message
        : "Photo recognition did not finish.";
    }
  }

  try {
    const words = seen?.title || text;
    // The museum's own list is a bonus: if it is slow or missing, the general search still answers.
    const collection = words
      ? await museumId(place, museum)
          .then((id) => (id ? searchCollection(words, id) : []))
          .catch((error) => (console.error("collection search failed", error), [] as Article[]))
      : [];
    const byAi = Boolean(seen && (guesses.length || seen.title || seen.artist));
    let general: Article[] = [];
    let sure = false;
    if (seen && byAi) {
      const reply = seen;
      general = (await Promise.all(guesses.map((g) => resolve(g, reply)))).filter((a): a is Article => Boolean(a));
      sure = general.length > 0;
    } else if (text) {
      const search = await searchArt(text);
      general = search.articles;
      sure = search.sure;
      if (notice && general.length) notice += " Showing a plain Wikipedia search instead.";
    }
    const { articles, exact, several } = merge(words, collection, general);
    return Response.json({ articles, notice, byAi, seen: byAi ? seen : null, sure: exact || (sure && !several) });
  } catch (error) {
    console.error("wikipedia lookup failed", error);
    return Response.json({ error: "Wikipedia is not responding. Try again in a moment." }, { status: 502 });
  }
}
