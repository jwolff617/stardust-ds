import type { SupabaseClient } from "@supabase/supabase-js";

export type PartOfSpeech = "verb" | "noun" | "more";

export type Definition = { id: string; term: string; body: string; partOfSpeech: PartOfSpeech };

// The Stardust Dictionary: the book's feeling, body, spirit and soul words.
// Sage AI reads people through it; the Dictionary popup shows it.
// Sorted the same way every time, so Sage's cached prompt stays the same.
export async function stardustDefinitions(supabase: SupabaseClient): Promise<Definition[]> {
  const { data: dict } = await supabase.from("dictionaries").select("id").eq("address", "stardust").maybeSingle();
  if (!dict) return [];
  const { data } = await supabase
    .from("definitions")
    .select("id, body, part_of_speech, term:terms(name)")
    .eq("dictionary_id", dict.id);
  return (data ?? [])
    .map((row) => {
      const term = Array.isArray(row.term) ? row.term[0] : row.term;
      return { id: row.id as string, term: (term?.name as string) ?? "", body: row.body as string, partOfSpeech: row.part_of_speech as PartOfSpeech };
    })
    .filter((d) => d.term)
    .sort((a, b) => a.term.localeCompare(b.term) || a.id.localeCompare(b.id));
}
