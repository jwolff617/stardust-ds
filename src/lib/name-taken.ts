import type { SupabaseClient } from "@supabase/supabase-js";

// One name, one thing: none of your cards, notebooks, profile entries, or
// orgs can share a name (any case). Duplicates muddle My List and search.
export async function nameTaken(
  supabase: SupabaseClient,
  userId: string,
  name: string,
  exceptId?: string,
): Promise<string | null> {
  const n = name.trim();
  if (!n) return null;
  const [cards, books, entries, orgs] = await Promise.all([
    supabase.from("my_words").select("id").eq("owner_user_id", userId).ilike("word", n),
    supabase.from("dictionaries").select("id").eq("owner_user_id", userId).neq("status", "rejected").ilike("name", n),
    supabase.from("profile_entries").select("id").eq("owner_user_id", userId).ilike("word", n),
    supabase.from("organization_members").select("organization:organizations!inner(id, name)").eq("user_id", userId).ilike("organizations.name", n),
  ]);
  const ids = [
    ...(cards.data ?? []).map((r) => r.id as string),
    ...(books.data ?? []).map((r) => r.id as string),
    ...(entries.data ?? []).map((r) => r.id as string),
    ...(orgs.data ?? []).map((r) => {
      const o = r.organization as unknown as { id: string } | { id: string }[] | null;
      return (Array.isArray(o) ? o[0]?.id : o?.id) ?? "";
    }),
  ].filter((id) => id && id !== exceptId);
  return ids.length > 0 ? `You already have something named "${n}". Pick another name.` : null;
}
