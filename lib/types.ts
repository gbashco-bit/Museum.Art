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
  photo_path: string | null;
  visibility: "private" | "friends";
  created_at: string;
  photo_url?: string;
};

export type Article = {
  title: string;
  url: string;
  summary: string;
  thumb: string | null;
  detail: string;
  reason?: string;
};

export type Museum = { name: string; detail: string; lat: number | null; lng: number | null };
