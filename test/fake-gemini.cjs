// Preload that answers Gemini calls, so the request and parsing can be checked without a key.
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (!String(input?.url ?? input).includes("generativelanguage")) return real(input, init);
  const body = JSON.parse(init.body);
  console.log("GEMINI", String(input), Object.keys(init.headers), body.contents[0].parts.map((p) => Object.keys(p)[0]));
  const prompt = body.contents[0].parts[0].text;
  // At Tacoma Art Museum it answers as if the piece had no Wikipedia article.
  // At the Frye it answers as if the piece were by an independent artist whose card is in the photo.
  const text = JSON.stringify(
    prompt.includes("Museum: Frye")
      ? { title: "", artist: "Example Artist", label: "Example Artist\n@example.artist", link: "@example.artist", about: "A test description.", candidates: [] }
      :    prompt.includes("Museum: Tacoma")
      ? { title: "Untitled Harbor", artist: "Auguste Rodin", label: "Untitled Harbor\nTest label, bronze", about: "A test description.", candidates: [{ article: "Auguste Rodin", exact: false, reason: "The maker." }] }
      : { title: "The Thinker", artist: "Auguste Rodin", label: "", about: "A seated bronze man rests his chin on his hand.", candidates: [{ article: "The Thinker", exact: true, reason: "Seated bronze nude, chin on hand." }, { article: "Auguste Rodin", exact: false, reason: "The sculptor." }, { article: "Zzqx nonexistent page", exact: true, reason: "x" }] },
  );
  return Response.json({ candidates: [{ content: { parts: [{ text: "hmm", thought: true }, { text }] } }] });
};
