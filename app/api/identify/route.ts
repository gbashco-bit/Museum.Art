import { signedInClient } from "@/lib/auth";
import { geminiKey, geminiModel } from "@/lib/config";
import { getArticle, searchTitles } from "@/lib/wikipedia";
import type { Article } from "@/lib/types";

export const maxDuration = 60;

type Guess = { title: string; reason: string };

const SCHEMA = {
  type: "object",
  properties: {
    candidates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "Exact English Wikipedia article title" },
          reason: { type: "string", description: "One short sentence on why it matches" },
        },
        required: ["title", "reason"],
      },
    },
  },
  required: ["candidates"],
};

async function askGemini(text: string, museum: string, image?: string): Promise<Guess[]> {
  const parts: unknown[] = [
    {
      text: [
        "A museum visitor wants to read about something they saw. Identify it and give up to 3 English Wikipedia article titles, best match first.",
        "Prefer the article about the exact object. If it probably has no article of its own, use the artist, maker, culture, species or object type.",
        "Read any wall label visible in the photo. Do not claim certainty you do not have. Return an empty list if you cannot tell.",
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
  return Array.isArray(parsed.candidates) ? parsed.candidates.slice(0, 3) : [];
}

async function resolve(guess: Guess): Promise<Article | null> {
  let article = await getArticle(guess.title);
  if (!article) {
    const [closest] = await searchTitles(guess.title, 1);
    article = closest ? await getArticle(closest) : null;
  }
  return article && { ...article, reason: guess.reason };
}

export async function POST(request: Request) {
  const supabase = await signedInClient(request);
  if (!supabase) return Response.json({ error: "Please sign in again." }, { status: 401 });

  const body = await request.json().catch(() => null);
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 1000) : "";
  const museum = typeof body?.museum === "string" ? body.museum.trim().slice(0, 200) : "";
  const image = typeof body?.image === "string" ? body.image : undefined;
  if (!text && !image) return Response.json({ error: "Add a photo, a name or a description." }, { status: 400 });
  if (image && (image.length > 3_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image)))
    return Response.json({ error: "That photo could not be read. Try another one." }, { status: 400 });

  let guesses: Guess[] = [];
  let notice = "";
  if (geminiKey()) {
    try {
      const { data: allowed, error } = await supabase.rpc("use_ai_lookup");
      if (error) throw new Error("Photo recognition is off until supabase/setup.sql has been run.");
      if (!allowed) throw new Error("This map has used its 100 photo and description lookups for today.");
      guesses = await askGemini(text, museum, image);
    } catch (error) {
      notice = error instanceof Error && !(error instanceof SyntaxError) && error.name !== "TimeoutError"
        ? error.message
        : "Photo recognition did not finish.";
    }
  } else {
    notice = "Photo recognition is off because GEMINI_API_KEY is not set in Vercel.";
  }

  try {
    const usedAi = guesses.length > 0;
    if (!usedAi && text) {
      let titles = await searchTitles(text);
      if (!titles.length && museum) titles = await searchTitles(`${text} ${museum}`);
      guesses = titles.map((title) => ({ title, reason: "" }));
      if (notice) notice += " These come from a plain Wikipedia search.";
    }
    const found = (await Promise.all(guesses.map(resolve))).filter((a): a is Article => Boolean(a));
    const articles = found.filter((a, i) => found.findIndex((b) => b.url === a.url) === i).slice(0, 4);
    if (!articles.length && !text && notice) notice += " Type a name or description to search without it.";
    return Response.json({ articles, notice });
  } catch (error) {
    console.error("wikipedia lookup failed", error);
    return Response.json({ error: "Wikipedia is not responding. Try again in a moment." }, { status: 502 });
  }
}
