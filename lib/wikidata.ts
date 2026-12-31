import type { About, Article } from "./types";
import { api, getArticle, plain } from "./wikipedia";

const HOST = "www.wikidata.org";
const LANGUAGES = "en|mul|fr|de|es|it|nl";

type Claim = {
  rank: string;
  mainsnak: { datavalue?: { value: any } };
  qualifiers?: Record<string, { datavalue?: { value: any } }[]>;
};
type Entity = {
  id: string;
  missing?: string;
  labels?: Record<string, { value: string }>;
  descriptions?: Record<string, { value: string }>;
  sitelinks?: { enwiki?: { title: string } };
  claims?: Record<string, Claim[]>;
};

async function entities(ids: string[], props: string): Promise<Record<string, Entity>> {
  if (!ids.length) return {};
  const data = await api({ action: "wbgetentities", ids: ids.slice(0, 50).join("|"), props, languages: LANGUAGES, sitefilter: "enwiki" }, HOST);
  return data?.entities ?? {};
}

const label = (e?: Entity) => LANGUAGES.split("|").map((l) => e?.labels?.[l]?.value).find(Boolean) ?? "";
const image = (e: Entity) => {
  const file = e.claims?.P18?.[0]?.mainsnak.datavalue?.value;
  return file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=500` : null;
};

export async function museumId(id: string, name: string): Promise<string | null> {
  if (/^Q\d+$/.test(id)) return id;
  if (!name) return null;
  const data = await api({ action: "wbgetentities", sites: "enwiki", titles: name, props: "info" }, HOST);
  return (Object.values(data?.entities ?? {}) as Entity[]).find((e) => e.missing === undefined)?.id ?? null;
}

/** Pieces Wikidata lists as belonging to, or being in, this museum. Many have no Wikipedia article. */
export async function searchCollection(query: string, museum: string): Promise<Article[]> {
  const words = query.replace(/[^\p{L}\p{N}\s'’-]/gu, " ").replace(/(^|\s)-+/g, " ").trim().slice(0, 150);
  if (!words) return [];
  const data = await api({ list: "search", srsearch: `${words} haswbstatement:P195=${museum}|P276=${museum}`, srlimit: "6" }, HOST);
  const ids: string[] = (data?.query?.search ?? []).map((s: { title: string }) => s.title).filter((t: string) => /^Q\d+$/.test(t));
  const found = await entities(ids, "labels|descriptions|sitelinks|claims");
  return Promise.all(
    ids.filter((id) => found[id] && label(found[id]) && !/exhibition/i.test(found[id].descriptions?.en?.value ?? "")).map(async (id) => {
      const e = found[id];
      const article = e.sitelinks?.enwiki ? await getArticle(e.sitelinks.enwiki.title).catch(() => null) : null;
      return {
        id,
        title: article?.title ?? label(e),
        url: article?.url ?? null,
        summary: article?.summary ?? "",
        thumb: article?.thumb ?? image(e),
        // Drops catalogue references such as "(Artic, 1933.1157)".
        detail: e.descriptions?.en?.value.replace(/\s*\([^)]*\d[^)]*\)$/, "") ?? article?.detail ?? "",
        here: true,
      };
    }),
  );
}

/** The museum's pieces whose title is what was typed, then the general results, then the museum's looser matches. */
export function merge(query: string, listed: Article[], general: Article[]) {
  const wanted = plain(query);
  // A museum's version often has no article while the work in general does, such as Monet's Water Lilies.
  const collection = listed.map((a) => {
    const work = a.url ? undefined : general.find((g) => g.url && plain(g.title) === plain(a.title));
    return work && !listed.some((b) => b.url === work.url) ? { ...a, url: work.url, summary: work.summary, about: work.about ?? work.title } : a;
  });
  const close = collection.filter((a) => {
    const title = plain(a.title);
    return title && wanted && (title.includes(wanted) || wanted.includes(title));
  });
  const same = close.filter((a) => plain(a.title) === wanted).sort((a, b) => Number(Boolean(b.url)) - Number(Boolean(a.url)));
  const clear = same.length === 1 || same.filter((a) => a.url).length === 1 || (!same.length && close.length === 1);
  const first = [...same, ...close.filter((a) => !same.includes(a))];
  const all = [...first, ...general.slice(0, 1), ...collection.filter((a) => !close.includes(a)), ...general.slice(1)];
  const articles = all
    .filter((a, i) => all.findIndex((b) => (a.id && a.id === b.id) || (a.url && a.url === b.url)) === i)
    .slice(0, 6);
  // Several pieces with the same name in one museum: let the visitor pick.
  return { articles, exact: clear, several: close.length > 0 && !clear };
}

const best = (claims: Claim[] = []) => {
  const known = claims.filter((c) => c.rank !== "deprecated" && c.mainsnak.datavalue);
  const preferred = known.filter((c) => c.rank === "preferred");
  return preferred.length ? preferred : known;
};

function year(claim?: Claim): string {
  const value = claim?.mainsnak.datavalue?.value;
  const match = /^([+-])(\d+)-/.exec(value?.time ?? "");
  if (!match) return "";
  const n = Number(match[2]);
  const era = match[1] === "-" ? " BC" : "";
  const about = claim?.qualifiers?.P1480?.some((q) => q.datavalue?.value?.id === "Q5727902") ? "about " : "";
  if (value.precision >= 9) return `${about}${n}${era}`;
  if (value.precision === 8) return `${about}${n - (n % 10)}s${era}`;
  if (value.precision === 7) {
    const c = Math.ceil(n / 100);
    const end = c % 100 > 10 && c % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][c % 10] ?? "th");
    return `${about}${c}${end} century${era}`;
  }
  return "";
}

const CM: Record<string, number> = { Q174728: 1, Q174789: 0.1, Q11573: 100, Q218593: 2.54, Q3710: 30.48 };
function size(claims: Entity["claims"]): string {
  const cm = (["P2048", "P2049", "P2610"] as const).map((p) => {
    const v = best(claims?.[p])[0]?.mainsnak.datavalue?.value;
    const factor = CM[String(v?.unit ?? "").split("/").pop() ?? ""];
    return v && factor ? Number(v.amount) * factor : null;
  });
  const names = ["high", "wide", "deep"];
  const inches = (n: number) => String(Math.round(n / 0.254) / 10);
  return cm
    .flatMap((n, i) => (n ? [`${Math.round(n * 10) / 10} cm (${inches(n)} in) ${names[i]}`] : []))
    .join(", ");
}

const SKIP = /^(references|see also|notes|external links|further reading|bibliography|gallery|sources|citations|footnotes|works cited|explanatory notes|image gallery|literature|parodies)/i;
async function story(title: string): Promise<About["sections"]> {
  const data = await api({ prop: "extracts", explaintext: "1", exsectionformat: "wiki", redirects: "1", titles: title });
  const text: string = data?.query?.pages?.[0]?.extract ?? "";
  return text
    .split(/\n(?===[^=])/)
    .slice(1)
    .flatMap((part) => {
      const heading = /^==\s*(.*?)\s*==/.exec(part)?.[1] ?? "";
      let body = part.replace(/^==.*?==\s*/, "").replace(/^={3,}.*$/gm, "").replace(/\n{2,}/g, "\n").trim();
      if (!heading || SKIP.test(heading) || body.length < 80) return [];
      if (body.length > 1100) {
        const cut = body.slice(0, 1100);
        body = `${cut.slice(0, Math.max(cut.lastIndexOf(". ") + 1, 500))} …`;
      }
      return [{ heading, text: body }];
    })
    .slice(0, 5);
}

/** Everything worth reading while standing in front of the piece. */
export async function about(id: string, title: string, museum: string | null): Promise<About> {
  if (!id && title) {
    const data = await api({ prop: "pageprops", ppprop: "wikibase_item", redirects: "1", titles: title });
    id = data?.query?.pages?.[0]?.pageprops?.wikibase_item ?? "";
  }
  const e = id ? (await entities([id], "labels|sitelinks|claims"))[id] : undefined;
  const article = title || e?.sitelinks?.enwiki?.title || "";
  const claims = e?.claims ?? {};
  const ids = (p: string, max = 4): string[] => [...new Set(best(claims[p]).map((c) => c.mainsnak.datavalue?.value?.id).filter(Boolean))].slice(0, max) as string[];
  const person = ids("P31").includes("Q5");
  const where = [...new Set([...ids("P276"), ...ids("P195")])].slice(0, 5);
  const maker = person ? undefined : ids("P170", 1)[0];

  const [sections, linked] = await Promise.all([
    article ? story(article).catch(() => []) : [],
    entities([...new Set([...ids("P170"), ...ids("P186"), ...ids("P135"), ...ids("P180"), ...where, ...ids("P27"), ...ids("P800", 5)])], "labels|sitelinks").catch(() => ({}) as Record<string, Entity>),
  ]);
  const names = (list: string[]) => list.map((q) => label(linked[q])).filter(Boolean).join(", ");
  const makerPage = maker && linked[maker]?.sitelinks?.enwiki?.title;
  const artist = makerPage && makerPage !== article ? await getArticle(makerPage).catch(() => null) : null;

  const rows: [string, string][] = person
    ? [
        ["Born", year(best(claims.P569)[0])],
        ["Died", year(best(claims.P570)[0])],
        ["From", names(ids("P27"))],
        ["Style", names(ids("P135"))],
        ["Known for", names(ids("P800", 5))],
      ]
    : [
        ["Artist", names(ids("P170"))],
        ["Made", year(best(claims.P571)[0])],
        ["Materials", names(ids("P186"))],
        ["Size", size(claims)],
        ["Style", names(ids("P135"))],
        ["Shows", names(ids("P180"))],
        ["Where it is kept", names(where)],
      ];
  // All recorded owners and locations count here, not only the few shown.
  const places = ["P276", "P195"].flatMap((p) => (claims[p] ?? []).map((c) => c.mainsnak.datavalue?.value?.id));
  return {
    here: Boolean(museum && places.includes(museum)),
    facts: rows.filter(([, value]) => value).map(([name, value]) => ({ name, value })),
    sections,
    artist,
  };
}
