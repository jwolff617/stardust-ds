import type { SupabaseClient } from "@supabase/supabase-js";

// One name, one thing: nothing on your My List can share a name with anything
// else on it (any case, any type). Cards, notebooks (yours and the groups and
// events you're in), profile entries, orgs. Duplicates muddle My List,
// hotkeys, and search.

// ilike treats % and _ as wildcards; escape them so names match exactly.
const exact = (n: string) => n.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function nameTaken(
  supabase: SupabaseClient,
  userId: string,
  name: string,
  exceptId?: string,
): Promise<string | null> {
  const n = name.trim();
  if (!n) return null;
  const e = exact(n);
  const [cards, books, joined, entries, orgs] = await Promise.all([
    supabase.from("my_words").select("id, archived_at").eq("owner_user_id", userId).ilike("word", e),
    supabase.from("dictionaries").select("id").eq("owner_user_id", userId).neq("status", "rejected").ilike("name", e),
    supabase
      .from("user_dictionaries")
      .select("dictionary:dictionaries!inner(id, name, status)")
      .eq("user_id", userId)
      .eq("opted_in", true)
      .eq("dictionaries.status", "approved")
      .ilike("dictionaries.name", e),
    supabase.from("profile_entries").select("id").eq("owner_user_id", userId).ilike("word", e),
    supabase.from("organization_members").select("organization:organizations!inner(id, name)").eq("user_id", userId).ilike("organizations.name", e),
  ]);
  const idOf = (x: unknown) => {
    const o = x as { id: string } | { id: string }[] | null;
    return (Array.isArray(o) ? o[0]?.id : o?.id) ?? "";
  };
  const ids = [
    ...(cards.data ?? []).map((r) => r.id as string),
    ...(books.data ?? []).map((r) => r.id as string),
    ...(joined.data ?? []).map((r) => idOf(r.dictionary)),
    ...(entries.data ?? []).map((r) => r.id as string),
    ...(orgs.data ?? []).map((r) => idOf(r.organization)),
  ].filter((id) => id && id !== exceptId);
  return ids.length > 0 ? `You already have something named "${n}". Pick another name.` : null;
}

// Throws the "already have" message when the name is taken.
export async function mustBeFree(supabase: SupabaseClient, userId: string, name: string | undefined | null, exceptId?: string) {
  if (!name) return;
  const taken = await nameTaken(supabase, userId, name, exceptId);
  if (taken) throw new Error(taken);
}
