export type Exhibit = {
  id: string;
  user_id: string;
  title: string;
  user_input: string | null;
  museum_name: string;
  room_note: string | null;
  lat: number;
  lng: number;
  wikipedia_title: string | null;
  wikipedia_url: string | null;
  wikipedia_summary: string | null;
  wikipedia_thumb: string | null;
  wikidata_id?: string | null;
  photo_note?: string | null;
  artist_name?: string | null;
  artist_link?: string | null;
  artist_note?: string | null;
  photo_path: string | null;
  visibility: "private" | "friends";
  created_at: string;
  photo_url?: string;
};

export type Article = {
  /** Wikidata number, when known. */
  id: string | null;
  title: string;
  /** Null when the museum's piece has no Wikipedia article. */
  url: string | null;
  /** Name of the linked article when it is about the artist or type of object, not this piece. */
  about?: string;
  /** Listed in the collection of the museum being visited. */
  here?: boolean;
  summary: string;
  thumb: string | null;
  detail: string;
  reason?: string;
};

export type About = {
  here: boolean;
  facts: { name: string; value: string }[];
  sections: { heading: string; text: string }[];
  artist: Article | null;
};

/** What Gemini read or saw in a photo. */
export type Seen = { title: string; artist: string; label: string; about: string; link: string };

export type Museum = { id: string | null; name: string; detail: string; lat: number | null; lng: number | null };
