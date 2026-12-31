import { signedInClient } from "@/lib/auth";
import { museumsNear, searchMuseums } from "@/lib/wikipedia";

export async function GET(request: Request) {
  if (!(await signedInClient(request))) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim();
  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  try {
    if (q) return Response.json({ museums: await searchMuseums(q) });
    if (params.has("lat") && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
      return Response.json({ museums: await museumsNear(lat, lng) });
    return Response.json({ error: "Type a museum name first." }, { status: 400 });
  } catch (error) {
    console.error("museum lookup failed", error);
    return Response.json({ error: "Museum search is not responding. Try again in a moment." }, { status: 502 });
  }
}
