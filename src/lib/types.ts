export type Person = { id: string; username: string; display_name: string; avatar_id: string | null };
export type FollowPerson = Person & { followed: number | boolean };
export type Post = {
  id: string; title: string; body: string; genre: string; audio_id: string; cover_id: string | null; hue: number; duration: number; peaks: number[];
  bpm: number | null; song_key: string | null; visibility: "public" | "unlisted" | "private"; plays: number; likes: number; comments: number; forks: number;
  created_at: number; parent_id: string | null; forkable: number; user_id: string; username: string; display_name: string; avatar_id: string | null;
  group_slug: string | null; group_name: string | null; parent: string | null; liked: number | boolean;
};
export type Page = { posts: Post[]; next: number | null };
export type Comment = { id: string; body: string; at_sec: number | null; created_at: number; user_id: string; username: string; display_name: string; avatar_id: string | null };
export type Group = { id: string; slug: string; name: string; about: string; kind: "community" | "band"; members?: number; joined?: number | boolean; owner_id?: string };
export type Storage = { used: number; cap: number; locked: boolean; quota: number; maxFile: number; mine: number; donateUrl: string; contact: string };
