// Preload that answers Gemini calls, so the request and parsing can be checked without a key.
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (!String(input?.url ?? input).includes("generativelanguage")) return real(input, init);
  const body = JSON.parse(init.body);
  console.log("GEMINI", String(input), Object.keys(init.headers), body.contents[0].parts.map((p) => Object.keys(p)[0]));
  const text = JSON.stringify({ candidates: [{ title: "The Thinker", reason: "Seated bronze nude, chin on hand." }, { title: "Auguste Rodin", reason: "The sculptor." }, { title: "Zzqx nonexistent page", reason: "x" }, { title: "Mercury", reason: "disambiguation" }] });
  return Response.json({ candidates: [{ content: { parts: [{ text: "hmm", thought: true }, { text }] } }] });
};
