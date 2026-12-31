import { signedInClient } from "@/lib/auth";
import { about, museumId } from "@/lib/wikidata";

export const maxDuration = 30;

export async function GET(request: Request) {
  if (!(await signedInClient(request))) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const read = (name: string) => (params.get(name) ?? "").replaceAll("|", " ").trim().slice(0, 300);
  const id = /^Q\d+$/.test(read("id")) ? read("id") : "";
  const title = read("title");
  if (!id && !title) return Response.json({ error: "Nothing to look up." }, { status: 400 });
  try {
    const museum = await museumId(read("museumId"), read("museum")).catch(() => null);
    return Response.json(await about(id, title, museum));
  } catch (error) {
    console.error("about failed", error);
    return Response.json({ error: "The extra details did not load. Try again in a moment." }, { status: 502 });
  }
}
