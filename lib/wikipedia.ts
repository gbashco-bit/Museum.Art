import type { Article, Museum } from "./types";

const HEADERS = {
  "User-Agent": "MuseumMap/1.0 (https://github.com/gbashco-bit/Museum.Art)",
  "Api-User-Agent": "MuseumMap/1.0 (https://github.com/gbashco-bit/Museum.Art)",
};

async function getJson(url: string, timeout = 9000) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeout), next: { revalidate: 86400 } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Wikipedia returned ${res.status}`);
  return res.json();
}

const api = (params: Record<string, string>) =>
  getJson("https://en.wikipedia.org/w/api.php?" + new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params }));

/** Returns a real article or null. Disambiguation pages are not useful answers. */
export async function getArticle(title: string): Promise<Article | null> {
  const page = await getJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.trim().replace(/ /g, "_"))}?redirect=true`,
  );
  if (!page || page.type === "disambiguation" || !page.content_urls) return null;
  return {
    title: page.titles?.normalized ?? page.title,
    url: page.content_urls.desktop.page,
    summary: page.extract ?? "",
    thumb: page.thumbnail?.source ?? null,
  };
}

export async function searchTitles(query: string, limit = 4): Promise<string[]> {
  const data = await api({ list: "search", srsearch: query.slice(0, 280), srlimit: String(limit) });
  return (data?.query?.search ?? []).map((hit: { title: string }) => hit.title);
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
    found.set(name, { name, detail: row.itemDescription?.value ?? "", lat: Number(point[2]), lng: Number(point[1]) });
  }
  return [...found.values()];
}

async function nearFromWikipedia(lat: number, lng: number): Promise<Museum[]> {
  const data = await api({
    generator: "search",
    gsrsearch: `nearcoord:5km,${lat},${lng} museum`,
    gsrlimit: "20",
    prop: "coordinates|description",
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
