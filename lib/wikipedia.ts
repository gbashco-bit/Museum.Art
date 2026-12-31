import type { Article, Museum } from "./types";

const HEADERS = {
  "User-Agent": "MuseumMap/1.0 (https://github.com/gbashco-bit/Museum.Art)",
  "Api-User-Agent": "MuseumMap/1.0 (https://github.com/gbashco-bit/Museum.Art)",
};

async function getJson(url: string, timeout = 9000, fresh = false) {
  const res = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(timeout),
    ...(fresh ? { cache: "no-store" as const } : { next: { revalidate: 86400 } }),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).hostname} returned ${res.status}`);
  return res.json();
}

/**
 * Wikipedia sometimes answers "too busy" with a normal status. That must not look like "nothing found",
 * and must not be remembered, so these calls are never cached.
 */
export async function api(params: Record<string, string>, host = "en.wikipedia.org") {
  const url = `https://${host}/w/api.php?` + new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params });
  let problem: unknown;
  for (const wait of [0, 500, 1200]) {
    if (wait) await new Promise((done) => setTimeout(done, wait));
    try {
      const data = await getJson(url, 6000, true);
      if (!data?.error) return data;
      problem = new Error(`${host}: ${data.error.code ?? "unknown error"}`);
    } catch (error) {
      problem = error;
    }
  }
  throw problem;
}

/** Returns a real article or null. Disambiguation pages are not useful answers. */
export async function getArticle(title: string): Promise<Article | null> {
  const page = await getJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.trim().replace(/ /g, "_"))}?redirect=true`,
  );
  if (!page || page.type === "disambiguation" || !page.content_urls) return null;
  return {
    id: page.wikibase_item ?? null,
    title: page.titles?.normalized ?? page.title,
    url: page.content_urls.desktop.page,
    summary: page.extract ?? "",
    thumb: page.thumbnail?.source ?? null,
    detail: page.description ?? "",
  };
}

type Hit = {
  title: string;
  index: number;
  fullurl: string;
  description?: string;
  extract?: string;
  thumbnail?: { source: string };
  pageprops?: { disambiguation?: string; wikibase_item?: string };
};

const ART =
  /paint|sculpt|statue|artwork|fresco|woodblock|print by|engraving|etching|drawing|\bbust\b|relief|mural|tapestr|installation|triptych|altarpiece|portrait|mosaic|\bvase\b|ceramic|bronze|figurine|monument|artifact|artefact|stele|\bmask\b|readymade|collage|photograph/i;
/** Articles about art in general, never the piece someone is standing in front of. */
const GENERIC =
  /^(outline|list|lists|timeline|index) of|art form|art genre|genre of|type of|movement|artworks that|sculpture primarily|art that|concept in|name given|creative work|technique|piece of art that|painting that|painting produced/i;
const OTHER_MEDIA = /\b(film|album|song|single|novel|band|series|franchise|video game|episode)\b/i;

export const plain = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)/g, "")
    .replace(/^(the|a|an|la|le|el) /, "").replace(/[^\p{L}\p{N} ]/gu, "").trim();

const LOOKUP = {
  prop: "description|pageprops|pageimages|extracts|info", inprop: "url", ppprop: "disambiguation|wikibase_item",
  piprop: "thumbnail", pithumbsize: "500", exintro: "1", explaintext: "1", exlimit: "max",
};

async function hits(source: Record<string, string>): Promise<Hit[]> {
  const data = await api({ ...source, ...LOOKUP });
  return ((data?.query?.pages ?? []) as Hit[]).filter((p) => p.pageprops?.disambiguation === undefined);
}

/** Finds artworks by name or description, free and without AI. Paintings and sculptures rank above films and albums. */
export async function searchArt(input: string, retry = true): Promise<{ articles: Article[]; sure: boolean }> {
  // Quotes, colons and the like are search operators on Wikipedia, so they are dropped.
  const query = input.replace(/[^\p{L}\p{N}\s'’.,-]/gu, " ").replace(/(^|\s)-+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!query) return { articles: [], sure: false };
  const search = (gsrsearch: string) => hits({ generator: "search", gsrsearch, gsrlimit: "8" });
  const [first, second] = await Promise.allSettled([
    search(query),
    search(`intitle:"${query}" (painting OR sculpture OR statue OR artwork)`),
  ]);
  const titled = second.status === "fulfilled" ? second.value : [];
  // Matching titles by their first letters is a separate, lighter service, so it can work when full search is busy.
  const any =
    first.status === "fulfilled" ? first.value : titled.length ? [] : await hits({ generator: "prefixsearch", gpssearch: query, gpslimit: "8" });
  if (first.status === "rejected" && !titled.length && !any.length) throw first.reason;
  const all = new Map([...any, ...titled].map((p) => [p.title, p]));

  if (!all.size && retry) {
    const data = await api({ list: "search", srsearch: query, srlimit: "1", srinfo: "suggestion" });
    const suggestion = data?.query?.searchinfo?.suggestion;
    return suggestion ? searchArt(suggestion, false) : { articles: [], sure: false };
  }

  const wanted = plain(query);
  const rank = (list: Hit[], title: string) => {
    const hit = list.find((p) => p.title === title);
    return hit ? (9 - hit.index) / 4 : 0;
  };
  const score = (p: Hit) => {
    const title = plain(p.title);
    const about = `${p.description ?? ""} ${/\((.*?)\)/.exec(p.title)?.[1] ?? ""}`;
    let points = rank(any, p.title) + rank(titled, p.title);
    if (title === wanted) points += 4;
    else if (title.startsWith(wanted) || wanted.startsWith(title)) points += 2;
    if (GENERIC.test(p.title) || GENERIC.test(p.description ?? "")) points -= 4;
    else if (ART.test(about)) points += 5;
    else if (OTHER_MEDIA.test(about)) points -= 2;
    return points;
  };
  const about = (p: Hit) => `${p.description ?? ""} ${p.title}`;
  const ranked = [...all.values()].sort((a, b) => score(b) - score(a));
  // Films and albums only help when there is no artwork to show.
  const best = ranked.filter((p) => !ranked.some((r) => ART.test(about(r))) || !OTHER_MEDIA.test(about(p)) || ART.test(p.description ?? "")).slice(0, 4);
  return {
    articles: best.map((p) => ({
      id: p.pageprops?.wikibase_item ?? null,
      title: p.title,
      url: p.fullurl,
      summary: p.extract ?? "",
      thumb: p.thumbnail?.source ?? null,
      detail: p.description ?? "",
    })),
    // Below this, the top result is neither an artwork nor a title match.
    sure: best.length > 0 && score(best[0]) >= 4,
  };
}

type Page = {
  title: string;
  index?: number;
  description?: string;
  coordinates?: { lat: number; lon: number }[];
  pageprops?: { wikibase_item?: string };
};

const MUSEUM_WORDS = /museum|galler|collection|palace|castle|gardens?|institut|exhibit|cathedral|temple|art cent|cultural|memorial|historic|library|archaeolog|park/i;

async function toMuseums(pages: Page[]): Promise<Museum[]> {
  const missing = pages.filter((p) => !p.coordinates?.length && p.pageprops?.wikibase_item);
  const fromWikidata: Record<string, { lat: number; lng: number }> = {};
  if (missing.length) {
    const ids = missing.map((p) => p.pageprops!.wikibase_item).join("|");
    const data = await getJson(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims&ids=${encodeURIComponent(ids)}`,
    ).catch(() => null);
    for (const [id, entity] of Object.entries<any>(data?.entities ?? {})) {
      const point = entity.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
      if (point) fromWikidata[id] = { lat: point.latitude, lng: point.longitude };
    }
  }
  return pages.map((p) => {
    const extra = fromWikidata[p.pageprops?.wikibase_item ?? ""];
    return {
      id: p.pageprops?.wikibase_item ?? null,
      name: p.title,
      detail: p.description ?? "",
      lat: p.coordinates?.[0]?.lat ?? extra?.lat ?? null,
      lng: p.coordinates?.[0]?.lon ?? extra?.lng ?? null,
    };
  });
}

export async function searchMuseums(query: string): Promise<Museum[]> {
  const data = await api({
    generator: "search",
    gsrsearch: query.slice(0, 200),
    gsrlimit: "10",
    prop: "coordinates|description|pageprops",
    ppprop: "wikibase_item",
    colimit: "max",
  });
  const pages: Page[] = (data?.query?.pages ?? []).sort((a: Page, b: Page) => (a.index ?? 0) - (b.index ?? 0));
  const museums = await toMuseums(pages.filter((p) => !p.title.startsWith("List of")));
  const placed = museums.filter((m) => m.lat !== null);
  const likely = placed.filter((m) => MUSEUM_WORDS.test(`${m.name} ${m.detail}`));
  return (likely.length ? likely : placed).slice(0, 5);
}

const byDistance = (lat: number, lng: number) => (a: Museum, b: Museum) => {
  const far = (m: Museum) => Math.hypot(m.lat! - lat, (m.lng! - lng) * Math.cos((lat * Math.PI) / 180));
  return far(a) - far(b);
};

/** Wikidata knows which places are museums, including ones whose article has no coordinates. */
async function nearFromWikidata(lat: number, lng: number, km: number): Promise<Museum[]> {
  const query = `SELECT ?item ?itemLabel ?itemDescription ?c ?d WHERE {
    SERVICE wikibase:around { ?item wdt:P625 ?c. bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral; wikibase:radius "${km}"; wikibase:distance ?d. }
    ?item wdt:P31/wdt:P279* wd:Q33506.
    hint:Prior hint:gearing "forward".
    FILTER NOT EXISTS { ?item wdt:P576 ?closed. }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
  } ORDER BY ?d LIMIT 60`;
  const data = await getJson("https://query.wikidata.org/sparql?" + new URLSearchParams({ format: "json", query }), 7000);
  const found = new Map<string, Museum>();
  for (const row of data?.results?.bindings ?? []) {
    const name: string = row.itemLabel?.value ?? "";
    const point = /Point\((\S+) (\S+)\)/.exec(row.c?.value ?? "");
    if (!point || !name || /^Q\d+$/.test(name) || found.has(name)) continue;
    found.set(name, { id: /Q\d+$/.exec(row.item?.value ?? "")?.[0] ?? null, name, detail: row.itemDescription?.value ?? "", lat: Number(point[2]), lng: Number(point[1]) });
  }
  return [...found.values()];
}

async function nearFromWikipedia(lat: number, lng: number): Promise<Museum[]> {
  const data = await api({
    generator: "search",
    gsrsearch: `nearcoord:5km,${lat},${lng} museum`,
    gsrlimit: "20",
    prop: "coordinates|description|pageprops",
    ppprop: "wikibase_item",
    colimit: "max",
  });
  return (await toMuseums(data?.query?.pages ?? [])).filter(
    (m) => m.lat !== null && /museum|gallery/i.test(`${m.name} ${m.detail}`),
  );
}

export async function museumsNear(rawLat: number, rawLng: number): Promise<Museum[]> {
  // Rounded to about 100 m so nearby searches share a cached answer; sorting uses the exact spot.
  const lat = Number(rawLat.toFixed(3));
  const lng = Number(rawLng.toFixed(3));
  let museums: Museum[] = [];
  try {
    museums = await nearFromWikidata(lat, lng, 1);
    if (museums.length < 4) museums = await nearFromWikidata(lat, lng, 4);
  } catch (error) {
    console.error("wikidata lookup failed", error);
  }
  if (!museums.length) museums = await nearFromWikipedia(lat, lng);
  return museums.sort(byDistance(rawLat, rawLng)).slice(0, 8);
}

export async function closestTitle(query: string): Promise<string | undefined> {
  const data = await api({ list: "search", srsearch: query.slice(0, 280), srlimit: "1" });
  return data?.query?.search?.[0]?.title;
}
