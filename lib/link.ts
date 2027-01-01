/** Turns "@name", "site.com" or a full address into a safe web address. Empty gives null; anything else throws. */
export function artistLink(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  const handle = value.match(/^@([A-Za-z0-9._]{1,30})$/) ?? value.match(/^([A-Za-z0-9_]{1,30})$/);
  if (handle) return `https://www.instagram.com/${handle[1]}/`;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
    if (/^https?:$/.test(url.protocol) && /\.[a-z]{2,}$/i.test(url.hostname) && !url.username && url.href.length <= 300) return url.href;
  } catch {
    // Falls through to the message below.
  }
  throw new Error("That link does not look right. Paste the web address, or type @name for Instagram.");
}

/** "@name on Instagram" or the plain site name, so people can see where a link goes. */
export function linkName(href: string): string {
  try {
    const url = new URL(href);
    const site = url.hostname.replace(/^www\./, "");
    const handle = site === "instagram.com" && url.pathname.match(/^\/([A-Za-z0-9._]+)\/?$/);
    return handle ? `@${handle[1]} on Instagram` : site;
  } catch {
    return href;
  }
}

const google = (words: string) => `https://www.google.com/search?q=${encodeURIComponent(words)}`;
export const webSearch = (artist: string) => google(`${artist} artist`);
export const instagramSearch = (artist: string) => google(`${artist} artist site:instagram.com`);
